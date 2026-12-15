import { useEffect, useMemo, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import { HorizontalScrollFade } from "@/components/ui/scroll-fade";
import { getCategoryList } from "@/lib/db/queries/categories";
import { queryKeys } from "@/lib/query-keys";
import { cn } from "@/lib/utils";

const MAX_QUICK_PICKS = 5;

interface Props {
  value: string;
  lastUsed?: string;
  onPick: (name: string) => void;
}

export function CategoryQuickPicks({ value, lastUsed, onPick }: Props) {
  const { data: categories = [] } = useQuery({
    ...queryKeys.categories.list(),
    queryFn: () => getCategoryList(),
  });

  const onPickRef = useRef(onPick);
  useEffect(() => {
    onPickRef.current = onPick;
  }, [onPick]);

  const lastUsedKey = lastUsed?.trim().toLowerCase();
  const picks = useMemo(
    () =>
      categories
        .filter((category) => category.name)
        .sort(
          (a, b) =>
            Number(b.name.toLowerCase() === lastUsedKey) -
              Number(a.name.toLowerCase() === lastUsedKey) ||
            Number(b.productCount ?? 0) - Number(a.productCount ?? 0),
        )
        .slice(0, MAX_QUICK_PICKS)
        .map((category) => category.name),
    [categories, lastUsedKey],
  );
  const picksKey = picks.join("\0");
  const selectedKey = value.trim().toLowerCase();

  const pickNames = useMemo(() => (picksKey ? picksKey.split("\0") : []), [picksKey]);

  const pillButtons = useMemo(
    () =>
      pickNames.map((name) => {
        const selected = name.toLowerCase() === selectedKey;
        return (
          <button
            key={name}
            type="button"
            aria-pressed={selected}
            onClick={() => onPickRef.current(name)}
            className={cn(
              "h-8 shrink-0 rounded-full border px-3 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              selected
                ? "border-primary bg-primary/10 text-primary"
                : "border-slate-200 bg-white hover:border-primary dark:border-slate-700 dark:bg-slate-900",
            )}
          >
            {name}
          </button>
        );
      }),
    [pickNames, selectedKey],
  );

  if (picks.length === 0) return null;

  return (
    <HorizontalScrollFade
      containerClassName="min-w-0"
      className="flex items-center gap-1.5 overflow-x-auto touch-hide-scrollbar whitespace-nowrap px-0.5 pt-0.5 pb-2"
    >
      {pillButtons}
    </HorizontalScrollFade>
  );
}
