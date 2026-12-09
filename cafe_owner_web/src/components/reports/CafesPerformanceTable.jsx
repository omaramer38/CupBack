import { useState, useMemo } from 'react';
import {
  sectionBoxStyle,
  tableSearchInputStyle,
  sortSelectStyle,
  tableStyle,
  thRowStyle,
  thStyle,
  trStyle,
  tdStyle,
  badgeCafeStyle,
  progressBarContainerStyle,
  progressBarFillStyle,
  formatEGP
} from '../cafe-details/styles.js';

export default function CafesPerformanceTable({ report = [] }) {
  const [search, setSearch] = useState('');
  const [sortBy, setSortBy] = useState('COLLECTED_DESC');

  const filteredRows = useMemo(() => {
    const q = search.toLowerCase().trim();
    const list = report.filter((r) => !q || String(r.cafeName || '').toLowerCase().includes(q));
    return [...list].sort((a, b) => {
      if (sortBy === 'GMV_DESC') return Number(b.grossOrders || 0) - Number(a.grossOrders || 0);
      if (sortBy === 'FEES_DESC') return Number(b.platformOrderFees || 0) - Number(a.platformOrderFees || 0);
      if (sortBy === 'DEBT_DESC') return Number(b.totalOutstanding || 0) - Number(a.totalOutstanding || 0);
      return Number(b.totalCollected || 0) - Number(a.totalCollected || 0);
    });
  }, [report, search, sortBy]);

  return (
    <div style={sectionBoxStyle}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginBottom: 14 }}>
        <div>
          <h3 style={{ margin: 0, fontSize: 16, color: '#251710', fontWeight: 800 }}>
            🏢 الأداء المالي للكافيهات ومساهمتها في أرباح المنصة ({filteredRows.length})
          </h3>
          <p style={{ margin: '3px 0 0', fontSize: 12, color: '#7c6858' }}>
            مقارنة المبيعات والعمولات والمحصل والمديونيات لكل كافيه خلال الفترة المختارة
          </p>
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <input
            type="text"
            placeholder="🔍 ابحث باسم الكافيه..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            style={tableSearchInputStyle}
          />
          <select value={sortBy} onChange={(e) => setSortBy(e.target.value)} style={sortSelectStyle}>
            <option value="COLLECTED_DESC">الأعلى تحصيلاً</option>
            <option value="GMV_DESC">الأعلى مبيعاً (GMV)</option>
            <option value="FEES_DESC">الأعلى عمولة أوردرات</option>
            <option value="DEBT_DESC">الأعلى مديونية</option>
          </select>
        </div>
      </div>

      <div style={{ overflowX: 'auto', width: '100%', WebkitOverflowScrolling: 'touch' }}>
        <table style={{ ...tableStyle, minWidth: 780 }}>
          <thead>
            <tr style={thRowStyle}>
              <th style={thStyle}>الكافيه</th>
              <th style={thStyle}>شروط العقد</th>
              <th style={thStyle}>الطلبات والمبيعات (GMV)</th>
              <th style={thStyle}>عمولة ورسوم الأوردرات</th>
              <th style={thStyle}>المحصل بالخزينة</th>
              <th style={thStyle}>المتبقي (فواتير)</th>
              <th style={thStyle}>كفاءة السداد</th>
            </tr>
          </thead>
          <tbody>
            {filteredRows.length === 0 ? (
              <tr>
                <td colSpan={7} style={{ textAlign: 'center', padding: '32px 0', color: '#8c7b6d' }}>
                  لا توجد بيانات مطابقة للبحث.
                </td>
              </tr>
            ) : (
              filteredRows.map((row) => {
                const billed = Number(row.totalBilled || 0);
                const outstanding = Number(row.totalOutstanding || 0);
                const paidPct = billed > 0 ? Math.min(100, Math.round(((billed - outstanding) / billed) * 100)) : 100;

                return (
                  <tr key={row.cafeId} style={trStyle}>
                    <td style={tdStyle}>
                      <strong>{row.cafeName}</strong>
                    </td>
                    <td style={tdStyle}>
                      <span style={badgeCafeStyle}>
                        {formatEGP(row.contractMonthlyFee || 0)} ج.م/شهر • {row.contractCommission || '0%'}
                      </span>
                    </td>
                    <td style={tdStyle}>
                      <strong>{formatEGP(row.grossOrders || 0)} ج.م</strong>
                      <div style={{ fontSize: 10.5, color: '#7c6858' }}>{Number(row.ordersCount || 0).toLocaleString()} أوردر</div>
                    </td>
                    <td style={tdStyle}>
                      <strong style={{ color: '#b96d3c' }}>{formatEGP(row.platformOrderFees || 0)} ج.م</strong>
                    </td>
                    <td style={tdStyle}>
                      <strong style={{ color: '#166534' }}>{formatEGP(row.totalCollected || 0)} ج.م</strong>
                    </td>
                    <td style={tdStyle}>
                      <strong style={{ color: outstanding > 0 ? '#dc2626' : '#166534' }}>
                        {formatEGP(outstanding)} ج.م
                      </strong>
                    </td>
                    <td style={{ ...tdStyle, minWidth: 110 }}>
                      <div style={{ fontSize: 11, fontWeight: 800, color: paidPct === 100 ? '#166534' : '#b96d3c' }}>
                        {paidPct}%
                      </div>
                      <div style={progressBarContainerStyle}>
                        <div style={{ ...progressBarFillStyle, width: `${paidPct}%`, background: paidPct === 100 ? '#166534' : '#b96d3c' }} />
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
