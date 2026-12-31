import { assert, describe, it, expect } from "vitest";
import fs from "fs";
import path from "path";

// Regression coverage for:
// Rationale: docs/CLIENT_COMMENTS.md#block-__tests__-dashboard-product-activity-click-test-ts-L5
describe("Dashboard 'product' activity click navigation", () => {
  const dashboardOverviewSource = fs.readFileSync(
    path.join(__dirname, "../components/dashboard/dashboard-recent-activity-slot.tsx"),
    "utf-8",
  );
  const productDatabaseSource = fs.readFileSync(
    path.join(__dirname, "../components/products/use-product-database-navigation.ts"),
    "utf-8",
  );
  const tabPageSource = fs.readFileSync(
    path.join(__dirname, "../app/(dashboard)/inventory/[tab]/page.tsx"),
    "utf-8",
  );

  it('routes a type === "product" activity click to a real, valid /inventory/<tab> route (not a silent no-op)', () => {
    // Must not just silently call setSelectedActivity for type "product"
    // (that's the original dead-click bug - no dialog is wired for it).
    const clickHandlerMatch = dashboardOverviewSource.match(
      /const handleActivityClick = \(activity: ActivityFeedItem\) => \{([\s\S]*?)\n  \};/,
    );
    assert(clickHandlerMatch);
    const handlerBody = clickHandlerMatch[1];

    expect(handlerBody).toMatch(/activity\.type === "product"/);

    const routeMatch = handlerBody.match(/router\.push\(`(\/inventory\/[a-z_]+)/);
    assert(routeMatch, "no router.push(...) found for the product-type branch");

    const [, routePath] = routeMatch;
    const tab = routePath.replace("/inventory/", "");

    const allowedTabsMatch = tabPageSource.match(/const allowedTabs = \[([^\]]*)\]/);
    assert(allowedTabsMatch);
    const allowedTabs = JSON.parse(
      `[${allowedTabsMatch[1]}]`.replace(/'/g, '"'),
    ) as string[];
    expect(allowedTabs, `"${routePath}" references unknown inventory tab "${tab}"`).toContain(tab);
  });

  it("passes the clicked activity's own id as productId so Catalog can look up the real, current product record", () => {
    expect(dashboardOverviewSource).toMatch(
      /router\.push\(`\/inventory\/catalog\?productId=\$\{activity\.id\}`\)/,
    );
  });

  it("use-product-database-navigation.ts (Catalog) reads ?productId= and opens that product's detail panel, then cleans up the URL like ?action=add already does", () => {
    expect(productDatabaseSource).toMatch(/searchParams\.get\("productId"\)/);
    expect(productDatabaseSource).toMatch(/setSelectedProduct\(match\)/);
    // Same URL-cleanup mechanism the existing ?action=add handling uses.
    expect(productDatabaseSource).toMatch(/newParams\.delete\("productId"\)/);
  });

  it("every other dashboard activity type keeps opening its existing details dialog (no regression to sale/expense/purchase_order/prescription/stock_movement)", () => {
    for (const type of [
      "sale",
      "expense",
      "purchase_order",
      "prescription",
      "stock_movement",
    ]) {
      expect(dashboardOverviewSource).toContain(`selectedActivity?.type === "${type}"`);
    }
  });
});
