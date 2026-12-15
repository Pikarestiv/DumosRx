import { test, expect, login } from './fixtures';

// Reports (app/(dashboard)/reports/page.tsx) has no plan-tier gate at all — confirmed by reading lib/hooks/use-feature-gat…
// Rationale: docs/CLIENT_COMMENTS.md#block-e2e-reports-spec-ts-L3
test.describe('Reports Module', () => {
  test('should log in and render Operational Reports, Daily Close and Analytics & Insights', async ({ page }) => {
    await login(page);

    await page.locator('a[href="/reports"]').first().click();
    await expect(page.locator('header').getByText('Reporting Center', { exact: true })).toBeVisible();

    // Default tab (no ?tab= param) is Operational Reports for admins (isAdmin ? "reports" :
    // Rationale: docs/CLIENT_COMMENTS.md#line-e2e-reports-spec-ts-L20
    await expect(page.getByRole('heading', { name: 'Detailed sales' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Inventory valuation' })).toBeVisible();
    await expect(page.getByRole('button', { name: /Print \/ Export/i })).toBeVisible();
    await expect(page.getByText(/^Generated \d{2}\/\d{2}\/\d{4} \d{2}:\d{2} · /)).toBeVisible();

    await page.getByRole('button', { name: 'Inventory valuation' }).click();
    await expect(page).toHaveURL(/report=stock_batches/);
    await expect(page.getByRole('heading', { name: 'Inventory valuation' })).toBeVisible();
    await expect(page.getByRole('combobox', { name: /payment method/i })).toHaveCount(0);

    await page.getByRole('tab', { name: /Daily Close/i }).click();
    await expect(page).toHaveURL(/tab=daily_close/);
    await expect(page.getByRole('button', { name: /^Total sales ₦/ })).toBeVisible();
    await page.getByRole('button', { name: 'All days' }).click();
    await expect(page).toHaveURL(/view=days/);
    await expect(page.getByRole('heading', { name: 'Daily close' })).toBeVisible();
    await page.getByRole('button', { name: 'Back to today' }).click();
    await expect(page).not.toHaveURL(/view=days/);
    await expect(page.getByRole('button', { name: /^Cash expected in tills ₦/ })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Previous day' })).toBeVisible();

    await page.getByRole('tab', { name: /Analytics/i }).click();
    await expect(page).toHaveURL(/tab=analytics/);
    await expect(page.getByRole('tab', { name: 'Sales Analytics' })).toHaveAttribute('data-state', 'active');
    await expect(page.getByText('Net sales', { exact: true })).toBeVisible();
    await expect(page.getByText('Busiest times', { exact: true })).toBeVisible();
  });
});
