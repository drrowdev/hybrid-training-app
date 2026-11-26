import { afterEach, describe, expect, it, vi } from "vitest";
import CoachPreviewPage from "./page";

vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("NOT_FOUND"); } }));
vi.mock("./preview", () => ({ CoachPreview: () => null }));
afterEach(() => vi.unstubAllEnvs());

describe("Coach visual fixture access", () => {
  it("is unavailable on a deploy: production without the fixture flag", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("ENABLE_E2E_FIXTURES", "");
    await expect(CoachPreviewPage({ searchParams: Promise.resolve({}) })).rejects.toThrow("NOT_FOUND");
  });

  it("is available in development and in the CI browser run, and falls back to the first state for an unknown one", async () => {
    vi.stubEnv("NODE_ENV", "development");
    expect(await CoachPreviewPage({ searchParams: Promise.resolve({ state: "off" }) })).toMatchObject({ props: { scenario: "off" } });
    expect(await CoachPreviewPage({ searchParams: Promise.resolve({ state: "nonsense" }) })).toMatchObject({ props: { scenario: "ready" } });
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("ENABLE_E2E_FIXTURES", "1");
    expect(await CoachPreviewPage({ searchParams: Promise.resolve({}) })).toMatchObject({ props: { scenario: "ready" } });
  });
});
