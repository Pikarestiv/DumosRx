import { MessageCircle } from "lucide-react";
import { REGISTER_PATH, SALES_WHATSAPP_URL } from "@/lib/landing/links";
import { LandingButton } from "./landing-button";
import { PosDemo } from "./pos-demo";
import { TrialFinePrint } from "./trial-fine-print";

export function HeroSection() {
  return (
    <section id="top" className="on-blue bg-lp-blue px-5 pt-6 pb-10 text-white sm:px-[5vw] sm:pt-10 sm:pb-16 lg:pb-22">
      <div className="mx-auto grid max-w-310 gap-8 lp-wide:grid-cols-[5fr_7fr] lp-wide:gap-16">
        <div className="lp-wide:pt-20">
          <h1 className="text-[clamp(46px,14.6vw,76px)] leading-[0.98] font-extrabold tracking-[-0.045em] sm:text-[clamp(52px,10vw,92px)] lp-wide:text-[clamp(50px,5.5vw,78px)]">
            <span className="block">No network?</span>
            <span className="block">Keep selling.</span>
          </h1>
          <p className="mt-4.5 max-w-[34em] text-lg leading-normal text-pretty sm:mt-6 lg:text-[21px]">
            DumosRx runs your checkout and stock offline, backs up when the network returns, and gives your shop its own online store.
            For pharmacies and shops of every kind.
          </p>
          <div className="mt-5.5 flex gap-2.5 sm:mt-8 sm:flex-wrap sm:gap-3">
            <LandingButton href={REGISTER_PATH} variant="white" className="flex-1 px-2.5 sm:flex-none sm:px-6">
              Start free trial
            </LandingButton>
            <LandingButton href={SALES_WHATSAPP_URL} variant="ghost" className="flex-1 px-2.5 sm:flex-none sm:px-6">
              <MessageCircle className="size-5.5" aria-hidden="true" />
              <span>
                <span className="hidden sm:inline">Chat on </span>WhatsApp
              </span>
            </LandingButton>
          </div>
          <TrialFinePrint />
        </div>
        <PosDemo />
      </div>
    </section>
  );
}
