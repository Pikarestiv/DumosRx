import { guidePath } from "@/lib/landing/links";
import { cn } from "@/lib/utils";
import { H2 } from "./section-heading";

const SITUATIONS = [
  {
    moment: "She has ₦2,000 cash and wants to transfer the rest.",
    answer: "Split one sale across cash, transfer and card.",
    guide: "split-payments",
    link: "Split payments",
  },
  {
    moment: "A regular says he'll pay on Friday.",
    answer: "Sell on credit with a limit, and see who owes you what.",
    guide: "credit-sales",
    link: "Credit sales",
  },
  {
    moment: "He runs back for one more thing.",
    answer: "Park his sale and serve the next person.",
    guide: "hold-cart",
    link: "Park a sale",
    wideOnly: true,
  },
  {
    moment: "You've run out, but the shop next door has it.",
    answer: "Get it from them, sell it, and still see your real profit.",
    guide: "spot-sourcing",
    link: "Sourced items",
  },
  {
    moment: "A customer brings back a damaged pack.",
    answer: "Refund it and write it off. If it's still good, put it back in stock.",
    guide: "customer-returns-disposition",
    link: "Returns",
    wideOnly: true,
  },
  {
    moment: "Stock keeps going missing.",
    answer: "Hide exact quantities from staff, then do a blind count.",
    guide: "hide-stock-numbers",
    link: "Hidden counts",
  },
];

export function CounterSection() {
  return (
    <section className="bg-lp-ink px-5 py-10.5 text-white sm:px-[5vw] sm:py-[clamp(64px,8vw,112px)]">
      <div className="mx-auto max-w-310">
        <h2 className={H2}>For the things that happen at your counter</h2>
        <ul className="mt-[clamp(28px,3.5vw,48px)]">
          {SITUATIONS.map((item) => (
            <li
              key={item.guide}
              className={cn(
                "grid items-baseline gap-1 border-t border-white/20 py-4 last:pb-0 sm:gap-2 sm:py-5 sm:last:pb-5 md:grid-cols-[6fr_6fr_124px] md:gap-x-10 md:py-5.5",
                item.wideOnly && "hidden sm:grid",
              )}
            >
              <b className="text-[clamp(19px,1.7vw,23px)] leading-tight font-semibold tracking-tight">{item.moment}</b>
              <span className="text-lg leading-snug text-white/80">{item.answer}</span>
              <a href={guidePath(item.guide)} className="hidden py-1.5 text-base font-medium whitespace-nowrap text-lp-tint underline underline-offset-4 hover:text-white sm:inline">
                {item.link}
              </a>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
