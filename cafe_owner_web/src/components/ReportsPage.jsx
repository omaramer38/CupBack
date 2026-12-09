import React, { useEffect, useMemo, useState } from 'react';
import { exportSalesToExcel, exportSalesToCSV } from '../utils/exporters.js';
import { getCafeSalesReport } from '../utils/api.js';

const formatCurrency = (num, lang = 'ar') => {
  const isAr = lang === 'ar';
  const val = Number(num || 0);
  return `${val.toLocaleString(isAr ? 'ar-EG' : 'en-US', { maximumFractionDigits: 2 })} ${isAr ? 'ج.م' : 'EGP'}`;
};

const formatCount = (num, lang = 'ar') => {
  const isAr = lang === 'ar';
  return Number(num || 0).toLocaleString(isAr ? 'ar-EG' : 'en-US');
};

function getTodayCairo() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Cairo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

function formatDateLabel(ymd, lang = 'ar') {
  if (!ymd || !/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return ymd || '';
  const dt = new Date(`${ymd}T12:00:00Z`);
  if (Number.isNaN(dt.getTime())) return ymd;
  return new Intl.DateTimeFormat(lang === 'ar' ? 'ar-EG' : 'en-US', {
    timeZone: 'UTC',
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  }).format(dt);
}

const RANGE_LABELS = {
  اليوم: { ar: 'اليوم', en: 'Today' },
  Today: { ar: 'اليوم', en: 'Today' },
  أمس: { ar: 'أمس', en: 'Yesterday' },
  Yesterday: { ar: 'أمس', en: 'Yesterday' },
  'آخر ٧ أيام': { ar: 'آخر ٧ أيام', en: 'Last 7 Days' },
  'Last 7 Days': { ar: 'آخر ٧ أيام', en: 'Last 7 Days' },
  'هذا الشهر': { ar: 'هذا الشهر', en: 'This Month' },
  'This Month': { ar: 'هذا الشهر', en: 'This Month' },
  'فترة مخصصة': { ar: 'فترة مخصصة', en: 'Custom' },
  Custom: { ar: 'فترة مخصصة', en: 'Custom' },
};

function getRangeLabel(rawRange, lang = 'ar') {
  const entry = RANGE_LABELS[rawRange];
  if (!entry) return rawRange || '';
  return lang === 'ar' ? entry.ar : entry.en;
}

function formatShortOrderId(id) {
  const s = String(id || '');
  if (s.length <= 14) return s;
  return `${s.slice(0, 8)}…`;
}

const EMPTY_REPORT = {
  from: '',
  to: '',
  summary: {
    gross: 0,
    discounts: 0,
    net: 0,
    ordersCount: 0,
    avgOrder: 0,
    cashTotal: 0,
    digitalTotal: 0,
    cashCount: 0,
    digitalCount: 0,
  },
  trendDataPoints: [],
  topProducts: [],
  transactions: [],
  transactionsPagination: { total: 0, limit: 25, offset: 0, hasMore: false },
};

export default function ReportsPage({
  range = 'اليوم',
  setRange,
  notify,
  lang = 'ar',
  setActive,
  cafeId,
  cafeName = '',
  cafeNameEn = '',
  branchName = '',
  ownerName = '',
  refreshTrigger = 0,
}) {
  const isAr = lang === 'ar';
  const todayCairo = useMemo(() => getTodayCairo(), []);

  const [selectedRange, setSelectedRange] = useState('هذا الشهر');
  const [fromDate, setFromDate] = useState(`${todayCairo.slice(0, 7)}-01`);
  const [toDate, setToDate] = useState(todayCairo);
  const [paymentMethod, setPaymentMethod] = useState('all');
  const [appliedFilters, setAppliedFilters] = useState({
    range: 'هذا الشهر',
    from: `${todayCairo.slice(0, 7)}-01`,
    to: todayCairo,
    paymentMethod: 'all',
  });

  const [activeTab, setActiveTab] = useState('summary'); // 'summary' | 'transactions'
  const [searchTx, setSearchTx] = useState('');
  const [debouncedSearchTx, setDebouncedSearchTx] = useState('');
  const [txOffset, setTxOffset] = useState(0);
  const [chartHoverIndex, setChartHoverIndex] = useState(null);
  const [showPrintModal, setShowPrintModal] = useState(false);
  const [selectedTx, setSelectedTx] = useState(null);

  const [reportData, setReportData] = useState(EMPTY_REPORT);
  const [loading, setLoading] = useState(false);
  const [reportError, setReportError] = useState('');

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearchTx(searchTx.trim());
    }, 250);
    return () => clearTimeout(timer);
  }, [searchTx]);

  useEffect(() => {
    if (!showPrintModal && !selectedTx) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        setSelectedTx(null);
        setShowPrintModal(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showPrintModal, selectedTx]);

  const handleRangeChange = (newRange) => {
    setSelectedRange(newRange);
    if (setRange) setRange(newRange);
  };

  const handleApplyFilters = () => {
    let validFrom = fromDate;
    let validTo = toDate;

    if (selectedRange === 'فترة مخصصة' || selectedRange === 'Custom') {
      if (validFrom > validTo) {
        validTo = fromDate;
        validFrom = toDate;
        setFromDate(validFrom);
        setToDate(validTo);
        notify?.(isAr ? 'تنبيه: تم تصحيح ترتيب التواريخ تلقائياً' : 'Date range was automatically corrected');
      }
    }

    setTxOffset(0);
    setAppliedFilters({
      range: selectedRange,
      from: validFrom,
      to: validTo,
      paymentMethod,
    });
  };

  const handleResetFilters = () => {
    setSelectedRange('هذا الشهر');
    if (setRange) setRange('هذا الشهر');
    setFromDate(`${todayCairo.slice(0, 7)}-01`);
    setToDate(todayCairo);
    setPaymentMethod('all');
    setSearchTx('');
    setTxOffset(0);
    setAppliedFilters({
      range: 'هذا الشهر',
      from: `${todayCairo.slice(0, 7)}-01`,
      to: todayCairo,
      paymentMethod: 'all',
    });
    notify?.(isAr ? 'تمت إعادة ضبط فلاتر التقرير إلى هذا الشهر' : 'Filters reset to This Month');
  };

  useEffect(() => {
    if (!cafeId) return;
    let active = true;
    setLoading(true);
    setReportError('');
    getCafeSalesReport(cafeId, {
      range: appliedFilters.range,
      from: appliedFilters.from,
      to: appliedFilters.to,
      paymentMethod: appliedFilters.paymentMethod,
      search: activeTab === 'transactions' ? debouncedSearchTx : '',
      limit: 25,
      offset: activeTab === 'transactions' ? txOffset : 0,
      includeTransactions: activeTab === 'transactions' ? '1' : '0',
    })
      .then((res) => {
        if (!active) return;
        if (res?.success && res.data) {
          setReportData(res.data);
        } else {
          setReportError(res?.error || (isAr ? 'تعذر تحميل التقرير' : 'Failed to load report'));
        }
      })
      .catch((err) => {
        if (active) setReportError(err.message || (isAr ? 'تعذر تحميل التقرير' : 'Failed to load report'));
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => { active = false; };
  }, [cafeId, appliedFilters, activeTab, debouncedSearchTx, txOffset, refreshTrigger]);

  const periodSubtitle = useMemo(() => {
    if (!reportData.from && !reportData.to) return appliedFilters.range;
    const fromLabel = formatDateLabel(reportData.from, lang);
    const toLabel = formatDateLabel(reportData.to, lang);
    return reportData.from === reportData.to
      ? fromLabel
      : `${fromLabel} — ${toLabel}`;
  }, [reportData.from, reportData.to, appliedFilters.range, lang]);

  const salesMetrics = useMemo(() => ({
    summary: reportData.summary || EMPTY_REPORT.summary,
    periodSubtitle,
    trendDataPoints: reportData.trendDataPoints || [],
    topProducts: reportData.topProducts || [],
    transactions: reportData.transactions || [],
  }), [reportData, periodSubtitle]);

  const displayCafeName = isAr ? (cafeName || cafeId || '') : (cafeNameEn || cafeName || cafeId || '');
  const displayBranch = branchName || '';
  const displayOwner = ownerName || '';
  const localizedRange = getRangeLabel(appliedFilters.range, lang);

  const buildExportMetrics = async () => {
    if (salesMetrics.transactions.length > 0 || (reportData.transactionsPagination?.total || 0) === 0 || !cafeId) {
      return salesMetrics;
    }
    try {
      const fullRes = await getCafeSalesReport(cafeId, {
        range: appliedFilters.range,
        from: appliedFilters.from,
        to: appliedFilters.to,
        paymentMethod: appliedFilters.paymentMethod,
        limit: 100,
        offset: 0,
        includeTransactions: '1',
      });
      if (fullRes?.success && fullRes.data) {
        return {
          ...salesMetrics,
          transactions: fullRes.data.transactions || [],
        };
      }
    } catch {
      // Fallback cleanly to current loaded metrics if network call fails
    }
    return salesMetrics;
  };

  const handleExportExcel = async () => {
    const metrics = await buildExportMetrics();
    exportSalesToExcel(metrics, {
      cafeName: displayCafeName,
      branchName: displayBranch,
      range: localizedRange,
      lang,
      generatedBy: displayOwner,
    });
    notify?.(isAr ? 'تم تصدير تقرير المبيعات بصيغة Excel بنجاح 📊' : 'Sales report exported to Excel 📊');
  };

  const handleExportCSV = async () => {
    const metrics = await buildExportMetrics();
    exportSalesToCSV(metrics, {
      cafeName: displayCafeName,
      branchName: displayBranch,
      range: localizedRange,
      lang,
    });
    notify?.(isAr ? 'تم تنزيل ملف CSV للمبيعات بنجاح 📄' : 'Sales CSV exported 📄');
  };

  const handlePrint = () => window.print();

  const chartSvgPath = useMemo(() => {
    const points = salesMetrics.trendDataPoints;
    if (!points || points.length === 0) return { line: '', area: '', coords: [], maxAmount: 300 };
    const rawMax = Math.max(...points.map((p) => Number(p.amount) || 0), 0);
    const maxAmount = rawMax > 0 ? Math.max(rawMax, 3) : 300;
    const width = 720;
    const height = 180;
    const padding = 20;

    const coords = points.map((p, idx) => {
      const x = (idx / (points.length - 1 || 1)) * (width - padding * 2) + padding;
      const y = height - padding - ((Number(p.amount) || 0) / maxAmount) * (height - padding * 2);
      return { x, y, ...p };
    });

    let line = `M ${coords[0].x} ${coords[0].y}`;
    for (let i = 1; i < coords.length; i++) {
      const prev = coords[i - 1];
      const curr = coords[i];
      const cx = (prev.x + curr.x) / 2;
      line += ` C ${cx} ${prev.y}, ${cx} ${curr.y}, ${curr.x} ${curr.y}`;
    }

    const area = `${line} L ${coords[coords.length - 1].x} ${height} L ${coords[0].x} ${height} Z`;
    return { line, area, coords, maxAmount };
  }, [salesMetrics.trendDataPoints]);

  const xAxisPoints = useMemo(() => {
    const pts = salesMetrics.trendDataPoints;
    if (!pts || pts.length === 0) return [];
    if (pts.length <= 10) return pts.map((pt, idx) => ({ pt, idx }));
    const step = Math.ceil(pts.length / 8);
    return pts
      .map((pt, idx) => ({ pt, idx }))
      .filter(({ idx }) => idx === 0 || idx === pts.length - 1 || (idx % step === 0 && pts.length - 1 - idx >= Math.floor(step / 2)));
  }, [salesMetrics.trendDataPoints]);

  const txPagination = reportData.transactionsPagination || EMPTY_REPORT.transactionsPagination;

  return (
    <div className="reports-page-wrapper">
      {/* 1. Page Header */}
      <div className="page-heading">
        <div>
          <div className="eyebrow">{isAr ? 'الأداء المالي والتشغيلي' : 'Financial & Operational Performance'}</div>
          <h1>{isAr ? 'تقارير المبيعات والأداء' : 'Sales & Revenue Reports'}</h1>
          <p>
            {isAr
              ? 'راجع أداء كافيهك الفعلي ومبيعاتك والخصومات حسب اليوم أو الشهر أو أي فترة مخصصة.'
              : 'Review your actual cafe revenue, orders, and discounts by day, month, or custom period.'}
          </p>
        </div>

        <div className="heading-actions header-export-actions">
          <button type="button" className="export-pill-btn excel-btn" onClick={handleExportExcel}>
            📊 <span>{isAr ? 'تصدير Excel' : 'Export Excel'}</span>
          </button>
          <button type="button" className="export-pill-btn" onClick={handleExportCSV}>
            📄 <span>{isAr ? 'تصدير CSV' : 'Export CSV'}</span>
          </button>
          <button type="button" className="export-pill-btn print-btn" onClick={() => setShowPrintModal(true)}>
            🖨️ <span>{isAr ? 'طباعة / PDF' : 'Print / PDF'}</span>
          </button>
        </div>
      </div>

      {/* 2. Filter Bar */}
      <section className="panel report-filter-bar">
        <div className="filter-bar-header">
          <div className="filter-title-group">
            <span className="filter-main-icon">📅</span>
            <div>
              <strong>{isAr ? 'تصفية نطاق التقرير' : 'Filter Report Period'}</strong>
              <small>
                {isAr ? 'أرقام محسوبة مباشرة من الطلبات المكتملة' : 'Calculated directly from completed orders'}
              </small>
            </div>
          </div>

          <div className="filter-live-badge">
            <span className="live-dot" />
            <span>{loading ? (isAr ? 'جاري التحديث...' : 'Updating...') : (isAr ? 'بيانات حقيقية متصلة' : 'Live Database Data')}</span>
          </div>
        </div>

        <div className="filter-controls-grid">
          <div className="filter-group period-pills-group">
            <label className="field-label">{isAr ? 'الفترة الزمنية' : 'Timeframe'}</label>
            <div className="period-pills">
              {[
                { key: 'اليوم', keyEn: 'Today', label: isAr ? 'اليوم' : 'Today', icon: '⚡' },
                { key: 'أمس', keyEn: 'Yesterday', label: isAr ? 'أمس' : 'Yesterday', icon: '⏪' },
                { key: 'آخر ٧ أيام', keyEn: 'Last 7 Days', label: isAr ? 'آخر ٧ أيام' : 'Last 7 Days', icon: '📊' },
                { key: 'هذا الشهر', keyEn: 'This Month', label: isAr ? 'هذا الشهر' : 'This Month', icon: '🗓️' },
                { key: 'فترة مخصصة', keyEn: 'Custom', label: isAr ? 'فترة مخصصة' : 'Custom', icon: '⚙️' },
              ].map((p) => {
                const isSelected = selectedRange === p.key || selectedRange === p.keyEn;
                return (
                  <button
                    key={p.key}
                    type="button"
                    className={`period-pill-btn ${isSelected ? 'active' : ''}`}
                    onClick={() => handleRangeChange(p.key)}
                  >
                    <span>{p.icon}</span>
                    <span>{p.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="filter-group payment-filter-group">
            <label className="field-label">{isAr ? 'وسيلة التحصيل' : 'Payment Method'}</label>
            <select
              className="select-control"
              value={paymentMethod}
              onChange={(e) => setPaymentMethod(e.target.value)}
            >
              <option value="all">{isAr ? 'الكل (نقدي وإلكتروني)' : 'All (Cash & Digital)'}</option>
              <option value="cash">{isAr ? '💵 نقدي فقط' : '💵 Cash Only'}</option>
              <option value="digital">{isAr ? '💳 إلكتروني فقط' : '💳 Digital Only'}</option>
            </select>
          </div>

          {(selectedRange === 'فترة مخصصة' || selectedRange === 'Custom') && (
            <div className="filter-group custom-dates-group">
              <label className="field-label">{isAr ? 'تحديد التواريخ' : 'Custom Dates'}</label>
              <div className="custom-dates-inputs">
                <input type="date" className="date-input" value={fromDate} onChange={(e) => setFromDate(e.target.value)} />
                <span className="date-arrow">←</span>
                <input type="date" className="date-input" value={toDate} onChange={(e) => setToDate(e.target.value)} />
              </div>
            </div>
          )}

          <div className="filter-actions-group">
            <button type="button" className="button button-primary" onClick={handleApplyFilters}>
              {isAr ? 'تطبيق الفلاتر ✓' : 'Apply Filters'}
            </button>
            <button type="button" className="button button-secondary" onClick={handleResetFilters}>
              {isAr ? 'مسح' : 'Reset'}
            </button>
          </div>
        </div>

        <div className="filter-status-banner">
          <div className="active-tag-pill">
            <span>🔍 {isAr ? 'العرض الحالي:' : 'Active View:'}</span>
            <strong>{localizedRange}</strong>
            <small>({periodSubtitle})</small>
            {appliedFilters.paymentMethod !== 'all' && (
              <span className="pay-method-badge">
                {appliedFilters.paymentMethod === 'cash' ? (isAr ? 'كاش فقط' : 'Cash only') : (isAr ? 'إلكتروني فقط' : 'Digital only')}
              </span>
            )}
          </div>

          <div className="active-records-count">
            {isAr
              ? `إجمالي الطلبات المكتملة: ${formatCount(salesMetrics.summary.ordersCount, lang)} طلب`
              : `Completed orders: ${formatCount(salesMetrics.summary.ordersCount, lang)}`}
          </div>
        </div>
        {reportError && <p role="alert" style={{ color: '#b91c1c', marginTop: 8 }}>{reportError}</p>}
      </section>

      {/* 3. KPI Cards */}
      <div className="reports-kpi-grid">
        <div className="stat-card-rich">
          <div className="stat-card-header">
            <span className="stat-card-title">{isAr ? 'إجمالي المبيعات' : 'Gross Sales'}</span>
            <div className="stat-icon-wrap" style={{ background: '#fef3c7', color: '#b45309' }}>📊</div>
          </div>
          <div className="stat-card-val-row">
            <span className="stat-main-number">{formatCount(salesMetrics.summary.gross, lang)}</span>
            <span className="stat-currency">{isAr ? 'ج.م' : 'EGP'}</span>
          </div>
          <div className="stat-card-foot">
            <small>{isAr ? 'إجمالي قيمة الطلبات قبل الخصومات' : 'Gross before discounts'}</small>
          </div>
        </div>

        <div className="stat-card-rich highlight-emerald">
          <div className="stat-card-header">
            <span className="stat-card-title">{isAr ? 'صافي المبيعات' : 'Net Sales'}</span>
            <div className="stat-icon-wrap" style={{ background: '#dcfce7', color: '#15803d' }}>💰</div>
          </div>
          <div className="stat-card-val-row">
            <span className="stat-main-number">{formatCount(salesMetrics.summary.net, lang)}</span>
            <span className="stat-currency">{isAr ? 'ج.م' : 'EGP'}</span>
          </div>
          <div className="stat-card-foot">
            <small>{isAr ? 'الصافي المحقق بعد الخصومات' : 'Realized after discounts'}</small>
          </div>
        </div>

        <div className="stat-card-rich">
          <div className="stat-card-header">
            <span className="stat-card-title">{isAr ? 'الطلبات المكتملة' : 'Completed Orders'}</span>
            <div className="stat-icon-wrap" style={{ background: '#e0f2fe', color: '#0369a1' }}>🛍️</div>
          </div>
          <div className="stat-card-val-row">
            <span className="stat-main-number">{formatCount(salesMetrics.summary.ordersCount, lang)}</span>
            <span className="stat-unit">{isAr ? 'طلب' : 'orders'}</span>
          </div>
          <div className="stat-card-foot">
            <small>
              {isAr
                ? `متوسط الفاتورة: ${formatCurrency(salesMetrics.summary.avgOrder, lang)}`
                : `Avg order: ${formatCurrency(salesMetrics.summary.avgOrder, lang)}`}
            </small>
          </div>
        </div>

        <div className="stat-card-rich">
          <div className="stat-card-header">
            <span className="stat-card-title">{isAr ? 'الخصومات والعروض' : 'Discounts & Offers'}</span>
            <div className="stat-icon-wrap" style={{ background: '#ffe4e6', color: '#be123c' }}>🏷️</div>
          </div>
          <div className="stat-card-val-row">
            <span className="stat-main-number" style={{ color: '#be123c' }}>
              −{formatCount(salesMetrics.summary.discounts, lang)}
            </span>
            <span className="stat-currency">{isAr ? 'ج.م' : 'EGP'}</span>
          </div>
          <div className="stat-card-foot">
            <small>{isAr ? 'إجمالي الخصومات المطبقة' : 'Total applied discounts'}</small>
          </div>
        </div>
      </div>

      {/* 4. Sales Trend Chart (Full width, no duplicate FinanceHub breakdown) */}
      <section className="panel sales-panel" style={{ marginBottom: 18 }}>
        <div className="panel-heading">
          <div>
            <h2>{isAr ? 'منحنى المبيعات والطلب' : 'Sales & Revenue Trend'}</h2>
            <span>{periodSubtitle}</span>
          </div>
        </div>

        <div className="sales-chart-interactive-wrap" dir="ltr">
            <div className="chart-y-axis" dir={isAr ? 'rtl' : 'ltr'}>
              <span>{formatCount(Math.round(chartSvgPath.maxAmount), lang)}</span>
              <span>{formatCount(Math.round(chartSvgPath.maxAmount * 0.66), lang)}</span>
              <span>{formatCount(Math.round(chartSvgPath.maxAmount * 0.33), lang)}</span>
              <span>{formatCount(0, lang)}</span>
            </div>

            <div className="chart-drawing-box">
              <div className="chart-bg-lines">
                <div className="bg-line" />
                <div className="bg-line" />
                <div className="bg-line" />
                <div className="bg-line" />
              </div>

              <svg viewBox="0 0 720 180" preserveAspectRatio="none" className="trend-svg" role="img">
                <defs>
                  <linearGradient id="salesGrad" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#b96d3c" stopOpacity="0.32" />
                    <stop offset="100%" stopColor="#b96d3c" stopOpacity="0.01" />
                  </linearGradient>
                </defs>
                <path d={chartSvgPath.area} fill="url(#salesGrad)" />
                <path
                  d={chartSvgPath.line}
                  fill="none"
                  stroke="#b96d3c"
                  strokeWidth="3.5"
                  vectorEffect="non-scaling-stroke"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                {chartSvgPath.coords?.map((pt, idx) => (
                  <circle
                    key={idx}
                    cx={pt.x}
                    cy={pt.y}
                    r={chartHoverIndex === idx ? 7 : 4.5}
                    fill={pt.peak ? '#15803d' : '#b96d3c'}
                    stroke="#ffffff"
                    strokeWidth="2.5"
                    className="chart-dot"
                    onMouseEnter={() => setChartHoverIndex(idx)}
                    onMouseLeave={() => setChartHoverIndex(null)}
                  />
                ))}
              </svg>

              {chartHoverIndex !== null && chartSvgPath.coords?.[chartHoverIndex] && (
                <div
                  className="chart-hover-tooltip"
                  dir={isAr ? 'rtl' : 'ltr'}
                  style={{
                    left: `${(chartSvgPath.coords[chartHoverIndex].x / 720) * 100}%`,
                    top: `${Math.max(10, chartSvgPath.coords[chartHoverIndex].y - 45)}px`,
                  }}
                >
                  <strong>
                    {isAr
                      ? (chartSvgPath.coords[chartHoverIndex].labelAr || chartSvgPath.coords[chartHoverIndex].label)
                      : (chartSvgPath.coords[chartHoverIndex].labelEn || chartSvgPath.coords[chartHoverIndex].label)}
                  </strong>
                  <span>{formatCurrency(chartSvgPath.coords[chartHoverIndex].amount, lang)}</span>
                  <small>
                    {formatCount(chartSvgPath.coords[chartHoverIndex].orders, lang)} {isAr ? 'طلب' : 'orders'}
                  </small>
                </div>
              )}

              <div className="chart-x-axis">
                {xAxisPoints.map(({ pt, idx }) => (
                  <span
                    key={idx}
                    dir={isAr ? 'rtl' : 'ltr'}
                    className={`x-label ${chartHoverIndex === idx ? 'highlight' : ''}`}
                    onClick={() => setChartHoverIndex(idx)}
                  >
                    {isAr ? (pt.labelAr || pt.label) : (pt.labelEn || pt.label)}
                  </span>
                ))}
              </div>
            </div>
          </div>
        </section>

      {/* 5. Sub-Tabs: Top Products & Lazy-Loaded Paginated Transactions */}
      <section className="panel reports-details-section">
        <div className="reports-subtabs-nav">
          <div className="subtabs-buttons">
            <button
              type="button"
              className={`subtab-btn ${activeTab === 'summary' ? 'active' : ''}`}
              onClick={() => setActiveTab('summary')}
            >
              🏆 {isAr ? 'الأصناف الأكثر مبيعاً' : 'Best Selling Items'}
            </button>
            <button
              type="button"
              className={`subtab-btn ${activeTab === 'transactions' ? 'active' : ''}`}
              onClick={() => { setTxOffset(0); setActiveTab('transactions'); }}
            >
              📋 {isAr ? `سجل فواتير الفترة (${formatCount(txPagination.total, lang)})` : `Transactions Log (${formatCount(txPagination.total, lang)})`}
            </button>
          </div>

        {activeTab === 'transactions' && (
            <div className="tx-search-box">
              <span className="search-icon">🔍</span>
              <input
                type="text"
                placeholder={isAr ? 'ابحث برقم الطلب، العميل، أو الصنف...' : 'Search order #, customer, item...'}
                value={searchTx}
                onChange={(e) => { setTxOffset(0); setSearchTx(e.target.value); }}
              />
              {searchTx && (
                <button type="button" className="clear-search-btn" onClick={() => { setTxOffset(0); setSearchTx(''); }}>
                  ✕
                </button>
              )}
            </div>
          )}
        </div>

        {activeTab === 'summary' && (
          <div className="top-products-container">
            {salesMetrics.topProducts.length === 0 ? (
              <div className="empty-state-pro">
                <div className="empty-state-icon">☕</div>
                <h3>{isAr ? 'لا توجد مبيعات مكتملة في هذه الفترة' : 'No completed sales in this period'}</h3>
              </div>
            ) : (
              <div className="top-products-grid">
                {salesMetrics.topProducts.map((p, idx) => (
                  <div key={p.id} className="top-product-card">
                    <div className="product-rank-badge">
                      {idx === 0 ? '🥇' : idx === 1 ? '🥈' : idx === 2 ? '🥉' : `#${idx + 1}`}
                    </div>
                    <div className="product-info-wrap">
                      <span className="product-emoji">{p.emoji || '☕'}</span>
                      <div className="product-titles">
                        <strong>{isAr ? p.name : (p.nameEn || p.name)}</strong>
                        {p.category && <span className="product-category-chip">{p.category}</span>}
                      </div>
                    </div>

                    <div className="product-stats-row">
                      <div>
                        <small>{isAr ? 'الكمية' : 'Qty'}</small>
                        <b>{formatCount(p.quantity, lang)}</b>
                      </div>
                      <div>
                        <small>{isAr ? 'المبيعات' : 'Sales'}</small>
                        <b style={{ color: '#166534' }}>{formatCurrency(p.revenue, lang)}</b>
                      </div>
                      <div>
                        <small>{isAr ? 'الحصة' : 'Share'}</small>
                        <b>{p.share}%</b>
                      </div>
                    </div>

                    <div className="product-share-bar">
                      <div className="share-fill" style={{ width: `${Math.min(100, p.share * 3)}%` }} />
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="top-products-footer">
              <span>
                💡 {isAr
                  ? 'يمكنك تعديل أسعار أو توفر أي صنف مباشرة من قسم المنيو والمخزون.'
                  : 'You can adjust pricing or item availability anytime from Menu & Stock.'}
              </span>
              <button type="button" className="button button-secondary" onClick={() => setActive && setActive('menu')}>
                {isAr ? 'إدارة المنيو والمخزون ←' : 'Manage Menu & Stock ←'}
              </button>
            </div>
          </div>
        )}

        {activeTab === 'transactions' && (
          <div className="transactions-table-wrap">
            {salesMetrics.transactions.length > 0 ? (
              <>
                <table className="clean-data-table">
                  <thead>
                    <tr>
                      <th>{isAr ? 'رقم الطلب' : 'Order ID'}</th>
                      <th>{isAr ? 'التوقيت' : 'Time'}</th>
                      <th>{isAr ? 'العميل' : 'Customer'}</th>
                      <th>{isAr ? 'الأصناف' : 'Items'}</th>
                      <th>{isAr ? 'وسيلة الدفع' : 'Payment'}</th>
                      <th style={{ textAlign: 'right' }}>{isAr ? 'الإجمالي' : 'Gross'}</th>
                      <th style={{ textAlign: 'right' }}>{isAr ? 'الخصم' : 'Discount'}</th>
                      <th style={{ textAlign: 'right' }}>{isAr ? 'الصافي' : 'Net'}</th>
                      <th>{isAr ? 'الحالة' : 'Status'}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {salesMetrics.transactions.map((tx) => (
                      <tr key={tx.id} className="tx-row" onClick={() => setSelectedTx(tx)}>
                        <td className="tx-id-cell" title={tx.id}><strong>{formatShortOrderId(tx.id)}</strong></td>
                        <td className="tx-time-cell">{isAr ? tx.time : (tx.timeEn || tx.time)}</td>
                        <td className="tx-cust-cell">
                          <div className="cust-mini-pill">
                            <span className="avatar-letter">{(tx.customer || 'C').charAt(0)}</span>
                            <span>{isAr ? tx.customer : (tx.customerEn || tx.customer)}</span>
                          </div>
                        </td>
                        <td className="tx-items-cell" title={isAr ? tx.items : tx.itemsEn}>
                          {isAr ? tx.items : (tx.itemsEn || tx.items)}
                        </td>
                        <td>
                          <span className={`payment-pill ${tx.paymentMethod}`}>
                            {tx.paymentMethod === 'cash' ? (isAr ? '💵 نقدي' : 'Cash') : (isAr ? '💳 إلكتروني' : 'Digital')}
                          </span>
                        </td>
                        <td style={{ textAlign: 'right', fontWeight: 'bold' }}>{formatCurrency(tx.amount, lang)}</td>
                        <td style={{ textAlign: 'right', color: '#be123c' }}>
                          {tx.discount > 0 ? `−${formatCurrency(tx.discount, lang)}` : '—'}
                        </td>
                        <td style={{ textAlign: 'right', fontWeight: 'bold', color: '#166534' }}>
                          {formatCurrency(tx.net, lang)}
                        </td>
                        <td>
                          <span className={`status-badge-chip state-${tx.state}`}>
                            {isAr
                              ? (['done', 'completed'].includes(String(tx.status || tx.state || '').toLowerCase()) ? 'مكتمل' : tx.status)
                              : (tx.state || tx.status)}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>

                {txPagination.total > txPagination.limit && (
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 12 }}>
                    <button
                      type="button"
                      className="button button-secondary"
                      disabled={txOffset <= 0}
                      onClick={() => setTxOffset(Math.max(0, txOffset - txPagination.limit))}
                    >
                      {isAr ? 'السابق' : 'Previous'}
                    </button>
                    <small>
                      {isAr
                        ? `عرض ${formatCount(txOffset + 1, lang)} - ${formatCount(txOffset + salesMetrics.transactions.length, lang)} من ${formatCount(txPagination.total, lang)}`
                        : `Showing ${formatCount(txOffset + 1, lang)} - ${formatCount(txOffset + salesMetrics.transactions.length, lang)} of ${formatCount(txPagination.total, lang)}`}
                    </small>
                    <button
                      type="button"
                      className="button button-secondary"
                      disabled={!txPagination.hasMore}
                      onClick={() => setTxOffset(txOffset + txPagination.limit)}
                    >
                      {isAr ? 'التالي' : 'Next'}
                    </button>
                  </div>
                )}
              </>
            ) : (
              <div className="empty-state-pro">
                <div className="empty-state-icon">📋</div>
                <h3>{isAr ? 'لا توجد فواتير مطابقة' : 'No matching transactions'}</h3>
                {searchTx && (
                  <button type="button" className="button button-secondary" onClick={() => { setTxOffset(0); setSearchTx(''); }}>
                    {isAr ? 'مسح البحث' : 'Clear search'}
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </section>

      {/* 6. Printable Report Modal */}
      {showPrintModal && (
        <div className="modal-backdrop" onClick={() => setShowPrintModal(false)}>
          <div className="modal-content print-preview-modal" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h2>🖨️ {isAr ? 'معاينة تقرير المبيعات' : 'Sales Report Preview'}</h2>
              <button type="button" className="close-btn" onClick={() => setShowPrintModal(false)}>✕</button>
            </div>

            <div className="print-modal-body">
              <div className="official-sales-report-paper">
                <div className="paper-header">
                  <div>
                    <h1 className="paper-cafe-title">{displayCafeName}</h1>
                    {displayBranch && <div className="paper-sub">{displayBranch}</div>}
                  </div>
                  <div className="paper-meta">
                    <div><b>{isAr ? 'تاريخ التقرير:' : 'Report Date:'}</b> {new Date().toLocaleDateString(isAr ? 'ar-EG' : 'en-US')}</div>
                    <div><b>{isAr ? 'الفترة الزمنية:' : 'Period:'}</b> {localizedRange} ({periodSubtitle})</div>
                    {displayOwner && <div><b>{isAr ? 'المسؤول:' : 'Generated By:'}</b> {displayOwner}</div>}
                  </div>
                </div>

                <div className="paper-divider" />

                <h3 className="paper-section-title">{isAr ? 'ملخص المؤشرات المالية' : 'Financial Summary'}</h3>
                <table className="paper-table">
                  <thead>
                    <tr>
                      <th>{isAr ? 'إجمالي المبيعات' : 'Gross Sales'}</th>
                      <th>{isAr ? 'إجمالي الخصومات' : 'Discounts'}</th>
                      <th>{isAr ? 'صافي المبيعات' : 'Net Sales'}</th>
                      <th>{isAr ? 'الطلبات المكتملة' : 'Orders'}</th>
                      <th>{isAr ? 'متوسط الطلب' : 'Average Order'}</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td><b>{formatCurrency(salesMetrics.summary.gross, lang)}</b></td>
                      <td style={{ color: '#b91c1c' }}><b>−{formatCurrency(salesMetrics.summary.discounts, lang)}</b></td>
                      <td style={{ color: '#166534', fontSize: '13pt' }}><b>{formatCurrency(salesMetrics.summary.net, lang)}</b></td>
                      <td><b>{formatCount(salesMetrics.summary.ordersCount, lang)}</b></td>
                      <td><b>{formatCurrency(salesMetrics.summary.avgOrder, lang)}</b></td>
                    </tr>
                  </tbody>
                </table>

                <h3 className="paper-section-title">{isAr ? 'توزيع التحصيل حسب الوسيلة' : 'Payment Channel Breakdown'}</h3>
                <table className="paper-table">
                  <thead>
                    <tr>
                      <th>{isAr ? 'وسيلة التحصيل' : 'Channel'}</th>
                      <th>{isAr ? 'عدد الطلبات' : 'Orders'}</th>
                      <th>{isAr ? 'الصافي المحقق' : 'Net Realized'}</th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <td>{isAr ? '💵 نقدي (كاش)' : '💵 Cash'}</td>
                      <td>{formatCount(salesMetrics.summary.cashCount, lang)}</td>
                      <td><b>{formatCurrency(salesMetrics.summary.cashTotal, lang)}</b></td>
                    </tr>
                    <tr>
                      <td>{isAr ? '💳 إلكتروني' : '💳 Digital'}</td>
                      <td>{formatCount(salesMetrics.summary.digitalCount, lang)}</td>
                      <td><b>{formatCurrency(salesMetrics.summary.digitalTotal, lang)}</b></td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>

            <div className="modal-footer">
              <button type="button" className="button button-secondary" onClick={() => setShowPrintModal(false)}>
                {isAr ? 'إغلاق' : 'Close'}
              </button>
              <button type="button" className="button button-primary" onClick={handlePrint}>
                🖨️ {isAr ? 'طباعة / حفظ PDF' : 'Print / Save PDF'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 7. Transaction Receipt Modal */}
      {selectedTx && (
        <div className="modal-backdrop" onClick={() => setSelectedTx(null)}>
          <div className="modal-content receipt-modal-box" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h2>🧾 {isAr ? 'تفاصيل الفاتورة' : 'Receipt Details'}</h2>
              <button type="button" className="close-btn" aria-label={isAr ? 'إغلاق' : 'Close'} onClick={() => setSelectedTx(null)}>✕</button>
            </div>
            <div className="receipt-body">
              <div className="receipt-order-id">
                <span>{isAr ? 'رقم الطلب:' : 'Order ID:'}</span>
                <code>{selectedTx.id}</code>
              </div>
              <div className="receipt-top-info">
                <div>
                  <small>{isAr ? 'العميل' : 'Customer'}</small>
                  <strong>{isAr ? selectedTx.customer : (selectedTx.customerEn || selectedTx.customer)}</strong>
                </div>
                <div>
                  <small>{isAr ? 'التوقيت' : 'Time'}</small>
                  <strong>{isAr ? selectedTx.time : (selectedTx.timeEn || selectedTx.time)}</strong>
                </div>
                <div>
                  <small>{isAr ? 'طريقة الدفع' : 'Payment'}</small>
                  <span className={`payment-pill ${selectedTx.paymentMethod}`}>
                    {selectedTx.paymentMethod === 'cash' ? (isAr ? '💵 نقدي' : 'Cash') : (isAr ? '💳 إلكتروني' : 'Digital')}
                  </span>
                </div>
              </div>

              <div className="receipt-items-box">
                <h4>{isAr ? 'الأصناف المطلوبة:' : 'Ordered Items:'}</h4>
                <p>{isAr ? selectedTx.items : (selectedTx.itemsEn || selectedTx.items)}</p>
              </div>

              <div className="receipt-summary-table">
                <div className="receipt-row">
                  <span>{isAr ? 'الإجمالي قبل الخصم:' : 'Gross:'}</span>
                  <b>{formatCurrency(selectedTx.amount, lang)}</b>
                </div>
                {selectedTx.discount > 0 && (
                  <div className="receipt-row" style={{ color: '#be123c' }}>
                    <span>{isAr ? 'الخصم:' : 'Discount:'}</span>
                    <b>−{formatCurrency(selectedTx.discount, lang)}</b>
                  </div>
                )}
                <div className="receipt-row total-receipt-row">
                  <span>{isAr ? 'الصافي المسدد:' : 'Net Paid:'}</span>
                  <b>{formatCurrency(selectedTx.net, lang)}</b>
                </div>
              </div>
            </div>
            <div className="modal-footer">
              <button type="button" className="button button-primary" onClick={() => setSelectedTx(null)}>
                {isAr ? 'إغلاق' : 'Close'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
