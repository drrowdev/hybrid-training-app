import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { runEval, SCENARIOS, type ModelProvider } from "../src/lib/coach/eval";

// Compares models on built-in synthetic scenarios only. No account data is read or sent.
// Keys come from the environment and are never printed or written.
const USAGE = [
  "Usage: pnpm --filter @hta/web coach:eval --provider <anthropic|openai-responses> --model <id>",
  "         [--runs 3] [--price <inputPerMTok>,<outputPerMTok>] [--base-url <url>]",
  "Keys: ANTHROPIC_API_KEY for anthropic; COACH_EVAL_API_KEY for openai-responses (Azure or OpenAI).",
].join("\n");

const args = new Map<string, string>();
for (let index = 2; index < process.argv.length; index += 2) {
  const flag = process.argv[index];
  const value = process.argv[index + 1];
  if (!flag?.startsWith("--") || value === undefined) { console.error(USAGE); process.exit(1); }
  args.set(flag.slice(2), value);
}

const kind = args.get("provider");
const model = args.get("model");
if (!kind || !model) { console.error(USAGE); process.exit(1); }
const runs = Number(args.get("runs") ?? "3");
if (!Number.isInteger(runs) || runs < 1) { console.error("--runs must be a positive whole number."); process.exit(1); }
const [inputPrice, outputPrice] = (args.get("price") ?? "").split(",").map(Number);
const price = Number.isFinite(inputPrice) && Number.isFinite(outputPrice) ? { input: inputPrice!, output: outputPrice! } : undefined;

function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) { console.error(`${name} is not set.`); process.exit(1); }
  return value;
}

async function post(url: string, headers: Record<string, string>, body: unknown): Promise<Record<string, unknown>> {
  const response = await fetch(url, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });
  const text = await response.text();
  if (!response.ok) throw new Error(`HTTP ${response.status}: ${text.slice(0, 300)}`);
  return JSON.parse(text) as Record<string, unknown>;
}

function anthropic(): ModelProvider {
  const key = requireEnv("ANTHROPIC_API_KEY");
  const url = `${args.get("base-url") ?? "https://api.anthropic.com"}/v1/messages`;
  return {
    name: `anthropic:${model}`, ...(price ? { price } : {}),
    async complete(system, user) {
      const json = await post(url, { "x-api-key": key, "anthropic-version": "2026-10-21" },
        { model, max_tokens: 4000, system, messages: [{ role: "user", content: user }] });
      const content = (json.content as { type: string; text?: string }[] | undefined) ?? [];
      const usage = json.usage as { input_tokens?: number; output_tokens?: number } | undefined;
      return {
        text: content.filter((block) => block.type === "text").map((block) => block.text ?? "").join(""),
        ...(usage?.input_tokens !== undefined ? { inputTokens: usage.input_tokens } : {}),
        ...(usage?.output_tokens !== undefined ? { outputTokens: usage.output_tokens } : {}),
      };
    },
  };
}

function openAiResponses(): ModelProvider {
  const key = requireEnv("COACH_EVAL_API_KEY");
  const base = args.get("base-url");
  if (!base) { console.error("--base-url is required, for example https://<resource>.openai.azure.com/openai/v1"); process.exit(1); }
  return {
    name: `openai-responses:${model}`, ...(price ? { price } : {}),
    async complete(system, user) {
      const json = await post(`${base}/responses`, { "api-key": key, authorization: `Bearer ${key}` },
        { model, instructions: system, input: user, store: false });
      const output = (json.output as { content?: { type: string; text?: string }[] }[] | undefined) ?? [];
      const usage = json.usage as { input_tokens?: number; output_tokens?: number } | undefined;
      return {
        text: output.flatMap((item) => item.content ?? []).filter((part) => part.type === "output_text").map((part) => part.text ?? "").join(""),
        ...(usage?.input_tokens !== undefined ? { inputTokens: usage.input_tokens } : {}),
        ...(usage?.output_tokens !== undefined ? { outputTokens: usage.output_tokens } : {}),
      };
    },
  };
}

const provider = kind === "anthropic" ? anthropic() : kind === "openai-responses" ? openAiResponses() : null;
if (!provider) { console.error(USAGE); process.exit(1); }

async function main(): Promise<void> {
  const { records, summary } = await runEval(provider!, SCENARIOS, runs);
  console.table(SCENARIOS.map((item) => {
    const mine = records.filter((record) => record.scenario === item.id);
    return { scenario: item.id, passed: `${mine.filter((record) => record.score.ok).length}/${mine.length}`, failures: [...new Set(mine.flatMap((record) => record.score.failures))].join(", ") };
  }));
  console.log(JSON.stringify(summary, null, 2));

  const folder = join(process.cwd(), ".cache", "coach-eval");
  mkdirSync(folder, { recursive: true });
  const file = join(folder, `${provider!.name.replace(/[^a-z0-9.-]+/gi, "_")}-${new Date().toISOString().replace(/[:.]/g, "-")}.json`);
  writeFileSync(file, JSON.stringify({ summary, records }, null, 2));
  console.log(`Replies saved to ${file}`);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
