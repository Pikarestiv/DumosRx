"use client";

import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";

import { CARD_SURFACE } from "./store-page-primitives";
import { useDebounce } from "@/hooks/use-debounce";
import type { StorefrontDraft } from "@/lib/admin/storefront-draft";
import {
  PREVIEW_PRODUCT_COUNT,
  STOREFRONT_PREVIEW_PATH,
  previewProfile,
  type StorefrontPreviewMessage,
} from "@/lib/admin/storefront-preview";
import { DEMO_STOREFRONT_DATA } from "@/lib/api/storefront-demo-data";
import { getStorefrontData } from "@/lib/api/storefront-data";
import type { AdminStoreDetail } from "@/lib/types/admin-store-detail";
import { cn } from "@/lib/utils";

export function StorefrontPreviewFrame({ store, draft }: { store: AdminStoreDetail; draft: StorefrontDraft }) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [ready, setReady] = useState(false);
  const slug = store.storefront.store_slug;
  const published = store.storefront.online_store_enabled && Boolean(slug);
  const live = useQuery({
    queryKey: ["storefront-preview-products", slug],
    queryFn: () => getStorefrontData(slug ?? ""),
    enabled: published,
    retry: false,
    staleTime: Infinity,
  });
  const products = live.data?.products?.length ? live.data.products : null;

  const message: StorefrontPreviewMessage = {
    type: "storefront-preview",
    slug: slug ?? "preview",
    store: live.data?.store ?? {
      id: store.id,
      name: store.name,
      location: store.location,
      phone: store.phone,
      currency: store.currency,
      store_type: store.store_type,
      timezone: store.timezone,
      logo_url: store.storefront.logo_url,
    },
    storefront: previewProfile(draft, store),
    products: (products ?? DEMO_STOREFRONT_DATA.products).slice(0, PREVIEW_PRODUCT_COUNT),
    sample: !products,
  };
  const payload = useDebounce(JSON.stringify(message), 300);

  useEffect(() => {
    const listen = (event: MessageEvent) => {
      if (event.origin === window.location.origin && event.source === frame.current?.contentWindow && event.data?.type === "storefront-preview-ready") {
        setReady(true);
      }
    };
    window.addEventListener("message", listen);
    return () => window.removeEventListener("message", listen);
  }, []);

  useEffect(() => {
    if (ready) frame.current?.contentWindow?.postMessage(JSON.parse(payload), window.location.origin);
  }, [ready, payload]);

  return (
    <section aria-labelledby="storefront-preview-title" className={cn(CARD_SURFACE, "space-y-4 p-5")}>
      <div>
        <h2 id="storefront-preview-title" className="text-xl font-bold text-slate-900 dark:text-white">
          Preview
        </h2>
        <p className="text-sm text-slate-500 dark:text-slate-400">With the changes you haven&apos;t saved yet.</p>
      </div>
      <iframe
        ref={frame}
        src={STOREFRONT_PREVIEW_PATH}
        title="Storefront preview"
        inert
        tabIndex={-1}
        className="h-[36rem] w-full rounded-2xl border border-slate-200 bg-white dark:border-slate-800"
      />
    </section>
  );
}
