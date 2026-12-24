"use client";

import { useEffect, useState } from "react";
import { Copy, MessageCircle, TriangleAlert } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { whatsappLink } from "@/lib/storefront-product";
import { formatDateSafe } from "@/lib/utils/date-utils";
import type { SignInResult } from "@/hooks/use-help-sign-in";

const until = (iso: string) => formatDateSafe(iso, "dd/MM/yyyy HH:mm", "");

function heading(result: SignInResult): string {
  if (result.kind === "code") return `Code ready, works until ${until(result.expiresAt)}`;
  if (result.kind === "password") return `Reset link sent to ${result.email}`;
  return result.expiresAt ? `Link ready, works until ${until(result.expiresAt)}` : "Demo link ready. It works until you make a new one.";
}

async function copy(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast.success("Copied");
  } catch {
    toast.info("Your browser blocked copying", { description: "Select the text in the box and copy it yourself." });
  }
}

const expiresAt = (result: SignInResult) => (result.kind === "password" ? null : result.expiresAt);

function useExpired(at: string | null): boolean {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!at) return;
    const tick = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(tick);
  }, [at]);
  return at !== null && new Date(at).getTime() <= now;
}

interface HelpSignInResultProps {
  result: SignInResult;
  whatsapp?: string | null;
  renewing: boolean;
  onRenew: () => void;
}

export function HelpSignInResult({ result, whatsapp, renewing, onRenew }: HelpSignInResultProps) {
  const expired = useExpired(expiresAt(result));
  const secret = result.kind === "link" ? result.url : result.kind === "code" ? result.code : null;
  const whatsappHref = secret ? whatsappLink(whatsapp, secret) : null;

  if (expired) {
    return (
      <div className="space-y-3 rounded-2xl border border-amber-300 bg-amber-50 p-4 dark:border-amber-900 dark:bg-amber-950">
        <p role="status" className="text-sm font-semibold text-amber-800 dark:text-amber-300">
          {result.kind === "code" ? "This code has expired." : "This link has expired."}
        </p>
        <Button variant="outline" className="h-11 font-semibold" disabled={renewing} onClick={onRenew}>
          Make a new one
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-3 rounded-2xl border border-primary/30 bg-primary/5 p-4">
      <p role="status" className="text-sm font-semibold text-primary">{heading(result)}</p>
      {secret && (
        <p
          className={
            result.kind === "code"
              ? "font-mono text-2xl font-extrabold tracking-[0.25em] text-slate-900 select-all dark:text-white"
              : "font-mono text-sm break-all text-slate-900 select-all dark:text-slate-100"
          }
        >
          {secret}
        </p>
      )}
      {result.kind === "link" && result.mismatch && (
        <p className="flex gap-2 text-sm text-amber-800 dark:text-amber-300">
          <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          {result.mismatch}
        </p>
      )}
      {secret && (
        <div className="flex flex-col gap-2 sm:flex-row">
          {whatsappHref && (
            <Button asChild className="h-11 font-semibold">
              <a href={whatsappHref} target="_blank" rel="noopener noreferrer">
                <MessageCircle className="h-4 w-4" aria-hidden />
                Send on WhatsApp
              </a>
            </Button>
          )}
          <Button variant="outline" className="h-11 font-semibold" onClick={() => void copy(secret)}>
            <Copy className="h-4 w-4" aria-hidden />
            Copy
          </Button>
        </div>
      )}
    </div>
  );
}
