import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const PROD_API = "https://api.dumosrx.com/api/v1";
const DEV_API = "https://api.dev.dumosrx.com/api/v1";

async function mismatchFor({ buildAppUrl, override, api }: { buildAppUrl?: string; override?: string; api: string }) {
  vi.resetModules();
  if (buildAppUrl) vi.stubEnv("NEXT_PUBLIC_APP_URL", buildAppUrl);
  if (override) localStorage.setItem("dumos_app_url", override);
  const { setBaseURL } = await import("@/lib/api/base-client");
  setBaseURL(api);
  const { appUrlEnvironmentMismatch } = await import("@/lib/app-url-environment");
  return appUrlEnvironmentMismatch();
}

describe("appUrlEnvironmentMismatch", () => {
  beforeEach(() => localStorage.clear());
  afterEach(() => vi.unstubAllEnvs());

  it("does not warn on the dev API when the build default is already the dev app", async () => {
    expect(await mismatchFor({ buildAppUrl: "https://app.dev.dumosrx.com", api: DEV_API })).toBeNull();
  });

  it("does not warn on the dev API when the App URL override names the dev app", async () => {
    expect(await mismatchFor({ override: "https://app.dev.dumosrx.com", api: DEV_API })).toBeNull();
  });

  it("warns on the dev API when the app link resolves to production", async () => {
    expect(await mismatchFor({ api: DEV_API })).toEqual({
      apiEnv: "Staging / Dev Server",
      appUrl: "https://app.dumosrx.com",
    });
  });

  it("warns on the dev API when the override explicitly names production", async () => {
    const result = await mismatchFor({
      buildAppUrl: "https://app.dev.dumosrx.com",
      override: "https://app.dumosrx.com",
      api: DEV_API,
    });

    expect(result?.appUrl).toBe("https://app.dumosrx.com");
  });

  it("never warns on the production API", async () => {
    expect(await mismatchFor({ api: PROD_API })).toBeNull();
  });
});
