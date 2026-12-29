import { cn } from "@/lib/utils";
import { roleSummary } from "@/lib/admin/user-row-format";
import type { PlatformRoleOption } from "@/lib/constants/platform-roles";
import type { AdminUser } from "@/lib/types/admin";

export const roleOptionFor = (options: PlatformRoleOption[], slug: string | undefined) => options.find((option) => option.value === slug);

export function roleLabel(options: PlatformRoleOption[], user: AdminUser): string {
  return roleOptionFor(options, user.role_slug)?.label ?? user.role;
}

export function shortRoleSummary(options: PlatformRoleOption[], user: AdminUser): string {
  return roleSummary(user.role_slug ?? "", roleOptionFor(options, user.role_slug)?.permissions, "short");
}

export function RoleChip({ user, options }: { user: AdminUser; options: PlatformRoleOption[] }) {
  const superAdmin = user.role_slug === "super_admin";
  return (
    <span
      className={cn(
        "inline-flex whitespace-nowrap rounded-full px-2.5 py-1 text-sm font-semibold",
        superAdmin ? "bg-indigo-50 text-indigo-800 dark:bg-indigo-950 dark:text-indigo-300" : "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300",
      )}
    >
      {roleLabel(options, user)}
    </span>
  );
}

export const looksAfterText = (count: number | undefined) => (count === undefined ? "—" : count === 0 ? "None" : `${count} ${count === 1 ? "store" : "stores"}`);
