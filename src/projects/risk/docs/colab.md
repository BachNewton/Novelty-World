# Rehearsing on Colab's free TPU

Google Colab gives this account, free of charge, one TPU v5e chip (`V5E1`: 16 GB on the chip, a 24-core host with 47 GB) or a T4, each started in seconds. It is where a TPU job is rehearsed before it goes to Kaggle's queue of a day (`ideas/tpu.md`), and where a one-chip reading is taken. Whether a chip is given, and for how long, follows rules that can be read and planned on: a daily allowance this account spends, which Colab reports when asked, and refusals with allowance left, seen from noon into the evening US Pacific, which Colab's own page calls usage limits and Colab doesn't report. `gpu/riskgpu/colab/` drives it from here, run in WSL from `src/projects/risk/gpu/`: `probe.py` says which state the account is in and keeps the record of every ask (`attempts.jsonl`, committed), and `run.py` runs a session's jobs.

Every claim below is marked: **measured**, with the asks in `attempts.jsonl` (a person's asks through the page as `via` `browser`) or the reading it rests on; **documented**, with the Google page or code it comes from; or **inferred**, with the step from the measurements spelled out.

## How we connect

- **Google's own Colab CLI** (`google-colab-cli` 0.8.0, Apache-2.0, github.com/googlecolab/google-colab-cli), in a virtualenv of its own in WSL's `Ubuntu-24.04` (`~/.venvs/colab`), since it runs on Linux and macOS only. The dotfiles' WSL setup script records the install. The owner signed in once with Google's OAuth flow; the token lives in a plain-text file keyring (`keyrings.alt`), as WSL has no desktop keyring.
- **What it asks.** The CLI speaks Colab's "tunnel" API on `colab.research.google.com/tun/m/`, the requests Colab's own page makes: `assign` (a GET for a token, then a POST that returns a runtime or a refusal), `assignments`, `unassign` and `ccu-info` (the account's usage). Code runs through the runtime's Jupyter kernel (`colab exec`), and files move through its contents API (`colab upload`, `colab download`).
- **It is meant for this.** Google announced the CLI for "both developers and AI agents" and says it "can easily be used by Claude Code, Codex, and other agents" (developers.googleblog.com, "Introducing the Google Colab CLI"); its README lists "headless automation, and AI agent integrations". Documented. Its README also says Colab's terms of service apply to it.
- **It is about to change.** The maintainers announced CLI 1.0, which moves to Colab's public API: every user runs `colab auth` again and creates a Google Cloud quota project, and the tunnel API "will likely be turned down soon to prevent abuse" (google-colab-cli issue 289). Documented. The public API names a refusal's reason (`QUOTA_EXCEEDED_USAGE_TIME`, `TOO_MANY_ACTIVE_RUNTIMES`, an accelerator unavailable; Google's VS Code extension, `src/colab/client/v2/index.ts`), where the tunnel answers every refusal with the same code (below). `probe.py` is written against 0.8 and refuses to run on another version; moving it to 1.0 is a job for when 1.0 ships.

## What Colab's terms allow

Colab's FAQ lists what is restricted (research.google.com/colaboratory/faq.html, "Which activities are restricted"). Documented:

- **On every runtime**, among others: "using multiple accounts to work around access or resource usage restrictions" and "employing techniques such as containerization to circumvent anti-abuse policies".
- **On free runtimes**, which "may be terminated at any time without warning": "remote control such as SSH shells, remote desktops", "bypassing the notebook UI to interact primarily via a web UI", "chess training" and "running distributed computing workers". These apply only without a positive compute-unit balance.
- **"Colab prioritizes users who are actively programming in a notebook."** Whether a scripted client is ranked lower is not said. What the page sends that the CLI doesn't is below ("A person's ask, beside the script's").

What we do, and so what the tools do: one account; Google's own client; `exec`, `upload` and `download`, never `colab ssh` (a remote shell) on the free tier; no activity faked to hold a runtime; one request an ask, no faster than the record says is worth it (below). **The owner's ruling on "chess training": rehearsals and training are both fine on the free tier.** Its cost, said once: Google's terms name chess and say no more, so if Google reads self-play training of another game the same way, the account's free tier is at Google's discretion. In practice the allowance keeps it small whatever the terms allow: at most about 1 hour 50 minutes of one chip a day, and less in the days after a spend, is a rehearsal's or a reading's worth, not a training run's.

## What decides an answer

### How the answers look

Measured over every ask since the CLI was installed on 25 November (`attempts.jsonl`, imported from the CLI's own debug log, `~/.config/colab-cli/colab.log`): 123 refused asks, 10 grants of the chip, 2 of a T4, 2 of a CPU runtime.

- **A grant** answers in one to three seconds, or the POST hangs for minutes while the machine is made ready. The CLI stops waiting after 120 seconds (and asks again up to three more times, 10, 20 and 40 seconds apart), and the runtime may land anyway: five grants of the chip came slowly, and on 1 December a T4 was assigned after the CLI had reported a timeout and was left running unseen. `probe.py` waits 300 seconds for the reply and then reads the list of runtimes assigned.
- **A refusal** is HTTP 503 in under a second with a JSON body, `{"endpoint": "", "outcome": 2, …}`, never an empty one: the CLI keeps only the status line. Every one of the 123 refusals carries `outcome` 2, whether the allowance was spent or not, so the answer alone can't tell those apart.
- **400** is an accelerator the tier can't have: `V6E1`, nine times. `ccu-info` lists the account's accelerators as eligible (`T4`, `V5E1`) and ineligible (`V6E1`, `L4`, `G4`, `A100`, `H100`), so this needs no asking.
- **412** is a runtime of that kind already assigned: a second T4 on 25 November, and a chip on 2 December while an unseen one was held. A T4 and the chip were held together on 25 November.

### What Colab's own page makes of a refusal

Colab's notebook page reads the same answer and turns it into a dialog; its code, as served to the page on 3 December, says which (documented):

| The answer | The page says |
|---|---|
| `outcome` 2, asking for an accelerator | "Cannot connect to TPU backend. You cannot currently connect to a TPU due to usage limits in Colab", linking the FAQ's usage limits |
| any other `outcome`, asking for an accelerator | "No backend with TPU available. Would you like to use a runtime with no accelerator?", linking the FAQ's GPU availability |
| `outcome` 5 | "This account has been blocked from accessing Colab runtimes due to suspected abusive activity", with a way to appeal |
| 412 | "You have too many active sessions" |
| 503 asking for no accelerator | "Sorry, no backends available. Please try again later." |

So every refusal we have had is, in Colab's own words, a usage limit: never a chip short, and never a block. The FAQ says what a usage limit is no further than this: Colab has "dynamic usage limits that sometimes fluctuate", and "overall usage limits as well as idle timeout periods, maximum VM lifetime, GPU types available, and other factors vary over time" and are not published (faq.html#usage-limits, documented). The reported allowance is one such limit; the refusals with allowance left (below) are another, which Colab doesn't report.

### A person's ask, beside the script's

The owner suspected that Colab sees a script's asks and ranks them lower: in his words, "when we are away for a while we can connect on our first try but then every try after that we get refused and whenever we set up a loop to keep checking we never get let in again".

- **The record doesn't show a script shut out** (measured). The first ask for the chip after six hours or more without one was granted 3 times in 7. Repeat asks were granted, four in 83 minutes on 29 November and four on the morning of 2 December, and on 2 December a grant came after 8 refusals in a row. After each of the two long refused nights, the next ask was granted, and CPU runtimes were granted to the script in the minutes the chip was refused. Every ask in it was the script's, though, so "no" for everyone and "no" for a script looked the same.
- **The page sends what the CLI doesn't** (documented, from the page's code): with every ask, a BotGuard response and a reCAPTCHA v3 score, and when the token request's reply carries `p` true, a reCAPTCHA challenge the person must pass before the ask is sent. The CLI sends none of these. Colab has never asked it for the challenge: `p` was false in all 474 token replies in the CLI's log (measured). So Colab has what it would need to tell the two apart, and has not challenged the script.
- **Asked by hand at the moments the script was refused, the page was refused too** (measured, 3 December, with 2,446 milli-CU of allowance left, nothing assigned and no grant in between). In the app's browser, signed in as the CLI is, on Google's TPU example notebook with the runtime set to the v5e chip, Connect was refused with the usage-limits dialog at 23:04, 25 minutes after the script's refusal at 22:39, and again at 23:12, seconds after the script's refusal at 23:12. Neither cost anything: the allowance read the same after.

Inferred: at least when the chip is refused with allowance left, the refusal isn't the script's, since a person's ask through the page, with everything the page sends, was refused the same way at the same moment. It doesn't rule out a script ranked lower when Colab has some chips to give and not others; that would show as a person granted where the script, a minute before, was refused. The browser the app drives is a real one but driven by an agent, so its reCAPTCHA score may be lower than the owner's own browser's would be.

### The daily allowance

- **Colab keeps a free allowance and reports it.** `ccu-info` carries `freeCcuQuotaInfo`: `remainingTokens`, "remaining free usage allowance in milli-CCUs", and `nextRefillTimestampSec`, "Next free quota refill timestamp (epoch) in seconds" (documented: Google's VS Code extension, `src/colab/client/v1/api.ts`, whose status bar turns them into "your server(s) may last up to Xh Ym"). It is in the answer only while a runtime is assigned. The CLI's `colab usage` drops it; `probe.py` keeps it.
- **A full allowance is 6 compute units** (measured: 6,000 milli-CU read as use began on 25 and 29 November, each after days unused). The runtimes draw on it at the rates `ccu-info` reported with each assigned alone (measured): **the chip 3.26 compute units an hour, a T4 1.24, a CPU runtime 0.08**. So a full allowance is about **1 hour 50 minutes of the chip**, or 4 hours 50 minutes of a T4, or a mix: the chip and the T4 draw on the same allowance. A CPU runtime costs next to nothing.
- **It refills on a 24-hour clock, and a refill need not give it all back.** Colab gives the next refill time (measured). The clock has each time been set 24 hours after a runtime was granted: 09:15 on 26 November after a T4 at 09:13 on the 25th, 21:16 on 30 November after the chip at 21:15 on the 29th, and 21:31 on 3 December after a runtime that landed at about 21:31 on the 2nd. At the one refill read on both sides, 21:31:12 on 3 December, the allowance went from 246 to 2,446 milli-CU, not to 6,000, and the next refill moved to 21:31:12 the day after (measured, with nothing used between the two readings). Inferred: a refill gives back part of what was spent, so a spent allowance takes more than a day to come back whole, as the two read whole had been unused for three days and more. What sets the amount (a fixed amount a day, or the use older than a day) is open, so `probe.py` reads the allowance after a refill rather than assume it.
- **When the allowance runs out, Colab takes the runtime and refuses accelerators until a refill.** Measured on 2 December: the chip's connection dropped at 23:19 and its runtime was gone; the next morning's reading, with nothing used since, put the allowance at 246 of 6,000 milli-CU, about four minutes of the chip. On 25 November a T4 was dropped after about 4 hours, its window's use by then about 6.9 compute units at the rates above. A CPU runtime is still granted with the allowance spent (measured at 246 left).
- **The three long refusal spells were our own allowance, spent by our own use the same day.** Each began when the window's use reached about 6 compute units, and each ended, as far as anyone watched, before its refill:

| Window (UTC) | Used before the refusals, at the rates above | Refused | Refill |
|---|---|---|---|
| 25 Nov 09:15 | 6.9: a 4-hour T4 test of how long a session lasts (5.0), half an hour of the chip (1.8) | 43 asks, 22:21 to 06:00 | 26 Nov 09:15 |
| 29 Nov 21:16 | 6.2: four sessions of the chip, the last 93 minutes of a search reading and a recording | 37 asks, 00:12 to 07:27, from the minute the last was released | 30 Nov 21:16 |
| 2 Dec 21:31 | 5.75 by Colab's own count: a rehearsal (4.5) and a runtime that landed after the CLI gave up, held unseen for about 23 minutes (1.25, inferred from Colab's count against the record) | 11 asks, 23:19 to 01:24, and one at 20:43 on 3 Dec | 3 Dec 21:31 |

### Refused with allowance left

The chip has also been refused with the allowance not spent (measured):

- **1 December**, 19:58 to 21:03 UTC: 9 asks, with nothing used for 44 hours, and a T4 and a CPU runtime granted in the same minutes.
- **2 December**, 20:15 to 21:30 UTC: 7 asks, the chip granted at 21:31.
- **3 to 4 December**, from 21:32 UTC, a minute after a refill that left 2,446 milli-CU (about 45 minutes of the chip), to 03:39 UTC: 14 asks by `run.py`, half an hour apart, and a person's 2 through the page (above), every one refused with `outcome` 2. Nothing was used through those six hours but two CPU runtimes' few seconds, the allowance read 2,446 at both readings, and no refill came; the next is at 21:31 UTC on 4 December. The asking stopped after the 03:39 UTC ask (19:39 US Pacific), so the search's rate on the chip, staged as that session's jobs, is still unmeasured.

Colab's page calls these usage limits, not a chip short. Which limit is open, and the six-hour spell narrows it (inferred, from the timings above):

- **A limit on the use of the past 24 hours is ruled out.** The last of the chip's use ended at 23:19 UTC on 2 December, and the chip was still refused four hours after that use was a day old.
- **A minimum allowance the chip needs fits every spell.** None is known to have had the allowance whole, and the six-hour one held 2,446 throughout.
- **A limit that tightens in the US's busy hours fits less well.** Every refusal with allowance left fell between noon and about 7:40 pm on the US west coast, and every chip Colab has given us was in us-west4 (the runtimes' names); but chips were also granted at 13:15 and 13:31 Pacific, on a Sunday and a Wednesday, inside those hours.

**The reading that tells them apart:** one ask in the US night, 07:00 to 14:00 UTC, before the next refill, with the allowance as it is. A grant rules out a minimum above 2,446 milli-CU; a refusal there, outside every busy hour, leaves the minimum allowance as the one explanation that fits. The chip has been granted at 09:12 to 12:10 UTC, 21:15 to 22:40 UTC (a Sunday) and about 21:31 UTC (a Wednesday).

### How long a runtime lives

Google says a free notebook runs "at most 12 hours, depending on availability and your usage patterns", that "runtimes will time out if you are idle", and that without a paid plan "execution will be interrupted when user interaction ceases" (FAQ and pricing page). Documented. Measured: no runtime of ours has ended other than by our own stop or the allowance running out, the longest a T4 at about 4 hours with the CLI's connection open the whole time. For the chip the allowance is the limit: about 1 hour 50 minutes from a full one. A grant's reply carries `fit`, 1,800 for a T4 and 3,600 for the chip, which no source defines; an idle timeout in seconds is a guess.

## Which state we are in, and when to ask

```bash
python -m riskgpu.colab.probe status --quota    # ~/.venvs/colab/bin/python, in WSL
```

It reads the account, and with nothing assigned holds a CPU runtime for about five seconds to read the allowance, then says one of:

| State | What it means | When to ask |
|---|---|---|
| `ask` | nothing in the record says no | now |
| `spent` | under six minutes of the chip left until the refill | at the refill time it prints, not before, and read it then |
| `limited` | refused within two hours with allowance left: a usage limit Colab doesn't report | every half hour |
| `assigned` | a runtime of that kind is held now | not: use it or release it |
| `entitled-not` | the tier can't have it | never |

**Asking.** Nothing says an ask counts against the account: Google's terms and code are silent on it, and Google's own VS Code client reads the account every minute while it is connected. But a spent allowance comes back only at its refill, so an ask before it is wasted: the drivers sent 443 refused POSTs, most of them on the two long nights, asking a question the allowance had already answered. So: one POST an ask (`probe.py ask`), never the CLI's three retries, which add nothing a minute later; no ask before the refill when spent; one every half hour when refused with allowance left. `run.py` asks at that cadence by itself.

## A session

```bash
python -m riskgpu.colab.run <name> [--accelerator V5E1] [--hours 10] [--ship <path> ...] \
    --job "<module> <its arguments>" [--job ...]
```

- **`run.py`** asks at the record's cadence for up to `--hours`; once granted it ships the GPU package's code, the board, the blitz tables and every `--ship` path as one archive in 16 MB parts (larger single uploads through the CLI have failed), runs the jobs in turn as `python -m <module>` in the runtime's copy of `gpu/`, each in its own working folder, and brings each job's files home to `runs/colab/<name>/<i>/` as it ends, before the next starts. It releases the runtime at the end and records every ask, grant and end. Exit 0 is every job run; 3, no runtime within the hours; 5, the runtime lost part way, the finished jobs home; 6, a job failed and the rest ran.
- **What survives a cut: only what has come home.** A runtime Colab takes back is gone with its disk. So a job writes what it keeps into its working folder, and a long job saves its place there and prints as it goes.

The playbook, each line from something that went wrong:

1. **Read the state before asking** (`status --quota`). A night of asks before a refill is a night lost: two were.
2. **One session an allowance, planned as a block.** About 1 hour 30 minutes of the chip from a full allowance, leaving the four minutes Colab cut at, and after a spend what the refill gave back, read before planning. Each new session ships the code again and recompiles every program (16 to 113 seconds each, measured in `ideas/tpu.md`); 29 November's allowance was spent in four sessions, and 2 December saw six runtimes.
3. **Nothing else on the account that window.** The chip and a T4 draw on one allowance: the 25 November T4 test spent five of that day's six compute units, and the chip was refused all night.
4. **Stage the jobs before the chip is granted**, cheapest and most decisive first, so a cut costs the last and least: `run.py`'s `--job`s, in order.
5. **Never leave a runtime nobody asked for.** A grant can land after the client has given up; one held unseen on 2 December spent a fifth of that window. After any ask that timed out, `colab sessions` shows it, and `colab stop` releases it (`probe.py` checks by itself).
6. **A job that is silent for long is a job lost.** `colab exec` gives up on a job that prints nothing for its `--timeout` (30 seconds by default): 29 November's recording, run with 3,000, was dropped after 50 silent minutes of the chip, and its output never came home. `run.py` waits without that limit, so a job prints its progress and bounds its own time (`record.py --hours`), or a hung one holds the chip until the allowance ends.
7. **A Kaggle-bound job is rehearsed on Kaggle's software**: JAX 0.11.2 with libtpu 0.0.48.1, the pair `tpu/session.py` installs, at one Kaggle chip's share of the batch. Colab's own libtpu (0.0.50) compiled the trainer that Kaggle's old one blew up on (`ideas/tpu.md`), so a rehearsal on Colab's stock software would have passed the job that died.

## When refused

- **`spent`:** part or all of the allowance is back at the printed refill time; read it then (`status --quota`), and do the work that needs no chip until then.
- **`limited`:** ask every half hour (`run.py --hours` does it), or plan the session for the US night; chips were granted there. Asking by hand in the page doesn't get round it.
- **A rehearsal that can't wait for either:** the CPU over eight simulated devices catches logic, shapes, resume and the host memory of tracing (the tests run there); only a real chip with Kaggle's libtpu catches the compile faults that cost Kaggle sessions.

## Is Colab the right rehearsal machine?

**The question:** where is a TPU job rehearsed before it goes to Kaggle's queue of a day, at no cost?

What a rehearsal must catch decides it. The two Kaggle sessions that died were killed by the old libtpu's compile blowing up the host's memory: only a real TPU running Kaggle's libtpu shows that, and the same program compiled cleanly on eight simulated CPU devices and on Colab's own libtpu. Everything else that has failed a TPU run first (shapes, logic, resume, the host memory of tracing) shows on any JAX backend; how large a batch a chip's 16 GB holds shows only on a chip.

| Option | What it catches | What it costs | Main risk |
|---|---|---|---|
| **A. Colab's free chip, read and planned** (this doc) | everything, Kaggle's libtpu faults included once its versions are pinned, at one Kaggle chip's share | at most about 1 hour 50 minutes of the chip a day, less in the days after a spend, at refill times read in advance | refusals for usage limits with allowance left, from noon into the evening US Pacific (a spell of six hours seen) |
| **B. The CPU over eight simulated devices** | logic, shapes, the split over eight chips, resume, the host memory of tracing; already the tests' substrate | the laptop's cores; slow at a real batch | blind to libtpu and to a chip's memory |
| **C. JAX on CUDA on the eGPU, in WSL** | what B catches, at a real batch in minutes rather than hours | an eGPU slot through the machine's budget; JAX's CUDA build to install in WSL, untried | a different XLA backend: blind to libtpu, so no closer to a TPU than B |
| **D. Kaggle's own hours** | everything, on the real eight chips | the first minutes of a session: a day in the queue, and the week's 20 TPU hours | a day lost for each fault: two and a half days went that way |

Modal's GPUs would be C at a price, from a monthly credit already committed, so they are not an option here. Colab's paid tier (Pay As You Go, €11.61 for 100 compute units at this account's price) would buy about 30 hours of the chip and lift the free tier's restrictions; the budget is free, so it is out.

**Recommendation: B for the logic, always, and A for what only a chip shows**: the compile and the memory of the job's programs on Kaggle's libtpu at one Kaggle chip's share, inside one day's allowance, before every first push of a new program to Kaggle. C is not worth building for rehearsal: it is B made faster, and B's slowness has not yet cost a run. What would change it: a fault that shows only on all eight chips at once, which a one-chip rehearsal can't reach (then D, deliberately small, is the rehearsal); or asks at refill times refused with the allowance read whole, more than once, which would mean A can't be planned on.

## Open questions, and the reading that settles each

- **What a refill gives back.** On 3 December, 2,200 of the 5,754 milli-CU spent. The next refill, at 21:31 on 4 December, read on both sides with `status --quota`, gives a second reading.
- **Which usage limit refuses the chip with allowance left.** One ask in the US night, 07:00 to 14:00 UTC, before a refill, with the allowance read (above).
- **Whether a script is ranked below a person when some chips are free.** A person's ask through the page made the minute after a script's refusal, at a time the chip is being granted.
- **The hours the chips run short.** The record, as asks accumulate; nothing needs running for it.
- **What `fit` is.** Moot once CLI 1.0's public API names a runtime's limits.
