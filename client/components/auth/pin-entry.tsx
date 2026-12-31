import * as React from "react";
import { RecentUser } from "@/lib/context/auth-context";
import { cn, getUserInitials } from "@/lib/utils";
import { Label } from "@/components/ui/label";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Loader2, Lock } from "lucide-react";
import { formatLockoutRemaining } from "@/lib/utils/login-lockout";
import { motion } from "framer-motion";
import {
  InputOTP,
  InputOTPGroup,
  InputOTPSlot,
} from "@/components/ui/input-otp";
import { PinPad } from "@/components/ui/pin-pad";
import { useIsTouchDevice } from "@/lib/hooks/use-is-touch-device";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { avatarAccentFor } from "@/lib/utils/recent-user-display";
import { PinResetDialog } from "@/components/auth/pin-reset-dialog";
import { canResetOwnPin } from "@/lib/hooks/use-pin-reset";

interface PinEntryProps {
  selectedUser: RecentUser;
  pin: string;
  setPin: (val: string) => void;
  isLoading: boolean;
  hasError: boolean;
  shake?: boolean;
  /** Milliseconds remaining on an active login-lockout for this user, or
   * null when not locked out. See lib/utils/login-lockout.ts. */
  lockoutRemainingMs?: number | null;
  handleLogin: (e: React.FormEvent) => void;
  onAutoSubmit: (pinValue: string) => void;
  onBack: () => void;
  onPinReset?: () => void;
}

export function PinEntry({
  selectedUser,
  pin,
  setPin,
  isLoading,
  hasError,
  shake = false,
  lockoutRemainingMs,
  handleLogin,
  onAutoSubmit,
  onBack,
  onPinReset,
}: PinEntryProps) {
  const isLockedOut = !!lockoutRemainingMs && lockoutRemainingMs > 0;
  // Touch capability decides this, not viewport width or user-agent sniffing:
  // Rationale: docs/CLIENT_COMMENTS.md#line-components-auth-pin-entry-tsx-L45
  const isTouchDevice = useIsTouchDevice();
  const [showForgotPin, setShowForgotPin] = React.useState(false);
  const accent = avatarAccentFor(selectedUser.id);
  const inputRef = React.useRef<HTMLInputElement>(null);
  const wasLockedOut = React.useRef(isLockedOut);

  React.useEffect(() => {
    if (wasLockedOut.current && !isLockedOut) inputRef.current?.focus();
    wasLockedOut.current = isLockedOut;
  }, [isLockedOut]);
  const [showPinReset, setShowPinReset] = React.useState(false);

  return (
    <motion.div
      initial={{ opacity: 0, x: 20 }}
      animate={{ opacity: 1, x: 0 }}
      exit={{ opacity: 0, x: 20 }}
      className="flex-1 flex flex-col justify-between sm:justify-start sm:gap-y-4"
    >
      <div className="flex flex-col items-center mb-2 gap-y-2 sm:gap-y-4">
        <Avatar
          className={cn(
            "h-12 w-12 shadow-md ring-1 ring-border/50",
            !isTouchDevice && "sm:h-16 sm:w-16",
          )}
        >
          <AvatarFallback
            className={cn("bg-muted/60 text-xl font-semibold", accent.text)}
          >
            {getUserInitials(selectedUser.first_name, selectedUser.last_name)}
          </AvatarFallback>
        </Avatar>

        <div className="text-center gap-y-1">
          <h2 className="text-xl font-semibold text-foreground">
            Welcome back, {selectedUser.first_name}
          </h2>
          <p className="text-sm font-medium text-muted-foreground">
            Enter your PIN to unlock
          </p>
        </div>
      </div>

      <form
        onSubmit={handleLogin}
        className="flex-1 flex flex-col justify-end sm:justify-start space-y-3 [@media(max-height:700px)]:space-y-2"
      >
        <div className="flex-1 flex flex-col justify-center sm:block">
          <Label htmlFor="pin" className="sr-only">
            PIN
          </Label>
          <motion.div
            className="flex justify-center mb-2 sm:mb-3"
            animate={shake ? { x: [-10, 10, -10, 10, -5, 5, 0] } : {}}
            transition={{ duration: 0.4 }}
          >
            <InputOTP
              ref={inputRef}
              id="pin"
              aria-label="PIN"
              aria-invalid={hasError || undefined}
              aria-describedby={hasError && !isLockedOut ? "pin-error" : undefined}
              maxLength={4}
              pattern="^[0-9]+$"
              value={pin}
              onChange={(value) => {
                setPin(value);
              }}
              onComplete={(value) => onAutoSubmit(value)}
              autoFocus={!isLockedOut}
              disabled={isLockedOut}
              inputMode={isTouchDevice ? "none" : "numeric"}
              autoComplete="off"
              containerClassName="gap-2"
            >
              <InputOTPGroup
                className={cn(
                  "gap-2 sm:gap-3 w-full max-w-[280px] justify-center mx-auto transition-opacity",
                  isLoading && "opacity-60 animate-pulse",
                )}
              >
                {[0, 1, 2, 3].map((idx) => (
                  <InputOTPSlot
                    key={idx}
                    index={idx}
                    className="flex-1 min-w-0 h-auto aspect-square max-w-[56px] [@media(max-height:700px)]:max-w-[48px] text-2xl sm:text-3xl font-semibold rounded-xl first:rounded-xl last:rounded-xl border border-muted-foreground/80 bg-card shadow-sm transition-all"
                  />
                ))}
              </InputOTPGroup>
            </InputOTP>
          </motion.div>
          <div className="flex min-h-5 items-center justify-center px-4 text-center text-sm">
            {isLockedOut ? (
              <div
                role="alert"
                className="flex items-center justify-center gap-2 font-medium text-destructive"
              >
                <Lock className="h-4 w-4 shrink-0" />
                Too many attempts. Try again in{" "}
                {formatLockoutRemaining(lockoutRemainingMs as number)}.
              </div>
            ) : isLoading ? (
              <div
                aria-live="polite"
                className="flex items-center justify-center gap-2 text-muted-foreground"
              >
                <Loader2 className="h-4 w-4 animate-spin" />
                Verifying...
              </div>
            ) : hasError ? (
              <div
                id="pin-error"
                role="alert"
                className="font-medium text-destructive"
              >
                Incorrect PIN. Please try again.
              </div>
            ) : null}
          </div>

          <div className="mt-2 text-center">
            <button
              type="button"
              className="text-[12px] font-semibold text-muted-foreground underline underline-offset-2 hover:text-foreground cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-ring rounded"
              onClick={() =>
                canResetOwnPin(selectedUser) ? setShowPinReset(true) : setShowForgotPin(true)
              }
            >
              Forgot PIN?
            </button>
          </div>
        </div>

        {isTouchDevice && !isLockedOut && (
          <div className="mt-auto">
            <PinPad value={pin} onChange={setPin} maxLength={4} />
          </div>
        )}

        <div className="flex justify-center pb-1">
          <button
            type="button"
            onClick={onBack}
            disabled={isLoading}
            className="min-h-11 rounded-md px-4 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50 disabled:cursor-not-allowed"
          >
            Switch user
          </button>
        </div>
      </form>

      <ConfirmDialog
        open={showForgotPin}
        onOpenChange={setShowForgotPin}
        title="Forgot your PIN?"
        variant="default"
        confirmLabel="Got it"
        hideCancel
        description={
          selectedUser.role === "store_owner" ? (
            <p className="text-left">
              Ask another admin on this store to set a new PIN for you. If
              there isn&apos;t one, contact DumosRx support.
            </p>
          ) : (
            <p className="text-left">
              Ask an admin to set a new PIN for you. They can sign in on this
              device, open <strong>Settings &rarr; Staff</strong> and edit your
              account. It works offline.
            </p>
          )
        }
        onConfirm={() => setShowForgotPin(false)}
      />

      {showPinReset && (
        <PinResetDialog
          profile={selectedUser}
          onClose={() => setShowPinReset(false)}
          onSignedIn={onPinReset}
        />
      )}
    </motion.div>
  );
}
