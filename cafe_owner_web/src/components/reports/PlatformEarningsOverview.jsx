import {
  kpiGridStyle,
  kpiCardStyle,
  kpiLabelStyle,
  sectionBoxStyle,
  sectionHeadingStyle,
  formatEGP
} from '../cafe-details/styles.js';
import MetricInfoTip from '../common/MetricInfoTip.jsx';

export default function PlatformEarningsOverview({ totals = {}, breakdown = {}, monthlyTrend = [], reportYear }) {
  const subs = Number(breakdown.subscriptionsCollected || 0);
  const fees = Number(breakdown.orderFeesCollected || 0);
  const settlements = Number(breakdown.settlementsCollected || 0);
  const breakdownTotal = Math.max(1, subs + fees + settlements);
  const subsPct = Math.round((subs / breakdownTotal) * 100);
  const feesPct = Math.round((fees / breakdownTotal) * 100);
  const settlePct = Math.max(0, 100 - subsPct - feesPct);

  const maxMonthlyVal = Math.max(
    1,
    ...monthlyTrend.map((m) => Math.max(Number(m.collected || 0), Number(m.orderFees || 0)))
  );

  return (
    <div style={{ display: 'grid', gap: 18 }}>
      {/* 1. 4 Responsive KPI Cards */}
      <div style={kpiGridStyle}>
        <div style={{ ...kpiCardStyle, borderTop: '3px solid #251710' }}>
          <div style={{ ...kpiLabelStyle, display: 'inline-flex', alignItems: 'center', gap: 5 }}>
            إجمالي مبيعات الكافيهات (GMV)
            <MetricInfoTip
              title="إجمالي مبيعات الكافيهات"
              description="مجموع قيمة الأوردرات الفعلية عبر التطبيق خلال الفترة المختارة (لا يشمل الأوردرات المرفوضة)."
            />
          </div>
          <div style={{ fontSize: 23, fontWeight: 900, color: '#251710', marginTop: 6 }}>
            {formatEGP(totals.grossOrders || 0)} <span style={{ fontSize: 12, color: '#7c6858' }}>ج.م</span>
          </div>
          <div style={{ fontSize: 11, color: '#7c6858', marginTop: 4 }}>
            إجمالي الطلبات المسجلة: <strong>{Number(totals.ordersCount || 0).toLocaleString()} أوردر</strong>
          </div>
        </div>

        <div style={{ ...kpiCardStyle, borderTop: '3px solid #b96d3c' }}>
          <div style={{ ...kpiLabelStyle, display: 'inline-flex', alignItems: 'center', gap: 5 }}>
            عمولات ورسوم الأوردرات
            <MetricInfoTip
              title="عمولات الأوردرات واشتراكات العقود"
              description="إجمالي النسب والرسوم الثابتة المستحقة للمنصة عن الأوردرات خلال الفترة، ويظهر أسفله إجمالي الالتزام الشهري الثابت لعقود الكافيهات."
            />
          </div>
          <div style={{ fontSize: 23, fontWeight: 900, color: '#b96d3c', marginTop: 6 }}>
            {formatEGP(totals.platformOrderFees || 0)} <span style={{ fontSize: 12, color: '#7c6858' }}>ج.م</span>
          </div>
          <div style={{ fontSize: 11, color: '#7c6858', marginTop: 4 }}>
            التزام الاشتراكات الشهرية: <strong>{formatEGP(totals.monthlyCommittedRent || 0)} ج.م/شهر</strong>
          </div>
        </div>

        <div style={{ ...kpiCardStyle, borderTop: '3px solid #166534' }}>
          <div style={{ ...kpiLabelStyle, display: 'inline-flex', alignItems: 'center', gap: 5 }}>
            المحصل الفعلي بالخزينة
            <MetricInfoTip
              title="إجمالي الكاش المحصل بالخزينة"
              description="مجموع المبالغ النقدية (الكاش) المحصلة فعلياً بسندات قبض سارية خلال الفترة المختارة."
            />
          </div>
          <div style={{ fontSize: 23, fontWeight: 900, color: '#166534', marginTop: 6 }}>
            {formatEGP(totals.totalCollected || 0)} <span style={{ fontSize: 12, color: '#7c6858' }}>ج.م</span>
          </div>
          <div style={{ fontSize: 11, color: '#7c6858', marginTop: 4 }}>
            من إجمالي مطالبات: <strong>{formatEGP(totals.totalBilled || 0)} ج.م</strong>
          </div>
        </div>

        <div style={{ ...kpiCardStyle, borderTop: '3px solid #dc2626' }}>
          <div style={{ ...kpiLabelStyle, display: 'inline-flex', alignItems: 'center', gap: 5 }}>
            المتبقي كديون فواتير
            <MetricInfoTip
              title="المتبقي على الكافيهات"
              description="إجمالي المبالغ المتبقية غير المسددة من الفواتير الصادرة خلال الفترة المختارة."
            />
          </div>
          <div style={{ fontSize: 23, fontWeight: 900, color: Number(totals.totalOutstanding || 0) > 0 ? '#dc2626' : '#166534', marginTop: 6 }}>
            {formatEGP(totals.totalOutstanding || 0)} <span style={{ fontSize: 12, color: '#7c6858' }}>ج.م</span>
          </div>
          <div style={{ fontSize: 11, color: '#7c6858', marginTop: 4 }}>
            {Number(totals.totalOutstanding || 0) > 0 ? 'مستحقات فواتير قيد التحصيل' : 'جميع الفواتير مسددة ✓'}
          </div>
        </div>
      </div>

      {/* 2. Revenue Breakdown Card */}
      <div style={sectionBoxStyle}>
        <h3 style={sectionHeadingStyle}>💰 توزيع مصادر الدخل المحصل للمنصة</h3>
        <div style={{ height: 14, borderRadius: 8, overflow: 'hidden', display: 'flex', background: '#f3ebe3', margin: '14px 0 12px' }}>
          {subs + fees + settlements > 0 && (
            <>
              <div style={{ width: `${subsPct}%`, background: '#166534', transition: 'width 0.3s ease' }} title={`اشتراكات: ${subsPct}%`} />
              <div style={{ width: `${feesPct}%`, background: '#b96d3c', transition: 'width 0.3s ease' }} title={`عمولة طلبات: ${feesPct}%`} />
              <div style={{ width: `${settlePct}%`, background: '#0284c7', transition: 'width 0.3s ease' }} title={`تسويات شاملة: ${settlePct}%`} />
            </>
          )}
        </div>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 12 }}>
          <div style={{ background: '#f0fdf4', padding: '10px 14px', borderRadius: 10, border: '1px solid #bbf7d0' }}>
            <div style={{ fontSize: 11.5, color: '#166534', fontWeight: 700 }}>🏢 اشتراكات وإيجارات شهرية ({subsPct}%)</div>
            <div style={{ fontSize: 17, fontWeight: 900, color: '#166534', marginTop: 3 }}>{formatEGP(subs)} ج.م</div>
          </div>
          <div style={{ background: '#fdf6f0', padding: '10px 14px', borderRadius: 10, border: '1px solid #f0d7c3' }}>
            <div style={{ fontSize: 11.5, color: '#b96d3c', fontWeight: 700 }}>📦 عمولات ورسوم الأوردرات ({feesPct}%)</div>
            <div style={{ fontSize: 17, fontWeight: 900, color: '#b96d3c', marginTop: 3 }}>{formatEGP(fees)} ج.م</div>
          </div>
          <div style={{ background: '#eff6ff', padding: '10px 14px', borderRadius: 10, border: '1px solid #bfdbfe' }}>
            <div style={{ fontSize: 11.5, color: '#1d4ed8', fontWeight: 700 }}>💎 تسويات شاملة ومخصصة ({settlePct}%)</div>
            <div style={{ fontSize: 17, fontWeight: 900, color: '#1d4ed8', marginTop: 3 }}>{formatEGP(settlements)} ج.م</div>
          </div>
        </div>
      </div>

      {/* 3. Monthly Earnings Visual Bar Chart */}
      <div style={sectionBoxStyle}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginBottom: 14 }}>
          <div>
            <h3 style={sectionHeadingStyle}>📈 المسار الشهري لأرباح وتحصيلات المنصة — سنة {reportYear}</h3>
            <p style={{ margin: '3px 0 0', fontSize: 12, color: '#7c6858' }}>
              مقارنة شهرية بين عمولات الأوردرات المسجلة والمبالغ المحصلة فعلياً بالخزينة
            </p>
          </div>
          <div style={{ display: 'flex', gap: 12, fontSize: 11.5, fontWeight: 700 }}>
            <span style={{ color: '#166534' }}>■ محصل بالخزينة</span>
            <span style={{ color: '#b96d3c' }}>■ عمولة أوردرات</span>
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(12, minmax(46px, 1fr))', gap: 8, overflowX: 'auto', paddingBottom: 6, alignItems: 'end', minHeight: 190 }}>
          {monthlyTrend.map((m) => {
            const colH = Math.round((Number(m.collected || 0) / maxMonthlyVal) * 120);
            const feeH = Math.round((Number(m.orderFees || 0) / maxMonthlyVal) * 120);
            const monthNum = String(m.month || '').split('-')[1] || m.month;

            return (
              <div key={m.month} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 6 }}>
                <div style={{ fontSize: 10, color: '#7c6858', fontWeight: 700, whiteSpace: 'nowrap' }}>
                  {Number(m.collected || 0) > 0 ? formatEGP(m.collected) : '—'}
                </div>
                <div style={{ display: 'flex', alignItems: 'flex-end', gap: 3, height: 126, background: '#faf7f4', padding: '4px 6px', borderRadius: 8, border: '1px solid #f0e6dc' }}>
                  <div
                    style={{ width: 11, height: Math.max(colH, Number(m.collected) > 0 ? 4 : 0), background: '#166534', borderRadius: '4px 4px 0 0' }}
                    title={`${m.month} - محصل: ${formatEGP(m.collected)} ج.م`}
                  />
                  <div
                    style={{ width: 11, height: Math.max(feeH, Number(m.orderFees) > 0 ? 4 : 0), background: '#b96d3c', borderRadius: '4px 4px 0 0' }}
                    title={`${m.month} - عمولة أوردرات: ${formatEGP(m.orderFees)} ج.م`}
                  />
                </div>
                <div dir="ltr" style={{ fontSize: 11, fontWeight: 800, color: '#251710' }}>{monthNum}</div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
