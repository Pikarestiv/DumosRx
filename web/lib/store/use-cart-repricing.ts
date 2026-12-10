import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { useStorefrontI18n } from "@/components/storefront/storefront-i18n-provider";
import { apiClient } from "@/lib/api/base-client";
import { parseStorefrontScope } from "@/lib/storefront-scope";
import { useCartStore, type CartItem } from "@/lib/store/use-cart-store";
import {
  buildCartLineKey,
  getCartLineId,
  getCartProductId,
  isServiceLine,
} from "@/lib/storefront-cart-lines";
import type { StorefrontService } from "@/lib/api/storefront-services";
import type { StorefrontProduct } from "@/lib/types/storefront";

const MAX_REPRICED_ITEMS = 100;

interface CatalogResponse {
  data: StorefrontProduct[];
  store?: { currency?: string | null; online_payment_available?: boolean };
}

export function useCartRepricing(storeSlug: string) {
  const i18n = useStorefrontI18n();
  const latestI18n = useRef(i18n);
  useEffect(() => {
    latestI18n.current = i18n;
  }, [i18n]);
  const [pricesLoading, setPricesLoading] = useState(true);
  const [pricesStale, setPricesStale] = useState(false);
  const [onlinePaymentAvailable, setOnlinePaymentAvailable] = useState(false);
  const [currency, setCurrency] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;

    const repriceCart = async () => {
      const storeState = useCartStore.getState();
      const { carts, reconcilePrices } = storeState;
      const reconcileLines =
        typeof storeState.reconcileLines === "function" ? storeState.reconcileLines : null;
      const items = carts[storeSlug] ?? [];
      if (items.length === 0) {
        if (!cancelled) setPricesLoading(false);
        return;
      }

      try {
        const asked = items.slice(0, MAX_REPRICED_ITEMS);
        const askedRootIds = Array.from(new Set(asked.map(getCartProductId)));
        const { slug, branch } = parseStorefrontScope(storeSlug);
        const bookedServices = items.filter(isServiceLine);
        const [{ data }, liveServices] = await Promise.all([
          apiClient.get<CatalogResponse>(`/storefront/${slug}/products`, {
            params: { ids: askedRootIds.join(","), per_page: MAX_REPRICED_ITEMS, ...(branch ? { branch } : {}) },
          }),
          bookedServices.length === 0
            ? Promise.resolve([])
            : apiClient
                .get<{ data?: StorefrontService[] }>(`/storefront/${slug}/services`, { params: branch ? { branch } : {} })
                .then(({ data: services }) => services.data ?? [])
                .catch(() => null),
        ]);
        if (cancelled) return;

        const askedSet = new Set(askedRootIds);
        if ((data.data ?? []).some((product) => !askedSet.has(product.id))) {
          setPricesStale(true);
          return;
        }

        setOnlinePaymentAvailable(!!data.store?.online_payment_available);
        setCurrency(data.store?.currency ?? null);

        const productsById = new Map((data.data ?? []).map((product) => [product.id, product]));
        const servicesById = new Map((liveServices ?? []).map((service) => [service.id, service]));

        const flatPrices: Record<string, number> = {};
        const nextLines: CartItem[] = [];
        const removed: CartItem[] = [];
        const repricedNames: string[] = [];

        items.forEach((item, index) => {
          const lineId = getCartLineId(item);
          if (index >= MAX_REPRICED_ITEMS) {
            flatPrices[lineId] = item.price;
            nextLines.push(item);
            return;
          }

          if (isServiceLine(item)) {
            if (liveServices === null) {
              flatPrices[lineId] = item.price;
              nextLines.push(item);
              return;
            }
            const svc = servicesById.get(getCartProductId(item));
            if (!svc) {
              removed.push(item);
              return;
            }
            const nextPrice = Number(svc.price);
            flatPrices[lineId] = nextPrice;
            if (nextPrice !== item.price) repricedNames.push(item.name);
            nextLines.push(nextPrice === item.price ? item : { ...item, price: nextPrice });
            return;
          }

          const product = productsById.get(getCartProductId(item));
          if (!product) {
            removed.push(item);
            return;
          }

          const nextPrice = parseFloat(String(product.selling_price));
          flatPrices[lineId] = nextPrice;
          let lineMoved = nextPrice !== item.price;

          if (item.addons && item.addons.length > 0) {
            const liveAddons = new Map((product.addons ?? []).map((addon) => [addon.id, addon]));
            const keptAddons = item.addons
              .map((addon) => {
                const live = liveAddons.get(addon.productId);
                if (!live || live.is_available === false || live.in_stock === false) {
                  lineMoved = true;
                  return null;
                }
                const nextAddonPrice = parseFloat(String(live.effective_price));
                if (nextAddonPrice !== addon.price) lineMoved = true;
                return {
                  ...addon,
                  name: live.name,
                  price: nextAddonPrice,
                };
              })
              .filter((addon): addon is NonNullable<typeof addon> => addon !== null);

            const nextLineId = buildCartLineKey(getCartProductId(item), keptAddons);
            flatPrices[nextLineId] = nextPrice;
            if (lineMoved) repricedNames.push(item.name);
            nextLines.push({
              ...item,
              lineId: nextLineId,
              price: nextPrice,
              addons: keptAddons,
            });
            return;
          }

          if (lineMoved) repricedNames.push(item.name);
          nextLines.push(lineMoved ? { ...item, price: nextPrice } : item);
        });

        if (reconcileLines && items.some((i) => Boolean(i.addons?.length))) {
          reconcileLines(storeSlug, nextLines);
        } else {
          reconcilePrices(storeSlug, flatPrices);
        }

        const { t } = latestI18n.current;
        if (removed.length > 0) {
          const names = removed.map((item) => item.name).join(", ");
          toast.error(t(removed.length === 1 ? "cart.removed.one" : "cart.removed.other", { names }), { duration: 10000 });
        }
        if (repricedNames.length > 0) {
          toast.info(t("cart.repriced", { names: repricedNames.join(", ") }));
        }
      } catch {
        if (!cancelled) setPricesStale(true);
      } finally {
        if (!cancelled) setPricesLoading(false);
      }
    };

    void repriceCart();
    return () => {
      cancelled = true;
    };
  }, [storeSlug]);

  return { pricesLoading, pricesStale, onlinePaymentAvailable, currency };
}
