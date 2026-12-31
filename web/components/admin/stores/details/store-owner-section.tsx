import Link from "next/link";
import { adminUserDetailPath } from "@/lib/admin-routes";
import type { AdminStoreDetail } from "@/lib/types/admin-store-detail";
import { InfoRow, NOT_ADDED, SectionCard } from "./store-page-primitives";

export function StoreOwnerSection({ store }: { store: AdminStoreDetail }) {
  const owner = store.owner;

  return (
    <SectionCard
      title="Owner"
      action={
        owner ? (
          <Link href={adminUserDetailPath(owner.id)} className="inline-flex min-h-11 items-center font-semibold text-indigo-600 hover:underline dark:text-indigo-400">
            Open owner
          </Link>
        ) : null
      }
    >
      {owner ? (
        <dl>
          <InfoRow label="Name">{owner.name}</InfoRow>
          <InfoRow label="Phone">{owner.phone || NOT_ADDED}</InfoRow>
          <InfoRow label="Email">{owner.email || NOT_ADDED}</InfoRow>
          {owner.deletion_requested && <InfoRow label="Account">Asked for their account to be deleted</InfoRow>}
        </dl>
      ) : (
        <p className="px-5 py-4 text-slate-500 sm:px-6 dark:text-slate-400">This store has no owner account attached.</p>
      )}
    </SectionCard>
  );
}
