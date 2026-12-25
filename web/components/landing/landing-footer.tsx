import Image from "next/image";
import { LOGIN_PATH, REGISTER_PATH, SALES_WHATSAPP_URL } from "@/lib/landing/links";
import { CurrentYear } from "./current-year";

const COLUMNS = [
  {
    title: "Product",
    links: [
      { href: "#online-store", label: "Online store" },
      { href: "#stock", label: "Stock and expiry" },
      { href: "#pricing", label: "Pricing" },
      { href: "/downloads/", label: "Downloads" },
    ],
  },
  {
    title: "Help",
    links: [
      { href: "/guides/", label: "Guides" },
      { href: "/faq/", label: "Questions" },
      { href: "/support/", label: "Support" },
      { href: SALES_WHATSAPP_URL, label: "WhatsApp" },
    ],
  },
  {
    title: "Account",
    links: [
      { href: LOGIN_PATH, label: "Sign in" },
      { href: REGISTER_PATH, label: "Start free trial" },
      { href: "/privacy/", label: "Privacy" },
      { href: "/terms/", label: "Terms" },
    ],
  },
];

export function LandingFooter() {
  return (
    <footer className="on-blue bg-lp-ink px-5 pt-11 pb-7 text-[15px] text-white sm:px-[5vw] sm:pt-14 sm:pb-10 sm:text-base">
      <div className="mx-auto grid max-w-310 grid-cols-3 gap-x-3 gap-y-6.5 sm:gap-x-8 sm:gap-y-9 md:grid-cols-[2fr_1fr_1fr_1fr]">
        <div className="col-span-full md:col-span-1">
          <Image src="/images/landing/logo-white.webp" alt="DumosRx" width={146} height={32} loading="lazy" className="h-auto w-36.5" />
          <p className="mt-4 hidden max-w-[34ch] text-white/75 sm:block">
            Checkout, stock and online stores for pharmacies and shops.
          </p>
        </div>
        {COLUMNS.map((column) => (
          <div key={column.title}>
            <b className="mb-1.5 block">{column.title}</b>
            <ul>
              {column.links.map((link) => (
                <li key={link.label}>
                  <a href={link.href} className="inline-block py-1.75 text-white/75 no-underline hover:text-white hover:underline">
                    {link.label}
                  </a>
                </li>
              ))}
            </ul>
          </div>
        ))}
        <p className="col-span-full border-t border-white/20 pt-4.5 sm:pt-5.5">© <CurrentYear fallback={new Date().getFullYear()} /> DumosRx</p>
      </div>
    </footer>
  );
}
