import { clearDatabaseForNewStore } from "@/lib/db/core";

export async function clearPreviousStoreFromDevice(): Promise<void> {
  await clearDatabaseForNewStore();
  // In-memory zustand drafts survive the wipe; see use-pos-cart.ts's own note.
  try {
    const { clearLocalDrafts } = await import("@/lib/utils/clear-local-drafts");
    clearLocalDrafts();
  } catch (err) {
    console.warn("Failed to clear the outgoing store's drafts", err);
  }
}
