import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import { RESERVED_SUBDOMAINS } from "@/lib/storefront-host";

const HTACCESS = readFileSync(resolve(__dirname, "../public/.htaccess"), "utf8");
const FILES = new Set(["/favicon.ico", "/sw.js", "/storefront-icon.svg", "/_next/static/app.js"]);

interface Cond { variable: string; pattern: string }
interface Rule { conds: Cond[]; pattern: RegExp; target: string; redirect: boolean }
type Outcome = { redirect: string } | { serve: string };

function parseRules(text: string): Rule[] {
  const rules: Rule[] = [];
  let conds: Cond[] = [];
  for (const line of text.split("\n").map((l) => l.trim())) {
    const [directive, first, second, flags = ""] = line.split(/\s+/);
    if (directive === "RewriteCond") conds.push({ variable: first, pattern: second });
    if (directive === "RewriteRule") {
      rules.push({ conds, pattern: new RegExp(first), target: second, redirect: flags.includes("R=") });
      conds = [];
    }
  }
  return rules;
}

const RULES = parseRules(HTACCESS);

function matchCond(cond: Cond, vars: Record<string, string>): RegExpExecArray | true | null {
  const value = vars[cond.variable];
  if (cond.pattern === "!-f") return FILES.has(value) ? null : true;
  if (cond.pattern.startsWith("!")) return new RegExp(cond.pattern.slice(1)).test(value) ? null : true;
  return new RegExp(cond.pattern).exec(value);
}

function request(host: string, uri: string): Outcome {
  for (let hops = 0; hops < 10; hops++) {
    const vars: Record<string, string> = { "%{HTTP_HOST}": host, "%{REQUEST_URI}": uri, "%{REQUEST_FILENAME}": uri };
    const applied = RULES.some((rule) => {
      const ruleMatch = rule.pattern.exec(uri.slice(1));
      if (!ruleMatch) return false;
      let captures: string[] = [];
      for (const cond of rule.conds) {
        const result = matchCond(cond, vars);
        if (!result) return false;
        if (result !== true) captures = [...result];
      }
      const target = rule.target
        .replace(/\$(\d)/g, (_, n) => ruleMatch[Number(n)] ?? "")
        .replace(/%(\d)/g, (_, n) => captures[Number(n)] ?? "");
      if (rule.redirect) throw { redirect: target };
      uri = target;
      return true;
    });
    if (!applied) return { serve: uri };
  }
  throw new Error(`rewrite loop for ${host}${uri}`);
}

function resolveRequest(host: string, uri: string): Outcome {
  try {
    return request(host, uri);
  } catch (outcome) {
    return outcome as Outcome;
  }
}

describe("web .htaccess store subdomain rules (an emulation of the rule text, not real Apache)", () => {
  it("keeps the live Options -Indexes as its first line", () => {
    expect(HTACCESS.split("\n")[0]).toBe("Options -Indexes");
  });

  it("does not ship a force-HTTPS redirect while the wildcard has no certificate", () => {
    expect(HTACCESS).not.toMatch(/%\{HTTPS\}|https:\/\//);
  });

  it("serves a store subdomain's pages from its /s/ folder without changing the address", () => {
    expect(resolveRequest("koscent.dumosrx.com", "/")).toEqual({ serve: "/s/koscent/" });
    expect(resolveRequest("koscent.dumosrx.com", "/catalog/")).toEqual({ serve: "/s/koscent/catalog/" });
    expect(resolveRequest("koscent.dumosrx.com", "/ikeja/catalog/")).toEqual({ serve: "/s/koscent/ikeja/catalog/" });
    expect(resolveRequest("koscent.dumosrx.com", "/catalog/index.txt")).toEqual({ serve: "/s/koscent/catalog/index.txt" });
    expect(resolveRequest("my-store-2.dumosrx.com", "/checkout/")).toEqual({ serve: "/s/my-store-2/checkout/" });
  });

  it("adds the trailing slash a page folder needs, on the same host", () => {
    expect(resolveRequest("koscent.dumosrx.com", "/catalog")).toEqual({ redirect: "/catalog/" });
    expect(resolveRequest("koscent.dumosrx.com", "/ikeja/order")).toEqual({ redirect: "/ikeja/order/" });
  });

  it("passes /s/, /_next/, fonts, images and existing files straight through", () => {
    for (const uri of ["/s/koscent/catalog/", "/_next/static/app.js", "/store-fonts/a.woff2", "/images/logo.png", "/favicon.ico", "/sw.js", "/storefront-icon.svg"]) {
      expect(resolveRequest("koscent.dumosrx.com", uri)).toEqual({ serve: uri });
    }
  });

  it("never touches the apex, www, a reserved subdomain, a two-level host, an uppercase host or a lookalike", () => {
    const untouched = [
      "dumosrx.com",
      ...RESERVED_SUBDOMAINS.map((label) => `${label}.dumosrx.com`),
      "api.dev.dumosrx.com",
      "app.dev.dumosrx.com",
      "api.care.dumosrx.com",
      "report.care.dumosrx.com",
      "koscent.dev.dumosrx.com",
      "KOSCENT.DUMOSRX.COM",
      "koscent.dumosrx.com.evil.com",
    ];
    for (const host of untouched) {
      expect(resolveRequest(host, "/"), host).toEqual({ serve: "/" });
      expect(resolveRequest(host, "/catalog"), host).toEqual({ serve: "/catalog" });
    }
  });

  it("excludes exactly the web's reserved subdomain list in every host condition", () => {
    const lists = [...HTACCESS.matchAll(/\(\?!\(\?:([a-z|]+)\)\\\.\)/g)].map((m) => m[1].split("|").sort());
    expect(lists).toHaveLength(2);
    for (const list of lists) expect(list).toEqual([...RESERVED_SUBDOMAINS].sort());
  });
});

describe("verify-storefront-output requires out/.htaccess", () => {
  const dirs: string[] = [];
  afterEach(() => dirs.splice(0).forEach((dir) => rmSync(dir, { recursive: true, force: true })));

  const runIn = (withHtaccess: boolean) => {
    const dir = mkdtempSync(join(tmpdir(), "verify-out-"));
    dirs.push(dir);
    mkdirSync(join(dir, "out"));
    if (withHtaccess) writeFileSync(join(dir, "out", ".htaccess"), "Options -Indexes\n");
    const script = resolve(__dirname, "../scripts/verify-storefront-output.mjs");
    try {
      execFileSync(process.execPath, [script], { cwd: dir, env: { ...process.env, STOREFRONT_ALLOW_EMPTY: "1" }, stdio: "pipe" });
      return 0;
    } catch (error) {
      return (error as { status: number }).status;
    }
  };

  it("fails the deploy when the build lost .htaccess and passes when it is there", () => {
    expect(runIn(false)).toBe(1);
    expect(runIn(true)).toBe(0);
  });
});
