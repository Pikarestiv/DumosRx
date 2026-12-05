import { test, expect } from './fixtures';
import { queryLocalDb } from './local-db';
import { ROLE_USERS, roleUsers } from './services-seed';
import { closeReceipt, openLatestSaleDetails, payCash, seedAndLogin } from './services-pos-ui';

test.describe('Restaurant menu items Phase 1A', () => {
  test.setTimeout(120000);

  test('owner configures untracked dish with size group in Catalog', async ({ page, browser, baseURL }) => {
    await seedAndLogin(page, browser, baseURL, (storeId) => [
      ["UPDATE stores SET store_type = 'restaurant' WHERE id = ?", [storeId]],
    ]);

    await page.goto('/inventory/catalog');
    await page.getByRole('button', { name: /Add Product/i }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByText('Add New Menu item')).toBeVisible();
    await expect(dialog.getByText('Menu item Name *')).toBeVisible();
    await expect(dialog.getByText('Menu section')).toBeVisible();

    await dialog.locator('#name').fill('Margherita Pizza');
    await dialog.locator('#sellingPrice').fill('4500');
    await dialog.getByRole('button', { name: /Additional Details/i }).click();
    await dialog.locator('#strength').fill('Large');
    await dialog.locator('#variantGroup').fill('Margherita');
    const trackStock = dialog.locator('#trackStock');
    await expect(trackStock).toHaveAttribute('aria-checked', 'true');
    await trackStock.click();
    await expect(trackStock).toHaveAttribute('aria-checked', 'false');

    await dialog.getByRole('button', { name: /^Add Menu item$/i }).last().click();
    await page.getByRole('button', { name: 'Continue Anyway' }).click();
    await expect(dialog).toBeHidden();

    const rows = await queryLocalDb<{ track_stock: number | null; variant_group: string | null; strength: string | null }>(
      page,
      "SELECT track_stock, variant_group, strength FROM products WHERE LOWER(name) LIKE '%margherita%'",
    );
    expect(rows).toEqual([{ track_stock: 0, variant_group: 'margherita', strength: 'Large' }]);
  });

  test('sales_staff toggles Sold out on POS, blocks sale, restores, sells untracked with snapshot and Unknown profit', async ({ page, browser, baseURL }) => {
    await seedAndLogin(
      page,
      browser,
      baseURL,
      (storeId) => [
        ["UPDATE stores SET store_type = 'restaurant' WHERE id = ?", [storeId]],
        ...roleUsers(storeId),
        [
          `INSERT INTO products (id, name, strength, selling_price, reorder_level, is_active, track_stock, is_available, variant_group, store_id, created_at, updated_at)
           VALUES ('prd-pizza', 'margherita pizza', 'Large', 4500, 1, 1, 0, 1, 'Margherita', ?, datetime('now'), datetime('now'))`,
          [storeId],
        ],
      ],
      ROLE_USERS.sales_staff,
    );

    await page.goto('/inventory/catalog');
    await expect(page.getByText(/Margherita Pizza/i).first()).toBeVisible({ timeout: 15000 });
    await expect(page.getByRole('button', { name: /Add Product/i })).toHaveCount(0);

    await page.goto('/pos');
    await expect(page.getByRole('button', { name: /Mark sold out: Margherita Pizza/i })).toBeVisible();

    await page.getByRole('button', { name: /Mark sold out: Margherita Pizza/i }).click();
    await expect(page.getByRole('button', { name: /Mark available: Margherita Pizza/i })).toBeVisible();
    expect(await queryLocalDb(page, "SELECT is_available FROM products WHERE id = 'prd-pizza'")).toEqual([{ is_available: 0 }]);

    await page.getByRole('button', { name: /Margherita Pizza/i }).first().click({ force: true });
    await expect(page.getByText(/is sold out/i).first()).toBeVisible();
    await expect(page.locator('[data-cart-item-id]')).toHaveCount(0);

    await page.getByRole('button', { name: /Mark available: Margherita Pizza/i }).click();
    await expect(page.getByRole('button', { name: /Mark sold out: Margherita Pizza/i })).toBeVisible();
    await page.getByRole('button', { name: /Margherita Pizza/i }).first().click();
    await expect(page.locator('[data-cart-item-id]')).toHaveCount(1);

    const receipt = await payCash(page);
    await expect(receipt.getByText(/Margherita Pizza/i).first()).toBeVisible();
    await closeReceipt(page);

    const details = await openLatestSaleDetails(page);
    await expect(details.getByRole('cell', { name: 'margherita pizza – Large' })).toBeVisible();
    await expect(details.getByText(/Some items have no cost price/i)).toHaveCount(0);

    const saleItems = await queryLocalDb<{ product_name: string | null }>(page, "SELECT product_name FROM sale_items WHERE product_id = 'prd-pizza'");
    expect(saleItems).toEqual([{ product_name: 'margherita pizza – Large' }]);
    expect(await queryLocalDb(page, "SELECT id FROM stock_movements WHERE product_id = 'prd-pizza'")).toEqual([]);
  });

  test('owner sees Unknown profit on Transaction Details for an uncosted dish sale', async ({ page, browser, baseURL }) => {
    await seedAndLogin(page, browser, baseURL, (storeId) => [
      ["UPDATE stores SET store_type = 'restaurant' WHERE id = ?", [storeId]],
      [
        `INSERT INTO products (id, name, strength, selling_price, reorder_level, is_active, track_stock, is_available, store_id, created_at, updated_at)
         VALUES ('prd-pizza', 'margherita pizza', 'Large', 4500, 1, 1, 0, 1, ?, datetime('now'), datetime('now'))`,
        [storeId],
      ],
    ]);

    await page.goto('/pos');
    await page.getByRole('button', { name: /Margherita Pizza/i }).first().click();
    await expect(page.locator('[data-cart-item-id]')).toHaveCount(1);
    await payCash(page);
    await closeReceipt(page);

    const ownerDetails = await openLatestSaleDetails(page);
    await expect(ownerDetails.getByRole('cell', { name: 'margherita pizza – Large' })).toBeVisible();
    await expect(ownerDetails.getByText('Unknown', { exact: true })).toBeVisible();
    await expect(ownerDetails.getByText(/Some items have no cost price/i)).toBeVisible();
  });

  test('auditor without process_sales does not see POS availability toggle', async ({ page, browser, baseURL }) => {
    await seedAndLogin(
      page,
      browser,
      baseURL,
      (storeId) => [
        ["UPDATE stores SET store_type = 'restaurant' WHERE id = ?", [storeId]],
        ...roleUsers(storeId),
        [
          `INSERT INTO products (id, name, selling_price, reorder_level, is_active, track_stock, is_available, store_id, created_at, updated_at)
           VALUES ('prd-pasta', 'alfredo pasta', 3500, 1, 1, 0, 1, ?, datetime('now'), datetime('now'))`,
          [storeId],
        ],
      ],
      ROLE_USERS.auditor,
    );

    await page.goto('/pos');
    await expect(page.getByText(/Alfredo Pasta/i).first()).toBeVisible({ timeout: 15000 });
    await expect(page.getByRole('button', { name: /Mark sold out/i })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /Mark available/i })).toHaveCount(0);
  });
});
