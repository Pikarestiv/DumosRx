import { chooseDecoderKind, type DecoderKind, type ScanFormat } from "./scan-decoder-config";

export interface ScanDecoder {
  kind: DecoderKind;
  detect(frame: HTMLCanvasElement): Promise<string[]>;
  dispose(): void;
}

interface NativeDetector {
  detect(source: CanvasImageSource): Promise<{ rawValue: string }[]>;
}

interface NativeDetectorClass {
  new (options: { formats: readonly string[] }): NativeDetector;
  getSupportedFormats(): Promise<string[]>;
}

async function nativeSupportedFormats(): Promise<string[] | null> {
  const Native = (globalThis as { BarcodeDetector?: NativeDetectorClass }).BarcodeDetector;
  if (typeof Native?.getSupportedFormats !== "function") return null;
  try {
    return await Native.getSupportedFormats();
  } catch {
    return null;
  }
}

function createNativeDecoder(formats: readonly ScanFormat[]): ScanDecoder {
  const Native = (globalThis as unknown as { BarcodeDetector: NativeDetectorClass }).BarcodeDetector;
  const detector = new Native({ formats });
  return {
    kind: "native",
    detect: async (frame) => (await detector.detect(frame)).map((barcode) => barcode.rawValue),
    dispose: () => {},
  };
}

function createWorkerDecoder(formats: readonly ScanFormat[]): ScanDecoder {
  const worker = new Worker(new URL("./zxing-decoder.worker.ts", import.meta.url), { type: "module" });
  const pending = new Map<number, { resolve: (values: string[]) => void; reject: (error: Error) => void }>();
  let nextId = 0;

  worker.onmessage = (event: MessageEvent<{ id: number; values?: string[]; error?: string }>) => {
    const request = pending.get(event.data.id);
    if (!request) return;
    pending.delete(event.data.id);
    if (event.data.error) request.reject(new Error(event.data.error));
    else request.resolve(event.data.values ?? []);
  };

  return {
    kind: "wasm",
    detect: (frame) => {
      const ctx = frame.getContext("2d", { willReadFrequently: true });
      if (!ctx) return Promise.resolve([]);
      const image = ctx.getImageData(0, 0, frame.width, frame.height);
      const id = nextId++;
      return new Promise((resolve, reject) => {
        pending.set(id, { resolve, reject });
        worker.postMessage({ id, formats, image }, [image.data.buffer]);
      });
    },
    dispose: () => {
      worker.terminate();
      for (const request of pending.values()) request.reject(new Error("Decoder disposed"));
      pending.clear();
    },
  };
}

export async function createScanDecoder(formats: readonly ScanFormat[]): Promise<ScanDecoder> {
  const kind = chooseDecoderKind(await nativeSupportedFormats(), formats);
  return kind === "native" ? createNativeDecoder(formats) : createWorkerDecoder(formats);
}
