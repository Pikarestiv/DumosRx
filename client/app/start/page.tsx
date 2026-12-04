"use client";

import { Loader2, ShieldAlert } from "lucide-react";
import { useDemoLinkSignIn } from "./use-demo-link-sign-in";

export default function DemoPage() {
  const { error, syncProgress, syncStatus } = useDemoLinkSignIn();

  if (error) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 px-4 text-center">
        <ShieldAlert className="h-10 w-10 text-destructive" />
        <p className="font-semibold">{error}</p>
        <p className="text-sm text-muted-foreground">Ask the person who shared it for a new link.</p>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-3 px-4 text-center">
      <Loader2 className="h-8 w-8 animate-spin text-primary" />
      <p className="font-semibold">Opening the demo store</p>
      <p className="text-sm text-muted-foreground" aria-live="polite">
        {syncProgress > 0 ? syncStatus : "Signing you in..."}
      </p>
    </div>
  );
}
