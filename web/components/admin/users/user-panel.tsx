import { useRef, useState, type ReactNode } from "react";
import { ChevronLeft, Loader2, ShieldAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { isTeamMember, type OpenUserDialog } from "@/hooks/use-user-menu-items";
import { useAdminUser } from "@/lib/api/admin-hooks-users";
import { OwnerPanelBody } from "./owner-panel-body";
import { TeamMemberPanel } from "./team-member-panel";

interface UserPanelProps {
  userId: string | null;
  onClose: () => void;
  onDialog: OpenUserDialog;
}

function PanelMessage({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div role="status" className="flex flex-col items-center gap-4 px-6 py-24 text-center">
      <ShieldAlert className="h-10 w-10 text-rose-500" aria-hidden />
      <SheetTitle className="text-lg font-bold">{title}</SheetTitle>
      <SheetDescription className="sr-only">Close this panel to go back to the list.</SheetDescription>
      {children}
    </div>
  );
}

export function UserPanel({ userId, onClose, onDialog }: UserPanelProps) {
  const { data: loaded, isLoading, isError, refetch } = useAdminUser(userId);
  const [lastShown, setLastShown] = useState(loaded ?? null);
  if (loaded && loaded !== lastShown) setLastShown(loaded);
  const closing = userId === null;
  const user = closing ? lastShown : loaded;
  const returnFocus = useRef<HTMLElement | null>(null);

  return (
    <Sheet open={userId !== null} onOpenChange={(open) => !open && onClose()}>
      <SheetContent
        side="right"
        onOpenAutoFocus={() => {
          returnFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          returnFocus.current?.focus();
        }}
        className="w-full gap-0 overflow-y-auto bg-slate-50 p-0 sm:max-w-none md:max-w-xl dark:bg-slate-950">
        <button
          type="button"
          onClick={onClose}
          className="flex min-h-11 items-center gap-1 px-5 pt-3 font-medium text-indigo-600 md:hidden dark:text-indigo-400"
        >
          <ChevronLeft className="h-5 w-5" aria-hidden />
          Platform users
        </button>
        {closing && !user ? (
          <SheetTitle className="sr-only">Platform users</SheetTitle>
        ) : isLoading ? (
          <div role="status" className="flex justify-center py-24">
            <SheetTitle className="sr-only">Loading</SheetTitle>
            <SheetDescription className="sr-only">Loading this person</SheetDescription>
            <Loader2 className="h-8 w-8 animate-spin text-indigo-500" aria-hidden />
          </div>
        ) : isError && !closing ? (
          <PanelMessage title="This person could not be loaded.">
            <Button variant="outline" className="h-11" onClick={() => void refetch()}>Retry</Button>
          </PanelMessage>
        ) : !user ? (
          <PanelMessage title="No one was found." />
        ) : isTeamMember(user) ? (
          <TeamMemberPanel key={user.id} user={user} onDialog={onDialog} />
        ) : (
          <OwnerPanelBody user={user} onDialog={onDialog} />
        )}
      </SheetContent>
    </Sheet>
  );
}
