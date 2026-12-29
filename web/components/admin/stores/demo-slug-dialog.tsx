"use client";

import { useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Loader2 } from "lucide-react";
import { getAppURL } from "@/lib/constants";
import { useStoreDemoSlug } from "@/lib/api/admin-hooks-stores";
import type { AdminStoreSummary } from "@/lib/types/admin";

const DEMO_SLUG_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/;

interface DemoSlugDialogProps {
  store: AdminStoreSummary | null;
  isPending: boolean;
  onOpenChange: (open: boolean) => void;
  onSave: (slug: string) => void;
}

export function DemoSlugDialog({ store, isPending, onOpenChange, onSave }: DemoSlugDialogProps) {
  const current = useStoreDemoSlug(store?.id ?? null);

  return (
    <Dialog open={store !== null} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Memorable demo link</DialogTitle>
          <DialogDescription>
            Anyone who opens the link is signed in as the owner of {store?.name}. Works on development and staging
            servers only. Leave it empty to remove the link.
          </DialogDescription>
        </DialogHeader>
        {current.isSuccess && store ? (
          <SlugForm
            key={store.id}
            initialSlug={current.data.slug ?? ""}
            isPending={isPending}
            onCancel={() => onOpenChange(false)}
            onSave={onSave}
          />
        ) : current.isError ? (
          <p className="py-2 text-sm font-medium text-destructive">
            {current.error instanceof Error ? current.error.message : "Could not read the current link."}
          </p>
        ) : (
          <div className="flex justify-center py-6">
            <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" aria-label="Loading the current link" />
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

interface SlugFormProps {
  initialSlug: string;
  isPending: boolean;
  onCancel: () => void;
  onSave: (slug: string) => void;
}

function SlugForm({ initialSlug, isPending, onCancel, onSave }: SlugFormProps) {
  const [slug, setSlug] = useState(initialSlug);
  const trimmed = slug.trim();
  const isValid = trimmed === "" || (trimmed.length >= 3 && trimmed.length <= 40 && DEMO_SLUG_PATTERN.test(trimmed));

  return (
    <>
      <div className="space-y-2 py-2">
        <Label htmlFor="demo-slug">Slug</Label>
        <Input
          id="demo-slug"
          placeholder="demo-pharmacy"
          value={slug}
          onChange={(e) => setSlug(e.target.value.toLowerCase())}
          aria-invalid={!isValid}
        />
        <p className="text-xs text-muted-foreground break-all">
          {getAppURL()}/start/{trimmed || "your-slug"}
        </p>
        {!isValid && (
          <p className="text-xs font-medium text-destructive">
            Use 3 to 40 lowercase letters, digits and single hyphens, not at the start or end.
          </p>
        )}
      </div>
      <DialogFooter>
        <Button variant="outline" onClick={onCancel}>
          Cancel
        </Button>
        <Button disabled={!isValid || isPending} onClick={() => onSave(trimmed)}>
          {trimmed ? "Save & copy link" : "Remove link"}
        </Button>
      </DialogFooter>
    </>
  );
}
