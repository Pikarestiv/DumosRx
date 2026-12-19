import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, render, screen } from "@testing-library/react";

const rig = vi.hoisted(() => ({
  streams: [] as { live: boolean; torch: boolean[] }[],
  pendingStreams: [] as ((stream: unknown) => void)[],
  deferStreams: false,
  decoders: { created: 0, disposed: 0 },
  pendingDecoder: null as null | (() => void),
  deferDecoder: false,
  frames: [] as (string[] | Error)[],
  torchCapable: false,
}));

vi.mock("@/lib/barcode/scan-decoder", () => ({
  createScanDecoder: () => {
    const make = () => {
      rig.decoders.created += 1;
      return {
        kind: "wasm",
        detect: () => {
          const frame = rig.frames.shift() ?? [];
          return frame instanceof Error ? Promise.reject(frame) : Promise.resolve(frame);
        },
        dispose: () => {
          rig.decoders.disposed += 1;
        },
      };
    };
    if (!rig.deferDecoder) return Promise.resolve(make());
    return new Promise((resolve) => (rig.pendingDecoder = () => resolve(make())));
  },
}));

import { BarcodeCamera } from "@/components/scanner/barcode-camera";
import { CameraScannerDialog } from "@/components/pos/camera-scanner-dialog";
import { ScanModeCameraPanel } from "@/components/pos/scan-mode/scan-mode-camera-panel";

function fakeStream() {
  const record = { live: true, torch: [] as boolean[] };
  rig.streams.push(record);
  const track = {
    stop: () => {
      record.live = false;
    },
    getSettings: () => ({ deviceId: "cam-1" }),
    getCapabilities: () => (rig.torchCapable ? { torch: true } : {}),
    applyConstraints: (constraints: { advanced: { torch?: boolean }[] }) => {
      record.torch.push(Boolean(constraints.advanced[0]?.torch));
      return Promise.resolve();
    },
  };
  return { getTracks: () => [track], getVideoTracks: () => [track] };
}

const liveStreams = () => rig.streams.filter((stream) => stream.live).length;
const flush = () => act(() => vi.advanceTimersByTimeAsync(0));
const runFrames = (count: number) => act(() => vi.advanceTimersByTimeAsync(count * 120 + 1));

let visibility: DocumentVisibilityState = "visible";
async function setVisibility(state: DocumentVisibilityState) {
  visibility = state;
  act(() => {
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await flush();
}

describe("BarcodeCamera lifecycle", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    Object.assign(rig, {
      streams: [],
      pendingStreams: [],
      deferStreams: false,
      decoders: { created: 0, disposed: 0 },
      pendingDecoder: null,
      deferDecoder: false,
      frames: [],
      torchCapable: false,
    });
    visibility = "visible";
    vi.spyOn(document, "visibilityState", "get").mockImplementation(() => visibility);
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: {
        getUserMedia: () =>
          rig.deferStreams
            ? new Promise((resolve) => rig.pendingStreams.push(() => resolve(fakeStream())))
            : Promise.resolve(fakeStream()),
        enumerateDevices: () => Promise.resolve([{ kind: "videoinput", deviceId: "cam-1" }]),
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
    vi.useRealTimers();
    vi.restoreAllMocks();
    localStorage.clear();
  });

  it("keeps a single camera stream when the page is hidden and shown during the permission prompt", async () => {
    rig.deferStreams = true;
    const { unmount } = render(<BarcodeCamera onScan={() => {}} />);
    await flush();

    await setVisibility("hidden");
    await setVisibility("visible");
    act(() => rig.pendingStreams.forEach((resolve) => resolve(undefined)));
    await flush();

    expect(liveStreams()).toBe(1);
    unmount();
    expect(liveStreams()).toBe(0);
  });

  it("disposes a decoder that finishes loading after the camera unmounted", async () => {
    rig.deferDecoder = true;
    const { unmount } = render(<BarcodeCamera onScan={() => {}} />);
    await flush();

    unmount();
    act(() => rig.pendingDecoder?.());
    await flush();

    expect(rig.decoders.created).toBe(1);
    expect(rig.decoders.disposed).toBe(1);
    expect(liveStreams()).toBe(0);
  });

  it("shows an error and releases the camera after repeated decode failures", async () => {
    rig.frames = Array.from({ length: 5 }, () => new Error("wasm failed to load"));
    render(<BarcodeCamera onScan={() => {}} />);
    await flush();

    await runFrames(6);

    expect(screen.getByRole("alert").textContent).toMatch(/scanner could not start/i);
    expect(liveStreams()).toBe(0);
  });

  it("keeps scanning through frames with no barcode and through an occasional failed frame", async () => {
    const onScan = vi.fn();
    const failure = () => new Error("transient");
    rig.frames = [failure(), failure(), failure(), failure(), [], failure(), failure(), [], [], ["6154000123457"]];
    render(<BarcodeCamera onScan={onScan} />);
    await flush();

    await runFrames(12);

    expect(screen.queryByRole("alert")).toBeNull();
    expect(onScan).toHaveBeenCalledWith("6154000123457");
    expect(liveStreams()).toBe(1);
  });

  it("turns the torch back on for the new stream when the page is shown again", async () => {
    rig.torchCapable = true;
    render(<BarcodeCamera onScan={() => {}} torchOn />);
    await flush();
    expect(rig.streams[0].torch).toEqual([true]);

    await setVisibility("hidden");
    await setVisibility("visible");
    await flush();

    expect(rig.streams).toHaveLength(2);
    expect(rig.streams[1].live).toBe(true);
    expect(rig.streams[1].torch).toEqual([true]);
  });

  it("replaces the scan-mode aiming hint with the error when the decoder keeps failing", async () => {
    rig.frames = Array.from({ length: 5 }, () => new Error("worker failed"));
    render(
      <ScanModeCameraPanel
        onScan={() => {}}
        decodePaused={false}
        cameraOn
        onToggleCamera={() => {}}
        flash={null}
        torchOn={false}
        onTorchSupportedChange={() => {}}
        toast={null}
      />,
    );
    await flush();
    expect(screen.getByText("Hold steady over the barcode")).toBeTruthy();

    await runFrames(6);

    expect(screen.queryByText("Hold steady over the barcode")).toBeNull();
    expect(screen.getByRole("alert").textContent).toMatch(/close and reopen to try again/i);
  });

  it("offers Try Again in the scanner dialog when the decoder keeps failing", async () => {
    Object.defineProperty(navigator, "permissions", {
      configurable: true,
      value: { query: () => Promise.resolve({ state: "granted" }) },
    });
    rig.frames = Array.from({ length: 5 }, () => new Error("worker failed"));
    render(<CameraScannerDialog isOpen onClose={() => {}} onScanSuccess={() => {}} />);
    await flush();

    await runFrames(6);

    expect(screen.getByText("Couldn't start the camera")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Try Again" })).toBeTruthy();
    expect(liveStreams()).toBe(0);
    Object.defineProperty(navigator, "permissions", { configurable: true, value: undefined });
  });
});
