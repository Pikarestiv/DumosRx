import { useState } from "react";
import { useStore } from "@/lib/context/store-context";
import type { ActivityFeedItem } from "@/lib/types/dashboard-activity";

/** The activity row the user opened on the Dashboard. */
export function useDashboardOverview() {
  const { storeProfile } = useStore();
  const [selectedActivity, setSelectedActivity] = useState<ActivityFeedItem | null>(null);
  return { storeProfile, selectedActivity, setSelectedActivity };
}
