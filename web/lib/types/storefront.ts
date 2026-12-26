export interface StorefrontAddonOption {
  id: string;
  name: string;
  strength?: string | null;
  selling_price: string | number;
  effective_price: string | number;
  is_available?: boolean;
  in_stock?: boolean;
  track_stock?: boolean;
}

export interface StorefrontProduct {
  id: string;
  name: string;
  generic_name?: string;
  description?: string | null;
  dosage_form?: string | null;
  strength?: string | null;
  pack_size?: string | null;
  unit_of_measure?: string | null;
  selling_price: string | number;
  requires_prescription?: boolean;
  stock_quantity?: number;
  in_stock?: boolean;
  is_available?: boolean;
  category?: { id?: string; name: string };
  image?: string | null;
  image_url?: string | null;
  addons?: StorefrontAddonOption[];
  variant_group?: string | null;
  sizes?: StorefrontProduct[];
}
