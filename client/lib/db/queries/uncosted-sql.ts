export const UNCOSTED_REVENUE_SQL = (alias: string) =>
  `SUM(CASE WHEN ${alias}.cost_price IS NULL THEN ${alias}.total_price ELSE 0 END)`;
