import { normalizeNrn } from "@/lib/db/queries/nafdac-catalog";
import { splitNrnMatch } from "@/lib/utils/detect-identifier";

type NrnMatch = NonNullable<ReturnType<typeof splitNrnMatch>>;

export function nrnQueryMatch(nafdacNumber: string | undefined, query: string): NrnMatch | null {
  const queryNrn = normalizeNrn(query);
  if (queryNrn.length < 3 || !/\d/.test(queryNrn)) return null;
  return splitNrnMatch(nafdacNumber, queryNrn);
}

export function NrnMatchLabel({ match }: { match: NrnMatch }) {
  return (
    <span className="mr-2 shrink-0 rounded-md bg-slate-100 px-1.5 py-0.5 font-mono text-xs font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-200">
      <mark className="rounded-sm bg-amber-200/70 text-inherit dark:bg-amber-500/30">{match.matched}</mark>
      {match.rest}
    </span>
  );
}
