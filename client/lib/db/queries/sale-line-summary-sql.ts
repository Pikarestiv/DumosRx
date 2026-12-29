const LIVE_ITEM = "si.sale_id = s.id AND (si._deleted = 0 OR si._deleted IS NULL)";
const LIVE_ROOT_ITEM = `${LIVE_ITEM} AND si.parent_line_id IS NULL`;
const LIVE_SERVICE = "ss.sale_id = s.id AND (ss._deleted = 0 OR ss._deleted IS NULL)";

/** Names of every live product and service line on sale `s`, joined by `||`. */
// products joined unfiltered on purpose: client/AGENTS.md, deleted-product-sales-history.test.ts.
export const SALE_LINE_NAMES_SQL = `(SELECT GROUP_CONCAT(line_name, '||') FROM (
        SELECT COALESCE(si.product_name, pr.name) AS line_name FROM sale_items si JOIN products pr ON si.product_id = pr.id WHERE ${LIVE_ITEM}
        UNION ALL
        SELECT ss.service_name FROM sale_services ss WHERE ${LIVE_SERVICE}
      ))`;

/** Number of live root product and service lines on sale `s`. */
export const SALE_LINE_COUNT_SQL = `((SELECT COUNT(*) FROM sale_items si WHERE ${LIVE_ROOT_ITEM})
        + (SELECT COUNT(*) FROM sale_services ss WHERE ${LIVE_SERVICE}))`;

const firstSaleLine = (column: "name" | "qty") => `(SELECT ${column} FROM (
        SELECT COALESCE(si.product_name, pr.name) AS name, si.quantity AS qty, 0 AS kind, si.rowid AS seq FROM sale_items si JOIN products pr ON si.product_id = pr.id WHERE ${LIVE_ROOT_ITEM}
        UNION ALL
        SELECT ss.service_name, ss.quantity, 1, ss.rowid FROM sale_services ss WHERE ${LIVE_SERVICE}
      ) ORDER BY kind, seq LIMIT 1)`;

/** Name and quantity of the first live root line on sale `s`, products before services. */
export const SALE_FIRST_LINE_NAME_SQL = firstSaleLine("name");
export const SALE_FIRST_LINE_QTY_SQL = firstSaleLine("qty");

export const SALE_HAS_PRODUCT_LINES_SQL = `EXISTS (SELECT 1 FROM sale_items si WHERE ${LIVE_ITEM})`;
export const SALE_HAS_SERVICE_LINES_SQL = `EXISTS (SELECT 1 FROM sale_services ss WHERE ${LIVE_SERVICE})`;

/** Units sold across live root product and service lines on sale `s`. */
export const SALE_UNIT_COUNT_SQL = `(COALESCE((SELECT SUM(quantity) FROM sale_items si WHERE ${LIVE_ROOT_ITEM}), 0)
        + COALESCE((SELECT SUM(quantity) FROM sale_services ss WHERE ${LIVE_SERVICE}), 0))`;
