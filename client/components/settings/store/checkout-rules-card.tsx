"use client";

import { Fragment } from "react";
import { Switch } from "@/components/ui/switch";
import { useStore } from "@/lib/context/store-context";
import { useFeatureGate } from "@/lib/hooks/use-feature-gate";
import { useProductImageConfig } from "@/lib/product-images/config-store";
import { SettingRow, SettingsCard } from "@/components/settings/shared/settings-card";
import { SavedPill, useSavedFlash } from "@/components/settings/shared/settings-controls";
import { ResellerCommissionRow } from "./reseller-commission-row";

interface CheckoutRulesCardProps {
  requireSaleNotes: boolean;
  setRequireSaleNotes: (val: boolean) => void;
  displayStockLevels: boolean;
  setDisplayStockLevels: (val: boolean) => void;
  uppercaseDisplayEnabled: boolean;
  setUppercaseDisplayEnabled: (val: boolean) => void;
}

interface RuleRow {
  id: string;
  label: string;
  description: string;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  locked?: boolean;
}

export function CheckoutRulesCard({
  requireSaleNotes,
  setRequireSaleNotes,
  displayStockLevels,
  setDisplayStockLevels,
  uppercaseDisplayEnabled,
  setUppercaseDisplayEnabled,
}: CheckoutRulesCardProps) {
  const { storeProfile, updateStoreProfile } = useStore();
  const { canUseResellerCommission } = useFeatureGate();
  const productImagesEnabled = useProductImageConfig().enabled;
  const { showSaved, flashSaved } = useSavedFlash();

  const save = (data: Parameters<typeof updateStoreProfile>[0]) => {
    void updateStoreProfile(data);
    flashSaved();
  };

  // Each row saves immediately on toggle — same as Payment Methods — rather than sitting behind a Save button, so there's no…
  // Rationale: docs/CLIENT_COMMENTS.md#line-components-settings-store-register-config-card-tsx-L45
  const rows: RuleRow[] = [
    {
      id: "require-sale-notes",
      label: "Require a note on every sale",
      description: "Checkout won't finish until the cashier adds a note.",
      checked: requireSaleNotes,
      onCheckedChange: (checked) => {
        setRequireSaleNotes(checked);
        save({ require_sale_notes: checked ? 1 : 0 });
      },
    },
    {
      id: "display-stock-levels",
      label: "Show stock levels",
      description: "Show how many are left next to each item while selling.",
      checked: displayStockLevels,
      onCheckedChange: (checked) => {
        setDisplayStockLevels(checked);
        save({ display_stock_levels: checked ? 1 : 0 });
      },
    },
    ...(productImagesEnabled
      ? [
          {
            id: "pos-show-product-images",
            label: "Show product images at checkout",
            description: "Show each product's photo on its tile. Turn this off on slower devices to keep selling fast; the category icon is shown instead.",
            checked: storeProfile?.pos_show_product_images !== 0,
            onCheckedChange: (checked: boolean) => save({ pos_show_product_images: checked ? 1 : 0 }),
          },
        ]
      : []),
    {
      id: "uppercase-display",
      label: "Display names in uppercase",
      description: "Show product and category names in uppercase across the app, receipts and exports. Names are stored the same way either way.",
      checked: uppercaseDisplayEnabled,
      onCheckedChange: (checked) => {
        setUppercaseDisplayEnabled(checked);
        save({ uppercase_display_enabled: checked ? 1 : 0 });
      },
    },
    {
      id: "markup-sales",
      label: "Enable markup sales",
      description: "Let staff mark up a sale's price at checkout, either for a reseller (commission owed) or as a markup the store keeps.",
      checked: storeProfile?.markup_sales_enabled === 1,
      onCheckedChange: (checked) => save({ markup_sales_enabled: checked ? 1 : 0 }),
      // Plan-tier entitlement, same gate the POS cart's reseller row itself enforces (canUseMarkupSales) - without this a Free/S…
      // Rationale: docs/CLIENT_COMMENTS.md#line-components-settings-store-register-config-card-tsx-L87
      locked: !canUseResellerCommission,
    },
    {
      id: "allow-sale-without-stock",
      label: "Allow sales beyond recorded stock",
      description: "Staff can sell more than the system shows. The extra units are recorded as owed and are taken off the next delivery you receive. Make sure every device is updated before turning this on.",
      checked: storeProfile?.allow_sale_without_stock === 1,
      onCheckedChange: (checked) => save({ allow_sale_without_stock: checked ? 1 : 0 }),
    },
    {
      id: "staff-can-request-transfers",
      label: "Let staff request transfers",
      description: "Cashiers and specialists can pull stock from another branch at checkout. The stock moves straight away, and you'll see their requests flagged for review. Admins and owners can always transfer.",
      checked: storeProfile?.staff_can_request_transfers === 1,
      onCheckedChange: (checked) => save({ staff_can_request_transfers: checked ? 1 : 0 }),
    },
  ];

  return (
    <SettingsCard
      title="Selling rules"
      description="Switches save as soon as you change them."
      action={<SavedPill show={showSaved} />}
    >
      {rows.map((row) => (
        <Fragment key={row.id}>
          <SettingRow
            title={row.label}
            titleId={`${row.id}-label`}
            description={row.description}
            muted={row.locked}
            badge={
              row.locked && (
                <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                  Pro plan
                </span>
              )
            }
          >
            <Switch
              id={row.id}
              aria-labelledby={`${row.id}-label`}
              checked={row.checked}
              disabled={row.locked}
              onCheckedChange={row.onCheckedChange}
            />
          </SettingRow>
          {row.id === "markup-sales" && <ResellerCommissionRow />}
        </Fragment>
      ))}
    </SettingsCard>
  );
}
