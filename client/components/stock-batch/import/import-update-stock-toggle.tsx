import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";

interface ImportUpdateStockToggleProps {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
}

export function ImportUpdateStockToggle({ checked, onCheckedChange }: ImportUpdateStockToggleProps) {
  return (
    <div className="flex items-start gap-2 rounded-md border border-border p-3">
      <Checkbox
        id="update-stock-for-matched"
        checked={checked}
        onCheckedChange={(value) => onCheckedChange(value === true)}
        className="mt-0.5"
      />
      <div className="grid gap-1">
        <Label htmlFor="update-stock-for-matched" className="text-sm font-medium cursor-pointer">
          Also update stock for existing products
        </Label>
        <p className="text-xs text-muted-foreground">
          Off by default so re-importing the same file never double-counts stock.
        </p>
      </div>
    </div>
  );
}
