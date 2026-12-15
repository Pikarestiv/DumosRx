import type { Page } from '@playwright/test';
import { test, expect, loginAsPaidTier } from './fixtures';

const ROUTES = [
  '/dashboard',
  '/inventory/overview',
  '/inventory/catalog',
  '/inventory/batches',
  '/inventory/ledger',
  '/inventory/adjustments',
  '/customers',
  '/procurement',
  '/reports',
  '/expenses',
  '/prescriptions',
  '/activity-log',
];

const MIN_GAP_PX = 10;

async function waitForStableLayout(page: Page) {
  let previous = -1;
  await expect
    .poll(
      async () => {
        const height = await page.evaluate(() => {
          const main = document.getElementById('main-content');
          if (!main?.parentElement || main.querySelector('.animate-pulse, .animate-spin')) return -1;
          return main.parentElement.scrollHeight;
        });
        const stable = height > 0 && height === previous;
        previous = height;
        return stable;
      },
      { intervals: [300], timeout: 20000 },
    )
    .toBe(true);
}

function bottomGap(page: Page) {
  return page.evaluate(async () => {
    const main = document.getElementById('main-content');
    const container = main?.parentElement;
    if (!main || !container) throw new Error('#main-content or its scroll container is missing');
    container.scrollTop = container.scrollHeight;
    await new Promise(requestAnimationFrame);

    const clipsOverflow = (el: Element) => ['auto', 'scroll', 'hidden', 'clip'].includes(getComputedStyle(el).overflowY);
    const isMeasured = (el: Element) => {
      for (let node: Element | null = el; node && node !== main; node = node.parentElement) {
        if (getComputedStyle(node).position === 'fixed') return false;
        if (node !== el && clipsOverflow(node)) return false;
      }
      return true;
    };

    let contentBottom = -Infinity;
    for (const el of Array.from(main.querySelectorAll('*'))) {
      const rect = el.getBoundingClientRect();
      if (rect.width <= 1 && rect.height <= 1) continue;
      if (isMeasured(el)) contentBottom = Math.max(contentBottom, rect.bottom);
    }
    return container.getBoundingClientRect().bottom - contentBottom;
  });
}

test.describe('Dashboard bottom gap at lg+', () => {
  test.use({ viewport: { width: 1440, height: 500 } });

  for (const route of ROUTES) {
    test(`${route} keeps a gap below the last content when scrolled to the end`, async ({ page }) => {
      test.setTimeout(60000);
      await loginAsPaidTier(page);
      await page.goto(route);
      await expect(page).toHaveURL(new RegExp(`${route}(\\?|$)`));
      await waitForStableLayout(page);

      expect(await bottomGap(page)).toBeGreaterThanOrEqual(MIN_GAP_PX);
    });
  }
});
