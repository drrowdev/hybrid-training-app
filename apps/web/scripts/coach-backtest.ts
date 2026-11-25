import { readFileSync } from "node:fs";
import { addDaysToYmd, mondayOfYmd } from "../src/lib/dates";
import { garminSummaryFromExport } from "../src/lib/coach/garmin-summary";
import { runnerProfileFromExport } from "../src/lib/coach/run-profile";

// Replays a personal export as it looked on each Sunday of its recent history and prints what the running profile would have said,
// with what the week turned out to hold. Local only: nothing is sent anywhere.
// Usage: pnpm --filter @hta/web coach:backtest <export.json> [--weeks N]
const args = process.argv.slice(2);
const path = args.find((arg) => !arg.startsWith("--"));
const weeksArg = args.find((arg) => arg.startsWith("--weeks="));
const weeks = weeksArg ? Number(weeksArg.slice("--weeks=".length)) : 10;
if (!path || !Number.isInteger(weeks) || weeks < 1) {
  console.error("Usage: pnpm --filter @hta/web coach:backtest <export.json> [--weeks=N]");
  process.exit(1);
}

const raw = JSON.parse(readFileSync(path, "utf8")) as Record<string, unknown>;
const exportedAt = typeof raw["exported_at"] === "string" ? (raw["exported_at"] as string).slice(0, 10) : null;
if (!exportedAt) { console.error("The export has no exported_at."); process.exit(1); }

const lastSunday = addDaysToYmd(mondayOfYmd(exportedAt), -1);
const rows: string[] = [];
for (let back = weeks - 1; back >= 0; back--) {
  const asOf = addDaysToYmd(lastSunday, -7 * back);
  const truncated = { ...raw, exported_at: `${asOf}T18:00:00Z` };
  const garmin = garminSummaryFromExport(truncated);
  const profile = runnerProfileFromExport(truncated, asOf);
  const week = garmin?.weeks.find((entry) => entry.weekStart === mondayOfYmd(asOf));
  const minutes = week ? Object.values(week.minutes).reduce((sum, value) => sum + value, 0) : 0;
  rows.push([
    asOf, `${String(minutes).padStart(3)} min`, `run ${String(profile.weeks.at(-1)?.minutes ?? 0).padStart(3)} min`,
  ].join(" | "));
}
console.log(`week ending | minutes | running`);
for (const row of rows) console.log(row);
