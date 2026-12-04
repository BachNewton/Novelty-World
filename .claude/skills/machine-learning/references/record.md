# The record: what a session leaves, and how the next one reads it

Learning work here outlives every session that does it. A line runs for weeks, each session starting from what the last wrote, and the record is the only thing that crosses. It has failed in a particular way: a session's conclusion, once written, was read by the next as a fact. A trainer's health number was written down as proof that its learning signal was sound, and stood for six days while the signal was built wrong; a figure for how long a turn is was three times too large and two runs were designed on it; a provisional rating was carried forward in a hand-off after the ladder had measured it 184 lower. Every one of these was corrected, and each time by the same three things: the owner telling a session to doubt the docs, a reviewer given the data without the conclusion, or a session's own number contradicting the page. None was caught by a session that simply read the doc and carried on. So the record is built to be checked, and checking is part of the work, never a favour the owner has to ask for.

## Two documents, not one

A line's design doc has two parts, and they are kept apart.

- **The state page** comes first and stays short enough to read in five minutes. It says where the line stands now: what is measured, what is inferred from the measurements, what is assumed, what is open, and the next decision with the reading that will make it. It is rewritten as the line moves, as if it had always said what it says; it is not a history.
- **The log** follows: one entry a run or a reading, in order, each with its plan and predictions as written before the run, what was read, and the verdict. It is append-only. An entry that a later finding undermines gets a note saying so and pointing at the finding; it is never rewritten to agree.

A session reads the state page, then the log's entries for the runs in flight and the last few read. It does not need the rest to start, and a doc that can only be understood by reading a hundred pages of log has no state page.

## What a claim carries

Anything on the state page that a later decision could rest on is written with:

- **Its class.** *Measured*: a number with its interval, the cases or games behind it, how many seeds, and where it lives (a run folder, a readings file, the command that reproduces it). *Inferred*: a reading of measurements, with the measurements named and the step from them to it spelled out. *Assumed*: taken on because something had to be, with what would test it. Only a measured claim read on more than one seed is built on without a second look.
- **What it rules out, and what it doesn't.** A reading rules a cause out only if it would have read otherwise with the cause present; say what it would have read. "The value head explains 96%" ruled out nothing, because the head was being scored against targets made of its own predictions.
- **What it was read through.** The trainer, the ruler, the engine and their versions are instruments. When one is found faulty, every claim read through it is found and marked unverified in the same change, before anything else is built: a conclusion about a league's make-up that was read on a trainer with a broken bootstrap is not a conclusion about the league.
- **Its scope.** The net, the recipe, the opponents, the table size, the cap it was read at. "From-scratch policy gradient reached its ceiling" was read by later sessions as "policy gradient is done", and was nearly acted on.

A sentence without these is a note, and the next session treats it as one.

## The second reader

A session that has worked a problem for hours believes its own account of it. So a conclusion that redirects the line (a cause confirmed or ruled out, a lever dropped, a plateau declared, a fork to brief) is read by someone who didn't reach it, before it goes on the state page:

- **A fresh agent, given the question, the run folders and the code, and not the conclusion.** Its brief asks it to answer the question from the data, then to say what the data doesn't support. Handed the conclusion, it confirms it; handed the logs, the record's reviewers found a run that had changed two things, a sign that was an artifact of the league filling up, and a share that was twice what the plan said.
- **It re-derives the numbers the conclusion rests on** from the run folders, not from the doc's tables.
- **It costs tokens, not nights**, and it is cheapest before the run it would have stopped. The plan for a run that costs more than an evening gets the same reader: one agent asked to find the reason the run can't answer its question.

The same holds at a session's start. Before building on the state page, the session re-derives the one number its own plan depends on, and reads the measurements before the interpretations, forming its own account of them first. Agreement after that is worth something; agreement before it is inheritance.

## The hand-off

A session that ends leaves the next one a pointer, not a summary: the line's doc, the runs in flight and the owner's rulings. Conclusions are not restated in the hand-off, where they arrive as instructions; they are on the state page, with their evidence, where they arrive as claims. A hand-off that says "size is the lever" has decided the next session's work; one that says "the size readings are in the log under t4, unread on a second seed" has not.

## Runs in flight

- **A run exists only if the doc says so**: its plan before it is launched, and a row in the state page's table of runs in flight naming where it runs, what it decides, when it should answer and the command that fetches it. A session that finds a row fetches and reads it before anything else, and removes it when read.
- **A failure reaches a session within minutes, or the run isn't unattended.** A job chained behind another checks that the first succeeded; a scheduled check that can't reach the service says so where the owner will see it. Twelve hours of failed checks, and four days behind a chained job that had died, were both silent.
- **A run on a machine with a queue is rehearsed first** where it starts in minutes: the same command at a small size through its first iteration, a checkpoint, a resume and its reading. What can fail in the first ten minutes must fail in the rehearsal. Two and a half days went to one substrate's queue for runs that died before their first iteration.
- **A reading is designed to finish.** A tool that plays games in step writes its tally as it goes and saves its place, and the reading's size is chosen so its slowest games end inside the window: a search's reading was started four times over ten days and never read, because its last games ran ten times longer than its first.
- **The session doesn't wait.** A run in flight leaves the session free for whatever needs no machine: the audit of the last run's logs, the position-level reading of a checkpoint already on disk, the plan's second reader, the next run's rehearsal. A session with nothing to do but wait ends its turn with what is in flight and when it answers.

## Analyses are kept

An analysis that answered a question once will be asked again. Its script goes in the project's package beside the trainer, named for the question, and its finding goes in the log the day it is made. Findings left in a scratch folder are lost to the next session however good they were: a measurement of how much of a search's choice was noise, and of what the net it searched was still getting wrong, stayed in a folder of one-off scripts and out of the plan, and the line went on to six more runs of a recipe that measurement said was spent.
