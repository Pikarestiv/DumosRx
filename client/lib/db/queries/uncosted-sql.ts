export const UNCOSTED_REVENUE_SQL = (alias: string, weight = "1") =>
  `SUM(CASE WHEN ${alias}.cost_price IS NULL THEN ${alias}.total_price * ${weight} ELSE 0 END)`;

export const RETURNED_COST_ROLLUP_SQL = (alias: string) =>
  `LEFT JOIN (SELECT sale_id, product_id, SUM(cost_price * quantity) * 1.0 / NULLIF(SUM(quantity), 0) as avg_cost_price, MAX(CASE WHEN cost_price IS NULL THEN 1 ELSE 0 END) as has_uncosted FROM sale_items WHERE (_deleted = 0 OR _deleted IS NULL) GROUP BY sale_id, product_id) ${alias}`;

export const RETURNED_UNCOSTED_REVENUE_SQL = (exactAlias: string, groupAlias: string, weight = "1") =>
  `SUM(CASE WHEN (${exactAlias}.id IS NOT NULL AND ${exactAlias}.cost_price IS NULL) OR (${exactAlias}.id IS NULL AND ${groupAlias}.avg_cost_price IS NULL AND COALESCE(${groupAlias}.has_uncosted, 0) = 1) THEN ri.subtotal * ${weight} ELSE 0 END)`;
