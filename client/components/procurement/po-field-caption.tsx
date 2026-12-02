interface POFieldCaptionProps {
  id?: string;
  text?: string;
  description?: string;
}

/** The fixed-height line under each PO line input. Rendered empty where there
 * is nothing to say so every input in a row stays on the same baseline. */
export function POFieldCaption({ id, text, description }: POFieldCaptionProps) {
  return (
    <p
      data-slot="po-field-caption"
      aria-hidden={text ? undefined : true}
      className="h-4 mt-0.5 text-right text-[11px] leading-4 text-muted-foreground tabular-nums whitespace-nowrap"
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
