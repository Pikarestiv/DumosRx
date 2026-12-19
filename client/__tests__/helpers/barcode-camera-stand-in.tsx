import { useEffect, type ReactNode } from "react";

interface CameraStandInProps {
  onScan: (code: string) => void;
  paused?: boolean;
  controls?: ReactNode;
  children?: ReactNode;
  onStatusChange?: (status: "running") => void;
}

export const BarcodeCamera = ({ onScan, paused, controls, children, onStatusChange }: CameraStandInProps) => {
  useEffect(() => {
    onStatusChange?.("running");
  }, [onStatusChange]);
  return (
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
};
