import { useState, useMemo } from 'react';
import {
  sectionBoxStyle,
  tableSearchInputStyle,
  filterToggleBoxStyle,
  filterToggleBtnStyle,
  primaryCollectBtnStyle,
  secondaryCollectBtnStyle,
  collectRowBtnStyle,
  backBtnStyle,
  tableStyle,
  thRowStyle,
  thStyle,
  trStyle,
  tdStyle,
  activeBadgeStyle,
  suspendedBadgeStyle,
  badgeCafeStyle,
  feeRateBadgeStyle,
  vipBadgeStyle,
  formatCleanDate,
  formatEGP,
  exportRowsToCsv
} from './styles.js';

export default function InvoicesTab({ cafe, invoices = [], payments = [], onCollect }) {
  const [invoiceSearch, setInvoiceSearch] = useState('');
  const [invoiceStatusFilter, setInvoiceStatusFilter] = useState('ALL');

  const filteredInvoices = useMemo(() => {
    const q = invoiceSearch.toLowerCase().trim();
    return invoices.filter((inv) => {
      const matchStatus = invoiceStatusFilter === 'ALL' || inv.status === invoiceStatusFilter;
      const matchSearch =
        !q ||
        inv.invoiceNumber?.toLowerCase().includes(q) ||
        inv.periodStart?.includes(q) ||
        inv.periodEnd?.includes(q) ||
        String(inv.totalDue)?.includes(q);
      return matchStatus && matchSearch;
    });
  }, [invoices, invoiceStatusFilter, invoiceSearch]);

  function handleExportInvoices() {
    exportRowsToCsv(
      `${cafe.id}_invoices.csv`,
      ['رقم الفاتورة', 'من', 'إلى', 'تاريخ الاستحقاق', 'عدد الطلبات', 'مبيعات الفترة', 'المطلوب', 'المسدد', 'المتبقي', 'الحالة'],
      filteredInvoices.map((inv) => {
        const remaining = Math.max(0, Number(inv.totalDue || 0) - Number(inv.paid || 0));
        return [
          inv.invoiceNumber,
          formatCleanDate(inv.periodStart),
          formatCleanDate(inv.periodEnd),
          formatCleanDate(inv.dueDate),
          inv.ordersCount || 0,
          inv.grossOrders || 0,
          inv.totalDue || 0,
          inv.paid || 0,
          remaining,
          inv.status
        ];
      })
    );
  }

  return (
    <div style={sectionBoxStyle}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12, marginBottom: 16 }}>
        <div style={{ minWidth: 220 }}>
          <h3 style={{ margin: 0, fontSize: 16, color: '#251710', fontWeight: 800 }}>
            📑 فواتير ومطالبات الكافيه المالية ({invoices.length} فاتورة)
          </h3>
          <p style={{ margin: '3px 0 0', fontSize: 12, color: '#7c6858' }}>
            ابحث برقم الفاتورة مباشرة لمراجعة قيمتها والمسدد منها وسدادها بضغطة زر.
          </p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <input
            type="text"
            placeholder="🔍 ابحث برقم الفاتورة أو التاريخ..."
            value={invoiceSearch}
            onChange={(e) => setInvoiceSearch(e.target.value)}
            style={tableSearchInputStyle}
          />

          <div style={filterToggleBoxStyle}>
            <button onClick={() => setInvoiceStatusFilter('ALL')} style={filterToggleBtnStyle(invoiceStatusFilter === 'ALL')}>الكل</button>
            <button onClick={() => setInvoiceStatusFilter('PAID')} style={filterToggleBtnStyle(invoiceStatusFilter === 'PAID')}>المسددة</button>
            <button onClick={() => setInvoiceStatusFilter('ISSUED')} style={filterToggleBtnStyle(invoiceStatusFilter === 'ISSUED')}>المستحقة</button>
          </div>

          <button onClick={handleExportInvoices} style={backBtnStyle}>⬇ تصدير CSV</button>
          <button onClick={() => onCollect(cafe)} style={{ ...primaryCollectBtnStyle, whiteSpace: 'nowrap' }}>
            💵 تسجيل تحصيل جديد
          </button>
        </div>
      </div>

      <div style={{ overflowX: 'auto', width: '100%' }}>
        <table style={tableStyle}>
          <thead>
            <tr style={thRowStyle}>
              <th style={thStyle}>رقم الفاتورة</th>
              <th style={thStyle}>فترة المطالبة</th>
              <th style={thStyle}>تاريخ الاستحقاق</th>
              <th style={thStyle}>عدد الطلبات</th>
              <th style={thStyle}>مبيعات الفترة</th>
              <th style={thStyle}>إجمالي المطالبة</th>
              <th style={thStyle}>المسدد</th>
              <th style={thStyle}>المتبقي</th>
              <th style={thStyle}>الحالة</th>
              <th style={thStyle}>إجراء</th>
            </tr>
          </thead>
          <tbody>
            {filteredInvoices.length === 0 ? (
              <tr>
                <td colSpan={10} style={{ textAlign: 'center', padding: '36px 0', color: '#8c7b6d' }}>
                  لا توجد فواتير مطابقة لبحثك في هذا الكافيه.
                </td>
              </tr>
            ) : (
              filteredInvoices.map((inv) => {
                const remaining = Math.max(0, Number(inv.totalDue || 0) - Number(inv.paid || 0));
                return (
                  <tr key={inv.id} style={trStyle}>
                    <td style={tdStyle}>
                      <code dir="ltr" style={{ display: 'inline-block', fontWeight: 800, color: '#251710' }}>
                        {inv.invoiceNumber}
                      </code>
                    </td>
                    <td style={{ ...tdStyle, whiteSpace: 'nowrap' }}>
                      <span dir="ltr" style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontFamily: 'monospace', fontSize: 11.5, background: '#faf7f4', padding: '3px 7px', borderRadius: 6, border: '1px solid #ede4da' }}>
                        <span>{formatCleanDate(inv.periodStart)}</span>
                        <span style={{ color: '#b96d3c', fontWeight: 800 }}>→</span>
                        <span>{formatCleanDate(inv.periodEnd)}</span>
                      </span>
                    </td>
                    <td style={{ ...tdStyle, whiteSpace: 'nowrap' }}>
                      <span dir="ltr" style={{ fontFamily: 'monospace', fontSize: 11.5, color: '#666' }}>
                        {formatCleanDate(inv.dueDate)}
                      </span>
                    </td>
                    <td style={tdStyle}><strong style={{ color: '#b96d3c' }}>{inv.ordersCount || 0} طلب</strong></td>
                    <td style={tdStyle}>{formatEGP(inv.grossOrders || 0)} <span style={{ fontSize: 10, color: '#7c6858' }}>ج.م</span></td>
                    <td style={tdStyle}><strong style={{ color: '#251710', fontSize: 13 }}>{formatEGP(inv.totalDue || 0)} ج.م</strong></td>
                    <td style={tdStyle}><span style={{ color: '#15803d', fontWeight: 800 }}>{formatEGP(inv.paid || 0)} ج.م</span></td>
                    <td style={tdStyle}>
                      <strong style={{ color: remaining > 0 ? '#dc2626' : '#15803d' }}>
                        {formatEGP(remaining)} ج.م
                      </strong>
                    </td>
                    <td style={tdStyle}>
                      {inv.status === 'PAID' && <span style={activeBadgeStyle}>مدفوعة بالكامل ✓</span>}
                      {inv.status === 'PARTIALLY_PAID' && <span style={{ ...activeBadgeStyle, background: '#fff3e0', color: '#e65100' }}>مدفوعة جزئياً</span>}
                      {inv.status === 'ISSUED' && <span style={suspendedBadgeStyle}>مستحقة التحصيل</span>}
                    </td>
                    <td style={tdStyle}>
                      {remaining > 0 ? (
                        <button onClick={() => onCollect(cafe)} style={collectRowBtnStyle} title="تحصيل المبلغ المتبقي">
                          💵 تحصيل
                        </button>
                      ) : (
                        <span style={{ color: '#15803d', fontSize: 11, fontWeight: 700 }}>مسدد ✓</span>
                      )}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Payment & Collection Records */}
      <div style={{ marginTop: 24, paddingTop: 18, borderTop: '1px solid #ede4da' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12, marginBottom: 14 }}>
          <div>
            <h4 style={{ margin: 0, fontSize: 15, color: '#251710', fontWeight: 800 }}>
              💵 سجل إيصالات وسندات التحصيل الفعلية ({payments.length} سند)
            </h4>
            <p style={{ margin: '2px 0 0', fontSize: 11.5, color: '#7c6858' }}>
              جميع عمليات التحصيل الكاش أو البنكية المسجلة لهذا الكافيه وتواريخها
            </p>
          </div>
          <button onClick={() => onCollect(cafe)} style={secondaryCollectBtnStyle}>
            + إضافة سند تحصيل
          </button>
        </div>

        <div style={{ overflowX: 'auto', width: '100%' }}>
          <table style={tableStyle}>
            <thead>
              <tr style={thRowStyle}>
                <th style={thStyle}>رقم الإيصال</th>
                <th style={thStyle}>تاريخ ووقت التحصيل</th>
                <th style={thStyle}>المبلغ المحصل</th>
                <th style={thStyle}>طريقة الدفع</th>
                <th style={thStyle}>نوع التخصيص</th>
                <th style={thStyle}>المرجع / الملاحظات</th>
              </tr>
            </thead>
            <tbody>
              {payments.length === 0 ? (
                <tr>
                  <td colSpan={6} style={{ textAlign: 'center', padding: '24px 0', color: '#8c7b6d', fontSize: 12 }}>
                    لا توجد سندات دفع مسجلة لهذا الكافيه بعد.
                  </td>
                </tr>
              ) : (
                payments.map((p) => (
                  <tr key={p.id || p.receiptNumber} style={trStyle}>
                    <td style={tdStyle}>
                      <strong style={{ color: '#15803d' }}>
                        <code dir="ltr">{p.receiptNumber}</code>
                      </strong>
                    </td>
                    <td style={{ ...tdStyle, whiteSpace: 'nowrap' }}>
                      <span dir="ltr" style={{ fontFamily: 'monospace', fontSize: 11.5 }}>{formatCleanDate(p.collectedAt)}</span>
                    </td>
                    <td style={tdStyle}>
                      <strong style={{ color: '#15803d', fontSize: 13 }}>{formatEGP(p.amount || 0)} ج.م</strong>
                    </td>
                    <td style={tdStyle}>
                      <span style={badgeCafeStyle}>{p.paymentMethod || 'CASH'}</span>
                    </td>
                    <td style={tdStyle}>
                      <span style={p.allocationType === 'ORDER_FEES' ? feeRateBadgeStyle : vipBadgeStyle}>
                        {p.allocationType === 'ORDER_FEES'
                          ? 'عمولة طلبات وتصفير دورة'
                          : p.allocationType === 'MONTHLY_RENT'
                            ? 'إيجار شهري'
                            : 'تسوية شاملة'}
                      </span>
                    </td>
                    <td style={tdStyle}>
                      <span style={{ fontSize: 11.5, color: '#7c6858' }}>{p.notes || p.transactionRef || 'تحصيل رسمي معتمد'}</span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
