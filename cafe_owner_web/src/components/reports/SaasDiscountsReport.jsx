import { useEffect, useState, useMemo } from 'react';
import { getPlatformProductDiscountAnalytics } from '../../utils/api.js';
import {
  kpiGridStyle,
  kpiCardStyle,
  kpiLabelStyle,
  sectionBoxStyle,
  tableSearchInputStyle,
  tableStyle,
  thRowStyle,
  thStyle,
  trStyle,
  tdStyle,
  badgeCafeStyle,
  backBtnStyle,
  formatEGP,
  exportRowsToCsv
} from '../cafe-details/styles.js';

export default function SaasDiscountsReport({ cafeId = 'ALL' }) {
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');

  useEffect(() => {
    let active = true;
    setError('');
    getPlatformProductDiscountAnalytics()
      .then((res) => {
        if (active) setResult(res.data);
      })
      .catch((err) => {
        if (active) setError(err.message || 'تعذر تحميل تقرير الخصومات');
      });
    return () => {
      active = false;
    };
  }, []);

  const filteredProducts = useMemo(() => {
    const rows = result?.products || [];
    const q = search.toLowerCase().trim();
    return rows.filter((r) => {
      if (cafeId !== 'ALL' && r.cafeId && r.cafeId !== cafeId) return false;
      if (!q) return true;
      return (
        String(r.name || '').toLowerCase().includes(q) ||
        String(r.cafeName || '').toLowerCase().includes(q)
      );
    });
  }, [result, cafeId, search]);

  const summary = useMemo(() => {
    return filteredProducts.reduce(
      (acc, r) => {
        acc.discountedUnits += Number(r.discountedUnits || 0);
        acc.fullPriceUnits += Number(r.fullPriceUnits || 0);
        acc.discountAmount += Number(r.discountAmount || 0);
        acc.netSales += Number(r.netSales || 0);
        return acc;
      },
      { discountedUnits: 0, fullPriceUnits: 0, discountAmount: 0, netSales: 0 }
    );
  }, [filteredProducts]);

  function handleExport() {
    exportRowsToCsv(
      'cupback_discounts_report.csv',
      ['الكافيه', 'المنتج', 'وحدات بخصم', 'وحدات بسعر كامل', 'السعر قبل الخصم', 'قيمة الخصومات', 'صافي البيع'],
      filteredProducts.map((r) => [
        r.cafeName || r.cafeId || '—',
        r.name,
        r.discountedUnits,
        r.fullPriceUnits,
        r.grossListSales,
        r.discountAmount,
        r.netSales
      ])
    );
  }

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      {error && <div style={{ color: '#dc2626', fontSize: 13 }}>{error}</div>}
      {!result && !error && <div style={{ color: '#7c6858', fontSize: 13 }}>⏳ جارٍ تحميل تقرير الخصومات...</div>}

      {result && (
        <>
          <div style={kpiGridStyle}>
            <div style={kpiCardStyle}>
              <div style={kpiLabelStyle}>وحدات مباعة بخصم</div>
              <div style={{ fontSize: 22, fontWeight: 900, color: '#b96d3c', marginTop: 6 }}>{formatEGP(summary.discountedUnits)}</div>
            </div>
            <div style={kpiCardStyle}>
              <div style={kpiLabelStyle}>وحدات بالسعر الكامل</div>
              <div style={{ fontSize: 22, fontWeight: 900, color: '#251710', marginTop: 6 }}>{formatEGP(summary.fullPriceUnits)}</div>
            </div>
            <div style={kpiCardStyle}>
              <div style={kpiLabelStyle}>إجمالي قيمة الخصومات</div>
              <div style={{ fontSize: 22, fontWeight: 900, color: '#dc2626', marginTop: 6 }}>{formatEGP(summary.discountAmount)} ج.م</div>
            </div>
            <div style={kpiCardStyle}>
              <div style={kpiLabelStyle}>صافي المبيعات بعد الخصم</div>
              <div style={{ fontSize: 22, fontWeight: 900, color: '#166534', marginTop: 6 }}>{formatEGP(summary.netSales)} ج.م</div>
            </div>
          </div>

          <div style={sectionBoxStyle}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginBottom: 14 }}>
              <div>
                <h3 style={{ margin: 0, fontSize: 16, color: '#251710', fontWeight: 800 }}>
                  🏷️ أثر خصومات المنتجات عبر المنصة ({filteredProducts.length})
                </h3>
                <p style={{ margin: '3px 0 0', fontSize: 12, color: '#7c6858' }}>
                  متابعة الأصناف المخفضة وحجم الإقبال عليها في الطلبات المكتملة (بدون بيانات التكلفة الداخلية للكافيهات)
                </p>
              </div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <input
                  type="text"
                  placeholder="🔍 ابحث بالصنف أو الكافيه..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  style={tableSearchInputStyle}
                />
                <button type="button" onClick={handleExport} style={backBtnStyle}>⬇ تصدير CSV</button>
              </div>
            </div>

            <div style={{ overflowX: 'auto', width: '100%' }}>
              <table style={{ ...tableStyle, minWidth: 700 }}>
                <thead>
                  <tr style={thRowStyle}>
                    <th style={thStyle}>الكافيه</th>
                    <th style={thStyle}>المنتج</th>
                    <th style={thStyle}>وحدات بخصم</th>
                    <th style={thStyle}>وحدات كاملة</th>
                    <th style={thStyle}>قبل الخصم</th>
                    <th style={thStyle}>قيمة الخصم</th>
                    <th style={thStyle}>صافي البيع</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredProducts.length === 0 ? (
                    <tr>
                      <td colSpan={7} style={{ textAlign: 'center', padding: '32px 0', color: '#8c7b6d' }}>
                        لا توجد مبيعات مكتملة مطابقة.
                      </td>
                    </tr>
                  ) : (
                    filteredProducts.map((row) => (
                      <tr key={`${row.cafeId || ''}:${row.productId}`} style={trStyle}>
                        <td style={tdStyle}><span style={badgeCafeStyle}>{row.cafeName || row.cafeId || '—'}</span></td>
                        <td style={tdStyle}><strong>{row.name}</strong></td>
                        <td style={tdStyle}><strong style={{ color: '#b96d3c' }}>{row.discountedUnits}</strong></td>
                        <td style={tdStyle}>{row.fullPriceUnits}</td>
                        <td style={tdStyle}>{formatEGP(row.grossListSales)} ج.م</td>
                        <td style={tdStyle}><strong style={{ color: '#dc2626' }}>-{formatEGP(row.discountAmount)} ج.م</strong></td>
                        <td style={tdStyle}><strong style={{ color: '#166534' }}>{formatEGP(row.netSales)} ج.م</strong></td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
