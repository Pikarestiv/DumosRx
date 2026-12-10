"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { useCurrentUser, useUpdateProfileMutation } from "@/lib/hooks/use-current-user";
import { useAuth } from "@/lib/context/auth-context";
import { EditableSection, ReadOnlyField } from "@/components/settings/shared/editable-section";
import { SETTINGS_CARD_SURFACE } from "@/components/settings/shared/settings-card";

type EditableKey = "first_name" | "last_name" | "phone";

const EDITABLE: { key: EditableKey; label: string }[] = [
  { key: "first_name", label: "First name" },
  { key: "last_name", label: "Last name" },
  { key: "phone", label: "Phone" },
];

export function ProfileSettings() {
  const { user: localUser } = useAuth();
  const { data: user, isLoading, isError } = useCurrentUser();
  const updateProfile = useUpdateProfileMutation();
  const [draft, setDraft] = useState<Record<EditableKey, string> | null>(null);

  const saved: Record<EditableKey, string> = {
    first_name: user?.first_name || "",
    last_name: user?.last_name || "",
    phone: user?.phone || "",
  };
  const username = user?.username || localUser?.username || "";
  const email = user?.email || localUser?.email || "";
  const isDirty = draft !== null && EDITABLE.some(({ key }) => draft[key] !== saved[key]);

  if (isError) {
    return (
      <div className={`${SETTINGS_CARD_SURFACE} p-8 text-center text-sm text-destructive`}>
        Failed to load your account details. Check your connection and try again.
      </div>
    );
  }

  if (isLoading) {
    return <Skeleton className="h-64 w-full rounded-3xl" />;
  }

  const handleSave = async () => {
    if (!draft) return;
    try {
      await updateProfile.mutateAsync({
        first_name: draft.first_name.trim(),
        last_name: draft.last_name.trim(),
        phone: draft.phone.trim() || null,
      });
      toast.success("Profile updated");
      setDraft(null);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Failed to update profile");
    }
  };

  return (
    <EditableSection
      title="Your details"
      description="Your name and how to reach you."
      isEditing={draft !== null}
      isDirty={isDirty}
      canSave={!updateProfile.isPending}
      onEdit={() => setDraft(saved)}
      onCancel={() => setDraft(null)}
      onSave={() => void handleSave()}
      view={
        <div className="grid gap-5 sm:grid-cols-2">
          {EDITABLE.map(({ key, label }) => (
            <ReadOnlyField key={key} label={label} value={saved[key]} />
          ))}
          <ReadOnlyField label="Username" value={username} mono />
          <ReadOnlyField label="Email" value={email} />
        </div>
      }
      form={
        <div className="grid gap-5 sm:grid-cols-2">
          {EDITABLE.map(({ key, label }) => (
            <div key={key} className="grid gap-2">
              <Label htmlFor={key}>{label}</Label>
              <Input
                id={key}
                value={draft?.[key] ?? ""}
                onChange={(e) => setDraft((current) => current && { ...current, [key]: e.target.value })}
              />
            </div>
          ))}
          <div>
            <ReadOnlyField label="Username" value={username} mono />
            <p className="mt-1 text-xs text-muted-foreground">Used to sign in at checkout.</p>
          </div>
          <div>
            <ReadOnlyField label="Email" value={email} />
            <p className="mt-1 text-xs text-muted-foreground">Emails can&apos;t be changed.</p>
          </div>
        </div>
      }
    />
  );
}
