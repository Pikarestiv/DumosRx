"use client";

import { Loader2, ShieldAlert } from "lucide-react";
import { useSignInLink } from "./use-sign-in-link";
import { OpenInBrowser } from "./open-in-browser";

export default function StartPage() {
  const { error, inAppBrowser, syncProgress, syncStatus } = useSignInLink();

  if (inAppBrowser) return <OpenInBrowser />;

  if (error) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 px-4 text-center">
        <ShieldAlert className="h-10 w-10 text-destructive" />
        <p className="font-semibold">{error}</p>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-3 px-4 text-center">
      <Loader2 className="h-8 w-8 animate-spin text-primary" />
      <p className="font-semibold">Opening your store</p>
      <p className="text-sm text-muted-foreground" aria-live="polite">
        {syncProgress > 0 ? syncStatus : "Signing you in..."}
      </p>
    </div>
  );
}
