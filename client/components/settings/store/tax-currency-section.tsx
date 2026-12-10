"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { EditableSection, ReadOnlyField } from "@/components/settings/shared/editable-section";
import { CURRENCIES, DEFAULT_CURRENCY_CODE, getCurrencyByCode } from "@/lib/constants/currencies";
import { useStore } from "@/lib/context/store-context";

const DEFAULT_VAT = "7.5";

export function formatVat(vat: string) {
  const value = parseFloat(vat);
  return !value ? "Not charged" : `${value}% added at checkout`;
}

export function TaxCurrencySection() {
  const { storeProfile, updateStoreProfile } = useStore();
  const savedCurrency = storeProfile?.currency || DEFAULT_CURRENCY_CODE;
  const savedVat = storeProfile?.vat_percentage?.toString() ?? DEFAULT_VAT;
  const [isEditing, setIsEditing] = useState(false);
  const [currency, setCurrency] = useState(savedCurrency);
  const [vat, setVat] = useState(savedVat);

  const vatNumber = parseFloat(vat);
  const vatIsValid = vat.trim() === "" || (Number.isFinite(vatNumber) && vatNumber >= 0 && vatNumber <= 100);
  const currencyInfo = getCurrencyByCode(savedCurrency);

  return (
    <EditableSection
      title="Tax & currency"
      description="Used for prices, checkout and reports at this branch."
      isEditing={isEditing}
      isDirty={currency !== savedCurrency || vat !== savedVat}
      canSave={vatIsValid}
      onEdit={() => {
        setCurrency(savedCurrency);
        setVat(savedVat);
        setIsEditing(true);
      }}
      onCancel={() => setIsEditing(false)}
      onSave={() => {
        void updateStoreProfile({ currency, vat_percentage: parseFloat(vat) || 0 });
        toast.success("Tax & currency saved");
        setIsEditing(false);
      }}
      view={
        <div className="grid gap-5 sm:grid-cols-2">
          <ReadOnlyField label="Currency" value={`${currencyInfo.name} (${currencyInfo.symbol})`} />
          <ReadOnlyField label="VAT" value={formatVat(savedVat)} />
        </div>
      }
      form={
        <div className="grid gap-5 sm:grid-cols-2">
          <div className="grid gap-2">
            <Label htmlFor="currency">Currency</Label>
            <Select value={currency} onValueChange={setCurrency}>
              <SelectTrigger id="currency" className="w-full">
                <SelectValue placeholder="Select currency" />
              </SelectTrigger>
              <SelectContent>
                {CURRENCIES.map((c) => (
                  <SelectItem key={c.code} value={c.code}>
                    {c.name} ({c.symbol})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="grid gap-2">
            <Label htmlFor="vat">VAT (%)</Label>
            <Input
              id="vat"
              type="number"
              inputMode="decimal"
              step="0.1"
              min="0"
              max="100"
              value={vat}
              aria-invalid={!vatIsValid}
              onChange={(e) => setVat(e.target.value)}
              placeholder="e.g. 7.5"
            />
            <p className="text-xs text-muted-foreground">
              Added on top of each sale&apos;s subtotal. Leave at 0 if you don&apos;t charge VAT or your prices already include it.
            </p>
          </div>
        </div>
      }
    />
  );
}
