import { FleetBillingApiClient } from "./client-fleet-billing";
import { syncHeaders } from "./sync-headers";
import type {
  ProductImagePresign,
  ProductImageResult,
  ProductImageServerConfig,
} from "@/lib/product-images/types";

export interface LinkNafdacBarcodeInput {
  barcode: string;
  nafdacNumber: string;
  greenbookProductId?: number | null;
  productName?: string;
}

export class CatalogApiClient extends FleetBillingApiClient {
  async getNafdacCatalogPage(params: {
    since?: number;
    afterId?: number;
    perPage?: number;
    snapshotVersion?: number;
    signal?: AbortSignal;
  }) {
    const search = new URLSearchParams();
    if (params.since && params.since > 0) search.set("since", String(params.since));
    if (params.afterId && params.afterId > 0) search.set("after_id", String(params.afterId));
    if (params.perPage && params.perPage > 0) search.set("per_page", String(params.perPage));
    if (params.snapshotVersion && params.snapshotVersion > 0) {
      search.set("snapshot_version", String(params.snapshotVersion));
    }
    const qs = search.toString();
    return this.request<{
      version: number;
      has_more: boolean;
      next_after_id: number | null;
      reset?: boolean;
      items: Array<{
        greenbook_product_id: number;
        product_name: string;
        normalized_name: string;
        registration_number: string;
        normalized_nrn: string;
        category: string | null;
        active_ingredients: string | null;
        strength: string | null;
        dosage_form: string | null;
        route: string | null;
        pack_size: string | null;
        manufacturer_name: string | null;
        applicant_name: string | null;
        marketing_category: string | null;
        atc_code: string | null;
        status: string | null;
        catalog_version: number;
      }>;
    }>(`/app/catalog/nafdac${qs ? `?${qs}` : ""}`, {
      headers: syncHeaders(),
      signal: params.signal,
      suppressErrorReport: true,
    });
  }

  async lookupNafdacByBarcode(barcode: string, options?: { signal?: AbortSignal }) {
    const qs = new URLSearchParams({ barcode: barcode.trim() }).toString();
    return this.request<{
      match: {
        greenbook_product_id: number;
        product_name: string;
        registration_number: string;
        active_ingredients: string | null;
        strength: string | null;
        dosage_form: string | null;
        manufacturer_name: string | null;
        applicant_name: string | null;
        status: string | null;
      } | null;
    }>(`/app/catalog/nafdac/barcode-lookup?${qs}`, {
      headers: syncHeaders(),
      signal: options?.signal,
      suppressErrorReport: true,
    });
  }

  async linkNafdacBarcode(
    input: LinkNafdacBarcodeInput | string,
    legacyNafdacNumber?: string,
  ) {
    const normalized: LinkNafdacBarcodeInput =
      typeof input === "string"
        ? { barcode: input, nafdacNumber: legacyNafdacNumber ?? "" }
        : input;

    const payload: Record<string, unknown> = {
      barcode: normalized.barcode.trim(),
      nafdac_number: normalized.nafdacNumber.trim(),
    };
    if (normalized.greenbookProductId && normalized.greenbookProductId > 0) {
      payload.greenbook_product_id = normalized.greenbookProductId;
    }
    if (normalized.productName?.trim()) {
      payload.product_name = normalized.productName.trim();
    }

    return this.request<{ linked: boolean; greenbook_product_id?: number; reason?: string }>(
      `/app/catalog/nafdac/barcode-link`,
      {
        method: "POST",
        headers: syncHeaders(),
        body: JSON.stringify(payload),
        suppressErrorReport: true,
      },
    );
  }

  async getProductImageConfig() {
    return this.request<ProductImageServerConfig>("/app/product-images/config", {
      headers: syncHeaders(),
    });
  }

  async presignProductImage(productId: string, contentType: string, contentLength: number) {
    return this.request<ProductImagePresign>(
      `/app/products/${encodeURIComponent(productId)}/image/presign`,
      {
        method: "POST",
        headers: syncHeaders(),
        body: JSON.stringify({ content_type: contentType, content_length: contentLength }),
      },
    );
  }

  async confirmProductImage(productId: string, key: string) {
    return this.request<ProductImageResult>(
      `/app/products/${encodeURIComponent(productId)}/image/confirm`,
      {
        method: "POST",
        headers: syncHeaders(),
        body: JSON.stringify({ key }),
      },
    );
  }

  async deleteProductImage(productId: string) {
    return this.request<ProductImageResult>(
      `/app/products/${encodeURIComponent(productId)}/image`,
      {
        method: "DELETE",
        headers: syncHeaders(),
      },
    );
  }
}
