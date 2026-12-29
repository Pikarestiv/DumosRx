"use client";

import { Suspense, useEffect, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { AdminSkeleton } from "@/components/admin/admin-skeleton";
import { adminUserDetailPath } from "@/lib/admin-routes";

function RedirectToPanel() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [id] = useState(() => searchParams?.get("id") ?? null);

  useEffect(() => {
    router.replace(id ? adminUserDetailPath(id) : "/admin/users/");
  }, [id, router]);

  return <AdminSkeleton />;
}

export default function UserDetailsRedirect() {
  return (
    <Suspense fallback={<AdminSkeleton />}>
      <RedirectToPanel />
    </Suspense>
  );
}
