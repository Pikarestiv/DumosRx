export const TRACKS_STOCK_SQL = (alias: string) => `COALESCE(${alias}.track_stock, 1) = 1`;
