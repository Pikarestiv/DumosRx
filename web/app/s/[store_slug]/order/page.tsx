import type { Metadata } from "next";

import { OrderConfirmation } from "@/components/storefront/order-confirmation";
import { StorefrontFooter } from "@/components/storefront/storefront-footer";
import { StorefrontHeader } from "@/components/storefront/storefront-header";
import { getStorefrontData } from "@/lib/api/storefront-data";
import { getStorefrontSlugs } from "@/lib/api/storefront-slugs";
import { resolveLocale } from "@/lib/storefront-i18n";
import { buildStorefrontOrderMetadata } from "@/lib/storefront-metadata";

interface OrderPageProps {
  params: Promise<{ store_slug: string }>;
}

export async function generateStaticParams() {
  return getStorefrontSlugs();
}

export async function generateMetadata({ params }: OrderPageProps): Promise<Metadata> {
  const { store_slug } = await params;
  const data = await getStorefrontData(store_slug);
  const locale = resolveLocale(data?.storefront?.locale);

  return buildStorefrontOrderMetadata(store_slug, data?.store, locale, data?.storefront);
}

export default async function OrderPage({ params }: OrderPageProps) {
  const { store_slug } = await params;
  const data = await getStorefrontData(store_slug);

  return (
    <div className="min-h-screen bg-[color:var(--sf-page)] text-[color:var(--sf-ink)] flex flex-col print:min-h-0 print:bg-white print:text-black">
      <StorefrontHeader storeSlug={store_slug} store={data?.store} storefront={data?.storefront} />

      <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-3xl flex-1 px-4 py-10 outline-none sm:px-6 lg:px-8 print:max-w-none print:py-6">
        <OrderConfirmation storeSlug={store_slug} />
      </main>

      <StorefrontFooter storeSlug={store_slug} store={data?.store} storefront={data?.storefront} />
    </div>
  );
}
