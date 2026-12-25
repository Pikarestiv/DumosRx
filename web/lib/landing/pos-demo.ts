export interface DemoProduct {
  name: string;
  price: number;
  left: number;
  low?: boolean;
  wideOnly?: boolean;
}

export const DEMO_PRODUCTS: DemoProduct[] = [
  { name: "Aciclovir cream", price: 1200, left: 7 },
  { name: "2ml syringe", price: 50, left: 70 },
  { name: "60 leaves book", price: 350, left: 10 },
  { name: "Blood tonic 300ml", price: 1800, left: 5, low: true },
  { name: "10ml syringe", price: 100, left: 32, wideOnly: true },
  { name: "Paracetamol 500mg", price: 300, left: 48, wideOnly: true },
];

export const MAX_VISIBLE_SLIPS = 3;

export interface DemoState {
  quantities: number[];
  online: boolean;
  waiting: number[];
  firstWaitingNumber: number;
  sending: boolean;
  lastSale: "saved" | "made" | null;
}

export type DemoAction =
  | { type: "add"; index: number }
  | { type: "charge" }
  | { type: "toggleNetwork" }
  | { type: "startSending" }
  | { type: "finishSending" };

export const initialDemoState: DemoState = {
  quantities: [1, 5, 2, 0, 0, 0],
  online: false,
  waiting: [1250, 600],
  firstWaitingNumber: 412,
  sending: false,
  lastSale: null,
};

export const saleTotal = (quantities: number[]): number =>
  quantities.reduce((sum, quantity, index) => sum + quantity * (DEMO_PRODUCTS[index]?.price ?? 0), 0);

export function demoReducer(state: DemoState, action: DemoAction): DemoState {
  switch (action.type) {
    case "add":
      if (!DEMO_PRODUCTS[action.index]) return state;
      return {
        ...state,
        lastSale: null,
        quantities: state.quantities.map((quantity, index) => (index === action.index ? quantity + 1 : quantity)),
      };
    case "charge": {
      const total = saleTotal(state.quantities);
      if (total === 0) return state;
      return {
        ...state,
        quantities: state.quantities.map(() => 0),
        waiting: [...state.waiting, total],
        sending: false,
        lastSale: state.online ? "made" : "saved",
      };
    }
    case "toggleNetwork":
      return { ...state, online: !state.online, sending: false };
    case "startSending":
      return state.online && state.waiting.length > 0 ? { ...state, sending: true } : state;
    case "finishSending":
      if (!state.online || state.waiting.length === 0) return state;
      return {
        ...state,
        firstWaitingNumber: state.firstWaitingNumber + state.waiting.length,
        waiting: [],
        sending: false,
      };
  }
}

const sales = (count: number) => `${count} ${count === 1 ? "sale" : "sales"}`;

export function pillText({ online, waiting }: DemoState): string {
  if (!online) return "Waiting for internet";
  return waiting.length > 0 ? `Sending ${sales(waiting.length)}` : "Up to date";
}

export function queueMessage({ online, waiting }: DemoState): string {
  const count = waiting.length;
  if (online) return count > 0 ? "Network is back. Sending what you sold." : "Everything is backed up.";
  if (count === 0) return "Nothing waiting. Make a sale.";
  return count === 1
    ? "1 sale is safe on this device. It backs up when the network returns."
    : `${count} sales are safe on this device. They back up when the network returns.`;
}

export function saleNote(state: DemoState): string {
  if (state.lastSale === "made") return "Sale made";
  if (state.lastSale === "saved") return "Sale saved, no network needed";
  return "No items yet";
}

export interface DemoSlip {
  label: string;
  amount: number;
}

export function visibleSlips({ waiting, firstWaitingNumber }: DemoState): DemoSlip[] {
  const shown = waiting.slice(-MAX_VISIBLE_SLIPS);
  const firstShown = firstWaitingNumber + waiting.length - shown.length;
  return shown.map((amount, index) => ({
    label: `Sale ${String(firstShown + index).padStart(4, "0")}`,
    amount,
  }));
}

export const formatNaira = (amount: number): string => `₦${amount.toLocaleString("en-NG")}`;
