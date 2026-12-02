import { describe, it, expect } from "vitest";
import {
  bulkListDescription,
  bulkListResultText,
  bulkListTitle,
  bulkRemoveResultText,
  bulkRemoveTitle,
} from "@/lib/utils/bulk-online-listing";
import { listingCapState } from "@/lib/utils/storefront-entitlements";

const REFRESH = "Your storefront page updates at its next refresh, which can take a while.";

describe("bulk online-store listing wording", () => {
  it("names how many a capped Starter plan will list and that the rest are skipped", () => {
    const preview = { toList: 2764, controlled: 0, listed: 0 };

    expect(bulkListTitle(preview)).toBe("List all 2,764 products on your online store?");
    expect(bulkListDescription(preview, { ...listingCapState(50, true, 0), tier: "starter" })).toBe(
      `Your Starter plan lists up to 50, so the first 50 will be listed and the rest skipped. ${REFRESH}`,
    );
  });

  it("counts products already listed against a Pro cap", () => {
    const preview = { toList: 40, controlled: 0, listed: 480 };

    expect(bulkListDescription(preview, { ...listingCapState(500, true, 480), tier: "pro" })).toBe(
      `Your Pro plan lists up to 500 and 480 are already listed, so the first 20 will be listed and the rest skipped. ${REFRESH}`,
    );
  });

  it("omits the cap sentence when no cap applies or everything fits", () => {
    const preview = { toList: 3, controlled: 0, listed: 0 };

    expect(bulkListDescription(preview, { ...listingCapState(null, true, 0), tier: "enterprise" })).toBe(REFRESH);
    expect(bulkListDescription(preview, { ...listingCapState(50, true, 10), tier: "starter" })).toBe(REFRESH);
  });

  it("warns that controlled substances are skipped", () => {
    const preview = { toList: 3, controlled: 2, listed: 0 };

    expect(bulkListDescription(preview, { ...listingCapState(null, true, 0) })).toBe(
      `2 controlled substances will be skipped: they can't be sold online. ${REFRESH}`,
    );
  });

  it("names the count of listed products a removal takes off", () => {
    expect(bulkRemoveTitle({ toList: 0, controlled: 0, listed: 212 })).toBe("Remove all 212 products from your online store?");
    expect(bulkRemoveTitle({ toList: 0, controlled: 0, listed: 1 })).toBe("Remove all 1 product from your online store?");
    expect(bulkRemoveResultText(212)).toBe("212 products removed from your online store");
  });

  it("reports listed and skipped counts with each reason", () => {
    expect(bulkListResultText({ changed: 50, skippedCap: 2714, skippedControlled: 0 }, { cap: 50, tier: "starter" })).toBe(
      "50 products listed, 2,714 skipped: your Starter plan lists up to 50.",
    );
    expect(bulkListResultText({ changed: 2, skippedCap: 2, skippedControlled: 1 }, { cap: 2, tier: "pro" })).toBe(
      "2 products listed, 3 skipped: your Pro plan lists up to 2; 1 is a controlled substance, which can't be sold online.",
    );
    expect(bulkListResultText({ changed: 3, skippedCap: 0, skippedControlled: 0 }, { cap: null })).toBe(
      "3 products listed on your online store",
    );
  });
});
