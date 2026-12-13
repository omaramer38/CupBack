/**
 * Pure RBAC route resolution and permission-scoped staff dashboard loaders.
 */

export function resolveCafeRoutePermission(subPath, method, requiresCafeOwnerAuthentication) {
  if (subPath === 'reports/sales' || subPath === 'discount-analytics') return { key: 'reports' };
  if (subPath === 'finance' || subPath.startsWith('finance/')) return { key: 'payroll' };
  if (subPath === 'orders') return { key: 'orders' };
  if (subPath === 'customers' || subPath.startsWith('customers/') || subPath === 'stamps') return { key: 'customers' };
  if (/^menu\/[^/]+\/stock$/.test(subPath) || (subPath === 'menu' && method === 'PATCH') || subPath === 'menu/restock-all') {
    return { key: 'stock' };
  }
  if (method !== 'GET' && (subPath === 'menu' || /^menu\/[^/]+$/.test(subPath))) return { key: 'menu' };
  if (subPath === 'offers/validate' && method === 'POST') return null;
  if (subPath === 'offers' || subPath.startsWith('offers/') || subPath === 'loyalty-programs' || subPath.startsWith('loyalty-programs/')) {
    return { key: 'customers' };
  }
  if ((subPath === 'staff' || /^staff\/[^/]+\/activity$/.test(subPath)) && method === 'GET') return {};
  if (subPath === 'staff' || subPath.startsWith('staff/') || subPath === 'status' || subPath === 'branding' || subPath.startsWith('branding/')) {
    return { ownerOnly: true };
  }
  if (subPath === 'reviews' && method === 'GET') return {};
  if (/^reviews\/[^/]+\/report$/.test(subPath) && method === 'POST') return null;
  if (subPath.startsWith('reviews/')) return { ownerOnly: true };
  if (method === 'GET' && !['', 'menu', 'public-reviews', 'public-offers'].includes(subPath)) return { ownerOnly: true };
  if (requiresCafeOwnerAuthentication(subPath, method)) return { ownerOnly: true };
  return null;
}

export function canAccessCafeReviews(permCtx) {
  if (!permCtx) return false;
  if (permCtx.role !== 'cafe_staff' && permCtx.role !== 'barista') return true;
  return permCtx.roleKey === 'cafe_manager' || (permCtx.permissions || []).includes('customers');
}

const ALLOWED_ORDER_STATUSES = new Set(['new', 'preparing', 'ready', 'done', 'rejected']);

export async function loadCafeOrdersFromPostgres(
  prisma,
  cafeId,
  { limit = 200, offset = 0, status = '', period = '', search = '' } = {},
) {
  const safeLimit = Math.min(200, Math.max(1, Number.parseInt(limit, 10) || 50));
  const safeOffset = Math.max(0, Number.parseInt(offset, 10) || 0);
  const whereClauses = ['o."cafeId" = $1'];
  const params = [cafeId];

  const cleanStatus = String(status || '').trim().toLowerCase();
  if (cleanStatus && cleanStatus !== 'all' && ALLOWED_ORDER_STATUSES.has(cleanStatus)) {
    params.push(cleanStatus);
    whereClauses.push(`o.status = $${params.length}`);
  }

  const cleanPeriod = String(period || '').trim().toLowerCase();
  if (cleanPeriod === 'today') {
    whereClauses.push(`o."createdAt" >= DATE_TRUNC('day', NOW() AT TIME ZONE 'Africa/Cairo') AT TIME ZONE 'Africa/Cairo'`);
  } else if (cleanPeriod === 'week') {
    whereClauses.push(`o."createdAt" >= NOW() - INTERVAL '7 days'`);
  } else if (cleanPeriod === 'month') {
    whereClauses.push(`o."createdAt" >= NOW() - INTERVAL '30 days'`);
  }

  const cleanSearch = String(search || '').trim();
  if (cleanSearch) {
    params.push(`%${cleanSearch}%`);
    const idx = params.length;
    whereClauses.push(`(o.id ILIKE $${idx} OR o."customerName" ILIKE $${idx} OR o."customerPhone" ILIKE $${idx})`);
  }

  const whereSql = whereClauses.join(' AND ');
  const limitParam = params.length + 1;
  const offsetParam = params.length + 2;

  // P4 Performance: read lean summary + order_items aggregate instead of joining runtime_records JSONB blobs
  const [orderRows, orderCounts, newOrderCounts] = await Promise.all([
    prisma.$queryRawUnsafe(
      `SELECT o.id, o."cafeId", o."customerName", o."customerPhone", o."customerNotes", o.total,
              o.subtotal, o.discount, o."orderType", o."paymentMethod",
              o.fulfilment_type AS "fulfilmentType", o.payment_type AS "paymentType", o.self_collect AS "selfCollect",
              o.commission_bps AS "commissionBps",
              o.rejected_by_user_id AS "rejectedByUserId", o.rejected_by_role AS "rejectedByRole",
              o.rejected_at AS "rejectedAt", o.rejection_reason AS "rejectionReason",
              o.handed_over_by_user_id AS "handedOverByUserId", o.handed_over_at AS "handedOverAt",
              o.customer_phone_updated_by_user_id AS "customerPhoneUpdatedByUserId",
              o.customer_phone_updated_by_role AS "customerPhoneUpdatedByRole",
              o.customer_phone_updated_at AS "customerPhoneUpdatedAt",
              o.status, o."createdAt",
              oi.items_summary AS "itemsSummary"
       FROM orders o
       LEFT JOIN LATERAL (
         SELECT STRING_AGG(
           item.name || ' × ' || item.quantity || COALESCE(' (' || NULLIF(item."selectedSize", '') || ')', ''),
           '، '
         ) AS items_summary
         FROM order_items item
         WHERE item."orderId" = o.id
       ) oi ON TRUE
       WHERE ${whereSql}
       ORDER BY o."createdAt" DESC, o.id DESC
       LIMIT $${limitParam} OFFSET $${offsetParam}`,
      ...params,
      safeLimit,
      safeOffset,
    ),
    prisma.$queryRawUnsafe(`SELECT COUNT(*)::int AS total FROM orders o WHERE ${whereSql}`, ...params),
    prisma.$queryRawUnsafe(
      `SELECT COUNT(*)::int AS "newCount" FROM orders WHERE "cafeId" = $1 AND status = $2`,
      cafeId,
      'new',
    ),
  ]);

  const stateLabelsAr = {
    new: 'طلب جديد',
    preparing: 'قيد التحضير',
    ready: 'جاهز للاستلام',
    done: 'مكتمل',
    rejected: 'مرفوض',
  };

  const orders = orderRows.map((row) => ({
    id: row.id,
    cafeId: row.cafeId,
    customerName: row.customerName,
    customer: row.customerName,
    customerPhone: row.customerPhone,
    customerNotes: row.customerNotes,
    items: row.itemsSummary || '',
    amount: Number(row.total || 0),
    total: `${Number(row.total || 0).toFixed(0)} ج.م`,
    subtotal: Number(row.subtotal || 0),
    discount: Number(row.discount || 0),
    orderType: row.orderType,
    paymentMethod: row.paymentMethod,
    fulfilmentType: row.fulfilmentType || (row.orderType === 'delivery' ? 'delivery' : 'in_cafe'),
    paymentType: row.paymentType || 'cash',
    selfCollect: row.selfCollect !== undefined ? Boolean(row.selfCollect) : row.orderType !== 'delivery',
    commissionBps: row.commissionBps !== undefined && row.commissionBps !== null ? Number(row.commissionBps) : 800,
    rejectedByUserId: row.rejectedByUserId || null,
    rejectedByRole: row.rejectedByRole || null,
    rejectedAt: row.rejectedAt || null,
    rejectionReason: row.rejectionReason || null,
    handedOverByUserId: row.handedOverByUserId || null,
    handedOverAt: row.handedOverAt || null,
    customerPhoneUpdatedByUserId: row.customerPhoneUpdatedByUserId || null,
    customerPhoneUpdatedByRole: row.customerPhoneUpdatedByRole || null,
    customerPhoneUpdatedAt: row.customerPhoneUpdatedAt || null,
    state: row.status,
    status: stateLabelsAr[row.status] || row.status,
    createdAt: row.createdAt,
  }));

  return {
    orders,
    totalCount: Number(orderCounts[0]?.total || 0),
    newOrdersCount: Number(newOrderCounts[0]?.newCount ?? orders.filter((o) => o.state === 'new').length),
  };
}

export async function loadStaffScopedDashboardData({
  prisma,
  cafe,
  cafeId,
  permissions = [],
  storageDriver = 'postgres',
  readNormalizedCatalog,
  listCafeOffersWithStats,
  listCafeLoyaltyProgramsWithStats,
  getCafeCustomersPage,
}) {
  const permSet = new Set(permissions || []);
  const data = {
    id: cafe.id,
    name: cafe.name,
    nameEn: cafe.nameEn,
    ownerName: cafe.ownerName,
    status: cafe.status,
  };

  const wantsMenu = permSet.has('menu') || permSet.has('stock');
  const wantsOrders = permSet.has('orders');
  const wantsCustomers = permSet.has('customers');

  if (storageDriver !== 'postgres') {
    if (wantsMenu) data.menu = cafe.menu || [];
    if (wantsOrders) {
      const allOrders = cafe.orders || [];
      data.orders = allOrders.slice(0, 100);
      data.ordersTotalCount = allOrders.length;
      data.newOrdersCount = allOrders.filter((o) => (o?.state || 'new') === 'new').length;
    }
    if (wantsCustomers) {
      const allCustomers = cafe.customers || [];
      data.offers = cafe.offers || [];
      data.loyaltyPrograms = cafe.loyaltyPrograms || [];
      data.customers = allCustomers.slice(0, 25);
      data.customersTotalCount = allCustomers.length;
    }
    return data;
  }

  const [catalogMap, ordersPage, offers, loyaltyPrograms, custPage] = await Promise.all([
    wantsMenu ? readNormalizedCatalog(prisma, [cafeId]) : Promise.resolve(null),
    wantsOrders ? loadCafeOrdersFromPostgres(prisma, cafeId, { limit: 100, offset: 0 }) : Promise.resolve(null),
    wantsCustomers ? listCafeOffersWithStats(prisma, cafeId, { includeInactive: true }) : Promise.resolve(null),
    wantsCustomers ? listCafeLoyaltyProgramsWithStats(prisma, cafeId) : Promise.resolve(null),
    wantsCustomers
      ? getCafeCustomersPage(prisma, cafeId, {
        page: 1, pageSize: 25, offset: 0, segment: 'all', sortBy: 'spent', search: '',
      })
      : Promise.resolve(null),
  ]);

  if (wantsMenu) data.menu = catalogMap?.get(cafeId) || [];
  if (wantsOrders && ordersPage) {
    data.orders = ordersPage.orders;
    data.ordersTotalCount = ordersPage.totalCount;
    data.newOrdersCount = Number(ordersPage.newOrdersCount || 0);
  }
  if (wantsCustomers) {
    data.offers = offers || [];
    data.loyaltyPrograms = loyaltyPrograms || [];
    if (custPage) {
      data.customers = custPage.items;
      data.customersTotalCount = custPage.summary.totalCount;
      data.customersSummary = custPage.summary;
      data.customersPagination = custPage.pagination;
    }
  }

  return data;
}
