import { useId } from "react";
import { Info } from "lucide-react";
import { useStore } from "@/lib/context/store-context";
import { cn } from "@/lib/utils";
import type { Product } from "./types";

interface Props {
  formData: Product;
  onInputChange: (field: keyof Product, value: string | number | boolean | null) => void;
  isAddonLocked: boolean;
}

export function ProductKindPicker({ formData, onInputChange, isAddonLocked }: Props) {
  const { storeType, t } = useStore();
  const groupName = useId();
  const labelId = useId();
  const isAddon = formData.isAddon === true;
  if (storeType !== "restaurant" && !isAddon) return null;

  const noun = t("product");
  const nounLower = noun.toLowerCase();
  const isRestaurant = storeType === "restaurant";
  const choices = [
    {
      value: false,
      title: noun,
      short: "Sold on its own",
      detail: isRestaurant ? "Sold on its own, e.g. Jollof rice, Chapman" : "Sold on its own",
      disabled: false,
    },
    {
      value: true,
      title: "Add-on",
      short: `Extra on a ${nounLower}`,
      detail: `Only sold as an extra on a ${nounLower}${isRestaurant ? ", e.g. Extra cheese" : ""}`,
      disabled: isAddonLocked && !isAddon,
    },
  ];

  return (
    <div className="flex flex-col gap-2.5">
      <span id={labelId} className="text-sm font-semibold">
        What are you adding?
      </span>
      <div role="radiogroup" aria-labelledby={labelId} className="grid grid-cols-2 gap-3">
        {choices.map((choice) => {
          const checked = isAddon === choice.value;
          return (
            <label
              key={choice.title}
              className={cn(
                "flex items-start gap-3 rounded-xl border-2 px-3.5 py-3 sm:px-4 sm:py-3.5 transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring",
                checked
                  ? "border-primary bg-primary/5"
                  : "border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900",
                choice.disabled ? "cursor-not-allowed opacity-50" : "cursor-pointer",
              )}
            >
              <input
                type="radio"
                name={groupName}
                checked={checked}
                disabled={choice.disabled}
                onChange={() => onInputChange("isAddon", choice.value)}
                className="mt-0.5 size-4 shrink-0 accent-primary max-sm:sr-only"
              />
              <span className="flex flex-col gap-0.5 text-left">
                <span className="text-base font-semibold">{choice.title}</span>
                <span className="text-xs text-muted-foreground sm:hidden">{choice.short}</span>
                <span className="hidden text-sm leading-snug text-muted-foreground sm:inline">{choice.detail}</span>
              </span>
            </label>
          );
        })}
      </div>
      {isAddonLocked && !isAddon && (
        <p className="text-xs text-muted-foreground">Remove linked add-ons before marking this item as an add-on.</p>
      )}
      {isAddon && (
        <div className="flex items-start gap-2.5 rounded-lg border border-primary/20 bg-primary/5 px-3.5 py-3">
          <Info className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
          <p className="text-sm leading-relaxed text-foreground">
            {isRestaurant
              ? "This won't show on the main menu. After saving, link it to dishes from each dish's Add-ons list."
              : `This won't be sold on its own. After saving, link it to ${t("products").toLowerCase()} from each one's Add-ons list.`}{" "}
            Add-ons can&apos;t have add-ons of their own.
          </p>
        </div>
      )}
    </div>
  );
}
