import { Check, Info, Loader2 } from "lucide-react";
import { OpenProductLink } from "./open-product-link";
import type { useIdentifierEntry } from "./use-identifier-entry";

interface Props {
  entry: ReturnType<typeof useIdentifierEntry>;
  hint: string;
  onOpenExisting: () => void;
}

const SCAN_STATUS_TEXT = new Map([
  ["none", "No match found — you can still save"],
  ["failed", "Couldn’t look up — you can still save"],
]);

export function NameFieldStatus({ entry, hint, onOpenExisting }: Props) {
  const { existing, scanConflict, barcodeOwner, nameSideState, autofill } = entry;
  const summary = autofill.summary;

  if (scanConflict) {
    return (
      <p role="status" className="flex flex-wrap items-center gap-1.5 text-sm text-amber-800 dark:text-amber-300">
        <Info className="size-3.5 shrink-0" aria-hidden="true" />
        Scanned barcode {scanConflict.code} was not used: the Barcode field already has {scanConflict.barcode}. Clear it
        first to replace it.
      </p>
    );
  }

  if (existing || barcodeOwner) {
    const owner = existing ?? barcodeOwner;
    return (
      <p role="status" className="flex flex-wrap items-center gap-1.5 text-sm text-amber-800 dark:text-amber-300">
        <Info className="size-3.5 shrink-0" aria-hidden="true" />
        {existing ? "Already in your catalog" : "This barcode belongs to"}: &ldquo;{owner?.name}&rdquo; ·
        {owner && <OpenProductLink productId={owner.id} onNavigate={onOpenExisting} />}
      </p>
    );
  }

  if (summary) {
    return (
      <p role="status" className="flex flex-wrap items-center gap-1.5 text-sm text-emerald-700 dark:text-emerald-400">
        <Check className="size-3.5 shrink-0" aria-hidden="true" />
        <span>{[summary.title, ...summary.details].join(" · ")} ·</span>
        <button
          type="button"
          onClick={autofill.undo}
          className="font-semibold underline underline-offset-2 hover:no-underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-sm"
        >
          Undo
        </button>
      </p>
    );
  }

  if (nameSideState?.status === "looking") {
    return (
      <p role="status" className="flex items-center gap-1.5 text-sm text-muted-foreground">
        <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
        Looking up barcode {nameSideState.code}…
      </p>
    );
  }

  const scanText = nameSideState?.origin === "scan" ? SCAN_STATUS_TEXT.get(nameSideState.status) : undefined;
  return <p className="text-sm text-muted-foreground">{scanText ?? hint}</p>;
}
