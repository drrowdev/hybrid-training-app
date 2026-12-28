import { acceptanceAssert as assert } from "./swim-acceptance-errors";

export type BrowserCase = Readonly<{ file: string; describe: string; title: string }>;
export const MODULAR_BROWSER_CASES: readonly BrowserCase[] = Object.freeze([
  "M1 DC-K4: strength creation retains library identities through reload and logging",
  "M2 DC-K4: running setup and future edits retain typed prescriptions",
  "M3 DC-K4: hybrid repeats and activity views retain one workout identity",
  "M3b DC-K4: linked exercises save as a superset and alternate in the workout",
  "M4 DC-SW7: swimming coexists with reviewed primary commitments and independent lifecycle",
  "M5 DC-K4: stale schedule review and retried saves preserve one accepted program",
  "M6 DC-SW8: two users cannot read or change each other's programs",
  "M7 DC-SW5: explicit imported outcomes stay consistent across training views and retained history",
  "M8 DC-K4: legacy refusal preserves drafts and history until the owner explicitly ends it",
  "M9 DC-K4/DC-SW7: three independent two-day programs share an explicitly accepted date",
  "M10 DC-K4/DC-SW7: fourth Hybrid and same-type replacement preserve peer edits",
  "M11 DC-K4/DC-SW7: trash restore and a shorter program ending preserve the longer calendars",
  "M12 DC-K4: shared measurements and Hybrid load setup preserve Strength targets",
  "M13 DC-R5/DC-SW7: shared rehab attaches through Running and Swimming and logs without a swim result",
  "M14 DC-R5/DC-SW7: Swimming pause moves only its dates and retains issued rehab",
  "M15 DC-K4/DC-SW8: app replacement preserves unfinished work and queued completion identities",
  "M16 DC-K4/DC-SW8: independent completion exports retained history without fabricated swim results",
  "M17 DC-K4: completed advice and roadmap continuation survive a stale save and exact replay",
  "M18 DC-K4: an unrelated unlinked program save leaves the full roadmap unchanged",
  "M19 DC-K4: end and resume returns remaining workouts to Today after overlap review",
  "M20 DC-R5: saved unused program start date retains its complete week plan and identities",
].map((title) => Object.freeze({
  file: "e2e/program-builder-mobile.spec.ts", describe: "Modular program builder", title,
})));

/** Diagnostics follow the title's case id, so adding a case cannot move them. */
export function modularCaseId(title: string) {
  return /^(M\d+b?) /.exec(title)?.[1]!.toLowerCase() ?? "";
}

export function isModularBrowserProfile(env: Readonly<Record<string, string | undefined>>) {
  assert(env.SXC_ACCEPTANCE_PROFILE === undefined || ["swimming", "modular"].includes(env.SXC_ACCEPTANCE_PROFILE),
    "Unexpected acceptance profile");
  return env.SXC_ACCEPTANCE_PROFILE === "modular";
}
