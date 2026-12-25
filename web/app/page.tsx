import type { Metadata } from "next";
import localFont from "next/font/local";
import { LandingHeader } from "@/components/landing/landing-header";
import { HeroSection } from "@/components/landing/hero-section";
import { ShopsStrip } from "@/components/landing/shops-strip";
import { OnlineStoreSection } from "@/components/landing/online-store-section";
import { StockSection } from "@/components/landing/stock-section";
import { CounterSection } from "@/components/landing/counter-section";
import { PeopleSection } from "@/components/landing/people-section";
import { PricingSection } from "@/components/landing/pricing-section";
import { QuestionsSection } from "@/components/landing/questions-section";
import { ClosingSection } from "@/components/landing/closing-section";
import { LandingFooter } from "@/components/landing/landing-footer";
import { buildLandingPricing } from "@/lib/landing/plan-receipts";
import "@/components/landing/landing.css";

const interExtended = localFont({
  src: "./fonts/inter-latin-ext-wght-normal.woff2",
  variable: "--font-inter-ext",
  display: "swap",
  weight: "100 900",
  fallback: [],
  adjustFontFallback: false,
});

const DESCRIPTION = `Keep selling when the network goes. DumosRx runs your checkout, stock and expiry dates offline, and gives your shop its own online store. ${buildLandingPricing().trialDays} days free.`;

export const metadata: Metadata = {
  title: { absolute: "DumosRx: offline checkout, stock and online stores for shops" },
  description: DESCRIPTION,
  openGraph: { description: DESCRIPTION },
};

export const viewport = { themeColor: "#1D6FD8" };

export default function Home() {
  return (
    <div className={`landing ${interExtended.variable} flex min-h-screen flex-col overflow-x-clip bg-white text-[17px] leading-normal text-lp-ink scheme-light`}>
      <LandingHeader />
      <main>
        <HeroSection />
        <ShopsStrip />
        <OnlineStoreSection />
        <StockSection />
        <CounterSection />
        <PeopleSection />
        <PricingSection />
        <QuestionsSection />
        <ClosingSection />
      </main>
      <LandingFooter />
    </div>
  );
}
