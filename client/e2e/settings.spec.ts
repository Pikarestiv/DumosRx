import { test, expect, login, loginAsPaidTier } from './fixtures';

// Settings had zero dedicated e2e or unit coverage before this task (see docs/features/settings.md, Step 3) despite being…
// Rationale: docs/CLIENT_COMMENTS.md#block-e2e-settings-spec-ts-L3

test.describe('Settings', () => {
  test('staff: editing a staff member\'s role persists after reload', async ({ page }) => {
    await loginAsPaidTier(page);

    await page.goto('/settings/staff');
    await expect(page.getByRole('tab', { name: 'Activity log' })).toBeVisible();

    // Create a fixture staff account for this test, rather than depending on
    // whatever staff rows happen to already exist in the shared fixture DB.
    const uniqueId = Date.now();
    const username = `e2estaff${uniqueId}`;

    await page.getByRole('button', { name: 'Add staff' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();

    await dialog.getByLabel('First Name *').fill('E2E');
    await dialog.getByLabel('Last Name *').fill(`Staff${uniqueId}`);
    await dialog.getByLabel('Username *').fill(username);
    // 4-digit PIN via InputOTP: the OTP slots are individual inputs, but
    // typing into the first one fills the whole group (same pattern
    // fixtures.ts uses for the login PIN).
    await dialog.locator('input[data-input-otp="true"]').first().fill('4321');
    // A Group is required (staff-form-dialog.tsx's validateStaffForm), and
    // the dropdown now lists the store's permission GROUPS rather than the
    // old fixed STAFF_ROLES labels.
    await dialog.getByRole('combobox').first().click();
    await page.getByRole('option', { name: 'Sales Staff', exact: true }).click();

    await dialog.getByRole('button', { name: /^Create Account$/i }).click();
    await expect(dialog).not.toBeVisible();

    // The new row should appear with its default role (Sales Staff).
    const row = page.locator('tr', { hasText: username });
    await expect(row).toBeVisible();

    // Let the "Staff account created successfully" toast (sonner, bottom
    // right, ~4s auto-dismiss) clear before the next click - otherwise it
    // can intercept the pointer event on the row's ⋯ menu underneath it.
    await expect(page.getByText('Staff account created successfully')).toBeVisible();
    await expect(page.getByText('Staff account created successfully')).not.toBeVisible({ timeout: 8000 });

    // Now change the role — the "real setting" this test verifies persists.
    await row.getByRole('button', { name: /^More actions for/ }).click();
    await page.getByRole('menuitem', { name: 'Edit', exact: true }).click();
    const editDialog = page.getByRole('dialog');
    await expect(editDialog).toBeVisible();
    await editDialog.getByRole('combobox').first().click();
    await page.getByRole('option', { name: 'Manager', exact: true }).click();
    await editDialog.getByRole('button', { name: /^Save Changes$/i }).click();
    await expect(editDialog).not.toBeVisible();

    await expect(page.locator('tr', { hasText: username })).toContainText(/manager/i);

    // Reload and confirm the role change survived — this is the actual
    // persistence assertion; everything above just sets up a real change.
    await page.reload();
    await expect(page.getByRole('tab', { name: 'Activity log' })).toBeVisible();
    await expect(page.locator('tr', { hasText: username })).toContainText(/manager/i);
  });

  test('security: changing the Auto-Lock interval persists after reload', async ({ page }) => {
    await loginAsPaidTier(page);

    await page.goto('/settings/security');
    await expect(page.getByRole('heading', { name: 'Sign-in' })).toBeVisible();

    // Default duration is 5 minutes (useAutoLockStore's initial state);
    // change it to something else and confirm the new value sticks.
    await page.getByRole('combobox', { name: 'Auto-lock' }).click();
    await page.getByRole('option', { name: 'After 15 minutes' }).click();

    // useAutoLockStore persists to localStorage on every setDuration() call
    // (no explicit Save button for this field), so a reload is enough to
    // check it stuck.
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Sign-in' })).toBeVisible();
    await expect(page.getByRole('combobox', { name: 'Auto-lock' })).toContainText('After 15 minutes');
  });

  test('data/cloud: changing the Sync Interval persists after reload (Task 0 cross-reference)', async ({ page }) => {
    await loginAsPaidTier(page);

    // /settings/cloud is a URL alias for the Data tab (use-settings-form.ts's
    // TAB_ALIASES) - visit it once to smoke-test the alias route itself. The
    // shared e2e fixture store isn't cloud-linked, so this alias also opens
    // the CloudLinkDialog (per use-settings.ts: the "cloud" alias auto-opens
    // it when !isCloudLinked) - close it, which is also regression coverage
    // for a bug found while writing this test: that effect used to depend on
    // the whole (unstable, every-render-fresh) `syncState` object instead of
    // just its stable setter, so the dialog reopened on every render and
    // could never actually be dismissed (fixed in hooks/use-settings.ts; see
    // __tests__/settings-cloud-link-dialog-loop.test.ts for the regression
    // test). Then switch to the canonical /settings/data URL for the rest of
    // this test, so a later reload doesn't re-trigger the alias's dialog-open
    // behavior (a real, intentional UX affordance, not something to fight).
    await page.goto('/settings/cloud');
    await expect(page).toHaveURL(/\/settings\/data-sync/);
    await expect(page.getByText('Backups', { exact: true })).toBeVisible();
    const cloudLinkDialog = page.getByRole('dialog', { name: 'Link DumosRx Cloud' });
    await expect(cloudLinkDialog).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(cloudLinkDialog).not.toBeVisible();
    // Confirms the fix: closing it once is enough - it does not reopen on
    // its own on a subsequent render/reload of the same page.
    await page.waitForTimeout(500);
    await expect(cloudLinkDialog).not.toBeVisible();

    await page.goto('/settings/data-sync');
    await expect(page.getByText('Backups', { exact: true })).toBeVisible();

    // Auto-Sync must be on for the Sync Interval select to render at all
    // (data-settings-auto-sync.tsx only shows it when autoSyncEnabled).
    const autoSyncSwitch = page.getByRole('switch', { name: 'Sync automatically' });
    if (!(await autoSyncSwitch.isChecked())) {
      await autoSyncSwitch.click();
    }

    // This is the UI surface for the auto-sync interval whose backend read
    // path (getPendingSyncItems() awaiting awaitSettledTransactions()) Task 0
    // fixed a transaction race in - see docs/features/settings.md's Data
    // section for the full cross-reference.
    const intervalSelect = page.getByRole('combobox');
    await expect(intervalSelect).toBeVisible();
    await intervalSelect.click();
    await page.getByRole('option', { name: 'Every hour' }).click();
    await expect(page.getByRole('status')).toHaveText('Saved');

    await page.reload();
    await expect(page.getByText('Backups', { exact: true })).toBeVisible();
    await expect(page.getByText('Every hour')).toBeVisible();
  });

  test('roles: permission matrix renders with the 5 seeded default groups', async ({ page }) => {
    await login(page);
    // No elevateToPaidTier needed - this tab is admin-gated, not tier-gated,
    // and the seeded fixture user is the store owner/admin.
    await page.goto('/settings/roles');
    await page.getByRole('button', { name: 'Compare all roles' }).click();

    // Replaces the old RolesPermissionsPlaceholder ("coming soon" static
    // card, since removed) now that the real matrix (components/settings/
    // roles-permissions/permission-matrix.tsx) exists: a checkbox grid of
    // permissions x groups, seeded with the 5 default groups the first
    // time this page (or any permission check) touches the store - see
    // ensurePermissionGroupsSeeded (lib/db/queries/permission-groups.ts).
    await expect(page.getByRole('columnheader', { name: 'Manager' })).toBeVisible();
    await expect(page.getByRole('columnheader', { name: 'Auditor' })).toBeVisible();
    await expect(page.getByText('Process Sales')).toBeVisible();
    await expect(page.getByRole('button', { name: 'New role' })).toBeVisible();
  });

  // Stands in for the manual smoke test the feature's plan called for:
  // reaching the panel through the Settings nav (its tab was still
  // disabled/"Soon" until this pass), ticking a checkbox, creating a custom
  // group, and confirming both survive a reload from the local DB.
  test('roles: the tab is reachable from the nav, and a toggle plus a new group survive a reload', async ({ page }) => {
    await loginAsPaidTier(page);

    await page.goto('/settings/staff');
    await page.getByRole('tab', { name: 'Roles' }).click();
    await expect(page.getByRole('button', { name: 'New role' })).toBeVisible();
    await page.getByRole('button', { name: 'Compare all roles' }).click();

    // Auditor's seeded default set grants reports/expenses only, so this
    // cell starts unticked.
    // click() rather than check(): the write goes to the local DB and the
    // row is re-read before the controlled checkbox flips, which is a beat
    // later than check()'s own immediate state assertion allows for.
    const cell = page.getByLabel('Manage Suppliers - Auditor');
    await expect(cell).not.toBeChecked();
    await cell.click();
    await expect(cell).toBeChecked();

    const groupName = `E2EGroup${Date.now()}`;
    await page.getByRole('button', { name: 'New role' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByPlaceholder('e.g. Supervisor').fill(groupName);
    await dialog.getByRole('button', { name: 'Create role' }).click();
    await expect(dialog).not.toBeVisible();
    await expect(page.getByRole('columnheader', { name: new RegExp(groupName) })).toBeVisible();

    await page.reload();
    await page.getByRole('button', { name: 'Compare all roles' }).click();
    await expect(page.getByLabel('Manage Suppliers - Auditor')).toBeChecked();
    await expect(page.getByRole('columnheader', { name: new RegExp(groupName) })).toBeVisible();
  });
});
