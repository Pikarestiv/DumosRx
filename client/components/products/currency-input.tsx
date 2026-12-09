import type { ComponentProps } from "react";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

interface CurrencyInputProps extends ComponentProps<typeof Input> {
  symbol: string;
}

export function CurrencyInput({ symbol, className, ...props }: CurrencyInputProps) {
  return (
    <div className="relative">
      <span
        aria-hidden="true"
        className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground"
      >
        {symbol}
      </span>
      <Input
        type="number"
        inputMode="decimal"
        min="0"
        step="any"
        className={cn(symbol.length > 1 ? "pl-12" : "pl-8", className)}
        {...props}
      />
    </div>
  );
}
