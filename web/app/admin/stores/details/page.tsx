"use client";

import { Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { ShieldAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { AdminSkeleton } from "@/components/admin/admin-skeleton";
import { StorePageHeader } from "@/components/admin/stores/details/store-page-header";
import { StoreDetailTabs } from "@/components/admin/stores/details/store-detail-tabs";
import { StoreDialogHost } from "@/components/admin/stores/store-dialog-host";
import { useStoreActions } from "@/hooks/use-store-actions";
import { useAdminStoreDetail } from "@/lib/api/admin-hooks";

function StoreDetailsContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const storeId = searchParams?.get("id") ?? null;

  const { data: store, isLoading, isError, error, refetch } = useAdminStoreDetail(storeId);
  const actions = useStoreActions(() => void refetch(), () => router.push("/admin/stores"));

  if (!storeId) {
    return (
      <div className="flex flex-col items-center justify-center py-24 gap-4">
        <ShieldAlert className="h-10 w-10 text-rose-500" />
        <p className="font-bold text-rose-500">No store was selected.</p>
        <Button variant="outline" onClick={() => router.push("/admin/stores/")}>
          Back to Stores
        </Button>
      </div>
    );
  }

  if (isLoading || !store) {
    if (isError) {
      return (
        <div className="flex flex-col items-center justify-center py-24 gap-4">
          <ShieldAlert className="h-10 w-10 text-rose-500" />
          <p className="font-bold text-rose-500">
            {error instanceof Error ? error.message : "Failed to load this store."}
          </p>
          <Button variant="outline" onClick={() => void refetch()}>
            Retry
          </Button>
        </div>
      );
    }
    return <AdminSkeleton />;
  }

  return (
    <div className="space-y-6 animate-in fade-in slide-in-from-bottom-4 duration-500">
      <StorePageHeader store={store} actions={actions} />
      <StoreDetailTabs store={store} actions={actions} />
      <StoreDialogHost {...actions.dialogHost} />
    </div>
  );
}

export default function StoreDetailsPage() {
  return (
    <Suspense fallback={<AdminSkeleton />}>
      <StoreDetailsContent />
    </Suspense>
  );
}
