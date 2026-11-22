import { readFileSync } from "node:fs";
import { assembleCoachContext } from "../src/lib/coach/context";
import { contextInputFromExport } from "../src/lib/coach/export-input";

// Reads a personal export locally and prints only counts and statuses, never values.
const path = process.argv[2];
if (!path) {
  console.error("Usage: pnpm --filter @hta/web coach:context <export.json>");
  process.exit(1);
}

const { questions, ...sections } = assembleCoachContext(
  contextInputFromExport(JSON.parse(readFileSync(path, "utf8")) as Record<string, unknown>),
);
console.table(Object.entries(sections).map(([section, fact]) => ({
  section, status: fact.status, detail: JSON.stringify("value" in fact ? fact.value : {}), why: "why" in fact ? fact.why : "",
})));
console.table(questions);
