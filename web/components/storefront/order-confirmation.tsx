"use client";

import { parseStorefrontScope } from "@/lib/storefront-scope";
import Link from "next/link";
import { useEffect, useState, useSyncExternalStore } from "react";

import { useStorefrontI18n } from "@/components/storefront/storefront-i18n-provider";
import { apiClient } from "@/lib/api/base-client";
import { toDisplayTitle } from "@/lib/storefront-display";
import { whatsappLink } from "@/lib/storefront-product";
import { DISPLAY_FONT, PRIMARY_BUTTON, SECONDARY_BUTTON } from "@/lib/storefront-styles";
import { readSavedCheckoutDetails } from "@/lib/use-saved-checkout-details";
import { formatDateSafe } from "@/lib/utils/date-utils";

interface TrackedOrderItem {
  id?: string;
  parent_line_id?: string | null;
  product_name: string;
  quantity: number;
  is_service?: boolean;
}

interface TrackedOrder {
  id: string;
  code: string;
  order_status: "pending" | "fulfilled" | "cancelled";
  payment_status: string;
  payment_method: "paystack" | "transfer" | "in_store";
  fulfilment_method: "pickup" | "delivery";
  ready: boolean;
  cancel_reason: string | null;
  payment_instructions: string | null;
  total_amount: string | number;
  currency: string;
  branch_name: string;
  store_phone: string | null;
  whatsapp: string | null;
  created_at?: string | null;
  items: TrackedOrderItem[];
}

function groupTrackedOrderItems(items: TrackedOrderItem[]) {
  const parentIds = new Set(items.filter((item) => item.id && !item.parent_line_id).map((item) => item.id as string));
  const childrenByParent = new Map<string, TrackedOrderItem[]>();
  const topLevel: TrackedOrderItem[] = [];

  for (const item of items) {
    if (item.parent_line_id && parentIds.has(item.parent_line_id)) {
      const bucket = childrenByParent.get(item.parent_line_id) ?? [];
      bucket.push(item);
      childrenByParent.set(item.parent_line_id, bucket);
      continue;
    }
    topLevel.push(item);
  }

  return topLevel.map((parent) => ({
    parent,
    children: parent.id ? (childrenByParent.get(parent.id) ?? []) : [],
  }));
}

const subscribeToLocation = (notify: () => void) => {
  window.addEventListener("popstate", notify);
  return () => window.removeEventListener("popstate", notify);
};

const statusKey = (order: TrackedOrder) => {
  if (order.order_status === "cancelled" && order.cancel_reason === "expired") return "order.status.expired" as const;
  if (order.order_status === "pending" && order.ready) return "order.status.ready" as const;
  return `order.status.${order.order_status}` as const;
};

type LoadState = { status: "loading" } | { status: "missing" } | { status: "ready"; order: TrackedOrder };

export function OrderConfirmation({ storeSlug }: { storeSlug: string }) {
  const { t, money } = useStorefrontI18n();
  const search = useSyncExternalStore(subscribeToLocation, () => window.location.search, () => "");
  const hydrated = useSyncExternalStore(() => () => {}, () => true, () => false);
  const orderId = new URLSearchParams(search).get("id");
  const [state, setState] = useState<LoadState>({ status: "loading" });

  useEffect(() => {
    if (!orderId) return;
    let cancelled = false;
    apiClient
      .get<{ order: TrackedOrder }>(`/storefront/${parseStorefrontScope(storeSlug).slug}/orders/${encodeURIComponent(orderId)}`)
      .then(({ data }) => !cancelled && setState({ status: "ready", order: data.order }))
      .catch(() => !cancelled && setState({ status: "missing" }));
    return () => {
      cancelled = true;
    };
  }, [storeSlug, orderId]);

  const noOrderInLink = hydrated && !orderId;

  if (state.status === "loading" && !noOrderInLink) return <p className="py-12 text-center opacity-75">{t("order.loading")}</p>;

  if (noOrderInLink || state.status === "missing") {
    return (
      <div className="space-y-4 py-12 text-center">
        <p>{t("order.notFound")}</p>
        <Link href={`/s/${storeSlug}`} className={SECONDARY_BUTTON}>
          {t("order.backToStore")}
        </Link>
      </div>
    );
  }

  if (state.status !== "ready") return null;
  const { order } = state;
  const total = money(Number(order.total_amount), order.currency);
  const groupedItems = groupTrackedOrderItems(order.items);
  const items = groupedItems
    .map(({ parent, children }) => {
      const base = `${parent.quantity} x ${toDisplayTitle(parent.product_name)}`;
      if (children.length === 0) return base;
      const nested = children.map((child) => `+ ${child.quantity} x ${toDisplayTitle(child.product_name)}`).join(", ");
      return `${base} (${nested})`;
    })
    .join(", ");
  const customerName = readSavedCheckoutDetails().customer_name;
  const message = t("order.whatsappMessage", { store: order.branch_name, code: order.code, items, total });
  const whatsapp = whatsappLink(order.whatsapp, customerName ? `${message} (${customerName})` : message);
  const payment =
    order.payment_method === "paystack"
      ? t("order.payment.paid")
      : order.payment_method === "transfer"
        ? t("order.payment.transfer")
        : t(order.fulfilment_method === "delivery" ? "order.payment.inStore.delivery" : "order.payment.inStore.pickup");

  return (
    <div className="space-y-8">
      <div className="space-y-2">
        <h1 className={`${DISPLAY_FONT} text-3xl sm:text-4xl`}>{t("order.title")}</h1>
        <p className="text-lg">
          {t("order.code")}: <span className="font-semibold [font-family:var(--sf-font-price)]">{order.code}</span>
        </p>
        {order.created_at ? <p className="text-sm opacity-70">{formatDateSafe(order.created_at, "dd/MM/yyyy HH:mm", "")}</p> : null}
        <p className="opacity-80">{t(statusKey(order))}</p>
        {order.items.some((item) => item.is_service) ? <p className="text-sm">{t("order.bookingNote")}</p> : null}
      </div>

      <section aria-label={t("order.items")} className="space-y-3 rounded-[var(--sf-card-radius)] border border-black/10 bg-white p-5 print:break-inside-avoid">
        <h2 className="font-semibold">{t("order.items")}</h2>
        <ul className="space-y-1 text-sm">
          {groupedItems.map(({ parent, children }, index) => (
            <li key={parent.id ?? `${parent.product_name}-${index}`}>
              <span>
                {parent.quantity} × {toDisplayTitle(parent.product_name)}
                {parent.is_service ? <span className="ml-2 text-xs uppercase tracking-wide opacity-70">{t("booking.tag")}</span> : null}
              </span>
              {children.length > 0 ? (
                <ul className="mt-0.5 space-y-0.5 pl-4 text-xs opacity-75">
                  {children.map((child, childIndex) => (
                    <li key={child.id ?? `${child.product_name}-${childIndex}`}>
                      + {child.quantity} × {toDisplayTitle(child.product_name)}
                    </li>
                  ))}
                </ul>
              ) : null}
            </li>
          ))}
        </ul>
        <p className="flex justify-between border-t border-black/10 pt-3 font-semibold">
          <span>{t("order.total")}</span>
          <span className="[font-family:var(--sf-font-price)]">{total}</span>
        </p>
        <p className="text-sm">{t(order.fulfilment_method === "delivery" ? "order.fulfilment.delivery" : "order.fulfilment.pickup")}</p>
        <p className="text-sm">{payment}</p>
      </section>

      {order.payment_method === "transfer" && order.payment_instructions ? (
        <section className="space-y-2 rounded-[var(--sf-card-radius)] border border-black/10 bg-white p-5 print:break-inside-avoid">
          <h2 className="font-semibold">{t("checkout.instructions.heading")}</h2>
          <p className="whitespace-pre-line text-sm">{order.payment_instructions}</p>
        </section>
      ) : null}

      <div className="space-y-3 text-sm">
        <p>{t("order.next")}</p>
        <p className="opacity-80">{t("order.emailNote")}</p>
        {order.store_phone ? <p>{t("order.contact", { store: order.branch_name, phone: order.store_phone })}</p> : null}
      </div>

      <div className="flex flex-wrap gap-3 print:hidden">
        <button type="button" onClick={() => window.print()} className={SECONDARY_BUTTON}>
          {t("order.print")}
        </button>
        {whatsapp ? (
          <a href={whatsapp} target="_blank" rel="noopener noreferrer" className={PRIMARY_BUTTON}>
            {t("order.whatsapp")}
          </a>
        ) : null}
        <Link href={`/s/${storeSlug}`} className={SECONDARY_BUTTON}>
          {t("order.backToStore")}
        </Link>
      </div>
    </div>
  );
}
