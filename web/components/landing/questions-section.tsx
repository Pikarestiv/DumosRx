"use client";

import { useState } from "react";
import { ChevronDown } from "lucide-react";
import { useLandingPricing } from "@/hooks/use-landing-pricing";
import { cn } from "@/lib/utils";
import { H2 } from "./section-heading";

const questions = (trialDays: number) => [
  {
    q: "What if there's no internet for days?",
    a: "Keep selling. Sales are saved on your device, and they back up when you're next online. You only need internet to sign up, to back up and to run your online store.",
  },
  {
    q: "What do I need to buy?",
    a: "Nothing, if you have a computer (Windows 10 or later, Mac or Linux) or an Android phone. A receipt printer and barcode scanner help, but your phone camera can scan too.",
  },
  {
    q: "I have hundreds of products. Must I type them all?",
    a: "No. You can import a spreadsheet (CSV or Excel). If you'd rather add them as you go, only the name is required.",
  },
  {
    q: "Can my staff see my profit?",
    a: "Only if you let them. Each person signs in separately, and you choose what they can see and do.",
  },
  {
    q: `What happens after ${trialDays} days?`,
    a: "You choose a plan, or your shop moves to Free on its own. We don't ask for a card to start the trial, so nothing is charged by surprise.",
  },
  {
    q: "Can I change or cancel my plan?",
    a: "Yes. You pay for a month or a year at a time, and nothing renews by itself. To change plan, pay for the new one from Billing in your settings. It starts straight away.",
  },
];

export function QuestionsSection() {
  const [open, setOpen] = useState<number | null>(null);
  const { trialDays } = useLandingPricing();

  return (
    <section id="questions" className="px-5 py-10.5 sm:px-[5vw] sm:py-[clamp(64px,8vw,112px)]">
      <div className="mx-auto max-w-310">
        <h2 className={H2}>Questions shop owners ask us</h2>
        <div className="mt-[clamp(28px,4vw,48px)] grid border-b border-lp-ink/15 sm:grid-cols-2 sm:gap-x-16 sm:gap-y-9 sm:border-0">
          {questions(trialDays).map((item, index) => {
            const expanded = open === index;
            return (
              <div key={item.q} className="border-t border-lp-ink/15 sm:border-0">
                <h3 className="text-lg leading-tight font-bold tracking-tight sm:text-xl">
                  <button
                    type="button"
                    aria-expanded={expanded}
                    onClick={() => setOpen(expanded ? null : index)}
                    className="flex min-h-14.5 w-full items-center justify-between gap-4 py-2.5 text-left sm:hidden"
                  >
                    {item.q}
                    <span className={cn("shrink-0 transition-transform", expanded && "rotate-180")}>
                      <ChevronDown className="size-4.5" aria-hidden="true" />
                    </span>
                  </button>
                  <span className="hidden sm:inline">{item.q}</span>
                </h3>
                <p className={cn("pb-4.5 text-lp-ink/75 text-pretty sm:mt-2 sm:block sm:pb-0", expanded ? "block" : "hidden")}>{item.a}</p>
              </div>
            );
          })}
        </div>
        <p className="mt-10 hidden sm:block">
          <a href="/faq/" className="font-semibold text-lp-blue underline underline-offset-4 hover:text-lp-deep">
            Read more questions
          </a>
        </p>
      </div>
    </section>
  );
}
