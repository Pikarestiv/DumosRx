"use client";

import * as React from "react";
import { Check, Plus, X } from "lucide-react";
import { useQuery } from "@tanstack/react-query";

import { cn } from "@/lib/utils";
import { Input } from "@/components/ui/input";
import { HintTooltip } from "@/components/ui/hint-tooltip";
import { useUppercaseDisplayClass } from "@/lib/hooks/use-uppercase-display";
import { getCategoryList } from "@/lib/db/queries/categories";
import { queryKeys } from "@/lib/query-keys";

interface CategoryComboboxProps {
  value: string;
  onValueChange: (value: string) => void;
  placeholder?: string;
  id?: string;
  disabled?: boolean;
  className?: string;
  lastUsed?: string;
  options?: readonly string[];
}

// Category picker backed by the real `categories` table - and by nothing else.
// Rationale: docs/CLIENT_COMMENTS.md#block-components-ui-category-combobox-tsx-L21
export function CategoryCombobox({
  value,
  onValueChange,
  placeholder = "Select or type category",
  id,
  disabled,
  className,
  lastUsed,
  options,
}: CategoryComboboxProps) {
  const capsClass = useUppercaseDisplayClass();
  const [open, setOpen] = React.useState(false);
  const [activeIndex, setActiveIndex] = React.useState(-1);
  const containerRef = React.useRef<HTMLDivElement>(null);
  const inputRef = React.useRef<HTMLInputElement>(null);
  const listRef = React.useRef<HTMLDivElement>(null);
  const listboxId = React.useId();
  const optionId = (index: number) => `${listboxId}-opt-${index}`;

  const { data: categories } = useQuery({
    ...queryKeys.categories.list(),
    queryFn: () => getCategoryList(),
    enabled: !options,
  });

  const names = React.useMemo(
    () => options ? [...options] : (categories ?? []).map((c) => c.name).filter(Boolean),
    [options, categories],
  );

  const filtered = React.useMemo(() => {
    const term = value.trim().toLowerCase();
    if (!term) {
      const pinned = names.find((name) => name.toLowerCase() === lastUsed?.toLowerCase());
      return pinned ? [pinned, ...names.filter((name) => name !== pinned)] : names;
    }
    return names.filter((name) => name.toLowerCase().includes(term));
  }, [names, value, lastUsed]);

  const typed = value.trim();
  const showCreateRow =
    typed.length > 0 &&
    !names.some((name) => name.toLowerCase() === typed.toLowerCase());

  const [indexedSearch, setIndexedSearch] = React.useState({ value, open });
  if (indexedSearch.value !== value || indexedSearch.open !== open) {
    setIndexedSearch({ value, open });
    setActiveIndex(-1);
  }

  React.useEffect(() => {
    if (!open) return;
    const activeOption = listRef.current?.querySelector<HTMLElement>(
      '[data-active="true"]',
    );
    activeOption?.scrollIntoView?.({ block: "nearest" });
  }, [activeIndex, open]);

  React.useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const commit = (next: string) => {
    onValueChange(next);
    setOpen(false);
  };

  const minIndex = showCreateRow ? -1 : 0;
  const canClear = value.length > 0 && !disabled;

  const clear = () => {
    onValueChange("");
    inputRef.current?.focus();
    setOpen(false);
  };

  return (
    <div className="relative w-full" ref={containerRef}>
      <Input
        id={id}
        ref={inputRef}
        role="combobox"
        aria-expanded={open}
        aria-controls={open ? listboxId : undefined}
        aria-autocomplete="list"
        aria-activedescendant={
          open && activeIndex >= minIndex ? optionId(activeIndex) : undefined
        }
        value={value}
        disabled={disabled}
        autoComplete="off"
        placeholder={placeholder}
        className={cn("w-full", canClear && "pr-8", capsClass, className)}
        onChange={(e) => {
          onValueChange(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            setOpen(false);
          } else if (e.key === "ArrowDown") {
            e.preventDefault();
            if (!open) setOpen(true);
            setActiveIndex((prev) => Math.min(prev + 1, filtered.length - 1));
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            if (!open) setOpen(true);
            setActiveIndex((prev) => Math.max(prev - 1, minIndex));
          } else if (e.key === "Home" && open) {
            e.preventDefault();
            setActiveIndex(minIndex);
          } else if (e.key === "End" && open) {
            e.preventDefault();
            setActiveIndex(filtered.length - 1);
          } else if (e.key === "Tab") {
            setOpen(false);
          } else if (e.key === "Enter" && open) {
            e.preventDefault();
            if (activeIndex >= 0 && activeIndex < filtered.length) {
              commit(filtered[activeIndex]);
            } else {
              setOpen(false);
            }
          }
        }}
      />
      {canClear && (
        <HintTooltip text="Clear category">
          <button
            type="button"
            aria-label="Clear category"
            onMouseDown={(e) => e.preventDefault()}
            onClick={clear}
            className="absolute right-2 top-1/2 -translate-y-1/2 rounded-sm text-muted-foreground hover:text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <X className="h-4 w-4" />
          </button>
        </HintTooltip>
      )}

      {open && (showCreateRow || filtered.length > 0 || names.length === 0) && (
        <div className="absolute z-[999] w-full mt-1 bg-popover text-popover-foreground shadow-xl rounded-md border border-border outline-none">
          <div
            ref={listRef}
            id={listboxId}
            role="listbox"
            aria-label="Categories"
            className="max-h-60 overflow-y-auto overscroll-contain touch-pan-y [-webkit-overflow-scrolling:touch] stable-scrollbar rounded-md p-1"
          >
            {showCreateRow && (
              <div
                id={optionId(-1)}
                role="option"
                aria-selected={activeIndex === -1}
                data-active={activeIndex === -1}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => commit(typed)}
                className={cn(
                  "flex cursor-pointer select-none items-center gap-2 rounded-sm px-2 py-1.5 text-sm font-semibold bg-primary/10 text-primary",
                  activeIndex === -1 && "ring-1 ring-primary/40",
                )}
              >
                <Plus className="h-3.5 w-3.5 shrink-0" />
                <span className={cn("truncate", capsClass)}>Create &quot;{typed}&quot;</span>
              </div>
            )}
            {names.length === 0 && (
              <div className="px-2 py-1.5 text-xs text-muted-foreground">
                No categories yet - type a name to create your first one.
              </div>
            )}
            {filtered.map((name, index) => (
              <div
                key={`${name}-${index}`}
                id={optionId(index)}
                role="option"
                aria-selected={name.toLowerCase() === typed.toLowerCase()}
                data-active={index === activeIndex}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => commit(name)}
                className={cn(
                  "relative flex cursor-pointer select-none items-center justify-between gap-2 rounded-sm px-2 py-1.5 text-sm outline-none hover:bg-accent hover:text-accent-foreground",
                  index === activeIndex && "bg-accent text-accent-foreground",
                )}
              >
                <span className={cn("truncate", capsClass)}>{name}</span>
                {!typed && index === 0 && name.toLowerCase() === lastUsed?.toLowerCase() && (
                  <span className="shrink-0 text-[10px] font-medium text-muted-foreground">Last used</span>
                )}
                {name.toLowerCase() === typed.toLowerCase() && (
                  <Check className="h-3.5 w-3.5 shrink-0 text-primary" />
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
