import { H2, LEAD } from "./section-heading";
import { cn } from "@/lib/utils";

const BATCHES = [
  { label: "7 left, 8 weeks. Sells next", width: "w-[10%]", next: true },
  { label: "24 left, 9 months", width: "w-1/2", next: false },
  { label: "40 left, 17 months", width: "w-[94%]", next: false },
];

function BatchChart() {
  return (
    <figure
      aria-label="Three batches of one product: 7 left expiring in 8 weeks, 24 left expiring in 9 months, 40 left expiring in 17 months. The first is sold next."
      className="rounded-[22px] border-[1.5px] border-lp-ink/15 bg-white px-4.5 pt-5.5 pb-4.5 sm:px-7 sm:pt-6.5 sm:pb-5.5"
    >
      <p className="mb-4.5 text-lg font-bold">
        Aciclovir cream <span className="text-[15px] font-normal text-lp-ink/70">3 batches, 71 left (sample)</span>
      </p>
      <div className="relative pt-9 pb-px">
        <div className="absolute top-6.5 bottom-0 left-0 w-[16.7%] rounded-lg bg-lp-tint">
          <span className="absolute -top-6.75 left-0 text-sm font-semibold whitespace-nowrap text-lp-deep">Expiry warning: 90 days</span>
        </div>
        {BATCHES.map((batch) => (
          <div key={batch.label} className="relative mb-4">
            <div className={cn("h-9.5 rounded-r-lg", batch.width, batch.next ? "bg-lp-blue" : "bg-lp-blue/30")} />
            <p
              className={cn(
                "absolute top-0 flex h-9.5 items-center px-2.5 text-sm font-semibold whitespace-nowrap sm:px-3.5 sm:text-[15px]",
                batch.next ? "left-[16.7%]" : "left-0",
              )}
            >
              {batch.label}
            </p>
          </div>
        ))}
      </div>
      <div className="flex justify-between pt-1 text-sm text-lp-ink/70">
        <span>Today</span>
        <span>18 months</span>
      </div>
    </figure>
  );
}

export function StockSection() {
  return (
    <section id="stock" className="px-5 pb-10.5 sm:px-[5vw] sm:pb-[clamp(64px,8vw,112px)]">
      <div className="mx-auto max-w-310">
        <div className="grid items-center gap-8 md:grid-cols-[5fr_7fr] md:gap-[clamp(32px,5vw,80px)]">
          <div>
            <h2 className={H2}>Sell what expires first</h2>
            <p className={cn(LEAD, "mt-4.5")}>
              Every delivery keeps its own batch number and expiry date. At checkout, DumosRx takes from the batch that expires soonest,
              and warns you before the rest go bad.
            </p>
          </div>
          <BatchChart />
        </div>
        <div className="mt-12 sm:mt-[clamp(64px,8vw,104px)]">
          <div className="mb-5 grid items-end gap-x-14 gap-y-3 sm:mb-7.5 md:grid-cols-[5fr_7fr]">
            <h3 className="text-[clamp(23px,2.2vw,30px)] leading-tight font-bold tracking-tight text-balance">
              Know what to buy before customers ask for it
            </h3>
            <p className={cn(LEAD, "hidden sm:block")}>What has finished, and what sold fastest this week, on one screen.</p>
          </div>
          <div className="-mr-5 max-h-61 overflow-hidden rounded-l-[20px] border-[1.5px] border-lp-ink/15 bg-white shadow-xl shadow-lp-ink/10 sm:mr-0 sm:max-h-96 sm:rounded-[20px]">
            {/* eslint-disable-next-line @next/next/no-img-element -- next/image drops srcSet under unoptimized static export */}
            <img
              src="/images/landing/app-stock.webp"
              srcSet="/images/landing/app-stock.webp 1x, /images/landing/app-stock@2x.webp 2x"
              alt="DumosRx inventory screen: a Needs attention list of products that are out of stock, each with a Reorder button, beside a Fast movers list for the last 7 days"
              width={1192}
              height={370}
              loading="lazy"
              decoding="async"
              className="h-auto w-[max(1192px,100%)] max-w-none"
            />
          </div>
        </div>
      </div>
    </section>
  );
}
