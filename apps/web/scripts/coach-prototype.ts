import { closeSync, existsSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import { activePolicy, activePoolBlackout, approveFixtureMove, grantSwimMoves, newCoachFixture, previewFixtureMove, recordPoolClosure, revokeGrants } from "../src/lib/coach/prototype";
import { draftRoadmap } from "../src/lib/coach/roadmap";

const directory = join(process.cwd(), ".cache", "coach-prototype");
const file = join(directory, "state-v3.json");
const weekdays = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
const date = (value: string | undefined) => z.string().date().safeParse(value);

function run([command, ...args]: string[]) {
  if (command === "roadmap") {
    const start = date(args[0]);
    const races = args.slice(1).map((value) => date(value));
    if (!start.success || new Date(`${start.data}T00:00:00Z`).getUTCDay() !== 1 || races.length === 0 ||
        races.some((race) => !race.success || race.data <= start.data)) {
      throw new Error("Use roadmap <monday> <race> [<race>...] with dates after the start.");
    }
    const { blocks, weeks } = draftRoadmap({
      start: start.data, races: races.map((race) => race.success ? race.data : ""),
    });
    console.table(blocks);
    console.table(weeks.map((week) => ({
      start: week.start, phase: week.phase + (week.deload ? " (deload)" : "") + (week.raceWeek ? " (race week)" : ""),
      sessions: week.sessions, swims: week.swims.map((day) => day.slice(5)).join(", ") || "-",
      notes: week.warnings.join(", "),
    })));
    return;
  }
  if (!command || command === "--help") {
    console.log(`Fictional coach prototype. Run from the repo with pnpm --filter @hta/web coach:prototype <command>.
  roadmap <monday> <race> [<race>...]  Draft consecutive HYROX blocks with swims placed around them
  status                               View dates, pool availability, and saved decisions
  pool-closed <mon..sun> <from> <through>
  review                               Preview one future swim move (applied at once under a grant)
  approve <id>                         Apply only the reviewed move
  grant-swim-moves <days> <per-week>   Let the coach move a swim within the week without asking
  revoke-grants                        Back to asking about everything
  add-hybrid <date>                     Add a fictional calendar commitment
  advance <date>                        Advance the fictional date
Dates use YYYY-MM-DD. The demo starts on 2026-11-21.`);
    return;
  }
  mkdirSync(directory, { recursive: true });
  const lock = join(directory, "writing.lock");
  const handle = openSync(lock, "wx");
  const pending = join(directory, "state.pending");
  try {
    const state: ReturnType<typeof newCoachFixture> = existsSync(file)
      ? JSON.parse(readFileSync(file, "utf8"))
      : newCoachFixture();
    let output: unknown;
    switch (command) {
      case "status":
        output = { ...state, poolClosure: activePoolBlackout(state), authority: activePolicy(state) };
        break;
      case "pool-closed": {
        const weekday = weekdays.indexOf(args[0]);
        const from = date(args[1]);
        const through = date(args[2]);
        if (weekday < 0 || !from.success || !through.success || through.data < from.data || through.data < state.today) {
          throw new Error("Use pool-closed <mon..sun> <from> <through> with a current or future end date.");
        }
        recordPoolClosure(state, { weekday, from: from.data, through: through.data });
        output = activePoolBlackout(state);
        break;
      }
      case "review": {
        const review = previewFixtureMove(state);
        output = !review ? "No available move for an upcoming swim."
          : review.applied
            ? { applied: "automatically, under your grant", ...review.move }
            : { approvalId: review.id, needsApproval: true, ...review.move };
        break;
      }
      case "grant-swim-moves": {
        const shift = Number(args[0]);
        const cap = Number(args[1]);
        if (!Number.isInteger(shift) || shift < 0 || shift > 6 || !Number.isInteger(cap) || cap < 1 || cap > 7) {
          throw new Error("Use grant-swim-moves <max days to shift, 0-6> <changes per week, 1-7>.");
        }
        grantSwimMoves(state, shift, cap);
        output = activePolicy(state);
        break;
      }
      case "revoke-grants":
        revokeGrants(state);
        output = activePolicy(state);
        break;
      case "approve":
        output = approveFixtureMove(state, args[0]);
        break;
      case "add-hybrid": {
        const parsed = date(args[0]);
        if (!parsed.success || parsed.data <= state.today) throw new Error("Choose a future date.");
        state.calendar.push({
          id: `added-${state.revision}`, source: "primary", programId: "fixture-hybrid",
          date: parsed.data, title: "Added hybrid workout", state: "scheduled",
        });
        state.revision++;
        output = { scheduled: parsed.data };
        break;
      }
      case "advance": {
        const parsed = date(args[0]);
        if (!parsed.success || parsed.data < state.today) throw new Error("Choose today's date or a future date.");
        state.today = parsed.data;
        state.revision++;
        output = { today: state.today };
        break;
      }
      default:
        throw new Error(`Unknown command: ${command}. Run --help.`);
    }
    if (command !== "status") {
      writeFileSync(pending, `${JSON.stringify(state)}\n`);
      renameSync(pending, file);
    }
    console.log(JSON.stringify(output, null, 2));
  } finally {
    try {
      rmSync(pending, { force: true });
    } finally {
      closeSync(handle);
      rmSync(lock);
    }
  }
}

try {
  run(process.argv.slice(2));
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
}
