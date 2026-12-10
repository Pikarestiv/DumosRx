import { describe, it, expect } from "vitest";
import { chunkPushQueue, comparePushOrder } from "@/lib/db/sync-engine/push-queue-prep";
import type { SyncQueueItem } from "@/lib/types/sync";

let nextId = 1;
const item = (table: string, payload: Record<string, unknown>, operation = "INSERT"): SyncQueueItem =>
  ({
    id: nextId++,
    table_name: table,
    record_id: String(payload.id ?? `rec-${nextId}`),
    operation,
    payload: JSON.stringify(payload),
    created_at: "2026-12-05T00:00:00Z",
    retry_count: 0,
  }) as SyncQueueItem;

const chunkOf = (chunks: SyncQueueItem[][], id: number) =>
  chunks.findIndex((chunk) => chunk.some((entry) => entry.id === id));

describe("deterministic sync push ordering and parent-child chunk grouping", () => {
  it("orders dependencies: categories < products < product_addons and sales < parent sale_items < child sale_items < sale_item_batches < returns < return_items", () => {
    const queue = [
      item("return_items", { id: "ri-1", return_id: "ret-1", sale_item_id: "si-parent" }),
      item("returns", { id: "ret-1", sale_id: "s-1" }),
      item("sale_item_batches", { id: "sib-1", sale_item_id: "si-parent", stock_batch_id: "sb-1" }),
      item("sale_items", { id: "si-child", sale_id: "s-1", product_id: "addon-1", parent_line_id: "si-parent" }),
      item("product_addons", { id: "pa-1", parent_product_id: "p-1", addon_product_id: "addon-1" }),
      item("sale_items", { id: "si-parent", sale_id: "s-1", product_id: "p-1", parent_line_id: null }),
      item("sales", { id: "s-1" }),
      item("products", { id: "p-1" }),
      item("categories", { id: "cat-1" }),
      item("products", { id: "addon-1" }),
    ];

    queue.sort(comparePushOrder);

    expect(queue.map((entry) => entry.record_id)).toEqual([
      "cat-1",
      "p-1",
      "addon-1",
      "pa-1",
      "s-1",
      "si-parent",
      "si-child",
      "sib-1",
      "ret-1",
      "ri-1",
    ]);
  });

  it("pushes sale_services after their sale and return_services after their return (MySQL sale_id/return_id foreign keys)", () => {
    const queue = [
      item("return_services", { id: "rs-1", return_id: "ret-1", sale_service_id: "ss-1" }),
      item("sale_services", { id: "ss-1", sale_id: "s-1", service_id: "svc-1" }),
      item("returns", { id: "ret-1", sale_id: "s-1" }),
      item("sales", { id: "s-1" }),
      item("services", { id: "svc-1" }),
    ];

    queue.sort(comparePushOrder);
    const order = queue.map((entry) => entry.record_id);

    expect(order.indexOf("s-1")).toBeLessThan(order.indexOf("ss-1"));
    expect(order.indexOf("svc-1")).toBeLessThan(order.indexOf("ss-1"));
    expect(order.indexOf("ret-1")).toBeLessThan(order.indexOf("rs-1"));
    expect(order.indexOf("ss-1")).toBeLessThan(order.indexOf("rs-1"));
  });

  it("never splits newly queued parent and child sale_items across a 50-row chunk boundary", () => {
    const filler = Array.from({ length: 48 }, (_, i) =>
      item("customers", { id: `cust-${i}` }),
    );
    const parent1 = item("sale_items", { id: "si-parent-1", sale_id: "s-1", parent_line_id: null });
    const parent2 = item("sale_items", { id: "si-parent-2", sale_id: "s-1", parent_line_id: null });
    const child1 = item("sale_items", { id: "si-child-1", sale_id: "s-1", parent_line_id: "si-parent-1" });
    const child2 = item("sale_items", { id: "si-child-2", sale_id: "s-1", parent_line_id: "si-parent-2" });
    const trailing = Array.from({ length: 5 }, (_, i) => item("returns", { id: `ret-${i}` }));

    const queue = [...filler, parent1, parent2, child1, child2, ...trailing];
    queue.sort(comparePushOrder);
    const chunks = chunkPushQueue(queue, 50);

    expect(chunkOf(chunks, child1.id)).toBe(chunkOf(chunks, parent1.id));
    expect(chunkOf(chunks, child2.id)).toBe(chunkOf(chunks, parent2.id));
    expect(chunks.flat()).toEqual(queue);
  });

  it("keeps newly queued product and product_addons in the same 50-row chunk when straddling the boundary", () => {
    const filler = Array.from({ length: 49 }, (_, i) =>
      item("categories", { id: `cat-${i}` }),
    );
    const parentProduct = item("products", { id: "p-pizza" });
    const addonLink = item("product_addons", { id: "pa-cheese", parent_product_id: "p-pizza", addon_product_id: "p-cheese" });

    const queue = [...filler, addonLink, parentProduct];
    queue.sort(comparePushOrder);
    const chunks = chunkPushQueue(queue, 50);

    expect(chunkOf(chunks, addonLink.id)).toBe(chunkOf(chunks, parentProduct.id));
  });

  it("keeps tables outside the dependency ranks in their queued order relative to sales", () => {
    const queue = [
      item("sales", { id: "s-1" }),
      item("stock_movements", { id: "sm-1" }),
      item("customers", { id: "cust-1" }),
      item("sale_items", { id: "si-1", sale_id: "s-1", parent_line_id: null }),
    ];

    queue.sort(comparePushOrder);

    expect(queue.map((entry) => entry.record_id)).toEqual(["s-1", "sm-1", "cust-1", "si-1"]);
  });

  it("chunks a large backlog of add-on lines in linear time", () => {
    const parents = Array.from({ length: 3000 }, (_, i) =>
      item("sale_items", { id: `p-${i}`, sale_id: "s-1", parent_line_id: null }),
    );
    const children = Array.from({ length: 3000 }, (_, i) =>
      item("sale_items", { id: `c-${i}`, sale_id: "s-1", parent_line_id: `p-${i}` }),
    );
    const queue = [...parents, ...children];

    const startedAt = Date.now();
    const chunks = chunkPushQueue(queue, 50);

    expect(Date.now() - startedAt).toBeLessThan(1000);
    expect(chunks.flat()).toEqual(queue);
  });
});
