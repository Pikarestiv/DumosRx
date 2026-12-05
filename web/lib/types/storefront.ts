export interface StorefrontProduct {
  id: string;
  name: string;
  generic_name?: string;
  strength?: string | null;
  selling_price: string | number;
  requires_prescription?: boolean;
  stock_quantity?: number;
  in_stock?: boolean;
  is_available?: boolean;
  category?: { id?: string; name: string };
  image?: string | null;
  image_url?: string | null;
}
