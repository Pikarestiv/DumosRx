import type { AdminRole } from "@/lib/api/admin-hooks-roles";
import { roleSummary } from "@/lib/admin/user-row-format";

export interface PlatformRoleOption {
  value: string;
  label: string;
  description: string;
  permissions?: string[];
}

export const PLATFORM_ROLE_OPTIONS: readonly PlatformRoleOption[] = [
  { value: "agent", label: "Agent", description: "Registers stores and has a referral link." },
  { value: "platform_admin", label: "Platform admin", description: "Partner or co-founder. Registers accounts and gives trials." },
  { value: "super_admin", label: "Super admin", description: roleSummary("super_admin", [], "long") },
] as const;

type RoleInput = Pick<AdminRole, "name" | "slug"> & { permissions?: string[] };

const withMatrix = (option: PlatformRoleOption, role: RoleInput | undefined): PlatformRoleOption =>
  role?.permissions ? { ...option, permissions: role.permissions, description: roleSummary(option.value, role.permissions, "long") } : option;

export function mergePlatformRoleOptions(roles?: RoleInput[] | null): PlatformRoleOption[] {
  const bySlug = new Map((roles ?? []).map((role) => [role.slug, role]));
  const builtIns = PLATFORM_ROLE_OPTIONS.map((option) => withMatrix(option, bySlug.get(option.value)));
  const seen = new Set(builtIns.map((option) => option.value));
  const custom: PlatformRoleOption[] = [];
  for (const role of roles ?? []) {
    if (seen.has(role.slug)) continue;
    seen.add(role.slug);
    custom.push(withMatrix({ value: role.slug, label: role.name, description: "Custom platform role" }, role));
  }

  return [...builtIns, ...custom];
}

export function platformRoleSlugsFrom(roles?: RoleInput[] | null): string[] {
  return mergePlatformRoleOptions(roles).map((option) => option.value);
}
