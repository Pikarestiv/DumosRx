import { create } from "zustand";
import { toast } from "sonner";

interface PendingDevicesState {
  labels: string[];
  setLabels: (labels: string[]) => void;
}

// Devices in the cart still waiting for the cloud check; only Pay waits on them (device-tracking design 6.3 step 4).
export const usePendingDevices = create<PendingDevicesState>((set) => ({
  labels: [],
  setLabels: (labels) => set({ labels }),
}));

export function guardPendingDevices(proceed: () => void): void {
  const { labels } = usePendingDevices.getState();
  if (labels.length > 0) {
    toast.info(`Waiting for the cloud check on ${labels.join(", ")}.`);
    return;
  }
  proceed();
}
