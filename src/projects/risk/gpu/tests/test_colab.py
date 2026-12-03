"""The Colab record: how the CLI's log becomes asks and readings, and the state read from them. A
misread here sends a session to ask all night when the allowance is spent, or to wait a day when a
chip was a half hour away, which is the cost `docs/colab.md` was written to end."""

import time
from datetime import datetime, timezone

from riskgpu.colab.probe import cli_log_events, verdict


def stamp(utc: str) -> str:
    """A UTC time as the CLI's log writes it: this machine's local time."""
    t = datetime.strptime(utc, "%Y-%m-%d %H:%M:%S").replace(tzinfo=timezone.utc).timestamp()
    return time.strftime("%Y-%m-%d %H:%M:%S", time.localtime(t)) + ",000"


def request(utc: str, method: str, url: str, status: int, body: str) -> list[str]:
    s = stamp(utc)
    return [f"{s} - colab_cli.client - DEBUG - Request: {method} {url}",
            f"{s} - colab_cli.client - DEBUG - Response: {status} X",
            f"{s} - colab_cli.client - DEBUG - Response Headers: {{}}",
            f"{s} - colab_cli.client - DEBUG - Response Body: )]}}'", body]


ASSIGN = "https://colab.research.google.com/tun/m/assign?nbh={}&variant=TPU&accelerator={}"
GET_BODY = '{"acc":"v5e1","nbh":"x","p":false,"token":"t","variant":"TPU"}'
REFUSED = '{"endpoint":"","sub":0,"subTier":0,"outcome":2,"variant":0,"machineShape":0,"accelerator":""}'
GRANTED = '{"endpoint":"tpu-v5e1-a","fit":3600,"variant":2,"accelerator":"V5E1","runtimeProxyInfo":{}}'
CCU = ('{"currentBalance":0,"consumptionRateHourly":3.26,"assignmentsCount":1,"eligibleGpus":["T4"],'
       '"ineligibleGpus":["A100"],"freeCcuQuotaInfo":{"remainingTokens":"6000","nextRefillTimestampSec":%d},'
       '"eligibleTpus":["V5E1"],"ineligibleTpus":["V6E1"]}')


def test_the_cli_log_reads_as_asks_grants_and_readings():
    refill = int(datetime(2026, 11, 30, 21, 16, 26, tzinfo=timezone.utc).timestamp())
    lines = []
    # A refusal the CLI retried three times: one ask, four POSTs, outcome 2.
    for i, t in enumerate(["21:00:00", "21:00:10", "21:00:30", "21:01:10"]):
        lines += request(f"2026-11-29 {t}", "GET", ASSIGN.format("aaa", "V5E1"), 200, GET_BODY)
        lines += request(f"2026-11-29 {t}", "POST", ASSIGN.format("aaa", "V5E1"), 503, REFUSED)
    # A slow grant: the POST never answers, the reconciling GET finds the runtime.
    lines += request("2026-11-29 21:15:00", "GET", ASSIGN.format("bbb", "V5E1"), 200, GET_BODY)
    lines += [f"{stamp('2026-11-29 21:15:00')} - colab_cli.client - DEBUG - Request: POST {ASSIGN.format('bbb', 'V5E1')}",
              f"{stamp('2026-11-29 21:17:00')} - colab_cli.client - WARNING - Assignment request failed; retrying in 10s"]
    lines += request("2026-11-29 21:17:10", "GET", ASSIGN.format("bbb", "V5E1"), 200,
                     '{"endpoint":"tpu-v5e1-b","runtimeProxyInfo":{}}')
    lines += request("2026-11-29 21:17:20", "GET", "https://colab.research.google.com/tun/m/ccu-info", 200, CCU % refill)
    # A tier refusal, then a quick grant, then Colab dropping it.
    lines += request("2026-11-29 22:00:00", "POST", ASSIGN.format("ccc", "V6E1"), 400, "<html>Error 400</html>")
    lines += request("2026-11-29 22:10:00", "POST", ASSIGN.format("ddd", "V5E1"), 200, GRANTED)
    lines += [f"{stamp('2026-11-29 23:00:00')} - websocket - ERROR - Connection to remote host was lost. - goodbye"]
    # A POST that never answered and wasn't retried; its runtime shows only when it is released.
    lines += [f"{stamp('2026-11-29 23:10:00')} - colab_cli.client - DEBUG - Request: GET {ASSIGN.format('eee', 'V5E1')}",
              f"{stamp('2026-11-29 23:10:00')} - colab_cli.client - DEBUG - Response: 200 OK",
              f"{stamp('2026-11-29 23:10:00')} - colab_cli.client - DEBUG - Response Body: )]}}'", GET_BODY,
              f"{stamp('2026-11-29 23:10:01')} - colab_cli.client - DEBUG - Request: POST {ASSIGN.format('eee', 'V5E1')}"]
    lines += request("2026-11-29 23:40:00", "POST", "https://colab.research.google.com/tun/m/unassign/tpu-v5e1-c", 204, "")

    events = cli_log_events(lines)
    asks = [e for e in events if e["kind"] == "ask"]
    assert [(a["accelerator"], a["answer"]) for a in asks] == [
        ("V5E1", "refused"), ("V5E1", "granted"), ("V6E1", "not-entitled"), ("V5E1", "granted"), ("V5E1", "granted")]
    assert asks[4]["endpoint"] == "tpu-v5e1-c" and asks[4]["late"]
    assert asks[0]["posts"] == 4 and asks[0]["outcome"] == 2 and asks[0]["at"] == "2026-11-29T21:00:00Z"
    assert asks[1]["endpoint"] == "tpu-v5e1-b" and asks[3]["endpoint"] == "tpu-v5e1-a"
    (account,) = [e for e in events if e["kind"] == "account"]
    assert account["remaining_mccu"] == 6000 and account["refill_at"] == "2026-11-30T21:16:26Z"
    assert "V6E1" in account["ineligible"] and "V5E1" in account["eligible"]
    assert [e["how"] for e in events if e["kind"] == "end"] == ["lost", "stopped"]


def record_of(*rows) -> list[dict]:
    return sorted(rows, key=lambda r: r["at"])


READING = {"at": "2026-11-29T21:16:00Z", "kind": "account", "rate": 3.26, "assignments": 1, "eligible": ["T4", "V5E1"],
           "ineligible": ["V6E1"], "remaining_mccu": 6000, "refill_at": "2026-11-30T21:16:00Z"}


def utc(s: str) -> datetime:
    return datetime.strptime(s, "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=timezone.utc)


def test_a_day_of_tpu_spends_the_allowance_until_its_refill():
    # Nov 29: about two hours of the chip from 21:16, released at 23:16; asked again at once.
    rec = record_of(READING,
                    {"at": "2026-11-29T21:15:30Z", "kind": "ask", "accelerator": "V5E1", "answer": "granted", "endpoint": "e1"},
                    {"at": "2026-11-29T23:16:00Z", "kind": "end", "how": "stopped", "endpoint": "e1"},
                    {"at": "2026-11-29T23:17:00Z", "kind": "ask", "accelerator": "V5E1", "answer": "refused", "outcome": 2})
    v = verdict(rec, "V5E1", utc("2026-11-30T03:00:00Z"))
    assert v["state"] == "spent" and v["next_ask"] == "2026-11-30T21:16:00Z"
    # Past the refill the record says nothing against asking, and doesn't know what came back.
    after = verdict(rec, "V5E1", utc("2026-11-30T21:20:00Z"))
    assert after["state"] == "ask" and after["allowance"]["remaining_mccu"] is None


def test_a_refusal_with_the_allowance_left_is_a_chip_to_ask_for_again_soon():
    # Twenty minutes of the chip, then a refusal: most of the allowance is left.
    rec = record_of(READING,
                    {"at": "2026-11-29T21:15:30Z", "kind": "ask", "accelerator": "V5E1", "answer": "granted", "endpoint": "e1"},
                    {"at": "2026-11-29T21:36:00Z", "kind": "end", "how": "stopped", "endpoint": "e1"},
                    {"at": "2026-11-29T22:00:00Z", "kind": "ask", "accelerator": "V5E1", "answer": "refused", "outcome": 2})
    v = verdict(rec, "V5E1", utc("2026-11-29T22:05:00Z"))
    assert v["state"] == "no-chip" and v["next_ask"] == "2026-11-29T22:30:00Z"
    assert 4800 < v["allowance"]["remaining_mccu"] < 5000
    assert verdict(rec, "V6E1", utc("2026-11-29T22:05:00Z"))["state"] == "entitled-not"
