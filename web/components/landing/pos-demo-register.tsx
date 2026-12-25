import { BookOpen, Droplets, FlaskConical, Pill, Syringe, type LucideIcon } from "lucide-react";
import { DEMO_PRODUCTS, formatNaira, saleNote, saleTotal, type DemoState } from "@/lib/landing/pos-demo";
import { cn } from "@/lib/utils";

const ICONS: LucideIcon[] = [Droplets, Syringe, BookOpen, FlaskConical, Syringe, Pill];

interface PosDemoRegisterProps {
  state: DemoState;
  onAdd: (index: number) => void;
  onCharge: () => void;
}

export function PosDemoRegister({ state, onAdd, onCharge }: PosDemoRegisterProps) {
  const total = saleTotal(state.quantities);
  const items = state.quantities.reduce((sum, quantity) => sum + quantity, 0);

  return (
    <div className="grid sm:grid-cols-[minmax(0,1fr)_256px]">
      <div className="grid grid-cols-2 content-start gap-2.5 p-3.5 sm:grid-cols-3 lp-wide:max-lp-xwide:grid-cols-2">
        {DEMO_PRODUCTS.map((product, index) => {
          const Icon = ICONS[index];
          return (
            <button
              key={product.name}
              type="button"
              onClick={() => onAdd(index)}
              className={cn(
                "flex flex-col rounded-[14px] border-[1.5px] border-lp-ink/10 bg-white p-2.25 text-left transition-[border-color,transform] hover:border-lp-blue active:scale-[0.97]",
                product.wideOnly && "hidden sm:flex lp-wide:max-lp-xwide:hidden",
              )}
            >
              <span className="flex h-10.5 items-center justify-center rounded-[9px] bg-lp-tint text-lp-blue sm:h-14.5">
                <Icon className="size-7" strokeWidth={1.8} aria-hidden="true" />
              </span>
              <b className="mx-0.5 mt-2.25 mb-1.75 text-sm leading-tight font-semibold sm:min-h-[2.5em]">{product.name}</b>
              <span className="mx-0.5 mt-auto mb-0.5 flex items-center justify-between gap-1 text-[15px] font-bold text-lp-blue">
                {formatNaira(product.price)}
                <em className={cn("text-[13px] whitespace-nowrap not-italic", product.low ? "font-bold text-lp-ink" : "font-medium text-lp-ink/70")}>
                  {product.left} left
                </em>
              </span>
            </button>
          );
        })}
      </div>

      <div className="flex flex-col border-t border-lp-ink/10 bg-white p-4 sm:border-t-0 sm:border-l">
        <div className="mb-1.5 flex items-baseline justify-between text-base font-bold">
          Current sale
          <span className="text-sm font-medium text-lp-ink/70">
            {items} {items === 1 ? "item" : "items"}
          </span>
        </div>
        <div className="min-h-30.5 flex-1 sm:min-h-44">
          {state.quantities.map((quantity, index) =>
            quantity > 0 ? (
              <div key={DEMO_PRODUCTS[index].name} className="flex justify-between gap-2.5 border-b border-lp-ink/10 py-2.25 text-[14.5px] leading-snug">
                <div>
                  <b className="font-semibold">{DEMO_PRODUCTS[index].name}</b>
                  <br />
                  <span className="text-lp-ink/70">
                    {quantity} × {formatNaira(DEMO_PRODUCTS[index].price)}
                  </span>
                </div>
                <div className="font-semibold tabular-nums">{formatNaira(quantity * DEMO_PRODUCTS[index].price)}</div>
              </div>
            ) : null,
          )}
          {total === 0 && (
            <p className="py-5.5 text-[15px] leading-snug text-lp-ink/70">
              <b className="mb-1 block text-[17px] text-lp-ink">{saleNote(state)}</b>
              Tap a product to start the next one.
            </p>
          )}
        </div>
        <div className="flex justify-between py-3 text-[19px] font-bold tabular-nums">
          <span>Total</span>
          <span>{formatNaira(total)}</span>
        </div>
        <button
          type="button"
          onClick={onCharge}
          disabled={total === 0}
          className="min-h-13 w-full rounded-xl bg-lp-blue text-[17px] font-bold text-white hover:bg-lp-deep disabled:cursor-default disabled:opacity-45"
        >
          Charge {formatNaira(total)}
        </button>
      </div>
    </div>
  );
}
