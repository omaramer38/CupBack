import {
  kpiGridStyle,
  kpiCardStyle,
  kpiLabelStyle,
  trendUpBadgeStyle,
  trendDownBadgeStyle,
  neutralBadgeStyle,
  feeRateBadgeStyle,
  vipBadgeStyle,
  progressBarContainerStyle,
  progressBarFillStyle,
  formatCommissionRate,
  formatEGP
} from './styles.js';

export default function CafeKpiStrip({
  cafe,
  activeContract,
  trend,
  totalSales,
  platformRevenue,
  netCafeProfit,
  totalRemainingDue,
  totalCustomersCount,
  vipCustomersCount,
  storageUsage
}) {
  const storageMb = Number(storageUsage?.totalMb ?? 0);
  const quotaMb = Number(storageUsage?.quotaMb ?? 100);
  const storagePercent = Math.min(100, Math.round((storageMb / (quotaMb || 100)) * 100));
  const commissionLabel = formatCommissionRate(activeContract);
  const fixedFee = Number(activeContract?.fixedFeePerOrder ?? 0);
  const hasPrev = Boolean(trend?.hasPreviousPeriod);

  return (
    <div style={kpiGridStyle}>
      {/* KPI 1: مبيعات الكافيه (GMV) */}
      <div style={kpiCardStyle}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
          <span style={kpiLabelStyle}>إجمالي مبيعات الكافيه (GMV)</span>
          {hasPrev ? (
            trend.isUp ? (
              <span style={trendUpBadgeStyle}>▲ +{trend.growthPercent}% صعود</span>
            ) : (
              <span style={trendDownBadgeStyle}>▼ -{trend.growthPercent}% هبوط</span>
            )
          ) : (
            <span style={neutralBadgeStyle}>أول فترة مسجلة</span>
          )}
        </div>
        <div style={{ fontSize: 24, fontWeight: 900, color: '#251710', marginTop: 8 }}>
          {formatEGP(totalSales)} <span style={{ fontSize: 13, fontWeight: 700, color: '#7c6858' }}>ج.م</span>
        </div>
        <div style={{ fontSize: 11, color: hasPrev ? (trend.isUp ? '#15803d' : '#dc2626') : '#7c6858', marginTop: 4, fontWeight: 700 }}>
          {hasPrev
            ? (trend.isUp ? '📈 نمو في المبيعات عن الشهر السابق' : '📉 تراجع في المبيعات عن الشهر السابق')
            : 'ℹ️ لا توجد بيانات شهر سابق للمقارنة بعد'}
        </div>
      </div>

      {/* KPI 2: ربح المنصة والمستحقات */}
      <div style={kpiCardStyle}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
          <span style={kpiLabelStyle}>ربح المنصة (العمولة + الرسوم)</span>
          <span style={feeRateBadgeStyle}>
            {commissionLabel} + {fixedFee} ج.م/طلب
          </span>
        </div>
        <div style={{ fontSize: 24, fontWeight: 900, color: '#b96d3c', marginTop: 8 }}>
          {formatEGP(platformRevenue)} <span style={{ fontSize: 13, fontWeight: 700, color: '#7c6858' }}>ج.م</span>
        </div>
        {(cafe.commissionRevenue !== undefined || cafe.fixedFeesRevenue !== undefined) && (
          <div style={{ fontSize: 10.5, color: '#8c7b6d', marginTop: 2 }}>
            عمولة مسجلة: {formatEGP(cafe.commissionRevenue || 0)} ج.م + رسوم طلبات: {formatEGP(cafe.fixedFeesRevenue || 0)} ج.م
          </div>
        )}
        <div style={{ fontSize: 11, color: '#7c6858', marginTop: 4, display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 4 }}>
          <span>صافي الكافيه: <strong>{formatEGP(netCafeProfit)} ج.م</strong></span>
          <span style={{ color: totalRemainingDue > 0 ? '#dc2626' : '#15803d', fontWeight: 800 }}>
            {totalRemainingDue > 0 ? `مستحق بالفواتير: ${formatEGP(totalRemainingDue)} ج.م` : 'الفواتير مسددة ✓'}
          </span>
        </div>
      </div>

      {/* KPI 3: زبائن الكافيه والطلبات الفعلية */}
      <div style={kpiCardStyle}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
          <span style={kpiLabelStyle}>إجمالي زبائن الكافيه</span>
          <span style={vipBadgeStyle}>👑 {vipCustomersCount} عميل VIP</span>
        </div>
        <div style={{ fontSize: 24, fontWeight: 900, color: '#15803d', marginTop: 8 }}>
          {totalCustomersCount} <span style={{ fontSize: 13, fontWeight: 700, color: '#7c6858' }}>زبون مسجل</span>
        </div>
        <div style={{ fontSize: 11, color: '#7c6858', marginTop: 4 }}>
          عدد الطلبات المنفذة: <strong>{Number(cafe.ordersCount || 0).toLocaleString()} أوردر</strong>
        </div>
      </div>

      {/* KPI 4: استهلاك الوسائط التقديري */}
      <div style={kpiCardStyle}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
          <span style={kpiLabelStyle}>الوسائط والمساحة (تقديري)</span>
          <span style={{ fontSize: 11, fontWeight: 800, color: storagePercent > 80 ? '#dc2626' : '#15803d' }}>
            {storagePercent}% مستهلكة
          </span>
        </div>
        <div style={{ fontSize: 24, fontWeight: 900, color: '#251710', marginTop: 8 }}>
          {storageMb} <span style={{ fontSize: 13, fontWeight: 700, color: '#7c6858' }}>MB / {quotaMb} MB</span>
        </div>
        <div style={progressBarContainerStyle}>
          <div style={{ ...progressBarFillStyle, width: `${storagePercent}%`, background: storagePercent > 80 ? '#dc2626' : '#b96d3c' }} />
        </div>
        <div style={{ fontSize: 10.5, color: '#8c7b6d', marginTop: 4 }}>
          {Number(storageUsage?.totalFiles ?? 0)} ملف وميديا مسجل
        </div>
      </div>
    </div>
  );
}
