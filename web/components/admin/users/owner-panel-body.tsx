import type { ReactNode } from "react";
import { Bell, MessageCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { InfoRow } from "@/components/admin/stores/details/store-page-primitives";
import { isTeamMember, useUserPermissions, type OpenUserDialog } from "@/hooks/use-user-menu-items";
import { whatsappLink } from "@/lib/storefront-product";
import { formatDateSafe } from "@/lib/utils/date-utils";
import type { AdminUserDetail } from "@/lib/types/admin";
import { UserContactCard } from "./user-contact-card";
import { SignInOffChip } from "./user-list-cells";
import { OwnerPanelFooter } from "./user-panel-footer";
import { UserSignInCard } from "./user-sign-in-card";
import { UserStoreCard } from "./user-store-card";

const ACTION = "h-11 flex-1 rounded-xl sm:flex-none";

export function PanelHeader({ title, subtitle, user, children }: { title: string; subtitle: string; user: AdminUserDetail; children?: ReactNode }) {
  return (
    <div className="space-y-4 border-b border-slate-200 bg-white px-5 py-5 sm:px-8 dark:border-slate-800 dark:bg-slate-900">
      <div className="space-y-1 pr-10">
        <div className="flex flex-wrap items-center gap-2">
          <SheetTitle className="text-2xl font-bold text-slate-900 dark:text-white">{title}</SheetTitle>
          <SignInOffChip user={user} label={isTeamMember(user) ? "Removed" : "Sign-in off"} />
        </div>
        <SheetDescription className="text-base text-slate-500 dark:text-slate-400">{subtitle}</SheetDescription>
      </div>
      {children}
    </div>
  );
}

export function OwnerPanelBody({ user, onDialog }: { user: AdminUserDetail; onDialog: OpenUserDialog }) {
  const can = useUserPermissions();
  const whatsapp = whatsappLink(user.owner_whatsapp);

  return (
    <>
      <PanelHeader title={user.name} subtitle={`Store owner, joined ${formatDateSafe(user.created_at, "dd/MM/yyyy", user.joinedAt ?? "")}`} user={user}>
        {(whatsapp || can.canNotify) && (
          <div className="flex gap-2">
            {whatsapp && (
              <Button asChild variant="outline" className={ACTION}>
                <a href={whatsapp} target="_blank" rel="noopener noreferrer">
                  <MessageCircle className="h-4 w-4" aria-hidden />
                  WhatsApp
                </a>
              </Button>
            )}
            {can.canNotify && (
              <Button variant="outline" className={ACTION} onClick={() => onDialog(user, "notify")}>
                <Bell className="h-4 w-4" aria-hidden />
                Send app message
              </Button>
            )}
          </div>
        )}
      </PanelHeader>
      <div className="space-y-4 p-5 sm:p-8">
        <UserContactCard user={user} canEdit={can.isSuperAdmin}>
          <InfoRow label="Role" aside="Can't be changed">Store owner</InfoRow>
        </UserContactCard>
        <UserStoreCard user={user} />
        <UserSignInCard user={user} onDialog={onDialog} />
      </div>
      <OwnerPanelFooter user={user} onDialog={onDialog} />
    </>
  );
}
