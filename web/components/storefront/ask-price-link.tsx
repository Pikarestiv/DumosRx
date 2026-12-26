"use client";

import { useStorefrontI18n } from "@/components/storefront/storefront-i18n-provider";
import { phoneLink, whatsappLink } from "@/lib/storefront-product";
import { FOCUS_RING } from "@/lib/storefront-styles";
import { cn } from "@/lib/utils";

interface AskPriceLinkProps {
  name: string;
  whatsapp?: string | null;
  phone?: string | null;
}

export function AskPriceLink({ name, whatsapp, phone }: AskPriceLinkProps) {
  const { t } = useStorefrontI18n();
  const askLink = whatsappLink(whatsapp, t("card.askMessage", { name }));
  const callLink = askLink ? null : phoneLink(phone);
  if (!askLink && !callLink) return null;

  return (
    <a
      href={askLink ?? callLink ?? undefined}
      {...(askLink ? { target: "_blank", rel: "noopener noreferrer" } : {})}
      aria-label={t(askLink ? "card.ask.aria" : "card.call.aria", { name })}
      className={cn("inline-flex min-h-11 items-center rounded-[var(--sf-button-radius)] border border-current px-4 text-sm font-medium", FOCUS_RING)}
    >
      {t(askLink ? "card.ask" : "card.call")}
    </a>
  );
}
