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

  test('Phase 1B: owner creates add-on and links it to a dish with price_override in Catalog', async ({ page, browser, baseURL }) => {
    await seedAndLogin(page, browser, baseURL, (storeId) => [
      ["UPDATE stores SET store_type = 'restaurant' WHERE id = ?", [storeId]],
    ]);

    await page.goto('/inventory/catalog');
    await page.getByRole('button', { name: /Add Product/i }).click();
    let dialog = page.getByRole('dialog');
    await dialog.locator('#name').fill('Extra Cheese');
    await dialog.locator('#sellingPrice').fill('500');
    await dialog.getByRole('button', { name: /Additional Details/i }).click();
    await dialog.locator('#trackStock').click();
    await dialog.locator('#isAddon').click();
    await expect(dialog.locator('#isAddon')).toHaveAttribute('aria-checked', 'true');
    await dialog.getByRole('button', { name: /^Add Menu item$/i }).last().click();
    await page.getByRole('button', { name: 'Continue Anyway' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);

    await page.getByRole('button', { name: /Add Product/i }).click();
    dialog = page.getByRole('dialog');
    await dialog.locator('#name').fill('Pepperoni Pizza');
    await dialog.locator('#sellingPrice').fill('4500');
    await dialog.getByRole('button', { name: /Additional Details/i }).click();
    const trackStock = dialog.locator('#trackStock');
    await expect(trackStock).toBeVisible();
    await trackStock.focus();
    await trackStock.press('Space');
    await expect(trackStock).toHaveAttribute('aria-checked', 'false');
    const addonPicker = dialog.locator('#addonPicker');
    await addonPicker.focus();
    await addonPicker.press('Enter');
    await page.getByRole('option', { name: /Extra Cheese/i }).click();
    await dialog.getByLabel(/Price override for extra cheese/i).fill('400');
    await dialog.getByRole('button', { name: /^Add Menu item$/i }).last().click();
    await page.getByRole('button', { name: 'Continue Anyway' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);

    const addonProd = await queryLocalDb<{ is_addon: number | null }>(
      page,
      "SELECT is_addon FROM products WHERE LOWER(name) = 'extra cheese'",
    );
    expect(addonProd).toEqual([{ is_addon: 1 }]);
    const links = await queryLocalDb<{ price_override: number | null }>(
      page,
      "SELECT price_override FROM product_addons WHERE _deleted = 0",
    );
    expect(links).toEqual([{ price_override: 400 }]);
  });

  test('Phase 1B: POS picker, standalone scan refusal, receipt nesting, and pizza-only then 1-of-2 extras partial return', async ({ page, browser, baseURL }) => {
    await seedAndLogin(page, browser, baseURL, (storeId) => [
      ["UPDATE stores SET store_type = 'restaurant' WHERE id = ?", [storeId]],
      [
        `INSERT INTO products (id, name, strength, selling_price, reorder_level, is_active, track_stock, is_available, is_addon, store_id, created_at, updated_at)
         VALUES ('prd-pizza', 'chicken pizza', 'Large', 4500, 1, 1, 0, 1, 0, ?, datetime('now'), datetime('now'))`,
        [storeId],
      ],
      [
        `INSERT INTO products (id, name, selling_price, barcode, reorder_level, is_active, track_stock, is_available, is_addon, store_id, created_at, updated_at)
         VALUES ('prd-cheese', 'extra cheese', 500, '888001', 1, 1, 0, 1, 1, ?, datetime('now'), datetime('now'))`,
        [storeId],
      ],
      [
        `INSERT INTO product_addons (id, store_id, parent_product_id, addon_product_id, price_override, sort_order, created_at, updated_at)
         VALUES ('pa-1', ?, 'prd-pizza', 'prd-cheese', 400, 0, datetime('now'), datetime('now'))`,
        [storeId],
      ],
    ]);

    await page.goto('/pos');
    await expect(page.getByRole('button', { name: /Chicken Pizza/i }).first()).toBeVisible({ timeout: 15000 });
    await expect(page.getByRole('button', { name: /Extra Cheese/i })).toHaveCount(0);

    const search = page.getByPlaceholder(/Search products/i).filter({ visible: true }).first();
    await search.fill('888001');
    await search.press('Enter');
    await expect(page.locator('[data-cart-item-id]').filter({ visible: true })).toHaveCount(0);
    await search.fill('');

    await page.getByRole('button', { name: /Chicken Pizza/i }).first().click();
    const picker = page.getByRole('dialog');
    await picker.getByRole('button', { name: /Increase extra cheese quantity/i }).click();
    await picker.getByRole('button', { name: /Increase extra cheese quantity/i }).click();
    await picker.getByRole('button', { name: /^Add to cart$/i }).click();

    await expect(page.locator('[data-cart-item-id]:not([data-parent-cart-line-id])').filter({ visible: true })).toHaveCount(1);
    await expect(page.locator('[data-parent-cart-line-id]').filter({ visible: true })).toHaveCount(1);
    const receipt = await payCash(page);
    await expect(receipt.getByText(/Extra Cheese/i).first()).toBeVisible();
    await closeReceipt(page);

    let details = await openLatestSaleDetails(page);
    await details.getByRole('button', { name: /Recall \/ Return/i }).click();
    let returnDialog = page.getByRole('dialog').filter({ hasText: 'Process Return & Refund' });
    await returnDialog.locator('[data-parent-line-id] input[type="checkbox"]').waitFor({ state: 'attached' });
    await expect(returnDialog.getByLabel(/Include linked extras/i)).not.toBeChecked();

    const pizzaRow = returnDialog.getByRole('row').filter({ hasText: /chicken pizza/i });
    await pizzaRow.getByRole('checkbox').check();
    await returnDialog.getByLabel('Reason for Return').fill('Pizza only return');
    await returnDialog.getByRole('button', { name: /Confirm Return & Refund/i }).click();
    await page.getByRole('button', { name: /Yes, Process Return/i }).click();
    await expect(returnDialog).toBeHidden({ timeout: 10000 });

    details = await openLatestSaleDetails(page);
    await details.getByRole('button', { name: /Recall \/ Return/i }).click();
    returnDialog = page.getByRole('dialog').filter({ hasText: 'Process Return & Refund' });
    const cheeseRow = returnDialog.locator('[data-parent-line-id]');
    await cheeseRow.getByRole('checkbox').check();
    const cheeseQtyInput = cheeseRow.getByRole('cell').nth(3).getByRole('spinbutton');
    await cheeseRow.getByRole('button', { name: 'Decrease return quantity' }).click();
    await expect(cheeseQtyInput).toHaveValue('1');
    await returnDialog.getByLabel('Reason for Return').fill('One extra returned');
    await returnDialog.getByRole('button', { name: /Confirm Return & Refund/i }).click();
    await page.getByRole('button', { name: /Yes, Process Return/i }).click();
    await expect(returnDialog).toBeHidden({ timeout: 10000 });

    const returnsRows = await queryLocalDb<{ product_id: string; quantity: number }>(
      page,
      'SELECT product_id, quantity FROM return_items ORDER BY created_at ASC',
    );
    expect(returnsRows).toEqual([
      { product_id: 'prd-pizza', quantity: 1 },
      { product_id: 'prd-cheese', quantity: 1 },
    ]);
  });
});
