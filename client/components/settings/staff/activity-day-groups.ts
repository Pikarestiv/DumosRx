import { format, isSameDay, isSameYear, isValid } from "date-fns";

export interface ActivityDayGroup<T> {
  key: string;
  label: string;
  rows: T[];
}

export function groupActivityByDay<T extends { created_at?: string }>(rows: T[], now: Date): ActivityDayGroup<T>[] {
  const groups: ActivityDayGroup<T>[] = [];
  for (const row of rows) {
    const at = row.created_at ? new Date(row.created_at) : null;
    const valid = at !== null && isValid(at);
    const key = valid ? format(at, "yyyy-MM-dd") : "unknown";
    let group = groups[groups.length - 1];
    if (!group || group.key !== key) {
      const label = !valid
        ? "UNKNOWN DATE"
        : isSameDay(at, now)
          ? "TODAY"
          : format(at, isSameYear(at, now) ? "EEE d MMM" : "EEE d MMM yyyy").toUpperCase();
      group = { key, label, rows: [] };
      groups.push(group);
    }
    group.rows.push(row);
  }
  return groups;
}
