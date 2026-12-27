import { z } from "zod/v4";
import type { Model } from "./head-coach";

const response = z.object({
  status: z.literal("completed"),
  output: z.array(z.object({
    type: z.string(),
    content: z.array(z.object({ type: z.string(), text: z.string().optional() })).optional(),
  })),
  usage: z.object({ input_tokens: z.int().nonnegative(), output_tokens: z.int().nonnegative() }),
});

export type Completion = (instructions: string, input: string) => Promise<unknown>;

/** Server-side adapter. The caller owns the outbound data policy, credentials and spend meter. */
export function responsesModel(complete: Completion): Model {
  return textModel(async (instructions, input) => {
    const parsed = response.safeParse(await complete(instructions, input));
    if (!parsed.success) throw Error("Incomplete model response or missing usage.");
    const parts = parsed.data.output.flatMap(item => item.type === "message" ? item.content ?? [] : []);
    if (!parts.length || parts.some(p => p.type !== "output_text" || !p.text)) throw Error("The model did not return a complete answer.");
    return parts.map(p => p.text).join("");
  });
}

export function textModel(complete: (instructions: string, input: string) => Promise<string>): Model {
  return async (instructions, input, schema) => {
    const contract = JSON.stringify(schema, (key, value) =>
      ["$schema", "pattern", "maximum"].includes(key) ? undefined : value);
    const output = await complete(
      `${instructions}\nReply with exactly one JSON object, without Markdown, matching this JSON schema:\n${contract}`, input,
    );
    try {
      return JSON.parse(output);
    } catch (error) {
      if (error instanceof SyntaxError) throw Error("The model did not return valid JSON.");
      throw error;
    }
  };
}
