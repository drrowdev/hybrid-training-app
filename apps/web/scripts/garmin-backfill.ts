import { createClient } from "@supabase/supabase-js";
import { backfillFrom, DEFAULT_BACKFILL_DAYS, runGarminBackfill } from "../src/lib/garmin/backfill";
import { createGarminClient } from "../src/lib/garmin/client";
import { garminStore } from "../src/lib/garmin/store";

// Pulls older Garmin activities and daily health, oldest window first (ADR 0095). A dry run, which writes nothing and
// needs only the Garmin key, shows how far back Garmin serves and how much there is. --write saves it with the sync's own
// idempotent upserts and leaves the sync state alone; it also needs GARMIN_PERSONAL_USER_ID, NEXT_PUBLIC_SUPABASE_URL and
// SUPABASE_SERVICE_ROLE_KEY of the target project. A rate limit is waited out (30 s, then 60 s, then 120 s) and the window fetched\n// again; a stop that outlasts that prints the date to resume from with --from.
// Usage: pnpm --filter @hta/web garmin:backfill [--years=3 | --from=YYYY-MM-DD] [--to=YYYY-MM-DD] [--pause-ms=1000] [--retries=3] [--backoff-ms=30000] [--write]
const args = process.argv.slice(2);
const option = (name: string) => args.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3);
const write = args.includes("--write");
const years = Number(option("years") ?? "3");
const pauseMs = Number(option("pause-ms") ?? "1000");
const retries = Number(option("retries") ?? "3");
const backoffMs = Number(option("backoff-ms") ?? "30000");
const day = /^\d{4}-\d{2}-\d{2}$/;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function main(): Promise<void> {
  const apiKey = process.env["GARMIN_PERSONAL_API_KEY"]?.trim();
  if (!apiKey) throw new Error("GARMIN_PERSONAL_API_KEY is not set.");
  if (!Number.isFinite(years) || years <= 0 || years > 20 || !Number.isFinite(pauseMs) || pauseMs < 0) throw new Error("--years must be 1 to 20 and --pause-ms 0 or more.");
  const range = backfillFrom(new Date(), Math.round(years * (DEFAULT_BACKFILL_DAYS / 3)));
  const from = option("from") ?? range.from;
  const to = option("to") ?? range.to;
  if (!day.test(from) || !day.test(to)) throw new Error("--from and --to are YYYY-MM-DD.");

  let store = null;
  if (write) {
    const userId = process.env["GARMIN_PERSONAL_USER_ID"]?.trim() ?? "";
    const url = process.env["NEXT_PUBLIC_SUPABASE_URL"];
    const key = process.env["SUPABASE_SERVICE_ROLE_KEY"];
    if (!uuid.test(userId) || !url || !key) throw new Error("--write needs GARMIN_PERSONAL_USER_ID, NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.");
    console.log(`writing to ${new URL(url).host} for the account named by GARMIN_PERSONAL_USER_ID`);
    store = garminStore(createClient(url, key), userId);
  }

  console.log(`${write ? "backfill" : "dry run, nothing written"}: ${from} to ${to}`);
  const result = await runGarminBackfill({
    client: createGarminClient({ apiKey }), store, from, to, pauseMs, retries, backoffMs,
    onWindow: (window) => console.log(`${window.startDate}..${window.endDate}  activities ${String(window.activities).padStart(3)}  health days ${String(window.healthDays).padStart(2)}`),
  });
  console.log(`\nstatus ${result.status}: ${result.windows} windows, ${result.activities} activities, ${result.healthDays} health days; oldest activity ${result.oldestActivity ?? "none"}, oldest health day ${result.oldestHealthDay ?? "none"}`);
  if (result.skipped.length > 0) console.log(`refused parts: ${result.skipped.join(", ")}`);
  if (result.resumeFrom) { console.log(`stopped; resume with --from=${result.resumeFrom}`); process.exitCode = 1; }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "Unexpected failure.");
  process.exit(1);
});
