import { describe, expect, it } from "vitest";
import { ownerDeps } from "./owner-fixtures";
import { openOwnerSession, ownerIdFromEnv } from "./owner-session";

const USER = "11111111-2222-3333-4444-555555555555";

describe("the athlete named for a scheduled run", () => {
  it("is the personal account's id, and no one when it is missing or not an id", () => {
    expect(ownerIdFromEnv({ GARMIN_PERSONAL_USER_ID: ` ${USER} ` })).toBe(USER);
    expect(ownerIdFromEnv({})).toBeNull();
    expect(ownerIdFromEnv({ GARMIN_PERSONAL_USER_ID: "not-an-id" })).toBeNull();
  });
});

describe("a session for the athlete", () => {
  it("asks for a sign-in for their address, exchanges it, and gives a client that sends what the exchange returned", async () => {
    const { deps, client, generateLink, exchange, clientFor } = ownerDeps();
    const opened = await openOwnerSession(USER, deps);
    expect(opened).toMatchObject({ ok: true, session: { client, user: { id: USER, email: "athlete@example.test" } } });
    expect(generateLink).toHaveBeenCalledWith({ type: "magiclink", email: "athlete@example.test" });
    expect(exchange).toHaveBeenCalledWith("one-time-hash");
    expect(clientFor).toHaveBeenCalledWith("access-token");
  });

  it("ends the session it made with a local sign-out, and says whether it was accepted", async () => {
    const { deps, signOut } = ownerDeps();
    const opened = await openOwnerSession(USER, deps);
    if (!opened.ok) throw new Error("expected a session");
    expect(await opened.session.end()).toBe(true);
    expect(signOut).toHaveBeenCalledWith("access-token", "local");

    const refused = ownerDeps({ signOut: async () => ({ error: { code: "session_not_found" } }) });
    const second = await openOwnerSession(USER, refused.deps);
    if (!second.ok) throw new Error("expected a session");
    expect(await second.session.end()).toBe(false);
  });

  it("never throws when the sign-out fails, and says it was not ended", async () => {
    const failing = ownerDeps({ signOut: async () => { throw new Error("network"); } });
    const opened = await openOwnerSession(USER, failing.deps);
    if (!opened.ok) throw new Error("expected a session");
    await expect(opened.session.end()).resolves.toBe(false);
  });

  it("says why there is none, with the code the service gave and never its message, and asks for nothing further", async () => {
    const noUser = ownerDeps({ getUserById: async () => ({ data: { user: null }, error: { code: "user_not_found", status: 404 } }) });
    expect(await openOwnerSession(USER, noUser.deps)).toEqual({ ok: false, reason: "no_user", detail: "user_not_found" });
    expect(noUser.generateLink).not.toHaveBeenCalled();

    const noAddress = ownerDeps({ getUserById: async (id) => ({ data: { user: { id, created_at: "2026-01-01T00:00:00Z" } }, error: null }) });
    expect(await openOwnerSession(USER, noAddress.deps)).toEqual({ ok: false, reason: "no_user" });

    const noLink = ownerDeps({ generateLink: async () => ({ data: null, error: { status: 429 } }) });
    expect(await openOwnerSession(USER, noLink.deps)).toEqual({ ok: false, reason: "no_link", detail: "429" });
    expect(noLink.exchange).not.toHaveBeenCalled();

    const noHash = ownerDeps({ generateLink: async () => ({ data: { properties: null }, error: null }) });
    expect(await openOwnerSession(USER, noHash.deps)).toEqual({ ok: false, reason: "no_link" });

    const refused = ownerDeps({}, { detail: "otp_expired" });
    expect(await openOwnerSession(USER, refused.deps)).toEqual({ ok: false, reason: "no_session", detail: "otp_expired" });
    expect(refused.clientFor).not.toHaveBeenCalled();
    expect(refused.signOut).not.toHaveBeenCalled();
  });

  it("reports a call that throws as a reason, not as an error", async () => {
    const throwing = ownerDeps({ getUserById: async () => { throw new Error("network"); } });
    expect(await openOwnerSession(USER, throwing.deps)).toEqual({ ok: false, reason: "no_user" });
    const noLink = ownerDeps({ generateLink: async () => { throw new Error("network"); } });
    expect(await openOwnerSession(USER, noLink.deps)).toEqual({ ok: false, reason: "no_link" });
    const noExchange = ownerDeps();
    noExchange.exchange.mockRejectedValue(new Error("network"));
    expect(await openOwnerSession(USER, noExchange.deps)).toEqual({ ok: false, reason: "no_session" });
  });
});