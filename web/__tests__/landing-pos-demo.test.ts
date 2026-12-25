import { describe, it, expect } from "vitest";
import {
  demoReducer,
  initialDemoState,
  pillText,
  queueMessage,
  saleNote,
  saleTotal,
  visibleSlips,
  type DemoAction,
  type DemoState,
} from "@/lib/landing/pos-demo";

const run = (...actions: DemoAction[]): DemoState => actions.reduce(demoReducer, initialDemoState);

describe("hero point-of-sale demo", () => {
  it("opens offline with three products in the sale and two sales saved", () => {
    expect(initialDemoState.online).toBe(false);
    expect(initialDemoState.quantities.filter((quantity) => quantity > 0)).toHaveLength(3);
    expect(saleTotal(initialDemoState.quantities)).toBe(2150);
    expect(pillText(initialDemoState)).toBe("Waiting for internet");
    expect(queueMessage(initialDemoState)).toBe("2 sales are safe on this device. They back up when the network returns.");
  });

  it("adds one of a product per tap and ignores a product that does not exist", () => {
    const state = run({ type: "add", index: 3 }, { type: "add", index: 3 }, { type: "add", index: 99 });
    expect(state.quantities[3]).toBe(2);
    expect(saleTotal(state.quantities)).toBe(2150 + 3600);
  });

  it("charging offline clears the sale, queues a slip and says it was saved without a network", () => {
    const state = run({ type: "charge" });
    expect(saleTotal(state.quantities)).toBe(0);
    expect(state.waiting).toEqual([1250, 600, 2150]);
    expect(saleNote(state)).toBe("Sale saved, no network needed");
    expect(visibleSlips(state).map((slip) => slip.label)).toEqual(["Sale 0412", "Sale 0413", "Sale 0414"]);
  });

  it("does nothing when charging an empty sale", () => {
    const empty = run({ type: "charge" });
    expect(demoReducer(empty, { type: "charge" })).toBe(empty);
  });

  it("shows at most three slips while the sentence keeps the full count", () => {
    const state = run({ type: "charge" }, { type: "add", index: 0 }, { type: "charge" }, { type: "add", index: 1 }, { type: "charge" });
    expect(state.waiting).toHaveLength(5);
    expect(visibleSlips(state).map((slip) => slip.label)).toEqual(["Sale 0414", "Sale 0415", "Sale 0416"]);
    expect(visibleSlips(state).map((slip) => slip.amount)).toEqual([2150, 1200, 50]);
    expect(queueMessage(state)).toMatch(/^5 sales are safe/);
  });

  it("uses the singular for a single waiting sale", () => {
    const state = run({ type: "toggleNetwork" }, { type: "finishSending" }, { type: "toggleNetwork" }, { type: "charge" });
    expect(queueMessage(state)).toBe("1 sale is safe on this device. It backs up when the network returns.");
  });

  it("sends the waiting sales once the network is on, then reads up to date and numbers the next sale on", () => {
    const online = run({ type: "toggleNetwork" });
    expect(pillText(online)).toBe("Sending 2 sales");
    const sending = demoReducer(online, { type: "startSending" });
    expect(sending.sending).toBe(true);
    const done = demoReducer(sending, { type: "finishSending" });
    expect(done.waiting).toEqual([]);
    expect(pillText(done)).toBe("Up to date");
    expect(queueMessage(done)).toBe("Everything is backed up.");
    const next = demoReducer(done, { type: "charge" });
    expect(saleNote(next)).toBe("Sale made");
    expect(visibleSlips(next)[0].label).toBe("Sale 0414");
  });

  it("keeps the queue when the network drops before sending finishes", () => {
    const state = run({ type: "toggleNetwork" }, { type: "startSending" }, { type: "toggleNetwork" }, { type: "finishSending" });
    expect(state.waiting).toEqual([1250, 600]);
    expect(state.sending).toBe(false);
    expect(pillText(state)).toBe("Waiting for internet");
  });

  it("does not start sending while offline or with nothing waiting", () => {
    expect(demoReducer(initialDemoState, { type: "startSending" })).toBe(initialDemoState);
    const synced = run({ type: "toggleNetwork" }, { type: "finishSending" });
    expect(demoReducer(synced, { type: "startSending" })).toBe(synced);
    expect(queueMessage(run({ type: "toggleNetwork" }, { type: "finishSending" }, { type: "toggleNetwork" }))).toBe("Nothing waiting. Make a sale.");
  });
});
