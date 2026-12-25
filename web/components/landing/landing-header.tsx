"use client";

import { useState } from "react";
import Link from "next/link";
import Image from "next/image";
import { Menu } from "lucide-react";
import { ServerSelector } from "@/components/ui/server-selector";
import { LOGIN_PATH, REGISTER_PATH, SALES_WHATSAPP_URL } from "@/lib/landing/links";
import { LandingButton } from "./landing-button";

const NAV = [
  { href: "#online-store", label: "Online store" },
  { href: "#stock", label: "Stock and expiry" },
  { href: "#pricing", label: "Pricing" },
  { href: "/guides/", label: "Guides" },
];

export function LandingHeader() {
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);

  return (
    <header className="on-blue sticky top-0 z-20 bg-lp-blue px-5 text-white sm:px-[5vw]">
      <div className="relative mx-auto flex h-17 max-w-310 items-center gap-2.5 lg:h-19 lg:gap-7">
        <Link href="/" aria-label="DumosRx home" className="shrink-0">
          <Image src="/images/landing/logo-white.webp" alt="DumosRx" width={146} height={32} priority className="h-auto w-32 sm:w-36.5" />
        </Link>
        <nav
          aria-label="Main"
          className={`${open ? "flex" : "hidden"} absolute inset-x-0 top-full -mx-5 flex-col bg-lp-deep px-5 pt-2.5 pb-5 text-lg font-medium sm:-mx-[5vw] sm:px-[5vw] lg:static lg:mx-0 lg:ml-auto lg:flex lg:flex-row lg:gap-7 lg:bg-transparent lg:p-0 lg:text-base`}
        >
          {NAV.map((item) => (
            <a key={item.href} href={item.href} onClick={close} className="border-b border-white/20 py-3 hover:underline hover:underline-offset-6 lg:border-0">
              {item.label}
            </a>
          ))}
          <a href={LOGIN_PATH} onClick={close} className="border-b border-white/20 py-3 lg:hidden">
            Sign in
          </a>
          <a href={REGISTER_PATH} onClick={close} className="py-3 lg:hidden">
            Start free trial
          </a>
        </nav>
        <a href={LOGIN_PATH} className="hidden py-3 font-medium hover:underline hover:underline-offset-6 lg:inline">
          Sign in
        </a>
        <LandingButton href={REGISTER_PATH} variant="white" size="sm" className="hidden lg:inline-flex">
          Start free trial
        </LandingButton>
        <LandingButton href={SALES_WHATSAPP_URL} variant="ghost" size="sm" className="ml-auto lg:hidden">
          WhatsApp
        </LandingButton>
        <ServerSelector />
        <button
          type="button"
          aria-label="Menu"
          aria-expanded={open}
          onClick={() => setOpen((value) => !value)}
          className="inline-flex size-11.5 items-center justify-center rounded-xl border-2 border-white/60 lg:hidden"
        >
          <Menu className="size-5.5" aria-hidden="true" />
        </button>
      </div>
    </header>
  );
}
