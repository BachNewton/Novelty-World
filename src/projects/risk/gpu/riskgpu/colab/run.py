"""A session of jobs on a Colab runtime, every output brought home as its job ends (`docs/colab.md`).

    python -m riskgpu.colab.run <name> [--accelerator V5E1] [--hours 10] [--ship <path> ...]
        --job "<module> <its arguments>" [--job ...]

run in WSL from `src/projects/risk/gpu/` with the Colab CLI's own Python, as `probe.py` is. It asks
for the runtime by `probe.py`'s one-request ask, and while the answer is no, asks again when the
record says asking is worth it (after the allowance's refill when it is spent, every half hour when
refused with allowance left), for at most `--hours`. Granted, it ships the GPU package's code, the board,
the blitz tables and every `--ship` path (a checkpoint, a data file) as one archive in 16 MB parts,
then runs each job in turn, cheapest first as given: `python -m <module> <arguments>` in the
runtime's copy of `src/projects/risk/gpu/`, its working folder `/content/out/<i>`, where the job
writes what it keeps (relative paths in its arguments land there). When a job ends, everything in
that folder comes home to `runs/colab/<name>/<i>/` with the job's output, before the next starts,
so a runtime Colab takes back loses only the job in flight. It releases the runtime at the end,
and records every ask, grant and end in `attempts.jsonl`.

Exit 0: every job ran. 3: no runtime within `--hours`. 5: the runtime was lost part way (the jobs
done are home). 6: a job failed (the rest still ran).
"""

import argparse
import io
import json
import os
import shlex
import subprocess
import sys
import tarfile
import time
from datetime import datetime, timezone

from . import probe

GPU = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
COLAB = os.path.expanduser("~/.venvs/colab/bin/colab")
PART = 16 * 1024 * 1024  # larger uploads through the CLI failed part way
BASE = ["riskgpu", "data/board.json", "data/blitz-256.bin", "data/blitz-256.json", "data/blitz-256.thresholds.npz"]


def say(*parts) -> None:
    print(datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"), *parts, flush=True)


def cli(*args: str, timeout: float | None = None) -> subprocess.CompletedProcess:
    return subprocess.run([COLAB, *args], stdin=subprocess.DEVNULL, capture_output=True, text=True, timeout=timeout)


def bundle(paths: list[str]) -> bytes:
    buf = io.BytesIO()
    with tarfile.open(fileobj=buf, mode="w:gz") as tar:
        for p in paths:
            tar.add(os.path.join(GPU, p), arcname=f"gpu/{p}",
                    filter=lambda t: None if "__pycache__" in t.name or t.name.endswith(".pyc") else t)
    return buf.getvalue()


def acquire(state, accelerator: str, name: str, hours: float):
    """Asks until granted or the hours pass, at the record's cadence."""
    give_up = time.time() + hours * 3600
    while True:
        record, session = probe.ask(state, accelerator, name, 300)
        found = [record]
        if session is not None:
            found.append(probe.quota_of(probe.ccu_info(state), datetime.now(timezone.utc)) | {"via": "run"})
        probe.append(found)
        say("ask", accelerator, json.dumps(found[-1]))
        if session is not None:
            return session
        v = probe.verdict(probe.read_record(), accelerator, datetime.now(timezone.utc))
        if v["state"] == "entitled-not" or v["next_ask"] is None:
            say("no point asking:", v["why"])
            return None
        wait = max(probe.parse_time(v["next_ask"]).timestamp() - time.time(), 60)
        if time.time() + wait > give_up:
            say(f"no {accelerator} within {hours} h; the record says to ask next at {v['next_ask']} ({v['state']}: {v['why']})")
            return None
        say(f"{v['state']}: {v['why']}; asking again at {v['next_ask']}")
        time.sleep(wait)


def ship(name: str, paths: list[str]) -> None:
    data = bundle(paths)
    say(f"shipping {len(data) / 1e6:.1f} MB in {-(-len(data) // PART)} parts")
    tmp = f"/tmp/colab-{name}"
    os.makedirs(tmp, exist_ok=True)
    for i in range(0, len(data), PART):
        part = os.path.join(tmp, f"part.{i // PART:02d}")
        with open(part, "wb") as f:
            f.write(data[i:i + PART])
        for attempt in range(5):
            r = cli("upload", "-s", name, part, f"/content/{os.path.basename(part)}")
            if r.returncode == 0:
                break
            say("upload failed:", (r.stdout + r.stderr).strip().splitlines()[-1:])
        else:
            raise RuntimeError(f"could not upload {part}")
    script = ("import subprocess\n"
              "subprocess.run('cat /content/part.* | tar xz -C /content && rm /content/part.*', shell=True, check=True)\n"
              "import jax; print('devices', jax.devices(), 'jax', jax.__version__, flush=True)\n")
    run_python(name, script, os.path.join(tmp, "unpack.out"))


def run_python(name: str, script: str, out_path: str) -> int:
    path = out_path + ".py"
    with open(path, "w") as f:
        f.write(script)
    with open(out_path, "w") as out:
        r = subprocess.run([COLAB, "exec", "-s", name, "--timeout", "0", "-f", path], stdin=subprocess.DEVNULL,
                           stdout=out, stderr=subprocess.STDOUT, text=True)
    return r.returncode


def job_script(i: int, job: str) -> str:
    module, *args = shlex.split(job)
    return (f"import os, subprocess, sys\n"
            f"os.makedirs('/content/out/{i}', exist_ok=True)\n"
            f"env = dict(os.environ, PYTHONPATH='/content/gpu')\n"
            f"p = subprocess.run([sys.executable, '-u', '-m', {module!r}, *{args!r}], cwd='/content/out/{i}', env=env)\n"
            f"print('exit', p.returncode, flush=True)\n")


def bring_home(name: str, i: int, home: str) -> list[str]:
    r = cli("ls", "-s", name, f"/content/out/{i}")
    got = []
    for f in (x.strip() for x in r.stdout.splitlines()):
        if not f or f.endswith("/"):
            continue
        d = cli("download", "-s", name, f"/content/out/{i}/{f}", os.path.join(home, f))
        if d.returncode == 0:
            got.append(f)
    return got


def alive(name: str) -> bool:
    r = cli("sessions")
    return f"[{name}]" in r.stdout


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    p.add_argument("name")
    p.add_argument("--accelerator", default="V5E1")
    p.add_argument("--hours", type=float, default=10, help="how long to keep asking for the runtime")
    p.add_argument("--ship", action="append", default=[], help="a path under gpu/ the jobs read (a checkpoint, a data file)")
    p.add_argument("--job", action="append", required=True, help='"<module> <its arguments>", run in order')
    args = p.parse_args(argv)
    missing = [x for x in BASE + args.ship if not os.path.exists(os.path.join(GPU, x))]
    assert not missing, f"not in this checkout: {missing}"
    home = os.path.join(GPU, "runs", "colab", args.name)
    os.makedirs(home, exist_ok=True)
    with open(os.path.join(home, "jobs.json"), "w") as f:
        json.dump({"accelerator": args.accelerator, "ship": args.ship, "jobs": args.job}, f, indent=1)

    state = probe.client()
    session = acquire(state, args.accelerator, args.name, args.hours)
    if session is None:
        return 3
    failed, lost = False, False
    try:
        ship(args.name, BASE + args.ship)
        for i, job in enumerate(args.job):
            folder = os.path.join(home, str(i))
            os.makedirs(folder, exist_ok=True)
            say(f"job {i}: {job}")
            code = run_python(args.name, job_script(i, job), os.path.join(folder, "out.txt"))
            got = bring_home(args.name, i, folder)
            with open(os.path.join(folder, "out.txt")) as f:
                tail = f.read().strip().splitlines()[-1:] or [""]
            say(f"job {i} ended ({code}, {tail[0][:120]}); home: {got}")
            if not alive(args.name):
                say("the runtime is gone: Colab took it back")
                probe.append([{"at": probe.iso(datetime.now(timezone.utc)), "kind": "end", "how": "lost",
                               "endpoint": session.endpoint, "via": "run"}])
                lost = True
                break
            failed |= code != 0 or not tail[0].startswith("exit 0")
    finally:
        if not lost and alive(args.name):
            probe.append([probe.release(state, session) | {"via": "run"}])
            say("runtime released")
    return 5 if lost else 6 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
