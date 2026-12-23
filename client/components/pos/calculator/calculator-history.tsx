"use client";

import { Button } from "@/components/ui/button";
import { groupThousands } from "@/lib/pos/calculator/calculator-math";
import type { CalcHistoryEntry } from "@/lib/pos/calculator/calculator-input";

interface CalculatorHistoryProps {
  history: CalcHistoryEntry[];
  onPick: (plain: string) => void;
  onClear: () => void;
  onBack: () => void;
}

export function CalculatorHistory({ history, onPick, onClear, onBack }: CalculatorHistoryProps) {
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {history.length === 0 ? (
        <p className="flex flex-1 items-center justify-center py-12 text-sm text-muted-foreground">No calculations yet</p>
      ) : (
        <ul aria-label="Calculation history" className="min-h-0 flex-1 overflow-y-auto divide-y divide-border">
          {history.map((entry, index) => (
            <li key={`${index}-${entry.expression}`}>
              <button
                type="button"
                aria-label={`${entry.expression} = ${groupThousands(entry.result)}`}
                onClick={() => onPick(entry.result)}
                className="flex w-full flex-col items-end gap-0.5 rounded-xl px-2 py-3 text-right tabular-nums outline-none hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span className="text-sm text-muted-foreground break-all">{entry.expression} =</span>
                <span className="text-xl font-semibold text-foreground break-all">{groupThousands(entry.result)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="mt-2 flex gap-2 border-t border-border pt-3">
        <Button type="button" variant="outline" className="h-11 rounded-xl px-4" onClick={onClear} disabled={history.length === 0}>
          Clear
        </Button>
        <Button
          type="button"
          variant="ghost"
          className="h-11 flex-1 rounded-xl bg-primary/10 text-primary hover:bg-primary/15 hover:text-primary"
          onClick={onBack}
        >
          Back to keypad
        </Button>
      </div>
    </div>
  );
}
