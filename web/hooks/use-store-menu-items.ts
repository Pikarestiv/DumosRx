import {
  ArchiveRestore,
  Ban,
  CheckCircle,
  CreditCard,
  ExternalLink,
  FlaskConical,
  History,
  KeyRound,
  Link2,
  MessageCircle,
  Receipt,
  Store as StoreIcon,
  TimerOff,
  type LucideIcon,
} from "lucide-react";
import { useAdminAuthStore, checkIsSuperAdmin, checkHasPermission } from "@/lib/store/use-admin-auth-store";
import { adminStoreActivityPath, adminStoreDetailPath } from "@/lib/admin-routes";
import { whatsappLink } from "@/lib/storefront-product";
import type { AdminStoreSummary } from "@/lib/types/admin";
import type { AppRouterInstance } from "next/dist/shared/lib/app-router-context.shared-runtime";

export interface StoreRowActionHandlers {
  handleImpersonate: (store: AdminStoreSummary) => void;
  handleViewBilling: (store: AdminStoreSummary) => void;
  handleOpenHelpSignIn: (store: AdminStoreSummary) => void;
  handleOpenSuspend: (store: AdminStoreSummary) => void;
  handleOpenChangePlan: (store: AdminStoreSummary) => void;
  handleOpenEndTrial?: (store: AdminStoreSummary) => void;
  handleSetDemoSlug?: (store: AdminStoreSummary) => void;
  handleUnsuspend: (store: AdminStoreSummary) => void;
  handleToggleDemo: (store: AdminStoreSummary) => void;
  handleArchive: (store: AdminStoreSummary) => void;
  handleRestore: (store: AdminStoreSummary) => void;
  handlePurge: (store: AdminStoreSummary) => void;
}

export type StoreMenuSurface = "list" | "detail";

export interface StoreMenuItem {
  key: string;
  label: string;
  icon: LucideIcon;
  danger?: boolean;
  href?: string;
  busy?: boolean;
  onSelect?: () => void;
}

export function useStoreRowPermissions() {
  const { user } = useAdminAuthStore();
  return {
    isSuperAdmin: checkIsSuperAdmin(user?.role),
    canGrantTrials: checkHasPermission(user, "grant_trials"),
    canImpersonate: checkHasPermission(user, "impersonate_store"),
    canManageAccountStatus: checkHasPermission(user, "manage_account_status"),
    canResetPasswords: checkHasPermission(user, "reset_user_passwords"),
  };
}

const present = (items: Array<StoreMenuItem | false | null>) => items.filter((item): item is StoreMenuItem => Boolean(item));

export function useStoreMenuItems(
  store: AdminStoreSummary,
  surface: StoreMenuSurface,
  handlers: StoreRowActionHandlers,
  pendingStoreId: string | null,
  router: AppRouterInstance,
): StoreMenuItem[][] {
  const can = useStoreRowPermissions();
  const busy = pendingStoreId === store.id;
  const onList = surface === "list";
  const whatsapp = whatsappLink(store.owner_whatsapp);

  const open: StoreMenuItem | false = onList && {
    key: "open", label: "Open store", icon: StoreIcon, onSelect: () => router.push(adminStoreDetailPath(store.id)),
  };
  const restore: StoreMenuItem | false = can.isSuperAdmin && store.is_archived === true && {
    key: "restore", label: "Bring back", icon: ArchiveRestore, onSelect: () => handlers.handleRestore(store),
  };
  const detailExtras = present([
    can.isSuperAdmin && { key: "billing", label: "Billing history", icon: Receipt, onSelect: () => handlers.handleViewBilling(store) },
    { key: "activity", label: "Activity log", icon: History, onSelect: () => router.push(adminStoreActivityPath(store.id, store.name)) },
    store.is_archived === true && restore,
  ]);

  if (store.is_archived) {
    return (onList ? [present([open]), present([restore])] : [detailExtras]).filter((group) => group.length > 0);
  }

  const suspended = store.status?.toLowerCase() === "suspended";
  const groups = [
    present([
      open,
      whatsapp !== null && { key: "whatsapp", label: "WhatsApp owner", icon: MessageCircle, href: whatsapp },
      can.canImpersonate && !suspended && { key: "use", label: "Use as this store", icon: ExternalLink, onSelect: () => handlers.handleImpersonate(store) },
    ]),
    present([
      (can.canImpersonate || can.canResetPasswords) && {
        key: "help", label: "Help them sign in", icon: KeyRound, onSelect: () => handlers.handleOpenHelpSignIn(store),
      },
      can.canImpersonate && store.is_demo === true && handlers.handleSetDemoSlug !== undefined && {
        key: "demo-slug", label: "Memorable demo link", icon: Link2, onSelect: () => handlers.handleSetDemoSlug?.(store),
      },
      can.canGrantTrials && { key: "plan", label: "Change plan", icon: CreditCard, onSelect: () => handlers.handleOpenChangePlan(store) },
      can.canGrantTrials && store.on_trial === true && handlers.handleOpenEndTrial !== undefined && {
        key: "end-trial", label: "End trial", icon: TimerOff, danger: true, onSelect: () => handlers.handleOpenEndTrial?.(store),
      },
    ]),
    present([
      can.isSuperAdmin && {
        key: "test", label: store.is_demo ? "Not a test store" : "Mark as test store", icon: FlaskConical, busy, onSelect: () => handlers.handleToggleDemo(store),
      },
      can.canManageAccountStatus && (suspended
        ? { key: "unsuspend", label: "Unsuspend", icon: CheckCircle, busy, onSelect: () => handlers.handleUnsuspend(store) }
        : { key: "suspend", label: "Suspend", icon: Ban, danger: true, onSelect: () => handlers.handleOpenSuspend(store) }),
    ]),
  ];

  return (onList ? groups : [...groups.slice(1), detailExtras]).filter((group) => group.length > 0);
}
