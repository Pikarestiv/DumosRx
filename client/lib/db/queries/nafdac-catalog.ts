import { apiClient } from "@/lib/api/client";
import { execute, query, transaction } from "@/lib/db/local-database";
import { STORAGE_KEYS } from "@/lib/storage-keys";

export interface NafdacCatalogItem {
  greenbook_product_id: number;
  product_name: string;
  normalized_name: string;
  registration_number: string;
  normalized_nrn: string;
  category: string | null;
  active_ingredients: string | null;
  strength: string | null;
  dosage_form: string | null;
  route: string | null;
  pack_size: string | null;
  manufacturer_name: string | null;
  applicant_name: string | null;
  marketing_category: string | null;
  atc_code: string | null;
  status: string | null;
  catalog_version: number;
}

const RESUME_CURSOR_KEY = `${STORAGE_KEYS.nafdacCatalogVersion}_cursor`;
const UPSERT_BATCH_SIZE = 50;
const MAX_SYNC_PAGES = 500;
const ROW_PLACEHOLDERS = "(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)";

export function normalizeNrn(raw?: string | null): string {
  const stripped = (raw ?? "")
    .trim()
    .replace(
      /^(?:NAFDAC\s*(?:REG(?:ISTRATION)?\.?\s*)?(?:NO\.?|NUMBER)?|REG(?:ISTRATION)?\.?\s*(?:NO\.?|NUMBER)|NRN)\s*[:#-]?\s*/i,
      "",
    );
  return stripped.replace(/[^A-Z0-9]/gi, "").toUpperCase();
}

export function normalizeNafdacName(raw?: string | null): string {
  return (raw ?? "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export async function upsertNafdacCatalogItems(
  items: NafdacCatalogItem[],
): Promise<void> {
  if (items.length === 0) return;

  await transaction(async () => {
    for (let offset = 0; offset < items.length; offset += UPSERT_BATCH_SIZE) {
      const batch = items.slice(offset, offset + UPSERT_BATCH_SIZE);
      const valuesSql = batch.map(() => ROW_PLACEHOLDERS).join(", ");
      const params: Array<string | number | null> = [];
      for (const item of batch) {
        params.push(
          item.greenbook_product_id,
          item.product_name,
          item.normalized_name,
          item.registration_number,
          item.normalized_nrn,
          item.category,
          item.active_ingredients,
          item.strength,
          item.dosage_form,
          item.route,
          item.pack_size,
          item.manufacturer_name,
          item.applicant_name,
          item.marketing_category,
          item.atc_code,
          item.status,
          item.catalog_version,
        );
      }

      await execute(
        `INSERT INTO nafdac_catalog (
          greenbook_product_id, product_name, normalized_name, registration_number,
          normalized_nrn, category, active_ingredients, strength, dosage_form,
          route, pack_size, manufacturer_name, applicant_name,
          marketing_category, atc_code, status, catalog_version
        ) VALUES ${valuesSql}
        ON CONFLICT(greenbook_product_id) DO UPDATE SET
          product_name = excluded.product_name,
          normalized_name = excluded.normalized_name,
          registration_number = excluded.registration_number,
          normalized_nrn = excluded.normalized_nrn,
          category = excluded.category,
          active_ingredients = excluded.active_ingredients,
          strength = excluded.strength,
          dosage_form = excluded.dosage_form,
          route = excluded.route,
          pack_size = excluded.pack_size,
          manufacturer_name = excluded.manufacturer_name,
          applicant_name = excluded.applicant_name,
          marketing_category = excluded.marketing_category,
          atc_code = excluded.atc_code,
          status = excluded.status,
          catalog_version = excluded.catalog_version`,
        params,
      );
    }
  });
}

function readLocalNafdacVersion(): number {
  if (typeof localStorage === "undefined") return 0;
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.nafdacCatalogVersion);
    const parsed = raw ? parseInt(raw, 10) : 0;
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  } catch {
    return 0;
  }
}

function writeLocalNafdacVersion(version: number): void {
  if (typeof localStorage === "undefined") return;
  try {
    if (version <= 0) {
      localStorage.removeItem(STORAGE_KEYS.nafdacCatalogVersion);
    } else {
      localStorage.setItem(STORAGE_KEYS.nafdacCatalogVersion, String(version));
    }
  } catch {}
}

interface ResumeCursor {
  since: number;
  snapshotVersion: number;
  afterId: number;
}

function readResumeCursor(): ResumeCursor | null {
  if (typeof localStorage === "undefined") return null;
  try {
    const raw = localStorage.getItem(RESUME_CURSOR_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ResumeCursor>;
    if (
      typeof parsed.since === "number" &&
      typeof parsed.snapshotVersion === "number" &&
      typeof parsed.afterId === "number" &&
      parsed.afterId > 0 &&
      parsed.snapshotVersion > 0
    ) {
      return {
        since: parsed.since,
        snapshotVersion: parsed.snapshotVersion,
        afterId: parsed.afterId,
      };
    }
    return null;
  } catch {
    return null;
  }
}

function writeResumeCursor(cursor: ResumeCursor | null): void {
  if (typeof localStorage === "undefined") return;
  try {
    if (!cursor) {
      localStorage.removeItem(RESUME_CURSOR_KEY);
    } else {
      localStorage.setItem(RESUME_CURSOR_KEY, JSON.stringify(cursor));
    }
  } catch {}
}

export function resetNafdacCatalogWatermark(): void {
  writeLocalNafdacVersion(0);
  writeResumeCursor(null);
}

async function resolveVerifiedLocalSince(): Promise<number> {
  const rows = await query<{ cnt: number; max_ver: number }>(
    `SELECT COUNT(*) AS cnt, COALESCE(MAX(catalog_version), 0) AS max_ver FROM nafdac_catalog`,
  );
  const count = Number(rows[0]?.cnt ?? 0);
  const sqlMax = Number(rows[0]?.max_ver ?? 0);
  if (count === 0 || sqlMax <= 0) {
    resetNafdacCatalogWatermark();
    return 0;
  }
  const stored = readLocalNafdacVersion();
  if (stored <= 0) return 0;
  return Math.min(stored, sqlMax);
}

export async function hasLocalPharmacyStore(): Promise<boolean> {
  const rows = await query<{ ok: number }>(
    `SELECT 1 AS ok FROM stores WHERE store_type = 'pharmacy' AND _deleted = 0 LIMIT 1`,
  );
  return rows.length > 0;
}

let inFlightCatalogSync: Promise<{ synced: number; version: number }> | null = null;

export async function syncNafdacCatalogFromServer(): Promise<{
  synced: number;
  version: number;
}> {
  if (inFlightCatalogSync) return inFlightCatalogSync;
  inFlightCatalogSync = runNafdacCatalogSync().finally(() => {
    inFlightCatalogSync = null;
  });
  return inFlightCatalogSync;
}

async function runNafdacCatalogSync(): Promise<{
  synced: number;
  version: number;
}> {
  let since = await resolveVerifiedLocalSince();
  const resume = readResumeCursor();
  let afterId = resume && resume.since === since ? resume.afterId : 0;
  let pinnedVersion = resume && resume.since === since ? resume.snapshotVersion : 0;
  let synced = 0;
  let completed = false;
  let didReset = false;

  for (let page = 0; page < MAX_SYNC_PAGES; page++) {
    const res = await apiClient.getNafdacCatalogPage({
      since: since > 0 ? since : undefined,
      afterId: afterId > 0 ? afterId : undefined,
      perPage: 1000,
      snapshotVersion: pinnedVersion > 0 ? pinnedVersion : undefined,
    });

    if (!didReset && (res.reset === true || (since > 0 && res.version < since))) {
      didReset = true;
      await execute(`DELETE FROM nafdac_catalog`);
      resetNafdacCatalogWatermark();
      if (res.reset === true) {
        since = 0;
        pinnedVersion = res.version;
      } else {
        since = 0;
        afterId = 0;
        pinnedVersion = 0;
        continue;
      }
    }

    if (pinnedVersion === 0) {
      pinnedVersion = res.version;
    }

    if (res.items.length > 0) {
      await upsertNafdacCatalogItems(res.items);
      synced += res.items.length;
    }

    if (!res.has_more || !res.next_after_id) {
      completed = true;
      break;
    }

    afterId = res.next_after_id;
    writeResumeCursor({ since, snapshotVersion: pinnedVersion, afterId });
    await new Promise((resolve) => setTimeout(resolve, 0));
  }

  if (completed) {
    writeResumeCursor(null);
    writeLocalNafdacVersion(pinnedVersion);
  }

  return { synced, version: pinnedVersion };
}

export async function hasNafdacCatalogData(): Promise<boolean> {
  const rows = await query<{ greenbook_product_id: number }>(
    `SELECT greenbook_product_id FROM nafdac_catalog LIMIT 1`,
  );
  return rows.length > 0;
}

const STATUS_ORDER_SQL = `CASE WHEN status = 'Active' THEN 0 WHEN status = 'Ongoing Renewal' THEN 1 ELSE 2 END`;

export async function lookupNafdacByNrn(
  rawNrn: string,
  limit = 10,
): Promise<NafdacCatalogItem[]> {
  const nrn = normalizeNrn(rawNrn);
  if (nrn.length < 3 || !/\d/.test(nrn)) return [];

  const exact = await query<NafdacCatalogItem>(
    `SELECT * FROM nafdac_catalog WHERE normalized_nrn = ? ORDER BY ${STATUS_ORDER_SQL}, product_name ASC LIMIT ?`,
    [nrn, limit],
  );
  if (exact.length > 0 || nrn.length < 4) return exact;

  return query<NafdacCatalogItem>(
    `SELECT * FROM nafdac_catalog WHERE normalized_nrn LIKE ? ORDER BY ${STATUS_ORDER_SQL}, product_name ASC LIMIT ?`,
    [`${nrn}%`, limit],
  );
}

export async function searchNafdacCatalog(
  term: string,
  limit = 15,
): Promise<NafdacCatalogItem[]> {
  const nrn = normalizeNrn(term);
  const name = normalizeNafdacName(term);
  if (!name && nrn.length < 3) return [];

  if (nrn.length >= 4 && /\d/.test(nrn)) {
    const nrnMatches = await lookupNafdacByNrn(nrn, limit);
    if (nrnMatches.length > 0) return nrnMatches;
  }

  if (name.length < 2) return [];
  return query<NafdacCatalogItem>(
    `SELECT * FROM nafdac_catalog
     WHERE normalized_name LIKE ? OR normalized_nrn LIKE ?
     ORDER BY ${STATUS_ORDER_SQL}, CASE WHEN category = 'Drugs' THEN 0 ELSE 1 END, product_name ASC
     LIMIT ?`,
    [`%${name}%`, `${nrn || name.toUpperCase()}%`, limit],
  );
}
