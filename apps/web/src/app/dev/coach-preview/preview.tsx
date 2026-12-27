"use client";

import { coachLabels } from "@/lib/coach/labels";
import { decisionWarning } from "@/lib/coach/coach-decisions";
import { previewViewOf } from "@/lib/coach/reply-view";

import Link from "next/link";
import { useEffect, useRef, useState, type ReactElement } from "react";
import { CoachPage } from "@/components/coach/CoachPage";
import { CoachSettingsCard } from "@/components/coach/CoachSettingsCard";
import { CoachTeaser } from "@/components/coach/CoachTeaser";
import { replyOutcomeOf, type StatusTone, type ThreadItem } from "@/components/coach/coach-view";
import { CommandPaletteProvider } from "@/components/cmd-k/CommandPaletteProvider";
import { AppShell } from "@/components/shell/AppShell";
import { TodayPreview } from "../today-preview/preview";
import { AWAY_TOTAL, earlier, editedWorkoutLogFixture, effortFixture, goalPreview, noteView, PLANNING_WEEK, previewView, SCENARIOS, swimAskFixture, swimPlanFixture, swimProgressionFixtures, swimResultFixtures, TODAY, weekLayoutFixture, weekReviewFixture, weekWrittenFixture, workoutLogFixture, day, type Scenario } from "./fixtures";
import type { OverviewModel } from "@/lib/coach/overview-model";
import { garminNotice } from "@/lib/coach/garmin-health";
import type { WorkoutEdit } from "@/lib/coach/workout-edit";
import type { WeekWriteConfirm } from "@/lib/coach/week-write";

type State = {
  items: ThreadItem[];
  writing: boolean;
  status: { tone: StatusTone; text: string };
  enabled: boolean;
  hasNew: boolean;
  limit: boolean;
  /** The week can be laid out. */
  canPlan: boolean;
  /** The week was accepted and can be laid out again. */
  planAgain: boolean;
  /** Planning the week asks for the swimming plan first. */
  canPlanSwim: boolean;
  planning: boolean;
};

const OK = { tone: "ok" as const, text: "Last note: week of 16 Nov" };
const unavailable = async (): Promise<void> => { throw new Error("Actions are unavailable in this fixture."); };
const indices = { pages: [], movements: [], blocks: [], sessions: [], events: [] };

const readyItems = (unread: boolean): ThreadItem[] => [
  { kind: "divider", id: "d-note", label: "Tue 24 Nov" },
  { kind: "note", id: "note-1", note: noteView(), reveal: false, unread },
  ...earlier().reverse(),
];

function initial(scenario: Scenario): State {
  const base: State = { items: readyItems(scenario === "ready"), writing: false, status: OK, enabled: true, hasNew: false, limit: false, canPlan: false, planAgain: false, canPlanSwim: false, planning: false };
  switch (scenario) {
    case "long-review": return { ...base, items: [{ kind: "notice", id: "long", tone: "plain", coach: true, text: "", sections: [
      { label: "Strengths", text: "You held a steady pace through the last repeats in both pool sessions. That gives us a useful baseline for the next swim." },
      { label: "Priorities", text: "Practise turns while you’re fresh, then check how they hold up at the end of the set.\n\n- Start with relaxed push-offs and an easy first breath.\n- Compare your last repeat with the first at the same effort.\n- Note whether the turn or the swimming between walls changes first." },
      { label: "Trade-offs", text: "A second swim gives you another chance to practise turns. The trade-off is less time on the bike before Saturday’s long ride.\n\n- Shortening Friday’s ride keeps the longer weekend session intact.\n- Adding the swim after strength work would keep the ride, but you’d be practising the skill when your shoulders may already be tired.\n\nIf Friday is your only chance to ride outside, keep that ride and move the turn practice into your existing pool session. Compare how the last few turns feel before deciding whether another swim is worth the time." },
      { label: "Recommendation", text: "Split your pool time across two days and shorten Friday’s easy ride." },
      { label: "Question", text: "Can you get to the pool on Friday morning?" },
    ] }] };
    case "paused-review": {
      const notice = replyOutcomeOf(200, { kind: "failed", code: "timeout", assessmentSaved: true }, "").notice!;
      return { ...base, items: [{ kind: "notice", id: "paused", ...notice, retryJob: "review" }, ...initial("long-review").items] };
    }
    case "long-revision":
    case "revision": return { ...base, items: [{ kind: "preview", id: "revision-1", preview: { reviewAgain: true, ...previewViewOf({
      title: "Proposed change", blocked: null, fact: null,
      differences: [4, 11, 18, 25].map((date, i) => ({ weekStart: `2027-01-${String(date).padStart(2, "0")}`,
        lines: i < 3 ? ["Total: 150 → 165 min", "Swimming: 60 → 75 min"] : ["Total: 150 → 140 min", "Swimming: 60 → 50 min"] })),
      lines: [
        { tone: "ok", text: "4 weeks change, through 2027-01-31." },
        { tone: "warn", material: true, text: "2027-01-04: Only one of the two proposed swims is scheduled." },
        { tone: "warn", text: `2027-01-04: ${decisionWarning({ weekStart: "2027-01-04", status: "compromised", value: 1, basis: "scheduled",
          decision: { modality: "swim", metric: "sessions", minimum: 2, timing: "weekly", why: "Practise turns twice a week.",
            expected: "Hold your rhythm after turns.", tradeoff: "Friday’s ride takes the second pool slot.", review: "Revisit this after the next swim." } })}` },
        { tone: "ok", text: "2027-01-04 to 2027-01-24 — Build up the longer swim before adding speed. Longest swim: 1600 m. cycling: 90 min. swimming: 75 min." },
        { tone: "ok", text: "2027-01-25 to 2027-01-31 — Shorten both swims before the next block. Longest swim: 1200 m. swimming: 50 min." },
      ],
      ahead: [4, 11, 18, 25].map((date, i) => ({ weekStart: `2027-01-${String(date).padStart(2, "0")}`, kind: i < 3 ? "build" : "deload",
        total: i < 3 ? 165 : 140, was: 150, minutes: { swim: i < 3 ? 75 : 50, bike: 90 } })),
    }, "open", coachLabels(null).day), review: {
      lead: "Build pool time gradually and keep Friday’s ride easy.",
      reason: "You held a steady pace on longer repeats in your last three swims. Extra pool time gives you more chances to practise turns.",
      period: "4–31 Jan",
      weekly: Object.fromEntries([4, 11, 18, 25].map((date, i) => [`2027-01-${String(date).padStart(2, "0")}`,
        [{ label: "Swimming", before: 60, after: i < 3 ? 75 : 50, amount: i < 3 ? "+15" : "−10" }]])),
      changes: [{ label: "Swimming", amount: "+35 min", before: 240, after: 275 }, { label: "Total", amount: "+35 min", before: 600, after: 635 }],
      checkpoint: "After the next swim, compare your breathing and rhythm across repeats.",
      ...(scenario === "long-revision" ? {
        analysis: [
          { label: "Current strengths", text: "Your pace held steady across the last three swims." },
          { label: "Priorities", text: "Keep your breathing steady through the turns before extending the repeats." },
        ],
        reason: "You held a steady pace on longer repeats in your last three swims. Extra pool time gives you more chances to practise turns. Your stroke stayed smooth early in the session, but by the last few lengths you were taking an extra breath before each turn. Keep the first repeats easy so you can practise the same approach each time.\n\nKeep the long ride on Saturday. An easier Friday leaves room for the pool without putting two hard sessions back to back.",
        checkpoint: "After the next swim, compare your breathing and rhythm across repeats. If you can hold your pace without extra rest, extend the final repeat.\n\nAt the end of this block I’ll compare the longer rides at the same effort before adding more time on the bike.",
        findings: [
          { label: "Swimming", text: "Use the extra pool time to practise turns at an easy pace.\n\nWeeks of 4 Jan and 11 Jan: At least 2 sessions." },
          { label: "Cycling", text: "You said your legs felt heavy on Saturday’s long ride.\n\nWeek of 4 Jan: Friday’s ride is optional. Skip it if your legs still feel heavy." },
        ],
      } : {}),
    } } }] };
    case "activity": return { ...base, items: [{ kind: "preview", id: "activity-1", preview: {
      title: "Harbour relay", status: "open", blocked: null, ahead: null,
      lines: [{ tone: "ok", text: "Garmin · Today at 10:15 · Run → HYROX · Race" }],
      fact: { label: "Finish time", value: "16:30" },
      activity: { details: [{ label: "Division", value: "Mixed pairs" }, { label: "Overall rank", value: "42" }],
        splits: [{ label: "Run 1", time: "5:31" }, { label: "Sled pull", time: "2:39" }, { label: "Run 2", time: "5:40" }, { label: "Wall balls", time: "2:40" }] },
    } }] };
    case "missed-note": return { ...base, hasNew: true, items: [{ kind: "notice", id: "scheduled-note", tone: "warn", text: "The weekly note couldn’t be written.", retryJob: "note" }, ...readyItems(false)] };
    case "missed-week": return { ...base, canPlan: true, items: [{ kind: "notice", id: "scheduled-week", tone: "warn", text: "The weekly workouts couldn’t be planned.", retryJob: "week" }, ...readyItems(false)] };
    case "arriving": return { ...base, items: earlier(), hasNew: true, status: { tone: "ok", text: "Ready to write" } };
    case "thinking": return { ...base, items: [{ kind: "typing", id: "typing-0" }, ...earlier().reverse()], writing: true, status: { tone: "busy", text: "Writing note" } };
    case "off": return { ...base, items: [{ kind: "off", id: "off-0" }, ...earlier().reverse()], enabled: false, canPlanSwim: false, status: { tone: "off", text: "Coach is off" } };
    case "limit": return { ...base, items: [{ kind: "notice", id: "limit-0", tone: "warn", text: "Monthly limit reached. Notes resume 1 Dec." }, ...readyItems(false)], limit: true, status: { tone: "limit", text: "Limit reached" } };
    case "garmin": return { ...base, items: [{ kind: "notice", id: "garmin-0", tone: "warn", text: garminNotice({ status: "unavailable", savedOn: "2026-11-21", triedAt: "2026-11-24T09:36:00.000Z", triedOn: TODAY }, TODAY, day, (iso) => iso.slice(11, 16)) ?? "" }, ...readyItems(false)] };
    case "week": return { ...base, items: [{ kind: "week", id: "week-0", week: weekLayoutFixture() }, ...readyItems(false)] };
    case "week-runs": return { ...base, items: [{ kind: "week", id: "week-0", week: weekLayoutFixture("open", true) }, ...readyItems(false)] };
    case "week-swim": return { ...base, items: [{ kind: "week", id: "week-0", week: weekLayoutFixture("open", false, true) }, ...readyItems(false)] };
    case "week-swim-untimed": {
      const week = weekLayoutFixture("open", false, true);
      delete week.swim;
      for (const day of week.days) for (const session of day.sessions) if (session.setBy === "swim_plan") session.minutes = null;
      return { ...base, items: [{ kind: "week", id: "week-0", week }, ...readyItems(false)] };
    }
    case "week-swim-replace": return { ...base, items: [{ kind: "week", id: "week-0", week: { ...weekLayoutFixture("open", false, true), swim: swimPlanFixture("open", { replaces: { endedOn: "2026-12-20", poolM: 50 } }) } }, ...readyItems(false)] };
    case "week-block": return { ...base, items: [{ kind: "week", id: "week-0", week: weekLayoutFixture("open", false, false, true) }, ...readyItems(false)] };
    case "week-why": return { ...base, items: [{ kind: "week", id: "week-0", week: weekLayoutFixture("open", false, false, false, true) }, ...readyItems(false)] };
    case "week-accepted": return { ...base, items: [{ kind: "week", id: "week-0", week: { ...weekLayoutFixture("accepted"), written: weekWrittenFixture(), undoable: true } }, ...readyItems(false)], canPlan: true, planAgain: true };
    case "week-changed": {
      const week = initial("week-accepted");
      return { ...week, items: [{ kind: "notice", id: "updated-week", tone: "warn", retryJob: "week",
        text: "Your season changed after you accepted this week. Running: 90 to 0 min. Review the remaining workouts." }, ...week.items] };
    }
    case "unapplied": return { ...base, items: [{ kind: "note", id: "note-1", reveal: false, unread: false,
      note: noteView({ suggestion: { text: "Move the long ride to Sunday.", dismissed: false, unapplied: true } }) }] };
    case "week-review": return { ...base, items: [{ kind: "week", id: "week-0", week: weekLayoutFixture() }, ...readyItems(false)] };
    case "swim": return { ...base, items: [{ kind: "swim", id: "swim-0", swim: swimPlanFixture() }, ...readyItems(false)], canPlanSwim: false };
    case "swim-ask": return { ...base, items: [{ kind: "swim-ask", id: "swim-ask-0", ask: swimAskFixture() }, ...readyItems(false)], canPlanSwim: false };
    case "swim-offer": return { ...base, items: [{ kind: "swim-offer", id: "swim-offer", offer: { was: "a 50 m pool", now: "25 m" } }, ...readyItems(false)], canPlan: true, canPlanSwim: true };
    case "swim-offer-kit": return { ...base, items: [{ kind: "swim-offer", id: "swim-offer", offer: { was: "fins", now: "fins and paddles" } }, ...readyItems(false)], canPlan: true, canPlanSwim: true };
    case "swim-accepted": return { ...base, items: [{ kind: "swim", id: "swim-0", swim: { ...swimPlanFixture("accepted"), undoable: true } }, ...readyItems(false)], canPlanSwim: false };
    case "swim-result": return { ...base, items: [...swimResultFixtures().map((result): ThreadItem => ({ kind: "swim-result", id: `swim-result-${result.activityId}`, result })), ...readyItems(false)], canPlanSwim: false };
    case "swim-effort": return { ...base, items: [{ kind: "swim-progression", id: "swim-progression-0", progression: swimProgressionFixtures().effort }, ...readyItems(false)], canPlanSwim: false };
    case "swim-progress": return { ...base, items: [{ kind: "swim-progression", id: "swim-progression-0", progression: swimProgressionFixtures().progress }, ...readyItems(false)], canPlanSwim: false };
    case "swim-hold": return { ...base, items: [{ kind: "swim-progression", id: "swim-progression-0", progression: swimProgressionFixtures().hold }, ...readyItems(false)], canPlanSwim: false };
    case "effort": return { ...base, items: [{ kind: "effort", id: "effort", effort: effortFixture() }, ...readyItems(false)] };
    case "effort-one": return { ...base, items: [{ kind: "effort", id: "effort", effort: effortFixture(1) }, ...readyItems(false)] };
    case "log": return { ...base, items: [{ kind: "log", id: "log-0", log: workoutLogFixture() }, { kind: "athlete", id: "me-0", text: "Squats 3x5 at 100, hip thrusts, lunges, pull-ups, a Zercher squat and 20 minutes easy on the bike.", quote: null }, ...readyItems(false)] };
    case "log-saved": return { ...base, items: [{ kind: "log", id: "log-0", log: workoutLogFixture("saved", true) }, ...readyItems(false)] };
    case "answer": return { ...base, items: [{ kind: "preview", id: "preview-0", preview: goalPreview() }, { kind: "notice", id: "says-0", tone: "plain", coach: true, text: "I'd suggest 40 weeks from this week, so the April HYROX and the July ride stay first and there's a block for triathlon after the ride." }, { kind: "athlete", id: "me-0", text: "What do you recommend? I want 2 full body strength days included in the program", quote: null }, ...readyItems(false)] };
    case "answer-near": return { ...base, items: [{ kind: "preview", id: "preview-0", preview: goalPreview(true) }, ...readyItems(false)] };
    case "fitness-plan": return { ...base, items: [{ kind: "preview", id: "fitness-draft", preview: {
      ...goalPreview(), title: "What I’ll use to build the plan", ahead: null, fact: null, build: { weeklyHours: null, weeks: 6 },
      lines: [{ tone: "ok", text: "Build triathlon fitness after the spring race" }, { tone: "ok", text: "Typical recent week: 4 h logged" }],
    } }] };
    case "stale-plan": return { ...base, items: [
      { kind: "preview", id: "stale-fitness", preview: { ...goalPreview(true), title: "Proposed training plan", status: "stale", retry: true, blocked: "Update this proposal with your latest training and answers before saving it." } },
      { kind: "athlete", id: "original-request", text: "Build triathlon fitness after the spring race, with two strength sessions each week.", quote: null },
      ...readyItems(false),
    ] };
    case "removed-note":
    case "remembered-note": {
      const correction = { kind: "athlete", id: "correction", text: "I meant mornings on workdays, not evenings.", quote: null } as const;
      return { ...base, items: scenario === "removed-note" ? [correction] : [
        correction,
        { kind: "preview", id: "remembered", preview: { title: "Note", status: "applied", undoable: true, blocked: null, ahead: null, fact: null, lines: [{ tone: "ok", text: "Remember: I prefer morning sessions on workdays." }] } },
      ] };
    }
    case "plan": return { ...base, items: readyItems(false), canPlan: true };
    case "plan-swim": return { ...base, items: readyItems(false), canPlan: true, canPlanSwim: true };
    default: return base;
  }
}

function CoachScenario({ scenario, overview }: { scenario: Scenario; overview: OverviewModel }): ReactElement {
  const [state, setState] = useState(() => initial(scenario));
  const ids = useRef(0);
  const timers = useRef<number[]>([]);
  const started = useRef(false);
  const checkInAttempt = useRef(0);
  const id = (prefix: string) => `${prefix}-${++ids.current}`;
  const later = (ms: number, run: () => void) => { timers.current.push(window.setTimeout(run, ms)); };
  const add = (...items: ThreadItem[]) => setState((s) => ({ ...s, items: [...items, ...s.items] }));
  useEffect(() => () => timers.current.forEach((timer) => window.clearTimeout(timer)), []);

  const write = () => {
    if (state.writing) return;
    if (!state.enabled) return add({ kind: "off", id: id("off") });
    if (state.limit) return add({ kind: "notice", id: id("limit"), tone: "warn", text: "Monthly limit reached. Notes resume 1 Dec." });
    if (!state.hasNew) return add({ kind: "notice", id: id("nothing"), tone: "plain", text: "Nothing new since the last note." });
    const typing = id("typing");
    const divider = id("d");
    const note = id("note");
    setState((s) => ({ ...s, writing: true, status: { tone: "busy", text: "Writing note" }, items: [{ kind: "typing", id: typing }, ...s.items] }));
    later(3500, () => setState((s) => ({
      ...s,
      writing: false,
      hasNew: false,
      status: OK,
      items: [{ kind: "divider", id: divider, label: "Tue 24 Nov" }, { kind: "note", id: note, note: noteView(), reveal: true, unread: false }, ...s.items.filter((item) => item.id !== typing && item.id !== "scheduled-note")],
    })));
  };

  const send = ({ text, questionId, quote: asked, proposalId }: { text: string; questionId: string | null; quote?: string; proposalId?: string }) => {
    const me = id("me");
    const typing = id("typing");
    const preview = id("preview");
    const quote = asked ?? state.items.flatMap((item) => (item.kind === "note" ? item.note.questions : [])).find((question) => question.id === questionId)?.text ?? null;
    const kind = questionId || asked ? "answer" : /knee|hurt|injur|strain/i.test(text) ? "injury" : /\bpool\b/i.test(text) ? "pool" : /\b(sold|no longer|any ?more)\b/i.test(text) && /paddles|\bfins\b|buoy|kickboard|butterfly/i.test(text) ? "swim-without" : /paddles|\bfins\b|equipment/i.test(text) ? "swim" : /\bfocus\b|\bpause\b|on hold/i.test(text) ? "focus" : /move|postpone|resched|later|earlier/i.test(text) ? "blocked" : "travel";
    const workout = !questionId && !asked && /\b(squat|bench|deadlift|lifted|rode|ran)\b/i.test(text);
    setState((s) => ({
      ...s,
      // What they said of the swims changes what the coach knows: the swims can be planned again.
      ...(asked ? { canPlanSwim: true } : {}),
      items: [
        { kind: "typing", id: typing },
        { kind: "athlete", id: me, text, quote: proposalId ? "Proposed change" : quote },
        ...s.items.map((item) => item.kind === "note" && questionId ? { ...item, note: { ...item.note, questions: item.note.questions.map((q) => (q.id === questionId ? { ...q, answered: true } : q)) } } : item),
      ],
    }));
    later(1900, () => setState((s) => ({ ...s, items: s.items.map((item): ThreadItem => item.id !== typing ? item :
      proposalId ? { kind: "notice", id: preview, coach: true, tone: "plain", text: "The shorter ride leaves Friday morning free for turn practice." } :
        workout ? { kind: "log", id: preview, log: workoutLogFixture() } : { kind: "preview", id: preview, preview: previewView(kind) }) })));
  };

  const setPreview = (previewId: string, status: "applied" | "dismissed") =>
    setState((s) => ({
      ...s,
      items: s.items.map((item) => {
        const undoable = status === "applied" ? { undoable: true as const } : {};
        if (item.kind === "preview" && item.id === previewId) return { ...item, preview: { ...item.preview, status, ...undoable } };
        if (item.kind === "week" && item.id === previewId) return { ...item, week: { ...item.week, status: status === "applied" ? "accepted" as const : "dismissed" as const, ...undoable } };
        if (item.kind === "swim" && item.id === previewId) return { ...item, swim: { ...item.swim, status: status === "applied" ? "accepted" as const : "dismissed" as const, ...undoable } };
        if (item.kind === "log" && item.id === previewId) return { ...item, log: { ...item.log, status: status === "applied" ? "saved" as const : "dismissed" as const, ...undoable } };
        return item;
      }),
    }));

  const undo = async (previewId: string) => {
    await new Promise((resolve) => later(600, () => resolve(null)));
    setState((s) => ({
      ...s,
      items: s.items.map((item) => {
        if (item.kind === "preview" && item.id === previewId) return { ...item, preview: { ...item.preview, status: "undone" as const } };
        if (item.kind === "log" && item.id === previewId) return { ...item, log: workoutLogFixture() };
        if (item.kind === "week" && item.id === previewId) return { ...item, week: weekLayoutFixture() };
        if (item.kind === "swim" && item.id === previewId) return { ...item, swim: swimPlanFixture() };
        return item;
      }),
    }));
  };

  const edit = async (previewId: string, change: WorkoutEdit): Promise<"replaced"> => {
    await new Promise((resolve) => later(600, () => resolve(null)));
    setState((s) => ({ ...s, items: s.items.map((item) => (item.kind === "log" && item.id === previewId ? { ...item, log: editedWorkoutLogFixture(change) } : item)) }));
    return "replaced";
  };

  const layOutWeek = (withSwimPlan = false) => {
    const typing = id("typing");
    const week = id("week");
    setState((s) => ({ ...s, planning: true, items: [{ kind: "typing", id: typing }, ...s.items] }));
    later(2400, () => setState((s) => ({ ...s, planning: false, canPlan: false, planAgain: false, canPlanSwim: false, items: [{ kind: "week", id: week, week: weekLayoutFixture("open", false, withSwimPlan) }, ...s.items.filter((item) => item.id !== typing && item.id !== "scheduled-week" && item.id !== "updated-week" && !(s.planAgain && item.kind === "week"))] })));
  };

  // With swimming in the week and no swimming plan, the plan is made with the week and is shown in its card.
  const plan = () => {
    if (state.planning || state.writing) return;
    layOutWeek(state.canPlanSwim);
  };

  // The swims written again for the pool they swim in now are the week's: the offer is put away and the week comes with them, replacing the plan they have.
  const planSwim = async (): Promise<void> => {
    if (state.planning || state.writing) return;
    const typing = id("typing");
    const week = id("week");
    setState((s) => ({ ...s, planning: true, items: [{ kind: "typing", id: typing }, ...s.items.filter((item) => item.kind !== "swim-offer")] }));
    await new Promise((resolve) => later(2400, () => resolve(null)));
    setState((s) => ({ ...s, planning: false, canPlan: false, canPlanSwim: false, items: [{ kind: "week", id: week, week: { ...weekLayoutFixture("open", false, true), swim: swimPlanFixture("open", { replaces: { endedOn: "2026-12-20", poolM: 50 } }) } }, ...s.items.filter((item) => item.id !== typing)] }));
  };

  // A swim recorded or put aside is out of the thread, as it is when the page is read back; recording one says so.
  const settleSwim = async (activityId: string, recorded: boolean): Promise<void> => {
    await new Promise((resolve) => later(600, () => resolve(null)));
    setState((s) => ({
      ...s,
      items: [
        ...(recorded ? [{ kind: "notice" as const, id: id("recorded"), tone: "plain" as const, text: "Swim recorded." }] : []),
        ...s.items.filter((item) => !(item.kind === "swim-result" && item.result.activityId === activityId)),
      ],
    }));
  };

  // The effort given to the week's swims, or put aside, leaves the recommendation for the week ahead or nothing; a recommendation decided is out of the thread, and applying one says so.
  const settleProgression = async (change: "effort" | "skip" | "apply" | "keep"): Promise<void> => {
    await new Promise((resolve) => later(600, () => resolve(null)));
    setState((s) => ({
      ...s,
      items: [
        ...(change === "apply" ? [{ kind: "notice" as const, id: id("applied"), tone: "plain" as const, text: "Next week's swims updated." }] : []),
        ...s.items.flatMap((item): ThreadItem[] => {
          if (item.kind !== "swim-progression") return [item];
          return change === "effort" ? [{ ...item, progression: swimProgressionFixtures().progress }] : [];
        }),
      ],
    }));
  };

  const apply = async (previewId: string, confirm?: WeekWriteConfirm) => {
    await new Promise((resolve) => later(800, () => resolve(null)));
    // The week asks first in the review scenario, and is added to the plan once the athlete says so.
    if (scenario === "week-review" && !confirm && state.items.some((item) => item.kind === "week" && item.id === previewId)) {
      setState((s) => ({ ...s, items: s.items.map((item) => (item.kind === "week" && item.id === previewId ? { ...item, week: { ...item.week, review: weekReviewFixture() } } : item)) }));
      return;
    }
    const travel = state.items.some((item) => item.kind === "preview" && item.id === previewId && item.preview.title === "Plan change");
    setPreview(previewId, "applied");
    if (scenario === "week-review") setState((s) => ({ ...s, items: s.items.map((item) => (item.kind === "week" && item.id === previewId ? { ...item, week: { ...item.week, written: weekWrittenFixture() } } : item)) }));
    if (travel) {
      const label = id("d");
      setState((s) => ({ ...s, items: [...s.items, { kind: "divider", id: label, label: `Week of 7 Dec is now ${AWAY_TOTAL} min`, tone: "accent" }] }));
    }
  };

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    if (scenario === "arriving" || scenario === "nothing") later(600, write);
    if (scenario === "reply") later(500, () => send({ text: "I'm travelling 7 to 13 December with no gym or pool.", questionId: null }));
    if (scenario === "blocked") later(500, () => send({ text: "Move the hybrid race to 23 April.", questionId: null }));
    // Each scenario starts once, with the handlers of the first render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <CoachPage
      status={state.status}
      writing={state.writing}
      planning={state.planning}
      thread={state.items}
      overview={overview}
      enabled={state.enabled}
      canPlan={state.canPlan}
      planWeekLabel={day(PLANNING_WEEK)}
      planAgain={state.planAgain}
      handlers={{
        onWrite: write,
        onResumeReview: () => setState((s) => ({ ...s, status: { tone: "busy", text: "Reviewing plan" }, items: s.items.slice(1) })),
        onPlan: plan,
        onSend: send,
        onAnswers: async (noteId, answers) => {
          await new Promise((resolve) => later(400, () => resolve(null)));
          if (scenario === "check-in-error" && ++checkInAttempt.current === 1) return false;
          window.sessionStorage.setItem("coach-preview-answers", JSON.stringify({ noteId, answers }));
          setState((s) => ({ ...s, items: [
            { kind: "athlete", id: id("answers"), quote: null, text: answers.map((answer) => answer.text).join("\n\n") },
            ...s.items.map((item) => item.kind === "note" && item.id === noteId ? { ...item, note: { ...item.note, questions: item.note.questions.map((question) => answers.some((answer) => answer.questionId === question.id) ? { ...question, answered: true } : question) } } : item),
          ] }));
          return true;
        },
        onChange: async (tells) => {
          window.sessionStorage.setItem("coach-preview-change", JSON.stringify(tells));
          return { done: true, lines: [{ tone: "ok", text: "Saved" }], undoId: "preview-change" };
        },
        onUndoChange: async () => {
          window.sessionStorage.setItem("coach-preview-undo", "1");
          return { done: true, lines: [{ tone: "ok", text: "Undone" }], undoId: null };
        },
        onDismissSuggestion: () => setState((s) => ({ ...s, items: s.items.map((item) => (item.kind === "note" && item.note.suggestion ? { ...item, note: { ...item.note, suggestion: { ...item.note.suggestion, dismissed: true } } } : item)) })),
        onApply: apply,
        onBuild: async (id) => {
          if (id !== "fitness-draft") return;
          setState((s) => ({ ...s, items: [{ kind: "preview", id: "fitness-built", preview: {
            ...goalPreview(true), title: "Proposed training plan", fact: null,
            lines: [{ tone: "ok", text: "Start with easy rides while you recover from the race." }],
            phases: [{ label: "Recover", objective: "Keep the rides easy while you recover." }, { label: "Build", objective: "Add time on the bike before adding harder efforts." }],
          } }] }));
        },
        onRetry: async (proposalId, revision) => {
          if (revision) sessionStorage.setItem("coach-preview-revision", JSON.stringify({ proposalId, revision }));
          await new Promise((resolve) => later(400, () => resolve(null)));
          setState((s) => ({ ...s, items: [
            { kind: "preview", id: "updated-fitness", preview: { ...goalPreview(true), title: "Updated training plan" } },
            ...s.items.map((item) => item.kind === "preview" && item.id === proposalId ? { ...item, preview: { ...item.preview, retry: undefined, blocked: "A newer proposal replaces this one." } } : item),
          ] }));
          return true;
        },
        onNotNow: (previewId) => (previewId === "swim-offer" ? setState((s) => ({ ...s, items: s.items.filter((item) => item.id !== previewId) })) : setPreview(previewId, "dismissed")),
        onUndo: undo,
        onEdit: edit,
        onRecordSwim: (activityId) => settleSwim(activityId, true),
        onDeclineSwim: (activityId) => settleSwim(activityId, false),
        onSwimEffort: () => settleProgression("effort"),
        onSwimEffortSkip: () => settleProgression("skip"),
        onSwimDecide: (_planId, _proposalId, choice) => settleProgression(choice),
        onRateEffort: async () => { await new Promise((resolve) => later(300, () => resolve(null))); },
        onSkipEffort: async () => {
          await new Promise((resolve) => later(300, () => resolve(null)));
          setState((s) => ({ ...s, items: s.items.filter((item) => item.kind !== "effort") }));
        },
        onSwimAnswer: () => setState((s) => ({ ...s, items: s.items.filter((item) => item.kind !== "swim-ask") })),
        onPlanSwim: planSwim,
      }}
    />
  );
}

function SettingsScenario(): ReactElement {
  const [shared, setShared] = useState(true);
  return (
    <div style={{ display: "grid", gap: 16, maxWidth: 560 }}>
      <h1 style={{ margin: 0, fontSize: 28, fontWeight: 700 }}>Settings</h1>
      <CoachSettingsCard shared={shared} spentUsd={0.64} capUsd={5} onToggle={setShared} />
    </div>
  );
}

function DevBar({ scenario }: { scenario: Scenario }): ReactElement {
  return (
    <nav aria-label="Fixture states" style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 16, font: "500 11px var(--cp-font-mono)" }}>
      {SCENARIOS.map((name) => (
        <Link key={name} href={`?state=${name}`} style={{ padding: "4px 8px", border: "1px solid var(--cp-border)", borderRadius: 6, background: name === scenario ? "var(--cp-accent-soft)" : "var(--cp-surface)", color: name === scenario ? "var(--cp-accent)" : "var(--cp-text-soft)" }}>{name}</Link>
      ))}
    </nav>
  );
}

export function CoachPreview({ scenario, overview }: { scenario: Scenario; overview: OverviewModel }): ReactElement {
  if (scenario === "today") {
    return <TodayPreview month={false} prompt={<CoachTeaser href="#" eyebrow="Week of 16 Nov" text="You did 345 of the 400 planned minutes. Lifting ran ahead of plan; the ride and most of the HYROX work didn't happen." questions={2} unread />} />;
  }
  return (
    <CommandPaletteProvider indices={indices}>
      <AppShell signOutAction={unavailable} displayName="Preview" email="preview@example.com" hapticsEnabled={false} coach={{ unread: scenario === "ready" }}>
        <details style={{ position: "fixed", zIndex: 50, top: 0, right: 0, maxWidth: "100%", background: "var(--cp-bg)" }}>
          <summary style={{ fontSize: 11 }}>Fixtures</summary>
          <DevBar scenario={scenario} />
        </details>
        {scenario === "settings" ? <SettingsScenario /> : <CoachScenario key={scenario} scenario={scenario} overview={overview} />}
      </AppShell>
    </CommandPaletteProvider>
  );
}
