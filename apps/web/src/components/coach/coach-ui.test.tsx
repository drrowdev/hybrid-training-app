import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { earlier, effortFixture, goalPreview, noteView, previewView, swimAskFixture, swimPlanFixture, swimProgressionFixtures, swimResultFixtures, toldRuns, weekLayoutFixture, workoutLogFixture } from "@/app/dev/coach-preview/fixtures";
import { overviewFixture } from "@/app/dev/coach-preview/overview-fixture";
import { ChangePreview } from "./ChangePreview";
import { CoachLive } from "./CoachLive";
import { CoachNote } from "./CoachNote";
import { CoachOrb } from "./CoachOrb";
import { CoachPage, type CoachPageProps } from "./CoachPage";
import { ImageChip } from "./CoachComposer";
import { CoachSettingsCard } from "./CoachSettingsCard";
import { CoachTeaser } from "./CoachTeaser";
import { CoachThread } from "./CoachThread";
import { TrendChart } from "./overview/OverviewFigures";
import { SwimAskCard, SwimAskQuestions, NO_CHOICES, amountOf, answerOf, toggleEquipment, toggleIn } from "./SwimAskCard";
import { swimAskView } from "./coach-view";
import { LEVEL_QUESTION, STROKES_QUESTION } from "@/lib/coach/swim-questions";
import { SwimPlanCard } from "./SwimPlanCard";
import { SwimProgressionCard } from "./SwimProgressionCard";
import { SwimResultCard, toggleEffort } from "./SwimResultCard";
import { EffortCard, EffortRows } from "./EffortCard";
import { WeekLayoutCard } from "./WeekLayoutCard";
import { WorkoutLogCard } from "./WorkoutLogCard";
import type { CoachPageModel } from "@/lib/coach/page-model";
import type { PreviewView, SwimPlanView, WorkoutLogView } from "./coach-view";

vi.mock("next/navigation", () => ({ usePathname: () => "/app/coach", useRouter: () => ({ refresh: () => {} }) }));
vi.mock("@/lib/coach/actions", () => ({ markCoachSeen: async () => {}, dismissCoachSuggestion: async () => {}, setCoachSharing: async () => ({ ok: true }) }));

const count = (html: string, needle: string) => html.split(needle).length - 1;
const noop = () => {};
const note = (over = {}) =>
  renderToStaticMarkup(<CoachNote note={noteView(over)} revealing={false} onSkip={noop} onAnswers={async () => true} onDismissSuggestion={noop} />);
const preview = (kind: "travel" | "answer" | "blocked", status: PreviewView["status"] = "open", over: Partial<PreviewView> = {}, onUndo?: () => void) =>
  renderToStaticMarkup(<ChangePreview preview={{ ...previewView(kind), status, ...over }} onApply={noop} onNotNow={noop} {...(onUndo ? { onUndo } : {})} />);

describe("weekly training trends", () => {
  it.each(["bike", "run", "swim"])("labels this week's %s distance, not the previous completed week's zero", (sport) => {
    const trend = overviewFixture("synced").now.trends.find((entry) => entry.sport === sport)!;
    const bars = trend.bars.map((bar, index) => ({ ...bar, value: index === trend.bars.length - 1 ? 37.5 : 0 }));
    const html = renderToStaticMarkup(<TrendChart trend={{ ...trend, bars, max: 40 }} />);
    expect(html).toContain(">37.5 km</text>");
    expect(html).not.toContain(">0 km</text>");
    expect(html).toContain(">This week</text>");
  });

  it("does not substitute an older distance when this week's distance is unknown", () => {
    const trend = overviewFixture("synced").now.trends.find((entry) => entry.sport === "bike")!;
    const bars = trend.bars.map((bar, index) => ({ ...bar, value: index === trend.bars.length - 1 ? null : 42, missing: index === trend.bars.length - 1 ? "no distance recorded" as const : null }));
    const html = renderToStaticMarkup(<TrendChart trend={{ ...trend, bars }} />);
    expect(html).not.toContain(">42 km</text>");
    expect(html).toContain("No distance recorded");
  });
});

describe("CoachNote", () => {
  it("shows the rise warnings separately from the coach's summary", () => {
    const warnings = ["Feb 1: running 160 min, 60% above the previous level.", "Feb 8: cycling 190 min, 35% above the previous level."];
    const html = note({ warnings });
    expect(count(html, 'data-tone="warn"')).toBe(2);
    for (const warning of warnings) expect(html).toContain(warning);
  });

  it("draws a bar for each modality that had minutes and for each week ahead", () => {
    const html = note();
    expect(count(html, 'data-testid="coach-last-row"')).toBe(6);
    expect(count(html, 'data-testid="coach-week"')).toBe(4);
    expect(count(note({ last: null, ahead: null }), 'data-testid="coach-last-row"')).toBe(0);
  });

  it("puts each word of the text in its own element, in order, so it can appear one at a time", () => {
    const view = noteView();
    const words = view.paragraphs.join(" ").split(/\s+/).length;
    expect(count(note(), "--i:")).toBe(words);
  });

  it("shows the text word by word only while it is being revealed", () => {
    const view = noteView();
    expect(renderToStaticMarkup(<CoachNote note={view} revealing onSkip={noop} onAnswers={async () => true} onDismissSuggestion={noop} />)).toContain('data-state="go"');
    expect(note()).toContain('data-state="done"');
  });

  it("groups open questions in one form and leaves answered questions read-only", () => {
    const view = noteView();
    expect(count(note(), "<textarea")).toBe(view.questions.length);
    expect(count(note(), "<form")).toBe(1);
    expect(count(note(), 'type="submit"')).toBe(1);
    const answered = note({ questions: view.questions.map((question, i) => ({ ...question, answered: i === 0 })) });
    expect(count(answered, "<textarea")).toBe(view.questions.length - 1);
  });

  it("retains a stale plan's content with recovery but no Apply or Build control", () => {
    const html = renderToStaticMarkup(<ChangePreview preview={{ ...goalPreview(), status: "stale", retry: true, blocked: "Update first." }} onApply={noop} onNotNow={noop} onRetry={async () => {}} />);
    expect(html).toContain(goalPreview().title);
    expect(html).not.toContain('data-testid="coach-apply"');
    expect(html).not.toContain('data-testid="coach-build"');
    expect(html).toContain('type="button"');
  });

  it("collapses a dismissed suggestion and takes it out of reach, and shows none when there is none", () => {
    const open = noteView().suggestion!;
    const dismissed = note({ suggestion: { ...open, dismissed: true } });
    expect(dismissed).toContain('data-gone="true"');
    expect(dismissed).toMatch(/<section[^>]*data-gone="true"[^>]*inert=""[^>]*aria-hidden="true"|<section[^>]*inert=""[^>]*data-gone="true"/);
    const shown = note({ suggestion: open });
    expect(shown).not.toContain('data-gone="true"');
    expect(shown).not.toContain("inert");
    expect(note({ suggestion: null })).not.toContain("coach-dismiss-suggestion");
  });

  it("says the figures it states that are not in the record, and only when there are any", () => {
    expect(note({ unmatched: ["40", "12.5"] })).toContain("Not matched to your record: 40, 12.5");
    expect(note({ unmatched: ["40"] })).toContain('data-testid="coach-unmatched"');
    expect(note({ unmatched: [] })).not.toContain("coach-unmatched");
  });

  it("says the plan changed only when it did", () => {
    expect(note({ planUpdated: true })).toContain("Plan updated");
    expect(note({ planUpdated: false })).not.toContain("Plan updated");
  });
});

describe("ChangePreview", () => {
  it("shows material consequences before approval without publishing internal checks", () => {
    const html = preview("travel", "open", { review: { changes: [] }, lines: [
      { tone: "warn", text: "internal-check" }, { tone: "warn", material: true, text: "visible-consequence" },
    ] });
    expect(html).not.toContain("internal-check");
    expect(html).toContain("visible-consequence");
    expect(html.indexOf("visible-consequence")).toBeLessThan(html.indexOf('data-testid="coach-apply"'));
  });
  it("offers to apply a change the plan can carry, and only to dismiss one it cannot", () => {
    expect(preview("travel")).toContain('data-testid="coach-apply"');
    expect(preview("travel")).toContain('data-testid="coach-not-now"');
    const blocked = preview("blocked");
    expect(blocked).not.toContain('data-testid="coach-apply"');
    expect(blocked).toContain('data-testid="coach-not-now"');
  });

  it("draws the week before as an outline until the change is applied, then offers nothing more", () => {
    expect(count(preview("travel"), 'data-testid="coach-was"')).toBe(4);
    const applied = preview("travel", "applied");
    expect(applied).not.toContain('data-testid="coach-was"');
    expect(applied).not.toContain('data-testid="coach-apply"');
    expect(applied).not.toContain('data-testid="coach-not-now"');
  });

  it("has no figure when there are no weeks to show", () => {
    expect(count(preview("answer"), 'data-testid="coach-week"')).toBe(0);
  });

  it("offers to answer a question it still needs answered only on a change that is open and only where the athlete can reply", () => {
    const goal = goalPreview();
    const html = (status: PreviewView["status"], onAnswer?: (question: string) => void) => renderToStaticMarkup(<ChangePreview preview={{ ...goal, status }} onApply={noop} onNotNow={noop} {...(onAnswer ? { onAnswer } : {})} />);
    expect(count(html("open", noop), 'data-testid="coach-preview-answer"')).toBe(1);
    expect(html("open", noop)).toContain('aria-label="Answer: Which days can you get to the pool?"');
    expect(html("open")).not.toContain("coach-preview-answer");
    expect(html("applied", noop)).not.toContain("coach-preview-answer");
    expect(html("open", noop)).toContain("Which days can you get to the pool?");
  });

  it("draws a change that starts after the next block as an outline only: a band for each run of the same kind of week, with no bars and no minutes", () => {
    const html = renderToStaticMarkup(<ChangePreview preview={goalPreview()} onApply={noop} onNotNow={noop} />);
    expect(html).toContain("Outline, 5 Jul to 12 Sep");
    expect(count(html, 'data-testid="coach-week"')).toBe(0);
    expect(count(html, 'data-testid="coach-outline-band"')).toBe(6);
    expect(html).toContain("Return, 4 weeks from 19 Jul");
    // The legend says what each colour is; the bands carry no words.
    expect(html.match(/>Return</g)).toHaveLength(1);
    expect(html.match(/>Taper</g)).toHaveLength(1);
    expect(html).not.toMatch(/Next (four )?weeks/);
    expect(html).not.toMatch(/\d+ min/);
  });

  it("draws the next block as bars, captioned with where they begin, and what lies after it as an outline", () => {
    const html = renderToStaticMarkup(<ChangePreview preview={goalPreview(true)} onApply={noop} onNotNow={noop} />);
    expect(html).toMatch(/Six weeks from /);
    expect(count(html, 'data-testid="coach-week"')).toBe(6);
    expect(html).toMatch(/Outline, /);
    expect(count(html, 'data-testid="coach-outline"')).toBe(1);
    expect(html.indexOf("Six weeks from ")).toBeLessThan(html.indexOf("Outline, "));
    expect(preview("travel")).toMatch(/Four weeks from /);
    expect(preview("travel")).not.toContain('data-testid="coach-outline"');
  });

  it("offers Undo on a change that was applied and can be put back, and says Undone once it was, with nothing to press", () => {
    expect(preview("travel", "applied", { undoable: true }, noop)).toContain('data-testid="coach-undo"');
    for (const html of [preview("travel", "applied", {}, noop), preview("travel", "applied", { undoable: true }), preview("travel", "open", { undoable: true }, noop)]) expect(html).not.toContain('data-testid="coach-undo"');
    const undone = preview("travel", "undone", { undoable: true }, noop);
    expect(undone).toContain('data-testid="coach-undone"');
    expect(undone).toContain("Undone");
    expect(undone).not.toContain('data-testid="coach-undo"');
    expect(undone).not.toContain('data-testid="coach-apply"');
    expect(undone).toContain('data-status="undone"');
  });
});

describe("CoachThread", () => {
  const handlers = { onAnswer: noop, onDismissSuggestion: noop, onApply: noop, onNotNow: noop };
  it("separates messages on different local days without splitting the same day's replies", () => {
    const html = renderToStaticMarkup(<CoachThread handlers={handlers} items={[
      { kind: "athlete", id: "third", text: "Third", quote: null, day: "2027-01-10" },
      { kind: "athlete", id: "second", text: "Second", quote: null, day: "2027-01-10" },
      { kind: "athlete", id: "first", text: "First", quote: null, day: "2027-01-09" },
    ]} />);
    expect(count(html, "10 Jan")).toBe(1);
    expect(html.indexOf("First")).toBeLessThan(html.indexOf("10 Jan"));
    expect(html.indexOf("10 Jan")).toBeLessThan(html.indexOf("Second"));
  });
  it("renders each kind of entry, and a link to Settings when the coach is off", () => {
    const html = renderToStaticMarkup(
      <CoachThread
        handlers={handlers}
        items={[
          ...earlier(),
          { kind: "athlete", id: "a", text: "Hello", quote: "Q?" },
          { kind: "typing", id: "t" },
          { kind: "notice", id: "n", tone: "warn", text: "Something" },
          { kind: "off", id: "o" },
        ]}
      />,
    );
    expect(count(html, "<details")).toBe(2);
    expect(html).toContain("Hello");
    expect(html).toContain('role="status"');
    expect(html).toMatch(/<a[^>]*href="\/app\/settings"/);
  });

  it("draws a swimming plan and the coach's questions about one, under the coach's orb, and the plan is decided through the thread's handlers", () => {
    const items = [{ kind: "swim" as const, id: "s1", swim: swimPlanFixture() }, { kind: "swim-ask" as const, id: "a1", ask: swimAskFixture() }];
    const html = renderToStaticMarkup(<CoachThread handlers={{ ...handlers, onSwimAnswer: noop }} items={items} />);
    expect(html).toContain('data-testid="coach-swim"');
    expect(html).toContain('data-testid="coach-swim-accept"');
    expect(html).toContain('data-testid="coach-swim-ask"');
    // The questions about how they swim are one form, with one button.
    expect(count(html, 'data-testid="coach-swim-form"')).toBe(1);
    expect(count(html, 'data-testid="coach-swim-send"')).toBe(1);
    expect(count(html, 'data-testid="coach-swim-field"')).toBe(swimAskFixture().questions.length);
    expect(html).not.toContain("coach-swim-answer");
    expect(count(html, 'data-state="idle"')).toBeGreaterThanOrEqual(2);
    // Without a way to answer the questions are shown, with no form and no button.
    const quiet = renderToStaticMarkup(<CoachThread handlers={{ onDismissSuggestion: noop, onApply: noop, onNotNow: noop }} items={items} />);
    expect(quiet).toContain('data-testid="coach-swim-ask"');
    expect(quiet).not.toContain("coach-swim-form");
    expect(quiet).not.toContain("coach-swim-answer");
    expect(count(quiet, 'data-testid="coach-swim-question"')).toBe(swimAskFixture().questions.length);
  });

  it("takes an accepted week or swimming plan back through the thread's handler, for the card it is on, and offers nothing without one", () => {
    const items = [
      { kind: "week" as const, id: "w1", week: { ...weekLayoutFixture("accepted"), undoable: true as const } },
      { kind: "swim" as const, id: "s1", swim: { ...swimPlanFixture("accepted"), undoable: true as const } },
    ];
    const html = renderToStaticMarkup(<CoachThread handlers={{ ...handlers, onUndo: async () => {} }} items={items} />);
    expect(html).toContain('data-testid="coach-layout-undo"');
    expect(html).toContain('data-testid="coach-swim-undo"');
    const quiet = renderToStaticMarkup(<CoachThread handlers={handlers} items={items} />);
    expect(quiet).not.toContain("coach-layout-undo");
    expect(quiet).not.toContain("coach-swim-undo");
  });

  it("draws a card for each watch swim, with the buttons where the thread can record one and none where it cannot", () => {
    const items = swimResultFixtures().map((result) => ({ kind: "swim-result" as const, id: `swim-result-${result.activityId}`, result }));
    const html = renderToStaticMarkup(<CoachThread handlers={{ ...handlers, onRecordSwim: noop, onDeclineSwim: noop }} items={items} />);
    expect(count(html, 'data-testid="coach-swim-result"')).toBe(2);
    expect(count(html, 'data-testid="coach-swim-result-record"')).toBe(2);
    expect(count(html, 'data-testid="coach-swim-result-skip"')).toBe(2);
    const recordOnly = renderToStaticMarkup(<CoachThread handlers={{ ...handlers, onRecordSwim: noop }} items={items} />);
    expect(count(recordOnly, 'data-testid="coach-swim-result-record"')).toBe(2);
    expect(recordOnly).not.toContain("coach-swim-result-skip");
    const quiet = renderToStaticMarkup(<CoachThread handlers={handlers} items={items} />);
    expect(count(quiet, 'data-testid="coach-swim-result"')).toBe(2);
    expect(quiet).not.toContain("coach-swim-result-record");
  });
});

describe("SwimProgressionCard", () => {
  const handlers = { onAnswer: noop, onDismissSuggestion: noop, onApply: noop, onNotNow: noop };
  const { effort, progress, hold } = swimProgressionFixtures();
  const card = (view: typeof effort, props: Partial<Parameters<typeof SwimProgressionCard>[0]> = {}) => renderToStaticMarkup(<SwimProgressionCard progression={view} {...props} />);

  it("asks for the week's effort with each swim listed, the effort to choose and a button to save it that waits for one, and one to put the question aside", () => {
    const html = card(effort, { onEffort: noop, onSkip: noop });
    expect(html).toContain('data-kind="effort"');
    expect(count(html, "<li")).toBe(3);
    expect(count(html, 'aria-pressed="false"')).toBe(10);
    expect(html).toContain('data-value=""');
    expect(html).toMatch(/data-testid="coach-swim-progression-save"[^>]*disabled/);
    expect(html).toContain('data-testid="coach-swim-progression-skip"');
  });

  it("has no effort and no buttons where the thread cannot give one, and no button to put the question aside without a way to give it: varying only that", () => {
    const quiet = card(effort);
    expect(quiet).toContain(effort.kind === "effort" ? effort.swims[0]! : "");
    for (const absent of ["coach-swim-progression-effort", "coach-swim-progression-save", "coach-swim-progression-skip"]) expect(quiet).not.toContain(absent);
    const give = card(effort, { onEffort: noop });
    expect(give).toContain("coach-swim-progression-save");
    expect(give).not.toContain("coach-swim-progression-skip");
  });

  it("says what is recommended, what it rests on with where each fact comes from, and what changes, with a button to apply it and one to keep the week as planned", () => {
    const html = card(progress, { onApply: noop, onKeep: noop });
    expect(html).toContain('data-kind="proposal"');
    if (progress.kind !== "proposal") throw new Error("expected a recommendation");
    expect(html).toContain(progress.verdict);
    expect(count(html, 'data-testid="coach-swim-progression-fact"')).toBe(progress.facts.length);
    for (const basis of ["record", "stated", "default"]) expect(html).toContain(`data-basis="${basis}"`);
    for (const change of progress.changes) expect(html).toContain(change.dayLabel);
    expect(html).toContain('data-testid="coach-swim-progression-apply"');
    expect(html).toContain('data-testid="coach-swim-progression-keep"');
  });

  it("has one button for a week that stays as planned, and none without a way to answer: varying only that", () => {
    const held = card(hold, { onApply: noop, onKeep: noop });
    expect(held).toContain("coach-swim-progression-apply");
    expect(held).not.toContain("coach-swim-progression-keep");
    expect(held).not.toContain("coach-swim-progression-changes");
    const quiet = card(progress);
    expect(quiet).toContain(progress.kind === "proposal" ? progress.verdict : "");
    for (const absent of ["coach-swim-progression-apply", "coach-swim-progression-keep"]) expect(quiet).not.toContain(absent);
    const applyOnly = card(progress, { onApply: noop });
    expect(applyOnly).toContain("coach-swim-progression-apply");
    expect(applyOnly).not.toContain("coach-swim-progression-keep");
  });

  it("is drawn by the thread with the buttons where it can answer and none where it cannot", () => {
    const items = [{ kind: "swim-progression" as const, id: "swim-progression-0", progression: effort }];
    const html = renderToStaticMarkup(<CoachThread handlers={{ ...handlers, onSwimEffort: noop, onSwimEffortSkip: noop }} items={items} />);
    expect(html).toContain('data-testid="coach-swim-progression"');
    expect(html).toContain("coach-swim-progression-save");
    expect(html).toContain("coach-swim-progression-skip");
    const quiet = renderToStaticMarkup(<CoachThread handlers={handlers} items={items} />);
    expect(quiet).toContain('data-testid="coach-swim-progression"');
    expect(quiet).not.toContain("coach-swim-progression-save");
    const decided = renderToStaticMarkup(<CoachThread handlers={{ ...handlers, onSwimDecide: noop }} items={[{ kind: "swim-progression" as const, id: "swim-progression-1", progression: progress }]} />);
    expect(decided).toContain("coach-swim-progression-apply");
    expect(decided).toContain("coach-swim-progression-keep");
  });
});

describe("WeekLayoutCard", () => {
  const card = (status: "open" | "accepted" | "dismissed" = "open", over: Partial<ReturnType<typeof weekLayoutFixture>> = {}) =>
    renderToStaticMarkup(<WeekLayoutCard week={{ ...weekLayoutFixture(status), ...over }} onAccept={noop} onNotNow={noop} />);

  it("offers a library choice without preselecting a permanent addition or accepting the week", () => {
    const html = card("open", { movementReview: [{ slug: "pause-goblet-squat", name: "Pause goblet squat", sessions: ["Mon · Strength"], alternative: "goblet-squat", alternativeName: "Goblet Squat",
      addition: { name: "Pause goblet squat", reference: "goblet-squat", variation: true, loading: "external",
        referenceName: "Goblet Squat", equipment: "Dumbbell", muscles: ["Quads"], steps: ["Hold the weight.", "Pause."] } }] });
    expect(html).toMatch(/data-testid="coach-layout-accept"[^>]*disabled/);
    expect(html.match(/type="radio"/g)).toHaveLength(3);
    expect(html).not.toContain("checked=");
    expect(html).toContain("Pause goblet squat");
    expect(html).toContain("Hold the weight.");
  });

  it("draws the swimming plan its swims are the plan's of as a line that opens to what the plan rests on and its weeks of swims, with no way to accept or leave it apart from the week; and nothing of one when it has none", () => {
    const swim = swimPlanFixture("open");
    const html = card("open", { swim });
    expect(html).toContain('data-testid="coach-layout-swim-plan"');
    expect(html).toContain(swim.summary);
    expect(html).toMatch(/aria-expanded="false"[^>]*data-testid="coach-layout-swim-plan-toggle"/);
    expect(html).toMatch(/hidden=""[^>]*data-testid="coach-layout-swim-plan-body"/);
    expect(count(html, 'data-testid="coach-swim-fact"')).toBe(swim.facts.length);
    expect(count(html, 'data-testid="coach-swim-week"')).toBe(swim.weeks.length);
    for (const absent of ["coach-swim-accept", "coach-swim-not-now", "coach-swim-undo"]) expect(html).not.toContain(absent);
    for (const absent of ["coach-layout-swim-plan", "coach-swim-fact"]) expect(card("open")).not.toContain(absent);
    expect(card("accepted", { swim: swimPlanFixture("accepted") })).toContain('data-testid="coach-layout-swim-plan"');
  });

  it("says what the week is for above the days, with the event and the coach's reasons for the week, and nothing but those; and with no such record the reasons stay below the days", () => {
    const week = weekLayoutFixture("open", false, false, false, true);
    const html = card("open", week);
    expect(html.indexOf('data-testid="coach-week-why"')).toBeGreaterThan(-1);
    expect(html.indexOf('data-testid="coach-week-why"')).toBeLessThan(html.indexOf('data-testid="coach-layout-day"'));
    expect(html).toContain(week.why!.event!);
    expect(count(html, 'data-testid="coach-layout-reason"')).toBe(week.reasons.length);
    expect(html.lastIndexOf('data-testid="coach-layout-reason"')).toBeLessThan(html.indexOf('data-testid="coach-layout-day"'));
    for (const absent of ["coach-week-why-title", "coach-week-why-objective", "coach-week-why-rows", "coach-week-why-note", "coach-week-why-figures", "coach-week-why-evidence"]) expect(html).not.toContain(absent);
    const bare = card("open");
    expect(bare).not.toContain("coach-week-why");
    expect(bare.indexOf('data-testid="coach-layout-reason"')).toBeGreaterThan(bare.indexOf('data-testid="coach-layout-day"'));
    expect(card("accepted", { ...week })).toContain('data-testid="coach-week-why"');
  });

  it("draws the block the week is one of: its title, where the week is in it, its weeks by kind with this one marked, what rises and its lifts; and nothing of one when it is not", () => {
    const block = weekLayoutFixture("open", false, false, true).block!;
    const html = card("open", { block });
    expect(html).toContain('data-testid="coach-layout-block"');
    expect(html).toContain(block.title);
    expect(html).toContain(">Week 1 of 4<");
    expect(count(html, 'data-current="true"')).toBe(1);
    expect(count(html, 'data-current="false"')).toBe(3);
    for (const entry of block.levers) expect(html).toContain(entry.text);
    expect(html).toContain("Main lifts: Bench press, High-bar back squat");
    const without = card("open");
    for (const absent of ["coach-layout-block", "Main lifts:"]) expect(without).not.toContain(absent);
    const bare = card("open", { block: { ...block, position: null, levers: [], lifts: null } });
    expect(bare).toContain('data-testid="coach-layout-block"');
    for (const absent of ["coach-layout-block-position", "coach-layout-block-levers", "coach-layout-block-lifts"]) expect(bare).not.toContain(absent);
  });

  it("draws the seven days in order, a chip for each session, and a rest day for each day with none", () => {
    const html = card();
    expect(count(html, 'data-testid="coach-layout-day"')).toBe(7);
    expect(count(html, 'data-testid="coach-layout-session"')).toBe(7);
    expect(count(html, 'data-empty="true"')).toBe(1);
    const days = [...html.matchAll(/<li class="[^"]*" data-testid="coach-layout-day"/g)];
    expect(days).toHaveLength(7);
    // Monday comes before Sunday.
    expect(html.indexOf("Mon")).toBeLessThan(html.indexOf("Sun"));
  });

  it("draws a day gone by as what the athlete did on it, or as nothing logged, and not as a rest day; a day with nothing laid out that is not gone by is still a rest day", () => {
    const base = weekLayoutFixture("open");
    const days = base.days.map((entry, index) => (index === 0 ? { ...entry, sessions: [], done: [{ modality: "strength" as const, label: "Strength", minutes: 63, detail: null }] } : index === 1 ? { ...entry, sessions: [], done: [] } : entry));
    const html = card("open", { days });
    expect(count(html, 'data-testid="coach-layout-done"')).toBe(1);
    expect(html).toContain("63 min");
    expect(html).toContain("Done");
    expect(count(html, "Nothing logged")).toBe(1);
    expect(count(html, "Rest<")).toBe(count(card(), "Rest<"));
    expect(count(html, 'data-testid="coach-layout-session"')).toBe(count(card(), 'data-testid="coach-layout-session"') - base.days[0]!.sessions.length - base.days[1]!.sessions.length);
    // Without what they did, the same days are rest days.
    expect(card()).not.toContain("Nothing logged");
    // A session the record holds nothing of cannot be opened.
    expect(count(html, 'data-testid="coach-layout-done-toggle"')).toBe(0);
  });

  it("opens a session the athlete did to what the record holds of it, one at a time or with all the details, and leaves one that holds nothing as a row", () => {
    const base = weekLayoutFixture("open");
    const lifted = { modality: "strength" as const, label: "Strength", minutes: 63, detail: { kind: "steps" as const, lines: ["Bench Press (flat): 3 × 5 at 90 kg", "Weighted Pull-Up: 3 × 4 at 15 kg"] } };
    const ran = { modality: "run" as const, label: "Running", minutes: 38, detail: null };
    const days = base.days.map((entry, index) => (index === 0 ? { ...entry, sessions: [], done: [lifted, ran] } : entry));
    const week = { ...base, days, hasDetail: true };
    const closed = renderToStaticMarkup(<WeekLayoutCard week={week} onAccept={noop} onNotNow={noop} />);
    expect(count(closed, 'data-testid="coach-layout-done"')).toBe(2);
    expect(count(closed, 'data-testid="coach-layout-done-toggle"')).toBe(1);
    expect(closed).toMatch(/<button[^>]*aria-expanded="false"[^>]*data-testid="coach-layout-done-toggle"/);
    expect(closed).toMatch(/<div[^>]*hidden=""[^>]*data-testid="coach-layout-done-detail"|<div[^>]*data-testid="coach-layout-done-detail"[^>]*hidden=""/);
    const open = renderToStaticMarkup(<WeekLayoutCard week={week} onAccept={noop} onNotNow={noop} defaultOpen />);
    expect(open).toMatch(/<button[^>]*aria-expanded="true"[^>]*data-testid="coach-layout-done-toggle"/);
    expect(open).toContain("Bench Press (flat): 3 × 5 at 90 kg");
    expect(open).toContain("Weighted Pull-Up: 3 × 4 at 15 kg");
    // The button that opens every detail is there for a week whose only detail is of what they did.
    const onlyDone = { ...week, days: week.days.map((entry) => ({ ...entry, sessions: entry.sessions.map((session) => ({ ...session, detail: null })) })) };
    expect(renderToStaticMarkup(<WeekLayoutCard week={onlyDone} onAccept={noop} onNotNow={noop} />)).toContain('data-testid="coach-layout-toggle-all"');
  });

  it("draws a session that has a warm-up, main lifts and accessories in that order, each under its heading, and a session of one kind with none", () => {
    const html = renderToStaticMarkup(<WeekLayoutCard week={weekLayoutFixture()} onAccept={noop} onNotNow={noop} defaultOpen />);
    // Monday and Thursday have all three; Saturday's stations and the ride have no exercises to group.
    const headings = [...html.matchAll(/data-testid="coach-layout-section"[^>]*>(?:<div[^>]*>)([^<]+)</g)].map((match) => match[1]);
    expect(headings).toEqual(["Warm-up", "Main lifts", "Accessories", "Warm-up", "Main lifts", "Accessories"]);
    const monday = html.slice(html.indexOf("Upper body strength"), html.indexOf("Easy swim"));
    expect(monday.indexOf("Warm-up")).toBeLessThan(monday.indexOf("Main lifts"));
    expect(monday.indexOf("Main lifts")).toBeLessThan(monday.indexOf("Accessories"));
    expect(monday.indexOf("Accessories")).toBeLessThan(monday.indexOf("Dumbbell lateral raise"));
    expect(monday.indexOf("Keep your elbows straight.")).toBeLessThan(monday.indexOf("Main lifts"));
    // What they last did of the bench is under its working set; the ramp the app adds before it is not drawn.
    expect(count(monday, "4 × 5 at 77.5 kg")).toBe(1);
    expect(count(monday, "Bench press")).toBe(1);
  });

  it("gives each chip the colour of its kind, its minutes and its hardness", () => {
    const html = card();
    expect(count(html, 'data-modality="strength"')).toBe(2);
    expect(html).toContain("--c:var(--m-strength)");
    expect(count(html, 'data-intensity="hard"')).toBe(2);
    expect(count(html, 'data-intensity="moderate"')).toBe(2);
    expect(count(html, 'data-intensity="easy"')).toBe(3);
    expect(html).toMatch(/60 min/);
    expect(count(html, 'data-held="true"')).toBe(0);
  });

  it("asks before it replaces a program or goes on a day that has something planned, and only then, with a button that says what it does", () => {
    const base = weekLayoutFixture("open");
    const date = base.days[1]!.date;
    const replacing = card("open", { review: { revision: "a".repeat(32), replaces: "Hybrid block", replacesBlockId: "b1", overlaps: [{ date, title: "Easy swim" }] } });
    expect(replacing).toContain("This replaces your current program, Hybrid block.");
    expect(replacing).toContain('data-testid="coach-layout-overlap"');
    expect(replacing).toContain(`${base.days[1]!.dateLabel} · Easy swim`);
    expect(replacing).toContain('data-testid="coach-layout-confirm"');
    expect(replacing).toContain("Replace and add");
    expect(replacing).toContain('data-testid="coach-layout-cancel"');
    expect(replacing).not.toContain('data-testid="coach-layout-accept"');
    const planned = card("open", { review: { revision: "a".repeat(32), replaces: null, replacesBlockId: null, overlaps: [{ date, title: "Easy swim" }] } });
    expect(planned).toContain("Add anyway");
    expect(planned).not.toContain("This replaces");
    // Varying one input: with nothing to ask the card is as it was.
    const plain = card("open");
    expect(plain).toContain('data-testid="coach-layout-accept"');
    expect(plain).not.toContain('data-testid="coach-layout-review"');
    expect(plain).not.toContain('data-testid="coach-layout-confirm"');
    // A week that is already accepted asks nothing.
    const accepted = card("accepted", { review: { revision: "a".repeat(32), replaces: "Hybrid block", replacesBlockId: "b1", overlaps: [] } });
    expect(accepted).not.toContain('data-testid="coach-layout-review"');
    expect(accepted).not.toContain('data-testid="coach-layout-confirm"');
  });

  it("offers a way to the schedule once the week is accepted and something of it was written there, and says nothing of where the sessions go before", () => {
    const open = card();
    for (const absent of ["coach-layout-place", "coach-layout-session-place", "coach-layout-schedule-link", "On schedule", "Not scheduled", "go on your schedule"]) expect(open).not.toContain(absent);
    const written = { added: [{ date: "2026-11-30", title: "Upper body strength" }], notAdded: [] };
    const accepted = card("accepted", { written });
    expect(accepted).toMatch(/<a [^>]*href="\/app\/plan"[^>]*data-testid="coach-layout-schedule-link"|<a [^>]*data-testid="coach-layout-schedule-link"[^>]*href="\/app\/plan"/);
    for (const absent of ["coach-layout-session-place", "On schedule", "Not scheduled", "stay on this card"]) expect(accepted).not.toContain(absent);
    // Where accepting wrote nothing to the schedule there is no way to it.
    expect(card("accepted")).not.toContain("coach-layout-schedule-link");
    expect(card("accepted", { written: { added: [], notAdded: [] } })).not.toContain("coach-layout-schedule-link");
  });

  it("offers to take an accepted week back out of the schedule only when it can be taken back and there is a way to", () => {
    const week = { ...weekLayoutFixture("accepted"), undoable: true as const };
    const render = (view: typeof week | ReturnType<typeof weekLayoutFixture>, onUndo?: () => void) => renderToStaticMarkup(<WeekLayoutCard week={view} onAccept={noop} onNotNow={noop} {...(onUndo ? { onUndo } : {})} />);
    const html = render(week, noop);
    expect(html).toContain('data-testid="coach-layout-undo"');
    expect(html).toContain("Remove from schedule");
    for (const without of [render(week), render(weekLayoutFixture("accepted"), noop), render({ ...weekLayoutFixture("open"), undoable: true as const }, noop), render({ ...weekLayoutFixture("dismissed"), undoable: true as const }, noop)]) {
      expect(without).not.toContain('data-testid="coach-layout-undo"');
    }
  });

  it("marks a session someone else sets, and only that one", () => {
    expect(count(renderToStaticMarkup(<WeekLayoutCard week={weekLayoutFixture("open", true)} onAccept={noop} onNotNow={noop} />), 'data-held="true"')).toBe(2);
  });

  it("names a swim the swimming plan sets by the plan and opens to its lines, where any other session someone else sets carries no tag of its own", () => {
    const week = weekLayoutFixture("open", true);
    const days = week.days.map((entry) => entry.day === "Tue"
      ? { ...entry, sessions: [{ modality: "swim" as const, label: "Swimming", title: "Technique & base · 1325 m", minutes: 45, intensity: "moderate" as const, held: true, setBy: "swim_plan" as const, note: null, told: null, detail: { kind: "steps" as const, lines: ["Warm-up: 100 m freestyle", "Main set: 20 × 50 m freestyle, steady, rest 25 s"] } }] }
      : entry);
    const html = renderToStaticMarkup(<WeekLayoutCard week={{ ...week, days }} onAccept={noop} onNotNow={noop} defaultOpen />);
    const planned = html.split('data-testid="coach-layout-session"').find((part) => part.includes("Technique &amp; base"))!;
    expect(planned).toContain(">Swim plan<");
    expect(planned).toContain("Warm-up: 100 m freestyle");
    expect(html).not.toContain("Set elsewhere");
    const held = html.split('data-testid="coach-layout-session"').find((part) => part.includes('data-held="true"') && !part.includes("Technique &amp; base"))!;
    expect(held).not.toMatch(/>(easy|moderate|hard)</);
  });

  it("offers Accept and Not now while it is open, and neither once it was answered", () => {
    const open = card();
    expect(open).toContain('data-testid="coach-layout-accept"');
    expect(open).toContain('data-testid="coach-layout-not-now"');
    for (const status of ["accepted", "dismissed"] as const) {
      const answered = card(status);
      expect(answered, status).not.toContain('data-testid="coach-layout-accept"');
      expect(answered, status).not.toContain('data-testid="coach-layout-not-now"');
      expect(answered).toContain(`data-status="${status}"`);
    }
    expect(card("accepted")).toContain("Accepted");
    expect(card("dismissed")).not.toContain("Accepted");
  });

  it("shows the coach's reasons and what the checks said, each as a line, and only when there are some", () => {
    const html = card();
    expect(count(html, 'data-testid="coach-layout-reason"')).toBe(2);
    expect(count(html, 'data-testid="coach-layout-warning"')).toBe(weekLayoutFixture().warnings.length);
    const bare = card("open", { reasons: [], warnings: [], unmatched: [] });
    for (const id of ["coach-layout-reason", "coach-layout-warning", "coach-layout-unmatched"]) expect(bare).not.toContain(id);
    expect(card("open", { unmatched: ["40", "12.5"] })).toMatch(/40.*12\.5/);
  });

  it("is headed by the week's name and nothing else: no total, no comparison with a plan, no count of hard days and no count of warnings; any warnings are lines under the coach's words, before the days", () => {
    const html = card();
    expect(html).toContain(weekLayoutFixture().title);
    for (const absent of ["coach-layout-verdict", "coach-layout-versus", "coach-layout-warnings-link", "No warnings", "No hard days", "than planned", "as planned"]) expect(html).not.toContain(absent);
    expect(html.indexOf('data-testid="coach-layout-warnings"')).toBeGreaterThan(-1);
    expect(html.indexOf('data-testid="coach-layout-warnings"')).toBeLessThan(html.indexOf('data-testid="coach-layout-day"'));
    const quiet = card("open", { warnings: [] });
    expect(quiet).not.toContain('data-testid="coach-layout-warnings"');
    expect(quiet).not.toContain("No warnings");
  });

  it("writes each warning as the sentence the coach said, in the order it was given", () => {
    const warnings = ["Monday has 4 sessions. I usually stop at 3 in a day.", "Six weeks in a row without a lighter one, counting this week."];
    const html = card("open", { warnings });
    const lines = [...html.matchAll(/data-testid="coach-layout-warning"[\s\S]*?<span>([^<]+)<\/span>/g)].map((match) => match[1]);
    expect(lines).toEqual(warnings);
  });
  it("is the card of the thread, under the coach's orb, and can be answered through the thread's handlers", () => {
    const html = renderToStaticMarkup(
      <CoachThread items={[{ kind: "week", id: "w1", week: weekLayoutFixture() }]} handlers={{ onDismissSuggestion: noop, onApply: noop, onNotNow: noop }} />,
    );
    expect(html).toContain('data-testid="coach-layout"');
    expect(html).toContain('data-testid="coach-layout-accept"');
  });

  describe("what each session is", () => {
    const toggles = (html: string) => [...html.matchAll(/<button[^>]*data-testid="coach-layout-toggle"[^>]*>/g)].map((match) => match[0]);
    const panels = (html: string) => [...html.matchAll(/<div[^>]*data-testid="coach-layout-detail"[^>]*>/g)].map((match) => match[0]);

    it("makes each session that says what it is a button that is closed, which controls its own detail, and a session someone else sets stays a plain row", () => {
      const html = card();
      expect(toggles(html)).toHaveLength(7);
      for (const button of toggles(html)) {
        expect(button).toContain('aria-expanded="false"');
        expect(button).toMatch(/aria-controls="([^"]+)"/);
      }
      const controls = toggles(html).map((button) => /aria-controls="([^"]+)"/.exec(button)![1]);
      expect(panels(html).map((panel) => /id="([^"]+)"/.exec(panel)![1])).toEqual(controls);
      expect(new Set(controls).size).toBe(7);
      for (const panel of panels(html)) expect(panel).toContain(" hidden");
      const held = renderToStaticMarkup(<WeekLayoutCard week={weekLayoutFixture("open", true)} onAccept={noop} onNotNow={noop} />);
      expect(toggles(held)).toHaveLength(6);
      expect(count(held, 'data-held="true"')).toBe(2);
      expect(panels(held)).toHaveLength(6);
    });

    it("shows what the athlete told of a run someone else sets on that run, open or accepted, and on no other session, with nothing to open", () => {
      for (const status of ["open", "accepted"] as const) {
        const html = renderToStaticMarkup(<WeekLayoutCard week={weekLayoutFixture(status, true)} onAccept={noop} onNotNow={noop} />);
        expect(count(html, 'data-testid="coach-layout-told"'), status).toBe(toldRuns.length);
        for (const run of toldRuns) expect(html).toContain(run.text);
        const told = html.split('data-testid="coach-layout-session"').slice(1).filter((session) => session.includes('data-testid="coach-layout-told"'));
        expect(told).toHaveLength(toldRuns.length);
        for (const session of told) expect(session).toContain('data-held="true"');
        expect(toggles(html)).toHaveLength(6);
      }
      expect(count(card(), 'data-testid="coach-layout-told"')).toBe(0);
      expect(count(renderToStaticMarkup(<WeekLayoutCard week={weekLayoutFixture("open", true)} onAccept={noop} onNotNow={noop} />), 'data-held="true"')).toBe(2);
    });

    it("has one control for all of them, which shows all while they are closed and hides all while they are open", () => {
      expect(card()).toContain("Show all details");
      expect(card()).not.toContain("Hide all details");
      const open = renderToStaticMarkup(<WeekLayoutCard week={weekLayoutFixture()} onAccept={noop} onNotNow={noop} defaultOpen />);
      expect(open).toContain("Hide all details");
      expect(open).not.toContain("Show all details");
      for (const button of toggles(open)) expect(button).toContain('aria-expanded="true"');
      for (const panel of panels(open)) expect(panel).not.toContain(" hidden");
      expect(count(card(), 'data-testid="coach-layout-toggle-all"')).toBe(1);
    });

    it("draws the exercises with their dose, load and rest, what they last did, a circuit's stations and a cardio part's intervals, and the steps of a swim", () => {
      const html = card("accepted");
      expect(html).toContain("Bench press");
      expect(html).toMatch(/4 × 5/);
      expect(html).toContain("80 kg");
      expect(html).toContain("3 min rest");
      expect(html).toContain("Last: 4 × 5 at 77.5 kg, 23 Nov");
      expect(html).toContain("RIR 2");
      expect(html).toContain("Stations · 5 rounds");
      expect(count(html, 'data-testid="coach-layout-circuit"')).toBe(1);
      expect(count(html, 'data-testid="coach-layout-cardio"')).toBe(3);
      expect(html).toContain("Rowing erg · Threshold · 6 rounds");
      expect(html).toContain("500 m");
      // A ride is one cardio part with its warm-up, work and cool-down as intervals.
      expect(html).toContain("Outdoor Bike \u2014 Easy · Zone 2");
      expect(html).toContain("Steady, conversational");
      expect(html).toContain("200 m easy, any stroke");
      // A main lift is marked as one, and the exercises that are not are not.
      expect(html).toContain('data-role="main"');
      expect(html).toContain('data-role="tendon"');
      expect(count(html, 'data-role="main"')).toBe(2);
    });

    it("has no control for them, and draws no detail, for a layout that says nothing of what its sessions are", () => {
      const bare = weekLayoutFixture();
      const html = card("open", { hasDetail: false, days: bare.days.map((entry) => ({ ...entry, sessions: entry.sessions.map((session) => ({ ...session, detail: null })) })) });
      expect(html).not.toContain("coach-layout-toggle");
      expect(html).not.toContain("coach-layout-detail");
      expect(html).not.toContain("all details");
      expect(count(html, 'data-testid="coach-layout-session"')).toBe(7);
    });

    it("puts Accept and Not now before the days, with the details open or closed", () => {
      for (const defaultOpen of [false, true]) {
        const html = renderToStaticMarkup(<WeekLayoutCard week={weekLayoutFixture()} onAccept={noop} onNotNow={noop} defaultOpen={defaultOpen} />);
        expect(html.indexOf("coach-layout-accept")).toBeLessThan(html.indexOf('data-testid="coach-layout-day"'));
        expect(html.indexOf("coach-layout-not-now")).toBeLessThan(html.indexOf('data-testid="coach-layout-day"'));
      }
    });
  });
});

describe("SwimPlanCard", () => {
  const card = (status: SwimPlanView["status"] = "open", over: Partial<SwimPlanView> = {}, defaultOpen = false) =>
    renderToStaticMarkup(<SwimPlanCard swim={{ ...swimPlanFixture(status), ...over }} onAccept={noop} onNotNow={noop} defaultOpen={defaultOpen} />);
  const open = (html: string) => count(html, 'aria-expanded="true"');
  const hidden = (html: string) => count(html, ' hidden=""');

  it("heads the card with what the plan is in a line", () => {
    const html = card();
    expect(html).toContain('data-testid="coach-swim-summary"');
    expect(html).toContain(swimPlanFixture().summary);
  });

  it("offers to take an accepted plan back out of the calendar only when it can be taken back and there is a way to", () => {
    const render = (swim: SwimPlanView, onUndo?: () => void) => renderToStaticMarkup(<SwimPlanCard swim={swim} onAccept={noop} onNotNow={noop} {...(onUndo ? { onUndo } : {})} />);
    const accepted = { ...swimPlanFixture("accepted"), undoable: true as const };
    const html = render(accepted, noop);
    expect(html).toContain('data-testid="coach-swim-undo"');
    expect(html).toContain("Remove plan");
    for (const without of [render(accepted), render(swimPlanFixture("accepted"), noop), render({ ...swimPlanFixture("open"), undoable: true as const }, noop)]) {
      expect(without).not.toContain('data-testid="coach-swim-undo"');
    }
  });

  it("draws each fact with where it comes from, and tells what they said and what the watch recorded apart", () => {
    const { facts } = swimPlanFixture();
    const html = card();
    expect(count(html, 'data-testid="coach-swim-fact"')).toBe(facts.length);
    const tags = new Map<string, string>();
    for (const [, basis, inner] of html.matchAll(/<li[^>]*data-basis="(record|stated)"[^>]*>(.*?)<\/li>/g)) {
      const spans = [...inner!.matchAll(/<span[^>]*>([^<]*)<\/span>/g)].map((match) => match[1]);
      // The label, the value and the basis each have a line of their own.
      expect(spans.length).toBeGreaterThanOrEqual(3);
      tags.set(basis!, spans[2]!);
    }
    expect([...tags.keys()].sort()).toEqual(["record", "stated"]);
    expect(new Set(tags.values()).size).toBe(2);
    for (const basis of ["record", "stated"] as const) expect(count(html, `data-basis="${basis}"`)).toBe(facts.filter((fact) => fact.basis === basis).length);
  });

  it("quotes the athlete's own words under what they stated, and quotes nothing for the watch or for an assumption", () => {
    const { facts } = swimPlanFixture();
    const html = card();
    const quoted = facts.filter((fact) => fact.from !== null);
    expect(quoted.length).toBeGreaterThan(0);
    expect(quoted.every((fact) => fact.basis === "stated")).toBe(true);
    expect(count(html, 'data-testid="coach-swim-quote"')).toBe(quoted.length);
    expect(html).toContain("\u201cI can swim 400 m without stopping.\u201d");
  });

  it("says that accepting replaces the swim plan that is over, only when it does", () => {
    const html = card("open", { replaces: "Replaces your swim plan that ended 14 Nov." });
    expect(html).toContain('data-testid="coach-swim-replaces"');
    expect(html).toContain("Replaces your swim plan that ended 14 Nov.");
    expect(card("open", { replaces: null })).not.toContain("coach-swim-replaces");
    expect(card()).not.toContain("coach-swim-replaces");
  });

  it("draws the notes as warnings, what is already planned on the days it swims, the reasons and the figures that matched nothing, each only when there are any", () => {
    const html = card("open", { unmatched: ["1500 m"] });
    expect(count(html, 'data-testid="coach-swim-note"')).toBe(swimPlanFixture().notes.length);
    expect(count(html, 'data-tone="warn"')).toBe(swimPlanFixture().notes.length);
    expect(html).toContain('data-testid="coach-swim-same-day"');
    expect(html).toContain(swimPlanFixture().sameDay[0]!.title);
    expect(count(html, 'data-testid="coach-swim-reason"')).toBe(swimPlanFixture().reasons.length);
    expect(html).toContain("1500 m");
    const bare = card("open", { notes: [], sameDay: [], reasons: [] });
    for (const part of ["coach-swim-note", "coach-swim-same-day", "coach-swim-reason", "coach-swim-unmatched"]) expect(bare).not.toContain(part);
  });

  it("draws every week with its swims, the first week open and the rest closed, and each swim closed to its lines", () => {
    const { weeks } = swimPlanFixture();
    const html = card();
    expect(count(html, 'data-testid="coach-swim-week"')).toBe(weeks.length);
    expect(count(html, 'data-testid="coach-swim-day"')).toBe(weeks.flatMap((week) => week.swims).length);
    expect(open(html)).toBe(1);
    expect(html).toMatch(/<button[^>]*aria-expanded="true"[^>]*data-testid="coach-swim-week-toggle"/);
    // The other weeks, and every swim's lines, are closed.
    expect(hidden(html)).toBe(weeks.length - 1 + weeks.flatMap((week) => week.swims).length);
    expect(html).toContain(weeks[0]!.swims[0]!.lines[0]!);
    // A swim is told by its day, its title and its total.
    expect(html).toContain(weeks[0]!.swims[0]!.dateLabel);
    expect(html).toContain(weeks[0]!.swims[0]!.total);
  });

  it("opens every week and every swim when all the details are shown, and the control to do so changes with it", () => {
    const html = card("open", {}, true);
    expect(html).not.toContain('aria-expanded="false"');
    expect(hidden(html)).toBe(0);
    expect(card()).not.toBe(html);
    const toggle = (markup: string) => markup.match(/<button[^>]*data-testid="coach-swim-toggle-all"[^>]*>([^<]*)<\/button>/)?.[1];
    expect(toggle(card())).toBeTruthy();
    expect(toggle(html)).toBeTruthy();
    expect(toggle(html)).not.toBe(toggle(card()));
  });

  it("keeps the longest plan short: sixteen weeks of seven swims have one week open", () => {
    const swims = Array.from({ length: 7 }, (_, i) => ({ date: `2027-01-${String(i + 4).padStart(2, "0")}`, dateLabel: `Day ${i}`, title: "Swim", total: "1000 m", about: null, lines: ["Warm-up: 100 m freestyle", "Main set: 8 × 100 m freestyle"] }));
    const weeks = Array.from({ length: 16 }, (_, w) => ({ startLabel: `Week ${w + 1}`, swims }));
    const html = card("open", { weeks });
    expect(count(html, 'data-testid="coach-swim-week"')).toBe(16);
    expect(open(html)).toBe(1);
    expect(count(html, 'aria-expanded="false"')).toBe(15 + 16 * 7);
  });

  it("has no control for the details of a plan that has no weeks, and a swim with no lines is a row that cannot be opened", () => {
    expect(card("open", { weeks: [] })).not.toContain("coach-swim-toggle-all");
    const bare = card("open", { weeks: [{ startLabel: "Week 1", swims: [{ date: "2027-01-05", dateLabel: "Tue 5 Jan", title: "Swim", total: "900 m", about: null, lines: [] }] }] });
    expect(bare).not.toContain('data-testid="coach-swim-day-toggle"');
    expect(bare).not.toContain('data-testid="coach-swim-lines"');
    expect(bare).toContain("Tue 5 Jan");
  });

  it("has Accept and Not now only while it is open, after the plan and what it says", () => {
    const html = card("open");
    expect(html).toContain('data-testid="coach-swim-accept"');
    expect(html).toContain('data-testid="coach-swim-not-now"');
    expect(html.indexOf("coach-swim-week-toggle")).toBeLessThan(html.indexOf("coach-swim-accept"));
    expect(html.indexOf("coach-swim-note")).toBeLessThan(html.indexOf("coach-swim-accept"));
    expect(html).toContain('data-status="open"');
    expect(html).not.toContain("Accepted");
    for (const status of ["accepted", "dismissed"] as const) {
      const closed = card(status);
      expect(closed, status).not.toContain("coach-swim-accept");
      expect(closed, status).not.toContain("coach-swim-not-now");
      expect(closed, status).toContain(`data-status="${status}"`);
    }
  });

  it("marks an accepted plan as accepted, with the plan still drawn, and a declined one not", () => {
    const accepted = card("accepted");
    expect(accepted).toContain("Accepted");
    expect(count(accepted, 'data-testid="coach-swim-fact"')).toBe(swimPlanFixture().facts.length);
    expect(count(accepted, 'data-testid="coach-swim-week"')).toBe(swimPlanFixture().weeks.length);
    expect(card("dismissed")).not.toContain("Accepted");
  });
});

describe("SwimAskCard", () => {
  type Node = { props?: { children?: unknown; onClick?: () => void; "data-testid"?: string } } | string | null | undefined;
  /** The elements of what a component without state returns, found by their test id. */
  const find = (node: unknown, testid: string): NonNullable<Node>[] => {
    if (Array.isArray(node)) return node.flatMap((child) => find(child, testid));
    if (typeof node !== "object" || node === null) return [];
    const element = node as { props?: { children?: unknown; "data-testid"?: string } };
    return [...(element.props?.["data-testid"] === testid ? [element] : []), ...find(element.props?.children, testid)];
  };
  const own = swimAskView(["Which days can you swim?", "Is the pool open on Sundays?"]);

  it("asks a question of the coach's own with a button to answer it that says which one", () => {
    const answered: string[] = [];
    const tree = SwimAskQuestions({ questions: own.questions, onAnswer: (id) => answered.push(id) });
    const buttons = find(tree, "coach-swim-answer");
    expect(buttons).toHaveLength(own.questions.length);
    (buttons[1] as { props: { onClick: () => void } }).props.onClick();
    expect(answered).toEqual([own.questions[1]!.id]);
    const html = renderToStaticMarkup(<SwimAskCard ask={own} onAnswer={noop} />);
    expect(count(html, 'data-testid="coach-swim-question"')).toBe(own.questions.length);
    expect(count(html, 'data-testid="coach-swim-answer"')).toBe(own.questions.length);
    expect(html).not.toContain("coach-swim-form");
    for (const question of own.questions) expect(html).toContain(question.text);
  });

  it("shows the questions without a button where the athlete cannot reply", () => {
    const html = renderToStaticMarkup(<SwimAskCard ask={own} />);
    expect(count(html, 'data-testid="coach-swim-question"')).toBe(own.questions.length);
    expect(html).not.toContain("coach-swim-answer");
  });

  it("is one form for the questions about how they swim: the distance with its unit, and strokes, equipment and level to choose, sent with one button that waits until each has an answer", () => {
    const html = renderToStaticMarkup(<SwimAskCard ask={swimAskFixture()} onSend={noop} />);
    expect(count(html, "<form")).toBe(1);
    expect(count(html, 'data-testid="coach-swim-field"')).toBe(4);
    expect(html).toContain('data-testid="coach-swim-distance"');
    for (const label of ["Freestyle", "Backstroke", "Breaststroke", "Butterfly", "Kickboard", "Pull buoy", "Fins", "Paddles", "Snorkel", "None", "Beginner", "Returning after a break", "Regular", "Trained", "lengths"]) expect(html, label).toContain(`>${label}</button>`);
    // The distance is in metres until the athlete says otherwise, and nothing else is chosen.
    expect(count(html, 'aria-pressed="true"')).toBe(1);
    expect(html).toMatch(/data-testid="coach-swim-send"[^>]*disabled/);
    expect(html).not.toContain("coach-swim-answer");
  });

  it("is only the fields of the questions that were asked, and the coach's own questions beside them keep their buttons", () => {
    const some = swimAskView([STROKES_QUESTION, LEVEL_QUESTION, "Which days can you swim?"]);
    const html = renderToStaticMarkup(<SwimAskCard ask={some} onSend={noop} onAnswer={noop} />);
    expect(count(html, 'data-testid="coach-swim-field"')).toBe(2);
    expect(html).not.toContain("coach-swim-distance");
    expect(html).toContain('data-field="strokes"');
    expect(html).toContain('data-field="level"');
    expect(html).not.toContain('data-field="equipment"');
    expect(count(html, 'data-testid="coach-swim-answer"')).toBe(1);
  });

  it("takes a choice in when it is tapped and out when it is tapped again", () => {
    expect(toggleIn([], "fins")).toEqual(["fins"]);
    expect(toggleIn(["fins"], "paddles")).toEqual(["fins", "paddles"]);
    expect(toggleIn(["fins", "paddles"], "fins")).toEqual(["paddles"]);
  });

  it("makes none of the equipment exclusive: it clears the items, an item clears it, and taking out the last item chooses nothing", () => {
    expect(toggleEquipment(null, "none")).toEqual([]);
    expect(toggleEquipment(["fins", "snorkel"], "none")).toEqual([]);
    expect(toggleEquipment([], "none")).toBeNull();
    expect(toggleEquipment([], "fins")).toEqual(["fins"]);
    expect(toggleEquipment(null, "fins")).toEqual(["fins"]);
    expect(toggleEquipment(["fins", "snorkel"], "fins")).toEqual(["snorkel"]);
    expect(toggleEquipment(["fins"], "fins")).toBeNull();
  });

  it("reads how far they swim as a figure of more than 0 and under 10 000 with at most two decimals, a comma being a decimal point", () => {
    for (const [typed, amount] of [["800", 800], [" 800 ", 800], ["16", 16], ["1,5", 1.5], ["1.25", 1.25], ["9999", 9999], ["0.5", 0.5]] as const) expect(amountOf(typed), typed).toBe(amount);
    for (const typed of ["", "0", "0.0", "-5", "abc", "800 m", "1.234", "10000", "1e3", "8 00", "."]) expect(amountOf(typed), typed).toBeNull();
  });

  it("sends nothing until every question has an answer, and then what was chosen for the questions that were asked", () => {
    const all = ["distance", "strokes", "equipment", "level"] as const;
    const full = { distance: "800", unit: "yd", strokes: ["freestyle", "backstroke"], equipment: [], level: "regular" } as const;
    expect(answerOf(all, { ...full, strokes: [...full.strokes], equipment: [] })).toEqual({ distance: { amount: 800, unit: "yd" }, strokes: ["freestyle", "backstroke"], equipment: [], level: "regular" });
    expect(answerOf(all, NO_CHOICES)).toBeNull();
    for (const missing of [{ distance: "" }, { strokes: [] }, { equipment: null }, { level: null }]) expect(answerOf(all, { ...full, strokes: [...full.strokes], equipment: [], ...missing } as never), JSON.stringify(missing)).toBeNull();
    // What was not asked is not needed, and is not sent.
    expect(answerOf(["level"], { ...NO_CHOICES, strokes: ["freestyle"], level: "trained" })).toEqual({ level: "trained" });
    expect(answerOf(["strokes", "equipment"], { ...NO_CHOICES, strokes: ["fins" as never], equipment: ["fins"] })).toEqual({ strokes: ["fins"], equipment: ["fins"] });
  });
});

describe("SwimResultCard", () => {
  const result = swimResultFixtures()[0]!;
  const card = (props: { onRecord?: () => void; onNotThis?: () => void } = {}) => renderToStaticMarkup(<SwimResultCard result={result} {...props} />);

  it("draws the day, what the watch recorded and the swim of the plan it is recorded as", () => {
    const html = card({ onRecord: noop, onNotThis: noop });
    expect(html).toContain('data-testid="coach-swim-result"');
    expect(html).toContain(result.dayLabel);
    expect(html).toContain(result.done);
    expect(html).toContain(result.planned);
  });

  it("has the effort to give and a button to record the swim and one to put it aside, and with no way to record has neither: varying only that", () => {
    const both = card({ onRecord: noop, onNotThis: noop });
    expect(both).toContain('data-testid="coach-swim-effort"');
    expect(count(both, 'aria-pressed="false"')).toBe(10);
    expect(both).toContain('data-testid="coach-swim-result-record"');
    expect(both).toContain('data-testid="coach-swim-result-skip"');
    const recordOnly = card({ onRecord: noop });
    expect(recordOnly).toContain("coach-swim-result-record");
    expect(recordOnly).not.toContain("coach-swim-result-skip");
    const none = card();
    expect(none).toContain(result.done);
    for (const absent of ["coach-swim-effort", "coach-swim-result-record", "coach-swim-result-skip"]) expect(none).not.toContain(absent);
  });

  it("starts with no effort chosen, and tapping the effort that is chosen clears it", () => {
    expect(card({ onRecord: noop })).toContain('data-value=""');
    expect(card({ onRecord: noop })).not.toContain('aria-pressed="true"');
    expect(toggleEffort(null, 6)).toBe(6);
    expect(toggleEffort(6, 7)).toBe(7);
    expect(toggleEffort(7, 7)).toBeNull();
  });
});

describe("EffortCard", () => {
  const view = effortFixture();
  const card = (props: { onRate?: () => void; onSkip?: () => void } = {}) => renderToStaticMarkup(<EffortCard effort={view} {...props} />);

  it("has the eyebrow Effort and a row for each run or ride with its day, sport and length, and nothing else in words", () => {
    const html = card({ onRate: noop, onSkip: noop });
    expect(html).toContain('data-testid="coach-effort"');
    expect(count(html, 'data-testid="coach-effort-row"')).toBe(3);
    for (const row of view.rows) expect(html).toContain(row.label);
    expect(view.rows.map((row) => row.label)).toEqual(["Mon 23 Nov \u00b7 Run \u00b7 48 min", "Sat 21 Nov \u00b7 Ride \u00b7 95 min", "Thu 19 Nov \u00b7 Run \u00b7 31 min"]);
    const text = html.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
    expect(text).toBe(["Effort", ...view.rows.flatMap((row) => [row.label, "1 2 3 4 5 6 7 8 9 10"]), "Not now"].join(" "));
  });

  it("has ten chips for each row, named for what they rate, none of them pressed, and one Not now", () => {
    const html = card({ onRate: noop, onSkip: noop });
    expect(count(html, 'aria-pressed="false"')).toBe(30);
    expect(count(html, 'aria-pressed="true"')).toBe(0);
    expect(html).toContain('aria-label="Effort 7 for Monday&#x27;s run"');
    expect(html).toContain('aria-label="Effort 10 for Saturday&#x27;s ride"');
    expect(html).toContain('data-testid="coach-effort-21000000103-7"');
    expect(count(html, 'data-testid="coach-effort-skip"')).toBe(1);
    expect(html).not.toContain("disabled");
  });

  it("shows the effort a row was given in place of its chips, and leaves the others as they were", () => {
    const html = renderToStaticMarkup(<EffortRows rows={view.rows} saved={new Map([["21000000102", 7]])} onRate={noop} />);
    expect(html).toContain('data-testid="coach-effort-saved"');
    expect(html).toContain('aria-label="Effort 7 for Saturday&#x27;s ride"');
    expect(html).toContain('data-saved="7"');
    expect(count(html, 'type="button"')).toBe(20);
    expect(html).not.toContain("coach-effort-21000000102-");
  });

  it("is saving the chip that was tapped, with every chip disabled meanwhile", () => {
    const html = renderToStaticMarkup(<EffortRows rows={view.rows} saved={new Map()} pending={{ activityId: "21000000103", rpe: 4 }} onRate={noop} />);
    expect(count(html, 'aria-pressed="true"')).toBe(1);
    expect(html).toMatch(/aria-pressed="true"[^>]*data-testid="coach-effort-21000000103-4"[^>]*disabled=""|disabled=""[^>]*aria-pressed="true"/);
    expect(count(html, 'disabled=""')).toBe(30);
  });

  it("has no chips and no buttons with no way to rate, and no Not now with no way to put them aside: varying only that", () => {
    const none = card();
    for (const row of view.rows) expect(none).toContain(row.label);
    expect(none).not.toContain("<button");
    const rateOnly = card({ onRate: noop });
    expect(rateOnly).toContain('data-testid="coach-effort-21000000103-5"');
    expect(rateOnly).not.toContain("coach-effort-skip");
    expect(card({ onSkip: noop })).not.toContain("<button");
  });

  it("is drawn in the thread with the handlers it has, and as a plain list without them", () => {
    const items = [{ kind: "effort" as const, id: "effort", effort: view }];
    const html = renderToStaticMarkup(<CoachThread handlers={{ onDismissSuggestion: noop, onRateEffort: noop, onSkipEffort: noop }} items={items} />);
    expect(count(html, 'data-testid="coach-effort-row"')).toBe(3);
    expect(html).toContain("coach-effort-skip");
    expect(renderToStaticMarkup(<CoachThread handlers={{ onDismissSuggestion: noop, onRateEffort: noop }} items={items} />)).not.toContain("coach-effort-skip");
    const quiet = renderToStaticMarkup(<CoachThread handlers={{ onDismissSuggestion: noop }} items={items} />);
    expect(quiet).toContain(view.rows[0]!.label);
    expect(quiet).not.toContain("<button");
  });
});

describe("WorkoutLogCard", () => {
  const card = (status: WorkoutLogView["status"] = "open", watch = false, over: Partial<WorkoutLogView> = {}, onUndo?: () => void) =>
    renderToStaticMarkup(<WorkoutLogCard log={{ ...workoutLogFixture(status, watch), ...over }} onSave={noop} onNotNow={noop} {...(onUndo ? { onUndo } : {})} />);

  it("draws the title and the day, a row for each exercise and cardio entry with its sets, and what is not saved", () => {
    const html = card();
    expect(html).toContain("Lower body");
    expect(html).toContain('data-testid="coach-log-date"');
    expect(html).toContain("Today");
    expect(count(html, 'data-testid="coach-log-row"')).toBe(6);
    expect(count(html, 'data-kind="exercise"')).toBe(4);
    expect(count(html, 'data-kind="cardio"')).toBe(2);
    expect(html).toContain("3 \u00d7 5 \u00b7 100 kg");
    expect(html).toContain("RPE 8");
    expect(html).toContain("Outdoor Bike \u2014 Easy");
    expect(html).toContain("20 min \u00b7 7.4 km");
    expect(html).toContain("Swim");
    expect(html).toContain("32 min \u00b7 1.5 km");
    expect(html).toMatch(/data-testid="coach-log-unmatched"[^>]*>[^<]*Not in the library, added to the notes: [^<]*Zercher squat 3 \u00d7 5 \u00b7 60 kg/);
    expect(html).toMatch(/data-testid="coach-log-incomplete"[^>]*>[^<]*No sets or minutes, added to the notes: [^<]*Face pulls/);
  });

  it("has no line for what is not saved when everything is", () => {
    const html = card("open", false, { notInLibrary: [], incomplete: [] });
    expect(html).not.toContain("coach-log-unmatched");
    expect(html).not.toContain("coach-log-incomplete");
  });

  it("shows what the checks said as a warning line, and each of them", () => {
    const html = card();
    expect(count(html, 'data-testid="coach-log-warning"')).toBe(1);
    expect(html).toMatch(/data-testid="coach-log-warning"[\s\S]*?1000 kg/);
  });

  it("offers Save and Not now while it is open, Saved with a tick once it is saved, and nothing once it was dismissed", () => {
    const open = card();
    expect(open).toContain('data-testid="coach-log-save"');
    expect(open).toContain('data-testid="coach-log-not-now"');
    for (const status of ["saved", "dismissed"] as const) {
      const answered = card(status);
      expect(answered, status).not.toContain('data-testid="coach-log-save"');
      expect(answered, status).not.toContain('data-testid="coach-log-not-now"');
      expect(answered).toContain(`data-status="${status}"`);
    }
  });

  it("says what the watch said of a saved workout, and has no such line otherwise", () => {
    expect(card("saved", true)).toMatch(/data-testid="coach-log-watch"[^>]*>[^<]*17:32[^<]*58/);
    expect(count(card("saved", false), 'data-testid="coach-log-watch"')).toBe(0);
    expect(count(card("open"), 'data-testid="coach-log-watch"')).toBe(0);
  });

  it("offers Undo on a saved workout that can be removed, and says Removed once it was, with a way to show it again", () => {
    expect(card("saved", false, { undoable: true }, noop)).toContain('data-testid="coach-log-undo"');
    for (const html of [card("saved", false, {}, noop), card("saved", false, { undoable: true }), card("open", false, { undoable: true }, noop)]) expect(html).not.toContain('data-testid="coach-log-undo"');
    const removed = card("removed", false, { undoable: true }, noop);
    expect(removed).toContain('data-testid="coach-log-removed"');
    expect(removed).not.toContain('data-testid="coach-log-undo"');
    expect(removed).not.toContain('data-testid="coach-log-save"');
    expect(removed).toContain('data-status="removed"');
    expect(removed).toContain('data-testid="coach-log-again"');
    expect(removed).toContain("Show again");
    // With nothing to ask of, or on a card that is not removed, there is no such button.
    expect(card("removed", false, {})).not.toContain('data-testid="coach-log-again"');
    for (const status of ["open", "saved", "dismissed"] as const) expect(card(status, false, { undoable: true }, noop), status).not.toContain('data-testid="coach-log-again"');
  });

  it("offers Edit, between Save and Not now, only on an open workout that can be changed", () => {
    const editable = (status: WorkoutLogView["status"], onEdit?: () => Promise<"replaced">) =>
      renderToStaticMarkup(<WorkoutLogCard log={workoutLogFixture(status)} onSave={noop} onNotNow={noop} {...(onEdit ? { onEdit } : {})} />);
    const open = editable("open", async () => "replaced");
    expect(open).toContain('data-testid="coach-log-edit"');
    expect(open.indexOf('data-testid="coach-log-save"')).toBeLessThan(open.indexOf('data-testid="coach-log-edit"'));
    expect(open.indexOf('data-testid="coach-log-edit"')).toBeLessThan(open.indexOf('data-testid="coach-log-not-now"'));
    expect(editable("open")).not.toContain('data-testid="coach-log-edit"');
    for (const status of ["saved", "removed", "dismissed"] as const) expect(editable(status, async () => "replaced"), status).not.toContain('data-testid="coach-log-edit"');
    expect(renderToStaticMarkup(<WorkoutLogCard log={{ ...workoutLogFixture("open"), edit: undefined }} onSave={noop} onNotNow={noop} onEdit={async () => "replaced"} />)).not.toContain('data-testid="coach-log-edit"');
    expect(open).not.toContain('data-testid="coach-log-form"');
  });

  it("gives the thread's Edit the card it is on", () => {
    const html = renderToStaticMarkup(<CoachThread items={[{ kind: "log", id: "l1", log: workoutLogFixture() }]} handlers={{ onDismissSuggestion: noop, onApply: noop, onNotNow: noop, onEdit: async () => "replaced" }} />);
    expect(html).toContain('data-testid="coach-log-edit"');
    expect(renderToStaticMarkup(<CoachThread items={[{ kind: "log", id: "l1", log: workoutLogFixture() }]} handlers={{ onDismissSuggestion: noop, onApply: noop, onNotNow: noop }} />)).not.toContain('data-testid="coach-log-edit"');
  });

  it("is put back through the thread's handler, for the card it is on", () => {
    const items = [{ kind: "log" as const, id: "l1", log: { ...workoutLogFixture("saved"), undoable: true as const } }, { kind: "preview" as const, id: "p1", preview: { ...previewView("travel"), status: "applied" as const, undoable: true as const } }];
    const html = renderToStaticMarkup(<CoachThread items={items} handlers={{ onDismissSuggestion: noop, onApply: noop, onNotNow: noop, onUndo: noop }} />);
    expect(html).toContain('data-testid="coach-log-undo"');
    expect(html).toContain('data-testid="coach-undo"');
    expect(renderToStaticMarkup(<CoachThread items={items} handlers={{ onDismissSuggestion: noop, onApply: noop, onNotNow: noop }} />)).not.toContain("coach-undo");
  });

  it("is the card of the thread, under the coach's orb, and is saved through the thread's handlers", () => {
    const html = renderToStaticMarkup(<CoachThread items={[{ kind: "log", id: "l1", log: workoutLogFixture() }]} handlers={{ onDismissSuggestion: noop, onApply: noop, onNotNow: noop }} />);
    expect(html).toContain('data-testid="coach-log"');
    expect(html).toContain('data-testid="coach-log-save"');
  });

  it("is shown by the page from what was kept, open to save, and one that was saved without the choice", () => {
    const model = (status: "open" | "saved"): CoachPageModel => ({
      status: { tone: "ok", text: "Week of 16 Nov" }, writing: false, thread: [{ kind: "log", id: "l1", log: workoutLogFixture(status) }],
      overview: null, enabled: true, latestNoteId: null, unreadNoteId: null, resumes: "1 Dec", canPlan: false, planAgain: false, canPlanSwim: false,
    });
    expect(renderToStaticMarkup(<CoachLive model={model("open")} />)).toContain('data-testid="coach-log-save"');
    expect(renderToStaticMarkup(<CoachLive model={model("saved")} />)).not.toContain('data-testid="coach-log-save"');
  });
});

describe("the button that lays out the week", () => {
  const props = (over: Partial<CoachPageProps> = {}): CoachPageProps => ({
    status: { tone: "ok", text: "Week of 16 Nov" }, writing: false, thread: [], overview: null, enabled: true,
    handlers: { onWrite: noop, onPlan: noop, onSend: noop, onDismissSuggestion: noop }, ...over,
  });
  const button = (html: string, testid: string) => html.match(new RegExp(`<button[^>]*data-testid="${testid}"[^>]*>`))?.[0] ?? "";
  const page = (over: Partial<CoachPageProps> = {}) => renderToStaticMarkup(<CoachPage {...props(over)} />);

  it("is there only when the week can be laid out, and there is a way to ask for it", () => {
    expect(page({ canPlan: true })).toContain('data-testid="coach-plan"');
    expect(page({ canPlan: false })).not.toContain('data-testid="coach-plan"');
    expect(page()).not.toContain('data-testid="coach-plan"');
    expect(page({ canPlan: true, handlers: { onWrite: noop, onDismissSuggestion: noop } })).not.toContain('data-testid="coach-plan"');
    // The note's button is there either way.
    expect(page({ canPlan: false })).toContain('data-testid="coach-write"');
  });

  it("is held while the week is being laid out and while a note is being written, and holds the note's button while it is", () => {
    expect(button(page({ canPlan: true }), "coach-plan")).not.toContain("disabled");
    expect(button(page({ canPlan: true, planning: true }), "coach-plan")).toContain("disabled");
    expect(button(page({ canPlan: true, writing: true }), "coach-plan")).toContain("disabled");
    expect(button(page({ canPlan: true, planning: true }), "coach-write")).toContain("disabled");
    expect(button(page({ canPlan: true }), "coach-write")).not.toContain("disabled");
  });

  it("groups weekly actions behind a single menu trigger", () => {
    const html = page({ canPlan: true });
    expect(html).toContain('data-testid="coach-actions"');
    expect(html).toContain('popover="auto"');
    expect(html.indexOf('data-testid="coach-plan"')).toBeLessThan(html.indexOf('data-testid="coach-write"'));
  });
});

describe("planning the swims", () => {
  const props = (over: Partial<CoachPageProps> = {}): CoachPageProps => ({
    status: { tone: "ok", text: "Week of 16 Nov" }, writing: false, thread: [], overview: null, enabled: true,
    handlers: { onWrite: noop, onPlan: noop, onSend: noop, onDismissSuggestion: noop }, ...over,
  });
  const button = (html: string, testid: string) => html.match(new RegExp(`<button[^>]*data-testid="${testid}"[^>]*>`))?.[0] ?? "";
  const page = (over: Partial<CoachPageProps> = {}) => renderToStaticMarkup(<CoachPage {...props(over)} />);

  it("has no button of its own: the week's button is the only one that plans", () => {
    const html = page({ canPlan: true });
    expect(html).not.toContain("coach-plan-swim");
    expect(html).not.toContain("Plan swims");
    expect(html).toContain('data-testid="coach-plan"');
    expect(page()).not.toContain('data-testid="coach-plan"');
  });

  it("is held, with the note's, while the week is being planned, whatever the plan is asking for first", () => {
    const html = page({ canPlan: true, planning: true });
    for (const testid of ["coach-plan", "coach-write"]) expect(button(html, testid), testid).toContain("disabled");
    expect(/<span[^>]*aria-hidden/.test(html.slice(html.indexOf('data-testid="coach-plan"')).split("</button>")[0]!)).toBe(true);
  });
});

describe("CoachPage", () => {
  const props = (over: Partial<CoachPageProps> = {}): CoachPageProps => ({
    status: { tone: "ok", text: "Week of 16 Nov" },
    writing: false,
    thread: [],
    overview: overviewFixture("synced"),
    enabled: true,
    handlers: { onWrite: noop, onSend: noop, onDismissSuggestion: noop, onApply: noop, onNotNow: noop },
    ...over,
  });
  const page = (over: Partial<CoachPageProps> = {}) => renderToStaticMarkup(<CoachPage {...props(over)} />);

  it("has no share control: that is in Settings only", () => {
    const html = page();
    expect(html).not.toContain('role="switch"');
    expect(html).not.toMatch(/share/i);
  });

  it("disables writing a note while one is being written, and shows the orb working", () => {
    const write = (html: string) => html.match(/<button[^>]*data-testid="coach-write"[^>]*>/)?.[0] ?? "";
    expect(write(page({ writing: false }))).not.toContain("disabled");
    const writing = page({ writing: true });
    expect(write(writing)).toContain("disabled");
    expect(writing).toContain('data-state="thinking"');
  });

  it("turns the field off when the coach is off", () => {
    expect(page({ enabled: true })).not.toMatch(/<textarea[^>]*disabled/);
    expect(page({ enabled: false })).toMatch(/<textarea[^>]*disabled/);
    expect(page({ enabled: false })).toContain('data-off="true"');
  });

  it("carries the status tone, and leaves out the Coach view when there is none", () => {
    expect(page({ status: { tone: "limit", text: "x" } })).toContain('data-tone="limit"');
    expect(page()).toContain('data-testid="coach-overview"');
    expect(page({ overview: null })).not.toContain('data-testid="coach-overview"');
  });

  it("offers a way to add an image only where an image can be read, and not while the coach is off", () => {
    const readable = { onWrite: noop, onSend: noop, onDismissSuggestion: noop, onReadImage: async () => ({ ok: false as const, notice: "x" }) };
    expect(page()).not.toContain('data-testid="coach-attach"');
    expect(page({ handlers: readable })).toContain('data-testid="coach-attach"');
    expect(page({ handlers: readable })).toContain('type="file"');
    expect(page({ handlers: readable })).toMatch(/<button[^>]*data-testid="coach-attach"[^>]*>/);
    expect(page({ handlers: readable }).match(/<button[^>]*data-testid="coach-attach"[^>]*>/)?.[0]).not.toContain("disabled");
    expect(page({ handlers: readable, enabled: false }).match(/<button[^>]*data-testid="coach-attach"[^>]*>/)?.[0]).toContain("disabled");
  });
});

describe("what the athlete sees of an image they added", () => {
  const chip = (reading: { preview: string } | null, notice: string | null) => renderToStaticMarkup(<ImageChip reading={reading} notice={notice} onClose={noop} />);

  it("shows the image while it is being read, with a way to cancel it", () => {
    const html = chip({ preview: "blob:x" }, null);
    expect(html).toContain('data-testid="coach-image-reading"');
    expect(html).toContain('src="blob:x"');
    expect(html).toContain('aria-label="Cancel"');
  });

  it("says in one line why it was not read, with a way to dismiss it, and shows nothing when there is nothing to show", () => {
    const html = chip(null, "That image is too large.");
    expect(html).toContain('data-testid="coach-image-notice"');
    expect(html).toContain("That image is too large.");
    expect(html).toContain('aria-label="Dismiss"');
    expect(chip(null, null)).toBe("");
    expect(chip({ preview: "blob:x" }, "ignored")).not.toContain('data-testid="coach-image-notice"');
  });
});

describe("CoachPage where the athlete cannot reply yet", () => {
  const thread = [{ kind: "note" as const, id: "n1", note: noteView(), reveal: false, unread: false }];
  const render = (handlers: CoachPageProps["handlers"]) =>
    renderToStaticMarkup(<CoachPage status={{ tone: "ok", text: "x" }} writing={false} thread={thread} overview={null} enabled handlers={handlers} />);

  it("has no field to write in and no Answer button without a way to send", () => {
    const html = render({ onWrite: noop, onDismissSuggestion: noop });
    expect(html).not.toContain("<textarea");
    expect(html).not.toContain('data-testid="coach-answer"');
    expect(html).toContain('data-testid="coach-write"');
  });

  it("uses the main composer for individual question replies", () => {
    const html = render({ onWrite: noop, onSend: noop, onAnswers: async () => true, onDismissSuggestion: noop });
    expect(count(html, "<textarea")).toBe(1);
    expect(count(html, 'data-testid="coach-answer"')).toBe(noteView().questions.length);
  });
});

describe("CoachLive", () => {
  const model = (over: Partial<CoachPageModel> = {}): CoachPageModel => ({
    status: { tone: "ok", text: "Week of 16 Nov" }, writing: false,
    thread: [{ kind: "note", id: "n1", note: noteView(), reveal: false, unread: false }],
    overview: overviewFixture("synced"), enabled: true, latestNoteId: "n1", unreadNoteId: null, resumes: "1 Dec", canPlan: false, planAgain: false, canPlanSwim: false, ...over,
  });
  const live = (over: Partial<CoachPageModel> = {}) => renderToStaticMarkup(<CoachLive model={model(over)} />);

  it("shows what the server kept with one composer and contextual answers", () => {
    const html = live();
    expect(html).toContain('data-testid="coach-page"');
    expect(html).toContain('data-testid="coach-overview"');
    expect(html).toContain("<textarea");
    expect(count(html, "<textarea")).toBe(1);
    expect(count(html, 'data-testid="coach-answer"')).toBe(noteView().questions.length);
  });

  it("shows the button only when the server says the week can be laid out, including when an accepted layout can be replaced", () => {
    expect(live({ canPlan: true })).toContain('data-testid="coach-plan"');
    expect(live({ canPlan: false })).not.toContain('data-testid="coach-plan"');
    expect(live({ canPlan: true, planAgain: true })).toContain('data-testid="coach-plan"');
  });

  it("shows a layout from what was kept, open to accept, and one that was accepted without the choice", () => {
    expect(live({ thread: [{ kind: "week", id: "w1", week: weekLayoutFixture("open") }] })).toContain('data-testid="coach-layout-accept"');
    const accepted = live({ thread: [{ kind: "week", id: "w1", week: weekLayoutFixture("accepted") }] });
    expect(accepted).not.toContain('data-testid="coach-layout-accept"');
    expect(accepted).toContain("Accepted");
  });

  it("has no button for the swims, whether or not the server says they can be planned: the week's button asks for them", () => {
    for (const canPlanSwim of [true, false]) expect(live({ canPlanSwim })).not.toContain('data-testid="coach-plan-swim"');
    expect(live({ canPlan: true, canPlanSwim: true })).toContain('data-testid="coach-plan"');
  });

  it("shows a swimming plan from what was kept, open to accept, and one that was accepted without the choice, and the questions asked in place of one with a way to answer", () => {
    expect(live({ thread: [{ kind: "swim", id: "s1", swim: swimPlanFixture("open") }] })).toContain('data-testid="coach-swim-accept"');
    const accepted = live({ thread: [{ kind: "swim", id: "s1", swim: swimPlanFixture("accepted") }] });
    expect(accepted).not.toContain('data-testid="coach-swim-accept"');
    expect(accepted).toContain("Accepted");
    const asked = live({ thread: [{ kind: "swim-ask", id: "a1", ask: swimAskFixture() }] });
    // The questions about how they swim are one form, and have no Answer button.
    expect(count(asked, 'data-testid="coach-swim-form"')).toBe(1);
    expect(count(asked, 'data-testid="coach-swim-field"')).toBe(swimAskFixture().questions.length);
    expect(asked).not.toContain("coach-swim-answer");
    const own = live({ thread: [{ kind: "swim-ask", id: "a1", ask: swimAskView(["Which days can you swim?"]) }] });
    expect(count(own, 'data-testid="coach-swim-answer"')).toBe(1);
    expect(own).not.toContain("coach-swim-form");
  });

  it("shows the offer to write the swims again for what they hold true of their swimming now, with what it is written for and what they hold and a way to say not now", () => {
    const html = live({ thread: [{ kind: "swim-offer", id: "swim-offer", offer: { was: "a 50 m pool", now: "25 m" } }] });
    expect(html).toContain('data-testid="coach-swim-offer"');
    expect(html).toContain("written for a 50 m pool");
    expect(html).toContain("Write the swims for 25 m");
    expect(html).toContain('data-testid="coach-swim-offer-not-now"');
    expect(live()).not.toContain("coach-swim-offer");
  });

  it("shows a change from what was kept, open to apply, and one that was applied without the choice", () => {
    const open = live({ thread: [{ kind: "preview", id: "p1", preview: { ...previewView("travel"), status: "open" } }] });
    expect(open).toContain('data-testid="coach-apply"');
    const applied = live({ thread: [{ kind: "preview", id: "p1", preview: { ...previewView("travel"), status: "applied" } }] });
    expect(applied).not.toContain('data-testid="coach-apply"');
    expect(applied).toContain("Applied");
  });

  it("holds the button while the server says a note is being written", () => {
    const write = (html: string) => html.match(/<button[^>]*data-testid="coach-write"[^>]*>/)?.[0] ?? "";
    expect(write(live())).not.toContain("disabled");
    expect(write(live({ writing: true, status: { tone: "busy", text: "Writing note" } }))).toContain("disabled");
  });
});
describe("CoachTeaser", () => {
  const teaser = (over: Partial<Parameters<typeof CoachTeaser>[0]> = {}) =>
    renderToStaticMarkup(<CoachTeaser eyebrow="Week of 16 Nov" text="A note." questions={2} unread={false} {...over} />);

  it("links to the coach, counts the questions, and rings the orb only while unread", () => {
    expect(teaser()).toMatch(/<a[^>]*href="\/app\/coach"/);
    expect(teaser({ questions: 1 })).toContain("1 question");
    expect(teaser({ questions: 3 })).toContain("3 questions");
    expect(teaser({ questions: 0 })).not.toMatch(/question/);
    expect(teaser({ unread: true })).toContain("data-attention");
    expect(teaser({ unread: false })).not.toContain("data-attention");
  });
});

describe("CoachSettingsCard", () => {
  const card = (over: Partial<Parameters<typeof CoachSettingsCard>[0]> = {}) =>
    renderToStaticMarkup(<CoachSettingsCard shared spentUsd={1} capUsd={5} onToggle={noop} {...over} />);

  it("reflects whether the coach is on, and is held while a change saves", () => {
    expect(card({ shared: true })).toContain('aria-checked="true"');
    expect(card({ shared: false })).toContain('aria-checked="false"');
    expect(card({ pending: true })).toMatch(/role="switch"[^>]*disabled/);
  });

  it("shows the month's spend against the limit, and marks the limit reached", () => {
    expect(card()).toContain("$1.00 of $5");
    expect(card({ spentUsd: 1 })).toContain('data-full="false"');
    expect(card({ spentUsd: 5 })).toContain('data-full="true"');
  });
});

describe("CoachOrb", () => {
  it("carries its state and rings only when asked", () => {
    expect(renderToStaticMarkup(<CoachOrb state="thinking" />)).toContain('data-state="thinking"');
    expect(renderToStaticMarkup(<CoachOrb />)).not.toContain("data-attention");
    expect(renderToStaticMarkup(<CoachOrb attention />)).toContain("data-attention");
  });
});
