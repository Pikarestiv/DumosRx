import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const css = readFileSync(resolve(__dirname, "../app/globals.css"), "utf8");

function fontStack(name: string): string {
  const match = new RegExp(`--${name}:\\s*([^;]+);`).exec(css);
  if (!match) throw new Error(`--${name} is not declared in globals.css`);
  return match[1].trim();
}

describe("globals.css font stacks", () => {
  it("gives the monospace stack a generic monospace fallback without referencing itself", () => {
    const stack = fontStack("font-mono");
    expect(stack).not.toContain("var(--font-mono");
    expect(stack.split(",").map((family) => family.trim()).at(-1)).toBe("monospace");
  });
});
