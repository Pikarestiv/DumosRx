export interface HourCount {
  hour: number;
  sales: number;
  total: number;
}

const WINDOW_HOURS = 3;
const pad = (n: number) => String(n).padStart(2, "0");

export function busiestWindows(hours: HourCount[]): { label: string; sales: number; total: number }[] {
  const windows = new Map<number, { sales: number; total: number }>();
  for (const { hour, sales, total } of hours) {
    const start = Math.floor(hour / WINDOW_HOURS) * WINDOW_HOURS;
    const current = windows.get(start) ?? { sales: 0, total: 0 };
    windows.set(start, { sales: current.sales + sales, total: current.total + total });
  }
  return Array.from(windows)
    .filter(([, w]) => w.sales > 0)
    .sort(([a], [b]) => a - b)
    .map(([start, w]) => ({ label: `${pad(start)}:00–${pad(start + WINDOW_HOURS)}:00`, ...w }));
}

export function whereEachHundredWent({ sales, costOfGoods, expenses }: { sales: number; costOfGoods: number; expenses: number }) {
  if (sales <= 0) return null;
  const per100 = (value: number) => Math.round((value / sales) * 1000) / 10;
  return {
    costOfGoods: per100(costOfGoods),
    expenses: per100(expenses),
    kept: Math.max(0, per100(sales - costOfGoods - expenses)),
  };
}
