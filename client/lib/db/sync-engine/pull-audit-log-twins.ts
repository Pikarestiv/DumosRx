import { execute } from "../core";

export async function removeNumericIdAuditLogTwins(recordId: string, data: Record<string, unknown>): Promise<void> {
  if (!recordId || /^\d+$/.test(recordId)) return;
  await execute(
    `DELETE FROM audit_logs
     WHERE id != ? AND id NOT GLOB '*[^0-9]*' AND _synced = 1
       AND user_id IS ? AND action IS ? AND table_name IS ? AND record_id IS ? AND created_at IS ?`,
    [
      recordId,
      (data.user_id as string | null) ?? null,
      (data.action as string | null) ?? null,
      (data.table_name as string | null) ?? null,
      (data.record_id as string | null) ?? null,
      (data.created_at as string | null) ?? null,
    ],
  );
}
