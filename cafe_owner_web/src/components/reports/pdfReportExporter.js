import { formatEGP } from '../cafe-details/styles.js';

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function openStatisticalPdfReport({ earningsData, reportYear, reportMonth, cafeLabel }) {
  const { totals = {}, breakdown = {}, report = [], monthlyTrend = [] } = earningsData || {};
  const periodTitle = reportMonth
    ? `شهر ${String(reportMonth).padStart(2, '0')} / ${reportYear}`
    : `السنة المالية ${reportYear}`;

  const totalCollected = Number(totals.totalCollected || 0);
  const subs = Number(breakdown.subscriptionsCollected || 0);
  const fees = Number(breakdown.orderFeesCollected || 0);
  const settlements = Number(breakdown.settlementsCollected || 0);
  const denom = Math.max(1, subs + fees + settlements);

  const cafesRows = report
    .map(
      (r) => `
      <tr>
        <td><strong>${escapeHtml(r.cafeName)}</strong></td>
        <td>${formatEGP(r.ordersCount || 0)}</td>
        <td>${formatEGP(r.grossOrders || 0)} ج.م</td>
        <td>${formatEGP(r.platformOrderFees || 0)} ج.م</td>
        <td>${formatEGP(r.contractMonthlyFee || 0)} ج.م (${escapeHtml(r.contractCommission || '0%')})</td>
        <td><strong>${formatEGP(r.totalCollected || 0)} ج.م</strong></td>
        <td style="color:${Number(r.totalOutstanding || 0) > 0 ? '#dc2626' : '#166534'}">${formatEGP(r.totalOutstanding || 0)} ج.م</td>
      </tr>`
    )
    .join('');

  const monthlyRows = monthlyTrend
    .map(
      (m) => `
      <tr>
        <td>${escapeHtml(m.month)}</td>
        <td>${formatEGP(m.ordersCount || 0)}</td>
        <td>${formatEGP(m.grossSales || 0)} ج.م</td>
        <td>${formatEGP(m.orderFees || 0)} ج.م</td>
        <td><strong>${formatEGP(m.collected || 0)} ج.م</strong></td>
      </tr>`
    )
    .join('');

  const html = `<!doctype html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="utf-8" />
  <title>تقرير أرباح منصة CupBack - ${escapeHtml(periodTitle)}</title>
  <style>
    body { font-family: 'Cairo', 'Segoe UI', Tahoma, sans-serif; color: #251710; margin: 28px; background: #fff; }
    .header { display: flex; justify-content: space-between; align-items: center; border-bottom: 3px solid #251710; padding-bottom: 14px; margin-bottom: 20px; }
    .title { font-size: 22px; font-weight: 900; margin: 0; }
    .sub { font-size: 12px; color: #7c6858; margin-top: 4px; }
    .grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 12px; margin-bottom: 20px; }
    .card { border: 1px solid #e6dacd; border-radius: 10px; padding: 12px 14px; background: #faf7f4; }
    .card-label { font-size: 11px; color: #7c6858; font-weight: 700; }
    .card-val { font-size: 18px; font-weight: 900; margin-top: 4px; }
    .section { margin-bottom: 22px; }
    .section h3 { font-size: 15px; margin: 0 0 10px; border-right: 4px solid #b96d3c; padding-right: 8px; }
    .bar-wrap { height: 14px; border-radius: 8px; overflow: hidden; display: flex; background: #f3ebe3; margin: 8px 0; }
    table { width: 100%; border-collapse: collapse; font-size: 11.5px; }
    th, td { border: 1px solid #e6dacd; padding: 7px 9px; text-align: right; }
    th { background: #f5eee6; font-weight: 800; }
    @media print { body { margin: 12px; } .no-print { display: none; } }
  </style>
</head>
<body>
  <div class="header">
    <div>
      <h1 class="title">☕ تقرير أرباح وإحصائيات منصة CupBack</h1>
      <div class="sub">الفترة: ${escapeHtml(periodTitle)} • النطاق: ${escapeHtml(cafeLabel || 'جميع الكافيهات')} • تاريخ الإصدار: ${new Date().toISOString().slice(0, 10)}</div>
    </div>
    <button class="no-print" onclick="window.print()" style="padding:8px 16px;background:#251710;color:#fff;border:0;border-radius:8px;cursor:pointer;font-weight:700;">🖨️ طباعة / حفظ PDF</button>
  </div>

  <div class="grid">
    <div class="card"><div class="card-label">إجمالي مبيعات الكافيهات (GMV)</div><div class="card-val">${formatEGP(totals.grossOrders || 0)} ج.م</div></div>
    <div class="card"><div class="card-label">عمولات ورسوم الأوردرات</div><div class="card-val" style="color:#b96d3c">${formatEGP(totals.platformOrderFees || 0)} ج.م</div></div>
    <div class="card"><div class="card-label">المحصل الفعلي بالخزينة</div><div class="card-val" style="color:#166534">${formatEGP(totalCollected)} ج.م</div></div>
    <div class="card"><div class="card-label">المتبقي كديون فواتير</div><div class="card-val" style="color:#dc2626">${formatEGP(totals.totalOutstanding || 0)} ج.م</div></div>
  </div>

  <div class="section">
    <h3>توزيع مصادر الدخل المحصل</h3>
    <div class="bar-wrap">
      <div style="width:${Math.round((subs / denom) * 100)}%;background:#166534"></div>
      <div style="width:${Math.round((fees / denom) * 100)}%;background:#b96d3c"></div>
      <div style="width:${Math.round((settlements / denom) * 100)}%;background:#0284c7"></div>
    </div>
    <div style="display:flex;gap:18px;font-size:12px;">
      <span>🟢 اشتراكات شهرية: <strong>${formatEGP(subs)} ج.م</strong> (${Math.round((subs / denom) * 100)}%)</span>
      <span>🟠 عمولة طلبات: <strong>${formatEGP(fees)} ج.م</strong> (${Math.round((fees / denom) * 100)}%)</span>
      <span>🔵 تسويات شاملة ومخصصة: <strong>${formatEGP(settlements)} ج.م</strong> (${Math.round((settlements / denom) * 100)}%)</span>
    </div>
  </div>

  <div class="section">
    <h3>الأداء المالي حسب الكافيه</h3>
    <table>
      <thead>
        <tr>
          <th>الكافيه</th>
          <th>الطلبات</th>
          <th>المبيعات (GMV)</th>
          <th>رسوم الأوردرات</th>
          <th>شروط العقد</th>
          <th>المحصل</th>
          <th>المتبقي</th>
        </tr>
      </thead>
      <tbody>${cafesRows}</tbody>
    </table>
  </div>

  <div class="section">
    <h3>المسار الشهري لسنة ${escapeHtml(reportYear)}</h3>
    <table>
      <thead>
        <tr>
          <th>الشهر</th>
          <th>الطلبات</th>
          <th>مبيعات الكافيهات</th>
          <th>عمولات ورسوم الأوردرات</th>
          <th>المحصل بالخزينة</th>
        </tr>
      </thead>
      <tbody>${monthlyRows}</tbody>
    </table>
  </div>
</body>
</html>`;

  const win = window.open('', '_blank', 'width=1024,height=760');
  if (!win) return;
  win.document.open();
  win.document.write(html);
  win.document.close();
  win.focus();
}
