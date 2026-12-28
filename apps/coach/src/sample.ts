import { start, type Evidence, type Journal, type Outlook } from "./training";

/** Invented data for the local walkthrough. No S×C decisions or athlete export. */
export const example: Evidence = {
  asOf: "2027-02-07", weeklyLimit: 360, limitations: [], maxes: [],
  external: [], absences: [], limits: [], allowsDoubles: null,
  goals: [
    { title: "Spring 10 km", sport: "run", date: "2027-04-18" },
    { title: "Maintain full-body strength", sport: "strength", date: null },
    { title: "Summer gran fondo", sport: "bike", date: "2027-06-20" },
  ],
  preferences: ["I can train on Monday, Tuesday, Thursday and Saturday. Friday is a rest day."],
  bookings: [],
  history: [
    { date: "2027-01-26", sport: "run", minutes: 35, metres: 5800, effort: 4 },
    { date: "2027-01-28", sport: "strength", minutes: 38, sets: [{ exercise: "Front squat", reps: 6, kg: 45 }] },
    { date: "2027-01-30", sport: "bike", minutes: 85, effort: 5 },
    { date: "2027-02-01", sport: "run", minutes: 40, metres: 6500, effort: 4 },
    { date: "2027-02-02", sport: "strength", minutes: 40, sets: [{ exercise: "Front squat", reps: 6, kg: 45 }] },
    { date: "2027-02-04", sport: "run", minutes: 30, metres: 5100, effort: 5 },
    { date: "2027-02-06", sport: "bike", minutes: 95, effort: 7 },
  ],
};

export const sampleOutlook: Outlook = {
  sports: [
    { sport: "run", sessions: 2, minutes: 70, longestMinutes: 40, intensity: "Easy, with controlled intervals" },
    { sport: "strength", sessions: 1, minutes: 40, longestMinutes: 40, intensity: "Leave two reps in reserve" },
    { sport: "bike", sessions: 1, minutes: 85, longestMinutes: 85, intensity: "Conversational" },
  ],
  checkpoint: "If both runs feel as easy as last week, extend the shorter one by five minutes. Otherwise repeat the week.",
};

export function walkthrough(): Journal {
  return {
    ...start(example), available: ["Mon", "Tue", "Thu", "Sat"],
    accepted: {
      phases: [
        { through: "2027-03-07", focus: "Run consistently", rationale: "Keep the two running days you managed last week. Hold Saturday’s ride steady while it still feels demanding.", outlook: sampleOutlook },
        { through: "2027-04-18", focus: "Prepare for the 10 km", rationale: "Introduce controlled race-pace work, then reduce volume before the race." },
        { through: "2027-06-20", focus: "Build riding endurance", rationale: "Give the longer sessions to the bike after the run, keeping strength in the week." },
      ],
      block: "Build a reliable second run while keeping the bike and strength work steady.",
      reassess: "Compare Thursday’s effort with the last two runs. Hold the pace if you can’t finish the final repeat comfortably.",
      sessions: [
        { day: "Mon", sport: "run", title: "Steady intervals", minutes: 40,
          purpose: "Practise finding the same rhythm on each repeat. Keep enough in reserve for Thursday’s run.",
          stepMinutes: [10, 24, 6], steps: ["Warm up · 10 min easy", "3 rounds · 6 min steady, 2 min easy", "Cool down · 6 min walking or jogging"] },
        { day: "Tue", sport: "strength", title: "Full body", minutes: 40, purpose: "Maintain strength without rushing your rests.",
          steps: ["Warm up with light practice sets", "Front squat · 3 × 5, 2 min rest", "Push-up · 3 × 8, 90 s rest", "Dumbbell row · 3 × 8 per side, 90 s rest"] },
        { day: "Thu", sport: "run", title: "Easy run", minutes: 30, purpose: "Check how your legs feel after Tuesday’s squats.",
          stepMinutes: [5, 20, 5], steps: ["Start gently · 5 min", "Conversational pace · 20 min", "Walk or jog · 5 min"] },
        { day: "Sat", sport: "bike", title: "Endurance ride", minutes: 85, purpose: "Compare the effort with last Saturday’s longer ride.",
          stepMinutes: [10, 65, 10], steps: ["Warm up · 10 min", "Ride at conversational effort · 65 min", "Spin down · 10 min"] },
      ],
    },
  };
}
