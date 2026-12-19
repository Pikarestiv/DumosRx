// Runs after `next build` (see package.json's "postbuild" script) against the static export in `out/`.
// Rationale: docs/CLIENT_COMMENTS.md#block-scripts-generate-precache-manifest-ts-L1
import { execSync } from "child_process";
import { createHash } from "crypto";
import { readdirSync, readFileSync, statSync, writeFileSync } from "fs";
import { join, relative, sep } from "path";

const OUT_DIR = join(__dirname, "..", "out");
const MANIFEST_PATH = join(OUT_DIR, "precache-manifest.json");
const VERSION_PATH = join(OUT_DIR, "version.json");
const SW_PATH = join(OUT_DIR, "sw.js");
const EXCLUDED_ROOT_FILES = new Set([".htaccess", "precache-manifest.json", "version.json"]);

function walk(dir: string, urls: string[]): void {
  for (const entry of readdirSync(dir)) {
    const fullPath = join(dir, entry);
    const stat = statSync(fullPath);
    if (stat.isDirectory()) {
      walk(fullPath, urls);
      continue;
    }
    const rel = relative(OUT_DIR, fullPath).split(sep).join("/");
    if (!rel.includes("/") && EXCLUDED_ROOT_FILES.has(rel)) continue;
    if (rel.endsWith(".ts")) continue;
    urls.push(`/${rel}`);
  }
}

function main() {
  const urls: string[] = [];
  try {
    walk(OUT_DIR, urls);
  } catch (err) {
    // No `out/` yet (e.g. a non-export dev flow calling this directly) -
    // fail soft rather than breaking the build, since the SW's runtime
    // caching still works without a manifest, just not on a cold first
    // launch.
    console.warn(
      `[precache-manifest] Skipped: couldn't read ${OUT_DIR} (${(err as Error).message})`,
    );
    return;
  }

  // Also include every page's un-suffixed route form (e.g.
  // Rationale: docs/CLIENT_COMMENTS.md#line-scripts-generate-precache-manifest-ts-L61
  const routeUrls = urls
    .filter((url) => url.endsWith(".html"))
    .map((url) => (url === "/index.html" ? "/" : url.slice(0, -".html".length)));
  for (const routeUrl of routeUrls) {
    if (!urls.includes(routeUrl)) urls.push(routeUrl);
  }

  writeFileSync(MANIFEST_PATH, JSON.stringify(urls));
  console.log(`[precache-manifest] Wrote ${urls.length} URLs to ${MANIFEST_PATH}`);

  stampCacheVersion(urls);
  generateVersionManifest();
}

function resolveBuildSha(): string {
  const envSha = (process.env.NEXT_PUBLIC_BUILD_SHA || "").trim();
  if (envSha) return envSha.slice(0, 8);
  try {
    return execSync("git rev-parse --short HEAD", { stdio: ["ignore", "pipe", "ignore"] })
      .toString()
      .trim()
      .slice(0, 8);
  } catch {
    return "local";
  }
}

function generateVersionManifest(): void {
  try {
    const pkg = JSON.parse(readFileSync(join(__dirname, "..", "package.json"), "utf8"));
    const appVersion = pkg.version || "0.0.0";
    const buildSha = resolveBuildSha();

    const payload = {
      app_version: appVersion,
      build_sha: buildSha,
      built_at: new Date().toISOString(),
    };

    writeFileSync(VERSION_PATH, JSON.stringify(payload, null, 2) + "\n");
    console.log(`[version-manifest] Wrote ${VERSION_PATH} (app_version: ${appVersion}, build_sha: ${buildSha})`);
  } catch (err) {
    console.warn(`[version-manifest] Skipped version.json: ${(err as Error).message}`);
  }
}

/**
 * sw.js's CACHE_VERSION is a hardcoded literal in the source file
 * (client/public/sw.js) that's only meant to change when the caching
 * STRATEGY changes, not on every deploy - so a browser only re-checks this
 * file's bytes (and therefore only runs install()/activate()'s cache prune)
 * when that literal changes. Left alone, an ordinary deploy that only
 * changes app code never bumps it, so activate()'s prune - the thing that's
 * supposed to bound the precache's size across deploys - never runs, and
 * every deploy's newly hashed /_next chunks pile up in the same cache
 * forever (the exact unbounded-growth risk activate()'s own comment warns
 * about: exceeding an iOS per-origin quota evicts the WHOLE origin,
 * including the local SQLite database's IndexedDB persistence).
 *
 * Fixed by rewriting the EXPORTED copy's CACHE_VERSION (never the source
 * file) to include a hash of this build's own file list + sizes: stable for
 * an unchanged build, different for any build whose output actually
 * changed, which is exactly the condition that should trigger a fresh
 * install()/activate() cycle.
 */
function stampCacheVersion(urls: string[]): void {
  let swSource: string;
  try {
    swSource = readFileSync(SW_PATH, "utf8");
  } catch (err) {
    console.warn(`[precache-manifest] Skipped sw.js version stamp: couldn't read ${SW_PATH} (${(err as Error).message})`);
    return;
  }

  // `urls` includes the extensionless route aliases added above (e.g.
  // Rationale: docs/CLIENT_COMMENTS.md#line-scripts-generate-precache-manifest-ts-L109
  const fingerprint = urls
    .slice()
    .sort()
    .map((url) => {
      try {
        return `${url}:${statSync(join(OUT_DIR, url === "/" ? "index.html" : url)).size}`;
      } catch {
        return null;
      }
    })
    .filter((entry): entry is string => entry !== null)
    .join("\n");
  const buildId = createHash("sha256").update(fingerprint).digest("hex").slice(0, 12);

  const versionPattern = /const CACHE_VERSION = "[^"]*";/;
  if (!versionPattern.test(swSource)) {
    console.warn("[precache-manifest] Skipped sw.js version stamp: CACHE_VERSION literal not found");
    return;
  }
  const stamped = swSource.replace(versionPattern, `const CACHE_VERSION = "dumosrx-${buildId}";`);
  writeFileSync(SW_PATH, stamped);
  console.log(`[precache-manifest] Stamped sw.js CACHE_VERSION = dumosrx-${buildId}`);
}

main();
