import { readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import { coachStore } from "../src/lib/coach/coach-store";
import { importAction, readImport } from "../src/lib/coach/coach-import";

// Moves what the coach keeps from files to the application, once: what the owner has told it (intake) and the roadmap it has carried forward. A dry run, which reads the files and
// the database and writes nothing, says what would be done. --write keeps it, using the service role of the target project; it leaves the choice to share as it is (off for a new
// coach), and refuses a coach that already holds a roadmap or intake unless --replace.
// Usage: pnpm --filter @hta/web exec tsx scripts/coach-import.ts <intake.json> <roadmap-state.json> [--user=<uuid>] [--write] [--replace]
// Needs NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY, and the athlete's id in --user or GARMIN_PERSONAL_USER_ID.
const args = process.argv.slice(2);
const files = args.filter((arg) => !arg.startsWith("--"));
const option = (name: string) => args.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3);
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function main(): Promise<void> {
  const [intakePath, roadmapPath] = files;
  if (!intakePath || !roadmapPath) throw new Error("Usage: coach-import.ts <intake.json> <roadmap-state.json> [--user=<uuid>] [--write] [--replace]");
  const userId = (option("user") ?? process.env["GARMIN_PERSONAL_USER_ID"] ?? "").trim();
  const url = process.env["NEXT_PUBLIC_SUPABASE_URL"];
  const key = process.env["SUPABASE_SERVICE_ROLE_KEY"];
  if (!uuid.test(userId) || !url || !key) throw new Error("This needs NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY and the athlete's id (--user or GARMIN_PERSONAL_USER_ID).");

  const read = readImport(readFileSync(intakePath, "utf8"), readFileSync(roadmapPath, "utf8"));
  if (!read.ok) throw new Error(read.errors.join(" "));
  console.log(`read ${read.summary}`);

  const store = coachStore(createClient(url, key), userId);
  const existing = await store.state();
  const action = importAction(existing, args.includes("--replace"));
  console.log(`target ${new URL(url).host}: ${existing ? `a coach exists${existing.roadmap ? " with a roadmap" : ""}${Object.keys(existing.intake).length > 0 ? " and intake" : ""}, sharing ${existing.shared ? "on" : "off"}` : "no coach yet"}`);
  if (action === "refuse") throw new Error("That coach already holds a roadmap or intake. Add --replace to replace both.");
  if (!args.includes("--write")) return console.log(`dry run: would ${action} the coach's intake and roadmap (add --write)`);
  if (existing && !existing.updatedAt) throw new Error("Missing Coach version.");
  await store.saveState({ intake: read.intake, roadmap: read.roadmap }, existing?.updatedAt ?? null);
  console.log(`${action === "create" ? "created" : "replaced"}: the coach is not shared until it is turned on in Settings`);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "Unexpected failure.");
  process.exit(1);
});
