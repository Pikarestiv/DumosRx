import type { Metadata } from "next";

import { WEB_APP_URL } from "@/lib/constants";
import type { StorefrontProfile, StorefrontStore } from "@/lib/api/storefront-data";
import { DEFAULT_STOREFRONT_LOCALE, translate, type StorefrontLocale } from "@/lib/storefront-i18n";
import { paymentMetaSentence, paymentWaysOf } from "@/lib/storefront-payment-ways";

const NEUTRAL_STOREFRONT_ICON = "/storefront-icon.svg";
const NEUTRAL_SHARE_IMAGE = { url: `${WEB_APP_URL}/storefront-og.png`, width: 1200, height: 630 };
const OG_LOCALES: Record<StorefrontLocale, string> = { en: "en_US", fr: "fr_FR" };

function logoImage(storefront?: StorefrontProfile): string | null {
  return storefront?.logo_image_url || (storefront?.logo_url?.startsWith("https://") ? storefront.logo_url : null);
}

export function storefrontIcons(storefront?: StorefrontProfile): NonNullable<Metadata["icons"]> {
  const icon = logoImage(storefront) || NEUTRAL_STOREFRONT_ICON;
  return { icon, apple: icon };
}

interface SharedPage {
  url: string;
  title: string;
  description?: string;
  store?: StorefrontStore;
  storefront?: StorefrontProfile;
  locale: StorefrontLocale;
}

function storefrontShareMetadata({ url, title, description, store, storefront, locale }: SharedPage): Metadata {
  const logo = logoImage(storefront);
  const alt = store?.name ?? title;
  const image = logo ? { url: logo, alt } : { ...NEUTRAL_SHARE_IMAGE, alt };
  return {
    title: { absolute: title },
    description,
    alternates: { canonical: url },
    icons: storefrontIcons(storefront),
    manifest: null,
    openGraph: { type: "website", url, siteName: store?.name, title, description, locale: OG_LOCALES[locale], images: [image] },
    twitter: { card: logo ? "summary" : "summary_large_image", title, description, images: [image.url] },
  };
}

export function withStorefrontTitle(base: Metadata, title: string, page: string): Metadata {
  const url = `${String(base.alternates?.canonical ?? "")}${page}/`;
  return {
    ...base,
    title: { absolute: title },
    alternates: { canonical: url },
    openGraph: { ...base.openGraph, title, url },
    twitter: { ...base.twitter, title },
  };
}

export function storefrontUrl(store_slug: string): string {
  return `${WEB_APP_URL}/s/${store_slug}/`;
}

function storefrontDescription(store: StorefrontStore, locale: StorefrontLocale, storefront?: StorefrontProfile): string {
  const where = (store.location || store.address)?.trim().replace(/\.+$/, "");
  const pay = paymentMetaSentence(locale, paymentWaysOf(storefront, store));
  return where
    ? translate(locale, "meta.description.where", { name: store.name, where, pay })
    : translate(locale, "meta.description.plain", { name: store.name, pay });
}

export function buildStorefrontMetadata(
  store_slug: string,
  store?: StorefrontStore,
  locale: StorefrontLocale = DEFAULT_STOREFRONT_LOCALE,
  storefront?: StorefrontProfile,
): Metadata {
  const url = storefrontUrl(store_slug);

  if (!store) {
    return {
      ...storefrontShareMetadata({ url, title: translate(locale, "meta.unavailable"), locale }),
      robots: { index: false, follow: false },
    };
  }

  return storefrontShareMetadata({
    url,
    title: translate(locale, "meta.title", { name: store.name }),
    description: storefrontDescription(store, locale, storefront),
    store,
    storefront,
    locale,
  });
}

export function buildStorefrontCheckoutMetadata(
  store_slug: string,
  store?: StorefrontStore,
  locale: StorefrontLocale = DEFAULT_STOREFRONT_LOCALE,
  storefront?: StorefrontProfile,
): Metadata {
  return {
    ...storefrontShareMetadata({
      url: `${storefrontUrl(store_slug)}checkout/`,
      title: store ? translate(locale, "meta.checkout", { name: store.name }) : translate(locale, "meta.checkout.plain"),
      description: store
        ? translate(locale, "meta.checkout.description", { name: store.name })
        : translate(locale, "meta.checkout.description.plain"),
      store,
      storefront,
      locale,
    }),
    robots: { index: false, follow: false },
  };
}

export function buildStorefrontOrderMetadata(
  store_slug: string,
  store?: StorefrontStore,
  locale: StorefrontLocale = DEFAULT_STOREFRONT_LOCALE,
  storefront?: StorefrontProfile,
): Metadata {
  return {
    ...storefrontShareMetadata({
      url: `${storefrontUrl(store_slug)}order/`,
      title: translate(locale, "order.meta", { name: store?.name ?? "" }),
      description: store ? storefrontDescription(store, locale) : undefined,
      store,
      storefront,
      locale,
    }),
    robots: { index: false, follow: false },
  };
}
