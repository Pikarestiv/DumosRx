import { afterEach, describe, expect, it, vi } from "vitest";


import { NO_BRANCH_PLACEHOLDER, getStorefrontBranchParams } from "@/lib/api/storefront-slugs";

const respondWith = (body: unknown) => vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } })));

describe("branch params for the static export", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("pairs each storefront with its branch slugs", async () => {
    respondWith({ slugs: ["nestpharmacy"], branches: { nestpharmacy: ["nest-agidi", "nest-amawbia"] } });

    expect(await getStorefrontBranchParams()).toEqual([
      { store_slug: "nestpharmacy", branch: "nest-agidi" },
      { store_slug: "nestpharmacy", branch: "nest-amawbia" },
    ]);
  });

  it("emits one placeholder when no storefront has two branches, because an export may not be empty", async () => {
    respondWith({ slugs: ["solo"], branches: {} });

    expect(await getStorefrontBranchParams()).toEqual([{ store_slug: NO_BRANCH_PLACEHOLDER, branch: NO_BRANCH_PLACEHOLDER }]);
  });

  it("copes with an older API that sends no branches", async () => {
    respondWith({ slugs: ["solo"] });

    expect(await getStorefrontBranchParams()).toEqual([{ store_slug: NO_BRANCH_PLACEHOLDER, branch: NO_BRANCH_PLACEHOLDER }]);
  });

  it("fails the build, rather than dropping every branch page, when the API keeps answering with HTML", async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn().mockImplementation(async () => new Response("<!DOCTYPE html>", { status: 200, headers: { "content-type": "text/html" } }));
    vi.stubGlobal("fetch", fetchMock);

    const result = getStorefrontBranchParams();
    const assertion = expect(result).rejects.toThrow(/non-JSON response \(text\/html\)/);
    await vi.runAllTimersAsync();
    await assertion;
    expect(fetchMock).toHaveBeenCalledTimes(3);
    vi.useRealTimers();
  });

  it("recovers when only the first attempt gets an HTML page", async () => {
    vi.useFakeTimers();
    const html = new Response("<!DOCTYPE html>", { status: 200, headers: { "content-type": "text/html" } });
    const json = new Response(JSON.stringify({ branches: { a: ["b"] } }), { status: 200, headers: { "content-type": "application/json" } });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(html).mockResolvedValueOnce(json));

    const result = getStorefrontBranchParams();
    await vi.runAllTimersAsync();

    expect(await result).toEqual([{ store_slug: "a", branch: "b" }]);
    vi.useRealTimers();
  });
});
