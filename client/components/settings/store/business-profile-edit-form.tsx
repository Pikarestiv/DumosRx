import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import type { SettingsState } from "@/hooks/use-settings";
import type { BusinessInfoEditor } from "@/hooks/use-business-info-editor";
import { cn } from "@/lib/utils";
import { SECTION_DIVIDER, SETTINGS_CARD_SURFACE, SettingsCardHeader } from "@/components/settings/shared/settings-card";
import {
  BUSINESS_PROFILE_DESCRIPTION,
  REGISTRATION_NUMBER_HELPER,
  REGISTRATION_NUMBER_LABEL,
} from "./business-profile-view";
import { BusinessLogoField } from "./business-logo-field";
import { DiscardChangesDialog } from "./discard-changes-dialog";

function FormSection({ title, description, last, children }: { title: string; description: string; last?: boolean; children: ReactNode }) {
  return (
    <div className={cn("flex flex-col gap-4 p-5 sm:p-6 md:flex-row md:gap-10", !last && SECTION_DIVIDER)}>
      <div className="md:w-56 md:shrink-0">
        <h3 className="text-sm font-semibold">{title}</h3>
        <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{description}</p>
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-5">{children}</div>
    </div>
  );
}

interface TextFieldProps {
  id: string;
  label: ReactNode;
  value: string;
  onChange: (value: string) => void;
  focusFieldId: string | null;
  placeholder?: string;
  helper?: string;
  type?: string;
  className?: string;
}

function TextField({ id, label, value, onChange, focusFieldId, placeholder, helper, type, className }: TextFieldProps) {
  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      <Label htmlFor={id}>{label}</Label>
      <Input id={id} type={type} value={value} placeholder={placeholder} autoFocus={focusFieldId === id} onChange={(e) => onChange(e.target.value)} />
      {helper && <span className="text-xs text-muted-foreground">{helper}</span>}
    </div>
  );
}

export function BusinessProfileEditForm({ s, editor }: { s: SettingsState; editor: BusinessInfoEditor }) {
  const { focusFieldId } = editor;
  const nameIsBlank = !s.localName.trim();

  return (
    <>
      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          if (!nameIsBlank) editor.save();
        }}
        className={cn(SETTINGS_CARD_SURFACE, "overflow-hidden border-primary/60 ring-4 ring-primary/10")}
      >
        <SettingsCardHeader title="Edit business profile" description={BUSINESS_PROFILE_DESCRIPTION} />

        <FormSection title="Identity" description="How your business appears to customers.">
          <TextField
            id="store-name"
            label={<>Business name <span className="text-destructive">*</span></>}
            value={s.localName}
            onChange={s.setLocalName}
            focusFieldId={focusFieldId}
            className="max-w-md"
          />
          <BusinessLogoField
            logo={s.localLogo}
            autoFocus={focusFieldId === "business-logo"}
            onUpload={s.handleLogoUpload}
            onRemove={s.handleRemoveLogo}
          />
        </FormSection>

        <FormSection title="Contact" description="How customers reach you. Address and phone print on receipts when switched on in Receipt Settings.">
          <div className="flex max-w-md flex-col gap-1.5">
            <Label htmlFor="address">Address</Label>
            <Textarea
              id="address"
              rows={2}
              value={s.localAddress}
              placeholder="Street, town, state"
              autoFocus={focusFieldId === "address"}
              onChange={(e) => s.setLocalAddress(e.target.value)}
            />
          </div>
          <div className="grid gap-5 sm:grid-cols-2 lg:max-w-2xl">
            <TextField id="phone" type="tel" label="Phone number" value={s.localPhone} onChange={s.setLocalPhone} focusFieldId={focusFieldId} placeholder="e.g. +234 803 000 0000" />
            <TextField id="email" type="email" label="Email" value={s.localEmail} onChange={s.setLocalEmail} focusFieldId={focusFieldId} placeholder="hello@yourbusiness.com" />
          </div>
        </FormSection>

        <FormSection title="Registration & tax" description="Your TIN prints on the Tax Invoice receipt. Leave blank if you don't have them yet." last>
          <div className="grid gap-5 sm:grid-cols-2 lg:max-w-2xl">
            <TextField id="registration-number" label={REGISTRATION_NUMBER_LABEL} value={s.localRegistrationNumber} onChange={s.setLocalRegistrationNumber} focusFieldId={focusFieldId} helper={REGISTRATION_NUMBER_HELPER} />
            <TextField id="tax-number" label="Tax ID (TIN)" value={s.localTaxNumber} onChange={s.setLocalTaxNumber} focusFieldId={focusFieldId} placeholder="12345678-0001" helper="Needed if you charge VAT" />
          </div>
        </FormSection>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 bg-slate-50 px-5 py-4 sm:px-6 dark:border-slate-800 dark:bg-slate-900/60">
          <span className="flex items-center gap-2 text-sm text-muted-foreground">
            {editor.isDirty && (
              <>
                <span aria-hidden className="h-2 w-2 rounded-full bg-amber-500" />
                Unsaved changes
              </>
            )}
          </span>
          <div className="flex gap-2.5">
            <Button type="button" variant="outline" onClick={editor.requestCancel} className="cursor-pointer">
              Cancel
            </Button>
            <Button type="submit" disabled={nameIsBlank} className="cursor-pointer">
              Save changes
            </Button>
          </div>
        </div>
      </form>
      <DiscardChangesDialog
        open={editor.isConfirmingDiscard}
        onKeepEditing={editor.keepEditing}
        onDiscard={editor.discardChanges}
      />
    </>
  );
}
