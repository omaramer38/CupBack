import {
  sectionBoxStyle,
  filterToggleBoxStyle,
  filterToggleBtnStyle,
  sortSelectStyle,
  tableStyle,
  thRowStyle,
  thStyle,
  trStyle,
  tdStyle,
  activeBadgeStyle,
  suspendedBadgeStyle,
} from '../cafe-details/styles.js';

const searchInputStyle = {
  padding: '7px 12px',
  borderRadius: 10,
  border: '1px solid #e2d5c8',
  background: '#faf7f4',
  fontSize: 12.5,
  width: 220,
  outline: 'none',
  fontFamily: 'Cairo, sans-serif',
};
const clearSearchBtnStyle = {
  position: 'absolute',
  left: 8,
  top: 8,
  border: 0,
  background: 'none',
  cursor: 'pointer',
  color: '#8c7b6d',
  fontSize: 11,
};
const actionBtnStyle = {
  border: '1px solid #e2d5c8',
  borderRadius: 8,
  padding: '5px 10px',
  background: '#fff',
  color: '#251710',
  fontSize: 11.5,
  fontWeight: 700,
  cursor: 'pointer',
  fontFamily: 'Cairo, sans-serif',
  whiteSpace: 'nowrap',
};
const collectQuickBtnStyle = {
  border: '1px solid #bbf7d0',
  borderRadius: 8,
  padding: '5px 10px',
  background: '#f0fdf4',
  color: '#166534',
  fontSize: 11.5,
  fontWeight: 700,
  cursor: 'pointer',
  fontFamily: 'Cairo, sans-serif',
  whiteSpace: 'nowrap',
};
const iconBtnBase = {
  borderRadius: 8,
  width: 28,
  height: 28,
  display: 'grid',
  placeItems: 'center',
  fontSize: 11.5,
  cursor: 'pointer',
};
const suspendIconBtnStyle = {
  ...iconBtnBase,
  border: '1px solid #fecdd3',
  background: '#fff1f2',
  color: '#be123c',
};
const activateIconBtnStyle = {
  ...iconBtnBase,
  border: '1px solid #a7f3d0',
  background: '#ecfdf5',
  color: '#047857',
};
const deleteIconBtnStyle = {
  ...iconBtnBase,
  border: '1px solid #fecaca',
  background: '#fef2f2',
  color: '#dc2626',
};
const paginationBtnStyle = (disabled) => ({
  border: '1px solid #e2d5c8',
  borderRadius: 8,
  padding: '6px 14px',
  background: disabled ? '#f5f0eb' : '#fff',
  color: disabled ? '#b0a396' : '#251710',
  fontSize: 12,
  fontWeight: 700,
  cursor: disabled ? 'not-allowed' : 'pointer',
  fontFamily: 'Cairo, sans-serif',
});

function formatCommission(rate) {
  if (!rate) return '0%';
  const clean = String(rate).replace('%', '').trim();
  const num = parseFloat(clean);
  if (Number.isNaN(num)) return rate;
  return `${Number(num.toFixed(2))}%`;
}

export default function CafesTab({
  cafes = [],
  filteredCafes = [],
  areas = [],
  cafeTotalCount = 0,
  cafePage = 1,
  setCafePage,
  cafePageSize = 25,
  cafeStatusFilter,
  setCafeStatusFilter,
  cafeSearch,
  setCafeSearch,
  cafeAreaFilter,
  setCafeAreaFilter,
  cafeSortBy,
  setCafeSortBy,
  onDeepDive,
  onCollectCafe,
  onReactivateCafe,
  onSuspendCafe,
  onDeleteCafe,
  onToggleCafeVisibility,
}) {
  const totalCount = Math.max(cafeTotalCount || 0, cafes.length);
  const totalPages = Math.max(1, Math.ceil(totalCount / cafePageSize));

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <div style={sectionBoxStyle}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12, marginBottom: 16 }}>
          <div style={filterToggleBoxStyle}>
            <button onClick={() => setCafeStatusFilter('ALL')} style={filterToggleBtnStyle(cafeStatusFilter === 'ALL')}>
              الكل{cafeStatusFilter === 'ALL' ? ` (${totalCount})` : ''}
            </button>
            <button onClick={() => setCafeStatusFilter('ACTIVE')} style={filterToggleBtnStyle(cafeStatusFilter === 'ACTIVE')}>
              النشطة{cafeStatusFilter === 'ACTIVE' ? ` (${totalCount})` : ''}
            </button>
            <button onClick={() => setCafeStatusFilter('SUSPENDED')} style={filterToggleBtnStyle(cafeStatusFilter === 'SUSPENDED')}>
              الموقوفة{cafeStatusFilter === 'SUSPENDED' ? ` (${totalCount})` : ''}
            </button>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <div style={{ position: 'relative' }}>
              <input
                type="text"
                placeholder="ابحث بالاسم، الهاتف، أو المدينة..."
                value={cafeSearch}
                onChange={(e) => setCafeSearch(e.target.value)}
                style={searchInputStyle}
              />
              {cafeSearch && (
                <button onClick={() => setCafeSearch('')} style={clearSearchBtnStyle} title="مسح البحث">
                  ✕
                </button>
              )}
            </div>

            {areas.length > 0 && (
              <select value={cafeAreaFilter} onChange={(e) => setCafeAreaFilter(e.target.value)} style={sortSelectStyle}>
                <option value="ALL">جميع المناطق ({areas.length})</option>
                {areas.map((a) => (
                  <option key={a.id} value={a.id}>{a.cityNameAr} - {a.nameAr}</option>
                ))}
              </select>
            )}

            <select value={cafeSortBy} onChange={(e) => setCafeSortBy(e.target.value)} style={sortSelectStyle}>
              <option value="sales">الأعلى مبيعاً (GMV)</option>
              <option value="revenue">الأعلى عمولات للمنصة</option>
              <option value="products">الأكثر منتجات</option>
            </select>
          </div>
        </div>

        <div style={{ width: '100%', overflowX: 'auto' }}>
          <table style={tableStyle}>
            <thead>
              <tr style={thRowStyle}>
                <th style={{ ...thStyle, width: '25%' }}>الكافيه</th>
                <th style={{ ...thStyle, width: '10%' }}>الحالة</th>
                <th style={{ ...thStyle, width: '19%' }}>العقد</th>
                <th style={{ ...thStyle, width: '14%' }}>النشاط</th>
                <th style={{ ...thStyle, width: '18%' }}>المالية والمبيعات</th>
                <th style={{ ...thStyle, width: '14%', textAlign: 'center' }}>الإجراءات</th>
              </tr>
            </thead>
            <tbody>
              {filteredCafes.length === 0 ? (
                <tr>
                  <td colSpan={6} style={{ textAlign: 'center', padding: '40px 0', color: '#8c7b6d', fontSize: 13 }}>
                    لا توجد كافيهات مطابقة للبحث أو الفلتر المحدد.
                  </td>
                </tr>
              ) : (
                filteredCafes.map((cafe) => {
                  const outstanding = Number(cafe.outstandingBalance || 0);
                  const revenue = Number(cafe.platformRevenue || 0);
                  const totalSales = Number(cafe.totalSales || 0);
                  const ordersCount = Number(cafe.ordersCount || 0);
                  const aov = Number(cafe.aov || 0);
                  const rejectionRate = Number(cafe.rejectionRate || 0);

                  return (
                    <tr
                      key={cafe.id}
                      style={{ ...trStyle, cursor: 'pointer' }}
                      className="admin-table-row"
                      onClick={() => onDeepDive(cafe.id)}
                      title={`عرض تفاصيل "${cafe.nameAr}"`}
                    >
                      <td style={tdStyle}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                          <div style={{
                            width: 34,
                            height: 34,
                            borderRadius: 10,
                            background: cafe.brandColor || '#b96d3c',
                            color: '#fff',
                            display: 'grid',
                            placeItems: 'center',
                            fontWeight: 800,
                            fontSize: 14,
                            flexShrink: 0,
                          }}>
                            ☕
                          </div>
                          <div style={{ minWidth: 0 }}>
                            <div style={{ fontWeight: 800, fontSize: 13.5, color: '#251710', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                              {cafe.nameAr}
                            </div>
                            <div style={{ fontSize: 11, color: '#8c7b6d', marginTop: 1, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                              {cafe.location || cafe.nameEn || '—'}
                            </div>
                            <div style={{ fontSize: 10.5, color: cafe.reviewsCount ? '#8a5a32' : '#9c8c7e', marginTop: 2, fontWeight: 700 }}>
                              {cafe.reviewsCount
                                ? `⭐ ${Number(cafe.rating).toFixed(1)} (${cafe.reviewsCount})`
                                : 'بدون تقييمات'}
                            </div>
                          </div>
                        </div>
                      </td>

                      <td style={tdStyle}>
                        <div style={{ display: 'grid', gap: 4, justifyItems: 'start' }}>
                          {cafe.isSuspended ? (
                            <span style={suspendedBadgeStyle}>موقوف</span>
                          ) : (
                            <span style={activeBadgeStyle}>نشط</span>
                          )}
                          {(cafe.isListed === false || cafe.isTest) && (
                            <span style={{
                              fontSize: 10,
                              fontWeight: 800,
                              padding: '1px 6px',
                              borderRadius: 6,
                              background: '#fef3c7',
                              color: '#92400e',
                              border: '1px solid #fcd34d',
                            }}>
                              {cafe.isTest ? 'تجريبي (مخفي)' : 'مخفي من الدليل'}
                            </span>
                          )}
                        </div>
                      </td>

                      <td style={tdStyle}>
                        {cafe.contract ? (
                          <div>
                            <div style={{ fontSize: 12.5, fontWeight: 800, color: '#251710' }}>
                              {cafe.contract.monthlyFee?.toLocaleString()} ج.م <span style={{ fontSize: 10.5, fontWeight: 500, color: '#7c6858' }}>/ شهر</span>
                            </div>
                            <div style={{ fontSize: 11, color: '#8a5a32', marginTop: 2, fontWeight: 600 }}>
                              {formatCommission(cafe.contract.commissionRate)} + {cafe.contract.fixedFeePerOrder} ج.م/طلب
                            </div>
                          </div>
                        ) : (
                          <span style={{ color: '#9c8c7e', fontSize: 11 }}>بدون عقد</span>
                        )}
                      </td>

                      <td style={tdStyle}>
                        <div style={{ fontSize: 12.5, color: '#251710', fontWeight: 700 }}>
                          {cafe.productsCount} <span style={{ fontSize: 11, fontWeight: 500, color: '#7c6858' }}>صنف</span>
                        </div>
                        <div style={{ fontSize: 11, color: '#7c6858', marginTop: 2 }}>
                          {cafe.customersCount} عميل · <strong style={{ color: ordersCount > 0 ? '#b96d3c' : '#7c6858' }}>{ordersCount} طلب</strong>
                        </div>
                      </td>

                      <td style={tdStyle}>
                        {outstanding > 0 ? (
                          <span style={{
                            display: 'inline-block',
                            fontSize: 11.5,
                            fontWeight: 800,
                            color: '#b91c1c',
                            background: '#fef2f2',
                            border: '1px solid #fecaca',
                            padding: '2px 8px',
                            borderRadius: 6,
                          }}>
                            متبقي فواتير: {outstanding.toLocaleString()} ج.م
                          </span>
                        ) : (
                          <span style={{
                            display: 'inline-block',
                            fontSize: 11,
                            fontWeight: 800,
                            color: '#166534',
                            background: '#f0fdf4',
                            border: '1px solid #bbf7d0',
                            padding: '2px 8px',
                            borderRadius: 6,
                          }}>
                            مسدد بالكامل ✓
                          </span>
                        )}
                        <div style={{ fontSize: 11, color: '#5a4638', marginTop: 4, fontWeight: 600 }}>
                          مبيعات: {totalSales.toLocaleString()} ج.م · عمولات: {revenue.toLocaleString()} ج.م
                        </div>
                        {(aov > 0 || rejectionRate > 0) && (
                          <div style={{ fontSize: 10.5, color: '#8c7662', marginTop: 2 }}>
                            {aov > 0 && <span>متوسط الطلب: {aov.toLocaleString()} ج.م</span>}
                            {rejectionRate > 0 && (
                              <span style={{ color: rejectionRate >= 15 ? '#dc2626' : '#b45309', fontWeight: 700 }}>
                                {aov > 0 ? ' · ' : ''}رفض {rejectionRate}%
                              </span>
                            )}
                          </div>
                        )}
                      </td>

                      <td style={{ ...tdStyle, textAlign: 'center' }}>
                        <div style={{ display: 'inline-flex', gap: 5, alignItems: 'center', justifyContent: 'center' }}>
                          <button
                            onClick={(e) => { e.stopPropagation(); onDeepDive(cafe.id); }}
                            style={actionBtnStyle}
                            title="عرض تفاصيل الكافيه"
                          >
                            تفاصيل
                          </button>
                          <button
                            onClick={(e) => { e.stopPropagation(); onCollectCafe(cafe); }}
                            style={collectQuickBtnStyle}
                            title="تسجيل تحصيل إيجار أو فاتورة"
                          >
                            تحصيل
                          </button>
                          {cafe.isSuspended ? (
                            <button
                              onClick={(e) => { e.stopPropagation(); onReactivateCafe(cafe); }}
                              style={activateIconBtnStyle}
                              title="إعادة تنشيط الكافيه"
                            >
                              ▶
                            </button>
                          ) : (
                            <button
                              onClick={(e) => { e.stopPropagation(); onSuspendCafe(cafe); }}
                              style={suspendIconBtnStyle}
                              title="إيقاف مؤقت"
                            >
                              ⏸
                            </button>
                          )}
                          {onToggleCafeVisibility && (
                            <button
                              onClick={(e) => { e.stopPropagation(); onToggleCafeVisibility(cafe); }}
                              style={cafe.isListed === false ? activateIconBtnStyle : actionBtnStyle}
                              title={cafe.isListed === false ? 'إظهار في دليل التطبيق للعملاء' : 'إخفاء من دليل التطبيق للعملاء'}
                            >
                              {cafe.isListed === false ? '👁' : '🙈'}
                            </button>
                          )}
                          <button
                            onClick={(e) => { e.stopPropagation(); onDeleteCafe(cafe); }}
                            style={deleteIconBtnStyle}
                            title="حذف الكافيه نهائياً"
                          >
                            🗑
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {totalCount > 0 && setCafePage && (
          <div style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: 10,
            marginTop: 14,
            paddingTop: 12,
            borderTop: '1px solid #f0e6dc',
          }}>
            <span style={{ fontSize: 12, color: '#7c6858', fontWeight: 600 }}>
              عرض {filteredCafes.length} من أصل {totalCount} كافيه (صفحة {cafePage} من {totalPages})
            </span>
            {totalPages > 1 && (
              <div style={{ display: 'flex', gap: 8 }}>
                <button
                  type="button"
                  disabled={cafePage <= 1}
                  onClick={() => setCafePage((p) => Math.max(1, p - 1))}
                  style={paginationBtnStyle(cafePage <= 1)}
                >
                  السابق
                </button>
                <button
                  type="button"
                  disabled={cafePage >= totalPages}
                  onClick={() => setCafePage((p) => Math.min(totalPages, p + 1))}
                  style={paginationBtnStyle(cafePage >= totalPages)}
                >
                  التالي
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
