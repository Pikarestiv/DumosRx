import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { StrictMode, useState } from "react";
import { render, screen, waitFor, act, fireEvent } from "@testing-library/react";

const camera = vi.hoisted(() => ({
  started: 0,
  stopped: 0,
  codes: [] as string[],
  torch: false,
  cameras: 1,
  getUserMedia: null as null | (() => Promise<unknown>),
  enumerateDevices: null as null | (() => Promise<unknown>),
}));

vi.mock("@/lib/barcode/scan-decoder", () => ({
  createScanDecoder: () =>
    Promise.resolve({
      kind: "wasm",
      detect: () => Promise.resolve(camera.codes.splice(0, 1)),
      dispose: () => {},
    }),
}));

import { STORAGE_KEYS } from "@/lib/storage-keys";
import { CameraScannerDialog } from "@/components/pos/camera-scanner-dialog";

function fakeStream() {
  camera.started += 1;
  let live = true;
  const track = {
    stop: () => {
      if (live) camera.stopped += 1;
      live = false;
    },
    getSettings: () => ({ deviceId: "cam-1" }),
    getCapabilities: () => (camera.torch ? { torch: true } : {}),
    applyConstraints: () => Promise.resolve(),
  };
  return { getTracks: () => [track], getVideoTracks: () => [track] };
}

const liveCameras = () => camera.started - camera.stopped;

function setCameraPermission(query: (() => Promise<{ state: PermissionState }>) | undefined) {
  Object.defineProperty(navigator, "permissions", {
    configurable: true,
    value: query ? { query } : undefined,
  });
}

function renderDialog(strict = false) {
  const dialog = <CameraScannerDialog isOpen onClose={() => {}} onScanSuccess={() => {}} />;
  return render(strict ? <StrictMode>{dialog}</StrictMode> : dialog);
}

describe("CameraScannerDialog permission-aware start", () => {
  beforeEach(() => {
    Object.assign(camera, { started: 0, stopped: 0, codes: [], torch: false, cameras: 1 });
    camera.getUserMedia = () => Promise.resolve(fakeStream());
    camera.enumerateDevices = () =>
      Promise.resolve(Array.from({ length: camera.cameras }, (_, i) => ({ kind: "videoinput", deviceId: `cam-${i + 1}` })));
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: {
        getUserMedia: () => camera.getUserMedia?.(),
        enumerateDevices: () => camera.enumerateDevices?.(),
      },
    });
    vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(() => Promise.resolve());
    vi.spyOn(HTMLVideoElement.prototype, "videoWidth", "get").mockReturnValue(640);
    vi.spyOn(HTMLVideoElement.prototype, "videoHeight", "get").mockReturnValue(480);
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
      drawImage: () => {},
    } as unknown as CanvasRenderingContext2D);
  });

  afterEach(() => {
    setCameraPermission(undefined);
    localStorage.clear();
    vi.restoreAllMocks();
  });

  it("starts the camera straight away when permission was already granted", async () => {
    setCameraPermission(() => Promise.resolve({ state: "granted" }));
    renderDialog();

    expect(await screen.findByText("Align the barcode within the frame.")).toBeTruthy();
    expect(camera.started).toBe(1);
    expect(screen.queryByRole("button", { name: "Enable Camera" })).toBeNull();
  });

  it("never shows the permission wait when the camera was allowed before", () => {
    localStorage.setItem(STORAGE_KEYS.cameraScannerAllowed, "1");
    setCameraPermission(() => new Promise(() => {}));
    renderDialog();

    expect(screen.queryByText("Waiting for camera permission...")).toBeNull();
    expect(screen.queryByRole("button", { name: "Enable Camera" })).toBeNull();
    expect(screen.getByText("Starting camera...")).toBeTruthy();
  });

  it("starts scanning without waiting for the camera list", async () => {
    setCameraPermission(() => Promise.resolve({ state: "granted" }));
    camera.enumerateDevices = () => new Promise(() => {});
    renderDialog();

    expect(await screen.findByText("Align the barcode within the frame.")).toBeTruthy();
  });

  it("leaves exactly one camera running under React strict mode's double effects", async () => {
    setCameraPermission(() => Promise.resolve({ state: "granted" }));
    renderDialog(true);

    expect(await screen.findByText("Align the barcode within the frame.")).toBeTruthy();
    await act(async () => {});
    expect(liveCameras()).toBe(1);
  });

  it("stops the auto-started camera when the dialog unmounts", async () => {
    setCameraPermission(() => Promise.resolve({ state: "granted" }));
    const { unmount } = renderDialog();
    await screen.findByText("Align the barcode within the frame.");

    unmount();
    expect(liveCameras()).toBe(0);
  });

  it("never starts a camera when the dialog closes before permission resolves", async () => {
    let releasePermission: (value: { state: PermissionState }) => void = () => {};
    setCameraPermission(() => new Promise((resolve) => (releasePermission = resolve)));
    const { unmount } = renderDialog();
    await act(async () => {});

    unmount();
    releasePermission({ state: "granted" });
    await act(async () => {});

    expect(camera.started).toBe(0);
  });

  it("keeps the Enable Camera prompt when the browser would still ask", async () => {
    setCameraPermission(() => Promise.resolve({ state: "prompt" }));
    renderDialog();

    expect(await screen.findByRole("button", { name: "Enable Camera" })).toBeTruthy();
    await act(async () => {});
    expect(camera.started).toBe(0);
  });

  it("shows the denied state without starting the camera when permission was refused", async () => {
    setCameraPermission(() => Promise.resolve({ state: "denied" }));
    renderDialog();

    expect(await screen.findByText("Camera access denied")).toBeTruthy();
    expect(camera.started).toBe(0);
  });

  it("falls back to the prompt when the Permissions API rejects the camera query", async () => {
    setCameraPermission(() => Promise.reject(new TypeError("camera is not a valid permission name")));
    renderDialog();

    await act(async () => {});
    expect(screen.getByRole("button", { name: "Enable Camera" })).toBeTruthy();
    expect(camera.started).toBe(0);
  });

  it("falls back to the prompt when the browser has no Permissions API", async () => {
    setCameraPermission(undefined);
    renderDialog();

    await act(async () => {});
    expect(screen.getByRole("button", { name: "Enable Camera" })).toBeTruthy();
    expect(camera.started).toBe(0);
  });

  it("remembers a successful start and auto-starts next time when the browser cannot report camera permission", async () => {
    setCameraPermission(undefined);
    const first = renderDialog();
    await act(async () => {});
    expect(camera.started).toBe(0);
    fireEvent.click(screen.getByRole("button", { name: "Enable Camera" }));
    await screen.findByText("Align the barcode within the frame.");
    expect(localStorage.getItem("camera_scanner_allowed")).toBe("1");
    first.unmount();

    camera.started = 0;
    renderDialog();
    await waitFor(() => expect(camera.started).toBe(1));
  });

  it("does not trust the remembered flag when the browser says it would ask again", async () => {
    localStorage.setItem("camera_scanner_allowed", "1");
    setCameraPermission(() => Promise.resolve({ state: "prompt" }));
    renderDialog();

    await act(async () => {});
    expect(screen.getByRole("button", { name: "Enable Camera" })).toBeTruthy();
    expect(camera.started).toBe(0);
  });

  it("forgets the remembered flag when the camera is refused", async () => {
    localStorage.setItem("camera_scanner_allowed", "1");
    setCameraPermission(undefined);
    camera.getUserMedia = () => Promise.reject(new DOMException("denied", "NotAllowedError"));
    renderDialog();

    expect(await screen.findByText("Camera access denied")).toBeTruthy();
    expect(localStorage.getItem("camera_scanner_allowed")).toBeNull();
  });

  it("shows the start error and lets the user try again", async () => {
    setCameraPermission(() => Promise.resolve({ state: "granted" }));
    camera.getUserMedia = () => Promise.reject(new DOMException("busy", "NotReadableError"));
    renderDialog();

    expect(await screen.findByText("Couldn't start the camera")).toBeTruthy();
    camera.getUserMedia = () => Promise.resolve(fakeStream());
    fireEvent.click(screen.getByRole("button", { name: "Try Again" }));
    expect(await screen.findByText("Align the barcode within the frame.")).toBeTruthy();
  });
});

describe("CameraScannerDialog reading a code", () => {
  function Host({ onScanSuccess }: { onScanSuccess: (code: string) => void }) {
    const [open, setOpen] = useState(true);
    return <CameraScannerDialog isOpen={open} onClose={() => setOpen(false)} onScanSuccess={onScanSuccess} />;
  }

  beforeEach(() => {
    Object.assign(camera, { started: 0, stopped: 0, codes: [], torch: false, cameras: 1 });
    camera.getUserMedia = () => Promise.resolve(fakeStream());
    camera.enumerateDevices = () =>
      Promise.resolve(Array.from({ length: camera.cameras }, (_, i) => ({ kind: "videoinput", deviceId: `cam-${i + 1}` })));
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: {
        getUserMedia: () => camera.getUserMedia?.(),
        enumerateDevices: () => camera.enumerateDevices?.(),
      },
    });
    setCameraPermission(() => Promise.resolve({ state: "granted" }));
    vi.spyOn(HTMLMediaElement.prototype, "play").mockImplementation(() => Promise.resolve());
    vi.spyOn(HTMLVideoElement.prototype, "videoWidth", "get").mockReturnValue(640);
    vi.spyOn(HTMLVideoElement.prototype, "videoHeight", "get").mockReturnValue(480);
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
      drawImage: () => {},
    } as unknown as CanvasRenderingContext2D);
  });

  afterEach(() => {
    setCameraPermission(undefined);
    localStorage.clear();
    vi.restoreAllMocks();
  });

  it("hands over the first code it reads, closes and turns the camera off", async () => {
    const onScanSuccess = vi.fn();
    render(<Host onScanSuccess={onScanSuccess} />);
    await screen.findByText("Align the barcode within the frame.");

    camera.codes.push("6151100012345", "6151100012345");
    await waitFor(() => expect(onScanSuccess).toHaveBeenCalledWith("6151100012345"));
    await act(async () => {});
    expect(onScanSuccess).toHaveBeenCalledTimes(1);
    expect(screen.queryByText("Align the barcode within the frame.")).toBeNull();
    expect(liveCameras()).toBe(0);
  });

  it("offers the torch and camera switch only when the device has them", async () => {
    const first = render(<Host onScanSuccess={() => {}} />);
    await screen.findByText("Align the barcode within the frame.");
    await act(async () => {});
    expect(screen.queryByRole("button", { name: /torch/i })).toBeNull();
    expect(screen.queryByRole("button", { name: "Switch camera" })).toBeNull();
    first.unmount();

    camera.torch = true;
    camera.cameras = 2;
    render(<Host onScanSuccess={() => {}} />);
    expect(await screen.findByRole("button", { name: /turn torch on/i })).toBeTruthy();
    expect(await screen.findByRole("button", { name: "Switch camera" })).toBeTruthy();
  });
});
