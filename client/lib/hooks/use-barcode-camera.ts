import { useCallback, useEffect, useRef, useState } from "react";
import { STORAGE_KEYS } from "@/lib/storage-keys";
import { createScanDecoder, type ScanDecoder } from "@/lib/barcode/scan-decoder";
import type { ScanFormat } from "@/lib/barcode/scan-decoder-config";

export type CameraStatus = "starting" | "running" | "denied" | "unavailable" | "error";

const DECODE_INTERVAL_MS = 120;
const MAX_CONSECUTIVE_DECODE_FAILURES = 5;
const MAX_DECODE_WIDTH = 800;
const CROP_WIDTH_RATIO = 0.9;
const CROP_HEIGHT_RATIO = 0.5;

interface Options {
  formats: readonly ScanFormat[];
  onScan: (code: string) => void;
  paused: boolean;
}

function readStoredDeviceId(): string | null {
  try {
    return localStorage.getItem(STORAGE_KEYS.scanCameraDeviceId);
  } catch {
    return null;
  }
}

function storeDeviceId(id: string | undefined): void {
  if (!id) return;
  try {
    localStorage.setItem(STORAGE_KEYS.scanCameraDeviceId, id);
  } catch {}
}

function statusForError(error: unknown): CameraStatus {
  const name = error instanceof DOMException ? error.name : "";
  if (name === "NotAllowedError" || name === "SecurityError") return "denied";
  if (name === "NotFoundError" || name === "OverconstrainedError") return "unavailable";
  return "error";
}

const isPageHidden = () => document.visibilityState === "hidden";

function cropCentreBand(video: HTMLVideoElement, canvas: HTMLCanvasElement): boolean {
  const { videoWidth: vw, videoHeight: vh } = video;
  if (!vw || !vh) return false;
  const sw = vw * CROP_WIDTH_RATIO;
  const sh = vh * CROP_HEIGHT_RATIO;
  const scale = Math.min(1, MAX_DECODE_WIDTH / sw);
  canvas.width = Math.round(sw * scale);
  canvas.height = Math.round(sh * scale);
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return false;
  ctx.drawImage(video, (vw - sw) / 2, (vh - sh) / 2, sw, sh, 0, 0, canvas.width, canvas.height);
  return true;
}

export function useBarcodeCamera({ formats, onScan, paused }: Options) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [status, setStatus] = useState<CameraStatus>("starting");
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOnState] = useState(false);
  const [cameraCount, setCameraCount] = useState(0);
  const [restartKey, setRestartKey] = useState(0);
  const onScanRef = useRef(onScan);
  const pausedRef = useRef(paused);
  useEffect(() => {
    onScanRef.current = onScan;
    pausedRef.current = paused;
  }, [onScan, paused]);

  const formatsKey = formats.join(",");

  useEffect(() => {
    let cancelled = false;
    let decoder: ScanDecoder | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let startToken = 0;
    let decodeFailures = 0;
    const canvas = document.createElement("canvas");

    const stop = () => {
      startToken += 1;
      clearTimeout(timer);
      streamRef.current?.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
      setTorchOnState(false);
    };

    const failDecoding = () => {
      stop();
      decoder?.dispose();
      decoder = null;
      setStatus("error");
    };

    const decodeLoop = async (token: number) => {
      const video = videoRef.current;
      if (!cancelled && decoder && video && !pausedRef.current && cropCentreBand(video, canvas)) {
        try {
          for (const code of await decoder.detect(canvas)) onScanRef.current(code);
          decodeFailures = 0;
        } catch {
          decodeFailures += 1;
          if (!cancelled && token === startToken && decodeFailures >= MAX_CONSECUTIVE_DECODE_FAILURES) {
            failDecoding();
            return;
          }
        }
      }
      if (!cancelled && token === startToken && streamRef.current) {
        timer = setTimeout(() => void decodeLoop(token), DECODE_INTERVAL_MS);
      }
    };

    const start = async () => {
      if (streamRef.current || isPageHidden()) return;
      if (!navigator.mediaDevices?.getUserMedia) {
        setStatus("unavailable");
        return;
      }
      const token = ++startToken;
      const isCurrent = () => !cancelled && token === startToken;
      setStatus("starting");
      const storedId = readStoredDeviceId();
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: storedId ? { deviceId: { ideal: storedId } } : { facingMode: { ideal: "environment" } },
        });
        if (!isCurrent() || isPageHidden()) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        streamRef.current = stream;
        const [track] = stream.getVideoTracks();
        storeDeviceId(track?.getSettings().deviceId);
        void navigator.mediaDevices
          .enumerateDevices?.()
          .then((devices) => !cancelled && setCameraCount(devices.filter((d) => d.kind === "videoinput").length))
          .catch(() => {});
        const capabilities = track?.getCapabilities?.() as { torch?: boolean } | undefined;
        setTorchSupported(Boolean(capabilities?.torch));
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }
        if (!decoder) {
          const created = await createScanDecoder(formatsKey.split(",") as ScanFormat[]);
          if (cancelled || decoder) created.dispose();
          else decoder = created;
        }
        if (!isCurrent()) return;
        decodeFailures = 0;
        setStatus("running");
        void decodeLoop(token);
      } catch (error) {
        if (isCurrent()) setStatus(statusForError(error));
      }
    };

    const handleVisibility = () => {
      if (isPageHidden()) stop();
      else void start();
    };

    void start();
    document.addEventListener("visibilitychange", handleVisibility);
    return () => {
      cancelled = true;
      document.removeEventListener("visibilitychange", handleVisibility);
      stop();
      decoder?.dispose();
    };
  }, [formatsKey, restartKey]);

  const switchCamera = useCallback(async () => {
    try {
      const devices = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === "videoinput");
      if (devices.length < 2) return;
      const currentId = streamRef.current?.getVideoTracks()[0]?.getSettings().deviceId;
      const index = devices.findIndex((d) => d.deviceId === currentId);
      storeDeviceId(devices[(index + 1) % devices.length].deviceId);
      setRestartKey((key) => key + 1);
    } catch {}
  }, []);

  const setTorchOn = useCallback(async (on: boolean) => {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track) return;
    try {
      await track.applyConstraints({ advanced: [{ torch: on } as MediaTrackConstraintSet] });
      setTorchOnState(on);
    } catch {
      setTorchSupported(false);
    }
  }, []);

  return { videoRef, status, torchSupported, torchOn, setTorchOn, canSwitchCamera: cameraCount > 1, switchCamera };
}
