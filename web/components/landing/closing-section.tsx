"use client";

import { useLandingPricing } from "@/hooks/use-landing-pricing";
import { REGISTER_PATH, SALES_WHATSAPP_DISPLAY, SALES_WHATSAPP_URL } from "@/lib/landing/links";
import { LandingButton } from "./landing-button";
import { H2 } from "./section-heading";

export function ClosingSection() {
  const { trialDays } = useLandingPricing();
  return (
    <section className="on-blue bg-lp-blue px-5 py-10.5 text-white sm:px-[5vw] sm:py-[clamp(64px,8vw,112px)]">
      <div className="mx-auto max-w-310">
        <h2 className={H2}>Not sure yet? Ask us on WhatsApp.</h2>
        <a
          href={SALES_WHATSAPP_URL}
          aria-label={`Message DumosRx on WhatsApp, ${SALES_WHATSAPP_DISPLAY}`}
          className="my-[clamp(20px,3vw,36px)] block text-[clamp(40px,12vw,168px)] leading-none font-extrabold tracking-[-0.038em] whitespace-nowrap text-white tabular-nums no-underline hover:underline"
        >
          {SALES_WHATSAPP_DISPLAY}
        </a>
        <div className="flex flex-wrap items-center gap-3">
          <LandingButton href={REGISTER_PATH} variant="white" className="px-5 sm:px-6">
            Start free trial
          </LandingButton>
          <p className="flex-1 text-[15px] sm:text-[clamp(18px,1.6vw,21px)]">{trialDays} days, no card needed.</p>
        </div>
      </div>
    </section>
  );
}
