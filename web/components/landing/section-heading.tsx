import { cn } from "@/lib/utils";

export const H2 = "text-[clamp(32px,4.1vw,54px)] leading-[1.06] font-bold tracking-[-0.032em] text-balance";
export const LEAD = "text-[clamp(17px,1.45vw,20px)] leading-normal text-lp-ink/75 max-w-[58ch] text-pretty";

interface SectionHeadingProps {
  title: string;
  lead: string;
  className?: string;
}

export function SectionHeading({ title, lead, className }: SectionHeadingProps) {
  return (
    <div className={cn("mb-6.5 grid items-end gap-3.5 sm:mb-[clamp(32px,4vw,52px)] md:grid-cols-[7fr_5fr] md:gap-x-14", className)}>
      <h2 className={H2}>{title}</h2>
      <p className={LEAD}>{lead}</p>
    </div>
  );
}
