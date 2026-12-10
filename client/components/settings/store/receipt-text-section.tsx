"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { EditableSection } from "@/components/settings/shared/editable-section";
import { useStore } from "@/lib/context/store-context";

interface ReceiptText {
  tagline: string;
  footer1: string;
  footer2: string;
}

interface ReceiptTextSectionProps {
  value: ReceiptText;
  onSaved: (value: ReceiptText) => void;
}

const FIELDS: { key: keyof ReceiptText; label: string; placeholder: string }[] = [
  { key: "tagline", label: "Tagline", placeholder: "e.g. Your trusted neighbourhood pharmacy" },
  { key: "footer1", label: "Footer line 1", placeholder: "e.g. TIN 12345678 or your return policy" },
  { key: "footer2", label: "Footer line 2", placeholder: "e.g. Thank you for your patronage!" },
];

export function ReceiptTextSection({ value, onSaved }: ReceiptTextSectionProps) {
  const { updateStoreProfile } = useStore();
  const [draft, setDraft] = useState<ReceiptText | null>(null);
  const isEditing = draft !== null;
  const isDirty = isEditing && FIELDS.some(({ key }) => draft[key] !== value[key]);

  return (
    <EditableSection
      title="Receipt text"
      description="Printed above and below the items. Both footer lines are optional."
      isEditing={isEditing}
      isDirty={isDirty}
      onEdit={() => setDraft(value)}
      onCancel={() => setDraft(null)}
      onSave={() => {
        if (!draft) return;
        void updateStoreProfile({
          receipt_tagline: draft.tagline,
          receipt_header: draft.footer1,
          receipt_footer: draft.footer2,
        });
        onSaved(draft);
        toast.success("Receipt text saved");
        setDraft(null);
      }}
      view={
        <dl className="divide-y divide-slate-100 dark:divide-slate-800">
          {FIELDS.map(({ key, label }) => (
            <div key={key} className="grid grid-cols-[8rem_1fr] gap-4 py-3 first:pt-0 last:pb-0 sm:grid-cols-[10rem_1fr]">
              <dt className="text-sm text-muted-foreground">{label}</dt>
              <dd className={value[key] ? "text-sm" : "text-sm text-muted-foreground"}>{value[key] || "Not set"}</dd>
            </div>
          ))}
        </dl>
      }
      form={
        <div className="grid gap-4">
          {FIELDS.map(({ key, label, placeholder }) => (
            <div key={key} className="grid gap-2">
              <Label htmlFor={`receipt-${key}`}>{label}</Label>
              <Input
                id={`receipt-${key}`}
                value={draft?.[key] ?? ""}
                placeholder={placeholder}
                onChange={(event) => setDraft((current) => current && { ...current, [key]: event.target.value })}
              />
            </div>
          ))}
        </div>
      }
    />
  );
}
