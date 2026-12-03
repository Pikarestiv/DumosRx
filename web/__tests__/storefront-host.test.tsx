/**
 * @vitest-environment-options {"url": "https://koscent.dumosrx.com/"}
 */
import { render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

const { nav, replace } = vi.hoisted(() => ({ nav: { pathname: "/" }, replace: vi.fn() }));
vi.mock("next/navigation", () => ({ usePathname: () => nav.pathname, useRouter: () => ({ replace }) }));

import { BranchCanonicalizer } from "@/components/storefront/branch-canonicalizer";
import { SubdomainUrlCleaner } from "@/components/storefront/subdomain-url-cleaner";
import { storeSubdomainLabel, toHostPath, toStorefrontPathname } from "@/lib/storefront-host";
import { scopeFromPathname } from "@/lib/storefront-scope";

describe("store subdomain paths", () => {
  it("recognises only single-label, non-reserved dumosrx.com hosts", () => {
    expect(storeSubdomainLabel("koscent.dumosrx.com")).toBe("koscent");
    for (const host of ["dumosrx.com", "www.dumosrx.com", "dev.dumosrx.com", "api.dev.dumosrx.com", "koscent.dumosrx.com.evil.com", "localhost", "", null]) {
      expect(storeSubdomainLabel(host)).toBeNull();
    }
  });

  it("reads a clean subdomain pathname as the /s/ path the static page was built for, so the branch cart scope survives", () => {
    expect(scopeFromPathname(toStorefrontPathname("/ikeja/catalog/", "koscent.dumosrx.com"))).toBe("koscent/ikeja");
    expect(scopeFromPathname(toStorefrontPathname("/", "koscent.dumosrx.com"))).toBe("koscent");
    expect(toStorefrontPathname("/s/koscent/catalog/", "koscent.dumosrx.com")).toBe("/s/koscent/catalog/");
  });

  it("leaves pathnames alone off a store subdomain, which is also what the static render sees", () => {
    expect(toStorefrontPathname("/s/koscent/catalog/", "")).toBe("/s/koscent/catalog/");
    expect(toStorefrontPathname("/catalog/", "dumosrx.com")).toBe("/catalog/");
  });

  it("drops only the subdomain's own /s/ prefix", () => {
    expect(toHostPath("/s/koscent/ikeja/catalog/", "koscent.dumosrx.com")).toBe("/ikeja/catalog/");
    expect(toHostPath("/s/koscent", "koscent.dumosrx.com")).toBe("/");
    expect(toHostPath("/s/koscent-two/", "koscent.dumosrx.com")).toBe("/s/koscent-two/");
    expect(toHostPath("/s/other/", "koscent.dumosrx.com")).toBe("/s/other/");
    expect(toHostPath("/s/koscent/", "dumosrx.com")).toBe("/s/koscent/");
  });
});

describe("SubdomainUrlCleaner", () => {
  afterEach(() => window.history.replaceState(null, "", "/"));

  it("strips the store's own /s/ prefix from the address bar after a navigation, keeping query and hash", () => {
    window.history.replaceState(null, "", "/s/koscent/ikeja/catalog/?q=panadol#top");
    nav.pathname = "/s/koscent/ikeja/catalog/";
    render(<SubdomainUrlCleaner />);

    expect(window.location.href).toBe("https://koscent.dumosrx.com/ikeja/catalog/?q=panadol#top");
  });

  it("leaves an already clean address alone", () => {
    window.history.replaceState(null, "", "/catalog/");
    nav.pathname = "/catalog/";
    render(<SubdomainUrlCleaner />);

    expect(window.location.href).toBe("https://koscent.dumosrx.com/catalog/");
  });
});

describe("BranchCanonicalizer on a store subdomain", () => {
  it("still sends a clean brand-level address of a multi-branch store to its main branch", () => {
    window.history.replaceState(null, "", "/catalog/");
    nav.pathname = "/catalog/";
    const branches = [
      { id: "1", name: "Ikeja", slug: "ikeja", is_primary: true },
      { id: "2", name: "Lekki", slug: "lekki", is_primary: false },
    ];
    render(<BranchCanonicalizer storeSlug="koscent" branches={branches} />);

    expect(replace).toHaveBeenCalledWith("/s/koscent/ikeja/catalog/");
  });
});
