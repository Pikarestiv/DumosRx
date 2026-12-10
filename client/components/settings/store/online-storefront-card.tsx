import { Check, Copy, ExternalLink } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { SettingsCard } from "@/components/settings/shared/settings-card";
import { STOREFRONT_BASE_URL } from "@/lib/constants";
import { useAuth } from "@/lib/context/auth-context";
import { isAccountOwnerRole } from "@/lib/constants/settings-tabs";
import { useHasPermission } from "@/lib/hooks/use-permissions";
import { useFeatureGate } from "@/lib/hooks/use-feature-gate";
import { storefrontUrl } from "@/lib/utils/storefront-url";
import { StorefrontAppearance } from "./storefront-appearance";
import { StorefrontRebuildButton } from "./storefront-rebuild-button";
import { StorefrontOptInGate } from "./storefront-opt-in";

interface OnlineStorefrontCardProps {
  localStoreSlug?: string;
  onlineStoreEnabled?: boolean;
}

const CONTACT_TO_SET_UP =
  "Contact your account manager and they will set it up for you.";
const UPGRADE_FOR_STOREFRONT =
  "An online store is part of the Pro and Enterprise plans. Upgrade your plan to put your products online.";
const UPGRADE_FOR_STOREFRONT_FROM_STARTER =
  "An online store is part of the Starter, Pro and Enterprise plans. Upgrade your plan to put your products online.";

function LiveBadge({ live }: { live: boolean }) {
  return (
    <span
      className={
        live
          ? "inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300"
          : "inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-300"
      }
    >
      <span className={live ? "h-1.5 w-1.5 rounded-full bg-emerald-500" : "h-1.5 w-1.5 rounded-full bg-slate-400"} />
      {live ? "Live" : "Not live"}
    </span>
  );
}

export function OnlineStorefrontCard({
  localStoreSlug,
  onlineStoreEnabled = false,
}: OnlineStorefrontCardProps) {
  const canManageOnlineStore = useHasPermission("manage_online_store");
  const { user } = useAuth();
  const { storefrontEntitlements, starterHasStorefront } = useFeatureGate();
  const [copied, setCopied] = useState(false);

  if (!canManageOnlineStore) return null;

  const slug = localStoreSlug?.trim();
  const url = slug ? storefrontUrl(STOREFRONT_BASE_URL, slug) : null;
  const live = Boolean(url && onlineStoreEnabled);
  const isOwner = isAccountOwnerRole(user?.role);

  const handleCopy = () => {
    if (!url) return;
    void navigator.clipboard.writeText(url);
    setCopied(true);
    toast.success("Store link copied!");
    setTimeout(() => setCopied(false), 2000);
  };

  const addressPanel = (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <span className="min-w-0 flex-1 break-all rounded-xl border bg-slate-50 px-3 py-2 font-mono text-sm dark:bg-slate-800/60">{url}</span>
        <Button variant="outline" type="button" onClick={handleCopy}>
          {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
          Copy link
        </Button>
        {live && (
          <Button variant="outline" size="icon" asChild>
            <a href={url ?? undefined} target="_blank" rel="noopener noreferrer" aria-label="Open your online store">
              <ExternalLink className="h-4 w-4" />
            </a>
          </Button>
        )}
      </div>
      {live ? (
        <div className="space-y-4 border-t pt-4">
          {storefrontEntitlements.rebuild_mode === "on_demand" ? <StorefrontRebuildButton /> : null}
          <StorefrontAppearance />
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-primary/5 px-4 py-3 text-sm">
          <span>Your account manager switches the store on for you.</span>
          {isOwner && (
            <Link href="/settings/billing#contact-specialist" className="font-medium text-primary hover:underline">
              Contact account manager →
            </Link>
          )}
        </div>
      )}
    </div>
  );

  const description = live
    ? "Customers can browse this branch's products and order."
    : url
      ? "Your address is reserved, but the store isn't switched on yet."
      : "A public page where customers can browse this branch's products and order.";

  return (
    <SettingsCard title="Storefront" description={description} chip={url && storefrontEntitlements.storefront_enabled ? <LiveBadge live={live} /> : undefined}>
      <div className="px-5 py-5 sm:px-6">
        {!storefrontEntitlements.storefront_enabled ? (
          <p className="text-sm">{starterHasStorefront ? UPGRADE_FOR_STOREFRONT_FROM_STARTER : UPGRADE_FOR_STOREFRONT}</p>
        ) : !url ? (
          <p className="text-sm">
            Your online store isn&apos;t set up yet. {CONTACT_TO_SET_UP}
          </p>
        ) : storefrontEntitlements.owner_opt_in_required ? (
          <StorefrontOptInGate entitlements={storefrontEntitlements}>{addressPanel}</StorefrontOptInGate>
        ) : (
          addressPanel
        )}
      </div>
    </SettingsCard>
  );
}
