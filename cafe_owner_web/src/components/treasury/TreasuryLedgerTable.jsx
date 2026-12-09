import {
  sectionBoxStyle,
  tableStyle,
  thRowStyle,
  thStyle,
  trStyle,
  tdStyle,
  activeBadgeStyle,
  suspendedBadgeStyle,
  backBtnStyle,
  formatEGP,
  exportRowsToCsv
} from '../cafe-details/styles.js';

export default function TreasuryLedgerTable({ payments = [], onViewReceipt, onReversePayment }) {

  function handleExport() {
    exportRowsToCsv(
      `cupback_treasury_ledger.csv`,
      ['رقم السند', 'الكافيه', 'المبلغ المحصل', 'طريقة الدفع', 'البند', 'تاريخ الإيداع', 'المحصِّل', 'الحالة', 'الملاحظات'],
      payments.map((p) => [
        p.receiptNumber,
        p.cafeName,
        p.amount,
        p.paymentMethod,
        p.intendedAllocationType,
        p.collectedAt,
        p.collectedByName || 'Super Admin',
        p.isReversed ? 'معكوس/ملغي' : 'ساري',
        p.notes || p.transactionReference || ''
      ])
    );
  }

  return (
    <div style={sectionBoxStyle}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginBottom: 14 }}>
        <h3 style={{ margin: 0, fontSize: 15, color: '#251710', fontWeight: 800, display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          <span>💵</span> سجل التحصيلات وحركة الخزينة المباشرة
          <span style={{ fontSize: 11, background: '#f5eee6', color: '#7c6858', padding: '2px 8px', borderRadius: 8 }}>
            {payments.length} سند قبض
          </span>
        </h3>
        {payments.length > 0 && (
          <button type="button" onClick={handleExport} style={backBtnStyle}>
            ⬇ تصدير كشف الخزينة CSV
          </button>
        )}
      </div>

      {payments.length === 0 ? (
        <div style={{ textAlign: 'center', padding: '40px 0', color: '#7c6858' }}>
          <div style={{ fontSize: 32, marginBottom: 8 }}>🪙</div>
          <div style={{ fontWeight: 800, fontSize: 14 }}>لا توجد حركات تحصيل مسجلة تطابق الفلاتر.</div>
          <div style={{ fontSize: 12, color: '#9e8a79', marginTop: 4 }}>
            جرّب تغيير الفلاتر أو تسجيل دفعة جديدة.
          </div>
        </div>
      ) : (
        <>
          <div style={{ overflowX: 'auto', width: '100%', WebkitOverflowScrolling: 'touch' }}>
            <table style={{ ...tableStyle, minWidth: 820 }}>
              <thead>
                <tr style={thRowStyle}>
                  <th style={thStyle}>رقم السند</th>
                  <th style={thStyle}>الكافيه</th>
                  <th style={thStyle}>المبلغ</th>
                  <th style={thStyle}>طريقة الدفع</th>
                  <th style={thStyle}>البند والغرض</th>
                  <th style={thStyle}>تاريخ الإيداع</th>
                  <th style={thStyle}>المرجع والملاحظات</th>
                  <th style={{ ...thStyle, textAlign: 'center' }}>إجراءات</th>
                </tr>
              </thead>
              <tbody>
                {payments.map((p) => (
                  <tr key={p.id} style={{ ...trStyle, opacity: p.isReversed ? 0.6 : 1 }}>
                    <td style={tdStyle}>
                      <div style={{ display: 'grid', gap: 3 }}>
                        <span
                          dir="ltr"
                          style={{
                            fontFamily: 'monospace',
                            fontSize: 11.5,
                            fontWeight: 700,
                            background: p.isReversed ? '#fef2f2' : '#f0fdf4',
                            color: p.isReversed ? '#dc2626' : '#166534',
                            padding: '2px 7px',
                            borderRadius: 6,
                            border: `1px solid ${p.isReversed ? '#fecaca' : '#bbf7d0'}`,
                            display: 'inline-block',
                            width: 'fit-content'
                          }}
                        >
                          {p.receiptNumber}
                        </span>
                        {p.isReversed && (
                          <span style={{ ...suspendedBadgeStyle, fontSize: 10, width: 'fit-content' }}>معكوس/ملغي</span>
                        )}
                      </div>
                    </td>
                    <td style={tdStyle}>
                      <strong>{p.cafeName}</strong>
                      {p.collectedByName && (
                        <div style={{ fontSize: 10.5, color: '#8c7b6d' }}>بواسطة: {p.collectedByName}</div>
                      )}
                    </td>
                    <td style={tdStyle}>
                      <strong
                        style={{
                          color: p.isReversed ? '#dc2626' : '#166534',
                          fontSize: 13.5,
                          textDecoration: p.isReversed ? 'line-through' : 'none',
                          whiteSpace: 'nowrap'
                        }}
                      >
                        {formatEGP(p.amount)} ج.م
                      </strong>
                    </td>
                    <td style={tdStyle}>
                      {p.paymentMethod === 'CASH' && (
                        <span style={{ ...activeBadgeStyle, background: '#f0fdf4', color: '#166534', whiteSpace: 'nowrap' }}>
                          💵 كاش
                        </span>
                      )}
                      {p.paymentMethod === 'INSTAPAY' && (
                        <span style={{ ...activeBadgeStyle, background: '#fff7ed', color: '#c2410c', whiteSpace: 'nowrap' }}>
                          ⚡ إنستاباي
                        </span>
                      )}
                      {p.paymentMethod === 'BANK_TRANSFER' && (
                        <span style={{ ...activeBadgeStyle, background: '#eff6ff', color: '#1d4ed8', whiteSpace: 'nowrap' }}>
                          🏛️ بنكي
                        </span>
                      )}
                    </td>
                    <td style={tdStyle}>
                      <span style={{ fontSize: 12, color: '#333' }}>
                        {p.intendedAllocationType === 'ORDER_FEES' && '📦 عمولة أوردرات'}
                        {p.intendedAllocationType === 'MONTHLY_RENT' && `🏢 اشتراك شهري (${p.monthsCovered || 1} شهر)`}
                        {p.intendedAllocationType === 'FULL_SETTLEMENT' && '💎 تسوية شاملة'}
                        {p.intendedAllocationType === 'CUSTOM' && '✍️ دفعة مخصصة'}
                      </span>
                    </td>
                    <td style={tdStyle}>
                      <span dir="ltr" style={{ fontSize: 11.5, color: '#666', whiteSpace: 'nowrap' }}>{p.collectedAt}</span>
                    </td>
                    <td style={{ ...tdStyle, maxWidth: 210, whiteSpace: 'normal', wordBreak: 'break-word' }}>
                      <span style={{ fontSize: 11.5, color: '#6b5749', lineHeight: 1.45 }}>
                        {p.isReversed && p.reversalReason
                          ? `سبب العكس: ${p.reversalReason}`
                          : (p.notes || p.transactionReference || '—')}
                      </span>
                    </td>
                    <td style={{ ...tdStyle, textAlign: 'center', whiteSpace: 'nowrap' }}>
                      <div style={{ display: 'inline-flex', gap: 5 }}>
                        <button
                          type="button"
                          onClick={() => onViewReceipt(p)}
                          style={{ ...backBtnStyle, background: '#fdf6f0', color: '#b96d3c', borderColor: '#e8d5c4' }}
                          title="معاينة وطباعة إيصال التحصيل الرسمي"
                        >
                          📜 عرض السند
                        </button>
                        {!p.isReversed && (
                          <button
                            type="button"
                            onClick={() => onReversePayment(p)}
                            style={{ ...backBtnStyle, background: '#fef2f2', color: '#dc2626', borderColor: '#fecaca' }}
                            title="عكس/إلغاء سند تحصيل خاطئ أو مكرر"
                          >
                            ↩️ عكس
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
