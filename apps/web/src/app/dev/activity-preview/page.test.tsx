import { afterEach, describe, expect, it, vi } from "vitest";
import ActivityPreviewPage from "./page";

vi.mock("next/navigation", () => ({ notFound: () => { throw new Error("NOT_FOUND"); } }));
vi.mock("./preview", () => ({ ActivityPreview: () => null }));
afterEach(() => vi.unstubAllEnvs());

describe("Activity details visual fixture access", () => {
  it("is unavailable in production even with the CI fixture flag", async () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("ENABLE_E2E_FIXTURES", "1");
    await expect(ActivityPreviewPage({ searchParams: Promise.resolve({}) })).rejects.toThrow("NOT_FOUND");
  });
  it("renders only in development, the sport asked for and the settings control on request", async () => {
    vi.stubEnv("NODE_ENV", "development");
    expect(await ActivityPreviewPage({ searchParams: Promise.resolve({ sport: "swim" }) }))
      .toMatchObject({ props: { view: { title: "Swim" }, settings: false } });
    expect(await ActivityPreviewPage({ searchParams: Promise.resolve({}) }))
      .toMatchObject({ props: { view: { title: "Run" } } });
    expect(await ActivityPreviewPage({ searchParams: Promise.resolve({ view: "settings" }) }))
      .toMatchObject({ props: { settings: true } });
  });
});
