import { prisma } from '../../storage/runtime-store.js';

export function summarizeProductDiscountLines(lines) {
  const products = new Map();
  for (const line of lines) {
    const id = String(line.productId || line.id || line.name || 'unknown');
    const row = products.get(id) || {
      productId: id, cafeId: line.cafeId || null, cafeName: line.cafeName || null,
      name: line.name || line.nameAr || 'صنف', discountedUnits: 0, fullPriceUnits: 0, costTrackedUnits: 0,
      grossListSales: 0, discountAmount: 0, netSales: 0, productCost: 0, grossProfit: 0,
    };
    const quantity = Number(line.quantity) || 0;
    const listed = Number(line.listUnitPrice ?? line.unitPrice) || 0;
    const paid = Number(line.unitPrice) || 0;
    const hasCostSnapshot = line.costUnitPrice !== undefined && line.costUnitPrice !== null && Number.isFinite(Number(line.costUnitPrice));
    const cost = hasCostSnapshot ? Number(line.costUnitPrice) : 0;
    row.grossListSales += listed * quantity;
    row.discountAmount += Number(line.productDiscount || 0) * quantity;
    row.netSales += paid * quantity;
    if (hasCostSnapshot) {
      row.costTrackedUnits += quantity;
      row.productCost += cost * quantity;
      row.grossProfit += (paid - cost) * quantity;
    }
    if (Number(line.productDiscount || 0) > 0) row.discountedUnits += quantity;
    else row.fullPriceUnits += quantity;
    products.set(id, row);
  }
  const rows = [...products.values()];
  const totals = rows.reduce((sum, row) => {
    for (const key of ['discountedUnits','fullPriceUnits','costTrackedUnits','grossListSales','discountAmount','netSales','productCost','grossProfit']) sum[key] += row[key];
    return sum;
  }, { discountedUnits: 0, fullPriceUnits: 0, costTrackedUnits: 0, grossListSales: 0, discountAmount: 0, netSales: 0, productCost: 0, grossProfit: 0 });
  return { totals, products: rows };
}

export async function getPlatformProductDiscountAnalytics(cafeId = null, options = {}) {
  const days = Math.min(90, Math.max(1, Number.parseInt(options.days, 10) || 30));
  const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
  const records = await prisma.$queryRawUnsafe(
    `SELECT r.record_id AS "recordId", r.payload, c.name AS "cafeName"
       FROM runtime_records r
       LEFT JOIN cafes c ON c.id = split_part(r.record_id, ':', 1)
      WHERE r.collection = 'orders'
        AND ($1::text IS NULL OR split_part(r.record_id, ':', 1) = $1)
        AND r.updated_at >= $2
      ORDER BY r.updated_at DESC
      LIMIT 5000`,
    cafeId,
    since,
  );
  const lines = [];
  for (const record of records) {
    const cafeIdFromRecord = String(record.recordId).split(':', 1)[0];
    const order = record.payload?.value;
    if (!order || !(['done', 'completed'].includes(order.state) || ['مكتمل', 'تم الاستلام'].includes(order.status))) continue;
    for (const item of order.itemsDetails || []) lines.push({ ...item, cafeId: cafeIdFromRecord, cafeName: record.cafeName });
  }
  return summarizeProductDiscountLines(lines);
}
