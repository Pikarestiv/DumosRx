import { assert, describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';

describe('inventory Needs attention routes', () => {
  it('every router.push("/inventory/<tab>") call in needs-attention.tsx points at a real inventory tab', () => {
    const needsAttentionSource = fs.readFileSync(
      path.join(__dirname, '../components/stock-batch/needs-attention.tsx'),
      'utf-8',
    );
    const tabPageSource = fs.readFileSync(
      path.join(__dirname, '../app/(dashboard)/inventory/[tab]/page.tsx'),
      'utf-8',
    );

    const allowedTabsMatch = tabPageSource.match(/const allowedTabs = \[([^\]]*)\]/);
    assert(allowedTabsMatch);
    const allowedTabs = JSON.parse(
      `[${allowedTabsMatch[1]}]`.replace(/'/g, '"'),
    ) as string[];
    expect(allowedTabs.length).toBeGreaterThan(0);

    const routeMatches = [
      ...needsAttentionSource.matchAll(/router\.push\(`?"?\/inventory\/([a-z_]+)/g),
    ];
    expect(routeMatches.length).toBeGreaterThan(0);

    for (const match of routeMatches) {
      const [fullMatch, tab] = match;
      expect(allowedTabs, `"${fullMatch}" references unknown inventory tab "${tab}"`).toContain(tab);
    }
  });
});
