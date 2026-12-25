"use client";

import { usePosDemo } from "@/hooks/use-pos-demo";
import { formatNaira, pillText, queueMessage, visibleSlips } from "@/lib/landing/pos-demo";
import { cn } from "@/lib/utils";
import { PosDemoRegister } from "./pos-demo-register";

export function PosDemo() {
  const { state, add, charge, toggleNetwork } = usePosDemo();
  const { online, sending } = state;

  return (
    <div>
      <button
        type="button"
        role="switch"
        aria-checked={online}
        onClick={toggleNetwork}
        className="mb-3.5 flex min-h-17 w-full items-center justify-between gap-4 rounded-[18px] bg-lp-deep py-2.5 pr-3 pl-4.5 text-left text-white sm:pl-5.5"
      >
        <span>
          <b className="block text-lg leading-tight font-bold">{online ? "The network is on" : "The network is off"}</b>
          <small className="block text-[15px] leading-snug text-white/85">
            {online ? "Switch it off and sell again." : "Sell something, then switch it back on."}
          </small>
        </span>
        <span aria-hidden="true" className={cn("relative h-12 w-23 shrink-0 rounded-3xl transition-colors", online ? "bg-white" : "bg-lp-ink/60")}>
          <i className={cn("absolute top-1.25 left-1.25 size-9.5 rounded-full transition-transform", online ? "translate-x-11 bg-lp-blue" : "bg-white")} />
        </span>
      </button>

      <div className="relative z-2 overflow-hidden rounded-[20px] bg-lp-tint text-lp-ink shadow-2xl shadow-lp-ink/40">
        <div className="flex items-center justify-between gap-3 border-b border-lp-ink/10 bg-white px-4.5 py-3.5">
          <div>
            <strong className="block text-lg leading-tight">Point of sale</strong>
            <span className="text-sm text-lp-ink/70">Sample prices</span>
          </div>
          <span
            aria-live="polite"
            className={cn(
              "inline-flex items-center gap-2 rounded-full px-3.25 py-2 text-sm font-semibold whitespace-nowrap",
              online ? "bg-lp-tint text-lp-deep" : "bg-lp-ink/10 text-lp-ink/80",
            )}
          >
            <i className={cn("size-2.25 rounded-full", online ? "bg-lp-blue" : "bg-lp-ink/60")} />
            {pillText(state)}
          </span>
        </div>
        <PosDemoRegister state={state} onAdd={add} onCharge={charge} />
      </div>

      <div className="relative z-1 mx-3 -mt-1.5 flex flex-wrap items-start gap-2 sm:mx-4.5 sm:min-h-26 sm:gap-3.5">
        {visibleSlips(state).map((slip) => (
          <div
            key={slip.label}
            className={cn(
              "lp-slip flex-[0_1_calc(33.33%-6px)] bg-lp-tint px-2.5 pt-5 pb-4 text-[13px] leading-snug text-lp-ink tabular-nums transition-[transform,opacity] duration-500 sm:w-37 sm:flex-none sm:px-3.25 sm:pt-5.5 sm:text-sm",
              sending && "-translate-y-17.5 opacity-0",
            )}
          >
            {slip.label}
            <b className="block text-base font-bold sm:text-[17px]">{formatNaira(slip.amount)}</b>
            Saved here
          </div>
        ))}
        <p aria-live="polite" className="flex-[1_1_100%] pt-3.5 text-base leading-snug font-medium text-white sm:flex-[1_1_200px] sm:pt-5.5">
          {queueMessage(state)}
        </p>
      </div>
    </div>
  );
}
