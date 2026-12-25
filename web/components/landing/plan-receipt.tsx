import type { BillingPeriod, PlanReceipt as Receipt } from "@/lib/landing/plan-receipts";
import { registerForPlan, SALES_WHATSAPP_URL } from "@/lib/landing/links";
import { formatNaira } from "@/lib/landing/pos-demo";
import { cn } from "@/lib/utils";
import { LandingButton } from "./landing-button";

const COPY: Record<Receipt["id"], { audience: string; note: string }> = {
  free: { audience: "One person, one device.", note: "Nothing is backed up online. If the device is lost, so are your records." },
  starter: { audience: "One shop with a few staff.", note: "See your sales from any browser, even when you're not in the shop." },
  pro: { audience: "A busy shop you want to watch from your phone.", note: "Also suggests what else to offer a customer while you're ringing up the sale." },
  enterprise: { audience: "Several branches under one owner.", note: "See every branch from one login, with your own branding." },
};

function Cta({ id }: { id: Receipt["id"] }) {
  const shared = "mt-auto w-full px-3 text-base";
  if (id === "free") return <LandingButton href={registerForPlan("free")} variant="line" className={shared}>Download free</LandingButton>;
  if (id === "enterprise") return <LandingButton href={SALES_WHATSAPP_URL} variant="line" className={shared}>Talk to us</LandingButton>;
  return <LandingButton href={registerForPlan(id)} variant="blue" className={shared}>Start free trial</LandingButton>;
}

function Amount({ value, period }: { value: string; period: string }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-2 pt-4 pb-1">
      <b className="text-[34px] leading-tight font-extrabold tracking-[-0.035em] tabular-nums">{value}</b>
      <span className="text-[14.5px] text-lp-ink/70">{period}</span>
    </div>
  );
}

interface PlanReceiptProps {
  receipt: Receipt;
  billing: BillingPeriod;
  selected: boolean;
}

export function PlanReceipt({ receipt, billing, selected }: PlanReceiptProps) {
  const copy = COPY[receipt.id];
  const price = billing === "year" ? receipt.priceYearly : receipt.priceMonthly;
  return (
    <article className={cn("lp-receipt sm:flex", selected ? "flex" : "hidden")}>
      <div className="flex flex-1 flex-col bg-white px-5.5 pt-6.5 pb-9 sm:pt-7 sm:pb-9.5">
        <h3 className="text-[27px] leading-tight font-bold tracking-tight">{receipt.name}</h3>
        <p className="mt-1 mb-4 text-base leading-snug text-lp-ink/70 lp-wide:min-h-[2.8em]">{copy.audience}</p>
        <dl className="border-y-2 border-dashed border-lp-ink/30 py-2.5">
          {receipt.lines.map((line) => (
            <div key={line.label} className="flex justify-between gap-3 py-1.5 text-[15px] leading-snug">
              <dt className="text-lp-ink/70">{line.label}</dt>
              <dd className={cn("text-right", line.included ? "font-semibold" : "text-lp-ink/70")}>{line.value}</dd>
            </div>
          ))}
        </dl>
        {price === 0 ? (
          <Amount value={formatNaira(0)} period="always" />
        ) : (
          <Amount value={formatNaira(price)} period={billing === "year" ? "a year" : "a month"} />
        )}
        <p className="mb-4.5 text-[15px] leading-snug text-lp-ink/70 lp-wide:min-h-[4.2em]">{copy.note}</p>
        <Cta id={receipt.id} />
      </div>
    </article>
  );
}
