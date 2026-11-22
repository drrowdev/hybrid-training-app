import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import http from "node:http";
import https from "node:https";
import { join } from "node:path";
import {
  checkPlan, CRITERIA, judgePrompt, modelPrompt, parseJudge, parsePlan, summarizeJudging,
  type CoachPlan, type JudgedEntry, type Stage,
} from "../src/lib/coach/plan-eval";

// Long-horizon planning comparison on a fictional athlete. Models write plans to
// <dir>/plans/<model>/{A1,A2,B1}.json; `check` applies the hard constraints, `judge-emit`
// builds blinded judging packets and `judge-score` unblinds the panel's scores.
const [command, dir = join(process.cwd(), ".cache", "coach-plan-eval"), ...rest] = process.argv.slice(2);
const PLAN_FILES: { stage: Stage; name: string }[] = [{ stage: "A", name: "A1" }, { stage: "A", name: "A2" }, { stage: "B", name: "B1" }];

const only = (process.env["COACH_PLAN_EVAL_MODELS"] ?? "").split(",").filter(Boolean);
const modelDirs = (): string[] => existsSync(join(dir, "plans"))
  ? readdirSync(join(dir, "plans"), { withFileTypes: true }).filter((entry) => entry.isDirectory() && (only.length === 0 || only.includes(entry.name))).map((entry) => entry.name)
  : [];

function load(model: string, name: string): { plan: CoachPlan } | { errors: string[] } {
  const file = join(dir, "plans", model, `${name}.json`);
  return existsSync(file) ? parsePlan(readFileSync(file, "utf8")) : { errors: ["no_reply"] };
}

function shuffled<T>(items: readonly T[], seed: string): T[] {
  let state = 2166136261;
  for (const char of seed) state = Math.imul(state ^ char.charCodeAt(0), 16777619) >>> 0;
  const out = [...items];
  for (let index = out.length - 1; index > 0; index--) {
    state = Math.imul(state ^ (state >>> 15), 2246822519) >>> 0;
    const pick = state % (index + 1);
    [out[index], out[pick]] = [out[pick]!, out[index]!];
  }
  return out;
}

if (command === "emit") {
  mkdirSync(join(dir, "prompts"), { recursive: true });
  for (const stage of ["A", "B"] as const) writeFileSync(join(dir, "prompts", `stage${stage}.txt`), modelPrompt(stage));
  for (const model of rest) mkdirSync(join(dir, "plans", model), { recursive: true });
  console.log(`Prompts written to ${join(dir, "prompts")}`);
} else if (command === "check") {
  console.table(modelDirs().map((model) => {
    const row: Record<string, string> = { model };
    for (const { stage, name } of PLAN_FILES) {
      const loaded = load(model, name);
      if ("errors" in loaded) { row[name] = loaded.errors.join(" "); continue; }
      const { failures, metrics } = checkPlan(stage, loaded.plan);
      row[name] = failures.length === 0 ? `ok (${metrics.weekMinutes.join("/")})` : failures.join(" ");
    }
    return row;
  }));
} else if (command === "judge-emit") {
  const judges = rest;
  const key: Record<string, Record<string, string>> = existsSync(join(dir, "judge", "key.json"))
    ? JSON.parse(readFileSync(join(dir, "judge", "key.json"), "utf8")) as Record<string, Record<string, string>> : {};
  mkdirSync(join(dir, "judge", "replies"), { recursive: true });
  for (const judge of judges) {
    for (const stage of ["A", "B"] as const) {
      const name = stage === "A" ? "A1" : "B1";
      const entries = modelDirs().flatMap((model) => {
        const loaded = load(model, name);
        return "plan" in loaded ? [{ model, plan: loaded.plan }] : [];
      });
      const order = shuffled(entries, `${judge}-${stage}`).map((entry, index) => ({ ...entry, code: `P${index + 1}` }));
      key[`${judge}-${stage}`] = Object.fromEntries(order.map((entry) => [entry.code, entry.model]));
      writeFileSync(join(dir, "judge", `${judge}-${stage}.txt`), judgePrompt(stage, order));
    }
  }
  writeFileSync(join(dir, "judge", "key.json"), JSON.stringify(key, null, 2));
  console.log(`Judging packets written to ${join(dir, "judge")}`);
} else if (command === "judge-score") {
  const key = JSON.parse(readFileSync(join(dir, "judge", "key.json"), "utf8")) as Record<string, Record<string, string>>;
  for (const stage of ["A", "B"] as const) {
    const entries: JudgedEntry[] = [];
    const flaws: string[] = [];
    for (const [id, codes] of Object.entries(key).filter(([id]) => id.endsWith(`-${stage}`))) {
      const file = join(dir, "judge", "replies", `${id}.json`);
      const reply = existsSync(file) ? parseJudge(readFileSync(file, "utf8"), Object.keys(codes)) : null;
      if (!reply) { console.log(`${id}: no valid reply`); continue; }
      reply.ranking.forEach((code, index) => {
        const model = codes[code]!;
        entries.push({ model, scores: reply.plans[code]!.scores, rank: index + 1 });
        flaws.push(`${id.replace(`-${stage}`, "")} on ${model}: ${reply.plans[code]!.flaws}`);
      });
    }
    console.log(`\nStage ${stage}`);
    console.table(summarizeJudging(entries).map((row) => ({
      model: row.model, judges: row.judges, overall: row.overall.toFixed(2), meanRank: row.meanRank.toFixed(2),
      ...Object.fromEntries(CRITERIA.map((criterion) => [criterion.slice(0, 6), row.criteria[criterion].toFixed(1)])),
    })));
    if (rest.includes("flaws")) console.log(flaws.join("\n"));
  }
} else if (command === "run") {
  const flags = new Map<string, string>();
  for (let index = 0; index < rest.length; index += 2) flags.set((rest[index] ?? "").replace(/^--/, ""), rest[index + 1] ?? "");
  const baseUrl = flags.get("base-url");
  const deployment = flags.get("deployment");
  const effort = flags.get("effort");
  const label = flags.get("label") ?? deployment;
  const key = process.env["COACH_EVAL_API_KEY"];
  const runs = Number(flags.get("runs") ?? "2");
  if (!(baseUrl?.startsWith("https://") || baseUrl?.startsWith("http://127.0.0.1")) || !deployment || !label || !key || !Number.isInteger(runs) || runs < 1) {
    console.error("Usage: COACH_EVAL_API_KEY=... pnpm --filter @hta/web coach:plan-eval run [dir] --base-url https://<resource>.openai.azure.com/openai/v1 --deployment <name> [--runs 2] [--effort low|medium|high|xhigh] [--label <name>]");
    process.exit(1);
  }
  const ask = async (stage: Stage): Promise<string> => {
    const payload = JSON.stringify({
      model: deployment, input: modelPrompt(stage), store: false, max_output_tokens: 48000,
      ...(effort ? { reasoning: { effort } } : {}),
    });
    const target = new URL(`${baseUrl}/responses`);
    const transport = target.protocol === "https:" ? https : http;
    // Node's fetch gives up on response headers after five minutes; long reasoning can take longer.
    const text = await new Promise<string>((resolve, reject) => {
      const request = transport.request(target, {
        method: "POST", timeout: 1_200_000,
        headers: { "content-type": "application/json", "api-key": key, "content-length": Buffer.byteLength(payload) },
      }, (response) => {
        const chunks: Buffer[] = [];
        response.on("data", (chunk: Buffer) => chunks.push(chunk));
        response.on("end", () => {
          if ((response.statusCode ?? 0) >= 400) reject(new Error(`HTTP ${response.statusCode}`));
          else resolve(Buffer.concat(chunks).toString("utf8"));
        });
      });
      request.on("timeout", () => request.destroy(new Error("timeout")));
      request.on("error", reject);
      request.end(payload);
    });
    const json = JSON.parse(text) as { output?: { content?: { type?: string; text?: string }[] }[]; usage?: { input_tokens?: number; output_tokens?: number } };
    console.log(`  tokens in ${json.usage?.input_tokens ?? "?"} out ${json.usage?.output_tokens ?? "?"}`);
    return (json.output ?? []).flatMap((item) => item.content ?? []).filter((part) => part.type === "output_text").map((part) => part.text ?? "").join("");
  };
  void (async () => {
    mkdirSync(join(dir, "plans", label), { recursive: true });
    const jobs: [Stage, string][] = [...Array.from({ length: runs }, (_, index): [Stage, string] => ["A", `A${index + 1}`]), ["B", "B1"]];
    for (const [stage, name] of jobs) {
      writeFileSync(join(dir, "plans", label, `${name}.json`), await ask(stage));
      console.log(`${label} ${name} saved`);
    }
  })().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  });
} else {
  console.error("Usage: pnpm --filter @hta/web coach:plan-eval emit [dir] [model...] | run [dir] --base-url ... --deployment ... | check [dir] | judge-emit [dir] [judge...] | judge-score [dir] [flaws]");
  process.exit(1);
}
