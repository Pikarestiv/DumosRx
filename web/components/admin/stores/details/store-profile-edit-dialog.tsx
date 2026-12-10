"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useUpdateAdminStoreProfileMutation } from "@/lib/api/admin-hooks-stores";
import { STORE_TYPES } from "@/lib/constants/store-types";
import type { AdminStoreDetail } from "@/lib/types/admin";
import {
  buildStoreProfileUpdate,
  toStoreEditValues,
  validateStoreProfileEdit,
  type StoreProfileEditErrors,
  type StoreProfileEditValues,
} from "./store-profile-edit-validation";

const INPUT_CLASS =
  "bg-slate-50 dark:bg-slate-800/50 border-slate-200 dark:border-slate-800 rounded-xl h-10";
const LABEL_CLASS =
  "text-slate-600 dark:text-slate-400 font-bold uppercase text-[10px] tracking-widest";

const TEXT_FIELDS: Array<{
  key: keyof StoreProfileEditValues;
  label: string;
  type?: string;
}> = [
  { key: "name", label: "Store Name" },
  { key: "location", label: "Location" },
  { key: "address", label: "Address" },
  { key: "phone", label: "Phone" },
  { key: "email", label: "Email", type: "email" },
  { key: "currency", label: "Currency" },
  { key: "timezone", label: "Timezone" },
  { key: "vat_percentage", label: "VAT (%)", type: "number" },
  { key: "pcn_license", label: "PCN Licence" },
  { key: "registration_number", label: "Registration No." },
];

export function StoreProfileEditDialog({
  store,
  open,
  onOpenChange,
}: {
  store: AdminStoreDetail;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const updateMutation = useUpdateAdminStoreProfileMutation();
  const sessionKey = `${open}:${store.id}:${store.name}:${store.store_type ?? ""}`;
  const [formState, setFormState] = useState<{
    key: string;
    values: StoreProfileEditValues;
    errors: StoreProfileEditErrors;
  }>(() => ({ key: sessionKey, values: toStoreEditValues(store), errors: {} }));

  const active =
    formState.key === sessionKey
      ? formState
      : { key: sessionKey, values: toStoreEditValues(store), errors: {} };

  const setField = (key: keyof StoreProfileEditValues, value: string) => {
    setFormState({
      key: sessionKey,
      values: { ...active.values, [key]: value },
      errors: active.errors,
    });
  };

  const handleSave = async () => {
    const errors = validateStoreProfileEdit(active.values);
    if (Object.keys(errors).length > 0) {
      setFormState({ key: sessionKey, values: active.values, errors });
      return;
    }

    const payload = buildStoreProfileUpdate(store, active.values);
    if (Object.keys(payload).length === 0) {
      onOpenChange(false);
      return;
    }

    try {
      await updateMutation.mutateAsync({ storeId: store.id, payload });
      toast.success("Store profile updated");
      onOpenChange(false);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to update store profile");
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Edit Store Profile</DialogTitle>
          <DialogDescription>
            Update core store profile details for {store.name}.
          </DialogDescription>
        </DialogHeader>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 py-2">
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor="store-profile-type" className={LABEL_CLASS}>
              Store Type
            </Label>
            <Select
              value={active.values.store_type}
              onValueChange={(value) => setField("store_type", value)}
            >
              <SelectTrigger id="store-profile-type" className={INPUT_CLASS}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {STORE_TYPES.map((opt) => (
                  <SelectItem key={opt.value} value={opt.value}>
                    {opt.label}
                  </SelectItem>
                ))}
                {active.values.store_type === "retail" && (
                  <SelectItem value="retail">Retail (Legacy)</SelectItem>
                )}
              </SelectContent>
            </Select>
            {active.errors.store_type ? (
              <p className="text-xs font-semibold text-rose-500">{active.errors.store_type}</p>
            ) : null}
          </div>

          {TEXT_FIELDS.map((field) => {
            const errorMsg = active.errors[field.key];
            return (
              <div key={field.key} className="space-y-1.5">
                <Label htmlFor={`store-profile-${field.key}`} className={LABEL_CLASS}>
                  {field.label}
                </Label>
                <Input
                  id={`store-profile-${field.key}`}
                  type={field.type ?? "text"}
                  step={field.type === "number" ? "any" : undefined}
                  className={INPUT_CLASS}
                  value={active.values[field.key]}
                  onChange={(e) => setField(field.key, e.target.value)}
                />
                {errorMsg ? (
                  <p className="text-xs font-semibold text-rose-500">{errorMsg}</p>
                ) : null}
              </div>
            );
          })}
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            type="button"
            disabled={updateMutation.isPending}
            onClick={() => void handleSave()}
          >
            {updateMutation.isPending ? "Saving..." : "Save Changes"}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
