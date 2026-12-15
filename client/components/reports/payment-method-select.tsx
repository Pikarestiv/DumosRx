"use client";

import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

interface PaymentMethodSelectProps {
  value?: string;
  onChange: (paymentMethod: string | undefined) => void;
  className?: string;
}

export const PAYMENT_METHOD_OPTIONS = [
  { value: "cash", label: "Cash" },
  { value: "card", label: "POS / Card" },
  { value: "transfer", label: "Transfer" },
  { value: "credit", label: "On credit (owed)" },
  { value: "mixed", label: "Split" },
] as const;

export function paymentMethodLabel(value: string | undefined): string | undefined {
  return PAYMENT_METHOD_OPTIONS.find((option) => option.value === value)?.label;
}

// Filters a report/analytics query down to one payment method - maps to sales.payment_method.
// Rationale: docs/CLIENT_COMMENTS.md#block-components-reports-payment-method-select-tsx-L11
export function PaymentMethodSelect({ value, onChange, className }: PaymentMethodSelectProps) {
  return (
    <Select
      value={value ?? "all"}
      onValueChange={(v) => onChange(v === "all" ? undefined : v)}
    >
      <SelectTrigger className={className ?? "w-[150px] h-9 text-[13px]"} aria-label="Payment method">
        <SelectValue placeholder="Payment Method" />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value="all">All methods</SelectItem>
        {PAYMENT_METHOD_OPTIONS.map((option) => (
          <SelectItem key={option.value} value={option.value}>
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
