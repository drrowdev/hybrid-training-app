import Link from "next/link";
import { Suspense } from "react";
import { getSwimNavigation } from "@/lib/swim/navigation";
import { headSelected } from "@/lib/coach/planner-gate";
import { COACH_PROGRAM_ID } from "@hta/domain";
import { PageHeader } from "@/components/ui/PageHeader";
import { BackLink } from "@/components/ui/BackLink";
import { ProgramSwitcher } from "@/components/program/ProgramSwitcher";
import { blockOverviewItems, swimOverviewItems } from "@/lib/programs/overview";
import { hasTemplateWorkoutTitles, programWorkoutTitle } from "@/lib/programs/presentation";
import { notFound, redirect, unstable_rethrow } from "next/navigation";
import { SharedTrainingWeek, SharedTrainingMonth } from "@/components/program/SharedTrainingWeek";
import { ScheduleViewToggle } from "@/components/program/TrainingMonth";
import { createClient, getAuthUser } from "@/lib/supabase/server";
import {
  endBlockAndLeave,
  movePlannedSession,
  skipPlannedSession,
  unskipPlannedSession,
} from "@/lib/planner/actions";
import { updatePlannedSessionNotes } from "@/lib/sessions/actions";
import { estimateSessionDurationBreakdown } from "@/lib/sessions/estimate-duration";
import { ARCHETYPES } from "@/lib/planner/archetypes";
import {
  getActiveBlocks,
  getPlannedDays,
  todayYmd,
} from "@/lib/planner/queries";
import { getTrainingMaxContext } from "@/lib/training-maxes/queries";
import { getCurrentWeekTissueStackGaps, type TissueStackGap } from "@/lib/stats/tissue-stack-queries";
import {
  PlanRedesign,
  type PlanSessionInput,
  type PlanViewMode,
} from "@/components/plan/PlanRedesign";
import { PlanProgramActions } from "@/components/plan/PlanProgramActions";
import { BodyweightOnlyBanner } from "@/components/banners/BodyweightOnlyBanner";
import { dismissBwBanner } from "@/lib/profile/actions";
import {
  hasLoadableMainLift,
  resolveEquipment,
} from "@/lib/settings/equipment-presets";
import { getVolumeAutoregOffer } from "@/lib/planner/autoreg-offer";
import { acceptVolumeAutoregResult } from "@/lib/planner/autoreg-actions";
import { VolumeAutoregCard } from "@/components/plan/VolumeAutoregCard";
import { getDeloadSkipOffer } from "@/lib/planner/deload-skip-offer";
import { acceptDeloadSkip } from "@/lib/planner/deload-skip-actions";
import { DeloadSkipCard } from "@/components/plan/DeloadSkipCard";
import { getDeloadWeekFatigueSignal } from "@/lib/planner/deload-week-preview";
import {
  insertDeloadWeekAction,
  previewDeloadWeekAction,
} from "@/lib/planner/deload-week-actions";
import { DeloadWeekCard } from "@/components/plan/DeloadWeekCard";
import { dismissProgramRecommendation } from "@/lib/platform/actions";
import { getEarlyDeloadRecommendation } from "@/lib/planner/early-deload-offer";
import { acceptEarlyDeload } from "@/lib/planner/early-deload-actions";
import { EarlyDeloadCard } from "@/components/plan/EarlyDeloadCard";
import { resolveDeloadWeekIndex } from "@/lib/planner/deload-skip";
import { getLimitationResponseOffer } from "@/lib/limitations/offer";
import { applyLimitationResponseSelection } from "@/lib/limitations/actions";
import { LimitationResponseCard } from "@/components/limitations/LimitationResponseCard";
import { daysBetweenYmd, mondayOfYmd } from "@/lib/dates";
import { getActiveSeason, getUpcomingAEvents } from "@/lib/seasons/queries";
import { getMaintenanceFloorContext } from "@/lib/seasons/maintenance-floor-server";
import { SeasonDiscoveryNudge } from "@/components/seasons/SeasonDiscoveryNudge";
import { SEASON_EMPHASIS_VALUES } from "@/lib/seasons/season-logic";
import { selectablePrograms, getProgramEngine } from "@/lib/platform/registry";
import { SeasonRoadmap } from "@/components/seasons/SeasonRoadmap";
import { programSegments } from "@hta/program-core";
import {
  inferProgramStartWeekIndex,
  relativeProgramSegments,
  shiftSegmentsForInsertedWeeks,
} from "@/lib/plan/program-overview";

export default async function PlanPage({
  searchParams,
}: {
  searchParams: Promise<{
    view?: string;
    filter?: string;
    new?: string;
    build?: string;
    deload?: string;
    boundary?: string;
    rec?: string;
    kept?: string;
    block?: string;
  }>;
}) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await getAuthUser();
  if (!user) redirect("/login");

  const sp = await searchParams;
  const swimNavigation = await getSwimNavigation(supabase, user.id);
  const forceNew = sp?.new === "1";

  // Season tab (ADR 0051) — opt-in, off by default. Its data is loaded alongside
  // the active block so Program / Calendar / Season can switch inside one shared
  // Plan shell. The standalone branch remains only for the edge case where a
  // Season exists without an active program to supply that shell.
  const { data: seasonProfile } = await supabase
    .from("profiles")
    .select("season_planning_enabled, timezone")
    .eq("id", user.id)
    .maybeSingle();
  const seasonEnabled = seasonProfile?.season_planning_enabled === true;
  const profileTz = seasonProfile?.timezone ?? "UTC";

  const [allBlocks, seasonReads, head] = await Promise.all([
    getActiveBlocks(),
    seasonEnabled
      ? Promise.all([
          getActiveSeason(),
          getUpcomingAEvents(todayYmd(profileTz)),
          getMaintenanceFloorContext(supabase, user.id),
        ])
      : Promise.resolve(null),
    headSelected(user.id),
  ]);
  const blocks = allBlocks.filter(b => !head || b.programId !== COACH_PROGRAM_ID);
  if (head && sp.block && allBlocks.some(b => b.id === sp.block && b.programId === COACH_PROGRAM_ID)) redirect("/app/plan");
  if (head && sp.view === "season") redirect("/head-coach?view=training");
  const block = sp.block ? blocks.find((candidate) => candidate.id === sp.block) : null;
  if (sp.block && !block) notFound();
  const swimPrograms = swimNavigation.storageAvailable ? await swimOverviewItems(supabase, user.id) : [];
  const programNavigation = <ProgramSwitcher programs={[...blockOverviewItems(blocks), ...swimPrograms]} selectedId={block?.id} />;
  const seasonData = seasonReads
    ? (() => {
        const [season, upcomingEvents, floorContext] = seasonReads;
        const programs = selectablePrograms().map((program) => ({
          id: program.id,
          name: program.name,
        }));
        const templatesByProgram: Record<
          string,
          { value: string; label: string }[]
        > = {};
        for (const program of programs) {
          const engine = getProgramEngine(program.id);
          const field = engine
            ?.describeSetup()
            .fields.find(
              (candidate) =>
                candidate.key === "templateId" ||
                candidate.key === "phaseId",
            );
          if (field?.options?.length) {
            templatesByProgram[program.id] = field.options;
          }
        }
        return {
          season,
          upcomingEvents,
          floorContext,
          programs,
          templatesByProgram,
        };
      })()
    : null;
  const seasonContent = seasonData ? (
    <SeasonRoadmap
      season={seasonData.season}
      programs={seasonData.programs}
      emphasisOptions={SEASON_EMPHASIS_VALUES}
      today={todayYmd(profileTz)}
      upcomingEvents={seasonData.upcomingEvents}
      floorContext={seasonData.floorContext}
      templatesByProgram={seasonData.templatesByProgram}
    />
  ) : null;

  if (!block && !forceNew) {
    return <div style={{ display: "grid", gap: 24 }}>
      <PageHeader title="Schedule" back={{ href: "/app/programs", label: "Programs" }} />
      {programNavigation}
      {head ? <Link href="/head-coach?view=training">Season plan</Link> : seasonEnabled && <SeasonViewTabs season={sp.view === "season"} />}
      {sp.view === "season" ? seasonContent : <>
        <ScheduleViewToggle month={sp.view === "month"} />
        {sp.view === "month" ? <SharedTrainingMonth today={todayYmd(profileTz)} />
          : <SharedTrainingWeek today={todayYmd(profileTz)} athlete={{ userId: user.id, timeZone: profileTz }} />}
      </>}
    </div>;
  }

  if (!block || forceNew) {
    redirect("/app/program");
  }

  // ── Active block ─────────────────────────────────────────────────
  // The active-block path is the redesigned overview: header → controls
  // → two-column (timeline + "This week" rail) → drawer drill-down.
  // All the heavy summarising lives in PlanRedesign as a client
  // component; this server function just shapes the data.
  const archetype = ARCHETYPES[block.archetype as keyof typeof ARCHETYPES];
  const isCustom = block.archetype === "custom";
  // Platform programs (5/3/1, Tactical Barbell, Green Protocol) don't set a
  // known `archetype`; their display name is stored in `notes` (engine.meta.name)
  // at deploy. Fall back to it so the Plan header shows the program, not a blank.
  const baseArchetypeName = isCustom
    ? block.notes?.trim() || "Custom program"
    : archetype?.name ?? block.notes?.trim() ?? block.archetype ?? "Program";
  // Program-aware noun for a training block: 5/3/1 (family "531") calls it a
  // "cycle"; Tactical Barbell / Green Protocol (and the generic default) call
  // it a "block" — matching each methodology's own book terminology.
  const cycleNoun = block.programFamily === "531" ? "cycle" : "block";

  // Forward-only wizard re-entry ("Edit plan") is wired for the strength-only
  // foreign programs (5/3/1, Tactical Barbell) — the ones whose cardio days are
  // user-added in the wizard. Other programs own their own calendar/cardio.
  const canEditPlan =
    block.programId === "wendler-531" || block.programId === "tactical-barbell" || block.programId === "authored";

  const [all, { data: profile }, { data: programInstance }] =
    await Promise.all([
      getPlannedDays(block.id, block.startedOn),
      supabase
        .from("profiles")
        .select("timezone, equipment, barbell_kg, trap_bar_kg, plate_inventory_kg, bw_banner_dismissed_at")
        .eq("id", user.id)
        .maybeSingle(),
      supabase
        .from("program_instances")
        .select("program_id, instance, setup_input, display_name, customization_version")
        .eq("block_id", block.id)
        .eq("user_id", user.id)
        .eq("status", "active")
        .maybeSingle(),
    ]);
  const timezone = profile?.timezone ?? "UTC";
  const today = todayYmd(timezone);
  const planStartedOn = mondayOfYmd(block.startedOn);
  const elapsedDays = daysBetweenYmd(planStartedOn, today);
  const todayWeek =
    elapsedDays < 0
      ? -1
      : elapsedDays >= block.weeks * 7
        ? block.weeks
        : Math.floor(elapsedDays / 7);

  const view: PlanViewMode =
    seasonEnabled && sp?.view === "season"
      ? "season"
      : sp?.view === "month"
        ? "month"
        : "timeline";
  const programFamilyName = block.programId === "coach" ? "Coach" :
    selectablePrograms().find((program) => program.id === block.programId)
      ?.name ?? "SxC";
  const customized = programInstance?.customization_version != null;
  const archetypeName =
    (programInstance?.display_name as string | null)?.trim() ||
    baseArchetypeName;
  const ownerEngine = programInstance?.program_id
    ? getProgramEngine(programInstance.program_id as string)
    : undefined;
  const setupInput =
    (programInstance?.setup_input as Record<string, unknown> | null) ?? {};
  const storedStartWeekIndex =
    typeof setupInput.startWeekIndex === "number"
      ? setupInput.startWeekIndex
      : null;
  const firstBlockRefs = all
    .filter((day) => day.weekIndex === 0)
    .map((day) => day.prescription?.programRef)
    .filter((ref): ref is string => typeof ref === "string");
  const startWeekIndex =
    storedStartWeekIndex ??
    (ownerEngine
      ? inferProgramStartWeekIndex(
          ownerEngine,
          programInstance?.instance,
          firstBlockRefs,
        )
      : 0);
  const insertedRecoveryWeeks = [
    ...new Set(
      all
        .filter(
          (day) =>
            day.role === "deload" &&
            typeof day.prescription?.programRef !== "string",
        )
        .map((day) => day.weekIndex),
    ),
  ];
  const segments = shiftSegmentsForInsertedWeeks(
    relativeProgramSegments(
      ownerEngine
        ? programSegments(ownerEngine, programInstance?.instance)
        : [],
      startWeekIndex,
      block.weeks,
      archetypeName,
    ),
    insertedRecoveryWeeks,
    block.weeks,
  );

  const sessions: PlanSessionInput[] = all.map((p) => {
    const items = p.prescription?.items ?? [];
    const isCardio =
      items.length > 0 && items.every((i) => (i.kind ?? "").startsWith("cardio_"));
    const hasStrengthItems = items.some((i) => !(i.kind ?? "").startsWith("cardio_"));
    const isRehab = p.role === "rehab";
    // Set-aware duration estimate (shared with the planner's tilt governor).
    const dur = estimateSessionDurationBreakdown(items).displayMinutes;
    return {
      id: p.id,
      weekIndex: p.weekIndex,
      dayIndex: p.dayIndex,
      date: p.date,
      title: programWorkoutTitle(p.title, hasTemplateWorkoutTitles(block)),
      isCardio,
      isStrength: hasStrengthItems && !isRehab,
      isRehab,
      done: p.completedAt != null,
      inProgress: !!p.completedSessionId && p.completedAt == null,
      skipped: !!p.skippedAt,
      slot: p.slot,
      items,
      prescriptionRevision: p.prescription?.meta?.editRevision ?? "0",
      estDurationMin: dur,
      notes: p.notes,
      completedSessionId: p.completedSessionId,
    };
  });

  // The generic tissue-stack audit belongs only to app-generated archetype
  // blocks. Packaged programs return no gaps because they own their methodology.
  const tissueGaps = await getCurrentWeekTissueStackGaps(
    supabase,
    user.id,
    timezone,
    new Date(),
    block.id,
  );

  // Reuse the `profile` row fetched above (audit F8 — was a duplicate
  // fetch of the same columns).
  const planTmCtx = await getTrainingMaxContext();
  const showBodyweightBanner =
    !hasLoadableMainLift(resolveEquipment(profile)) &&
    planTmCtx.rows.length === 0;

  const recovery = loadRecoveryOffers(block.id, sp).catch((error: unknown) => {
    unstable_rethrow(error);
    console.error("Plan suggestions could not load", error);
    return { banners: <p role="status">Couldn&apos;t load program suggestions.</p>, control: null };
  });

  return (
    <div style={{ display: "grid", gap: 24, width: "100%", maxWidth: 1040, margin: "0 auto" }}>
      <BackLink href="/app/programs" label="Programs" />
      {programNavigation}
      {sp?.kept === "today" && (
        <div
          data-testid="plan-today-kept-notice"
          style={{
            border: "1px solid var(--cp-border)",
            borderLeft: "3px solid var(--cp-warning)",
            borderRadius: 10,
            padding: "10px 14px",
            fontSize: 13,
            color: "var(--cp-text)",
            background: "var(--cp-surface)",
          }}
        >
          Today&rsquo;s workout has changes of its own, so it kept its current
          plan. Your edit applies to the upcoming workouts.
        </div>
      )}
      {!seasonEnabled && <SeasonDiscoveryNudge />}
      {tissueGaps.length > 0 && <TissueStackCard gaps={tissueGaps} />}
      <Suspense fallback={null}>
        <RecoverySection recovery={recovery} section="banners" />
      </Suspense>
      {showBodyweightBanner && (
        <BodyweightOnlyBanner
          dismissedAt={profile?.bw_banner_dismissed_at ?? null}
          dismissBwBannerAction={dismissBwBanner}
        />
      )}

      <PlanRedesign
        key={block.id}
        blockId={block.id}
        archetypeName={archetypeName}
        programFamilyName={programFamilyName}
        customized={customized}
        segments={segments}
        headerActions={
          <PlanProgramActions
            blockId={block.id}
            canEdit={canEditPlan}
            editHref={block.programId === "authored" ? `/app/program/build?edit=${block.id}` : `/app/program?edit=${block.id}`}
            startNewHref={block.programId === "authored" && block.programKind ? `/app/program/build?activity=${block.programKind}` : "/app/program"}
            endAction={endBlockAndLeave}
            recoveryAvailable={recovery.then((result) => result.control !== null)}
            recoveryControl={
              <Suspense fallback={null}>
                <RecoverySection recovery={recovery} section="control" />
              </Suspense>
            }
          />
        }
        cycleNoun={cycleNoun}
        focusMuscles={block.focusMuscles}
        startedOn={planStartedOn}
        weeks={block.weeks}
        today={today}
        currentWeekIndex={todayWeek}
        deloadWeekIndex={resolveDeloadWeekIndex({ archetype: block.archetype, weeks: block.weeks, sessions: all })}
        sessions={sessions}
        view={view}
        moveAction={movePlannedSession}
        skipAction={skipPlannedSession}
        unskipAction={unskipPlannedSession}
        updateNotesAction={updatePlannedSessionNotes}
        seasonEnabled={seasonEnabled}
        seasonContent={seasonContent}
      />
    </div>
  );
}

async function loadRecoveryOffers(blockId: string, sp: {
  deload?: string;
  boundary?: string;
  rec?: string;
}) {
  const [autoregOffer, limitationOffer, deloadSkipOffer, earlyDeloadReco, deloadWeekPreview, deloadFatigued] = await Promise.all([
    getVolumeAutoregOffer(blockId),
    getLimitationResponseOffer(blockId),
    getDeloadSkipOffer(new Date(), blockId),
    getEarlyDeloadRecommendation(blockId),
    previewDeloadWeekAction(undefined, undefined, undefined, blockId),
    getDeloadWeekFatigueSignal(blockId),
  ]);
  const deloadRecId = typeof sp.rec === "string" ? sp.rec : undefined;
  // Program-advised recovery remains anchored to its own recommendation.
  const anchoredPreview = typeof sp.boundary === "string" && deloadRecId
    ? await previewDeloadWeekAction(undefined, sp.boundary, deloadRecId, blockId)
    : null;
  const bannerPreview = sp.boundary ? anchoredPreview : deloadWeekPreview;
  const deloadDeepLinkActive = sp.deload === "1" && (!sp.boundary || !!anchoredPreview);
  const showDeloadBanner = !!bannerPreview && !deloadSkipOffer && !earlyDeloadReco &&
    (deloadFatigued || deloadDeepLinkActive);

  return {
    banners: <>
      {limitationOffer && <LimitationResponseCard offer={limitationOffer} applyAction={applyLimitationResponseSelection} />}
      {autoregOffer && <VolumeAutoregCard offer={autoregOffer} applyAction={acceptVolumeAutoregResult} />}
      {earlyDeloadReco && <EarlyDeloadCard reco={earlyDeloadReco} applyAction={acceptEarlyDeload} />}
      {deloadSkipOffer && <DeloadSkipCard offer={deloadSkipOffer} applyAction={acceptDeloadSkip} />}
      {showDeloadBanner && bannerPreview && (
        <DeloadWeekCard
          preview={bannerPreview}
          insertAction={insertDeloadWeekAction}
          previewAction={previewDeloadWeekAction}
          variant="banner"
          autoOpen={deloadDeepLinkActive}
          {...(deloadRecId ? { resolveRecommendationId: deloadRecId, resolveAction: dismissProgramRecommendation } : {})}
        />
      )}
    </>,
    control: deloadWeekPreview && !showDeloadBanner ? (
      <DeloadWeekCard
        preview={deloadWeekPreview}
        insertAction={insertDeloadWeekAction}
        previewAction={previewDeloadWeekAction}
        variant="quiet"
        autoOpen={deloadDeepLinkActive && !sp.boundary}
      />
    ) : null,
  };
}

async function RecoverySection({ recovery, section }: {
  recovery: ReturnType<typeof loadRecoveryOffers>;
  section: "banners" | "control";
}) {
  return (await recovery)[section];
}

function SeasonViewTabs({ season }: { season: boolean }) {
  const tabBase = {
    fontSize: 13,
    fontWeight: 600,
    minHeight: 42,
    display: "inline-flex",
    alignItems: "center",
    padding: "8px 14px",
    borderRadius: 8,
    color: "var(--cp-text-soft)",
    textDecoration: "none",
  } as const;
  const activeTab = {
    ...tabBase,
    color: "var(--cp-text)",
    background: "var(--cp-surface-soft)",
  } as const;
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 12,
        flexWrap: "wrap",
      }}
    >
      <nav
        aria-label="Schedule views"
        className="cp-card"
        style={{
          display: "inline-flex",
          gap: 4,
          padding: 2,
          borderRadius: 10,
          background: "var(--cp-surface)",
        }}
      >
        <Link href="/app/plan" style={season ? tabBase : activeTab} aria-current={!season ? "page" : undefined} data-testid="season-nav-timeline">
          Schedule
        </Link>
        <Link href="/app/plan?view=season" style={season ? activeTab : tabBase} aria-current={season ? "page" : undefined} data-testid="season-nav-season">
          Season
        </Link>
      </nav>
    </div>
  );
}

function TissueStackCard({ gaps }: { gaps: TissueStackGap[] }) {
  return (
    <section
      className="cp-card"
      role="alert"
      style={{
        padding: "14px 18px",
        display: "grid",
        gap: 6,
        borderColor: "var(--cp-warning)",
        background: "color-mix(in oklab, var(--cp-warning) 6%, transparent)",
      }}
    >
      <div
        style={{
          fontSize: 11,
          color: "var(--cp-warning)",
          textTransform: "uppercase",
          letterSpacing: "0.08em",
          fontWeight: 600,
        }}
      >
        Tendon work
      </div>
      <div style={{ fontSize: 13, color: "var(--cp-text)" }}>
        Add tendon work this week:
      </div>
      <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13, color: "var(--cp-text-muted)" }}>
        {gaps.map((g) => (
          <li key={g.role}>
            <strong style={{ color: "var(--cp-text)" }}>{g.label}</strong>
            {" "}— {g.actual}/{g.required} planned this week
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * ADR 0013 — within-block volume autoregulation offer. Surfaces only
 * when this week's strength volume is over / way-over budget and there
 * are un-started current-week sessions with discretionary volume to
 * trim. Accepting stamps a reversible read-time scalar onto those rows.
 * Rendered by the client `VolumeAutoregCard` (confirmation modal lives there).
 */
