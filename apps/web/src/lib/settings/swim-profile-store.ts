import { parseSwimProfile, withSwimFacts, sameSwimProfile, type SwimFactsChange, type SwimFactsStep, type SwimProfile } from "./swim-profile";

/** The part of a Supabase client this reads and writes with: the athlete's own, so that row-level security scopes both to them. */
export type ProfileClient = {
  from: (table: string) => {
    select: (columns: string) => { eq: (column: string, value: string) => { maybeSingle: () => PromiseLike<{ data: Record<string, unknown> | null; error: { code?: string; message: string } | null }> } };
    update: (row: Record<string, unknown>) => { eq: (column: string, value: string) => {
      eq: (column: string, value: string) => { select: (columns: string) => PromiseLike<{ data: unknown[] | null; error: { code?: string; message: string } | null }> };
    } };
  };
};

/** The column is the database's second step: until it is applied the application reads nothing of it and writes nothing to it. */
const missingColumn = (error: { code?: string; message: string }): boolean => error.code === "42703" || error.code === "PGRST204" || /swim_profile/.test(error.message);

export type SwimProfileRead = { available: boolean; profile: SwimProfile | null };

/** What the athlete has told the app of their swimming, and whether the database has a place to keep it. */
export async function readSwimProfile(client: ProfileClient, userId: string): Promise<SwimProfileRead> {
  const { available, profile } = await readVersion(client, userId);
  return { available, profile };
}

async function readVersion(client: ProfileClient, userId: string): Promise<SwimProfileRead & { version?: string }> {
  const { data, error } = await client.from("profiles").select("swim_profile, updated_at").eq("id", userId).maybeSingle();
  if (error) return missingColumn(error) ? { available: false, profile: null } : { available: true, profile: null };
  return { available: true, profile: parseSwimProfile(data?.["swim_profile"]), ...(typeof data?.["updated_at"] === "string" ? { version: data["updated_at"] } : {}) };
}

const replace = (client: ProfileClient, userId: string, version: string, profile: SwimProfile | null) =>
  client.from("profiles").update({ swim_profile: profile }).eq("id", userId).eq("updated_at", version).select("id");

export type SwimProfileWrite = { ok: true; before: SwimProfile | null; after: SwimProfile; changed: boolean } | { ok: false; reason: "unavailable" | "failed" };

/** Sets the facts the steps give, each on its day, in order, and keeps the rest; written once. Nothing is written when they change nothing. */
export async function writeSwimSteps(client: ProfileClient, userId: string, steps: readonly SwimFactsStep[]): Promise<SwimProfileWrite> {
  const read = await readVersion(client, userId);
  if (!read.available) return { ok: false, reason: "unavailable" };
  if (!read.version) return { ok: false, reason: "failed" };
  let after = read.profile;
  for (const step of steps) after = withSwimFacts(after, step.change, step.on);
  if (after === null || sameSwimProfile(read.profile, after)) return { ok: true, before: read.profile, after: after ?? { version: 1 }, changed: false };
  const { data, error } = await replace(client, userId, read.version, after);
  if (error) return { ok: false, reason: missingColumn(error) ? "unavailable" : "failed" };
  if (data?.length !== 1) return { ok: false, reason: "failed" };
  return { ok: true, before: read.profile, after, changed: true };
}

/** Sets the facts a change gives, on `on`, and keeps the rest. Nothing is written when it changes nothing. */
export const writeSwimFacts = (client: ProfileClient, userId: string, change: SwimFactsChange, on: string): Promise<SwimProfileWrite> => writeSwimSteps(client, userId, [{ change, on }]);

/** Puts the facts back as they were before a change, only if they are still as the change left them: what the athlete changed since is theirs. */
export async function restoreSwimFacts(client: ProfileClient, userId: string, left: SwimProfile | null, before: SwimProfile | null): Promise<"restored" | "changed" | "failed"> {
  const read = await readVersion(client, userId);
  if (!read.version) return "failed";
  if (!sameSwimProfile(read.profile, left)) return "changed";
  const { data, error } = await replace(client, userId, read.version, before);
  return error ? "failed" : data?.length === 1 ? "restored" : "changed";
}
