import type { CatalogRunAction } from "@/lib/types/admin-catalog";

export type CatalogRunFamily = "imports" | "refresh";

export interface CatalogRunActionInfo {
  action: CatalogRunAction;
  label: string;
  family: CatalogRunFamily;
  confirmTitle: string;
  confirmText: string;
}

const READS_STORES =
  "This reads product names and identifiers from every store, never prices or stock, and never changes any store.";

export const CATALOG_RUN_ACTION_INFO: readonly CatalogRunActionInfo[] = [
  {
    action: "import_suggestions",
    label: "Import suggestions",
    family: "imports",
    confirmTitle: "Import suggestions?",
    confirmText: "This adds catalog entries from the suggestions list. It can be undone only from the server command line.",
  },
  {
    action: "import_nafdac",
    label: "Import NAFDAC",
    family: "imports",
    confirmTitle: "Import the NAFDAC list?",
    confirmText: "This adds catalog entries from the NAFDAC list. It can be undone only from the server command line.",
  },
  { action: "refresh", label: "Refresh from stores", family: "refresh", confirmTitle: "Refresh from stores?", confirmText: READS_STORES },
  {
    action: "reconcile",
    label: "Reconcile stores",
    family: "refresh",
    confirmTitle: "Reconcile stores?",
    confirmText:
      "This re-reads every product from every store and marks products no longer in a store as removed. It never changes a store.",
  },
  {
    action: "rebuild",
    label: "Rebuild matches",
    family: "refresh",
    confirmTitle: "Rebuild matches?",
    confirmText:
      "This re-matches every observed store product. The Possible matches counts and store counts will be incomplete until it finishes, and on finish it archives auto-created variants and families left without matches.",
  },
];

export const CATALOG_REFRESH_OFF = "Refreshing, reconciling and rebuilding are turned off on this server.";
export const CATALOG_IMPORTS_OFF = "Imports are turned off on this server.";
export const CATALOG_REBUILD_WARNING = "Matches are being rebuilt. Counts below may be incomplete.";
export const CATALOG_CONNECTION_LOST = "Connection lost. Press Continue to resume.";
export const CATALOG_GENERIC_FAILURE = "The run could not continue. Press Continue to try again.";
export const CATALOG_UNKNOWN_FAILURE = "The run failed. Try again.";
export const CATALOG_ANOTHER_WINDOW = "Another window is running this. Press Continue to check again.";
export const CATALOG_RUN_GONE = "This run no longer exists. Start it again.";
export const CATALOG_FORBIDDEN = "You do not have access to run this.";
export const CATALOG_REFUSED = "The server refused this run. Try again later.";
export const CATALOG_ABANDONED = "This run stopped before it finished. Run it again.";

export function catalogRunErrorMessage(code: string | null): string {
  switch (code) {
    case "refresh_disabled":
      return CATALOG_REFRESH_OFF;
    case "imports_disabled":
      return CATALOG_IMPORTS_OFF;
    case "import_failed":
      return "The import failed. Try again.";
    case "refresh_failed":
      return "Reading the stores failed. Try again.";
    case "rebuild_failed":
      return "Rebuilding matches failed. Try again.";
    case "stores_failed":
      return "Some stores could not be read.";
    case null:
    default:
      return CATALOG_UNKNOWN_FAILURE;
  }
}

export const catalogFailedStoresMessage = (count: number) =>
  `${count} ${count === 1 ? "store" : "stores"} could not be read`;

export const catalogActionLabel = (action: CatalogRunAction) =>
  CATALOG_RUN_ACTION_INFO.find((info) => info.action === action)?.label ?? "Catalog run";
