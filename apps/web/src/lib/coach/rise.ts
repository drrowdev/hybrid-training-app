/**
 * How fast a week of training may rise on the weeks before it. The one place the numbers are written, with what is known of them.
 *
 * Only one outside source puts a figure on it: Nielsen et al., J Orthop Sports Phys Ther 2014;44(10):739-747, 874 novice runners followed for a year.
 * Runners who raised their weekly running distance by more than 30% over a 2-week period had more distance-related injuries than those who raised it
 * by less than 10% (hazard ratio 1.59, 95% CI 0.96 to 2.66, p = .07); the overall injury rate did not differ between the groups, and 10% to 30% was no worse than
 * under 10%. It is exploratory, is about novice runners and running distance, and says nothing of cycling, swimming, strength or a season of mixed training.
 * So 30% is the highest rise it gives any support for holding a week to. It gives none for 10% or for 15%.
 *
 * The other bound is a week against the weeks before it taken together (the acute to chronic workload ratio). A pooled analysis of 22 cohorts (BMC Sports Sci Med
 * Rehabil 2025, doi 10.1186/s13102-025-01332-x) found the lowest injury incidence where the ratio stayed within 0.8 to 1.3 (56%, 95% CI 0.14 to 0.94), without ever
 * comparing the bands against each other, and Gabbett (Br J Sports Med 2016) found two to four times the risk from 1.5 in cricket fast bowlers and rugby league. It is
 * team-sport evidence with wide uncertainty, and the ratio itself is contested. The studies take the chronic load as the mean of the last four weeks with the week
 * itself in it; 1.3 is the highest ratio in the band that found the least.
 */
export const RISE_EVIDENCE = {
  /** A week no more than this multiple of the larger of the two weeks before it. */
  rail: 1.3,
  source: "Nielsen et al., J Orthop Sports Phys Ther 2014;44(10):739-747",
  finding: "More than 30% over a 2-week period went with more distance-related injuries than under 10% in novice runners (hazard ratio 1.59, 95% CI 0.96 to 2.66, p = .07); overall injury rates did not differ, and 10% to 30% was no worse than under 10%.",
  limits: "Exploratory; novice runners and running distance only.",
  acuteChronic: {
    ratio: 1.3,
    /** The low end of the same band: below it the week is lighter than the weeks it is read against. */
    low: 0.8,
    source: "BMC Sports Sci Med Rehabil 2025 (doi 10.1186/s13102-025-01332-x); Gabbett, Br J Sports Med 2016",
    finding: "The lowest injury incidence was where a week stayed within 0.8 to 1.3 times the mean of the last four weeks (56%, 95% CI 0.14 to 0.94 in 22 cohorts, the bands never compared directly); from 1.5 up the risk was two to four times in cricket fast bowlers and rugby league.",
    limits: "Team sports, wide uncertainty, and the ratio itself is contested.",
  },
} as const;

/**
 * A week as a multiple of the larger of the two before it, and the whole week against the mean of the last four weeks, the week itself in them when
 * `chronicCoupled` (as the studies take it) and not when it is the four before it.
 */
export type RisePolicy = {
  hold: { run: number; other: number; total: number; chronic: number | null; chronicCoupled?: boolean };
  /** From this ratio a week fails the checks. Absent, each check keeps its own. */
  fail?: number;
  basis: "assumed" | "cited";
};

/** What the planner has always held a week to. A convention with no source: nothing found supports 10% for running or 15% for the rest. */
export const CONVENTIONAL_RISE: RisePolicy = { hold: { run: 1.09, other: 1.15, total: 1.15, chronic: 1.25 }, basis: "assumed" };

/** What a roadmap's weeks were held to until 2026-12-18: the highest rise a source supports. The application no longer holds a week to it (`RISE_WARNS_ONLY`); it stays for a caller that asks for a policy to hold weeks to. */
export const RAIL_RISE: RisePolicy & { fail: number } = { hold: { run: RISE_EVIDENCE.rail, other: RISE_EVIDENCE.rail, total: RISE_EVIDENCE.rail, chronic: RISE_EVIDENCE.acuteChronic.ratio, chronicCoupled: true }, fail: RISE_EVIDENCE.rail, basis: "cited" };

/**
 * A roadmap's weeks are never cut or refused for how fast they rise: a rise is warned of as a convention with no source and the athlete decides (owner decision, 2026-12-18, DC-K4). As `riseFail` it turns every ramp finding into a
 * warning. The one study of rises is of novice runners and says nothing of the athlete's mixed training; what a rise costs is for the athlete to weigh with what the coach says of it.
 */
export const RISE_WARNS_ONLY = Infinity;

/** The rise a week is warned at: the conventional numbers, shown as a convention. */
export const RISE_WARN_NOTE = "a convention with no source";
