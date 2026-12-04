"use client";

import { useState } from "react";
import { Check, Copy, Globe } from "lucide-react";
import { Button } from "@/components/ui/button";
import { recommendedBrowser } from "@/lib/utils/platform";

const ADVICE = {
  safari: "Open this link in Safari on your iPhone or iPad.",
  chrome: "Open this link in Chrome on your Android phone.",
  edge: "Open this link in Microsoft Edge (Chrome works too).",
} as const;

export function OpenInBrowser() {
  const [copyState, setCopyState] = useState<"idle" | "copied" | "failed">("idle");
  const browser = recommendedBrowser(navigator.userAgent, navigator.maxTouchPoints);

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopyState("copied");
    } catch {
      setCopyState("failed");
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center px-4">
      <div className="w-full max-w-sm space-y-4 bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-sm p-6 text-center">
        <Globe className="mx-auto h-10 w-10 text-primary" />
        <h1 className="font-serif text-xl font-bold">Open in your browser</h1>
        <p className="text-sm text-muted-foreground">
          This app&apos;s built-in browser can&apos;t keep you signed in. {ADVICE[browser]}
        </p>
        <p className="text-sm text-muted-foreground">
          Tap the menu and choose &quot;Open in browser&quot;, or copy the link and paste it there.
        </p>
        <Button className="w-full" onClick={() => void copyLink()}>
          {copyState === "copied" ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
          {copyState === "copied" ? "Link copied" : "Copy link"}
        </Button>
        {copyState === "failed" && (
          <p className="break-all select-all rounded-xl border p-2 text-xs">{window.location.href}</p>
        )}
      </div>
    </div>
  );
}
