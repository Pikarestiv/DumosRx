import { useState } from "react";
import { Loader2, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { usePlatformRoleOptions } from "@/hooks/use-platform-role-options";
import { useCreatePlatformAdminMutation } from "@/lib/api/admin-hooks-users";
import { MOBILE_SHEET_DIALOG } from "@/lib/admin/mobile-sheet-dialog";
import { cn } from "@/lib/utils";
import { ConfirmSuperAdminDialog } from "./confirm-super-admin-dialog";
import { validateUserProfileEdit, type UserProfileEditErrors, type UserProfileEditValues } from "./user-profile-edit-validation";

const EMPTY: UserProfileEditValues = { first_name: "", last_name: "", email: "", phone: "", role: "agent" };

const FIELDS: Array<{ key: keyof UserProfileEditValues; label: string; type?: string; placeholder?: string }> = [
  { key: "first_name", label: "First name" },
  { key: "last_name", label: "Last name" },
  { key: "email", label: "Email", type: "email", placeholder: "They sign in with this" },
  { key: "phone", label: "Phone", type: "tel", placeholder: "Optional" },
];

export function AddToTeamDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const options = usePlatformRoleOptions(open);
  const create = useCreatePlatformAdminMutation();
  const [values, setValues] = useState(EMPTY);
  const [errors, setErrors] = useState<UserProfileEditErrors>({});
  const [confirming, setConfirming] = useState<UserProfileEditValues | null>(null);

  const close = (next: boolean) => {
    if (!next) {
      setValues(EMPTY);
      setErrors({});
    }
    onOpenChange(next);
  };

  const send = (form: UserProfileEditValues) => {
    const phone = form.phone.trim();
    const body = { first_name: form.first_name.trim(), last_name: form.last_name.trim(), email: form.email.trim(), role: form.role, ...(phone ? { phone } : {}) };
    create.mutate(body, {
      onSuccess: (response) => {
        setConfirming(null);
        if ((response as { invited?: boolean } | null)?.invited === false) {
          toast.warning("Account made, but the email didn't send. Use Reset password to send it again.");
        } else {
          toast.success(`Invite sent to ${body.email}`);
        }
        close(false);
      },
      onError: (error) => {
        setConfirming(null);
        toast.error(error.message || "Could not add them to your team");
      },
    });
  };

  const submit = () => {
    const found = validateUserProfileEdit(values, options.map((option) => option.value));
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    if (values.role === "super_admin") setConfirming(values);
    else send(values);
  };

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent showCloseButton={false} className={cn("max-h-[90dvh] gap-5 overflow-y-auto rounded-3xl border bg-background/95 shadow-sm backdrop-blur-sm sm:max-w-xl", MOBILE_SHEET_DIALOG)}>
        <DialogClose asChild>
          <Button variant="ghost" size="icon" aria-label="Close" className="absolute top-4 right-4 h-11 w-11 rounded-xl bg-slate-100 dark:bg-slate-800">
            <X className="h-5 w-5" aria-hidden />
          </Button>
        </DialogClose>
        <DialogHeader className="pr-12 text-left">
          <DialogTitle className="text-2xl font-bold">Add to your team</DialogTitle>
          <DialogDescription>They get an email with a link to set their own password.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-4 sm:grid-cols-2">
          {FIELDS.map((field) => (
            <div key={field.key} className="grid gap-2">
              <Label htmlFor={`add-team-${field.key}`}>{field.label}</Label>
              <Input
                id={`add-team-${field.key}`}
                type={field.type ?? "text"}
                placeholder={field.placeholder}
                className="h-11"
                value={values[field.key]}
                onChange={(event) => setValues((current) => ({ ...current, [field.key]: event.target.value }))}
              />
              {errors[field.key] && <p className="text-sm font-medium text-rose-600 dark:text-rose-400">{errors[field.key]}</p>}
            </div>
          ))}
        </div>
        <div className="grid gap-2">
          <Label id="add-team-role">Role</Label>
          <RadioGroup aria-labelledby="add-team-role" value={values.role} onValueChange={(role) => setValues((current) => ({ ...current, role }))}>
            {options.map((option) => (
              <Label
                key={option.value}
                htmlFor={`add-team-role-${option.value}`}
                className={cn(
                  "flex cursor-pointer items-start gap-3 rounded-2xl border border-slate-200 p-4 font-normal dark:border-slate-800",
                  values.role === option.value && "border-indigo-500 bg-indigo-50/60 dark:border-indigo-400 dark:bg-indigo-950/40",
                )}
              >
                <RadioGroupItem id={`add-team-role-${option.value}`} value={option.value} className="mt-1" />
                <span className="space-y-1">
                  <span className="block font-semibold text-slate-900 dark:text-white">{option.label}</span>
                  <span className="block text-sm leading-relaxed text-slate-600 dark:text-slate-400">{option.description}</span>
                </span>
              </Label>
            ))}
          </RadioGroup>
          {errors.role && <p className="text-sm font-medium text-rose-600 dark:text-rose-400">{errors.role}</p>}
        </div>
        <DialogFooter className="gap-2">
          <Button variant="outline" className="h-11" onClick={() => close(false)}>Cancel</Button>
          <Button className="h-11 bg-indigo-600 hover:bg-indigo-700" disabled={create.isPending} onClick={submit}>
            {create.isPending && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
            Send invite
          </Button>
        </DialogFooter>
      </DialogContent>
      <ConfirmSuperAdminDialog pendingSuperAdmin={confirming} loading={create.isPending} onCancel={() => setConfirming(null)} onConfirm={send} />
    </Dialog>
  );
}
