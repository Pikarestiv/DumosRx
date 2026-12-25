"use client";

import { useMemo } from "react";
import { useSystemConfig } from "@/lib/api/hooks";
import { buildLandingPricing } from "@/lib/landing/plan-receipts";

export function useLandingPricing() {
  const { data } = useSystemConfig("subscription_plans");
  return useMemo(() => buildLandingPricing(data), [data]);
}
