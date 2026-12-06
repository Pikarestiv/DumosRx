import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const OUT = resolve(__dirname, "../out/s/demo");
const built = existsSync(resolve(OUT, "index.html"));
const LOGO_IMAGE = process.env.STOREFRONT_DEMO_LOGO_IMAGE_URL;

const headOf = (page: string) => {
  const html = readFileSync(resolve(OUT, page, "index.html"), "utf8");
  return html.slice(0, html.indexOf("</head>"));
};
const meta = (head: string, key: string) =>
  new RegExp(`<meta (?:property|name)="${key}" content="([^"]*)"`).exec(head)?.[1];

describe.skipIf(!built)("share tags in the built demo storefront HTML (run after STOREFRONT_ALLOW_EMPTY=1 next build, with the same STOREFRONT_DEMO_LOGO_IMAGE_URL)", () => {
  it.each(["", "catalog", "about", "faq", "locations", "track", "prescription", "checkout", "order"])(
    "/s/demo/%s carries the store's share tags in the static <head>, with no DumosRx defaults or manifest",
    (page) => {
      const head = headOf(page);
      const url = `https://dumosrx.com/s/demo/${page ? `${page}/` : ""}`;

      expect(meta(head, "og:title")).toContain("Demo Pharmacy");
      expect(head.indexOf('property="og:title"')).toBeLessThan(10_000);
      expect(meta(head, "og:site_name")).toBe("Demo Pharmacy");
      expect(meta(head, "og:url")).toBe(url);
      expect(head).toContain(`<link rel="canonical" href="${url}"/>`);
      expect(meta(head, "og:image")).toBe(LOGO_IMAGE ?? "https://dumosrx.com/storefront-og.png");
      expect(meta(head, "twitter:image")).toBe(LOGO_IMAGE ?? "https://dumosrx.com/storefront-og.png");
      expect(meta(head, "twitter:card")).toBe(LOGO_IMAGE ? "summary" : "summary_large_image");
      expect(head).toContain(`<link rel="icon" href="${LOGO_IMAGE ?? "/storefront-icon.svg"}"/>`);
      expect(head).toContain(`<link rel="apple-touch-icon" href="${LOGO_IMAGE ?? "/storefront-icon.svg"}"/>`);
      expect(meta(head, "description")).toContain("Demo Pharmacy");
      expect(head).not.toMatch(/rel="manifest"|og-image\.jpg|web-app-manifest-512x512\.png|content="DumosRx|@dumosrx/);
    },
  );
});
