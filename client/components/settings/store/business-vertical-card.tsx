import { useState } from "react";
import { Button } from "@/components/ui/button";
import type { StoreType } from "@/lib/constants/store-types";
import { storeTypeOption } from "@/lib/store-type-switch";
import { SETTINGS_CARD_SURFACE, SettingsCardHeader, WRAP_ROW, WRAP_ROW_TEXT } from "@/components/settings/shared/settings-card";
import { BusinessTypeDialog } from "./business-type-dialog";

interface BusinessVerticalCardProps {
  storeType: StoreType;
  storeName: string;
  handleSwitchVertical: (type: StoreType) => void;
}

export function BusinessVerticalCard({ storeType, storeName, handleSwitchVertical }: BusinessVerticalCardProps) {
  const [open, setOpen] = useState(false);
  const current = storeTypeOption(storeType);

  return (
    <section aria-labelledby="business-type-heading" className={SETTINGS_CARD_SURFACE}>
      <SettingsCardHeader
        titleId="business-type-heading"
        title="Business type"
        description="Sets the labels and modules DumosRx uses at this branch. Each branch has its own."
      />
      <div className={`${WRAP_ROW} gap-4 px-5 py-5 sm:px-6`}>
        <div className={`${WRAP_ROW_TEXT} flex items-center gap-3.5`}>
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
            <current.icon aria-hidden className="h-5 w-5" />
          </span>
          <div className="min-w-0">
            <p className="font-semibold">{current.label}</p>
            <p className="mt-0.5 text-sm text-muted-foreground">Applies to {storeName || "this branch"}</p>
          </div>
        </div>
        <Button variant="outline" aria-label="Change business type" onClick={() => setOpen(true)} className="cursor-pointer">
          Change
        </Button>
      </div>
      <BusinessTypeDialog
        open={open}
        onOpenChange={setOpen}
        current={storeType}
        storeName={storeName || "this branch"}
        onConfirm={handleSwitchVertical}
      />
    </section>
  );
}
