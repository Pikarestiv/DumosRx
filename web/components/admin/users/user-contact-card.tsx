import { useState, type ReactNode } from "react";
import { Pencil } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { CARD_SURFACE, InfoRow, NOT_ADDED, SectionCard } from "@/components/admin/stores/details/store-page-primitives";
import { useUpdateUserProfileMutation } from "@/lib/api/admin-hooks-users";
import { cn } from "@/lib/utils";
import type { AdminUser } from "@/lib/types/admin";
import {
  buildUserProfileUpdate,
  toEditValues,
  validateUserProfileEdit,
  type UserProfileEditErrors,
  type UserProfileEditValues,
} from "./user-profile-edit-validation";

const FIELDS: Array<{ key: keyof UserProfileEditValues; label: string; type?: string; hint?: string; wide?: boolean }> = [
  { key: "first_name", label: "First name" },
  { key: "last_name", label: "Last name" },
  { key: "phone", label: "Phone", type: "tel", wide: true },
  { key: "email", label: "Email", type: "email", hint: "They sign in with this.", wide: true },
];

function ContactForm({ user, onDone }: { user: AdminUser; onDone: () => void }) {
  const [values, setValues] = useState(() => toEditValues(user));
  const [errors, setErrors] = useState<UserProfileEditErrors>({});
  const update = useUpdateUserProfileMutation();

  const save = () => {
    const found = validateUserProfileEdit(values, [], false);
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    const payload = buildUserProfileUpdate(user, values, false);
    if (Object.keys(payload).length === 0) return onDone();
    update.mutate(
      { id: user.id, payload },
      {
        onSuccess: () => {
          toast.success("Contact details saved");
          onDone();
        },
        onError: (error) => toast.error(error.message || "Could not save the contact details"),
      },
    );
  };

  return (
    <section aria-label="Edit contact details" className={cn(CARD_SURFACE, "space-y-4 border-indigo-500 p-5 sm:p-6 dark:border-indigo-400")}>
      <h2 className="text-xl font-bold text-slate-900 dark:text-white">Edit contact details</h2>
      <div className="grid gap-4 sm:grid-cols-2">
        {FIELDS.map((field) => (
          <div key={field.key} className={cn("grid gap-2", field.wide && "sm:col-span-2")}>
            <Label htmlFor={`contact-${field.key}`}>{field.label}</Label>
            <Input
              id={`contact-${field.key}`}
              type={field.type ?? "text"}
              className="h-11"
              value={values[field.key]}
              onChange={(event) => setValues((current) => ({ ...current, [field.key]: event.target.value }))}
            />
            {field.hint && <p className="text-sm text-slate-500 dark:text-slate-400">{field.hint}</p>}
            {errors[field.key] && <p className="text-sm font-medium text-rose-600 dark:text-rose-400">{errors[field.key]}</p>}
          </div>
        ))}
      </div>
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button variant="outline" className="h-11" onClick={onDone}>Cancel</Button>
        <Button className="h-11 bg-indigo-600 hover:bg-indigo-700" disabled={update.isPending} onClick={save}>
          {update.isPending ? "Saving…" : "Save changes"}
        </Button>
      </div>
    </section>
  );
}

export function UserContactCard({ user, canEdit, children }: { user: AdminUser; canEdit: boolean; children?: ReactNode }) {
  const [editing, setEditing] = useState(false);
  if (editing) return <ContactForm user={user} onDone={() => setEditing(false)} />;

  return (
    <SectionCard
      title="Contact details"
      action={
        canEdit && (
          <Button variant="outline" className="h-11 rounded-xl" onClick={() => setEditing(true)}>
            <Pencil className="h-4 w-4" aria-hidden />
            Edit
          </Button>
        )
      }
    >
      <dl>
        <InfoRow label="Phone">{user.phone || NOT_ADDED}</InfoRow>
        <InfoRow label="Email">{user.email}</InfoRow>
        {children}
      </dl>
    </SectionCard>
  );
}
