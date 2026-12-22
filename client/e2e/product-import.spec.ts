import { test, expect, login } from './fixtures';
import { queryLocalDb } from './local-db';
import { ROLE_USERS, roleUsers } from './services-seed';
import { seedAndLogin } from './services-pos-ui';
import path from 'path';

// Regression coverage for the Inventory > Catalog > Import flow:
// Rationale: docs/CLIENT_COMMENTS.md#line-e2e-product-import-spec-ts-L4
test.describe('Product Import dialog', () => {
  test('multi-sheet workbook shows the sheet picker, then the mapped row count', async ({ page }) => {
    await login(page);
    await page.goto('/inventory/catalog');

    await page.getByRole('button', { name: /Product actions/i }).click();
    await page.getByRole('menuitem', { name: /Import products from a file/i }).click();
    await expect(page.getByText('Import products', { exact: true })).toBeVisible();

    const fixturePath = path.join(__dirname, 'fixtures', 'multi-sheet-import.xlsx');
    await page.locator('input[type="file"]').setInputFiles(fixturePath);

    // Sheet picker: the fixture has 3 sheets (Sheet1:
    // Rationale: docs/CLIENT_COMMENTS.md#line-e2e-product-import-spec-ts-L23
    await expect(page.getByText('This file has 3 sheets. Select the one with your product list.')).toBeVisible();

    await page.getByRole('combobox').click();
    await expect(page.getByRole('option', { name: 'Sheet1' })).toBeVisible();
    await expect(page.getByRole('option', { name: 'Sheet2' })).toBeVisible();
    await expect(page.getByRole('option', { name: 'Sheet3' })).toBeVisible();
    await page.getByRole('option', { name: 'Sheet1' }).click();

    // Column-mapping step: auto-mapping should match all 6 QuickBooks-shaped columns (Item Number, Item Name, Average Unit Cos…
    // Rationale: docs/CLIENT_COMMENTS.md#line-e2e-product-import-spec-ts-L34
    await expect(page.getByText(/We matched \d+ of \d+ columns automatically/)).toBeVisible();
    await expect(page.getByText('3 row(s) will be previewed', { exact: false })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Preview 3 Row(s)' })).toBeVisible();

    // Close without importing - this spec only verifies the dialog's own UI/state machine, not the write path (covered separat…
    // Rationale: docs/CLIENT_COMMENTS.md#line-e2e-product-import-spec-ts-L41
    await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click();
    await expect(page.getByText('Import products', { exact: true })).not.toBeVisible();
  });

  test('re-uploading and picking Sheet2 shows its own row count', async ({ page }) => {
    await login(page);
    await page.goto('/inventory/catalog');

    await page.getByRole('button', { name: /Product actions/i }).click();
    await page.getByRole('menuitem', { name: /Import products from a file/i }).click();
    const fixturePath = path.join(__dirname, 'fixtures', 'multi-sheet-import.xlsx');
    await page.locator('input[type="file"]').setInputFiles(fixturePath);

    await page.getByRole('combobox').click();
    await page.getByRole('option', { name: 'Sheet2' }).click();

    await expect(page.getByText('2 row(s) will be previewed', { exact: false })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Preview 2 Row(s)' })).toBeVisible();
  });
});

test.describe('Product Import preview, permissions, and history undo', () => {
  test('owner resolves conflict on desktop preview, imports, and undoes from history', async ({ page }) => {
    test.setTimeout(90000);
    await login(page);
    await page.goto('/inventory/catalog');

    await page.getByRole('button', { name: /Product actions/i }).click();
    await page.getByRole('menuitem', { name: /Import products from a file/i }).click();

    const csv = [
      'Product Name,Barcode,Selling Price,Stock Quantity',
      'Import Alpha,5550001112223,450,5',
      'Import Beta,,700,2',
      'Import Beta,5550001112223,700,4',
      'Import Gamma,,800,3',
    ].join('\n');

    await page.locator('input[type="file"]').setInputFiles({
      name: 'e2e-import.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(csv, 'utf8'),
    });

    const previewBtn = page.getByRole('button', { name: 'Preview 4 Row(s)' });
    await expect(previewBtn).toBeVisible();
    await page.mouse.click(10, 10);
    await expect(previewBtn).toBeVisible();

    await previewBtn.click();
    await expect(page.getByRole('table')).toBeVisible();
    await page.mouse.click(10, 10);
    await expect(page.getByRole('table')).toBeVisible();

    const trailingGap = await page.evaluate(() => {
      const dlg = document.querySelector('[data-slot="dialog-content"]');
      const tableWrap = dlg?.querySelector('table')?.parentElement;
      const importBtn = Array.from(dlg?.querySelectorAll('button') ?? []).find(
        (b) => b.textContent?.trim() === 'Import',
      );
      if (!dlg || !tableWrap || !importBtn) return null;
      const contentBottom = importBtn.getBoundingClientRect().bottom - dlg.getBoundingClientRect().top + dlg.scrollTop;
      return {
        dlgGap: Math.round(dlg.scrollHeight - contentBottom),
        dlgOuterScroll: dlg.scrollHeight - dlg.clientHeight,
        nestedTableScroll: tableWrap.scrollHeight - tableWrap.clientHeight,
      };
    });
    expect(trailingGap).not.toBeNull();
    if (trailingGap) {
      expect(trailingGap.dlgGap).toBeGreaterThanOrEqual(0);
      expect(trailingGap.dlgGap).toBeLessThan(80);
      expect(trailingGap.dlgOuterScroll).toBeLessThanOrEqual(2);
      expect(trailingGap.nestedTableScroll).toBeLessThanOrEqual(2);
    }

    const importBtn = page.getByRole('button', { name: 'Import', exact: true });
    await expect(importBtn).toBeDisabled();
    await expect(page.getByText(/Resolve or exclude 1 conflicts to continue/i)).toBeVisible();

    await page.getByRole('tab', { name: /Conflicts \(1\)/i }).click();
    await page.getByRole('checkbox', { name: /Include Import Beta/i }).first().click();

    await expect(importBtn).toBeEnabled();
    await importBtn.click();

    await expect(page.getByText(/Import complete/i)).toBeVisible({ timeout: 20000 });
    await page.getByRole('button', { name: 'Close' }).first().click();
    await expect(page.getByRole('dialog')).toBeHidden();

    const imported = await queryLocalDb(
      page,
      `SELECT p.name AS name, COALESCE(SUM(sb.quantity), 0) AS qty
       FROM products p
       LEFT JOIN stock_batches sb ON sb.product_id = p.id AND sb._deleted = 0
       WHERE p.name IN ('import alpha', 'import beta', 'import gamma') AND p._deleted = 0
       GROUP BY p.id, p.name
       ORDER BY p.name`,
    );
    expect(imported).toEqual([
      { name: 'import alpha', qty: 5 },
      { name: 'import beta', qty: 2 },
      { name: 'import gamma', qty: 3 },
    ]);

    await page.getByRole('button', { name: /Product actions/i }).click();
    await page.getByRole('menuitem', { name: /Import history/i }).click();

    await expect(page.getByText('e2e-import.csv')).toBeVisible({ timeout: 15000 });
    const undoBtn = page.getByRole('button', { name: /Undo imported stock and new products/i }).first();
    await expect(undoBtn).toBeVisible();
    await undoBtn.click();

    await page.getByRole('button', { name: 'Confirm undo' }).click();
    await expect(page.getByText('Undone', { exact: true })).toBeVisible({ timeout: 15000 });

    const remaining = await queryLocalDb(
      page,
      "SELECT name FROM products WHERE name IN ('import alpha', 'import beta', 'import gamma') AND _deleted = 0",
    );
    expect(remaining).toEqual([]);
  });

  test('preview fits 375px mobile viewport without horizontal page overflow', async ({ page }) => {
    test.setTimeout(90000);
    await page.setViewportSize({ width: 375, height: 812 });
    await login(page);
    await page.goto('/inventory/catalog');

    await page.getByRole('button', { name: /Product actions/i }).click();
    await expect(page.getByRole('heading', { name: 'Product actions', exact: true })).toBeVisible();
    await page.getByRole('button', { name: /Import products from a file/i }).click();

    const csv = [
      'Product Name,Selling Price,Stock Quantity',
      'Mobile Med A,450,5',
      'Mobile Med B,700,4',
    ].join('\n');

    await page.locator('input[type="file"]').setInputFiles({
      name: 'mobile-preview.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(csv, 'utf8'),
    });

    await page.getByRole('button', { name: 'Preview 2 Row(s)' }).click();
    await expect(page.getByText(/2 products to create/i)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Import', exact: true })).toBeEnabled();

    const hasOverflow = await page.evaluate(() => ({
      docOverflow: document.documentElement.scrollWidth > window.innerWidth,
      bodyOverflow: document.body.scrollWidth > window.innerWidth,
    }));
    expect(hasOverflow).toEqual({ docOverflow: false, bodyOverflow: false });
  });

  test('staff without manage_products cannot access import or import history', async ({ page, browser, baseURL }) => {
    test.setTimeout(90000);
    await seedAndLogin(
      page,
      browser,
      baseURL,
      (storeId) => [...roleUsers(storeId)],
      ROLE_USERS.sales_staff,
    );

    await page.goto('/inventory/catalog');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible({ timeout: 15000 });
    await expect(page.getByRole('button', { name: /Product actions/i })).toHaveCount(0);
    await expect(page.getByRole('menuitem', { name: /Import products from a file/i })).toHaveCount(0);
    await expect(page.getByRole('menuitem', { name: /Import history/i })).toHaveCount(0);
  });

  test('specialist with manage_products but without delete_products can import and view history, but cannot undo', async ({ page, browser, baseURL }) => {
    test.setTimeout(90000);
    await seedAndLogin(
      page,
      browser,
      baseURL,
      (storeId) => [...roleUsers(storeId)],
      ROLE_USERS.specialist,
    );

    await page.goto('/inventory/catalog');
    await page.getByRole('button', { name: /Product actions/i }).click();
    await page.getByRole('menuitem', { name: /Import products from a file/i }).click();

    const csv = [
      'Product Name,Selling Price,Stock Quantity',
      'Specialist Med,500,4',
    ].join('\n');

    await page.locator('input[type="file"]').setInputFiles({
      name: 'specialist-import.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from(csv, 'utf8'),
    });

    await page.getByRole('button', { name: 'Preview 1 Row(s)' }).click();
    await page.getByRole('button', { name: 'Import', exact: true }).click();
    await expect(page.getByText(/Import complete/i)).toBeVisible({ timeout: 20000 });
    await page.getByRole('button', { name: 'Close' }).first().click();

    await page.getByRole('button', { name: /Product actions/i }).click();
    await page.getByRole('menuitem', { name: /Import history/i }).click();
    await expect(page.getByText('specialist-import.csv')).toBeVisible({ timeout: 15000 });
    await expect(page.getByRole('button', { name: /Undo imported stock and new products/i })).toHaveCount(0);
  });
});
