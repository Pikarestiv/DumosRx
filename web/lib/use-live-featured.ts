"use client";

import { useEffect, useRef, useState } from "react";

import { getStorefrontProducts } from "@/lib/api/storefront-data";
import { isPriceOnRequest, withoutStock } from "@/lib/storefront-product";
import type { StorefrontProduct } from "@/lib/types/storefront";

const MAX_IDS_PER_REQUEST = 100;

type LiveAnswers = ReadonlyMap<string, StorefrontProduct | null>;

const NO_ANSWERS: LiveAnswers = new Map();

const rowsOf = (product: StorefrontProduct) => (product.sizes?.length ? product.sizes : [product]);
const isRefreshed = (product: StorefrontProduct, answers: LiveAnswers) => rowsOf(product).every((row) => answers.has(row.id));
const sortPrice = (product: StorefrontProduct) => (isPriceOnRequest(product.selling_price) ? 0 : Number(product.selling_price));

export function mergeLiveProduct(product: StorefrontProduct, answers: LiveAnswers): StorefrontProduct | null {
  if (!product.sizes?.length) return answers.get(product.id) ?? null;
  const sizes = product.sizes.flatMap((size) => answers.get(size.id) ?? []).sort((a, b) => sortPrice(a) - sortPrice(b));
  return sizes.length ? { ...sizes[0], sizes } : null;
}

export function chunkDishIds(dishes: string[][], max = MAX_IDS_PER_REQUEST): string[][] {
  const chunks: string[][] = [];
  for (const ids of dishes) {
    const last = chunks.at(-1);
    if (last && last.length + ids.length <= max) last.push(...ids);
    else for (let i = 0; i < ids.length; i += max) chunks.push(ids.slice(i, i + max));
  }
  return chunks;
}

export function useLiveFeatured(
  storeSlug: string,
  initial: StorefrontProduct[],
  shownOf: (products: StorefrontProduct[]) => StorefrontProduct[],
): StorefrontProduct[] {
  const [live, setLive] = useState<{ slug: string; answers: LiveAnswers }>({ slug: storeSlug, answers: NO_ANSWERS });
  const requested = useRef({ slug: storeSlug, ids: new Set<string>() });
  const activeSlug = useRef<string | null>(storeSlug);
  const answers = live.slug === storeSlug ? live.answers : NO_ANSWERS;

  const products = initial.flatMap((product) => (isRefreshed(product, answers) ? (mergeLiveProduct(product, answers) ?? []) : [withoutStock(product)]));
  const pending = shownOf(products)
    .filter((product) => !isRefreshed(product, answers))
    .map((product) => rowsOf(product).map((row) => row.id).join(","))
    .join(";");

  useEffect(() => {
    activeSlug.current = storeSlug;
    return () => {
      activeSlug.current = null;
    };
  }, [storeSlug]);

  useEffect(() => {
    if (requested.current.slug !== storeSlug) requested.current = { slug: storeSlug, ids: new Set() };
    const asked = requested.current.ids;
    const dishes = pending ? pending.split(";").map((dish) => dish.split(",").filter((id) => !asked.has(id))) : [];
    for (const chunk of chunkDishIds(dishes.filter((ids) => ids.length > 0))) {
      chunk.forEach((id) => asked.add(id));
      getStorefrontProducts(storeSlug, { ids: chunk, per_page: MAX_IDS_PER_REQUEST })
        .then((page) => {
          const inChunk = new Set(chunk);
          if (activeSlug.current !== storeSlug || !page || !page.data.every((row) => inChunk.has(row.id))) return;
          const byId = new Map(page.data.map((row) => [row.id, row]));
          setLive((prev) => ({
            slug: storeSlug,
            answers: new Map([...(prev.slug === storeSlug ? prev.answers : []), ...chunk.map((id) => [id, byId.get(id) ?? null] as const)]),
          }));
        })
        .catch(() => {});
    }
  }, [storeSlug, pending]);

  return products;
}
