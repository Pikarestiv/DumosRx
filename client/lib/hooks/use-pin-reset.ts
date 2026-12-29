import { useCallback, useState } from "react";
import { useAuth, type RecentUser } from "@/lib/context/auth-context";
import { resetPinWithPassword } from "@/lib/api/pin-reset";
import { mirrorServerResetPin } from "@/lib/db/queries/auth";
import { logAction } from "@/lib/db/local-database";
import { AUDIT_ACTIONS } from "@/lib/db/audit-actions";
import {
  checkLoginLockout,
  formatLockoutRemaining,
  recordLoginFailure,
  recordLoginSuccess,
} from "@/lib/utils/login-lockout";

export const PIN_RESET_OFFLINE_MESSAGE = "Connect to the internet to reset your PIN.";
export const PIN_RESET_DONE_MESSAGE = "PIN changed. Your other devices use it after their next sync.";

export type PinResetOutcome =
  | { ok: true; signedIn: boolean }
  | { ok: false; message: string };

export function canResetOwnPin(profile: Pick<RecentUser, "role">): boolean {
  return profile.role === "store_owner";
}

const passwordCounterKey = (userId: string) => `pin-reset:${userId}`;

export function usePinReset(profile: RecentUser) {
  const { login } = useAuth();
  const [isSubmitting, setIsSubmitting] = useState(false);

  const resetPin = useCallback(
    async (email: string, password: string, newPin: string): Promise<PinResetOutcome> => {
      if (!navigator.onLine) return { ok: false, message: PIN_RESET_OFFLINE_MESSAGE };

      const counterKey = passwordCounterKey(profile.id);
      const lockout = checkLoginLockout(counterKey);
      if (lockout.locked) {
        return {
          ok: false,
          message: `Too many wrong passwords. Try again in ${formatLockoutRemaining(lockout.remainingMs)}.`,
        };
      }

      setIsSubmitting(true);
      try {
        const result = await resetPinWithPassword(email, password, newPin, profile.id);

        switch (result.kind) {
          case "wrong_password":
            recordLoginFailure(counterKey);
            return { ok: false, message: "That email and password don't match." };
          case "wrong_account":
            return { ok: false, message: `That login isn't for ${profile.first_name}` };
          case "throttled":
            return { ok: false, message: "Too many attempts. Wait a minute and try again." };
          case "unreachable":
            return { ok: false, message: PIN_RESET_OFFLINE_MESSAGE };
          case "failed":
            return { ok: false, message: "Your PIN wasn't changed. Please try again." };
          case "reset":
            break;
        }

        recordLoginSuccess(counterKey);
        recordLoginSuccess(profile.username);
        await mirrorServerResetPin(profile.id, newPin).catch((e) =>
          console.error("PIN reset saved online but not on this device yet", e),
        );
        await logAction(AUDIT_ACTIONS.PIN_RESET, "users", profile.id, {
          username: profile.username,
        }, undefined, undefined, profile.id).catch(() => {});

        const signedIn = await login(profile.username, newPin).catch(() => false);
        return { ok: true, signedIn };
      } finally {
        setIsSubmitting(false);
      }
    },
    [login, profile],
  );

  return { resetPin, isSubmitting };
}
