"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronRight, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn, pluralize } from "@/lib/utils";
import { useDashboardSetup } from "@/lib/hooks/use-dashboard-setup";
import { useInstallPrompt } from "@/lib/hooks/use-install-prompt";
import { buildGetTheAppAlert } from "@/lib/hooks/get-the-app-alert";
import type { SetupRow } from "@/lib/utils/dashboard-setup";
import { StoreProfileChecklistDialog } from "./store-profile-checklist-dialog";

const SETTINGS_ROUTES = new Map<SetupRow["id"], string>([
  ["store-profile", "/settings/business-info"],
  ["cloud-account", "/settings/cloud"],
  ["no-staff", "/settings/staff"],
]);

function describeRow(row: SetupRow): { title: string; detail: string } {
  switch (row.id) {
    case "trial":
      return {
        title: `Your trial ends in ${row.daysLeft} ${pluralize(row.daysLeft, "day")}`,
        detail: "Choose a plan to keep syncing and selling without a break.",
      };
    case "business-info":
      return { title: "Business info", detail: `${row.percentage}% done. It prints on your receipts.` };
    case "expiry-dates":
      return {
        title: "Expiry dates",
        detail: `${row.missing.toLocaleString()} ${pluralize(row.missing, "batch has", "batches have")} none, so we can't warn you.`,
      };
    case "install":
      return { title: "Install DumosRx", detail: "Opens faster on this device." };
    case "store-profile":
      return { title: "Store profile", detail: "Not set up yet. Add your business details." };
    case "cloud-account":
      return { title: "Cloud account", detail: "Link one to back up and sync your data." };
    case "no-staff":
      return { title: "Staff accounts", detail: "None yet. Create staff PINs for POS access." };
    case "widget":
      return { title: "Home screen widget", detail: "See today's sales at a glance." };
  }
}

export function DashboardSetupCard({ className }: { className?: string }) {
  const router = useRouter();
  const { rows, hide, promptPinWidget } = useDashboardSetup();
  const { canInstall, promptInstall } = useInstallPrompt();
  const [checklistOpen, setChecklistOpen] = useState(false);

  if (rows.length === 0) return null;

  const openRow = (row: SetupRow) => {
    if (row.id === "trial") return router.push("/settings/billing");
    if (row.id === "business-info") return setChecklistOpen(true);
    if (row.id === "expiry-dates") return router.push("/inventory/catalog?status=missing_expiry");
    const route = SETTINGS_ROUTES.get(row.id);
    if (route) return router.push(route);
    if (row.id === "widget") return promptPinWidget();
    const install = buildGetTheAppAlert(canInstall, promptInstall);
    if (install.onAction) install.onAction();
    else if (install.actionRoute) router.push(install.actionRoute);
  };

  return (
    <section
      aria-labelledby="dashboard-setup-title"
      className={cn(
        "overflow-hidden bg-white dark:bg-slate-900 rounded-3xl border border-slate-200 dark:border-slate-800 shadow-sm",
        className,
      )}
    >
      <div className="flex items-center justify-between pl-4 pr-2 pt-2 pb-1.5 sm:pl-5">
        <h2 id="dashboard-setup-title" className="text-[17px] font-bold text-foreground">
          Finish setting up
        </h2>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label="Hide this card"
          onClick={hide}
          className="size-11 text-muted-foreground"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </Button>
      </div>
      <ul>
        {rows.map((row) => {
          const { title, detail } = describeRow(row);
          return (
            <li key={row.id} className="border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                onClick={() => openRow(row)}
                className="flex w-full min-h-11 items-center gap-3 px-4 py-3 text-left sm:px-5 hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
              >
                <span className="min-w-0 flex-1">
                  <span
                    className={cn(
                      "block text-[15px] font-semibold leading-snug",
                      row.id === "trial" ? "text-amber-700 dark:text-amber-400" : "text-foreground",
                    )}
                  >
                    {title}
                  </span>
                  <span className="mt-0.5 block text-[13px] leading-normal text-muted-foreground">{detail}</span>
                </span>
                <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
              </button>
              {row.id === "expiry-dates" && (
                <Link
                  href="/settings/stock-alerts"
                  className="-mt-2 flex min-h-11 items-center px-4 text-[13px] font-medium text-primary underline-offset-2 hover:underline sm:px-5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset"
                >
                  Goods don&apos;t expire? Turn off expiry warnings
                </Link>
              )}
            </li>
          );
        })}
      </ul>
      <StoreProfileChecklistDialog open={checklistOpen} onOpenChange={setChecklistOpen} />
    </section>
  );
}
