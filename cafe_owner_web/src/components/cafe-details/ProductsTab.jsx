import { useState, useMemo } from 'react';
import {
  sectionBoxStyle,
  tableSearchInputStyle,
  filterToggleBoxStyle,
  filterToggleBtnStyle,
  sortSelectStyle,
  tableStyle,
  thRowStyle,
  thStyle,
  trStyle,
  tdStyle,
  productThumbPlaceholderStyle,
  badgeCafeStyle,
  activeBadgeStyle,
  suspendedBadgeStyle,
  vipBadgeStyle,
  backBtnStyle,
  formatEGP,
  exportRowsToCsv
} from './styles.js';

export default function ProductsTab({ cafe, products = [], activeContract, productDiscounts }) {
  const [search, setSearch] = useState('');
  const [catFilter, setCatFilter] = useState('ALL');
  const [availFilter, setAvailFilter] = useState('ALL');
  const [sortBy, setSortBy] = useState('UNITS_DESC');

  const commissionRateRatio = Number(activeContract?.commissionBps ?? 0) / 10000;

  // Index by productId AND product name so legacyId / hashed id / nameAr all match
  const discountMap = useMemo(() => {
    const map = new Map();
    for (const row of productDiscounts?.products || []) {
      if (row.productId) map.set(String(row.productId).trim(), row);
      if (row.name) map.set(String(row.name).trim(), row);
    }
    return map;
  }, [productDiscounts]);

  const categories = useMemo(() => {
    const cats = new Set(products.map((p) => p.category).filter(Boolean));
    return ['ALL', ...Array.from(cats)];
  }, [products]);

  const filteredProducts = useMemo(() => {
    const q = search.toLowerCase().trim();
    const list = products.filter((p) => {
      const matchCat = catFilter === 'ALL' || p.category === catFilter;
      const matchAvail =
        availFilter === 'ALL' ||
        (availFilter === 'AVAILABLE' && p.isAvailable) ||
        (availFilter === 'UNAVAILABLE' && !p.isAvailable);
      const matchSearch =
        !q ||
        p.nameAr?.toLowerCase().includes(q) ||
        p.nameEn?.toLowerCase().includes(q) ||
        p.category?.toLowerCase().includes(q);
      return matchCat && matchAvail && matchSearch;
    });

    return [...list].sort((a, b) => {
      if (sortBy === 'REV_DESC') return Number(b.totalRevenue || 0) - Number(a.totalRevenue || 0);
      if (sortBy === 'PRICE_DESC') return Number(b.currentPrice ?? b.price ?? 0) - Number(a.currentPrice ?? a.price ?? 0);
      if (sortBy === 'PRICE_ASC') return Number(a.currentPrice ?? a.price ?? 0) - Number(b.currentPrice ?? b.price ?? 0);
      return Number(b.unitsSold || 0) - Number(a.unitsSold || 0);
    });
  }, [products, catFilter, availFilter, search, sortBy]);

  const totals = useMemo(() => {
    return filteredProducts.reduce(
      (acc, p) => {
        const rev = Number(p.totalRevenue || 0);
        acc.units += Number(p.unitsSold || 0);
        acc.revenue += rev;
        acc.platformCommission += rev * commissionRateRatio;
        return acc;
      },
      { units: 0, revenue: 0, platformCommission: 0 }
    );
  }, [filteredProducts, commissionRateRatio]);

  function handleExport() {
    exportRowsToCsv(
      `${cafe.id}_products.csv`,
      ['الصنف', 'الاسم بالإنجليزية', 'التصنيف', 'السعر الأصلي', 'السعر الحالي', 'الخصم', 'الأحجام والإضافات', 'الحالة', 'الأكواب المباعة', 'إجمالي الإيراد', 'حصة عمولة المنصة'],
      filteredProducts.map((p) => {
        const sizesText = (p.sizes || []).map((s) => `${s.name}:${s.price}`).join(' | ');
        const extrasText = (p.extras || []).map((e) => `${e.name}+${e.extraPrice}`).join(' | ');
        return [
          p.nameAr,
          p.nameEn || '',
          p.category,
          p.originalPrice ?? p.price,
          p.currentPrice ?? p.price,
          p.hasDiscount ? `${p.discountBadge} (${p.discountSource})` : 'لا يوجد',
          [sizesText, extrasText].filter(Boolean).join(' / ') || '—',
          p.isAvailable ? 'متاح' : 'غير متوفر',
          p.unitsSold || 0,
          p.totalRevenue || 0,
          ((Number(p.totalRevenue || 0)) * commissionRateRatio).toFixed(2)
        ];
      })
    );
  }

  return (
    <div style={sectionBoxStyle}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12, marginBottom: 14 }}>
        <div style={{ minWidth: 0 }}>
          <h3 style={{ margin: 0, fontSize: 16, color: '#251710', fontWeight: 800 }}>
            📋 قائمة الأصناف والمنتجات المعروضة في التطبيق ({products.length} صنف) — للعرض فقط
          </h3>
          <p style={{ margin: '3px 0 0', fontSize: 12, color: '#7c6858' }}>
            عرض الأسعار الحالية (قبل وبعد الخصم)، الأحجام والإضافات المسجلة، والمبيعات وحصة المنصة لكل صنف.
          </p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <input
            type="text"
            placeholder="🔍 ابحث باسم الصنف..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            style={tableSearchInputStyle}
          />
          <select value={availFilter} onChange={(e) => setAvailFilter(e.target.value)} style={sortSelectStyle}>
            <option value="ALL">كل الحالات</option>
            <option value="AVAILABLE">متاح للطلب</option>
            <option value="UNAVAILABLE">غير متوفر</option>
          </select>
          <select value={sortBy} onChange={(e) => setSortBy(e.target.value)} style={sortSelectStyle}>
            <option value="UNITS_DESC">الأكثر مبيعاً</option>
            <option value="REV_DESC">الأعلى إيراداً</option>
            <option value="PRICE_DESC">السعر: الأعلى</option>
            <option value="PRICE_ASC">السعر: الأقل</option>
          </select>
          <button onClick={handleExport} style={backBtnStyle}>⬇ تصدير CSV</button>
        </div>
      </div>

      <div style={{ ...filterToggleBoxStyle, marginBottom: 14, maxWidth: '100%' }}>
        {categories.map((cat) => (
          <button
            key={cat}
            onClick={() => setCatFilter(cat)}
            style={filterToggleBtnStyle(catFilter === cat)}
          >
            {cat === 'ALL' ? 'جميع الأصناف' : cat}
          </button>
        ))}
      </div>

      <div style={{ overflowX: 'auto', width: '100%', WebkitOverflowScrolling: 'touch' }}>
        <table style={{ ...tableStyle, minWidth: 720 }}>
          <thead>
            <tr style={thRowStyle}>
              <th style={thStyle}>الصنف</th>
              <th style={thStyle}>التصنيف</th>
              <th style={thStyle}>السعر الحالي</th>
              <th style={thStyle}>الأحجام والإضافات</th>
              <th style={thStyle}>الحالة</th>
              <th style={thStyle}>المبيعات والخصومات</th>
              <th style={thStyle}>الإيراد وعمولة المنصة ({(commissionRateRatio * 100).toFixed(1).replace(/\.0$/, '')}%)</th>
            </tr>
          </thead>
          <tbody>
            {filteredProducts.length === 0 ? (
              <tr>
                <td colSpan={7} style={{ textAlign: 'center', padding: '36px 0', color: '#8c7b6d' }}>
                  لا توجد أصناف مطابقة لبحثك في هذا الكافيه.
                </td>
              </tr>
            ) : (
              filteredProducts.map((prod) => {
                const rev = Number(prod.totalRevenue || 0);
                const disc =
                  discountMap.get(String(prod.id).trim()) ||
                  (prod.legacyId ? discountMap.get(String(prod.legacyId).trim()) : null) ||
                  discountMap.get(String(prod.nameAr || '').trim());
                const hasRange = prod.variantsCount > 0 && prod.minPrice !== null && prod.maxPrice !== null && prod.minPrice !== prod.maxPrice;
                const estCommission = rev * commissionRateRatio;
                const sizes = prod.sizes || [];
                const extras = prod.extras || [];
                const milkOptions = prod.milkOptions || [];
                const sugarOptions = prod.sugarOptions || [];
                const hasAnyAddons = sizes.length > 0 || extras.length > 0 || milkOptions.length > 0 || sugarOptions.length > 0;

                return (
                  <tr key={prod.id} style={trStyle}>
                    <td style={tdStyle}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
                        {prod.imageUrl ? (
                          <img
                            src={prod.imageUrl}
                            alt={prod.nameAr}
                            style={{ width: 36, height: 36, borderRadius: 8, objectFit: 'cover', border: '1px solid #ebdcd0', flexShrink: 0 }}
                          />
                        ) : (
                          <div style={productThumbPlaceholderStyle}>☕</div>
                        )}
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontWeight: 800, fontSize: 12.5, color: '#251710' }}>{prod.nameAr}</div>
                          {prod.nameEn && (
                            <div dir="ltr" style={{ fontSize: 10.5, color: '#8c7b6d', textAlign: 'right' }}>
                              {prod.nameEn}
                            </div>
                          )}
                        </div>
                      </div>
                    </td>

                    <td style={tdStyle}>
                      <span style={badgeCafeStyle}>{prod.category}</span>
                    </td>

                    <td style={tdStyle}>
                      {prod.hasDiscount ? (
                        <div style={{ display: 'grid', gap: 2 }}>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 5, flexWrap: 'wrap' }}>
                            <strong style={{ fontSize: 13, color: '#15803d' }}>
                              {formatEGP(prod.currentPrice)} ج.م
                            </strong>
                            <span style={vipBadgeStyle}>{prod.discountBadge}</span>
                          </div>
                          <div style={{ fontSize: 10.5, color: '#8c7b6d', textDecoration: 'line-through' }}>
                            كان {formatEGP(prod.originalPrice)} ج.م
                          </div>
                          {prod.discountSource && (
                            <div style={{ fontSize: 10, color: '#b96d3c', fontWeight: 700 }}>{prod.discountSource}</div>
                          )}
                        </div>
                      ) : (
                        <strong style={{ fontSize: 12.5, color: '#251710', whiteSpace: 'nowrap' }}>
                          {hasRange ? `${formatEGP(prod.minPrice)} - ${formatEGP(prod.maxPrice)} ج.م` : `${formatEGP(prod.currentPrice ?? prod.price)} ج.م`}
                        </strong>
                      )}
                    </td>

                    <td style={{ ...tdStyle, maxWidth: 210 }}>
                      {!hasAnyAddons ? (
                        <span style={{ fontSize: 11, color: '#8c7b6d' }}>سعر موحد بدون إضافات</span>
                      ) : (
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                          {sizes.map((s) => (
                            <span key={s.id || s.name} style={badgeCafeStyle}>
                              {s.name}: {formatEGP(s.price)} ج.م
                            </span>
                          ))}
                          {extras.map((ex) => (
                            <span key={ex.id || ex.name} style={{ ...vipBadgeStyle, fontWeight: 700 }}>
                              +{ex.name} ({Number(ex.extraPrice || 0) > 0 ? `+${formatEGP(ex.extraPrice)} ج.م` : 'مجاني'})
                            </span>
                          ))}
                          {milkOptions.length > 0 && (
                            <span style={{ ...activeBadgeStyle, fontWeight: 700 }}>
                              حليب ({milkOptions.length})
                            </span>
                          )}
                          {sugarOptions.length > 0 && (
                            <span style={{ background: '#f5efe8', color: '#7c6858', padding: '2px 7px', borderRadius: 6, fontSize: 10.5, fontWeight: 700 }}>
                              سكر ({sugarOptions.length})
                            </span>
                          )}
                        </div>
                      )}
                    </td>

                    <td style={tdStyle}>
                      {prod.isAvailable ? (
                        <span style={activeBadgeStyle}>🟢 متاح</span>
                      ) : (
                        <span style={suspendedBadgeStyle}>🔴 غير متوفر</span>
                      )}
                    </td>

                    <td style={tdStyle}>
                      <div style={{ fontWeight: 800, color: '#b96d3c', fontSize: 12.5 }}>
                        {prod.unitsSold || 0} كوب
                      </div>
                      {disc && disc.discountAmount > 0 && (
                        <div style={{ color: '#dc2626', fontWeight: 700, fontSize: 10.5, marginTop: 2 }}>
                          خصم طلبات: -{formatEGP(disc.discountAmount)} ج.م ({disc.discountedUnits} كوب)
                        </div>
                      )}
                    </td>

                    <td style={tdStyle}>
                      <div style={{ fontWeight: 800, color: '#15803d', fontSize: 12.5 }}>
                        {formatEGP(rev)} ج.م
                      </div>
                      <div style={{ fontSize: 10.5, color: '#7c6858', marginTop: 2 }}>
                        عمولة المنصة: <strong>{formatEGP(estCommission)} ج.م</strong>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
          {filteredProducts.length > 0 && (
            <tfoot>
              <tr style={{ background: '#faf7f4', borderTop: '2px solid #ede3da', fontWeight: 800 }}>
                <td colSpan={5} style={tdStyle}>الإجمالي ({filteredProducts.length} صنف)</td>
                <td style={tdStyle}><span style={{ color: '#b96d3c' }}>{totals.units} كوب</span></td>
                <td style={tdStyle}>
                  <span style={{ color: '#15803d' }}>{formatEGP(totals.revenue)} ج.م</span>
                  <div style={{ fontSize: 10.5, color: '#251710' }}>عمولة: {formatEGP(totals.platformCommission)} ج.م</div>
                </td>
              </tr>
            </tfoot>
          )}
        </table>
      </div>
    </div>
  );
}
