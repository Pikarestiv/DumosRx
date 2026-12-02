import { useMutation } from "@tanstack/react-query";
import { setProductsShowOnline } from "@/lib/db/queries/product-visibility";

interface BulkShowOnlineParams {
  showOnline: boolean;
  /** Slots left under the plan's online listing cap; undefined when uncapped. */
  maxToList?: number;
}

/** Lists or removes every product of the active store on the public storefront. The per-product
 * switch in the add/edit dialog is the single-row equivalent. */
export function useBulkShowOnlineMutation() {
  return useMutation({
    mutationFn: ({ showOnline, maxToList }: BulkShowOnlineParams) => setProductsShowOnline(showOnline, maxToList),
  });
}
