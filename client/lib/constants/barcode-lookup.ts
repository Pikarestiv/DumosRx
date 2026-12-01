const CUSTOM_LOOKUP_BASE = process.env.NEXT_PUBLIC_BARCODE_LOOKUP_URL?.trim();

export const BARCODE_LOOKUP_ENDPOINTS = CUSTOM_LOOKUP_BASE
  ? [CUSTOM_LOOKUP_BASE.replace(/\/+$/, "")]
  : [
      "https://world.openbeautyfacts.org/api/v2/product",
      "https://world.openfoodfacts.org/api/v2/product",
    ];

export const BARCODE_LOOKUP_TIMEOUT_MS = 4000;
