import { cn } from "@/lib/utils";

interface POFieldCaptionProps {
  id?: string;
  text?: string;
  description?: string;
  tone?: "warning";
}

/** The fixed-height line under each PO line input. Rendered empty where there
 * is nothing to say so every input in a row stays on the same baseline. */
export function POFieldCaption({ id, text, description, tone }: POFieldCaptionProps) {
  return (
    <p
      data-slot="po-field-caption"
      aria-hidden={text ? undefined : true}
      className={cn(
        "h-4 mt-0.5 text-right text-[11px] leading-4 tabular-nums whitespace-nowrap",
        tone === "warning" ? "text-destructive" : "text-muted-foreground",
      )}
    >
      {text && (
        <>
          <span aria-hidden>{text}</span>
          <span id={id} className="sr-only">{description}</span>
        </>
      )}
    </p>
  );
}
