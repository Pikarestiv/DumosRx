import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const clientCss = readFileSync(join(__dirname, "../app/globals.css"), "utf8");
const webCss = readFileSync(join(__dirname, "../../web/app/globals.css"), "utf8");

const scrollbarBlock = (css: string) => css.slice(css.indexOf("/* .touch-hide-scrollbar"), css.indexOf("@layer utilities {\n  .stable-scrollbar {"));

describe("native scrollbars (DEC-017)", () => {
  it("styles every scroller thin with a theme colour, and nothing more", () => {
    expect(clientCss).toMatch(/\*\s*\{\s*scrollbar-width: thin;\s*scrollbar-color: color-mix\(in srgb, var\(--muted-foreground\)/);
    expect(clientCss).toMatch(/::-webkit-scrollbar \{\s*width: 8px;\s*height: 8px;\s*\}/);
  });

  it("only hides a scrollbar on touch screens", () => {
    for (const css of [clientCss, webCss]) {
      const hides = [...css.matchAll(/scrollbar-width: none|::-webkit-scrollbar \{\s*display: none/g)];
      expect(hides.length).toBe(2);
      for (const hide of hides) {
        const before = css.slice(0, hide.index);
        expect(before.lastIndexOf("@media (pointer: coarse)")).toBeGreaterThan(before.lastIndexOf("}\n}"));
      }
    }
  });

  it("keeps no thumb painted in --primary and no hover-only scrollbar", () => {
    for (const css of [clientCss, webCss]) {
      expect(css).not.toMatch(/scrollbar-thumb[^}]*var\(--primary\)/);
      expect(css).not.toContain("hover-scrollbar");
    }
  });

  it("keeps the client and web copies identical", () => {
    expect(scrollbarBlock(webCss)).toBe(scrollbarBlock(clientCss));
  });
});
