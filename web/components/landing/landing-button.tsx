import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

const VARIANTS = {
  white: "bg-white text-lp-deep hover:bg-lp-tint",
  ghost: "border-white/60 text-white hover:bg-white/10",
  blue: "bg-lp-blue text-white hover:bg-lp-deep",
  line: "border-lp-ink text-lp-ink hover:bg-lp-ink hover:text-white",
};

const SIZES = {
  md: "min-h-13.5 px-6 text-[17px]",
  sm: "min-h-11.5 px-4.5 text-base",
};

interface LandingButtonProps {
  href: string;
  variant: keyof typeof VARIANTS;
  size?: keyof typeof SIZES;
  className?: string;
  children: ReactNode;
}

export function LandingButton({ href, variant, size = "md", className, children }: LandingButtonProps) {
  return (
    <a
      href={href}
      className={cn(
        "inline-flex items-center justify-center gap-2.5 rounded-xl border-2 border-transparent font-semibold whitespace-nowrap no-underline transition-colors",
        VARIANTS[variant],
        SIZES[size],
        className,
      )}
    >
      {children}
    </a>
  );
}
