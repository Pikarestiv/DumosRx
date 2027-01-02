import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { UnitSelect } from "./unit-select";
import { perBulkLabel, unitPlural } from "./add-product-form-state";
import type { Product } from "./types";

interface Props {
  formData: Product;
  onInputChange: (field: keyof Product, value: string | number | boolean | null) => void;
}

export function ProductPackagingFields({ formData, onInputChange }: Props) {
  const baseUnit = formData.baseUnit || "";
  const bulkUnit = formData.bulkUnit || "";

  return (
    <div className="flex flex-col gap-4 rounded-xl border border-slate-200 bg-slate-50 p-3.5 sm:p-4 dark:border-slate-800 dark:bg-slate-800/40">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
        <div className="col-span-2 space-y-1.5 md:col-span-1">
          <Label htmlFor="baseUnit">Sold and counted in</Label>
          <UnitSelect
            id="baseUnit"
            value={baseUnit}
            onValueChange={(val) => onInputChange("baseUnit", val)}
            placeholder="e.g. Bottle"
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="bulkUnit">
            Bought in <span className="font-normal text-muted-foreground">· optional</span>
          </Label>
          <UnitSelect
            id="bulkUnit"
            value={bulkUnit}
            onValueChange={(val) => onInputChange("bulkUnit", val)}
            placeholder="e.g. Crate"
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="unitsPerBulk">{perBulkLabel(baseUnit, bulkUnit)}</Label>
          <Input
            id="unitsPerBulk"
            type="number"
            inputMode="numeric"
            min="1"
            value={formData.unitsPerBulk}
            onChange={(e) => onInputChange("unitsPerBulk", parseInt(e.target.value) || 1)}
            onFocus={(e) => e.target.select()}
          />
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2.5">
        <Label htmlFor="reorderLevel">Warn me when stock falls to</Label>
        <Input
          id="reorderLevel"
          type="number"
          inputMode="numeric"
          min="0"
          className="w-22 bg-white placeholder:text-muted-foreground/60 dark:bg-slate-900"
          value={formData.reorderLevel || ""}
          onChange={(e) => onInputChange("reorderLevel", parseInt(e.target.value) || 0)}
          placeholder="e.g. 10"
        />
        <span className="text-sm text-muted-foreground">{unitPlural(baseUnit)}</span>
      </div>
      <div className="flex flex-wrap items-center gap-2.5">
        <Label htmlFor="maxStockLevel">
          Maximum stock <span className="font-normal text-muted-foreground">· optional</span>
        </Label>
        <Input
          id="maxStockLevel"
          type="number"
          inputMode="numeric"
          min="0"
          step="1"
          className="w-22 bg-white placeholder:text-muted-foreground/60 dark:bg-slate-900"
          value={formData.maxStockLevel ?? ""}
          onChange={(e) => onInputChange("maxStockLevel", e.target.value === "" ? null : Number(e.target.value))}
          placeholder="e.g. 50"
        />
        <span className="text-sm text-muted-foreground">{unitPlural(baseUnit)}</span>
      </div>
    </div>
  );
}
