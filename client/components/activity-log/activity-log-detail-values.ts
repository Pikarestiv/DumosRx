import { format } from "date-fns";
import { formatDateSafe, parseLocalDateOnly, toUtcInstant } from "@/lib/utils/date-utils";

// Internal/bookkeeping columns that aren't useful to show in the "what
// changed" breakdown; every synced table carries these.
const HIDDEN_KEYS = new Set([
  "id",
  "client_id",
  "created_at",
  "updated_at",
  "_version",
  "_synced",
  "_synced_at",
  "_deleted",
  "store_id",
  "pin",
  "password",
]);

const COST_KEY_PATTERN = /cost/i;
const NON_COST_KEYS = new Set(["points_cost"]);

function isCostKey(key: string) {
  return COST_KEY_PATTERN.test(key) && !NON_COST_KEYS.has(key);
}

export function sanitizeRawDetails(raw: string): string {
  return raw.replace(
    /(["']?)(\w*cost\w*)(["']?\s*[:=]\s*)(["'][^"']*["']|-?\d+(?:\.\d+)?|null)/gi,
    (match, open: string, key: string, sep: string) =>
      NON_COST_KEYS.has(key.toLowerCase())
        ? match
        : `${open}${key}${sep}[hidden]`,
  );
}

export function humanizeKey(key: string) {
  return key
    .replace(/^_+/, "")
    .split("_")
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(" ");
}

const DATE_ONLY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const ISO_DATETIME_PATTERN =
  /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?$/;

export function formatTimestamp(value: string): string {
  try {
    const date = new Date(toUtcInstant(value));
    if (Number.isNaN(date.getTime())) return value;
    return formatDateSafe(date, "dd/MM/yyyy HH:mm", value);
  } catch {
    return value;
  }
}

export function formatValue(value: unknown): string {
  if (value === null || value === undefined || value === "") return "N/A";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (DATE_ONLY_PATTERN.test(trimmed)) {
      const date = parseLocalDateOnly(trimmed);
      return Number.isNaN(date.getTime()) ? value : format(date, "dd/MM/yyyy");
    }
    if (ISO_DATETIME_PATTERN.test(trimmed)) {
      return formatTimestamp(trimmed);
    }
    return value;
  }
  if (typeof value === "object") {
    try {
      return JSON.stringify(value);
    } catch {
      return "—";
    }
  }
  return String(value);
}

export function parseEntryDetails(
  details: string | null | undefined,
  canViewCost: boolean,
) {
  let parsedDetails: Record<string, unknown> | null = null;
  let rawDetails: string | null = null;
  if (details) {
    try {
      parsedDetails = JSON.parse(details);
    } catch {
      rawDetails = details;
    }
  }

  const entries = parsedDetails
    ? Object.entries(parsedDetails).filter(
        ([key, value]) =>
          !HIDDEN_KEYS.has(key) &&
          (canViewCost || !isCostKey(key)) &&
          value !== undefined,
      )
    : [];

  return { entries, rawDetails };
}
