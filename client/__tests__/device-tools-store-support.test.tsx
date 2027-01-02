import { describe, it, expect, beforeAll, beforeEach, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import initSqlJs, { type Database } from "sql.js";

vi.unmock("@/lib/hooks/use-supports-device-tracking");

const { store } = vi.hoisted(() => ({ store: { type: "beauty" } }));
vi.mock("@/lib/context/store-context", () => ({ useStore: () => ({ storeType: store.type }) }));
vi.mock("@/lib/api/client", () => ({ apiClient: { getUnitConflicts: vi.fn(() => Promise.resolve({ conflicts: [] })) } }));

import { DeviceToolsButton } from "@/components/devices/device-tools-button";

let client: QueryClient;
const renderButton = () => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(
    <QueryClientProvider client={client}>
      <DeviceToolsButton />
    </QueryClientProvider>,
  );
};

describe("Find IMEI / serial only where devices are tracked", () => {
  let db: Database;

  beforeAll(async () => {
    const core = await import("@/lib/db/core");
    const { SCHEMA_SQL } = await import("@/lib/db/schema");
    const SQL = await initSqlJs({ locateFile: () => require.resolve("sql.js/dist/sql-wasm.wasm") });
    db = new SQL.Database();
    db.run(SCHEMA_SQL);
    const { runSchemaMigrations, makeSqlJsAdapter } = await import("@/lib/db/schema-migrations");
    await runSchemaMigrations(makeSqlJsAdapter(db));
    core.__setDatabaseForTesting(db);
    core.setActiveStoreId("s1");
  });

  beforeEach(() => {
    db.run("DELETE FROM products");
    store.type = "beauty";
  });

  const flushQueries = () => waitFor(() => expect(client.isFetching()).toBe(0));

  it("hides the device tools for a beauty store with no unit-tracked products", async () => {
    db.run(`INSERT INTO products (id, name, store_id, unit_tracking) VALUES ('lip', 'Lipstick', 's1', NULL)`);
    renderButton();
    await flushQueries();
    expect(screen.queryByRole("button", { name: /Find IMEI \/ serial/ })).toBeNull();
  });

  it("ignores unit-tracked products that were deleted or belong to another branch", async () => {
    db.run(`INSERT INTO products (id, name, store_id, unit_tracking, _deleted) VALUES ('a', 'Old', 's1', 'serial', 1), ('b', 'Other', 's2', 'imei', 0)`);
    renderButton();
    await flushQueries();
    expect(screen.queryByRole("button", { name: /Find IMEI \/ serial/ })).toBeNull();
  });

  it("shows the device tools for an electronics store even before any product is tracked", async () => {
    store.type = "electronics";
    renderButton();
    expect(await screen.findByRole("button", { name: /Find IMEI \/ serial/ })).toBeTruthy();
  });

  it("shows the device tools for any non-restaurant store that tracks a product by serial", async () => {
    db.run(`INSERT INTO products (id, name, store_id, unit_tracking) VALUES ('dryer', 'Hair dryer', 's1', 'serial')`);
    renderButton();
    expect(await screen.findByRole("button", { name: /Find IMEI \/ serial/ })).toBeTruthy();
  });

  it("never shows the device tools for a restaurant", async () => {
    store.type = "restaurant";
    db.run(`INSERT INTO products (id, name, store_id, unit_tracking) VALUES ('x', 'Tablet', 's1', 'imei')`);
    renderButton();
    await flushQueries();
    expect(screen.queryByRole("button", { name: /Find IMEI \/ serial/ })).toBeNull();
  });
});
