export interface OnlineOrderItem {
  id: string;
  product_id: string;
  parent_line_id?: string | null;
  quantity: number;
  unit_price: number;
  subtotal: number;
  product?: {
    name: string;
    strength?: string | null;
    track_stock?: boolean | number | null;
    default_cost_price?: number | string | null;
  };
}

export interface OnlineOrderServiceItem {
  id: string;
  service_id: string;
  quantity: number;
  unit_price: number;
  subtotal: number;
  service?: { name: string } | null;
}

export interface OnlineOrder {
  id: string;
  customer_name?: string;
  customer_phone?: string;
  customer_email?: string | null;
  customer_address?: string;
  fulfilment_method?: "pickup" | "delivery";
  ready_at?: string | null;
  total_amount: number;
  payment_method: string;
  order_status: "pending" | "fulfilled" | string;
  payment_status?: string;
  created_at: string;
  items: OnlineOrderItem[];
  service_items?: OnlineOrderServiceItem[];
  claim_live?: boolean;
  claimed_by_user_id?: string | null;
  claimed_by_name?: string | null;
  claimed_device_id?: string | null;
  claimed_device_label?: string | null;
  claim_expires_at?: string | null;
  hold_ends_at?: string | null;
  sale_state?: OnlineOrderSaleState;
  has_snapshot?: boolean;
  fulfilment_sale_id?: string | null;
  fulfilled_by_name?: string | null;
  fulfilled_device_id?: string | null;
  fulfilled_device_label?: string | null;
  fulfilled_at?: string | null;
  allocated_unit_ids?: string[];
}

export type OnlineOrderSaleState = "none" | "awaiting" | "orphaned" | "recorded";

export interface OnlineOrdersResponse {
  orders?: OnlineOrder[];
  has_more?: boolean;
  awaiting_sale?: OnlineOrder[];
  server_time?: string;
}

export type SnapshotRow = Record<string, unknown>;

export interface FulfilmentSnapshot {
  schema_version: number;
  app_version: string;
  order_id: string;
  planned_at: string;
  sale: SnapshotRow;
  sale_items: SnapshotRow[];
  sale_item_batches: SnapshotRow[];
  stock_movements: SnapshotRow[];
  sale_services: SnapshotRow[];
  stock_batches: SnapshotRow[];
  device_picks?: SnapshotRow[];
  claim_token_hash?: string;
}

export interface OnlineOrderClaim {
  claim_token: string;
  fulfilment_sale_id: string;
  claim_expires_at: string;
  hold_ends_at: string;
  server_time: string;
  order: OnlineOrder;
}

export interface OnlineOrderHolder {
  user_name: string | null;
  device_label: string;
  expires_at: string | null;
}
