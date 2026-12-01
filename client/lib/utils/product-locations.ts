export function parseProductLocations(
  productLocation?: string | null,
  batchLocationsCsv?: string | null,
): string[] {
  const seen = new Set<string>();
  const result: string[] = [];

  const appendRaw = (raw?: string | null) => {
    if (!raw) return;
    for (const part of raw.split(/[,;]+/)) {
      const trimmed = part.trim();
      if (!trimmed) continue;
      const normalized = trimmed.toLowerCase();
      if (seen.has(normalized)) continue;
      seen.add(normalized);
      result.push(trimmed);
    }
  };

  appendRaw(productLocation);
  appendRaw(batchLocationsCsv);
  return result;
}

export function formatProductLocations(locations?: string[]): string {
  if (!locations || locations.length === 0) return "";
  return locations.join(", ");
}
