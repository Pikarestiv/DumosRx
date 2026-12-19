import { BarcodeDetector, prepareZXingModule, ZXING_WASM_VERSION, type BarcodeFormat } from "barcode-detector/ponyfill";
import { zxingWasmPath } from "./scan-decoder-config";

interface DecodeRequest {
  id: number;
  formats: BarcodeFormat[];
  image: ImageData;
}

prepareZXingModule({
  overrides: {
    locateFile: (path: string, prefix: string) =>
      path.endsWith(".wasm") ? new URL(`/${zxingWasmPath(ZXING_WASM_VERSION)}`, self.location.origin).href : prefix + path,
  },
});

let detector: BarcodeDetector | null = null;
let detectorFormats = "";

self.onmessage = async (event: MessageEvent<DecodeRequest>) => {
  const { id, formats, image } = event.data;
  try {
    const key = formats.join(",");
    if (!detector || detectorFormats !== key) {
      detector = new BarcodeDetector({ formats });
      detectorFormats = key;
    }
    const found = await detector.detect(image);
    self.postMessage({ id, values: found.map((barcode) => barcode.rawValue) });
  } catch (error) {
    self.postMessage({ id, error: error instanceof Error ? error.message : String(error) });
  }
};
