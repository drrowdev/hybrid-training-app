import { cookies } from "next/headers";

/**
 * What the athlete has read of the coach, kept on the device: the note they last opened, and the note whose suggestion they dismissed. It is a cookie and not a table because the owner is the
 * only user and a second device showing a note as new is no harm. The server reads it, so the page and the tab know before anything runs in the browser.
 */
export const SEEN_COOKIE = "coach_seen";
export const DISMISSED_COOKIE = "coach_dismissed";
const YEAR_SECONDS = 365 * 24 * 60 * 60;

/** A run is named by its id; anything else is not one, and is never stored or trusted. */
export const isRunId = (value: unknown): value is string => typeof value === "string" && /^[A-Za-z0-9-]{1,64}$/.test(value);

export async function readCoachCookies(): Promise<{ seen: string | null; dismissed: string | null }> {
  const jar = await cookies();
  const read = (name: string) => {
    const value = jar.get(name)?.value;
    return isRunId(value) ? value : null;
  };
  return { seen: read(SEEN_COOKIE), dismissed: read(DISMISSED_COOKIE) };
}

export async function writeCoachCookie(name: typeof SEEN_COOKIE | typeof DISMISSED_COOKIE, id: string): Promise<void> {
  (await cookies()).set(name, id, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/app", maxAge: YEAR_SECONDS });
}
