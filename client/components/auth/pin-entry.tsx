import * as React from "react";
import { RecentUser } from "@/lib/context/auth-context";
import { cn, getUserInitials } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { ArrowLeft, Loader2, Lock } from "lucide-react";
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
import { PinResetDialog } from "@/components/auth/pin-reset-dialog";
import { canResetOwnPin } from "@/lib/hooks/use-pin-reset";

interface PinEntryProps {
  selectedUser: RecentUser;
  pin: string;
  setPin: (val: string) => void;
  isLoading: boolean;
  hasError: boolean;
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
  const [showPinReset, setShowPinReset] = React.useState(false);

  return (
    <motion.div
      initial={{ opacity: 0, x: 20 }}
      animate={{ opacity: 1, x: 0 }}
      exit={{ opacity: 0, x: 20 }}
      className="flex-1 flex flex-col justify-between sm:justify-start sm:gap-y-6"
    >
      <div className="flex flex-col items-center mb-4 gap-y-2 sm:gap-y-5 pb-0 sm:pb-2">
        <Avatar className="h-12 w-12 sm:h-16 sm:w-16 shadow-md ring-1 ring-border/50">
          <AvatarFallback className="bg-primary/10 text-primary text-xl font-medium">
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
        className="flex-1 flex flex-col justify-end sm:justify-start space-y-4 sm:space-y-4"
      >
        <div className="flex-1 flex flex-col justify-center sm:block sm:space-y-2">
          <Label htmlFor="pin" className="sr-only">
            PIN
          </Label>
          <motion.div
            className="flex justify-center mb-0 sm:mb-6"
            animate={hasError ? { x: [-10, 10, -10, 10, -5, 5, 0] } : {}}
            transition={{ duration: 0.4 }}
          >
            <InputOTP
              // `id` is forwarded by OTPInput onto the real <input>, so the
              // <Label htmlFor="pin"> above actually resolves to it.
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
                    className="flex-1 min-w-0 h-auto aspect-square max-w-[56px] text-2xl sm:text-3xl font-semibold rounded-xl border border-border/60 shadow-sm transition-all focus-visible:ring-1 focus-visible:ring-primary focus-visible:border-primary"
                  />
                ))}
              </InputOTPGroup>
            </InputOTP>
          </motion.div>
          {isLockedOut ? (
            <div
              role="alert"
              className="flex items-center justify-center gap-2 text-sm font-medium text-destructive text-center px-4"
            >
              <Lock className="h-4 w-4 shrink-0" />
              Too many attempts. Try again in{" "}
              {formatLockoutRemaining(lockoutRemainingMs as number)}.
            </div>
          ) : isLoading ? (
            <div
              aria-live="polite"
              className="flex items-center justify-center gap-2 text-sm text-muted-foreground"
            >
              <Loader2 className="h-4 w-4 animate-spin" />
              Verifying...
            </div>
          ) : hasError ? (
            // The shake animation alone conveyed nothing to assistive tech.
            <div
              id="pin-error"
              role="alert"
              className="flex items-center justify-center gap-2 text-sm font-medium text-destructive text-center px-4"
            >
              Incorrect PIN. Please try again.
            </div>
          ) : null}

          <div className="mt-3 text-center">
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
          <div className="mt-auto mb-3">
            <PinPad
              value={pin}
              onChange={setPin}
              maxLength={4}
              onSubmit={onAutoSubmit}
            />
          </div>
        )}

        <div className="pt-1 pb-2 sm:pt-4 sm:pb-0 flex">
          <Button
            type="button"
            variant="outline"
            className="w-full h-11 rounded-lg border-border font-medium hover:bg-muted/50 hover:text-foreground hover:font-bold max-w-[280px] mx-auto"
            onClick={onBack}
            disabled={isLoading}
          >
            <ArrowLeft className="mr-2 h-4 w-4" /> Back
          </Button>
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
          <div className="space-y-2 text-left">
            <p>
              A PIN can only be reset by an admin on this store — it is stored
              hashed on the device and can&apos;t be recovered or emailed.
            </p>
            <p>
              Ask an admin to open <strong>Settings &rarr; Staff</strong>, edit
              your account and set a new PIN. They can do it on this device,
              offline.
            </p>
          </div>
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
