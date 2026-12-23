"use client";

import { useEffect, useState } from "react";
import { Copy, GripVertical, History, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn, formatCurrency } from "@/lib/utils";
import { expressionLine, liveAnswer } from "@/lib/pos/calculator/calculator-input";
import { plainFromAmount } from "@/lib/pos/calculator/calculator-math";
import { usePosCalculator } from "@/lib/store/use-pos-calculator";
import { useCalculatorKeyboard } from "@/lib/hooks/use-calculator-keyboard";
import { CalculatorKeypad } from "./calculator-keypad";
import { CalculatorHistory } from "./calculator-history";

export const COPIED_RESET_MS = 1500;

interface CalculatorContentProps {
  cartTotal: number;
  currencyCode?: string;
  compact: boolean;
  dragHandleProps?: React.HTMLAttributes<HTMLDivElement>;
}

function answerSize(text: string): string {
  if (text.length > 20) return "text-xl";
  if (text.length > 14) return "text-2xl";
  if (text.length > 10) return "text-3xl";
  return "text-4xl";
}

export function CalculatorContent({ cartTotal, currencyCode, compact, dragHandleProps }: CalculatorContentProps) {
  const { calc, history, view, press, insert, close, showView, clearHistory } = usePosCalculator();
  const [copied, setCopied] = useState(false);
  const onKeyDown = useCalculatorKeyboard(press, close);
  const answer = liveAnswer(calc);
  const isHistory = view === "history";

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), COPIED_RESET_MS);
    return () => clearTimeout(timer);
  }, [copied]);

  const copy = () => {
    if (!answer.plain) return;
    void navigator.clipboard?.writeText(answer.plain).then(() => setCopied(true), () => {});
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <div className="flex items-center gap-1">
        <div {...dragHandleProps} className={cn("flex flex-1 items-center gap-1.5 py-1", dragHandleProps && "cursor-grab touch-none active:cursor-grabbing")}>
          {dragHandleProps && <GripVertical aria-hidden="true" className="h-4 w-4 text-muted-foreground" />}
          <h2 className="text-base font-semibold text-foreground">{isHistory ? "History" : "Calculator"}</h2>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label="History"
          aria-pressed={isHistory}
          onClick={() => showView(isHistory ? "keypad" : "history")}
          className={cn("h-9 w-9 rounded-xl text-muted-foreground", isHistory && "bg-primary/10 text-primary hover:bg-primary/15 hover:text-primary")}
        >
          <History className="h-5 w-5" />
        </Button>
        <Button type="button" variant="ghost" size="icon" aria-label="Close calculator" onClick={close} className="h-9 w-9 rounded-xl text-muted-foreground">
          <X className="h-5 w-5" />
        </Button>
      </div>

      {isHistory ? (
        <CalculatorHistory history={history} onPick={insert} onClear={clearHistory} onBack={() => showView("keypad")} />
      ) : (
        <>
          <div
            tabIndex={0}
            data-calculator-display=""
            aria-label="Calculator display. Focus here to type with the keyboard."
            onKeyDown={onKeyDown}
            className="flex flex-col items-end gap-1 rounded-2xl border-2 border-border bg-muted/40 px-4 py-3 text-right tabular-nums outline-none focus:border-primary dark:bg-slate-800/60"
          >
            <span className="min-h-5 w-full break-all text-sm text-muted-foreground" data-testid="calculator-expression">
              {expressionLine(calc)}
            </span>
            <output
              aria-live="polite"
              aria-label="Answer"
              className={cn("w-full break-all font-semibold leading-tight", answer.error ? "text-lg text-destructive" : cn("text-foreground", answerSize(answer.text)))}
            >
              {answer.text}
            </output>
          </div>

          <div className="flex gap-2">
            {cartTotal > 0 && (
              <Button type="button" variant="outline" className="h-11 flex-1 rounded-xl tabular-nums" onClick={() => insert(plainFromAmount(cartTotal))}>
                Cart total <span className="font-semibold">{formatCurrency(cartTotal, currencyCode)}</span>
              </Button>
            )}
            <Button
              type="button"
              variant="outline"
              className={cn("h-11 rounded-xl", cartTotal > 0 ? "px-4" : "flex-1")}
              onClick={copy}
              disabled={!answer.plain}
            >
              <Copy className="h-4 w-4" />
              {copied ? "Copied" : "Copy"}
            </Button>
          </div>

          <CalculatorKeypad onPress={press} compact={compact} />
        </>
      )}
    </div>
  );
}
