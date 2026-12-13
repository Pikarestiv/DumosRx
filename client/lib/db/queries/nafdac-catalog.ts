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

export function normalizeNrn(raw?: string | null): string {
  const stripped = (raw ?? "")
    .trim()
    .replace(/^(?:NRN|NAFDAC)\s*[:#-]?\s*/i, "");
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
    for (const item of items) {
      await execute(
        `INSERT INTO nafdac_catalog (
          greenbook_product_id, product_name, normalized_name, registration_number,
          normalized_nrn, category, active_ingredients, strength, dosage_form,
          route, pack_size, manufacturer_name, applicant_name,
          marketing_category, atc_code, status, catalog_version
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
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
        [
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
        ],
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
  if (typeof localStorage === "undefined" || version <= 0) return;
  try {
    localStorage.setItem(STORAGE_KEYS.nafdacCatalogVersion, String(version));
  } catch {}
}

export async function syncNafdacCatalogFromServer(): Promise<{
  synced: number;
  version: number;
}> {
  const since = readLocalNafdacVersion();
  let afterId = 0;
  let synced = 0;
  let serverVersion = since;

  for (let page = 0; page < 50; page++) {
    const res = await apiClient.getNafdacCatalogPage({
      since: since > 0 ? since : undefined,
      afterId: afterId > 0 ? afterId : undefined,
      perPage: 1000,
    });
    serverVersion = res.version;
    if (res.items.length > 0) {
      await upsertNafdacCatalogItems(res.items);
      synced += res.items.length;
    }
    if (!res.has_more || !res.next_after_id) break;
    afterId = res.next_after_id;
  }

  if (serverVersion > since) {
    writeLocalNafdacVersion(serverVersion);
  }
  return { synced, version: serverVersion };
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
  if (nrn.length < 3) return [];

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
