"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { getDatabase, query } from "@/lib/db/core";
import { NEEDS_ATTRIBUTION_STATUS } from "@/lib/db/queries/inventory-units-attribution";

// After a count, products that track devices and came up short need someone to tick which devices are missing (device-tracking design 6.6 step 3).
export function AuditDeviceShortfalls() {
  const [products, setProducts] = useState<{ id: string; name: string }[]>([]);
  useEffect(() => {
    let live = true;
    if (!getDatabase()) return;
    void query<{ id: string; name: string }>(
      `SELECT DISTINCT p.id, p.name FROM stock_movements m JOIN products p ON p.id = m.product_id
        WHERE m.status = ? AND m._deleted = 0 AND p.unit_tracking IS NOT NULL ORDER BY p.name LIMIT 20`,
      [NEEDS_ATTRIBUTION_STATUS],
    ).then((rows) => live && setProducts(rows), () => undefined);
    return () => {
      live = false;
    };
  }, []);
  if (products.length === 0) return null;

  return (
    <div className="mx-auto max-w-md rounded-2xl border border-amber-300 p-3 text-left text-sm">
      <p className="font-medium">Which devices are missing?</p>
      <p className="text-xs text-muted-foreground">These products track each device and came up short. Their devices show &quot;Not confirmed at count&quot; until you tick the missing ones.</p>
      <ul className="mt-2 space-y-1">
        {products.map((p) => (
          <li key={p.id}>
            <Link className="font-semibold text-primary underline underline-offset-2" href={`/inventory/catalog?productId=${encodeURIComponent(p.id)}`}>{p.name}</Link>
          </li>
        ))}
      </ul>
    </div>
  );
}
