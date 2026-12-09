import { useState } from "react";
import type React from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useStore } from "@/lib/context/store-context";
import { AddonConflictError, useSaveProductMutation } from "@/lib/hooks/use-save-product-mutation";
import { getCurrencySymbol } from "@/lib/utils";
import { buildProductPayload, emptyProductForm, type EditableAddonRow } from "./add-product-form-state";
import { CurrencyInput } from "./currency-input";

interface Props {
  onCreated: (row: EditableAddonRow) => void;
  onCancel: () => void;
}

export function MenuItemAddonQuickCreate({ onCreated, onCancel }: Props) {
  const { storeType, storeProfile } = useStore();
  const save = useSaveProductMutation();
  const [name, setName] = useState("");
  const [price, setPrice] = useState("");

  const create = () => {
    const trimmed = name.trim();
    if (!trimmed || save.isPending) return;
    const id = crypto.randomUUID();
    const form = {
      ...emptyProductForm({ isAddon: true }, storeType),
      name: trimmed,
      sellingPrice: parseFloat(price) || 0,
    };
    save.mutate(
      { payload: buildProductPayload(form, { id, addons: [] }) },
      {
        onSuccess: () => {
          toast.success(`Add-on "${trimmed}" created and linked`);
          onCreated({ addon_product_id: id, name: trimmed, default_price: form.sellingPrice, price_override: null });
        },
        onError: (error) => {
          console.error("Failed to create add-on:", error);
          toast.error(error instanceof AddonConflictError ? error.message : "Failed to create the add-on.");
        },
      },
    );
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    e.stopPropagation();
    create();
  };

  return (
    <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3.5 dark:border-slate-800 dark:bg-slate-800/40">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,1fr)_10.5rem]">
        <div className="space-y-1.5">
          <Label htmlFor="newAddonName">New add-on name</Label>
          <Input
            id="newAddonName"
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="e.g. Extra cheese"
            className="bg-white dark:bg-slate-900"
          />
        </div>
        <div className="space-y-1.5">
          <Label htmlFor="newAddonPrice">Default price</Label>
          <CurrencyInput
            id="newAddonPrice"
            symbol={getCurrencySymbol(storeProfile?.currency)}
            value={price}
            onChange={(e) => setPrice(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="500"
            className="bg-white dark:bg-slate-900"
          />
        </div>
      </div>
      <div className="flex justify-end gap-2">
        <Button type="button" variant="ghost" onClick={onCancel} disabled={save.isPending}>
          Cancel
        </Button>
        <Button type="button" onClick={create} disabled={!name.trim() || save.isPending}>
          {save.isPending && <Loader2 className="mr-2 size-4 animate-spin" />}
          Create &amp; link
        </Button>
      </div>
    </div>
  );
}
