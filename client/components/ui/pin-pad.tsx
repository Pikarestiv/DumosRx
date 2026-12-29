"use client";

import * as React from "react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Delete } from "lucide-react";
import { triggerHapticFeedback } from "@/lib/utils/haptics";

interface PinPadProps {
  value: string;
  onChange: (value: string) => void;
  maxLength?: number;
  className?: string;
  onSubmit?: (value: string) => void;
}

const KEY_SIZE =
  "size-14 [@media(max-height:700px)]:size-12 mx-auto rounded-full p-0";

const keepInputFocus = (e: React.MouseEvent) => e.preventDefault();

export function PinPad({
  value,
  onChange,
  maxLength = 4,
  className,
  onSubmit,
}: PinPadProps) {
  const handlePress = (digit: string) => {
    if (value.length < maxLength) {
      triggerHapticFeedback(10);
      const newValue = value + digit;
      onChange(newValue);
      if (newValue.length === maxLength && onSubmit) {
        // Passed explicitly rather than relying on the `value` prop:
        // Rationale: docs/CLIENT_COMMENTS.md#line-components-ui-pin-pad-tsx-L28
        onSubmit(newValue);
      }
    }
  };

  const handleDelete = () => {
    if (value.length > 0) {
      triggerHapticFeedback(12);
      onChange(value.slice(0, -1));
    }
  };

  const digits = [
    ["1", "2", "3"],
    ["4", "5", "6"],
    ["7", "8", "9"],
    [null, "0", "delete"],
  ];

  return (
    <div
      className={cn(
        "grid grid-cols-3 gap-x-4 gap-y-2 sm:gap-y-3 [@media(max-height:700px)]:gap-y-1.5 max-w-[280px] mx-auto",
        className,
      )}
    >
      {digits.flat().map((btn, index) => {
        if (btn === null) {
          return <div key={`empty-${index}`} />;
        }

        if (btn === "delete") {
          return (
            <Button
              key="delete"
              variant="ghost"
              size={null}
              className={cn(KEY_SIZE, "hover:bg-muted/50 active:bg-muted")}
              onMouseDown={keepInputFocus}
              onClick={handleDelete}
              type="button"
            >
              <Delete className="size-6 text-muted-foreground" />
              <span className="sr-only">Delete</span>
            </Button>
          );
        }

        return (
          <Button
            key={btn}
            variant="ghost"
            size={null}
            className={cn(
              KEY_SIZE,
              "text-2xl font-normal bg-card border border-muted-foreground/50 shadow-sm hover:bg-muted/50 active:bg-muted active:scale-95",
            )}
            onMouseDown={keepInputFocus}
            onClick={() => handlePress(btn)}
            type="button"
          >
            {btn}
          </Button>
        );
      })}
    </div>
  );
}
