import { useState, useMemo } from 'react';
import {
  subTabsNavStyle,
  subTabBtnStyle,
  sortSelectStyle,
  backBtnStyle,
  primaryCollectBtnStyle,
  exportRowsToCsv
} from '../cafe-details/styles.js';
import PlatformEarningsOverview from './PlatformEarningsOverview.jsx';
import CafesPerformanceTable from './CafesPerformanceTable.jsx';
import SaasDiscountsReport from './SaasDiscountsReport.jsx';
import { openStatisticalPdfReport } from './pdfReportExporter.js';

export default function ReportsTab({
  earningsData,
  cafes = [],
  areas = [],
  reportYear,
  setReportYear,
  reportMonth,
  setReportMonth,
  areaFilter = 'ALL',
  setAreaFilter,
  cafeFilter = 'ALL',
  setCafeFilter,
  reportPage = 1,
  setReportPage,
}) {
  const [subTab, setSubTab] = useState('overview'); // 'overview' | 'cafes' | 'discounts'

  const filteredReport = earningsData?.report || [];
  const totalCount = Number(earningsData?.totalCount ?? filteredReport.length);
  const totalPages = Math.max(1, Math.ceil(totalCount / 25));
  const effectiveTotals = earningsData?.totals || {
    grossOrders: 0,
    ordersCount: 0,
    platformOrderFees: 0,
    totalBilled: 0,
    totalCollected: 0,
    totalOutstanding: 0,
    monthlyCommittedRent: 0,
  };

  const yearOptions = useMemo(() => {
    const cur = new Date().getFullYear();
    return [String(cur), String(cur - 1), String(cur - 2)];
  }, []);

  const selectedCafeName = cafeFilter === 'ALL'
    ? 'جميع الكافيهات'
    : (cafes.find((c) => c.id === cafeFilter)?.nameAr || filteredReport.find((r) => r.cafeId === cafeFilter)?.cafeName || cafeFilter);

  function handleExportCsv() {
    exportRowsToCsv(
      `cupback_earnings_${reportYear}_${reportMonth || 'all'}.csv`,
      ['الكافيه', 'عدد الطلبات', 'مبيعات الكافيه (GMV)', 'عمولات ورسوم الأوردرات', 'الاشتراك الشهري', 'نسبة العقد', 'المحصل بالخزينة', 'المتبقي (فواتير)'],
      filteredReport.map((r) => [
        r.cafeName,
        r.ordersCount || 0,
        r.grossOrders || 0,
        r.platformOrderFees || 0,
        r.contractMonthlyFee || 0,
        r.contractCommission || '0%',
        r.totalCollected || 0,
        r.totalOutstanding || 0
      ])
    );
  }

  return (
    <div style={{ display: 'grid', gap: 18, minWidth: 0, maxWidth: '100%' }}>
      {/* Header + Filters + PDF & CSV Export */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <h2 style={{ margin: 0, fontSize: 20, color: '#251710', fontWeight: 900 }}>
            📊 تقارير أرباح المنصة والنمو المالي
          </h2>
          <p style={{ margin: '3px 0 0', fontSize: 12.5, color: '#7c6858' }}>
            تحليل مصادر دخل المنصة (اشتراكات وعمولات)، أداء الكافيهات، وتصدير تقارير إحصائية
          </p>
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          {areas.length > 0 && (
            <select value={areaFilter} onChange={(e) => setAreaFilter(e.target.value)} style={sortSelectStyle}>
              <option value="ALL">جميع المناطق ({areas.length})</option>
              {areas.map((a) => (
                <option key={a.id} value={a.id}>{a.cityNameAr} - {a.nameAr}</option>
              ))}
            </select>
          )}

          <select value={cafeFilter} onChange={(e) => setCafeFilter(e.target.value)} style={sortSelectStyle}>
            <option value="ALL">جميع الكافيهات ({cafes.length})</option>
            {cafes.map((c) => (
              <option key={c.id} value={c.id}>{c.nameAr || c.name}</option>
            ))}
          </select>

          <select value={reportYear} onChange={(e) => setReportYear(e.target.value)} style={sortSelectStyle}>
            {yearOptions.map((y) => (
              <option key={y} value={y}>سنة {y}</option>
            ))}
          </select>

          <select value={reportMonth} onChange={(e) => setReportMonth(e.target.value)} style={sortSelectStyle}>
            <option value="">كافة الشهور</option>
            <option value="1">يناير (01)</option>
            <option value="2">فبراير (02)</option>
            <option value="3">مارس (03)</option>
            <option value="4">أبريل (04)</option>
            <option value="5">مايو (05)</option>
            <option value="6">يونيو (06)</option>
            <option value="7">يوليو (07)</option>
            <option value="8">أغسطس (08)</option>
            <option value="9">سبتمبر (09)</option>
            <option value="10">أكتوبر (10)</option>
            <option value="11">نوفمبر (11)</option>
            <option value="12">ديسمبر (12)</option>
          </select>

          <button
            type="button"
            onClick={() =>
              openStatisticalPdfReport({
                earningsData: { ...earningsData, totals: effectiveTotals, report: filteredReport },
                reportYear,
                reportMonth,
                cafeLabel: selectedCafeName
              })
            }
            style={primaryCollectBtnStyle}
            title="فتح وطباعة أو حفظ التقرير الإحصائي كـ PDF"
          >
            📄 تصدير PDF إحصائي
          </button>

          <button type="button" onClick={handleExportCsv} style={backBtnStyle}>
            ⬇ تصدير CSV
          </button>
        </div>
      </div>

      {/* Sub-Tabs */}
      <div style={subTabsNavStyle}>
        <button type="button" onClick={() => setSubTab('overview')} style={subTabBtnStyle(subTab === 'overview')}>
          📊 أرباح المنصة والنمو
        </button>
        <button type="button" onClick={() => setSubTab('cafes')} style={subTabBtnStyle(subTab === 'cafes')}>
          🏢 أداء الكافيهات المالي ({totalCount})
        </button>
        <button type="button" onClick={() => setSubTab('discounts')} style={subTabBtnStyle(subTab === 'discounts')}>
          🏷️ تقرير الخصومات والعروض
        </button>
      </div>

      {subTab === 'overview' && (
        <PlatformEarningsOverview
          totals={effectiveTotals}
          breakdown={earningsData?.breakdown}
          monthlyTrend={earningsData?.monthlyTrend || []}
          reportYear={reportYear}
        />
      )}

      {subTab === 'cafes' && (
        <div style={{ display: 'grid', gap: 12 }}>
          <CafesPerformanceTable report={filteredReport} />
          {totalCount > 0 && setReportPage && (
            <div style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: 10,
              padding: '10px 14px',
              background: '#fff',
              borderRadius: 10,
              border: '1px solid #ede3da',
            }}>
              <span style={{ fontSize: 12, color: '#7c6858', fontWeight: 600 }}>
                عرض {filteredReport.length} من أصل {totalCount} كافيه (صفحة {reportPage} من {totalPages})
              </span>
              {totalPages > 1 && (
                <div style={{ display: 'flex', gap: 8 }}>
                  <button
                    type="button"
                    disabled={reportPage <= 1}
                    onClick={() => setReportPage((p) => Math.max(1, p - 1))}
                    style={{ ...backBtnStyle, opacity: reportPage <= 1 ? 0.5 : 1, cursor: reportPage <= 1 ? 'not-allowed' : 'pointer' }}
                  >
                    السابق
                  </button>
                  <button
                    type="button"
                    disabled={reportPage >= totalPages}
                    onClick={() => setReportPage((p) => Math.min(totalPages, p + 1))}
                    style={{ ...backBtnStyle, opacity: reportPage >= totalPages ? 0.5 : 1, cursor: reportPage >= totalPages ? 'not-allowed' : 'pointer' }}
                  >
                    التالي
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {subTab === 'discounts' && <SaasDiscountsReport cafeId={cafeFilter} />}
    </div>
  );
}
