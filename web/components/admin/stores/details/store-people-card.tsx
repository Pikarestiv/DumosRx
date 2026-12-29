"use client";

import Link from "next/link";
import { useStoreStaff } from "@/lib/api/admin-hooks";
import { adminUserDetailPath } from "@/lib/admin-routes";
import type { AdminStoreDetail } from "@/lib/types/admin-store-detail";
import type { AdminUser } from "@/lib/types/admin-users";
import { SectionCard } from "./store-page-primitives";

const SHOWN = 5;

function PersonRow({ name, role, detail }: { name: string; role: string; detail: string }) {
  return (
    <li className="flex items-start justify-between gap-4 px-5 py-4 sm:px-6">
      <div className="min-w-0">
        <p className="truncate font-semibold text-slate-900 dark:text-white">{name}</p>
        <p className="text-slate-500 dark:text-slate-400">{detail}</p>
      </div>
      <span className="shrink-0 text-slate-600 dark:text-slate-400">{role}</span>
    </li>
  );
}

const staffDetail = (member: AdminUser) =>
  member.lastSyncedAt ? `On ${member.lastSyncDeviceLabel || "Unnamed device"}, ${member.lastSyncedAt}` : "Never synced";

export function StorePeopleCard({ store }: { store: AdminStoreDetail }) {
  const { data, isLoading, isError } = useStoreStaff(store.id);
  const rows = data?.data ?? [];
  const staff = rows.filter((member) => !member.is_support_login);
  const total = (data?.meta?.total ?? rows.length) - (rows.length - staff.length);
  const shown = staff.slice(0, SHOWN);
  const more = total - shown.length;
  const owner = store.owner;

  return (
    <SectionCard
      title="People"
      action={
        owner ? (
          <Link href={adminUserDetailPath(owner.id)} className="inline-flex min-h-11 items-center font-semibold text-indigo-600 hover:underline dark:text-indigo-400">
            Open owner
          </Link>
        ) : null
      }
    >
      <ul aria-label="People" className="divide-y divide-slate-100 dark:divide-slate-800">
        {owner && <PersonRow name={owner.name} role="Owner" detail={!owner.last_login_human || owner.last_login_human === "Never" ? "Never signed in" : `Signed in ${owner.last_login_human}`} />}
        {shown.map((member) => (
          <PersonRow key={member.id} name={member.name} role={member.role} detail={staffDetail(member)} />
        ))}
      </ul>
      {(isLoading || isError || more > 0 || (!owner && staff.length === 0)) && (
        <p className="border-t border-slate-100 px-5 py-3 text-slate-500 sm:px-6 dark:border-slate-800 dark:text-slate-400">
          {isLoading ? "Loading staff…" : isError ? "Staff could not be loaded." : more > 0 ? `and ${more.toLocaleString()} more` : "No staff yet."}
        </p>
      )}
      {store.support_access?.includes_viewer && (
        <p className="border-t border-slate-200 px-5 py-4 text-slate-600 sm:px-6 dark:border-slate-800 dark:text-slate-400">
          You also have support access to this store. It isn&apos;t counted as staff.
        </p>
      )}
    </SectionCard>
  );
}
