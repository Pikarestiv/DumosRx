import { describe, it, expect } from "vitest";
import { createHash } from "crypto";
import { readFileSync, existsSync } from "fs";
import { join } from "path";
import { ZXING_WASM_SHA256, ZXING_WASM_VERSION } from "barcode-detector/ponyfill";
import { chooseDecoderKind, SCAN_FORMATS, zxingWasmPath } from "@/lib/barcode/scan-decoder-config";

describe("chooseDecoderKind", () => {
  it("uses the native detector only when it covers every required format", () => {
    expect(chooseDecoderKind([...SCAN_FORMATS, "qr_code"], SCAN_FORMATS)).toBe("native");
  });

  it("falls back to WASM when the native detector misses any required format", () => {
    const withoutDataMatrix = SCAN_FORMATS.filter((f) => f !== "data_matrix");
    expect(chooseDecoderKind(withoutDataMatrix, SCAN_FORMATS)).toBe("wasm");
  });

  it("falls back to WASM when there is no native detector or it reports nothing", () => {
    expect(chooseDecoderKind(null, SCAN_FORMATS)).toBe("wasm");
    expect(chooseDecoderKind([], SCAN_FORMATS)).toBe("wasm");
  });
});

describe("self-hosted zxing wasm", () => {
  it("ships the exact .wasm the installed zxing-wasm expects, so offline scans never hit a CDN", () => {
    const file = join(__dirname, "..", "public", zxingWasmPath(ZXING_WASM_VERSION));
    expect(existsSync(file)).toBe(true);
    const sha = createHash("sha256").update(readFileSync(file)).digest("hex");
    expect(sha).toBe(ZXING_WASM_SHA256);
  });
});
