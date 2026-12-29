"use client";

import { useState, type FormEvent } from "react";
import { Loader2, WifiOff } from "lucide-react";
import { toast } from "sonner";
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
import type { RecentUser } from "@/lib/context/auth-context";
import { useOnline } from "@/lib/hooks/use-sync-summary";
import {
  PIN_RESET_DONE_MESSAGE,
  PIN_RESET_OFFLINE_MESSAGE,
  usePinReset,
} from "@/lib/hooks/use-pin-reset";

interface PinResetDialogProps {
  profile: RecentUser;
  onClose: () => void;
  onSignedIn?: () => void;
}

const digitsOnly = (value: string) => value.replace(/\D/g, "").slice(0, 4);

export function PinResetDialog({ profile, onClose, onSignedIn }: PinResetDialogProps) {
  const isOnline = useOnline();
  const { resetPin, isSubmitting } = usePinReset(profile);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [newPin, setNewPin] = useState("");
  const [confirmPin, setConfirmPin] = useState("");
  const [error, setError] = useState<string | null>(null);

  const canSubmit =
    isOnline && !isSubmitting && !!email.trim() && !!password && newPin.length === 4 && confirmPin.length === 4;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;
    if (newPin !== confirmPin) {
      setError("The two PINs don't match.");
      return;
    }

    setError(null);
    const outcome = await resetPin(email, password, newPin);
    if (!outcome.ok) {
      setError(outcome.message);
      return;
    }

    toast.success(PIN_RESET_DONE_MESSAGE);
    onClose();
    if (outcome.signedIn) onSignedIn?.();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && !isSubmitting && onClose()}>
      <DialogContent className="bg-background/95 backdrop-blur-sm border shadow-sm sm:max-w-md">
        <form onSubmit={(e) => void submit(e)} className="space-y-4">
          <DialogHeader>
            <DialogTitle>Reset your PIN</DialogTitle>
            <DialogDescription>Sign in with your DumosRx email and password.</DialogDescription>
          </DialogHeader>

          {!isOnline ? (
            <p role="alert" className="flex items-center gap-2 text-sm font-medium text-muted-foreground">
              <WifiOff className="h-4 w-4 shrink-0" />
              {PIN_RESET_OFFLINE_MESSAGE}
            </p>
          ) : (
            <div className="space-y-3">
              <div className="grid gap-2">
                <Label htmlFor="pin-reset-email">Email</Label>
                <Input
                  id="pin-reset-email"
                  type="email"
                  autoComplete="username"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                />
              </div>
              <div className="grid gap-2">
                <Label htmlFor="pin-reset-password">Password</Label>
                <Input
                  id="pin-reset-password"
                  type="password"
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="grid gap-2">
                  <Label htmlFor="pin-reset-new">New PIN</Label>
                  <Input
                    id="pin-reset-new"
                    type="password"
                    inputMode="numeric"
                    autoComplete="off"
                    maxLength={4}
                    value={newPin}
                    onChange={(e) => setNewPin(digitsOnly(e.target.value))}
                  />
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="pin-reset-confirm">Enter it again</Label>
                  <Input
                    id="pin-reset-confirm"
                    type="password"
                    inputMode="numeric"
                    autoComplete="off"
                    maxLength={4}
                    value={confirmPin}
                    onChange={(e) => setConfirmPin(digitsOnly(e.target.value))}
                  />
                </div>
              </div>
              {error && (
                <p role="alert" className="text-sm font-medium text-destructive">
                  {error}
                </p>
              )}
            </div>
          )}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose} disabled={isSubmitting}>
              Cancel
            </Button>
            <Button type="submit" disabled={!canSubmit}>
              {isSubmitting && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Save new PIN
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
