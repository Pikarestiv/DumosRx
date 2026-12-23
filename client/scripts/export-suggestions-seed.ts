import { createHash } from "crypto";
import { readFileSync, writeFileSync } from "fs";
import { join } from "path";
import { FORM_SUGGESTIONS } from "../lib/constants/suggestions";

const SOURCE_PATH = join(__dirname, "..", "lib", "constants", "suggestions.ts");
const OUTPUT_PATH = join(__dirname, "..", "..", "laravel-server", "database", "seeders", "data", "suggestions.json");

interface SuggestionProduct {
  name: string;
  genericName?: string;
  manufacturer?: string;
  strength?: string;
  dosageForm?: string;
}

export function buildSeed(sourceSha256: string) {
  const seen = new Map<string, object>();
  const groups = [FORM_SUGGESTIONS.store.products, FORM_SUGGESTIONS.retail.products] as SuggestionProduct[][];
  for (const product of groups.flat()) {
    const row = {
      name: product.name,
      generic_name: product.genericName ?? null,
      strength: product.strength ?? null,
      dosage_form: product.dosageForm ?? null,
      manufacturer: product.manufacturer ?? null,
    };
    seen.set(JSON.stringify(row), row);
  }
  const products = [...seen.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([, row]) => row);
  return {
    header: { source: "client/lib/constants/suggestions.ts", source_sha256: sourceSha256, count: products.length },
    products,
  };
}

if (require.main === module) {
  const sha = createHash("sha256").update(readFileSync(SOURCE_PATH)).digest("hex");
  writeFileSync(process.argv[2] ?? OUTPUT_PATH, JSON.stringify(buildSeed(sha), null, 2) + "\n");
}
