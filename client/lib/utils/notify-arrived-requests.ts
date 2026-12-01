import { toast } from "sonner";
import {
  findArrivedCustomerRequests,
  markRequestedProductsArrived,
  type ArrivedCustomerRequestMatch,
} from "@/lib/db/requested-products-queries";
import type { ReceivedItem } from "@/lib/db/procurement-receiving";

export async function notifyArrivedCustomerRequests(
  poId: string,
  receivedItems?: ReceivedItem[],
): Promise<ArrivedCustomerRequestMatch[]> {
  try {
    const matches = await findArrivedCustomerRequests(poId, receivedItems);
    for (const match of matches) {
      if (match.contacts.length === 0) continue;
      const contactLabels = match.contacts.map((c) => c.label).join(", ");
      const firstPhone = match.contacts.find((c) => c.phone)?.phone ?? null;
      const description = match.notes
        ? `Requested qty ${match.quantityRequested}. Note: ${match.notes}`
        : `Requested qty ${match.quantityRequested}. Let the customer know their item is in stock.`;

      toast.info(`Call ${contactLabels}: ${match.productName} just arrived!`, {
        description,
        duration: 10000,
        action: firstPhone
          ? {
              label: "Call",
              onClick: () => {
                window.location.href = `tel:${firstPhone.replace(/\s+/g, "")}`;
              },
            }
          : undefined,
      });
    }
    await markRequestedProductsArrived(matches.map((m) => m.requestId));
    return matches;
  } catch (error) {
    console.error("Failed to check customer product requests on receipt:", error);
    return [];
  }
}
