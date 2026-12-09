import {
  sectionBoxStyle,
  tableStyle,
  thRowStyle,
  thStyle,
  trStyle,
  tdStyle,
  activeBadgeStyle,
  backBtnStyle,
  collectRowBtnStyle,
  formatEGP,
  exportRowsToCsv
} from '../cafe-details/styles.js';

export default function InvoicesLedgerTable({
  invoices = [],
  totalInvoicesCount = 0,
  onSelectInvoice,
  onCollectInvoice
}) {
  function handleExport() {
    exportRowsToCsv(
      'cupback_invoices_ledger.csv',
      ['رقم الفاتورة', 'الكافيه', 'الفترة', 'الطلبات', 'المستحق (ج.م)', 'المسدد (ج.م)', 'المتبقي (ج.م)', 'الحالة'],
      invoices.map((i) => [
        i.invoiceNumber,
        i.cafeName,
        `${i.periodStart} - ${i.periodEnd}`,
        i.ordersCount,
        i.totalDue,
        i.paid,
        i.remaining,
        i.status
      ])
    );
  }

  return (
    <div style={sectionBoxStyle}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14, flexWrap: 'wrap', gap: 8 }}>
        <h3 style={{ margin: 0, fontSize: 15, color: '#251710', fontWeight: 800, display: 'flex', alignItems: 'center', gap: 6 }}>
          <span>📑</span> سجل الفواتير والمطالبات الشهرية
          <span style={{ fontSize: 11, background: '#f5eee6', color: '#7c6858', padding: '2px 8px', borderRadius: 8 }}>
            {invoices.length} من أصل {totalInvoicesCount}
          </span>
        </h3>
        {invoices.length > 0 && (
          <button type="button" onClick={handleExport} style={backBtnStyle}>
            ⬇ تصدير الفواتير CSV
          </button>
        )}
      </div>

      {invoices.length === 0 ? (
        <div style={{ textAlign: 'center', padding: '40px 0', color: '#7c6858' }}>
          <div style={{ fontSize: 32, marginBottom: 8 }}>🔍</div>
          <div style={{ fontWeight: 800, fontSize: 14 }}>لا توجد فواتير تطابق معايير البحث والفلترة.</div>
          <div style={{ fontSize: 12, color: '#9e8a79', marginTop: 4 }}>
            جرّب تغيير حالة الفاتورة أو مسح نص البحث لاستعراض كافة الفواتير.
          </div>
        </div>
      ) : (
        <div style={{ overflowX: 'auto', width: '100%', WebkitOverflowScrolling: 'touch' }}>
          <table style={{ ...tableStyle, minWidth: 820 }}>
            <thead>
              <tr style={thRowStyle}>
                <th style={thStyle}>رقم الفاتورة</th>
                <th style={thStyle}>الكافيه</th>
                <th style={thStyle}>الفترة</th>
                <th style={thStyle}>الطلبات والمبيعات</th>
                <th style={thStyle}>المستحق للمنصة</th>
                <th style={thStyle}>المسدد</th>
                <th style={thStyle}>المتبقي</th>
                <th style={thStyle}>الحالة</th>
                <th style={{ ...thStyle, textAlign: 'center' }}>إجراءات</th>
              </tr>
            </thead>
            <tbody>
              {invoices.map((inv) => {
                const isPaid = inv.status === 'PAID';
                const isPartial = inv.status === 'PARTIALLY_PAID';
                const remaining = Number(inv.remaining || 0);

                return (
                  <tr key={inv.id} style={trStyle}>
                    <td style={tdStyle}>
                      <span
                        dir="ltr"
                        style={{
                          fontFamily: 'monospace',
                          fontSize: 11.5,
                          fontWeight: 700,
                          background: '#f8f4ee',
                          padding: '3px 8px',
                          borderRadius: 6,
                          color: '#3d2b20',
                          border: '1px solid #ebdcd0',
                          display: 'inline-block'
                        }}
                      >
                        {inv.invoiceNumber}
                      </span>
                    </td>
                    <td style={tdStyle}><strong>{inv.cafeName}</strong></td>
                    <td style={tdStyle}>
                      <span dir="ltr" style={{ fontSize: 11.5, color: '#555', whiteSpace: 'nowrap' }}>
                        {inv.periodStart} → {inv.periodEnd}
                      </span>
                    </td>
                    <td style={tdStyle}>
                      <strong style={{ fontSize: 12.5 }}>{inv.ordersCount} أوردر</strong>
                      <div style={{ fontSize: 11, color: '#888' }}>{formatEGP(inv.grossOrders)} ج.م</div>
                    </td>
                    <td style={tdStyle}>
                      <strong style={{ color: '#b96d3c', fontSize: 13 }}>{formatEGP(inv.totalDue)} ج.م</strong>
                    </td>
                    <td style={tdStyle}>
                      <span style={{ color: '#166534', fontWeight: 800 }}>{formatEGP(inv.paid)} ج.م</span>
                    </td>
                    <td style={tdStyle}>
                      {remaining > 0 ? (
                        <strong style={{ color: '#dc2626', fontSize: 13 }}>{formatEGP(remaining)} ج.م</strong>
                      ) : (
                        <span style={{ color: '#166534', fontSize: 11.5, fontWeight: 700 }}>✓ مسدد بالكامل</span>
                      )}
                    </td>
                    <td style={tdStyle}>
                      {isPaid && <span style={activeBadgeStyle}>✓ مدفوعة بالكامل</span>}
                      {isPartial && <span style={{ ...activeBadgeStyle, background: '#fff3e0', color: '#e65100' }}>⏳ مدفوعة جزئياً</span>}
                      {!isPaid && !isPartial && <span style={{ ...activeBadgeStyle, background: '#f5f5f5', color: '#666' }}>قيد التحصيل</span>}
                    </td>
                    <td style={{ ...tdStyle, textAlign: 'center', whiteSpace: 'nowrap' }}>
                      <div style={{ display: 'inline-flex', gap: 6 }}>
                        <button type="button" onClick={() => onSelectInvoice(inv)} style={backBtnStyle} title="عرض تفاصيل وبنود الفاتورة">
                          👁️ تفاصيل
                        </button>
                        {remaining > 0 && (
                          <button type="button" onClick={() => onCollectInvoice(inv, remaining)} style={collectRowBtnStyle} title="تحصيل وسداد الفاتورة">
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
