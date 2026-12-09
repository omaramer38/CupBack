import { aggregateProductDailyStats } from '../modules/platform/analytics.service.js';

export async function upsertProductDailyStats(tx, cafeId, statDate, items) {
  const rows = aggregateProductDailyStats(items);
  if (!rows.length) return 0;
  return tx.$executeRawUnsafe(`
    INSERT INTO product_daily_stats (
      id, product_id, cafe_id, stat_date, units_sold, total_sales_piasters
    )
    SELECT 'pstat_' || x.product_id || '_' || $2::text,
           x.product_id, p.cafe_id, $2::date, x.units_sold, x.total_sales_piasters
    FROM jsonb_to_recordset($3::jsonb) AS x(product_id text, units_sold integer, total_sales_piasters bigint)
    JOIN catalog_products p ON p.id = x.product_id AND p.cafe_id = $1
    ON CONFLICT (product_id, stat_date) DO UPDATE SET
      units_sold = product_daily_stats.units_sold + EXCLUDED.units_sold,
      total_sales_piasters = product_daily_stats.total_sales_piasters + EXCLUDED.total_sales_piasters
  `, cafeId, statDate, JSON.stringify(rows));
}

export async function decrementProductDailyStats(tx, cafeId, statDate, items) {
  const rows = aggregateProductDailyStats(items);
  if (!rows.length) return 0;
  return tx.$executeRawUnsafe(`
    UPDATE product_daily_stats AS p
    SET
      units_sold = GREATEST(0, p.units_sold - x.units_sold),
      total_sales_piasters = GREATEST(0, p.total_sales_piasters - x.total_sales_piasters)
    FROM jsonb_to_recordset($3::jsonb) AS x(product_id text, units_sold integer, total_sales_piasters bigint)
    WHERE p.cafe_id = $1
      AND p.stat_date = $2::date
      AND p.product_id = x.product_id
  `, cafeId, statDate, JSON.stringify(rows));
}
