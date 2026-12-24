import { fieldLabel } from "@/lib/catalog-edit";

const labels = (fields: string[]) => fields.map((field) => fieldLabel(field).toLowerCase()).join(", ");

interface DifferenceNotesProps {
  differing: string[];
  missing: string[];
}

export function DifferenceNotes({ differing, missing }: DifferenceNotesProps) {
  return (
    <>
      {differing.length > 0 && <p className="text-xs font-semibold text-amber-700 dark:text-amber-300">Different: {labels(differing)}</p>}
      {missing.length > 0 && <p className="text-xs text-slate-500 dark:text-slate-400">No {labels(missing)} recorded</p>}
    </>
  );
}
