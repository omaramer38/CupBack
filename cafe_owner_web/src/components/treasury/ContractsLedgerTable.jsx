import {
  sectionBoxStyle,
  tableStyle,
  thRowStyle,
  thStyle,
  trStyle,
  tdStyle,
  backBtnStyle,
  formatCommissionRate,
  formatEGP
} from '../cafe-details/styles.js';

export default function ContractsLedgerTable({ contracts = [], onEditContract, onCollectCafe }) {
  return (
    <div style={sectionBoxStyle}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14, flexWrap: 'wrap', gap: 8 }}>
        <h3 style={{ margin: 0, fontSize: 15, color: '#251710', fontWeight: 800, display: 'flex', alignItems: 'center', gap: 6 }}>
          <span>📜</span> عقود الكافيهات النشطة والشروط المالية
          <span style={{ fontSize: 11, background: '#f5eee6', color: '#7c6858', padding: '2px 8px', borderRadius: 8 }}>
            {contracts.length} عقد
          </span>
        </h3>
      </div>

      {contracts.length === 0 ? (
        <div style={{ textAlign: 'center', padding: '40px 0', color: '#7c6858' }}>
          <div style={{ fontSize: 32, marginBottom: 8 }}>📑</div>
          <div style={{ fontWeight: 800, fontSize: 14 }}>لا توجد عقود تطابق معايير البحث.</div>
        </div>
      ) : (
        <div style={{ overflowX: 'auto', width: '100%', WebkitOverflowScrolling: 'touch' }}>
          <table style={{ ...tableStyle, minWidth: 780 }}>
            <thead>
              <tr style={thRowStyle}>
                <th style={thStyle}>الكافيه</th>
                <th style={thStyle}>الإيجار الشهري</th>
                <th style={thStyle}>النسبة على الأوردر</th>
                <th style={thStyle}>الرسم الثابت</th>
                <th style={thStyle}>يوم الفوترة</th>
                <th style={thStyle}>تاريخ السريان</th>
                <th style={thStyle}>المستحق الحالي</th>
                <th style={thStyle}>ملاحظات العقد</th>
                <th style={{ ...thStyle, textAlign: 'center' }}>إجراءات</th>
              </tr>
            </thead>
            <tbody>
              {contracts.map((c) => {
                const rateLabel = formatCommissionRate(c);
                const isZero = rateLabel === '0%';
                return (
                  <tr key={c.id} style={trStyle}>
                    <td style={tdStyle}><strong>{c.cafeName}</strong></td>
                    <td style={tdStyle}>
                      <strong style={{ color: '#166534', whiteSpace: 'nowrap' }}>{formatEGP(c.monthlyFee)} ج.م / شهر</strong>
                    </td>
                    <td style={tdStyle}>
                      <strong style={{ color: isZero ? '#166534' : '#b96d3c' }}>
                        {isZero ? '0% (بدون نسبة)' : rateLabel}
                      </strong>
                    </td>
                    <td style={tdStyle}>+{Number(c.fixedFeePerOrder ?? 0)} ج.م / أوردر</td>
                    <td style={tdStyle}>يوم {c.billingCycleDay || 1} من كل شهر</td>
                    <td style={tdStyle}><span dir="ltr" style={{ fontSize: 12, color: '#555' }}>{c.effectiveFrom}</span></td>
                    <td style={tdStyle}>
                      {Number(c.outstandingBalance || 0) > 0 ? (
                        <strong style={{ color: '#dc2626', whiteSpace: 'nowrap' }}>{formatEGP(c.outstandingBalance)} ج.م</strong>
                      ) : (
                        <span style={{ color: '#166534', fontSize: 11.5, fontWeight: 700 }}>✓ خالص</span>
                      )}
                    </td>
                    <td style={{ ...tdStyle, maxWidth: 200, whiteSpace: 'normal', wordBreak: 'break-word' }}>
                      <span style={{ fontSize: 12, color: '#777' }}>{c.notes || '—'}</span>
                    </td>
                    <td style={{ ...tdStyle, textAlign: 'center', whiteSpace: 'nowrap' }}>
                      <div style={{ display: 'inline-flex', gap: 6 }}>
                        <button
                          type="button"
                          onClick={() => onEditContract(c)}
                          style={backBtnStyle}
                          title="تعديل شروط العقد والنسب"
                        >
                          ✏️ تعديل الشروط
                        </button>
                        {onCollectCafe && (
                          <button
                            type="button"
                            onClick={() => onCollectCafe(c)}
                            style={{ ...backBtnStyle, background: '#f0fdf4', color: '#166534', borderColor: '#bbf7d0' }}
                            title="تسجيل تحصيل كاش لهذا الكافيه"
                          >
                            💵 تحصيل
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
