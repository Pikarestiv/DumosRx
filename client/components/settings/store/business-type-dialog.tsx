import { useState } from "react";
import { AlertTriangle, CheckCircle2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DialogFooter } from "@/components/ui/dialog";
import { ResponsiveModal, ResponsiveModalBody } from "@/components/ui/responsive-modal";
import { STORE_TYPES, type StoreType } from "@/lib/constants/store-types";
import { describeStoreTypeSwitch, storeTypeOption } from "@/lib/store-type-switch";
import { cn } from "@/lib/utils";

interface BusinessTypeDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  current: StoreType;
  storeName: string;
  onConfirm: (type: StoreType) => void;
}

function TypeOption({ type, selected, isCurrent, onSelect }: {
  type: (typeof STORE_TYPES)[number];
  selected: boolean;
  isCurrent: boolean;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={onSelect}
      className={cn(
        "flex min-h-12 w-full cursor-pointer items-center gap-3 rounded-xl border px-3.5 py-2 text-left text-sm transition-colors focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50",
        selected
          ? "border-primary bg-primary/5 ring-1 ring-primary"
          : "border-slate-200 bg-white hover:border-primary/40 hover:bg-primary/5 dark:border-slate-800 dark:bg-slate-900",
      )}
    >
      <type.icon aria-hidden className="h-5 w-5 shrink-0 text-primary" />
      <span className="flex-1 font-medium">{type.label}</span>
      {isCurrent && (
        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs text-muted-foreground dark:bg-slate-800">Current</span>
      )}
      {selected && <CheckCircle2 aria-hidden className="size-4.5 shrink-0 text-primary" />}
    </button>
  );
}

export function BusinessTypeDialog({ open, onOpenChange, current, storeName, onConfirm }: BusinessTypeDialogProps) {
  const [picked, setPicked] = useState<StoreType | null>(null);
  const [confirming, setConfirming] = useState(false);
  const choice = picked ?? current;
  const from = storeTypeOption(current).label;
  const to = storeTypeOption(choice).label;

  const close = (next: boolean) => {
    if (!next) {
      setPicked(null);
      setConfirming(false);
    }
    onOpenChange(next);
  };

  if (confirming) {
    return (
      <ResponsiveModal
        open={open}
        onOpenChange={close}
        className="sm:max-w-xl"
        title={
          <span className="flex flex-col items-start gap-4 font-serif">
            <span className="flex h-11 w-11 items-center justify-center rounded-full bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300">
              <AlertTriangle aria-hidden className="h-5 w-5" />
            </span>
            Switch from {from} to {to}?
          </span>
        }
        description={`This changes ${storeName} only, for everyone who uses it. Other devices at this store pick up the change when they next sync.`}
        footer={
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirming(false)} className="cursor-pointer">Back</Button>
            <Button
              onClick={() => {
                onConfirm(choice);
                close(false);
              }}
              className="cursor-pointer"
            >
              Switch to {to}
            </Button>
          </DialogFooter>
        }
      >
        <ul className="list-disc space-y-1.5 rounded-2xl border border-slate-200 bg-slate-50 py-3.5 pr-4 pl-8 text-sm leading-relaxed text-slate-700 dark:border-slate-800 dark:bg-slate-900/60 dark:text-slate-300">
          {describeStoreTypeSwitch(current, choice).map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      </ResponsiveModal>
    );
  }

  return (
    <ResponsiveModal
      open={open}
      onOpenChange={close}
      className="sm:max-w-2xl max-h-[90vh] overflow-hidden flex flex-col"
      title={<span className="font-serif">Change business type</span>}
      description="Pick the option closest to what you sell most."
      footer={
        <DialogFooter>
          <Button variant="outline" onClick={() => close(false)} className="cursor-pointer">Cancel</Button>
          <Button disabled={choice === current} onClick={() => setConfirming(true)} className="cursor-pointer">
            Continue
          </Button>
        </DialogFooter>
      }
    >
      <ResponsiveModalBody>
        <div role="group" aria-label="Business types" className="grid grid-cols-1 gap-2 sm:grid-cols-2">
          {STORE_TYPES.map((type) => (
            <TypeOption
              key={type.value}
              type={type}
              selected={choice === type.value}
              isCurrent={current === type.value}
              onSelect={() => setPicked(type.value)}
            />
          ))}
        </div>
      </ResponsiveModalBody>
    </ResponsiveModal>
  );
}
