import { Bell, Download, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { UsersTab } from "@/hooks/use-users-url";

interface UsersHeaderProps {
  tab: UsersTab;
  canMessageAll: boolean;
  messageDisabled?: boolean;
  canExport: boolean;
  canAdd: boolean;
  isExporting: boolean;
  onMessageAll: () => void;
  onExport: () => void;
  onAdd: () => void;
}

const SUBTITLES = new Map<UsersTab, string>([
  ["owners", "People who own a store. Their staff are on each store's page."],
  ["team", "People who can open this admin."],
]);

const OUTLINE = "h-11 w-11 p-0 sm:w-auto sm:px-4 dark:border-slate-800 dark:bg-slate-900";

export function UsersHeader({ tab, canMessageAll, messageDisabled = false, canExport, canAdd, isExporting, onMessageAll, onExport, onAdd }: UsersHeaderProps) {
  const owners = tab === "owners";
  return (
    <div className="flex items-start justify-between gap-4">
      <div>
        <h1 className="text-3xl font-extrabold tracking-tight text-slate-900 sm:text-4xl dark:text-white">Platform users</h1>
        <p className="mt-1 hidden text-slate-500 sm:block dark:text-slate-400">{SUBTITLES.get(tab)}</p>
      </div>
      <div className="flex shrink-0 items-center gap-3">
        {owners && canMessageAll && (
          <Button variant="outline" aria-label="Message all owners" className={OUTLINE} disabled={messageDisabled} onClick={onMessageAll}>
            <Bell className="h-4 w-4 sm:mr-2" aria-hidden />
            <span className="hidden sm:inline">Message all owners</span>
          </Button>
        )}
        {owners && canExport && (
          <Button variant="outline" aria-label={isExporting ? "Exporting" : "Export"} className={OUTLINE} disabled={isExporting} onClick={onExport}>
            <Download className="h-4 w-4 sm:mr-2" aria-hidden />
            <span className="hidden sm:inline">{isExporting ? "Exporting…" : "Export"}</span>
          </Button>
        )}
        {!owners && canAdd && (
          <Button aria-label="Add to team" className="h-11 w-11 bg-indigo-600 p-0 hover:bg-indigo-700 sm:w-auto sm:px-4" onClick={onAdd}>
            <Plus className="h-4 w-4 sm:mr-2" aria-hidden />
            <span className="hidden sm:inline">Add to team</span>
          </Button>
        )}
      </div>
    </div>
  );
}
