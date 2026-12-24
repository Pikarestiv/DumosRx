import { webApiClient } from "@/lib/api/client";

interface ListExportPage<T> {
  rows: T[];
  meta: { current_page: number; last_page: number; total: number };
}

export async function fetchAllListRows<T>(path: "admin/stores/export" | "admin/users/export", query: URLSearchParams): Promise<T[]> {
  const rows: T[] = [];
  let page = 1;
  let lastPage = 1;
  do {
    query.set("page", String(page));
    const response = await webApiClient.request<ListExportPage<T>>(`${path}?${query.toString()}`);
    rows.push(...response.rows);
    lastPage = response.meta.last_page;
    page += 1;
  } while (page <= lastPage);
  return rows;
}

export const listExportError = (error: unknown): string =>
  (error as { response?: { status?: number } } | null)?.response?.status === 429
    ? "Too many export pages in a minute. Wait a minute, then try again."
    : "The export failed. Try again.";
