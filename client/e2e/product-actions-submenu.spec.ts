import { test, expect, login } from './fixtures';

test.describe('Product actions sub-menus', () => {
  test('the export sub-menu stays visible and clickable when the menu sits at the right edge', async ({ page }) => {
    await login(page);
    await page.goto('/inventory/catalog');

    await page.getByRole('button', { name: /Product actions/i }).click();
    await page.getByRole('menuitem', { name: /Export product list/i }).hover();
    await page.getByRole('menuitem', { name: /Export as CSV/i }).click({ timeout: 5000 });

    await expect(page.getByText('Choose columns to export')).toBeVisible();
  });
});
