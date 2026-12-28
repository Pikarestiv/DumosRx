"use client";

import { useEffect, useState } from "react";

import { getStorefrontProducts } from "@/lib/api/storefront-data";
import { withoutStock } from "@/lib/storefront-product";
import type { StorefrontProduct } from "@/lib/types/storefront";

const MAX_IDS_PER_REQUEST = 100;

interface LiveFeatured {
  products: StorefrontProduct[];
  productCount?: number;
}

const rowsOf = (product: StorefrontProduct) => (product.sizes?.length ? product.sizes : [product]);

export function mergeLiveProduct(product: StorefrontProduct, liveById: ReadonlyMap<string, StorefrontProduct>): StorefrontProduct | null {
  if (!product.sizes?.length) return liveById.get(product.id) ?? null;
  const sizes = product.sizes
    .flatMap((size) => liveById.get(size.id) ?? [])
    .sort((a, b) => Number(a.selling_price) - Number(b.selling_price));
  return sizes.length ? { ...sizes[0], sizes } : null;
}

export function useLiveFeatured(storeSlug: string, initial: StorefrontProduct[], initialCount?: number): LiveFeatured {
  const [liveById, setLiveById] = useState<ReadonlyMap<string, StorefrontProduct> | null>(null);
  const builtIds = initial.flatMap(rowsOf).map((row) => row.id).join(",");

  useEffect(() => {
    if (!builtIds) return;
    let cancelled = false;
    const ids = builtIds.split(",");
    const chunks = Array.from({ length: Math.ceil(ids.length / MAX_IDS_PER_REQUEST) }, (_, i) => ids.slice(i * MAX_IDS_PER_REQUEST, (i + 1) * MAX_IDS_PER_REQUEST));
    Promise.all(chunks.map((chunk) => getStorefrontProducts(storeSlug, { ids: chunk, per_page: MAX_IDS_PER_REQUEST })))
      .then((pages) => {
        const asked = new Set(ids);
        const rows = pages.flatMap((page) => page?.data ?? []);
        const honoured = pages.every(Boolean) && rows.every((product) => asked.has(product.id));
        if (!cancelled && honoured) setLiveById(new Map(rows.map((product) => [product.id, product])));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [storeSlug, builtIds]);

  if (!liveById) return { products: initial.map(withoutStock), productCount: initialCount };

  return {
    products: initial.flatMap((product) => mergeLiveProduct(product, liveById) ?? []),
    productCount: initialCount,
  };
}
