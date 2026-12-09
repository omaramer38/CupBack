import { kpiGridStyle, kpiCardStyle, kpiLabelStyle, formatEGP } from '../cafe-details/styles.js';
import MetricInfoTip from '../common/MetricInfoTip.jsx';

export default function TreasuryKpiStrip({ treasurySummary, invoices = [], payments = [] }) {
  const activePayments = payments.filter((p) => !p.isReversed);
  const totalBilled = Number(treasurySummary?.totalBilled ?? invoices.reduce((acc, i) => acc + Number(i.totalDue || 0), 0));
  const invoicesPaid = Number(treasurySummary?.invoicesPaid ?? invoices.reduce((acc, i) => acc + Number(i.paid || 0), 0));
  const totalCollected = Number(
    treasurySummary?.totalCollected ?? activePayments.reduce((acc, p) => acc + Number(p.amount || 0), 0)
  );
  const paymentsCount = Number(treasurySummary?.paymentsCount ?? activePayments.length);
  const invoicesTotalCount = treasurySummary?.invoicesCount ?? invoices.length;
  const totalOutstanding = Number(
    treasurySummary?.totalOutstanding ?? invoices.reduce((acc, i) => acc + Number(i.remaining || 0), 0)
  );
  const unpaidCount = treasurySummary?.unpaidInvoicesCount ?? invoices.filter((i) => i.status !== 'PAID').length;
  const collectionRate =
    treasurySummary?.collectionRate !== undefined
      ? Number(treasurySummary.collectionRate)
      : totalBilled > 0
        ? Math.min(100, Math.round((invoicesPaid / totalBilled) * 100))
        : 100;

  return (
    <div style={kpiGridStyle}>
      {/* Card 1: Total Treasury Collected (Cash) */}
      <div style={{ ...kpiCardStyle, borderTop: '3px solid #166534' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span style={{ ...kpiLabelStyle, display: 'inline-flex', alignItems: 'center', gap: 5 }}>
            المحصل بالخزينة (كاش)
            <MetricInfoTip
              title="إجمالي الكاش في الخزينة"
              description="كل المبالغ النقدية (الكاش) التي تم تحصيلها من الكافيهات وتوثيقها بسندات قبض سارية (غير ملغاة)."
            />
          </span>
          <span style={{ fontSize: 16 }}>💵</span>
        </div>
        <div style={{ fontSize: 22, fontWeight: 900, color: '#166534', margin: '6px 0 4px' }}>
          {formatEGP(totalCollected)} ج.م
        </div>
        <div style={{ fontSize: 11.5, color: '#8c7662' }}>
          إجمالي سندات القبض السارية: <strong>{paymentsCount}</strong> سند
        </div>
      </div>

      {/* Card 2: Total Outstanding Receivables */}
      <div style={{ ...kpiCardStyle, borderTop: '3px solid #dc2626' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span style={{ ...kpiLabelStyle, display: 'inline-flex', alignItems: 'center', gap: 5 }}>
            المستحق قيد التحصيل (الفواتير)
            <MetricInfoTip
              title="المتبقي على الكافيهات"
              description="إجمالي المبالغ غير المسددة من الفواتير الصادرة للكافيهات (إجمالي الفواتير الصادرة ناقص ما تم سداده منها)."
            />
          </span>
          <span style={{ fontSize: 16 }}>⏳</span>
        </div>
        <div style={{ fontSize: 22, fontWeight: 900, color: totalOutstanding > 0 ? '#dc2626' : '#166534', margin: '6px 0 4px' }}>
          {formatEGP(totalOutstanding)} ج.م
        </div>
        <div style={{ fontSize: 11.5, color: '#8c7662' }}>
          <strong>{unpaidCount}</strong> مطالبة غير مكتملة السداد
        </div>
      </div>

      {/* Card 3: Total Invoiced */}
      <div style={{ ...kpiCardStyle, borderTop: '3px solid #b96d3c' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span style={{ ...kpiLabelStyle, display: 'inline-flex', alignItems: 'center', gap: 5 }}>
            إجمالي المطالبات والفواتير
            <MetricInfoTip
              title="إجمالي الفواتير الصادرة"
              description="مجموع قيمة كل الفواتير الرسمية الصادرة للكافيهات (الإيجار الشهري + عمولة الأوردرات)، ويظهر أسفله المبلغ المسدد من هذه الفواتير."
            />
          </span>
          <span style={{ fontSize: 16 }}>📑</span>
        </div>
        <div style={{ fontSize: 22, fontWeight: 900, color: '#251710', margin: '6px 0 4px' }}>
          {formatEGP(totalBilled)} ج.م
        </div>
        <div style={{ fontSize: 11.5, color: '#8c7662' }}>
          المسدد منها: <strong>{formatEGP(invoicesPaid)} ج.م</strong> ({invoicesTotalCount} فاتورة)
        </div>
      </div>

      {/* Card 4: Invoice Collection Efficiency */}
      <div style={{ ...kpiCardStyle, borderTop: '3px solid #0284c7' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span style={{ ...kpiLabelStyle, display: 'inline-flex', alignItems: 'center', gap: 5 }}>
            كفاءة سداد الفواتير
            <MetricInfoTip
              title="نسبة تحصيل الفواتير"
              description="النسبة المئوية للمبالغ المسددة مقارنة بإجمالي قيمة الفواتير الصادرة (المسدد ÷ إجمالي الفواتير × 100)."
            />
          </span>
          <span style={{ fontSize: 16 }}>📈</span>
        </div>
        <div style={{ fontSize: 22, fontWeight: 900, color: '#0284c7', margin: '6px 0 4px' }}>
          {collectionRate}%
        </div>
        <div style={{ width: '100%', height: 6, background: '#e0f2fe', borderRadius: 4, overflow: 'hidden', marginTop: 4 }}>
          <div style={{ width: `${collectionRate}%`, height: '100%', background: '#0284c7', borderRadius: 4 }} />
        </div>
      </div>
    </div>
  );
}
