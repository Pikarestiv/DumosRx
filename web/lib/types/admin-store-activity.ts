export type StoreActivityKind = "all" | "sales" | "stock" | "people";

export interface StoreActivityEvent {
  id: string;
  type: string;
  kind: string;
  icon: string;
  title: string;
  detail: string | null;
  count: number;
  start_time: string;
  end_time: string | null;
  first_at: string;
  last_at: string;
  total?: string;
  total_raw?: number;
}

export interface StoreActivityDay {
  date: string;
  events: StoreActivityEvent[];
}

export interface StoreActivityPage {
  time_zone: string;
  store_today: string;
  currency: string;
  days: StoreActivityDay[];
  next_cursor: string | null;
  truncated?: boolean;
}
