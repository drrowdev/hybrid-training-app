// Offline only. Run from apps/web: pnpm exec tsx scripts/head-coach-replay.ts <folder> steady|hard|partial
// Put the raw JSON reply (even when malformed) beside each <key>.request.json as <key>.reply.json
// and run again. A changed request gets a different key. No account, credentials or model needed.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { workoutInstructions } from "../../coach/src/record";
import { example } from "../../coach/src/sample";
import { booked, decide, journal, matchWorkout, noteWorkout, respond, sessionDate, start, type Evidence, type Journal } from "../../coach/src/training";
import { liveConsult, liveRecord } from "../src/lib/coach/head-coach-live";
import { CoachProviderError } from "../src/lib/coach/provider";
import { addDaysToYmd } from "../src/lib/dates";

type Scenario = "steady" | "hard" | "partial";
type Turn = { week: string; request: string; attempts: number; message: string; question?: string; kind: "question" | "proposal";
  workouts: string[]; bookedMinutes: number; plannedMinutes: number | null; longestRun: number | null; revision?: string;
  phases: NonNullable<Journal["accepted"]>["phases"] };

// Only simulate the work actually offered. In particular, no imputed distance for a run-walk,
// no optional sets counted, and no inferred recovery from finishing a workout.
function observe(athlete: Evidence, state: Journal, variant: Scenario, index: number) {
  const plan = state.accepted!;
  athlete.asOf = addDaysToYmd(state.week, 6);
  let next = state;
  for (const session of plan.sessions) {
    const date = sessionDate(state.week, session.day);
    const sets = session.lifts?.flatMap(lift => Array.from({ length: lift.setsMin }, (_, set) => ({
      exercise: lift.exercise, kg: lift.kg, rpe: 7,
      reps: lift.repsMin - Number(variant === "partial" && index === 0 && set === lift.setsMin - 1),
    })));
    const hard = variant === "hard" && index < 2 && session.sport === "run";
    athlete.history.push({ date, sport: session.sport, minutes: session.minutes, refs: [session.id!],
      effort: hard ? 8 : session.sport === "strength" ? 6 : 4, ...(sets?.length && { sets }) });
    next = matchWorkout(athlete, next, session.id!, session.id!);
    if (hard) next = noteWorkout(athlete, next, session.id!, "Much harder than intended on my usual flat route.");
  }
  for (const b of booked(athlete, state.week)) athlete.history.push({ date: b.date, sport: b.sport, minutes: b.minutes });
  athlete.bookings = athlete.bookings.filter(b => b.date > athlete.asOf);
  return journal.parse(next);
}

export async function replayHeadCoach(folder: string, variant: Scenario, weeks = 10) {
  if (!Number.isInteger(weeks) || weeks < 1 || weeks > 10) throw Error("Expected one to ten weeks.");
  mkdirSync(folder, { recursive: true });
  const athlete: Evidence = { ...structuredClone(example), live: true, allowsDoubles: false,
    maxes: [{ exercise: "Front squat", kg: 80, loadable: true, source: "entered" }],
    bookings: [{ date: "2027-02-16", sport: "swim", minutes: 35, title: "Pool practice" }],
    absences: [{ from: "2027-03-01", until: "2027-03-07" }] };
  const available = ["Mon", "Tue", "Thu", "Sat"] as const;
  let state: Journal = { ...start(athlete), available: [...available] };
  const turns: Turn[] = [];
  for (let i = 0; i < weeks; i++) {
    const record = liveRecord(athlete, "synthetic", true);
    const week = addDaysToYmd(athlete.asOf, 1);
    const action = i ? "next" : "plan";
    const question = i ? "Review my training and plan next week." : "Plan my season and first week. Include the front squat when feasible.";
    let attempts = 0;
    let request = "";
    let missing = false;
    let fileError: unknown;
    const result = await liveConsult({
      record, identity: [], intake: { restrictions: { provenance: "reported", none: true, reportedOn: example.asOf } },
      deadline: Date.now() + 285_000,
      env: { HEAD_COACH_AZURE_ENABLED: "1", COACH_AZURE_API_KEY: "offline-only", COACH_MONTHLY_CAP_USD: "5",
        COACH_AZURE_BASE_URL: "https://hta-coach-eu.openai.azure.com/openai/v1" },
      store: { spentInMonth: async () => 0 }, replies: { keepCost: async () => {} },
      send: async ({ body }) => {
        const wire = JSON.parse(body);
        request = `${week}-${++attempts}-${createHash("sha256").update(body).digest("hex")}`;
        const path = join(folder, request);
        const prompt = `${path}.request.json`;
        let text: string;
        try {
          if (!existsSync(prompt)) writeFileSync(prompt, body, { flag: "wx" });
          if (readFileSync(prompt, "utf8") !== body) throw Error(`Replay request changed: ${prompt}`);
          if (!existsSync(`${path}.reply.json`)) {
            missing = true;
            return { status: 400, headers: {}, text: "{}" };
          }
          text = readFileSync(`${path}.reply.json`, "utf8");
        } catch (error) {
          fileError = error;
          throw error;
        }
        return { status: 200, headers: {}, text: JSON.stringify({ status: "completed", model: wire.model,
          usage: { input_tokens: 1, output_tokens: 1 }, output: [{ type: "message", content: [{ type: "output_text", text }] }] }) };
      },
    }, { state, revision: record.revision, mode: "manual", action, question, available }).catch(error => {
      if (fileError) throw fileError;
      if (missing && error instanceof CoachProviderError && error.status === 400) return null;
      throw error;
    });
    if (!result) return { turns, next: request };
    if (!result.reply) throw Error("Replay did not deliver a response.");
    const draft = respond(athlete, state, question, result.reply, action, [...available], "manual");
    const sessions = draft.pending?.sessions ?? [];
    const held = booked(athlete, week).reduce((n, b) => n + (b.minutes ?? 0), 0);
    const total = sessions.reduce((n, s) => n + s.minutes, held);
    const workouts = sessions.map(s => workoutInstructions(sessionDate(week, s.day), s));
    turns.push({ week, request, attempts, workouts, bookedMinutes: held, kind: draft.pending ? "proposal" : "question",
      plannedMinutes: draft.pending ? total : null,
      longestRun: draft.pending ? Math.max(0, ...sessions.filter(s => s.sport === "run").map(s => s.minutes)) : null,
      message: result.reply.message, revision: draft.pending?.revision?.scope,
      question: draft.question?.text, phases: draft.pending?.phases ?? [] });
    if (draft.question && !draft.pending) break;
    if (!draft.pending || draft.draft?.week !== week) throw Error("Missing or misdated replay proposal.");
    sessions.forEach((s, j) => { s.id = `00000000-0000-4000-8000-${String(100 * i + j).padStart(12, "0")}`; });
    state = observe(athlete, decide(draft, true, athlete), variant, i);
  }
  return { turns, next: null };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const [folder, variant] = process.argv.slice(2);
  if (!folder || !(variant === "steady" || variant === "hard" || variant === "partial"))
    throw Error("Expected a folder and steady, hard or partial.");
  replayHeadCoach(folder, variant).then(result => console.log(JSON.stringify(result, null, 2)));
}
