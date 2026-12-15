import { getActiveStoreId, query } from "@/lib/db/core";
import {
  BARCODE_LOOKUP_ENDPOINTS,
  BARCODE_LOOKUP_TIMEOUT_MS,
} from "@/lib/constants/barcode-lookup";
import { parseGs1Barcode } from "./gs1-parser";

export interface BarcodePrefillMetadata {
  barcode: string;
  name?: string;
  genericName?: string;
  manufacturer?: string;
  strength?: string;
  dosageForm?: string;
  category?: string;
  source: "local_catalog" | "open_registry";
}

interface OpenFactsResponse {
  status?: number;
  product?: {
    product_name?: string;
    product_name_en?: string;
    generic_name?: string;
    generic_name_en?: string;
    brands?: string;
    quantity?: string;
    categories?: string;
  };
}

function cleanText(val?: string | null, maxLen = 120): string | undefined {
  const trimmed = (val ?? "").trim();
  if (!trimmed || trimmed.length > maxLen) return undefined;
  return trimmed;
}

function extractFirstItem(csv?: string | null, maxLen = 80): string | undefined {
  if (!csv) return undefined;
  const first = csv
    .split(",")
    .map((part) => part.replace(/^[a-z]{2}:/i, "").trim())
    .find(Boolean);
  return cleanText(first, maxLen);
}

async function lookupInLocalSqliteCatalog(
  candidates: string[],
): Promise<BarcodePrefillMetadata | null> {
  if (candidates.length === 0) return null;
  try {
    const activeStoreId = getActiveStoreId();
    const placeholders = candidates.map(() => "?").join(",");
    const storeClause = activeStoreId
      ? " AND p.store_id IS NOT NULL AND p.store_id != ?"
      : "";
    const params = activeStoreId
      ? [...candidates.map((c) => c.toLowerCase()), activeStoreId]
      : candidates.map((c) => c.toLowerCase());
    const rows = await query<{
      barcode: string;
      name: string;
      generic_name: string | null;
      manufacturer: string | null;
      strength: string | null;
      dosage_form: string | null;
      category_name: string | null;
    }>(
      `SELECT p.barcode, p.name, p.generic_name, p.manufacturer, p.strength, p.dosage_form,
              COALESCE(c.name, p.category_id) AS category_name
       FROM products p
       LEFT JOIN categories c ON p.category_id = c.id
       WHERE p._deleted = 0 AND lower(trim(p.barcode)) IN (${placeholders})${storeClause}
       ORDER BY p.updated_at DESC
       LIMIT 1`,
      params,
    );
    const match = rows[0];
    if (!match?.name) return null;
    return {
      barcode: match.barcode || candidates[0],
      name: cleanText(match.name),
      genericName: cleanText(match.generic_name),
      manufacturer: cleanText(match.manufacturer, 80),
      strength: cleanText(match.strength, 40),
      dosageForm: cleanText(match.dosage_form, 40),
      category: cleanText(match.category_name, 60),
      source: "local_catalog",
    };
  } catch {
    return null;
  }
}

async function fetchOpenFactsEndpoint(
  baseUrl: string,
  code: string,
  signal: AbortSignal,
): Promise<BarcodePrefillMetadata | null> {
  try {
    const url = `${baseUrl}/${encodeURIComponent(code)}.json?fields=product_name,product_name_en,generic_name,generic_name_en,brands,quantity,categories`;
    const res = await fetch(url, {
      method: "GET",
      headers: { Accept: "application/json" },
      signal,
    });
    if (!res.ok) return null;
    const json = (await res.json()) as OpenFactsResponse;
    if (json.status !== 1 || !json.product) return null;

    const p = json.product;
    const name = cleanText(p.product_name_en) ?? cleanText(p.product_name);
    const genericName =
      cleanText(p.generic_name_en) ?? cleanText(p.generic_name);
    const manufacturer = extractFirstItem(p.brands, 80);
    const strength = cleanText(p.quantity, 32);
    const category = extractFirstItem(p.categories, 60);

    if (!name && !manufacturer && !strength && !category) {
      return null;
    }

    return {
      barcode: code,
      name,
      genericName,
      manufacturer,
      strength,
      category,
      source: "open_registry",
    };
  } catch {
    return null;
  }
}

export async function lookupLocalBarcodeMetadata(
  rawBarcode: string,
): Promise<BarcodePrefillMetadata | null> {
  const trimmed = rawBarcode.trim();
  if (!trimmed) return null;
  const gs1 = parseGs1Barcode(trimmed);
  const primaryCode = gs1?.ean13 ?? gs1?.gtin ?? trimmed;
  const candidates = Array.from(
    new Set([primaryCode, gs1?.gtin, gs1?.ean13].filter((v): v is string => Boolean(v))),
  );
  return lookupInLocalSqliteCatalog(candidates);
}

export async function lookupBarcodeMetadata(
  rawBarcode: string,
  signal?: AbortSignal,
): Promise<BarcodePrefillMetadata | null> {
  const trimmed = rawBarcode.trim();
  if (!trimmed) return null;

  const gs1 = parseGs1Barcode(trimmed);
  const primaryCode = gs1?.ean13 ?? gs1?.gtin ?? trimmed;
  if (!/^[A-Za-z0-9-]{6,24}$/.test(primaryCode)) {
    return null;
  }

  const candidates = Array.from(
    new Set([primaryCode, gs1?.gtin, gs1?.ean13].filter((v): v is string => Boolean(v))),
  );

  const localHit = await lookupInLocalSqliteCatalog(candidates);
  if (localHit) return localHit;

  if (typeof navigator !== "undefined" && navigator.onLine === false) {
    return null;
  }

  const controller = new AbortController();
  const deadline = setTimeout(() => controller.abort(), BARCODE_LOOKUP_TIMEOUT_MS);
  const onAbort = () => controller.abort();
  signal?.addEventListener("abort", onAbort, { once: true });
  const expired = new Promise<null>((resolve) =>
    controller.signal.addEventListener("abort", () => resolve(null), { once: true }),
  );

  const tryRegistries = async (): Promise<BarcodePrefillMetadata | null> => {
    for (const code of candidates) {
      if (!/^\d{8,14}$/.test(code)) continue;
      for (const baseUrl of BARCODE_LOOKUP_ENDPOINTS) {
        if (controller.signal.aborted) return null;
        const hit = await fetchOpenFactsEndpoint(baseUrl, code, controller.signal);
        if (hit) return hit;
      }
    }
    return null;
  };

  try {
    return await Promise.race([tryRegistries(), expired]);
  } finally {
    clearTimeout(deadline);
    signal?.removeEventListener("abort", onAbort);
    controller.abort();
  }
}
