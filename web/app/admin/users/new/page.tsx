"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { AdminSkeleton } from "@/components/admin/admin-skeleton";

export default function AddToTeamRedirect() {
  const router = useRouter();

  useEffect(() => {
    router.replace("/admin/users/?tab=team&add=1");
  }, [router]);

  return <AdminSkeleton />;
}
