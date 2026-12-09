import { useState, useMemo } from 'react';
import {
  sectionBoxStyle,
  sortSelectStyle,
  tableStyle,
  thRowStyle,
  thStyle,
  trStyle,
  tdStyle,
  badgeCafeStyle,
  trendUpBadgeStyle,
  trendDownBadgeStyle,
  formatEGP
} from './styles.js';

export default function MonthlyTab({ monthlyEarnings = [] }) {
  const [selectedMonth, setSelectedMonth] = useState('ALL');

  const displayedMonthlyEarnings = useMemo(() => {
    if (selectedMonth === 'ALL') return monthlyEarnings;
    return monthlyEarnings.filter((m) => m.month === selectedMonth);
  }, [monthlyEarnings, selectedMonth]);

  return (
    <div style={sectionBoxStyle}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12, marginBottom: 16 }}>
        <div>
          <h3 style={{ margin: 0, fontSize: 16, color: '#251710', fontWeight: 800 }}>
            📊 أرباح ومبيعات الشهور ومؤشرات النمو
          </h3>
          <p style={{ margin: '3px 0 0', fontSize: 12, color: '#7c6858' }}>
            فلتر أرباح الكافيه حسب الشهر والسنة لمتابعة مسار الصعود والهبوط مقارنة بالشهر السابق الفعلي.
          </p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <span style={{ fontSize: 12, fontWeight: 700, color: '#7c6858' }}>فلتر الشهر:</span>
          <select value={selectedMonth} onChange={(e) => setSelectedMonth(e.target.value)} style={sortSelectStyle}>
            <option value="ALL">جميع الشهور المسجلة</option>
            {monthlyEarnings.map((m) => (
              <option key={m.month} value={m.month}>شهر {m.month}</option>
            ))}
          </select>
        </div>
      </div>

      <div style={{ overflowX: 'auto' }}>
        <table style={tableStyle}>
          <thead>
            <tr style={thRowStyle}>
              <th style={thStyle}>الشهر</th>
              <th style={thStyle}>مبيعات الكافيه</th>
              <th style={thStyle}>ربح المنصة (العمولة والرسوم)</th>
              <th style={thStyle}>صافي ربح الكافيه</th>
              <th style={thStyle}>عدد الطلبات</th>
              <th style={thStyle}>مقارنة بالشهر السابق</th>
            </tr>
          </thead>
          <tbody>
            {displayedMonthlyEarnings.length === 0 ? (
              <tr>
                <td colSpan={6} style={{ textAlign: 'center', padding: '36px 0', color: '#8c7b6d' }}>
                  لا توجد بيانات أرباح مسجلة لهذا الشهر.
                </td>
              </tr>
            ) : (
              displayedMonthlyEarnings.map((m) => {
                // Always look up the actual previous month in the full sorted array
                const fullIdx = monthlyEarnings.findIndex((item) => item.month === m.month);
                const prevMonth = fullIdx >= 0 ? monthlyEarnings[fullIdx + 1] : null;
                const hasPrev = Boolean(prevMonth) && Number(prevMonth.sales) > 0;
                const diff = hasPrev ? Number(m.sales) - Number(prevMonth.sales) : 0;
                const pct = hasPrev ? Math.round((diff / Number(prevMonth.sales)) * 1000) / 10 : 0;
                const isUp = diff >= 0;
                const netMonth = Math.max(0, Number(m.sales || 0) - Number(m.commission || 0));

                return (
                  <tr key={m.month} style={trStyle}>
                    <td style={tdStyle}><strong dir="ltr" style={{ fontSize: 13, color: '#251710' }}>📅 {m.month}</strong></td>
                    <td style={tdStyle}><strong style={{ color: '#251710', fontSize: 13.5 }}>{formatEGP(m.sales || 0)} ج.م</strong></td>
                    <td style={tdStyle}><strong style={{ color: '#b96d3c', fontSize: 13 }}>{formatEGP(m.commission || 0)} ج.م</strong></td>
                    <td style={tdStyle}><strong style={{ color: '#15803d', fontSize: 13 }}>{formatEGP(netMonth)} ج.م</strong></td>
                    <td style={tdStyle}><span style={badgeCafeStyle}>{m.ordersCount || 0} أوردر</span></td>
                    <td style={tdStyle}>
                      {hasPrev ? (
                        isUp ? (
                          <span style={trendUpBadgeStyle}>▲ صعود +{pct}% ({formatEGP(diff)} ج.م)</span>
                        ) : (
                          <span style={trendDownBadgeStyle}>▼ هبوط {pct}% ({formatEGP(diff)} ج.م)</span>
                        )
                      ) : (
                        <span style={{ fontSize: 11, color: '#8c7b6d' }}>شهر الأساس المرجعي</span>
                      )}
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
