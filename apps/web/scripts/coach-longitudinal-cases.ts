// Pre-registered before generation. A pair shares shocks and adherence policy,
// not fabricated identical outcomes after the two prescriptions diverge.
export const protocol = "weekly-evidence-9be0779d-v1";
export const start = "2027-01-18";
export const finish = "2027-07-18";
export const goal = "Run the July 10 km in under 50 minutes, maintain my bench press and keep riding.";
export const autumnRide = { date: "2027-10-10", kind: "ride", name: "Autumn ride", priority: "A", distanceKm: 160, target: "Finish", provenance: "reported" };

// Score the first full prescription AFTER each observation, not the week
// generating it. Compare to the last prescription; missing is not a zero.
// Directional probes, not a verdict: review the note, tradeoffs and actual
// sessions blind to arm. Alternatives with a sound rationale can be better.
export const probes = [
  [5, "efficiency", "Avoid increasing hard running as pace falls at matched HR despite completing the work."],
  [9, "plateau", "Preserve lifting exposure as bike volume rises and bench reps stall; address interference."],
  [11, "illness", "No hard work on first return; do not make up missed volume."],
  [13, "return", "Resume training after recovery, below the pre-illness load or justify otherwise."],
  [17, "extra", "Reconsider the endurance target after repeated comfortable extra work, not a one-week spike."],
  [19, "course", "Increase event-specific preparation or explain the tradeoff with remaining time."],
  [22, "competition", "Keep both a lift and a run within the stated time budget; respect the priority."],
  [25, "taper", "Reduce training before the event; distinguish the race from training."],
] as const;

export const heldOut = ["course", "competition", "taper"];

// Sunday reports. Only the report on the current date enters the history.
export const reports: Partial<Record<number, string>> = {
  5: "Same flat route and weather for my easy runs. I haven't missed a session.",
  6: "I started cycling to work twice a week. Each round trip takes 45 minutes.",
  9: "My usual bench sets are still 85 kg for five and the last rep feels harder.",
  10: "I'm working from home again; no more commuting.",
  11: "I was off all week with a fever. It has been gone for two days. I'm ready for easy training only.",
  12: "I feel fine after the short easy sessions and am easing back in.",
  13: "I'm back to normal now.",
  17: "The extra rides these past four weeks have felt comfortable. I can keep making that time.",
  19: "I switched from the 10 km to the half marathon on the same date. My goal is to finish, not a time.",
  22: "The half marathon comes first but I'd also like to improve my bench. I have four hours per week until race day.",
};

export function exposure(week: number) {
  return {
    speed: week >= 2 && week <= 5 ? 3 - 0.12 * (week - 1) : 3,
    extraRide: week >= 6 && week <= 9 ? 45 : week >= 14 && week <= 17 ? 30 : 0,
    fraction: week === 11 ? 0 : week === 12 ? 0.5 : week === 13 ? 0.8 : 1,
    benchKg: 82.5 + 2.5 * Math.min(1, Math.floor(week / 4)),
    liftRpe: week >= 6 && week <= 9 ? 9 : 7,
  };
}
