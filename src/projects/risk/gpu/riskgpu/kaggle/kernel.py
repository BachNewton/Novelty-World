"""The script a Kaggle session runs (`launch.py` pushes it with its job prepended as `JOB`): standard
library only, since it starts before the repo is there.

It checks the GPUs, fetches the repo's GPU package at the job's commit, and puts the bundle's files
back at their paths (each run's own folder in `/kaggle/working`, which is what the session keeps).
Then every GPU (a T4 session has two) works through one shared queue, so none sits idle while the
session's quota runs: first the job's training runs, in order, and after each run stops its readings.
A run is trained by one of two trainers (`TRAINERS`), each with its own folder of runs. A PPO run
stops on its plateau, its iterations or the session's hours, and is then read sharply: the panel at
`SHARP_GAMES` a check on the checkpoints of its last three headline readings, which tells a flat run
from one climbing too slowly for the training panel's intervals to resolve. An imitation run stops at
its budget of samples or the session's hours, and is then read twice: its held-out agreement with the
teacher (`imitate read`) and the panel on its best checkpoint. A task's output goes to its run's
`out.txt` and `err.txt` and to the session's log, which Kaggle's page shows live, each line prefixed
with its task.

A job may instead be readings of existing checkpoints (`readings`): each one tool of
`READING_TOOLS` with its arguments, queued as the GPUs free, writing its output to `<tool>.json` in a
folder of its own under `READINGS`, with nothing trained and nothing read after it. A reading may be a
chain (`steps`): its tools one after another on one GPU, in the one folder, each reading what the one
before it wrote there (`record`, then `distil` on the recording, then `panel` on the distilled
checkpoint), stopping at the first that fails. A training tool in a chain (`TRAINING_TOOLS`) is given
the hours up to the readings' share, as a run is, so what follows it has those hours.

The session's last hours (the job's `read_hours`, sized from a reading's measured cost) are kept for
the readings: a training run is given the hours up to them, and the readings are taken newest first
across every run, so what the hours can't fit is the oldest checkpoints' readings. No task starts
after the session's hours are up, and a reading still going half an hour past them is stopped, so the
session ends inside Kaggle's own limit with its output kept. A reading stopped there is a reading the
plan didn't fit, not a failure: it is reported with the tasks left, and the session ends cleanly.
"""

import json
import os
import shutil
import subprocess
import sys
import threading
import time

REPO = "https://github.com/BachNewton/Novelty-World"
GPU_PATH = "src/projects/risk/gpu"
INPUT = "/kaggle/input"
WORKING = "/kaggle/working"
CLONE = "/tmp/novelty-world"
SHARP_GAMES = 4096  # a reading's 95% interval about ±1.5 points, against ±5 at the training panel's 512
GRACE_S = 1800  # how long past the session's hours a reading may run before it is stopped
IMITATION_PANEL_GAMES = 1024
# Each trainer's folder of runs, under the GPU folder.
TRAINERS = {"ppo": "runs/selfplay", "imitate": "runs/imitate"}
# A one-off reading of existing checkpoints by one of these tools (`riskgpu.selfplay.<tool>`), each in a
# folder of its own under READINGS, its output `<tool>.json` there.
READINGS = "runs/readings"
READING_TOOLS = ("search", "calibrate", "panel", "pairs", "record", "bulk", "distil")
# Tools that train, given the session's hours up to the readings' share (`--hours`), as a run is.
TRAINING_TOOLS = ("distil",)


def trainer_of(run: dict) -> str:
    # A job pushed before runs named their trainer is PPO's.
    return run.get("trainer", "ppo")


def run_folder(run: dict) -> str:
    """The run's folder, relative to the GPU folder."""
    return f"{TRAINERS[trainer_of(run)]}/{run['name']}"


def reading_folder(reading: dict) -> str:
    """A reading's folder, relative to the GPU folder."""
    return f"{READINGS}/{reading['name']}"


def reading_output(reading: dict) -> str:
    return f"{reading_folder(reading)}/{reading['tool']}.json"


def chain_steps(task: dict) -> list[dict]:
    """A chain's steps, each a reading of its tool in the chain's folder (`steps`: the tools in
    order, each reading what the one before it wrote there); any other task is its own one step."""
    if "steps" not in task:
        return [task]
    rest = {k: v for k, v in task.items() if k != "steps"}
    return [{**rest, **step} for step in task["steps"]]


def find_bundle(input_dir: str, bundle_id: str) -> str:
    """The folder holding the bundle's MANIFEST.json, wherever Kaggle mounted the dataset."""
    found = []
    for root, _, files in os.walk(input_dir):
        if "MANIFEST.json" in files:
            found.append(root)
    assert found, f"no MANIFEST.json under {input_dir}: was the bundle's dataset attached?"
    for root in found:
        with open(os.path.join(root, "MANIFEST.json")) as f:
            if json.load(f)["id"] == bundle_id:
                return root
    # The dataset's newest version wasn't mounted (still processing when the session started).
    raise SystemExit(f"the bundle mounted is not this job's ({bundle_id}): push again once the dataset is ready")


def restore(bundle_dir: str, gpu_dir: str, working: str, runs: list[dict]) -> list[str]:
    """Copy every bundled file to its path under the GPU folder, each run's own files into its folder
    in `working`."""
    with open(os.path.join(bundle_dir, "MANIFEST.json")) as f:
        files = json.load(f)["files"]
    placed = []
    for flat, rel in files.items():
        dest = os.path.join(gpu_dir, rel)
        for run in runs:
            own = run_folder(run) + "/"
            if rel.startswith(own):
                dest = os.path.join(working, run["name"], rel[len(own):])
        os.makedirs(os.path.dirname(dest), exist_ok=True)
        shutil.copyfile(os.path.join(bundle_dir, flat), dest)
        placed.append(dest)
    return placed


def last_value(args: list[str], flag: str) -> str | None:
    if flag not in args:
        return None
    return args[len(args) - 1 - args[::-1].index(flag) + 1]


def sharp_readings(name: str, args: list[str], run_dir: str, games: int = SHARP_GAMES) -> list[dict]:
    """The reading tasks for a stopped run: the checkpoints of its last three headline readings, the
    window its verdict is read on, newest first, each read once, on the panel at `games` a check."""
    key = last_value(args, "--stop-key")
    if not key or not os.path.exists(os.path.join(run_dir, "log.jsonl")):
        return []
    iters = []
    with open(os.path.join(run_dir, "log.jsonl")) as f:
        for line in f:
            record = json.loads(line)
            if key in record.get("panel", {}):
                iters.append(record["iter"])
    tasks = []
    for rank, it in enumerate(reversed(list(dict.fromkeys(iters))[-3:])):
        out = os.path.join(run_dir, f"panel-{it}-g{games}.json")
        if os.path.exists(os.path.join(run_dir, f"snap-{it}.pt")) and not os.path.exists(out):
            tasks.append({"kind": "read", "name": name, "iter": it, "rank": rank, "games": games,
                          "bf16": "--no-bf16" not in args})
    return tasks


def imitation_readings(name: str, args: list[str], run_dir: str) -> list[dict]:
    """The reading tasks for a trained imitation run: its held-out agreement and its panel, on its
    best checkpoint, each read once."""
    if not os.path.exists(os.path.join(run_dir, "best.pt")):
        return []
    return [{"kind": "read", "trainer": "imitate", "name": name, "reading": reading, "rank": 0,
             "data": last_value(args, "--data"), "bf16": "--no-bf16" not in args}
            for reading, out in (("agreement", "read.json"), ("panel", "panel.json"))
            if not os.path.exists(os.path.join(run_dir, out))]


def label(task: dict) -> str:
    if task["kind"] == "train":
        return task["name"]
    if "tool" in task:
        return f"{task['name']} {task['tool']}"
    if "steps" in task:
        return f"{task['name']} {' then '.join(step['tool'] for step in task['steps'])}"
    return f"{task['name']} read {task['iter'] if 'iter' in task else task['reading']}"


def run(cmd: list[str], **kw) -> None:
    print("$", " ".join(cmd), flush=True)
    subprocess.run(cmd, check=True, **kw)


class Session:
    """`working` holds each run's folder (by its name), and a reading still going `grace` seconds past
    the deadline is stopped: Kaggle's by default, another host's given."""

    def __init__(self, job: dict, gpu_dir: str, gpus: int, deadline: float, working: str | None = None,
                 grace: float | None = None):
        self.job, self.gpu_dir, self.gpus, self.deadline = job, gpu_dir, gpus, deadline
        self.working = WORKING if working is None else working
        self.grace = GRACE_S if grace is None else grace
        self.train_deadline = deadline - job["read_hours"] * 3600
        # A job's own readings (checked by the launcher, each in its folder of its name in `working`)
        # queue after its training runs, taken as GPUs free.
        self.queue = ([{"kind": "train", **r} for r in job["runs"]]
                      + [{"kind": "read", "rank": 0, **r} for r in job.get("readings", [])])
        self.lock = threading.Lock()
        self.failed: list[str] = []
        self.cut: list[str] = []

    def next_task(self) -> dict | None:
        with self.lock:
            now = time.time()
            # A run that couldn't start before the readings' hours waits for the next session.
            self.queue = [t for t in self.queue if t["kind"] == "read" or now < self.train_deadline]
            if not self.queue or now > self.deadline:
                return None
            return self.queue.pop(0)

    def command(self, task: dict) -> list[str]:
        python = [sys.executable, "-u", "-m"]
        if "tool" in task:
            hours = []
            if task["tool"] in TRAINING_TOOLS:
                # A chain's training step stops itself at the hours before the readings' share.
                hours = ["--hours", f"{max(0.0, (self.train_deadline - time.time()) / 3600):.3f}"]
            return [*python, f"riskgpu.selfplay.{task['tool']}", *task["args"], *hours, "--out", reading_output(task)]
        name, folder = task["name"], run_folder(task)
        if task["kind"] == "train":
            # The hours left before the readings' share when the run starts, which the trainer stops itself at.
            hours = f"{max(0.0, (self.train_deadline - time.time()) / 3600):.3f}"
            if trainer_of(task) == "imitate":
                return [*python, "riskgpu.selfplay.imitate", "train", "--name", name, *task["args"], "--hours", hours]
            return [*python, "riskgpu.selfplay.ppo", "--name", name, "--resume", *task["args"], "--session-hours", hours]
        precision = "--bf16" if task["bf16"] else "--no-bf16"
        if trainer_of(task) == "imitate" and task["reading"] == "agreement":
            # `imitate read` has --no-bf16 alone: bf16 is its default.
            return [*python, "riskgpu.selfplay.imitate", "read", "--data", task["data"], "--ckpt", f"{folder}/best.pt",
                    "--out", f"{folder}/read.json", *([] if task["bf16"] else ["--no-bf16"])]
        if trainer_of(task) == "imitate":
            return [*python, "riskgpu.selfplay.panel", "--ckpt", f"{folder}/best.pt", "--games",
                    str(IMITATION_PANEL_GAMES), "--out", f"{folder}/panel.json", precision]
        it, games = task["iter"], task.get("games", SHARP_GAMES)
        return [*python, "riskgpu.selfplay.panel", "--ckpt", f"{folder}/snap-{it}.pt", "--games", str(games),
                "--out", f"{folder}/panel-{it}-g{games}.json", precision]

    def on_line(self, task: dict, line: str) -> None:
        """Each line a task prints, once it is written to the task's output. Nothing here: Kaggle keeps
        a session's folder only at its end; another host may act on a line (Modal commits its Volume
        on a checkpoint's)."""

    def perform(self, task: dict, device: int) -> None:
        """A task, or a chain's steps one after another on this GPU, stopping at the first that fails."""
        for step in chain_steps(task):
            if not self.perform_one(step, device):
                return

    def perform_one(self, task: dict, device: int) -> bool:
        name = task["name"]
        run_dir = os.path.join(self.working, name)
        cmd = self.command(task)
        print(f"$ [GPU {device}] [{label(task)}]", " ".join(cmd), flush=True)
        with open(os.path.join(run_dir, "out.txt"), "a") as out, open(os.path.join(run_dir, "err.txt"), "a") as err:
            proc = subprocess.Popen(cmd, cwd=self.gpu_dir, stdout=subprocess.PIPE, stderr=err, text=True,
                                    env={**os.environ, "CUDA_VISIBLE_DEVICES": str(device)})
            if task["kind"] == "read":
                # The trainer stops itself at the session's hours; a reading is stopped from here.
                stopper = threading.Timer(max(0.0, self.deadline + self.grace - time.time()), proc.kill)
                stopper.start()
            for line in proc.stdout:
                out.write(line)
                out.flush()
                print(f"[{label(task)}] {line}", end="", flush=True)
                self.on_line(task, line)
            code = proc.wait()
            if task["kind"] == "read":
                stopper.cancel()
        if task["kind"] == "read" and code != 0 and time.time() > self.deadline + self.grace:
            with self.lock:
                self.cut.append(label(task))
        elif code != 0:
            with open(os.path.join(run_dir, "err.txt")) as f:
                print(f"[{label(task)}] failed ({code}):\n" + f.read()[-4000:], file=sys.stderr, flush=True)
            with self.lock:
                self.failed.append(f"{label(task)} ({code})")
        if task["kind"] == "train" and code == 0:
            if trainer_of(task) == "imitate":
                readings = imitation_readings(name, task["args"], run_dir)
            else:
                readings = sharp_readings(name, task["args"], run_dir, self.job.get("sharp_games", SHARP_GAMES))
            with self.lock:
                # Newest checkpoints first across every run; sorted() keeps runs in order within a rank.
                self.queue = sorted(self.queue + readings, key=lambda t: t.get("rank", -1))
        return code == 0

    def worker(self, device: int) -> None:
        while (task := self.next_task()) is not None:
            self.perform(task, device)

    def run(self) -> None:
        workers = [threading.Thread(target=self.worker, args=(d,)) for d in range(self.gpus)]
        for w in workers:
            w.start()
        for w in workers:
            w.join()
        with self.lock:
            left = self.cut + [label(t) if t["kind"] == "read" else f"{t['name']} train" for t in self.queue]
        if left:
            print(f"the session's hours ran out with tasks left: {left}", flush=True)
        if self.failed:
            raise SystemExit(f"tasks failed: {', '.join(self.failed)}; see each run's err.txt")


def main(job: dict) -> int:
    started = time.time()
    run(["nvidia-smi"])
    import torch
    assert torch.cuda.is_available(), "no CUDA device in this session: was it pushed with a GPU?"
    gpus = torch.cuda.device_count()
    print(f"torch {torch.__version__}, {gpus} x {torch.cuda.get_device_name(0)}, "
          f"capability {torch.cuda.get_device_capability(0)}", flush=True)

    os.makedirs(CLONE, exist_ok=True)
    run(["git", "init", "-q"], cwd=CLONE)
    run(["git", "remote", "add", "origin", REPO], cwd=CLONE)
    run(["git", "sparse-checkout", "set", "--cone", GPU_PATH], cwd=CLONE)
    run(["git", "fetch", "-q", "--depth", "1", "--filter=blob:none", "origin", job["commit"]], cwd=CLONE)
    run(["git", "checkout", "-q", "FETCH_HEAD"], cwd=CLONE)
    gpu_dir = os.path.join(CLONE, GPU_PATH)

    readings = job.get("readings", [])
    for r in job["runs"] + readings:
        os.makedirs(os.path.join(WORKING, r["name"]), exist_ok=True)
    placed = restore(find_bundle(INPUT, job["bundle"]), gpu_dir, WORKING, job["runs"])
    print(f"restored {len(placed)} files", flush=True)
    for r in job["runs"] + readings:
        folder = reading_folder(r) if "tool" in r or "steps" in r else run_folder(r)
        link = os.path.join(gpu_dir, *folder.split("/"))
        os.makedirs(os.path.dirname(link), exist_ok=True)
        os.symlink(os.path.join(WORKING, r["name"]), link)
        with open(os.path.join(WORKING, r["name"], "kaggle-sessions.jsonl"), "a") as f:
            f.write(json.dumps({"commit": job["commit"], "bundle": job["bundle"], "device": torch.cuda.get_device_name(0),
                                "gpus": gpus, "torch": torch.__version__, "runs": job["runs"],
                                "readings": readings}) + "\n")

    Session(job, gpu_dir, gpus, started + job["session_hours"] * 3600).run()
    return 0


if __name__ == "__main__" and "JOB" in globals():
    sys.exit(main(globals()["JOB"]))
