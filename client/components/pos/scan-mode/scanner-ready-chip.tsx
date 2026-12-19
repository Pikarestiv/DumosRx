import { cn } from "@/lib/utils";

export function ScannerReadyChip({ className }: { className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full bg-emerald-500/15 px-3 py-1 text-sm font-semibold text-emerald-700 dark:text-emerald-400",
        className,
      )}
    >
      <span aria-hidden="true" className="h-2 w-2 rounded-full bg-emerald-500" />
      USB scanner ready
    </span>
  );
}
