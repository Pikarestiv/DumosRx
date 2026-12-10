import { Pencil, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { SettingsState } from "@/hooks/use-settings";
import { cn } from "@/lib/utils";
import {
  SECTION_DIVIDER,
  SETTINGS_CARD_SURFACE,
  SettingsCardHeader,
} from "@/components/settings/shared/settings-card";

export const BUSINESS_PROFILE_DESCRIPTION =
  "Used by this store only. Shown on receipts, reports and your public storefront.";

interface ViewFieldProps {
  label: string;
  helper?: string;
  value: string;
  addLabel: string;
  onAdd: () => void;
}

function ViewField({ label, helper, value, addLabel, onAdd }: ViewFieldProps) {
  return (
    <div className="min-w-0">
      <p className="text-sm font-medium text-slate-700 dark:text-slate-300">{label}</p>
      {helper && <p className="mt-0.5 text-xs text-muted-foreground">{helper}</p>}
      {value ? (
        <p className="mt-1.5 break-words text-sm">{value}</p>
      ) : (
        <Button variant="link" className="mt-1 h-auto p-0 text-sm font-medium cursor-pointer" onClick={onAdd}>
          + {addLabel}
        </Button>
      )}
    </div>
  );
}

function ViewGroup({ title, last, children }: { title: string; last?: boolean; children: React.ReactNode }) {
  return (
    <div className={cn("flex flex-col gap-3.5 px-5 py-5 sm:px-6", !last && SECTION_DIVIDER)}>
      <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">{title}</h3>
      {children}
    </div>
  );
}

export const REGISTRATION_NUMBER_LABEL = "Business registration number";
export const REGISTRATION_NUMBER_HELPER = "Your company or business registration number, if you have one";

export function BusinessProfileView({
  s,
  onEdit,
  onAddField,
  children,
}: {
  s: SettingsState;
  onEdit: () => void;
  onAddField: (fieldId: string) => void;
  children?: React.ReactNode;
}) {
  return (
    <section aria-labelledby="business-profile-heading" className={SETTINGS_CARD_SURFACE}>
      <SettingsCardHeader
        titleId="business-profile-heading"
        title="Business profile"
        description={BUSINESS_PROFILE_DESCRIPTION}
        action={
          <Button variant="outline" aria-label="Edit business profile" onClick={onEdit} className="cursor-pointer">
            <Pencil className="h-4 w-4" />
            Edit
          </Button>
        }
      />

      <div className={cn("flex items-center gap-4 px-5 py-5 sm:px-6", SECTION_DIVIDER)}>
        {s.localLogo ? (
          <img
            src={s.localLogo}
            alt="Business logo"
            className="h-18 w-18 shrink-0 rounded-xl border bg-white object-contain p-1"
          />
        ) : (
          <button
            type="button"
            onClick={() => onAddField("business-logo")}
            className="flex h-18 w-18 shrink-0 cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border-2 border-dashed border-slate-300 bg-slate-50 text-xs font-medium text-primary hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800/50 dark:hover:bg-slate-800"
          >
            <Plus className="h-5 w-5" />
            Add logo
          </button>
        )}
        <div className="min-w-0">
          <p className="text-xs font-medium text-muted-foreground">Business name</p>
          <p className="mt-0.5 break-words text-xl font-semibold">{s.localName}</p>
        </div>
      </div>

      <ViewGroup title="Contact">
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          <ViewField label="Address" value={s.localAddress} addLabel="Add address" onAdd={() => onAddField("address")} />
          <ViewField label="Phone number" value={s.localPhone} addLabel="Add phone" onAdd={() => onAddField("phone")} />
          <ViewField label="Email" value={s.localEmail} addLabel="Add email" onAdd={() => onAddField("email")} />
        </div>
      </ViewGroup>

      <ViewGroup title="Registration & tax" last>
        <div className="grid gap-5 sm:grid-cols-2">
          <ViewField
            label={REGISTRATION_NUMBER_LABEL}
            helper={REGISTRATION_NUMBER_HELPER}
            value={s.localRegistrationNumber}
            addLabel="Add registration number"
            onAdd={() => onAddField("registration-number")}
          />
          <ViewField
            label="Tax ID (TIN)"
            helper="Printed on the Tax Invoice receipt"
            value={s.localTaxNumber}
            addLabel="Add TIN"
            onAdd={() => onAddField("tax-number")}
          />
        </div>
      </ViewGroup>
      {children}
    </section>
  );
}
