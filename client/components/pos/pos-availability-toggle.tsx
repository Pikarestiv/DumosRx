"use client";

import { useState } from "react";
import { Ban, CircleCheck } from "lucide-react";
import { toast } from "sonner";
import { useStore } from "@/lib/context/store-context";
import { useHasPermission } from "@/lib/hooks/use-permissions";
import { setProductAvailability } from "@/lib/db/queries/products";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";

export function AvailabilityToggle({
  productId,
  productName,
  isAvailable,
  isUntracked,
}: {
  productId: string;
  productName: string;
  isAvailable: boolean;
  isUntracked: boolean;
}) {
  const canToggle = useHasPermission("process_sales");
  const { t } = useStore();
  const [saving, setSaving] = useState(false);
  if (!canToggle || (!isUntracked && isAvailable)) return null;

  const label = t(isAvailable ? "mark_unavailable" : "mark_available");
  const Icon = isAvailable ? Ban : CircleCheck;

  const toggle = async () => {
    setSaving(true);
    try {
      await setProductAvailability(productId, !isAvailable);
    } catch {
      toast.error("Could not change availability. Please try again.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <TooltipProvider delayDuration={1000}>
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            aria-label={`${label}: ${productName}`}
            disabled={saving}
            onClick={() => void toggle()}
            className="absolute top-7 left-3 sm:top-16 sm:left-4 z-20 flex h-6 w-6 items-center justify-center rounded-full border bg-background/95 backdrop-blur-sm text-muted-foreground shadow-sm hover:text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
          >
            <Icon className="h-3.5 w-3.5" />
          </button>
        </TooltipTrigger>
        <TooltipContent side="top">
          <p className="text-xs">{label}</p>
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}
