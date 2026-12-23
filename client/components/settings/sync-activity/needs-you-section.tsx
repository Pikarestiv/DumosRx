import { SETTINGS_CARD_SURFACE } from "@/components/settings/shared/settings-card";
import { cn } from "@/lib/utils";
import type { StuckCard as StuckCardModel } from "@/lib/utils/sync-activity";
import type { SyncActivityRow } from "@/lib/db/queries/sync-activity";
import { StuckCard } from "./stuck-card";

export function NeedsYouSection({
  cards,
  loadRows,
  onFix,
  supportText,
}: {
  cards: StuckCardModel[];
  loadRows: (card: StuckCardModel) => Promise<SyncActivityRow[]>;
  onFix: (card: StuckCardModel) => void;
  supportText: (card: StuckCardModel, rows: SyncActivityRow[]) => string;
}) {
  if (cards.length === 0) return null;
  const primaryKey = cards.find((card) => card.fix !== "support")?.key;

  return (
    <section aria-labelledby="sync-needs-you" className={cn(SETTINGS_CARD_SURFACE, "overflow-hidden border-amber-500/50 dark:border-amber-500/40")}>
      <div className="border-b border-amber-500/30 bg-amber-500/10 px-5 py-4 sm:px-6">
        <h2 id="sync-needs-you" className="text-lg font-semibold text-amber-900 dark:text-amber-100">Needs you</h2>
        <p className="text-sm text-amber-800 dark:text-amber-200">These won&apos;t send until someone fixes them.</p>
      </div>
      <ul className="divide-y divide-slate-100 dark:divide-slate-800">
        {cards.map((card) => (
          <StuckCard
            key={card.key}
            card={card}
            primary={card.key === primaryKey}
            loadRows={loadRows}
            onFix={onFix}
            supportText={supportText}
          />
        ))}
      </ul>
    </section>
  );
}
