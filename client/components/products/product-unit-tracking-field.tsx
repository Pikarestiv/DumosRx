import { useId } from "react";
import { cn } from "@/lib/utils";
import type { Product } from "./types";

type UnitTracking = "imei" | "serial" | null;

const OPTIONS: { label: string; value: UnitTracking }[] = [
  { label: "None", value: null },
  { label: "IMEI", value: "imei" },
  { label: "Serial", value: "serial" },
];

interface Props {
  formData: Product;
  onChange: (value: UnitTracking) => void;
}

export function ProductUnitTrackingField({ formData, onChange }: Props) {
  const groupName = useId();
  const current = formData.unitTracking ?? null;
  const unregistered = current && formData.id && formData.stockQuantity > 0;

  return (
    <div className="flex flex-col gap-2">
      <p className="text-sm font-medium">Track each unit</p>
      <div role="radiogroup" aria-label="Track each unit" className="flex gap-1 rounded-xl bg-slate-100 p-1 dark:bg-slate-800">
        {OPTIONS.map((option) => (
          <label
            key={option.label}
            className={cn(
              "flex h-9 flex-1 cursor-pointer items-center justify-center rounded-lg text-sm transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring",
              current === option.value ? "bg-white font-semibold text-foreground shadow-sm dark:bg-slate-900" : "font-medium text-muted-foreground",
            )}
          >
            <input type="radio" name={groupName} className="sr-only" checked={current === option.value} onChange={() => onChange(option.value)} />
            {option.label}
          </label>
        ))}
      </div>
      <p className="text-xs text-muted-foreground">
        {current
          ? "Each device is sold by its IMEI or serial number, so you know exactly which one each customer got. Register devices when they arrive so they're ready to sell offline."
          : "Sell this product by quantity only."}
      </p>
      {unregistered && (
        <p className="text-xs text-amber-700 dark:text-amber-300">
          {formData.stockQuantity} in stock have no {current === "imei" ? "IMEI" : "serial number"} yet. Register them before selling. Update every till first: older app versions can&apos;t sell tracked devices.
        </p>
      )}
    </div>
  );
}
