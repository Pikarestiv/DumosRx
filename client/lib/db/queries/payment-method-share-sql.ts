export const SPLIT_METHODS = ["cash", "card", "transfer", "credit"] as const;
export type SplitMethod = (typeof SPLIT_METHODS)[number];

export function isSplitMethod(value: string | undefined): value is SplitMethod {
  return SPLIT_METHODS.some((method) => method === value);
}

const SPLIT_METHOD_SQL =
  "CASE lower(json_extract(value, '$.method')) WHEN 'mobile' THEN 'transfer' ELSE lower(json_extract(value, '$.method')) END";
const SPLIT_AMOUNT_SQL = "MAX(0, IFNULL(json_extract(value, '$.amount'), 0))";

function directMethodSql(alias: string, method: SplitMethod): string {
  return method === "transfer"
    ? `${alias}payment_method IN ('transfer', 'mobile')`
    : `${alias}payment_method = '${method}'`;
}

function mixedShareSql(alias: string, method: SplitMethod): string {
  const cash = `SUM(CASE WHEN ${SPLIT_METHOD_SQL} = 'cash' THEN ${SPLIT_AMOUNT_SQL} ELSE 0 END)`;
  const cashKept = `MAX(0, ${cash} - IFNULL(${alias}change_given, 0))`;
  const all = `SUM(${SPLIT_AMOUNT_SQL})`;
  const denominator = `(${all} - ${cash} + ${cashKept})`;
  const numerator =
    method === "cash"
      ? cashKept
      : `SUM(CASE WHEN ${SPLIT_METHOD_SQL} = '${method}' THEN ${SPLIT_AMOUNT_SQL} ELSE 0 END)`;
  return `(SELECT CASE WHEN ${denominator} > 0 THEN ${numerator} * 1.0 / ${denominator} ELSE 0 END FROM json_each(${alias}payment_details, '$.splits'))`;
}

export function paymentMethodShareSql(alias: string, method: SplitMethod): string {
  return `(CASE WHEN ${directMethodSql(alias, method)} THEN 1.0 WHEN ${alias}payment_method = 'mixed' AND json_valid(${alias}payment_details) THEN COALESCE(${mixedShareSql(alias, method)}, 0) ELSE 0 END)`;
}
