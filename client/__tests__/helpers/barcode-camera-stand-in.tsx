import type { ReactNode } from "react";

interface CameraStandInProps {
  onScan: (code: string) => void;
  paused?: boolean;
  controls?: ReactNode;
  children?: ReactNode;
}

export const BarcodeCamera = ({
  onScan,
  paused,
  controls,
  children,
}: CameraStandInProps) => (
  <div>
    <input
      aria-label="camera feed"
      data-decoding={paused ? "paused" : "on"}
      onChange={(e) => {
        if (!paused) onScan(e.target.value);
      }}
    />
    {controls}
    {children}
  </div>
);
