"use client";

import { Calculator } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { usePosCalculator } from "@/lib/store/use-pos-calculator";

export const CALCULATOR_SHORTCUT_LABEL = "Calculator (Alt + C)";

export function CalculatorButton({ className }: { className?: string }) {
  const isOpen = usePosCalculator((s) => s.isOpen);
  const toggle = usePosCalculator((s) => s.toggle);

  return (
    <TooltipProvider delayDuration={1000}>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            type="button"
            variant="outline"
            size="icon"
            aria-label="Calculator"
            aria-pressed={isOpen}
            onMouseDown={(e) => e.preventDefault()}
            onClick={toggle}
            className={cn(
              "h-10 w-10 shrink-0 rounded-xl transition-colors",
              isOpen
                ? "border-primary bg-primary/10 text-primary hover:bg-primary/15 hover:text-primary dark:border-primary dark:bg-primary/15"
                : "border-border/50 bg-background text-muted-foreground hover:text-accent-foreground",
              className,
            )}
          >
            <Calculator className="h-5 w-5" />
          </Button>
        </TooltipTrigger>
        <TooltipContent side="bottom" className="hidden md:block">
          <p className="text-xs">{CALCULATOR_SHORTCUT_LABEL}</p>
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}
