import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { canChangeSignIn, firstName, isSignInOff, signInToggleLabel, useUserPermissions, type OpenUserDialog } from "@/hooks/use-user-menu-items";
import type { AdminUser } from "@/lib/types/admin";

export function PanelFooter({ children }: { children: ReactNode }) {
  return (
    <div className="sticky bottom-0 mt-auto flex flex-col gap-3 border-t border-slate-200 bg-white px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-8 dark:border-slate-800 dark:bg-slate-900">
      {children}
    </div>
  );
}

export function SignInToggleButton({ user, onDialog }: { user: AdminUser; onDialog: OpenUserDialog }) {
  const off = isSignInOff(user);
  return (
    <Button
      variant="outline"
      className={off ? "h-11 rounded-xl" : "h-11 rounded-xl border-rose-300 text-rose-700 hover:bg-rose-50 dark:border-rose-800 dark:text-rose-400 dark:hover:bg-rose-950"}
      onClick={() => onDialog(user, off ? "turn-on" : "turn-off")}
    >
      {signInToggleLabel(user)}
    </Button>
  );
}

export function OwnerPanelFooter({ user, onDialog }: { user: AdminUser; onDialog: OpenUserDialog }) {
  const can = useUserPermissions();
  if (!canChangeSignIn(user, can)) return null;
  const first = firstName(user);
  return (
    <PanelFooter>
      <p className="text-sm text-slate-500 dark:text-slate-400">
        {isSignInOff(user) ? `${first} can't sign in now.` : `Stops ${first} signing in, and locks tills set up with ${first}'s account.`}
      </p>
      <SignInToggleButton user={user} onDialog={onDialog} />
    </PanelFooter>
  );
}
