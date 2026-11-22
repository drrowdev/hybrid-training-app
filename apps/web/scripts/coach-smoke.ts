import { assembleCoachContext } from "../src/lib/coach/context";
import { coachConfigFromEnv, CoachConfigError, type CoachTier } from "../src/lib/coach/config";
import { prepareModelPayload } from "../src/lib/coach/outbound";
import { askCoach, CoachProviderError, memoryLedger } from "../src/lib/coach/provider";

// Calls each configured model once through the real adapter with a tiny synthetic request.
// Reads COACH_AZURE_BASE_URL and COACH_AZURE_API_KEY; prints status, tokens and cost, never the key.
const context = assembleCoachContext({
  today: "2026-11-22",
  profile: { trainingDaysPerWeek: 5, allowsTwoADays: true },
  limitations: { read: "ok", active: 1 },
  goals: { priorityEvents: 1, seasons: 1, unstructuredNotes: false },
  programs: [{ endsOn: "2027-01-10" }],
  upcoming: [], sessions: [], sessionsWithLoggedWork: new Set(), loggedRows: 0, rowCap: 1000,
  swim: { plans: 1 }, readiness: { latestDate: "2026-11-21" },
});

async function main(): Promise<void> {
  const ledger = memoryLedger();
  for (const tier of ["plan", "routine"] as CoachTier[]) {
    const config = coachConfigFromEnv(process.env, tier);
    const started = Date.now();
    const result = await askCoach(config, {
      system: 'Reply with one JSON object only: {"ok": true, "model": "<your model name>"}.',
      task: "Confirm you can read the athlete context.",
      prepared: prepareModelPayload({ today: "2026-11-22", context, memory: [], limitations: [] }, { granted: false }),
      day: "2026-11-22",
    }, { ledger });
    console.log(`${tier}: ${config.deployment} effort ${config.reasoningEffort} ${Date.now() - started} ms, in ${result.inputTokens} out ${result.outputTokens}, $${result.costUsd.toFixed(4)}, request ${result.requestId ?? "-"}, reply ${result.text.slice(0, 80)}`);
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof CoachConfigError || error instanceof CoachProviderError ? error.message : "Unexpected failure.");
  process.exit(1);
});
