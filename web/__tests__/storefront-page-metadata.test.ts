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
    JSON.stringify({ store: { id: "s1", name: "Koscent", location: "Ikeja", logo_url: logoUrl }, storefront: { id: "f1", slug: "koscent", name: "Koscent", locale: "fr" } }),
    { status: 200, headers: { "content-type": "application/json" } },
  ))));
});
afterEach(() => vi.unstubAllGlobals());

const brand = { params: Promise.resolve({ store_slug: "koscent" }) };
const branch = () => ({ params: Promise.resolve({ store_slug: "koscent", branch: "ikeja" }) });

const BASE = "https://dumosrx.com/s/koscent/";
const PAGES: [string, () => Promise<Metadata>, string][] = [
  ["home", () => home(brand), BASE],
  ["about", () => about(brand), `${BASE}about/`],
  ["catalog", () => catalog(brand), `${BASE}catalog/`],
  ["checkout", () => checkout(brand), `${BASE}checkout/`],
  ["faq", () => faq(brand), `${BASE}faq/`],
  ["locations", () => locations(brand), `${BASE}locations/`],
  ["order", () => order(brand), `${BASE}order/`],
  ["prescription", () => prescription(brand), `${BASE}prescription/`],
  ["track", () => track(brand), `${BASE}track/`],
  ["branch home", () => branchHome(branch()), `${BASE}ikeja/`],
  ["branch catalog", () => branchCatalog(branch()), `${BASE}ikeja/catalog/`],
  ["branch checkout", () => branchCheckout(branch()), `${BASE}ikeja/checkout/`],
  ["branch order", () => branchOrder(branch()), `${BASE}ikeja/order/`],
];
const NEUTRAL_SHARE_IMAGE = "https://dumosrx.com/storefront-og.png";
const ogOf = (meta: Metadata) => meta.openGraph as Record<string, unknown>;
const imagesOf = (meta: Metadata) => ogOf(meta).images as { url: string; width?: number; height?: number }[];

const titleOf = (meta: Metadata) => meta.title as { absolute?: string } | string | undefined;

describe.each(PAGES)("the %s storefront page metadata", (_, build, url) => {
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

  it("shares as the store: its own title, page address, store name, French locale and no DumosRx defaults", async () => {
    const meta = await build();
    const title = (meta.title as { absolute: string }).absolute;
    expect(ogOf(meta)).toMatchObject({ title, url, siteName: "Koscent", locale: "fr_FR", type: "website" });
    expect(meta.alternates?.canonical).toBe(url);
    expect(meta.twitter).toMatchObject({ title });
    expect(JSON.stringify([meta.openGraph, meta.twitter])).not.toMatch(/DumosRx|og-image\.jpg/);
    expect(meta.description).toContain("Koscent");
  });

  it("shares the store's logo when it is a fetchable https image", async () => {
    expect(imagesOf(await build())).toEqual([{ url: LOGO, alt: "Koscent" }]);
  });

  it("shares the neutral 1200x630 image when the logo is an inline data URI or missing, since crawlers cannot fetch those", async () => {
    for (const logo of ["data:image/png;base64,iVBORw0KGgo=", null, "http://insecure.example.test/logo.png"]) {
      logoUrl = logo;
      const meta = await build();
      expect(imagesOf(meta)).toEqual([{ url: NEUTRAL_SHARE_IMAGE, width: 1200, height: 630, alt: "Koscent" }]);
      expect(meta.twitter).toMatchObject({ card: "summary_large_image", images: [NEUTRAL_SHARE_IMAGE] });
    }
  });

  it("does not offer to install the store as the DumosRx web app", async () => {
    expect((await build()).manifest).toBeNull();
  });
});
