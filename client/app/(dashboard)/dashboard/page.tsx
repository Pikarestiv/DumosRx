"use client";

import { DashboardOverview } from "@/components/dashboard/dashboard-overview";
import { useAuth } from "@/lib/context/auth-context";
import { useHydrated } from "@/lib/hooks/use-hydrated";

export default function DashboardPage() {
  const { isAuthenticated } = useAuth();
  const mounted = useHydrated();

  if (!mounted || !isAuthenticated) return null;

  return <DashboardOverview />;
}
