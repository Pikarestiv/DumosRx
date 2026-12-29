"use client";

import { useEffect, useState } from "react";

import { ProductCard } from "@/components/storefront/product-card";
import { StorefrontHeader } from "@/components/storefront/storefront-header";
import { StorefrontHero } from "@/components/storefront/storefront-hero";
import { StorefrontI18nProvider } from "@/components/storefront/storefront-i18n-provider";
import { isPreviewMessage, type StorefrontPreviewMessage } from "@/lib/admin/storefront-preview";
import { resolveEnabledLocales, resolveLocale } from "@/lib/storefront-i18n";
import { storefrontFontFaceCss } from "@/lib/storefront-fonts";
import { storefrontPresetCss } from "@/lib/storefront-presets";
import { whatsappLink } from "@/lib/storefront-product";
import { resolveStorefrontPreset, resolveStorefrontTheme, storefrontAccentCss, storefrontThemeCss } from "@/lib/storefront-themes";

export default function StorefrontPreviewPage() {
  const [message, setMessage] = useState<StorefrontPreviewMessage | null>(null);

  useEffect(() => {
    const receive = (event: MessageEvent) => {
      if (event.origin !== window.location.origin || event.source !== window.parent || !isPreviewMessage(event.data)) return;
      setMessage(event.data);
    };
    window.addEventListener("message", receive);
    window.parent.postMessage({ type: "storefront-preview-ready" }, window.location.origin);
    return () => window.removeEventListener("message", receive);
  }, []);

  if (!message) return null;

  const { slug, store, storefront, products, sample } = message;
  const theme = resolveStorefrontTheme(storefront.theme);
  const preset = resolveStorefrontPreset(storefront.theme, store.store_type);
  const locale = resolveLocale(storefront.locale);
  const catalogHref = `/s/${slug}/catalog`;

  return (
    <div data-storefront-theme={theme.id} data-storefront-preset={preset.id} className="contents">
      <style>{storefrontFontFaceCss([preset.id]) + storefrontThemeCss() + storefrontPresetCss() + storefrontAccentCss(storefront.accent, preset)}</style>
      <StorefrontI18nProvider key={locale} defaultLocale={locale} enabledLocales={resolveEnabledLocales(locale, storefront.enabled_locales)}>
        <div className="flex min-h-screen flex-col bg-[color:var(--sf-page)] text-[color:var(--sf-ink)]">
          <StorefrontHeader storeSlug={slug} store={store} storefront={storefront} selectedBranchId={store.id} />
          <StorefrontHero
            variant={preset.hero}
            tagline={storefront.tagline}
            store={store}
            storefront={storefront}
            catalogHref={catalogHref}
            whatsappHref={whatsappLink(storefront.whatsapp)}
          />
          <main className="space-y-3 px-4 py-6">
            {sample ? <p className="text-sm opacity-70">Sample products</p> : null}
            <div className="grid grid-cols-2 gap-3">
              {products.map((product) => (
                <ProductCard key={product.id} product={product} storeSlug={slug} currency={store.currency} storeType={store.store_type} />
              ))}
            </div>
          </main>
        </div>
      </StorefrontI18nProvider>
    </div>
  );
}
