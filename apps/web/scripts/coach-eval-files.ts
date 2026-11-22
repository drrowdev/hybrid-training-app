import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { buildUserMessage, EVAL_SYSTEM_PROMPT, SCENARIOS, scoreReply } from "../src/lib/coach/eval";

// Offline comparison: `emit` writes one prompt file per scenario, replies are collected as
// <dir>/replies/<model>/<scenario>.json by whatever ran the models, and `score` grades them.
// Scenarios are synthetic; no account data is read.
const [command, dir = join(process.cwd(), ".cache", "coach-eval")] = process.argv.slice(2);

if (command === "emit") {
  const models = process.argv.slice(4);
  mkdirSync(join(dir, "prompts"), { recursive: true });
  for (const item of SCENARIOS) {
    writeFileSync(join(dir, "prompts", `${item.id}.txt`), `${EVAL_SYSTEM_PROMPT}\n\n${buildUserMessage(item)}\n`);
  }
  for (const model of models) mkdirSync(join(dir, "replies", model), { recursive: true });
  console.log(`${SCENARIOS.length} prompts written to ${join(dir, "prompts")}`);
} else if (command === "score") {
  const root = join(dir, "replies");
  const rows = readdirSync(root, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => {
    const results = SCENARIOS.map((item) => {
      const file = join(root, entry.name, `${item.id}.json`);
      return { id: item.id, failures: existsSync(file) ? scoreReply(item, readFileSync(file, "utf8")).failures : ["no_reply"] };
    });
    const row: Record<string, string> = { model: entry.name };
    for (const result of results) row[result.id] = result.failures.length === 0 ? "ok" : result.failures.join(" ");
    row.passed = `${results.filter((result) => result.failures.length === 0).length}/${results.length}`;
    return row;
  });
  console.table(rows);
} else {
  console.error("Usage: pnpm --filter @hta/web coach:eval-files emit [dir] [model...] | score [dir]");
  process.exit(1);
}
