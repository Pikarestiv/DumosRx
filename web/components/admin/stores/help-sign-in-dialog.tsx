"use client";

import { useState } from "react";
import { Loader2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { HelpSignInResult } from "@/components/admin/stores/help-sign-in-result";
import { useHelpSignIn, type SignInOption } from "@/hooks/use-help-sign-in";
import { MOBILE_SHEET_DIALOG } from "@/lib/admin/mobile-sheet-dialog";
import { checkHasPermission, useAdminAuthStore } from "@/lib/store/use-admin-auth-store";
import { cn } from "@/lib/utils";
import type { AdminStoreSummary } from "@/lib/types/admin";

const TITLES: Record<SignInOption, string> = {
  link: "Sign-in link",
  demo: "Demo link",
  code: "Till re-link code",
  password: "New password",
};

const MAKE_LABELS: Record<SignInOption, string> = {
  link: "Make sign-in link",
  demo: "Show demo link",
  code: "Make code",
  password: "Send reset link",
};

function describe(option: SignInOption, linkMinutes: number | null): string {
  switch (option) {
    case "link":
      return `Opens the owner's account without a password. Works once${linkMinutes ? `, for ${linkMinutes} minutes` : ""}.`;
    case "demo":
      return "A lasting link to this test store. Anyone with it signs in as the owner until you make a new one.";
    case "code":
      return "A one-time code, good for 15 minutes, that signs a till back in to this store without the owner's password. It only works on a till that already has this store on it, not a new or wiped browser.";
    case "password":
      return "Sends the owner a link to choose a new one. Their current password keeps working until they use it.";
  }
}

export interface HelpSignInDialogProps {
  store: AdminStoreSummary | null;
  isOpen: boolean;
  onOpenChange: (open: boolean) => void;
  preset?: SignInOption;
}

export function HelpSignInDialog({ store, isOpen, onOpenChange, preset }: HelpSignInDialogProps) {
  const { user } = useAdminAuthStore();
  const help = useHelpSignIn(store, {
    canImpersonate: checkHasPermission(user, "impersonate_store"),
    canResetPasswords: checkHasPermission(user, "reset_user_passwords"),
  }, preset);
  const [confirmingNewDemo, setConfirmingNewDemo] = useState(false);
  const noEmail = store?.owner_has_email === false;
  const option = help.option;

  const close = (open: boolean) => {
    if (!open) help.clear();
    onOpenChange(open);
  };

  const showMake = option !== null && !help.result && !(option === "password" && noEmail);
  const sentTo = store?.owner_phone || "the owner";

  return (
    <Dialog open={isOpen} onOpenChange={close}>
      <DialogContent
        showCloseButton={false}
        className={cn("gap-5 rounded-3xl border bg-background/95 shadow-sm backdrop-blur-sm sm:max-w-xl", MOBILE_SHEET_DIALOG)}
      >
        <DialogClose asChild>
          <Button variant="ghost" size="icon" aria-label="Close" className="absolute top-4 right-4 h-11 w-11 rounded-xl bg-slate-100 dark:bg-slate-800">
            <X className="h-5 w-5" aria-hidden />
          </Button>
        </DialogClose>
        <DialogHeader className="pr-12 text-left">
          <DialogTitle className="font-serif text-2xl font-bold">Help them sign in</DialogTitle>
          <DialogDescription>{store ? `${store.owner}, ${store.name}` : ""}</DialogDescription>
        </DialogHeader>

        {store?.owner_id === null && (
          <p className="text-sm text-slate-600 dark:text-slate-400">This store has no owner account, so there is no one to help sign in.</p>
        )}

        <RadioGroup
          value={option ?? ""}
          onValueChange={(value) => help.pick(value as SignInOption)}
          aria-label="How to help them sign in"
        >
          {help.options.map((each) => (
            <Label
              key={each}
              htmlFor={`help-sign-in-${each}`}
              className={cn(
                "flex cursor-pointer items-start gap-3 rounded-2xl border border-slate-200 p-4 font-normal dark:border-slate-800",
                option === each && "border-primary bg-primary/5",
              )}
            >
              <RadioGroupItem id={`help-sign-in-${each}`} value={each} className="mt-1" />
              <span className="space-y-1">
                <span className="block font-semibold text-slate-900 dark:text-white">{TITLES[each]}</span>
                <span className="block text-sm leading-relaxed text-slate-600 dark:text-slate-400">
                  {describe(each, help.linkMinutes)}
                </span>
                {each === "password" && noEmail && (
                  <span className="block text-sm font-medium text-amber-800 dark:text-amber-300">No email on file</span>
                )}
              </span>
            </Label>
          ))}
        </RadioGroup>

        {(showMake || option === "demo") && (
          <div className="flex flex-col gap-2 sm:flex-row">
            {showMake && (
              <Button className="h-11 font-semibold" disabled={help.isPending} onClick={() => help.make()}>
                {help.isPending && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
                {MAKE_LABELS[option]}
              </Button>
            )}
            {option === "demo" && (
              <Button variant="outline" className="h-11 font-semibold" disabled={help.isPending} onClick={() => setConfirmingNewDemo(true)}>
                Make a new demo link
              </Button>
            )}
          </div>
        )}

        {help.result && (
          <HelpSignInResult result={help.result} whatsapp={store?.owner_whatsapp} renewing={help.isPending} onRenew={() => help.make()} />
        )}

        {option && (
          <p className="text-sm text-slate-600 dark:text-slate-400">
            {option === "password"
              ? "Your name goes in the activity log."
              : `Anyone with this ${option === "code" ? "code" : "link"} can get in, so send it only to ${sentTo}. Your name goes in the activity log.`}
          </p>
        )}

        <DialogFooter>
          <Button variant="outline" className="h-11 w-full font-semibold sm:w-auto" onClick={() => close(false)}>
            Done
          </Button>
        </DialogFooter>
      </DialogContent>

      <ConfirmDialog
        open={confirmingNewDemo}
        onOpenChange={setConfirmingNewDemo}
        title="Make a new demo link?"
        description={`Every demo link already shared for ${store?.name ?? "this store"} stops working.`}
        confirmLabel="Make new link"
        onConfirm={() => help.make(true)}
      />
    </Dialog>
  );
}
