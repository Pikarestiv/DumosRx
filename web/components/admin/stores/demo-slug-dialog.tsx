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
import { getAppURL } from "@/lib/constants";
import type { AdminStoreSummary } from "@/lib/types/admin";

const DEMO_SLUG_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/;

interface DemoSlugDialogProps {
  store: AdminStoreSummary | null;
  isPending: boolean;
  onOpenChange: (open: boolean) => void;
  onSave: (slug: string) => void;
}

export function DemoSlugDialog({ store, isPending, onOpenChange, onSave }: DemoSlugDialogProps) {
  const [slug, setSlug] = useState("");
  const [prevStoreId, setPrevStoreId] = useState<string | null>(null);

  if ((store?.id ?? null) !== prevStoreId) {
    setPrevStoreId(store?.id ?? null);
    setSlug(store?.demo_slug ?? "");
  }

  const trimmed = slug.trim();
  const isValid = trimmed === "" || (trimmed.length >= 3 && trimmed.length <= 40 && DEMO_SLUG_PATTERN.test(trimmed));

  return (
    <Dialog open={store !== null} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Memorable demo link</DialogTitle>
          <DialogDescription>
            Anyone who opens {getAppURL()}/start/{trimmed || "your-slug"} is signed in as the owner of {store?.name}.
            Works on development and staging servers only. Leave it empty to remove the link.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-2 py-2">
          <Label htmlFor="demo-slug">Slug</Label>
          <Input
            id="demo-slug"
            placeholder="demo-pharmacy"
            value={slug}
            onChange={(e) => setSlug(e.target.value.toLowerCase())}
            aria-invalid={!isValid}
          />
          {!isValid && (
            <p className="text-xs font-medium text-destructive">
              Use 3 to 40 lowercase letters, digits and single hyphens, not at the start or end.
            </p>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button disabled={!isValid || isPending} onClick={() => onSave(trimmed)}>
            {trimmed ? "Save & copy link" : "Remove link"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
