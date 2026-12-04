"""What Colab will give this account now, and a record of every time it was asked (`docs/colab.md`).

    python -m riskgpu.colab.probe status [--quota]
    python -m riskgpu.colab.probe ask V5E1|T4|NONE [--name NAME]
    python -m riskgpu.colab.probe import-cli-log [--log ~/.config/colab-cli/colab.log]
    python -m riskgpu.colab.probe log [--last 30]

run in WSL from `src/projects/risk/gpu/` with the Colab CLI's own Python
(`~/.venvs/colab/bin/python`), signed in as the CLI is. It talks to Colab only through the CLI's
client (google-colab-cli 0.8, the same requests `colab new`, `colab stop` and `colab usage` make)
and keeps what the CLI reads and throws away: the refusal's `outcome`, the account's eligible
accelerators, and the free allowance (`freeCcuQuotaInfo`), which Colab only reports while a
runtime is assigned.

- `status` reads the account (eligible accelerators, runtimes assigned, the usage rate) and says
  which state it is in and when to ask. `--quota` with nothing assigned holds a CPU runtime for a
  few seconds, the cheapest runtime there is, to read the allowance left and when it refills.
- `ask` makes one request for a runtime: one POST, no retries, with a read timeout long enough for
  a slow grant to land. A grant is registered under `--name` so `colab exec -s NAME` and
  `colab stop -s NAME` work on it, and the allowance is read while it is assigned.
- `import-cli-log` adds to the record every ask, grant, session end and allowance reading the CLI's
  own debug log holds that the record doesn't, so asks made with plain `colab new` are kept too.
- `log` prints the record.

Every answer goes to `attempts.jsonl` beside this file, committed: the history every later session
reads before asking.
"""

import argparse
import json
import os
import re
import sys
import time
import uuid
from datetime import datetime, timedelta, timezone

RECORD = os.path.join(os.path.dirname(os.path.abspath(__file__)), "attempts.jsonl")
CLI_LOG = os.path.expanduser("~/.config/colab-cli/colab.log")
# The free allowance when full, in milli-compute-units (`freeCcuQuotaInfo.remainingTokens` after days
# unused), and each runtime's usage rate in compute units an hour, as `ccu-info` reported them with
# that runtime alone assigned.
ALLOWANCE_MCCU = 6000
RATES = {"V5E1": 3.26, "T4": 1.24}
WINDOW = timedelta(hours=24)
RETRY_AFTER_LIMITED = timedelta(minutes=30)
# How long a refusal with the allowance left holds the next ask back to the half-hourly cadence; past it the record says ask.
REFUSAL_HOLDS = timedelta(hours=2)
TPUS = {"V5E1", "V6E1"}
GPUS = {"T4", "L4", "G4", "A100", "H100"}


# --- the record -----------------------------------------------------------------------------------


def iso(t: datetime) -> str:
    return t.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def parse_time(s: str) -> datetime:
    return datetime.strptime(s, "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=timezone.utc)


def read_record(path: str = RECORD) -> list[dict]:
    if not os.path.exists(path):
        return []
    with open(path) as f:
        return sorted((json.loads(line) for line in f if line.strip()), key=lambda r: r["at"])


def append(records: list[dict], path: str = RECORD) -> None:
    with open(path, "a") as f:
        for r in records:
            f.write(json.dumps(r) + "\n")


def answer_of(http: int | None, body: str | None, timed_out: bool = False, granted: bool = False) -> dict:
    """What a POST to `/tun/m/assign` said: `granted`, `refused` (503, with Colab's `outcome`),
    `not-entitled` (400: the tier can't have it), `too-many` (412: a runtime of the kind is already
    assigned) or `no-answer` (no reply within the timeout, and nothing assigned since)."""
    if granted or http == 200:
        return {"answer": "granted"}
    if timed_out:
        return {"answer": "no-answer"}
    out = {"answer": {503: "refused", 400: "not-entitled", 412: "too-many"}.get(http, "error"), "http": http}
    m = re.search(r'"outcome"\s*:\s*(\d+)', body or "")
    if m:
        out["outcome"] = int(m.group(1))
    return out


def quota_of(ccu: dict, at: datetime) -> dict:
    """A `ccu-info` reply as a record: the allowance only while a runtime is assigned."""
    r = {"at": iso(at), "kind": "account", "rate": ccu.get("consumptionRateHourly", 0),
         "assignments": ccu.get("assignmentsCount", 0),
         "eligible": sorted(ccu.get("eligibleGpus", []) + ccu.get("eligibleTpus", [])),
         "ineligible": sorted(ccu.get("ineligibleGpus", []) + ccu.get("ineligibleTpus", []))}
    free = ccu.get("freeCcuQuotaInfo")
    if free:
        r["remaining_mccu"] = int(free["remainingTokens"])
        r["refill_at"] = iso(datetime.fromtimestamp(int(free["nextRefillTimestampSec"]), timezone.utc))
    return r


# --- what the record says now ---------------------------------------------------------------------


def sessions(records: list[dict], now: datetime) -> list[dict]:
    """Each grant with its end (`stopped` by us, `lost` when Colab ended it, or still `open`)."""
    out, by_endpoint = [], {}
    for r in records:
        if r["kind"] == "ask" and r["answer"] == "granted":
            s = {"accelerator": r["accelerator"], "start": parse_time(r["at"]), "end": now, "how": "open",
                 "endpoint": r.get("endpoint")}
            out.append(s)
            if s["endpoint"]:
                by_endpoint[s["endpoint"]] = s
        elif r["kind"] == "end":
            s = by_endpoint.get(r.get("endpoint")) or next((x for x in reversed(out) if x["how"] == "open"), None)
            if s is not None and s["how"] == "open":
                s["end"], s["how"] = parse_time(r["at"]), r["how"]
    return out


def allowance(records: list[dict], now: datetime) -> dict:
    """What is left of the allowance until its next refill: the last reading before that refill,
    less the runtimes' use since at their measured rates. Past the last reading's refill it is
    unknown (`remaining_mccu` None): a refill gives back some of what was spent, not always all of it."""
    readings = [r for r in records if r["kind"] == "account" and "refill_at" in r]
    current = [r for r in readings if parse_time(r["refill_at"]) > now]
    if not current:
        return {"window": None, "remaining_mccu": None, "estimated": False}
    last = current[-1]
    read_at, refill = parse_time(last["at"]), parse_time(last["refill_at"])
    used = 0.0
    for s in sessions(records, now):
        start, end = max(s["start"], read_at), min(s["end"], now)
        if end > start:
            used += (end - start).total_seconds() / 3600 * RATES.get(s["accelerator"], 0) * 1000
    return {"window": (iso(refill - WINDOW), iso(refill)), "refill_at": iso(refill),
            "remaining_mccu": max(0, round(last["remaining_mccu"] - used)), "estimated": used > 0}


def verdict(records: list[dict], accelerator: str, now: datetime) -> dict:
    """Which state the account is in for `accelerator` and when asking is worth it.

    `entitled-not`: the tier can't have it. `assigned`: one is held now. `spent`: the allowance
    can't run it six minutes, so ask after the refill and read it then. `limited`: refused with the allowance there,
    by a usage limit Colab doesn't report (its own page calls `outcome` 2 "usage limits", not a chip
    short): ask again in half an hour. `ask`: nothing says no."""
    accounts = [r for r in records if r["kind"] == "account"]
    if accounts and accelerator in accounts[-1]["ineligible"]:
        return {"state": "entitled-not", "next_ask": None,
                "why": f"{accelerator} is not on this account's tier (ccu-info's ineligible list)"}
    open_ = [s for s in sessions(records, now) if s["how"] == "open" and s["accelerator"] == accelerator]
    if open_:
        return {"state": "assigned", "next_ask": None, "why": f"a {accelerator} runtime is assigned since {iso(open_[-1]['start'])}"}
    left = allowance(records, now)
    rate = RATES.get(accelerator, 0)
    if rate and left["remaining_mccu"] is not None and left["remaining_mccu"] < rate * 1000 / 10:
        return {"state": "spent", "next_ask": left["refill_at"], "allowance": left,
                "why": f"about {left['remaining_mccu']} of {ALLOWANCE_MCCU} milli-CU left, under six minutes of {accelerator}"}
    asks = [r for r in records if r["kind"] == "ask" and r["accelerator"] == accelerator]
    if asks and asks[-1]["answer"] == "refused" and now - parse_time(asks[-1]["at"]) < REFUSAL_HOLDS:
        last = parse_time(asks[-1]["at"])
        return {"state": "limited", "next_ask": iso(max(now, last + RETRY_AFTER_LIMITED)), "allowance": left,
                "why": f"refused at {asks[-1]['at']} with " + (f"about {left['remaining_mccu']} milli-CU of allowance left"
                                                                if left["remaining_mccu"] is not None else
                                                                "the allowance unread since its refill (status --quota reads it)")}
    return {"state": "ask", "next_ask": iso(now), "allowance": left,
            "why": "nothing in the record says no" + ("" if left["remaining_mccu"] is not None else
                                                       "; the allowance is unread since its refill (status --quota reads it)")}


# --- Colab, through the CLI's client ------------------------------------------------------------


def client():
    """The CLI's own authenticated client and state, as `colab` sets them up."""
    from importlib.metadata import version
    from colab_cli.common import setup_logging, state
    v = version("google-colab-cli")
    assert v.startswith("0.8."), f"written against google-colab-cli 0.8 (the tunnel API); this is {v}"
    setup_logging(False)
    return state


def ccu_info(state) -> dict:
    from colab_cli.client import TUN_ENDPOINT
    from urllib.parse import urljoin
    c = state.client
    r = c.session.request("GET", urljoin(c.colab_domain, f"{TUN_ENDPOINT}/ccu-info"), params={"authuser": "0"},
                          headers={"Accept": "application/json", "X-Colab-Client-Agent": "colab-cli"})
    r.raise_for_status()
    return json.loads(c._strip_xssi_prefix(r.text))


def ask(state, accelerator: str, name: str, timeout: float) -> tuple[dict, object]:
    """One assignment request. Returns the record and, on a grant, the CLI's session state."""
    import requests
    from colab_cli.client import (COLAB_XSRF_TOKEN_HEADER, Accelerator, Assignment, ColabRequestError,
                                  PostAssignmentResponse, Variant)
    from colab_cli.state import SessionState
    c = state.client
    variant = Variant.TPU if accelerator in TPUS else Variant.GPU if accelerator in GPUS else Variant.DEFAULT
    acc = Accelerator(accelerator)
    before = {a.endpoint for a in c.list_assignments()}
    nbh = uuid.uuid4()
    started = datetime.now(timezone.utc)
    t0 = time.time()
    res, http, body, timed_out = None, None, None, False
    got = c._get_assignment(nbh, variant, acc, None)
    if isinstance(got, Assignment):
        res = got
    else:
        try:
            res = c._issue_request(c._build_assign_url(nbh, variant, acc, None), method="POST",
                                   headers={COLAB_XSRF_TOKEN_HEADER["key"]: got.token},
                                   schema=PostAssignmentResponse, timeout=timeout)
        except ColabRequestError as e:
            http, body = e.response.status_code, e.response_body
        except requests.exceptions.ReadTimeout:
            timed_out = True
            new = [a for a in c.list_assignments() if a.endpoint not in before and a.accelerator == acc]
            res = new[0] if new else None
    record = {"at": iso(started), "kind": "ask", "accelerator": accelerator, "via": "probe",
              "seconds": round(time.time() - t0, 1), **answer_of(http, body, timed_out and res is None, res is not None)}
    if res is None:
        return record, None
    info = res.runtime_proxy_info
    record["endpoint"] = res.endpoint
    s = SessionState(name=name, token=info.token, url=info.url, endpoint=res.endpoint,
                     token_expires_at=info.expires_at(), variant=variant.value, accelerator=acc.value)
    state.store.add(s)
    state.history.log_event(name, "session_created", {"endpoint": res.endpoint, "variant": variant.value,
                                                      "accelerator": acc.value, "via": "riskgpu.colab.probe"})
    return record, s


def release(state, s) -> dict:
    state.client.unassign(s.endpoint)
    state.store.remove(s.name)
    state.history.log_event(s.name, "session_terminated", {"reason": "riskgpu.colab.probe"})
    return {"at": iso(datetime.now(timezone.utc)), "kind": "end", "how": "stopped", "endpoint": s.endpoint, "via": "probe"}


# --- the CLI's own log ------------------------------------------------------------------------------

LINE = re.compile(r"^(\d{4}-\d\d-\d\d \d\d:\d\d:\d\d),\d+ - (\S+) - (\w+) - (.*)$")


def cli_log_events(lines) -> list[dict]:
    """The CLI's debug log as records: each ask (its requests grouped by the notebook hash it sends),
    each `ccu-info` reading, each unassign and each connection Colab dropped. Times are the log's
    local times, read in this machine's zone. Two CLI processes at once write their lines
    interleaved, with no process id to tell them apart, so a reply that lands between another
    process's request and its reply is read as that request's."""
    events, asks, pending, body = [], {}, None, None

    def when(ts):
        return datetime.strptime(ts, "%Y-%m-%d %H:%M:%S").astimezone(timezone.utc)

    def finish(p, b):
        ts, method, url, status = p
        if "/tun/m/assign?" in url:
            nbh = re.search(r"nbh=([^&]+)", url).group(1)
            acc = (re.search(r"accelerator=(\w+)", url) or [None, "NONE"])[1]
            a = asks.setdefault(nbh, {"at": iso(when(ts)), "kind": "ask", "accelerator": acc, "via": "cli-log",
                                      "posts": 0, "answer": "no-answer"})
            if method == "POST":
                a["posts"] += 1
                a.update(answer_of(status, b))
                m = re.search(r'"endpoint"\s*:\s*"([^"]+)"', b or "")
                if m:
                    a["endpoint"] = m.group(1)
            elif status == 200 and '"endpoint"' in (b or ""):  # the GET found the runtime: a slow grant landed
                a.update(answer_of(200, b))
                a["endpoint"] = re.search(r'"endpoint"\s*:\s*"([^"]+)"', b).group(1)
        elif url.endswith("/tun/m/ccu-info") and status == 200 and b:
            events.append(quota_of(json.loads(b[b.index("{"):]), when(ts)) | {"via": "cli-log"})
        elif "/tun/m/unassign/" in url and method == "POST" and status == 204:
            events.append({"at": iso(when(ts)), "kind": "end", "how": "stopped", "via": "cli-log",
                           "endpoint": url.split("/tun/m/unassign/")[1].split("?")[0]})

    for raw in lines:
        raw = raw.rstrip("\n")
        m = LINE.match(raw)
        if not m:
            if body is not None:
                body += raw
            continue
        ts, logger, level, msg = m.groups()
        if body is not None and pending is not None and not msg.startswith("Response Body"):
            finish(pending, body)
            pending, body = None, None
        if msg.startswith("Request: "):
            method, url = msg[9:].split(" ", 1)
            pending, body = [ts, method, url, None], None
        elif msg.startswith("Response: ") and pending is not None:
            pending[3] = int(msg[10:].split()[0])
        elif msg.startswith("Response Body: ") and pending is not None and pending[3] is not None:
            body = msg[15:]
        elif level == "ERROR" and "Connection to remote host was lost" in msg:
            events.append({"at": iso(when(ts)), "kind": "end", "how": "lost", "via": "cli-log"})
    if pending is not None and pending[3] is not None:
        finish(pending, body)
    out = sorted(events + list(asks.values()), key=lambda r: r["at"])
    # A grant whose reply came after the CLI stopped waiting shows only when its runtime is
    # released: its endpoint names its kind, and it goes to the last unanswered ask for that kind.
    # A runtime of a kind blocks a second of it, so it was the first such ask since the kind's last release.
    granted = {r.get("endpoint") for r in out if r["kind"] == "ask"}
    for end in (r for r in out if r["kind"] == "end" and r.get("endpoint") not in granted | {None}):
        kind = endpoint_kind(end["endpoint"])
        since = max((r["at"] for r in out if r["kind"] == "end" and r.get("endpoint") and r["at"] < end["at"]
                     and endpoint_kind(r["endpoint"]) == kind), default="")
        waiting = [r for r in out if r["kind"] == "ask" and r["answer"] == "no-answer" and r["accelerator"] == kind
                   and since < r["at"] < end["at"]]
        if waiting:
            waiting[0].update(answer="granted", endpoint=end["endpoint"], late=True)
    return out


def endpoint_kind(endpoint: str) -> str:
    """The accelerator an endpoint's name carries (`tpu-v5e1-…`, `gpu-t4-…`; a CPU runtime's `m-…`)."""
    m = re.match(r"(?:tpu|gpu)-([a-z0-9]+)-", endpoint)
    return m.group(1).upper() if m else "NONE"


def merge(existing: list[dict], found: list[dict]) -> list[dict]:
    """The found records the record lacks: the same kind at the same second is the same event."""
    have = {(r["kind"], r["at"]) for r in existing}
    return [r for r in found if (r["kind"], r["at"]) not in have]


# --- the commands -------------------------------------------------------------------------------


def show(v: dict, accelerator: str) -> None:
    print(f"{accelerator}: {v['state']} -- {v['why']}")
    if v.get("allowance", {}).get("window"):
        a = v["allowance"]
        print(f"  allowance: about {a['remaining_mccu']} of {ALLOWANCE_MCCU} milli-CU left"
              f"{' (estimated from use since the last reading)' if a['estimated'] else ''}, refills {a['refill_at']}")
    if v["next_ask"]:
        print(f"  next ask: {v['next_ask']}")


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    sub = p.add_subparsers(dest="command", required=True)
    s = sub.add_parser("status")
    s.add_argument("--quota", action="store_true", help="with nothing assigned, hold a CPU runtime a moment to read the allowance")
    s.add_argument("--accelerator", default="V5E1")
    a = sub.add_parser("ask")
    a.add_argument("accelerator", choices=sorted(TPUS | GPUS | {"NONE"}))
    a.add_argument("--name", default="", help="the CLI session name a grant is registered under (default: the accelerator's)")
    a.add_argument("--timeout", type=float, default=300, help="seconds to wait for a slow grant")
    i = sub.add_parser("import-cli-log")
    i.add_argument("--log", default=CLI_LOG)
    g = sub.add_parser("log")
    g.add_argument("--last", type=int, default=30)
    args = p.parse_args(argv)
    now = datetime.now(timezone.utc)

    if args.command == "log":
        for r in read_record()[-args.last:]:
            print(json.dumps(r))
        return 0
    if args.command == "import-cli-log":
        with open(args.log, encoding="utf-8", errors="replace") as f:
            found = merge(read_record(), cli_log_events(f))
        append(found)
        print(f"{len(found)} records added from {args.log}")
        return 0

    state = client()
    if args.command == "ask":
        record, session = ask(state, args.accelerator, args.name or args.accelerator.lower(), args.timeout)
        found = [record]
        if session is not None:
            found.append(quota_of(ccu_info(state), datetime.now(timezone.utc)) | {"via": "probe"})
        append(found)
        for r in found:
            print(json.dumps(r))
        return {"granted": 0, "refused": 3}.get(record["answer"], 4)

    found = [quota_of(ccu_info(state), now) | {"via": "probe"}]
    if args.quota and found[0]["assignments"] == 0:
        record, session = ask(state, "NONE", "quota-read", 120)
        found.append(record)
        if session is not None:
            found.append(quota_of(ccu_info(state), datetime.now(timezone.utc)) | {"via": "probe"})
            found.append(release(state, session))
    append(found)
    for r in found:
        print(json.dumps(r))
    show(verdict(read_record(), args.accelerator, datetime.now(timezone.utc)), args.accelerator)
    return 0


if __name__ == "__main__":
    sys.exit(main())
