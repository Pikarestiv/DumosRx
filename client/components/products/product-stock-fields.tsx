import { useId } from "react";
import { Label } from "@/components/ui/label";
import { useStore } from "@/lib/context/store-context";
import { terminology } from "@/lib/context/store-terminology";
import { DEVICE_TRACKING_STORE_TYPES } from "@/lib/constants/store-types";
import { useSupportsDeviceTracking } from "@/lib/hooks/use-supports-device-tracking";
import { cn, formatMetricCurrency, getCurrencySymbol } from "@/lib/utils";
import { profitPerSale } from "./add-product-form-state";
import { CurrencyInput } from "./currency-input";
import { ProductPackagingFields } from "./product-packaging-fields";
import { ProductUnitTrackingField } from "./product-unit-tracking-field";
import type { Product } from "./types";

interface Props {
  formData: Product;
  onInputChange: (field: keyof Product, value: string | number | boolean | null) => void;
}

export function ProductStockFields({ formData, onInputChange }: Props) {
  const { storeType } = useStore();
  const t = (key: string) => terminology(formData.isAddon ? "general" : storeType)[key] ?? key;
  const groupName = useId();
  const stockModes = [
    { label: t("stock_not_counted"), tracks: false },
    { label: t("stock_counted"), tracks: true },
  ];
  const isRestaurant = storeType === "restaurant";
  const supportsDeviceTracking = useSupportsDeviceTracking();
  const offersUnitTracking =
    supportsDeviceTracking || DEVICE_TRACKING_STORE_TYPES.includes(storeType) || Boolean(formData.unitTracking);
  const tracksStock = formData.trackStock !== false;
  const showModeChoice = storeType !== "pharmacy" || !tracksStock;
  const lockedByStock = tracksStock && formData.stockQuantity > 0;

  const description = t(tracksStock ? "stock_counted_hint" : "stock_not_counted_hint");

  return (
    <section className="flex flex-col gap-3.5">
      <h3 className="font-serif text-xl font-semibold">Stock</h3>
      {showModeChoice && (
        <div role="radiogroup" aria-label="Stock" className="flex gap-1 rounded-xl bg-slate-100 p-1 dark:bg-slate-800">
          {stockModes.map((mode) => {
            const checked = tracksStock === mode.tracks;
            const disabled = !mode.tracks && lockedByStock;
            return (
              <label
                key={mode.label}
                className={cn(
                  "flex h-10 flex-1 items-center justify-center rounded-lg text-sm transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring",
                  checked
                    ? "bg-white font-semibold text-foreground shadow-sm dark:bg-slate-900"
                    : "font-medium text-muted-foreground",
                  disabled ? "cursor-not-allowed opacity-50" : "cursor-pointer",
                )}
              >
                <input
                  type="radio"
                  name={groupName}
                  className="sr-only"
                  checked={checked}
                  disabled={disabled}
                  onChange={() => onInputChange("trackStock", mode.tracks)}
                />
                {mode.label}
              </label>
            );
          })}
        </div>
      )}
      {showModeChoice && lockedByStock && (
        <p className="text-xs text-muted-foreground">Sell or adjust the remaining stock to zero first.</p>
      )}
      <p className="text-sm text-muted-foreground">{description}</p>
      {tracksStock && !isRestaurant && !formData.isAddon && offersUnitTracking && (
        <ProductUnitTrackingField formData={formData} onChange={(value) => onInputChange("unitTracking", value)} />
      )}
      {tracksStock ? (
        <ProductPackagingFields formData={formData} onInputChange={onInputChange} />
      ) : (
        <UncountedItemFields formData={formData} onInputChange={onInputChange} isRestaurant={isRestaurant} />
      )}
    </section>
  );
}

function UncountedItemFields({ formData, onInputChange, isRestaurant }: Props & { isRestaurant: boolean }) {
  const { storeProfile } = useStore();
  const currency = storeProfile?.currency;
  const profit = profitPerSale(formData.sellingPrice, formData.defaultCostPrice);
  const materials = isRestaurant ? "ingredients" : "materials";

  const handleDefaultCostChange = (raw: string) => {
    const trimmed = raw.trim();
    if (trimmed === "") {
      onInputChange("defaultCostPrice", null);
      return;
    }
    const parsed = Number(trimmed);
    onInputChange("defaultCostPrice", Number.isFinite(parsed) && parsed >= 0 ? parsed : null);
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="grid grid-cols-1 items-end gap-4 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor="defaultCostPrice">
            Estimated cost per item <span className="font-normal text-muted-foreground">· optional</span>
          </Label>
          <CurrencyInput
            id="defaultCostPrice"
            symbol={getCurrencySymbol(currency)}
            value={formData.defaultCostPrice ?? ""}
            onChange={(e) => handleDefaultCostChange(e.target.value)}
            placeholder="e.g. 1100"
          />
        </div>
        {profit && (
          <div
            role="status"
            aria-label="Profit per sale"
            className="flex h-9 items-center justify-between gap-2 rounded-lg bg-emerald-50 px-3.5 dark:bg-emerald-950/40"
          >
            <span className="text-sm text-emerald-800 dark:text-emerald-300">Profit per sale</span>
            <span className="font-semibold text-emerald-900 dark:text-emerald-200">
              {profit.profit < 0 ? "−" : ""}
              {formatMetricCurrency(Math.abs(profit.profit), currency)} · {profit.marginPct}%
            </span>
          </div>
        )}
      </div>
      <p className="text-sm leading-relaxed text-muted-foreground">
        Your rough cost of {materials} and packaging, saved with each sale for profit reports. Leave blank if unsure.
        Don&apos;t also log these {materials} under Expenses, or they&apos;ll be counted twice.
      </p>
    </div>
  );
}
