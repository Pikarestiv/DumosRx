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
  created_at: string;
  items: OnlineOrderItem[];
  service_items?: OnlineOrderServiceItem[];
}
