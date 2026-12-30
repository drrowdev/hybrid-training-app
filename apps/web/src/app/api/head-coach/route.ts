import { NextResponse } from "next/server";
import { z, ZodError } from "zod/v4";
import { coachStore } from "@/lib/coach/coach-store";
import { comparisonInputs } from "@/lib/coach/comparison-inputs";
import { adaptationInputs, evaluateAdaptation } from "@/lib/coach/head-coach-adaptation";
import { comparePlans } from "@/lib/coach/head-coach-comparison";
import { forecastConfigured, headCoachConfig, liveConsult, liveRecord } from "@/lib/coach/head-coach-live";
import { CoachingDisabled, handleJournal, journalStore, JournalConflict, prospectiveWeek, snapshot } from "@/lib/coach/head-coach-journal";
import { readHeadCoachRecord } from "@/lib/coach/head-coach-record";
import { adaptationProtocol, TrialLimit } from "@/lib/coach/head-coach-trial";
import { ownerIdFromEnv } from "@/lib/coach/owner-session";
import { CoachProviderError } from "@/lib/coach/provider";
import { replyStore, type ReplyStore } from "@/lib/coach/reply-store";
import { createAdmin, createClient, getAuthUser } from "@/lib/supabase/server";
import { browserSnapshot } from "../../../../../coach/src/live";
import { PlanningBlocked } from "../../../../../coach/src/training";

export const maxDuration = 300;
const json = (body: unknown, status = 200) => NextResponse.json(body, {
  status, headers: { "Cache-Control": "private, no-store" },
});

function historicalQuery(params: URLSearchParams, cutoff: string | null, now: string) {
  // Next may reorder the query and encode colons. Count all pairs, including duplicates.
  return params.size === 2 && params.get("comparison") === "historical" && !!cutoff &&
    z.iso.datetime({ precision: 3 }).safeParse(cutoff).success && new Date(cutoff).toISOString() === cutoff &&
    cutoff < now && cutoff.slice(0, 7) === now.slice(0, 7);
}

async function handle(request: Request, write: boolean) {
  if (process.env.HEAD_COACH_ENABLED !== "1") return json({ error: "Head Coach is unavailable." }, 404);
  const url = new URL(request.url);
  const comparison = url.searchParams.has("comparison") || url.searchParams.has("cutoff");
  const cutoff = url.searchParams.get("cutoff");
  const revisionComparison = url.search === "?comparison=revision";
  const adaptation = url.search === "?comparison=adaptation";
  if (comparison && !adaptation && !revisionComparison && url.search !== "?comparison=1" && !historicalQuery(url.searchParams, cutoff, new Date().toISOString()))
    return json({ error: "Invalid request." }, 422);
  if (write && (request.headers.get("origin") !== url.origin ||
    request.headers.get("content-type") !== "application/json")) return json({ error: "Invalid request." }, 403);
  const deadline = Math.min(Date.now() + 285_000, adaptation ? adaptationProtocol.until : Infinity);
  try {
    const { data: { user } } = await getAuthUser();
    if (!user) return json({ error: "Sign in again to load training." }, 401);
    if (user.id !== ownerIdFromEnv(process.env)) return json({ error: "Head Coach is unavailable." }, 403);
    const own = await createClient();
    const store = coachStore(own, user.id);
    const state = await store.state();
    if (!state?.shared) return json({ error: "Enable Coach sharing before using Head Coach." }, 403);
    const body = write ? await request.text() : "";
    if (body.length > 2_000_000) return json({ error: "The training journal is too large." }, 413);
    if (comparison && write) z.strictObject({}).parse(JSON.parse(body));
    const { athlete, identity, source } = await readHeadCoachRecord(own, user.id, state.intake, new Date());
    const record = liveRecord(athlete, user.id, !!headCoachConfig(process.env));
    const storage = journalStore(own, createAdmin, user.id);
    const replies: Pick<ReplyStore, "keepCost"> = { keepCost: (amount, purpose) =>
      replyStore(own, createAdmin(), user.id).keepCost(amount, purpose) };
    if (comparison) {
      const saved = await storage.read();
      if (adaptation) {
        const terms = [...identity, user.id, user.email ?? ""];
        const input = saved && forecastConfigured(process.env)
          ? adaptationInputs(snapshot(record, saved, Date.now()), source, state.intake, user.id, terms) : null;
        const bound = !!input && input.selector === process.env.HEAD_COACH_TRIAL_BINDING;
        if (!write) {
          const response = json(input ? { eligible: true, selector: input.selector, ...input.metadata }
            : { eligible: false, selector: null, week: null });
          response.headers.set("X-Head-Coach-Comparison", bound ? "bound" : "unbound");
          return response;
        }
        const config = headCoachConfig(process.env, true);
        if (!saved || !input || !bound || !config || Date.now() >= deadline) throw new CoachingDisabled();
        await storage.rotate(saved.version);
        return json(await evaluateAdaptation(input, { config, env: process.env, identity: terms, deadline, store, replies }));
      }
      const input = saved && forecastConfigured(process.env)
        ? await comparisonInputs(snapshot(record, saved, Date.now()), source, state.intake, user.id, identity,
          revisionComparison ? "revision" : cutoff ? () => readHeadCoachRecord(own, user.id, state.intake, new Date(cutoff), "historical") : undefined)
        : null;
      const bound = !!input && input.selector === process.env.HEAD_COACH_TRIAL_BINDING;
      if (!write) {
        const response = json({ eligible: !!input, week: input?.week ?? null, selector: input?.selector ?? null,
          ...(cutoff && { cutoff, fingerprint: input?.fingerprint ?? null }) });
        response.headers.set("X-Head-Coach-Comparison", bound ? "bound" : "unbound");
        return response;
      }
      const config = headCoachConfig(process.env, true);
      if (!saved || !input || !bound || !config) throw new CoachingDisabled();
      await storage.rotate(saved.version);
      return json(await comparePlans(input, {
        config, env: process.env, identity: [...identity, user.id, user.email ?? ""], deadline, store, replies,
      }));
    }
    if (!write) {
      const current = snapshot(record, await storage.read(), Date.now());
      const response = json(browserSnapshot(current));
      const target = prospectiveWeek(current);
      if (target && !target.blocker && forecastConfigured(process.env))
        response.headers.set("X-Head-Coach-Forecast", target.binding === process.env.HEAD_COACH_TRIAL_BINDING ? "bound" : "unbound");
      return response;
    }
    let usage: string | undefined;
    const next = await handleJournal(storage, record, JSON.parse(body), async (journal, command, trial) => {
      const result = await liveConsult({
        record, intake: state.intake, identity: [...identity, user.id, user.email ?? ""], store, env: process.env, deadline, trial,
        replies,
      }, { revision: record.revision, state: journal, action: command.action, question: command.question,
        available: command.available, mode: command.mode });
      if ("disabled" in result) throw new CoachingDisabled();
      if ("stale" in result) throw new JournalConflict();
      if (result.trial) usage = JSON.stringify(result.trial);
      return result.reply;
    }, deadline, headCoachConfig(process.env, true) ? process.env.HEAD_COACH_TRIAL_BINDING : undefined);
    const response = json(next.forecast ?? browserSnapshot(next));
    if (usage) response.headers.set("X-Head-Coach-Trial", usage);
    return response;
  } catch (error) {
    if (comparison) {
      if (error instanceof JournalConflict) return json({ error: "stale" }, 409);
      if (error instanceof CoachingDisabled) return json({ error: "not_authorized" }, 503);
      if (error instanceof ZodError || error instanceof SyntaxError) return json({ error: "invalid" }, 422);
      console.error(JSON.stringify({ event: "head_coach_comparison_failed" }));
      return json({ error: "unavailable" }, 503);
    }
    if (error instanceof JournalConflict) return json({ error: "Training changed. Refresh before trying again." }, 409);
    if (error instanceof CoachingDisabled) return json({ error: "Coaching is off." }, 503);
    if (error instanceof PlanningBlocked) return json({ error: error.message }, 422);
    if (error instanceof TrialLimit) return json({ error: "Couldn’t verify the proposal would stay within the trial budget." }, 429);
    if (error instanceof ZodError || error instanceof SyntaxError) return json({ error: "The record or response was incomplete. Try again." }, 422);
    if (error instanceof CoachProviderError && error.code === "over_budget")
      return json({ error: "This request would exceed the Coach monthly budget." }, 429);
    console.error(JSON.stringify({ event: "head_coach_request_failed", kind: error instanceof CoachProviderError ? error.code : "unavailable" }));
    return json({ error: "Couldn’t complete the Coach request. Try again." }, 503);
  }
}

export function GET(req: Request) { return handle(req, false); }
export function POST(req: Request) { return handle(req, true); }
