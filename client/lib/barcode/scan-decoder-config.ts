export const SCAN_FORMATS = ["ean_13", "ean_8", "upc_a", "upc_e", "code_128", "data_matrix"] as const;

export type ScanFormat = (typeof SCAN_FORMATS)[number];
export type DecoderKind = "native" | "wasm";

export function chooseDecoderKind(
  nativeSupported: readonly string[] | null,
  required: readonly string[],
): DecoderKind {
  if (!nativeSupported || nativeSupported.length === 0) return "wasm";
  return required.every((format) => nativeSupported.includes(format)) ? "native" : "wasm";
}

export function zxingWasmPath(version: string): string {
  return `vendor/zxing-wasm/${version}/zxing_reader.wasm`;
}
