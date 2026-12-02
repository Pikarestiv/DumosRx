import { hasUnsavedEdits } from "@/lib/hooks/use-unsaved-edit";

const RELOAD_FLUSH_TIMEOUT_MS = 2000;
const beforeReload = new Set<() => Promise<void>>();
const unsavedWork = new Set<() => boolean>();

export function registerBeforeReload(fn: () => Promise<void>): () => void {
  beforeReload.add(fn);
  return () => beforeReload.delete(fn);
}

export async function runBeforeReload(timeoutMs: number): Promise<void> {
  const flushes = Promise.allSettled([...beforeReload].map((fn) => fn()));
  await Promise.race([flushes, new Promise((resolve) => setTimeout(resolve, timeoutMs))]);
}

export function reloadAfterFlush(): void {
  void runBeforeReload(RELOAD_FLUSH_TIMEOUT_MS).then(() => window.location.reload());
}

export function registerUnsavedWork(isDirty: () => boolean): () => void {
  unsavedWork.add(isDirty);
  return () => unsavedWork.delete(isDirty);
}

export function hasUnsavedWork(): boolean {
  return hasUnsavedEdits() || [...unsavedWork].some((isDirty) => isDirty());
}
