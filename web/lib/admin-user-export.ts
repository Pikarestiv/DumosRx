import { escapeCsvCell } from "@/lib/utils";
import { downloadCsv } from "@/lib/admin-metrics-export";
import { fetchAllListRows } from "@/lib/admin-list-export";
import { buildUsersQuery } from "@/lib/api/admin-hooks-users";
import type { AdminAccountType, AdminUser } from "@/lib/types/admin";

const HEADER = ["ID", "Name", "Email", "Role", "Store", "Status"];

export function downloadUserDirectoryCsv(userList: AdminUser[]): boolean {
  if (userList.length === 0) return false;

  const csv = [
    HEADER,
    ...userList.map((user) => [
      user.id,
      user.name,
      user.email,
      user.role,
      user.store,
      user.status,
    ]),
  ]
    .map((row) => row.map((cell) => escapeCsvCell(cell)).join(","))
    .join("\n");

  downloadCsv(csv, `users-export-${new Date().toISOString().split("T")[0]}.csv`);
  return true;
}

export async function exportAllUsers({ search, role, accountType }: { search: string; role: string; accountType: AdminAccountType | "" }): Promise<number> {
  const query = new URLSearchParams(buildUsersQuery(1, search, role, accountType, ""));
  const rows = await fetchAllListRows<AdminUser>("admin/users/export", query);
  downloadUserDirectoryCsv(rows);
  return rows.length;
}
