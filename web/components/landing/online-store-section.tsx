import Image from "next/image";
import { storefrontPath } from "@/lib/landing/links";
import { cn } from "@/lib/utils";
import { SectionHeading } from "./section-heading";

const STORES = [
  {
    name: "Cutis Aesthetics & Med Spa",
    blurb: "1,928 beauty products from one shop in Awka, open to anyone with the link.",
    slug: "cutis-aesthetics",
    image: "/images/landing/store-cutis.webp",
    height: 999,
    alt: "Cutis Aesthetics online store on a phone, showing skincare products with prices in naira",
    tone: "bg-lp-cutis text-white",
  },
  {
    name: "Divamax Quincallerie",
    blurb: "Water heaters, pumps and lights in Ngaoundéré. Shoppers read it in French or English.",
    slug: "divamax",
    image: "/images/landing/store-divamax.webp",
    height: 923,
    alt: "Divamax Quincallerie online store on a phone, showing water heaters and pumps with prices in FCFA",
    tone: "bg-lp-divamax text-lp-ink",
  },
];

const STEPS = [
  { title: "You share one link", body: "Put it on your WhatsApp Status, Instagram bio or shop sign." },
  { title: "Customers order", body: "They see the price and whether it's in stock before they ask." },
  { title: "You hand it over", body: "Pickup or pay on delivery. Card payment is on Enterprise." },
];

export function OnlineStoreSection() {
  return (
    <section id="online-store" className="px-5 py-10.5 sm:px-[5vw] sm:py-[clamp(64px,8vw,112px)]">
      <div className="mx-auto max-w-310">
        <SectionHeading
          title="Your shop gets its own online store"
          lead="It fills from the stock you already have in DumosRx, so you don't type anything twice. These two are live. Open them."
        />
        <div className="grid gap-5 lp-wide:grid-cols-2">
          {STORES.map((store) => (
            <article
              key={store.slug}
              className={cn(
                "grid overflow-hidden rounded-[22px] px-6 pt-6 sm:h-121 sm:grid-cols-[minmax(0,1fr)_minmax(0,284px)] sm:gap-6 sm:rounded-[26px] sm:px-8.5 sm:pt-8.5",
                store.tone,
              )}
            >
              <div className="flex flex-col items-start pb-2.5 sm:pb-9">
                <h3 className="text-[clamp(23px,2.2vw,30px)] leading-tight font-bold tracking-tight text-balance">{store.name}</h3>
                <p className="mt-3 text-[17px] leading-snug">{store.blurb}</p>
                <a href={storefrontPath(store.slug)} className="mt-0.5 py-3 font-semibold underline underline-offset-5 sm:mt-auto">
                  Visit the store
                </a>
              </div>
              <div className="lp-phone mx-auto max-h-56 w-[min(270px,88%)] self-stretch overflow-hidden bg-white shadow-2xl sm:mx-0 sm:max-h-none sm:w-auto">
                <Image src={store.image} alt={store.alt} width={540} height={store.height} loading="lazy" className="h-auto w-full" />
              </div>
            </article>
          ))}
        </div>
        <ul className="mt-6.5 grid gap-3.5 sm:mt-9 md:grid-cols-3 md:gap-x-12">
          {STEPS.map((step) => (
            <li key={step.title} className="text-base leading-snug text-lp-ink/70 sm:text-[17px]">
              <b className="mb-0.75 block text-[17px] tracking-tight text-lp-ink sm:text-[19px]">{step.title}</b>
              {step.body}
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
