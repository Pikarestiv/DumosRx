import type { Metadata } from "next";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { generateMetadata as home } from "@/app/s/[store_slug]/page";
import { generateMetadata as about } from "@/app/s/[store_slug]/about/page";
import { generateMetadata as catalog } from "@/app/s/[store_slug]/catalog/page";
import { generateMetadata as checkout } from "@/app/s/[store_slug]/checkout/page";
import { generateMetadata as faq } from "@/app/s/[store_slug]/faq/page";
import { generateMetadata as locations } from "@/app/s/[store_slug]/locations/page";
import { generateMetadata as order } from "@/app/s/[store_slug]/order/page";
import { generateMetadata as prescription } from "@/app/s/[store_slug]/prescription/page";
import { generateMetadata as track } from "@/app/s/[store_slug]/track/page";
import { generateMetadata as branchHome } from "@/app/s/[store_slug]/[branch]/page";
import { generateMetadata as branchCatalog } from "@/app/s/[store_slug]/[branch]/catalog/page";
import { generateMetadata as branchCheckout } from "@/app/s/[store_slug]/[branch]/checkout/page";
import { generateMetadata as branchOrder } from "@/app/s/[store_slug]/[branch]/order/page";

const LOGO = "https://cdn.example.test/koscent-logo.png";
let logoUrl: string | null = LOGO;

beforeEach(() => {
  logoUrl = LOGO;
  vi.stubGlobal("fetch", vi.fn(() => Promise.resolve(new Response(
    JSON.stringify({ store: { id: "s1", name: "Koscent", location: "Ikeja", logo_url: logoUrl }, storefront: { id: "f1", slug: "koscent", name: "Koscent" } }),
    { status: 200, headers: { "content-type": "application/json" } },
  ))));
});
afterEach(() => vi.unstubAllGlobals());

const brand = { params: Promise.resolve({ store_slug: "koscent" }) };
const branch = () => ({ params: Promise.resolve({ store_slug: "koscent", branch: "ikeja" }) });

const PAGES: [string, () => Promise<Metadata>][] = [
  ["home", () => home(brand)],
  ["about", () => about(brand)],
  ["catalog", () => catalog(brand)],
  ["checkout", () => checkout(brand)],
  ["faq", () => faq(brand)],
  ["locations", () => locations(brand)],
  ["order", () => order(brand)],
  ["prescription", () => prescription(brand)],
  ["track", () => track(brand)],
  ["branch home", () => branchHome(branch())],
  ["branch catalog", () => branchCatalog(branch())],
  ["branch checkout", () => branchCheckout(branch())],
  ["branch order", () => branchOrder(branch())],
];

const titleOf = (meta: Metadata) => meta.title as { absolute?: string } | string | undefined;

describe.each(PAGES)("the %s storefront page metadata", (_, build) => {
  it("uses an absolute title naming the store, so the root '| DumosRx' template never applies", async () => {
    const title = titleOf(await build());
    expect(typeof title).toBe("object");
    expect((title as { absolute: string }).absolute).toContain("Koscent");
    expect((title as { absolute: string }).absolute).not.toContain("DumosRx");
  });

  it("uses the store's logo as its tab and home screen icon", async () => {
    expect((await build()).icons).toEqual({ icon: LOGO, apple: LOGO });
  });

  it("falls back to a neutral icon, never the DumosRx favicon, when the store has no logo", async () => {
    logoUrl = null;
    const icons = JSON.stringify((await build()).icons);
    expect(icons).toContain("/storefront-icon.svg");
    expect(icons).not.toMatch(/favicon|apple-touch-icon/);
  });
});
