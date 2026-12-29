import { Ban, Bell, KeyRound, Link2, MessageCircle, PanelRightOpen, ShieldCheck, type LucideIcon } from "lucide-react";
import { checkHasPermission, checkIsSuperAdmin, useAdminAuthStore } from "@/lib/store/use-admin-auth-store";
import { whatsappLink } from "@/lib/storefront-product";
import type { StoreMenuItem } from "@/hooks/use-store-menu-items";
import type { AdminUser } from "@/lib/types/admin";

export type UserDialog = "notify" | "sign-in" | "reset" | "turn-off" | "turn-on";
export type OpenUserDialog = (user: AdminUser, dialog: UserDialog) => void;

export interface UserPermissions {
  viewerId: string | null;
  isSuperAdmin: boolean;
  canNotify: boolean;
  canImpersonate: boolean;
  canResetPasswords: boolean;
  canManageStatus: boolean;
}

export function useUserPermissions(): UserPermissions {
  const { user } = useAdminAuthStore();
  return {
    viewerId: user?.id ?? null,
    isSuperAdmin: checkIsSuperAdmin(user?.role),
    canNotify: checkHasPermission(user, "send_notifications"),
    canImpersonate: checkHasPermission(user, "impersonate_store"),
    canResetPasswords: checkHasPermission(user, "reset_user_passwords"),
    canManageStatus: checkHasPermission(user, "manage_account_status"),
  };
}

export const firstName = (user: AdminUser) => user.first_name || user.name.split(" ")[0];
export const isTeamMember = (user: AdminUser) => !user.is_store_owner && !user.store_id && !user.stores?.length;
export const isSignInOff = (user: AdminUser) => user.status !== "Active";
export const isSelf = (user: AdminUser, can: UserPermissions) => user.is_self ?? user.id === can.viewerId;
export const ownerStoreId = (user: AdminUser) => user.stores?.[0]?.id ?? (user.is_store_owner ? (user.store_id ?? null) : null);

export const canChangeSignIn = (user: AdminUser, can: UserPermissions) =>
  can.canManageStatus && !isSelf(user, can) && (user.role_slug !== "super_admin" || can.isSuperAdmin);

const item = (key: string, label: string, icon: LucideIcon, extra: Partial<StoreMenuItem>): StoreMenuItem => ({ key, label, icon, ...extra });

export function signInToggleLabel(user: AdminUser): string {
  if (isTeamMember(user)) return isSignInOff(user) ? "Add back" : "Remove from team";
  return isSignInOff(user) ? "Turn sign-in back on" : "Turn off sign-in";
}

export function useUserMenuItems(user: AdminUser, onOpen: () => void, onDialog: OpenUserDialog): StoreMenuItem[][] {
  const can = useUserPermissions();
  const whatsapp = whatsappLink(user.owner_whatsapp);
  const team = isTeamMember(user);
  const off = isSignInOff(user);

  const contact = [
    item("open", "Open", PanelRightOpen, { onSelect: onOpen }),
    can.canNotify && !team && item("notify", "Send app message", Bell, { onSelect: () => onDialog(user, "notify") }),
    whatsapp && item("whatsapp", "WhatsApp", MessageCircle, { href: whatsapp }),
  ];
  const signIn = [
    can.canImpersonate && !team && ownerStoreId(user) && item("sign-in", "Get a sign-in link", Link2, { onSelect: () => onDialog(user, "sign-in") }),
    can.canResetPasswords && item("reset", "Reset password", KeyRound, { onSelect: () => onDialog(user, "reset") }),
  ];
  const status = [
    canChangeSignIn(user, can) && (team ? can.isSuperAdmin : true) &&
      item("sign-in-toggle", signInToggleLabel(user), off ? ShieldCheck : Ban, { danger: !off, onSelect: () => onDialog(user, off ? "turn-on" : "turn-off") }),
  ];

  return [contact, signIn, status]
    .map((group) => group.filter((entry): entry is StoreMenuItem => Boolean(entry)))
    .filter((group) => group.length > 0);
}
