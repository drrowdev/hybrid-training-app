# ADR 0113: What the coach is given and what it writes are held to the athlete's record

Date: 2026-12-18
Status: Built and tested offline (unit tests on synthetic athletes, a held-out athlete where a number was changed). No migration. The layout changes below have not been run against the real model.

## Why

An audit of the Coach (GPT-6.3 Astra) found five places where what the athlete said or did did not reach, or did not bind, what the coach reads and writes. Each was checked in code before it was changed.

## Decisions

**Amendment 2026-12-19.** Fusion reads completed app sessions independently of the twelve-week summary. Both sources use the requested calendar window. Before the first observation, and for empty weeks beyond a known failed sync, missing coverage is not measured zero training. Within coverage, zero means no recorded minutes, not proof of rest. Saved watch links take precedence, then same-sport and nearby starts, then the existing same-day duration fallback. Only an assigned pair suppresses an app session.

Season changes, week layouts and both swim calls receive the same compact comparison of watch performance, steady-session efficiency and athlete-rated effort. Efficiency stays behind both health and Garmin sharing; no raw rating IDs are sent. These are inputs, not a verdict on readiness. Scripted requests exercise the evidence reaching the calls, not the quality of a real model's prescriptions.

**A watch activity is not the app session next to it unless it could be.** `watchLinks` took an app session and a watch activity as one whenever they started within 30 minutes, whatever the sport, so a lift logged 25 minutes before a 40-minute run took the run's place in the week and the run's minutes with it. An app session with sets is a lift and is not a watch run, ride, swim or walk; cardio of one sport is not an activity of another. Two that cannot be told apart by sport (a session of no known kind, an activity the watch could not name) are linked as before. Two of different sports that went on together for at least half of the shorter of them are one session recorded under the wrong sport, as the tests for the lift the watch recorded as a run had it; one that began after the other ended is a session of its own. A session with no length is not told apart on length. The 30-minute window and the half are named defaults with no source.

**The runs someone else sets are in the week on their days.** A layout that left out a run on a day the athlete said their runs are on, a day that has not gone and that they can train, was kept: the week's spacing and its hard days were then read without it. It is refused, as a run the coach wrote when the runs are set elsewhere is: what the athlete said is not left out (DC-K4). A brick on such a run, on a day they have told the coach nothing of that run, is warned of ("you haven't told me what it is"), since it asks them to do what the coach has not seen; the instructions already said to write one only for a day with a told run.

**A list of injuries that cannot be read is not an empty one.** Accepting a week re-read the athlete's injuries and, when the export could not be read, held the layout to none. Nothing is written now and nothing is decided, so that accepting again tries again (`failed`, `injuries_unread`).

**A number in kilograms or kilometres is held to a figure in those units.** `numbersNotGiven` matched a number in a note to any number in what the coach was given: 40 kg passed when the payload had 40 minutes of running. A number the note gives in kilograms or kilometres is also listed, as "40 kg", when the payload has the number and not in those units; the keys and text of the payload say which they are (`topKg`, `distanceKm`, "100 kg"). Minutes, shares and periods are held under keys that do not say, and are still matched by the number alone. The list stays a list to look at and not a verdict.

## Not changed

Text in a step, a note or a title that seems to ask for what the athlete said they cannot do is warned of ("may have X in it") and not refused. That was decided on the fuzziness of matching words, a test holds it, and the audit's finding that only parts are refused is right and stands: a limit on sessions written as steps needs the steps to be structured, which comes with the runs the coach writes.
