import { useState, useEffect, useCallback, useRef } from 'react';
import {
  getCafeCustomers,
  applyCafeCustomerDiscounts,
  removeCafeCustomerDiscount,
  stampLoyaltyCup,
} from '../../utils/api.js';
import {
  exportCustomersToExcel,
  exportCustomersToCSV,
} from '../../utils/exporters.js';

const PAGE_SIZE = 25;

function money(val) {
  const num = Number(val);
  if (!Number.isFinite(num)) return '0 ج.م';
  return `${num.toLocaleString('ar-EG')} ج.م`;
}

function normalizeCustomerRow(c) {
  const totalSpent = Number(c.totalSpent ?? (typeof c.spent === 'number' ? c.spent : parseFloat(String(c.spent || '0').replace(/[^0-9.]/g, ''))) ?? 0) || 0;
  const orders = Number(c.orders ?? c.ordersCount ?? 0) || 0;
  const stampsCount = Number(c.stampsCount ?? 0) || 0;
  const loyaltyPoints = Number(c.loyaltyPoints ?? Math.round(totalSpent * 0.1)) || 0;
  const fav = c.fav || c.favoriteItem || '';
  const lastVisit = c.lastVisit || c.last || '';
  return {
    ...c,
    totalSpent,
    spent: totalSpent,
    orders,
    stampsCount,
    loyaltyPoints,
    fav,
    favoriteItem: fav,
    lastVisit,
    last: lastVisit,
  };
}

export default function CustomersPage({
  cafeId = 'cafe_1',
  cafeName = 'مقهى الزيتون',
  branchName = '',
  customers: initialCustomers = [],
  initialSummary = null,
  initialPagination = null,
  refreshTrigger = 0,
  openModal,
  notify,
  lang = 'ar',
  t,
}) {
  const [customers, setCustomers] = useState(() => initialCustomers.map(normalizeCustomerRow));
  const [summary, setSummary] = useState(() => initialSummary || {
    totalCount: initialCustomers.length,
    vipCount: initialCustomers.filter((c) => c.segmentKey === 'vip').length,
    returningCount: initialCustomers.filter((c) => c.segmentKey === 'returning').length,
    newCount: initialCustomers.filter((c) => c.segmentKey === 'new').length,
    atRiskCount: initialCustomers.filter((c) => c.segmentKey === 'at_risk').length,
    withDiscountCount: initialCustomers.filter((c) => c.discount && c.discount !== 'لا يوجد' && c.discount !== 'None').length,
    avgSpent: 0,
    totalOrders: 0,
    vipSharePct: 0,
  });
  const [pagination, setPagination] = useState(() => initialPagination || {
    page: 1,
    pageSize: PAGE_SIZE,
    filteredCount: initialCustomers.length,
    totalPages: 1,
  });

  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [selectedSeg, setSelectedSeg] = useState('all');
  const [sortBy, setSortBy] = useState('spent');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(false);
  const [selectedIds, setSelectedIds] = useState([]);
  const [stampingId, setStampingId] = useState(null);

  const skipInitialFetchRef = useRef(Boolean(initialSummary));

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(search.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [search]);

  const fetchCustomers = useCallback(async () => {
    setLoading(true);
    try {
      const res = await getCafeCustomers(cafeId, {
        page,
        pageSize: PAGE_SIZE,
        segment: selectedSeg,
        sortBy,
        search: debouncedSearch,
      });
      if (res?.success && Array.isArray(res.data)) {
        setCustomers(res.data.map(normalizeCustomerRow));
        if (res.summary) setSummary(res.summary);
        if (res.pagination) setPagination(res.pagination);
        setSelectedIds([]);
      }
    } catch {
      // Fallback gracefully if offline
    } finally {
      setLoading(false);
    }
  }, [cafeId, page, selectedSeg, sortBy, debouncedSearch]);

  useEffect(() => {
    if (skipInitialFetchRef.current && refreshTrigger === 0 && page === 1 && selectedSeg === 'all' && sortBy === 'spent' && debouncedSearch === '') {
      skipInitialFetchRef.current = false;
      return;
    }
    skipInitialFetchRef.current = false;
    fetchCustomers();
  }, [fetchCustomers, refreshTrigger, page, selectedSeg, sortBy, debouncedSearch]);

  const segmentTabs = [
    { id: 'all', label: t('segAll'), icon: '👥', count: summary.totalCount },
    { id: 'vip', label: t('segVip'), icon: '💎', count: summary.vipCount },
    { id: 'returning', label: t('segReturning'), icon: '🔄', count: summary.returningCount },
    { id: 'new', label: t('segNew'), icon: '🌱', count: summary.newCount },
    { id: 'at_risk', label: t('segAtRisk'), icon: '💤', count: summary.atRiskCount, highlight: summary.atRiskCount > 0 },
    { id: 'discount', label: t('segWithDiscount'), icon: '🎁', count: summary.withDiscountCount },
  ];

  const fetchExportRows = async () => {
    try {
      const res = await getCafeCustomers(cafeId, {
        segment: selectedSeg,
        sortBy,
        search: debouncedSearch,
        exportAll: true,
      });
      if (res?.success && Array.isArray(res.data)) {
        return res.data.map(normalizeCustomerRow);
      }
    } catch {
      // fallback to current page
    }
    return customers;
  };

  const handleExportExcel = async () => {
    const listToExport = await fetchExportRows();
    exportCustomersToExcel(listToExport, {
      cafeName,
      branchName,
      lang,
      filterLabel: selectedSeg === 'all' ? (lang === 'ar' ? 'كافة الفئات' : 'All') : selectedSeg,
    });
    notify(lang === 'ar' ? `تم تنزيل تقرير Excel (${listToExport.length} عميل) بنجاح 📊` : `Executive Excel report (${listToExport.length} patrons) downloaded 📊`);
  };

  const handleExportCSV = async () => {
    const listToExport = await fetchExportRows();
    exportCustomersToCSV(listToExport, { lang });
    notify(lang === 'ar' ? `تم تنزيل ملف CSV (${listToExport.length} عميل) بنجاح 📄` : `CSV file (${listToExport.length} patrons) downloaded 📄`);
  };

  const handleReengageAtRisk = async () => {
    try {
      const res = await applyCafeCustomerDiscounts(cafeId, {
        targetMode: 'segment',
        segment: 'at_risk',
        discountType: 'percentage',
        discountValue: 20,
        conflictPolicy: 'best_offer',
        customTitle: lang === 'ar' ? 'خصم 20٪ ترحيبي للعودة' : '20% Welcome Back Offer',
      });
      if (!res?.success) throw new Error(res?.error || 'Failed');
      await fetchCustomers();
      notify(lang === 'ar'
        ? `تم تفعيل عرض 20% لـ ${res.data?.updatedCount || 0} عميل غائب وحفظه في قاعدة البيانات 🚀`
        : `Activated 20% welcome-back offer for ${res.data?.updatedCount || 0} dormant patrons 🚀`);
    } catch (err) {
      notify(lang === 'ar' ? `تعذر تفعيل العرض: ${err.message}` : `Failed to send offer: ${err.message}`);
    }
  };

  const handleQuickStamp = async (customer) => {
    if (!customer.phone) {
      notify(lang === 'ar' ? 'يجب توفر رقم هاتف العميل لتسجيل ختم الولاء' : 'Customer phone is required for loyalty stamp');
      return;
    }
    setStampingId(customer.id);
    try {
      const res = await stampLoyaltyCup(cafeId, customer.phone, 1, customer.name);
      if (!res?.success) throw new Error(res?.error || 'Failed');
      await fetchCustomers();
      notify(lang === 'ar' ? `تم تسجيل +1 ختم ولاء لـ "${customer.name}" 🎟️` : `Recorded +1 loyalty stamp for "${customer.name}" 🎟️`);
    } catch (err) {
      notify(lang === 'ar' ? `تعذر تسجيل الختم: ${err.message}` : `Failed to record stamp: ${err.message}`);
    } finally {
      setStampingId(null);
    }
  };

  const handleRemoveDiscount = async (customer) => {
    try {
      const res = await removeCafeCustomerDiscount(cafeId, customer.id);
      if (!res?.success) throw new Error(res?.error || 'Failed');
      await fetchCustomers();
      notify(lang === 'ar' ? `تم إزالة الخصم عن "${customer.name}"` : `Removed discount from "${customer.name}"`);
    } catch (err) {
      notify(lang === 'ar' ? `تعذر إزالة الخصم: ${err.message}` : `Failed to remove discount: ${err.message}`);
    }
  };

  const allOnPageSelected = customers.length > 0 && customers.every((c) => selectedIds.includes(c.id));

  const toggleSelectAll = () => {
    if (allOnPageSelected) {
      setSelectedIds([]);
    } else {
      setSelectedIds(customers.map((c) => c.id).filter(Boolean));
    }
  };

  const toggleSelectOne = (id) => {
    if (!id) return;
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]));
  };

  const avgOrdersPerCustomer = summary.totalCount > 0
    ? (summary.totalOrders / summary.totalCount).toFixed(1)
    : '0';
  const retentionPct = summary.totalCount > 0
    ? Math.round(((summary.vipCount + summary.returningCount) / summary.totalCount) * 100)
    : 0;
  const totalRevenue = Number(summary.totalRevenue ?? (Number(summary.avgSpent || 0) * Number(summary.totalCount || 0)));

  return (
    <>
      <div className="page-heading">
        <div>
          <span className="eyebrow">{t('custEyebrow')}</span>
          <h1>{t('custMainTitle')}</h1>
          <p className="page-lead">{t('custMainDesc')}</p>
        </div>
        <div className="page-actions">
          <div className="header-export-actions">
            <button
              type="button"
              className="export-pill-btn excel-btn"
              onClick={handleExportExcel}
              title={lang === 'ar' ? 'تصدير كافة العملاء المطابقين إلى Excel' : 'Export all matching patrons to Excel'}
            >
              📊 {lang === 'ar' ? 'تصدير Excel' : 'Export Excel'}
            </button>
            <button
              type="button"
              className="export-pill-btn"
              onClick={handleExportCSV}
              title={lang === 'ar' ? 'تصدير كافة العملاء المطابقين إلى CSV' : 'Export all matching patrons to CSV'}
            >
              📄 {lang === 'ar' ? 'تصدير CSV' : 'Export CSV'}
            </button>
          </div>
          <button
            type="button"
            className="button button-secondary"
            onClick={() => openModal({ type: 'profit_guide' })}
            title={lang === 'ar' ? 'نصائح وتنبيهات لحماية أرباح الكافيه عند عمل الخصومات' : 'Profit-protection guide for discounts'}
          >
            📖 {lang === 'ar' ? 'دليل حماية الأرباح' : 'Profit Guide'}
          </button>
          <button className="button button-primary" onClick={() => openModal({ type: 'discount', customers, summary })}>
            {t('custNewDiscountBtn')}
          </button>
          <button className="button button-secondary" onClick={() => openModal({ type: 'new_customer' })}>
            {t('custAddManualBtn')}
          </button>
        </div>
      </div>

      {/* 4 Live KPI Cards */}
      <div className="stats-grid customer-stats-grid">
        <div className="stat-card stat-card-rich">
          <div className="stat-card-header">
            <span className="stat-icon-wrap" style={{ background: 'rgba(185, 109, 60, 0.12)', color: '#b96d3c' }}>👥</span>
            <span className="stat-tag success-tag">{summary.totalOrders} {lang === 'ar' ? 'إجمالي الطلبات' : 'total orders'}</span>
          </div>
          <div className="stat-card-title">{t('custKpiTotal')}</div>
          <div className="stat-card-val-row">
            <span className="stat-main-number">{summary.totalCount.toLocaleString(lang === 'ar' ? 'ar-EG' : 'en-US')}</span>
            <span className="stat-unit">{lang === 'ar' ? 'عميل في الكافيه' : 'cafe patrons'}</span>
          </div>
          <div className="stat-sub-info">
            <span>{summary.newCount} {lang === 'ar' ? 'جديد' : 'new'} · {summary.returningCount} {lang === 'ar' ? 'متكرر' : 'returning'}</span>
          </div>
        </div>

        <div className="stat-card stat-card-rich">
          <div className="stat-card-header">
            <span className="stat-icon-wrap" style={{ background: 'rgba(124, 58, 237, 0.12)', color: '#7c3aed' }}>💎</span>
            <span className="stat-tag" style={{ background: '#f3e8ff', color: '#6b21a8' }}>
              {summary.vipSharePct}% {lang === 'ar' ? 'نسبة VIP' : 'VIP Share'}
            </span>
          </div>
          <div className="stat-card-title">{t('custKpiVip')}</div>
          <div className="stat-card-val-row">
            <span className="stat-main-number">{summary.vipCount.toLocaleString(lang === 'ar' ? 'ar-EG' : 'en-US')}</span>
            <span className="stat-unit">{lang === 'ar' ? 'عملاء في الفرع' : 'in branch'}</span>
          </div>
          <div className="menu-progress-track">
            <div className="menu-progress-bar" style={{ width: `${Math.min(100, retentionPct)}%`, background: 'linear-gradient(90deg, #7c3aed 0%, #b96d3c 100%)' }} />
          </div>
          <div className="stat-sub-info">
            <span>{lang === 'ar' ? `معدل الاحتفاظ والعودة ${retentionPct}%` : `${retentionPct}% returning & VIP retention`}</span>
          </div>
        </div>

        <div className="stat-card stat-card-rich">
          <div className="stat-card-header">
            <span className="stat-icon-wrap" style={{ background: 'rgba(46, 125, 50, 0.12)', color: '#2e7d32' }}>🎁</span>
            <span className="stat-tag success-tag">
              {summary.withDiscountCount} {lang === 'ar' ? 'خصومات سارية' : 'active perks'}
            </span>
          </div>
          <div className="stat-card-title">{t('custKpiActiveOffers')}</div>
          <div className="stat-card-val-row">
            <span className="stat-main-number text-success">{summary.withDiscountCount.toLocaleString(lang === 'ar' ? 'ar-EG' : 'en-US')}</span>
            <span className="stat-unit">{lang === 'ar' ? 'عرض مخصص' : 'active perks'}</span>
          </div>
          <div className="stat-sub-info">
            <span>{t('custKpiActiveOffersSub')}</span>
          </div>
        </div>

        <div className="stat-card stat-card-rich">
          <div className="stat-card-header">
            <span className="stat-icon-wrap" style={{ background: 'rgba(217, 119, 6, 0.12)', color: '#d97706' }}>💳</span>
            <span className="stat-tag fire-tag">{avgOrdersPerCustomer} {lang === 'ar' ? 'طلب/عميل' : 'orders/patron'}</span>
          </div>
          <div className="stat-card-title">{t('custKpiLtv')}</div>
          <div className="stat-card-val-row">
            <span className="stat-main-number">{Number(summary.avgSpent || 0).toLocaleString(lang === 'ar' ? 'ar-EG' : 'en-US')}</span>
            <span className="stat-unit">{t('currency')} / {lang === 'ar' ? 'لكل عميل' : 'patron'}</span>
          </div>
          <div className="stat-sub-info">
            <span>{lang === 'ar' ? `إجمالي إنفاق العملاء: ${totalRevenue.toLocaleString('ar-EG')} ج.م` : `Total revenue: ${totalRevenue.toLocaleString('en-US')} EGP`}</span>
          </div>
        </div>
      </div>

      {/* Smart Dormant Re-engagement Banner */}
      {summary.atRiskCount > 0 && (
        <div className="customer-reengage-banner">
          <div className="reengage-icon">🚀</div>
          <div className="reengage-text">
            <strong>{t('dormantAlertTitle')} ({summary.atRiskCount} {lang === 'ar' ? 'عملاء' : 'patrons'})</strong>
            <p>{t('dormantAlertText')}</p>
          </div>
          <button className="reengage-action-btn" onClick={handleReengageAtRisk}>
            {t('reengageBtn')}
          </button>
        </div>
      )}

      {/* Bulk Selection Bar */}
      {selectedIds.length > 0 && (
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', background: '#fff7ed', border: '1px solid #f59e0b', borderRadius: 12, padding: '10px 16px', marginBottom: 14, gap: 12, flexWrap: 'wrap' }}>
          <strong style={{ color: '#92400e', fontSize: 13.5 }}>
            ✓ {lang === 'ar' ? `تم تحديد ${selectedIds.length} عميل` : `${selectedIds.length} customers selected`}
          </strong>
          <div style={{ display: 'flex', gap: 8 }}>
            <button
              type="button"
              className="button button-primary"
              onClick={() => openModal({ type: 'discount', selectedCustomerIds: selectedIds, customers, summary })}
            >
              🎁 {lang === 'ar' ? 'منح خصم للمحددين' : 'Grant Discount to Selected'}
            </button>
            <button
              type="button"
              className="button button-secondary"
              onClick={() => setSelectedIds([])}
            >
              {lang === 'ar' ? 'إلغاء التحديد' : 'Clear'}
            </button>
          </div>
        </div>
      )}

      {/* Segment Navigation Ribbon */}
      <div className="menu-categories-ribbon">
        {segmentTabs.map((tab) => {
          const isSelected = selectedSeg === tab.id;
          const hasLeadingIcon = tab.label && tab.label.includes(tab.icon);
          return (
            <button
              key={tab.id}
              className={`cat-pill-btn ${isSelected ? 'active' : ''} ${tab.highlight ? 'has-alert' : ''}`}
              onClick={() => { setSelectedSeg(tab.id); setPage(1); }}
            >
              {!hasLeadingIcon && <span className="cat-icon">{tab.icon}</span>}
              <span className="cat-label">{tab.label}</span>
              <span className="cat-count-badge">{tab.count}</span>
            </button>
          );
        })}
      </div>

      {/* Toolbar */}
      <div className="menu-toolbar-pro">
        <div className="menu-search-wrap">
          <span className="search-icon">⌕</span>
          <input
            type="text"
            className="menu-search-input"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t('custSearchPlaceholder')}
          />
          {search && (
            <button className="clear-search-btn" onClick={() => setSearch('')}>✕</button>
          )}
        </div>

        <div className="menu-toolbar-controls">
          <div className="sort-selector-wrap">
            <label className="sort-label">⇅ {lang === 'ar' ? 'ترتيب العملاء:' : 'Sort:'}</label>
            <select
              className="menu-select-box"
              value={sortBy}
              onChange={(e) => { setSortBy(e.target.value); setPage(1); }}
            >
              <option value="spent">{t('custSortSpentDesc')}</option>
              <option value="orders">{t('custSortOrdersDesc')}</option>
              <option value="recent">{t('custSortRecent')}</option>
              <option value="name">{t('custSortName')}</option>
            </select>
          </div>

          <div className="items-counter-chip">
            <b>{pagination.filteredCount}</b> {lang === 'ar' ? 'عميل مطابق' : 'matching patrons'}
          </div>
        </div>
      </div>

      {/* Customer CRM Table */}
      <section className="panel customer-panel-pro">
        <div className="table-wrap">
          <table className="customer-pro-table">
            <thead>
              <tr>
                <th style={{ width: 36, textAlign: 'center' }}>
                  <input
                    type="checkbox"
                    checked={allOnPageSelected}
                    onChange={toggleSelectAll}
                    aria-label={lang === 'ar' ? 'تحديد الكل' : 'Select all'}
                  />
                </th>
                <th>{t('thCustName')}</th>
                <th>{t('thCustFav')}</th>
                <th>{t('thCustOrders')}</th>
                <th>{t('thCustSpent')}</th>
                <th>{lang === 'ar' ? 'نقاط / أختام الولاء' : 'Points / Stamps'}</th>
                <th>{t('thCustLast')}</th>
                <th>{t('thCustSegment')}</th>
                <th>{t('thCustDiscount')}</th>
                <th>{t('thCustActions')}</th>
              </tr>
            </thead>
            <tbody>
              {customers.map((customer) => {
                const displayName = lang === 'ar' ? customer.name : (customer.nameEn || customer.name);
                const isVip = customer.segmentKey === 'vip';
                const isAtRisk = customer.segmentKey === 'at_risk';
                const favDrink = lang === 'ar' ? customer.fav : (customer.favoriteItemEn || customer.fav);
                const lastTime = customer.lastVisit || '—';
                const hasDiscount = customer.discount && customer.discount !== 'لا يوجد' && customer.discount !== 'None';
                const isChecked = selectedIds.includes(customer.id);

                return (
                  <tr key={customer.id || customer.phone || customer.name} className={isAtRisk ? 'row-at-risk' : isVip ? 'row-vip' : ''}>
                    <td style={{ textAlign: 'center' }}>
                      <input
                        type="checkbox"
                        checked={isChecked}
                        onChange={() => toggleSelectOne(customer.id)}
                        aria-label={displayName}
                      />
                    </td>
                    <td>
                      <div className="customer-cell-pro">
                        <div className={`customer-avatar-pro ${customer.segmentKey || 'regular'}`}>
                          <span>{(customer.name || 'ع')[0]}</span>
                          {isVip && <span className="vip-crown-badge" title="عميل VIP">👑</span>}
                        </div>
                        <div className="customer-meta-col">
                          <strong className="customer-name-text">
                            {displayName}
                            {isVip && <span className="vip-text-tag">VIP</span>}
                          </strong>
                          <span className="customer-phone-text" dir="ltr">{customer.phone || '—'}</span>
                          {customer.email && <small className="customer-email-text">{customer.email}</small>}
                        </div>
                      </div>
                    </td>

                    <td>
                      <span className="fav-drink-pill" title={favDrink || '—'}>
                        {favDrink ? `☕ ${favDrink}` : '—'}
                      </span>
                    </td>

                    <td>
                      <div className="orders-badge-cell">
                        <b>{customer.orders}</b>
                        <small>{lang === 'ar' ? 'طلب' : 'orders'}</small>
                      </div>
                    </td>

                    <td>
                      <strong className="customer-spent-val">
                        {money(customer.totalSpent)}
                      </strong>
                    </td>

                    <td>
                      <span className="loyalty-pts-badge">
                        ⭐ {customer.loyaltyPoints} · 🎟️ {customer.stampsCount}
                      </span>
                    </td>

                    <td>
                      <span className={`last-visit-tag ${isAtRisk ? 'dormant' : ''}`} dir="ltr">
                        {lastTime}
                      </span>
                    </td>

                    <td>
                      <span className={`segment-tag-pro ${customer.segmentKey || 'regular'}`}>
                        {lang === 'ar' ? customer.segment : (customer.segmentEn || customer.segment)}
                      </span>
                    </td>

                    <td>
                      {hasDiscount ? (
                        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                          <button
                            type="button"
                            className="customer-discount-tag active-tag"
                            onClick={() => openModal({ type: 'discount', customer, summary })}
                            title={lang === 'ar' ? 'تعديل الخصم' : 'Edit discount'}
                          >
                            🎁 {lang === 'ar' ? customer.discount : (customer.discountEn || customer.discount)}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleRemoveDiscount(customer)}
                            title={lang === 'ar' ? 'إزالة الخصم' : 'Remove discount'}
                            style={{ border: 'none', background: '#fee2e2', color: '#b91c1c', borderRadius: 6, padding: '3px 6px', cursor: 'pointer', fontSize: 11, fontWeight: 700 }}
                          >
                            ✕
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          className="grant-discount-link"
                          onClick={() => openModal({ type: 'discount', customer, summary })}
                        >
                          ＋ {lang === 'ar' ? 'منح خصم' : 'Grant Offer'}
                        </button>
                      )}
                    </td>

                    <td>
                      <div style={{ display: 'inline-flex', gap: 6, alignItems: 'center' }}>
                        <button
                          type="button"
                          disabled={stampingId === customer.id || !customer.phone}
                          onClick={() => handleQuickStamp(customer)}
                          title={lang === 'ar' ? 'تسجيل +1 ختم ولاء على الكاونتر' : 'Add +1 loyalty stamp'}
                          style={{ border: '1px solid #d6c3b3', background: '#fffaf4', color: '#6d4c41', borderRadius: 8, padding: '6px 9px', cursor: customer.phone ? 'pointer' : 'not-allowed', fontSize: 12, fontWeight: 700 }}
                        >
                          {stampingId === customer.id ? '...' : '+1 🎟️'}
                        </button>
                        <button
                          type="button"
                          className="customer-view-profile-btn"
                          onClick={() => openModal({ type: 'customer', customer })}
                        >
                          {t('btnViewCust')}
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>

          {!loading && customers.length === 0 && (
            <div className="empty-state-pro">
              <div className="empty-state-icon">👥</div>
              <h3>{lang === 'ar' ? 'لا يوجد عملاء مطابقين للبحث' : 'No patrons match your search'}</h3>
              <p>{lang === 'ar' ? 'جرّب البحث باسم آخر أو إزالة التصفية الحالية.' : 'Try a different search term or reset current filters.'}</p>
              <div className="empty-state-actions">
                <button
                  className="button button-secondary"
                  onClick={() => {
                    setSearch('');
                    setSelectedSeg('all');
                    setPage(1);
                  }}
                >
                  ↻ {lang === 'ar' ? 'إعادة ضبط الفلاتر' : 'Reset Filters'}
                </button>
                <button
                  className="button button-primary"
                  onClick={() => openModal({ type: 'new_customer' })}
                >
                  {t('custAddManualBtn')}
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Real Server-Backed Pagination */}
        <div className="table-pagination-pro">
          <span>
            {loading
              ? (lang === 'ar' ? 'جاري تحميل العملاء...' : 'Loading customers...')
              : (lang === 'ar'
                ? `عرض ${customers.length} من أصل ${pagination.filteredCount} عميل (صفحة ${pagination.page} من ${pagination.totalPages})`
                : `Showing ${customers.length} of ${pagination.filteredCount} patrons (Page ${pagination.page} of ${pagination.totalPages})`)}
          </span>
          <div className="pagination-pages">
            <button
              type="button"
              disabled={pagination.page <= 1 || loading}
              className="page-nav-btn"
              onClick={() => setPage((p) => Math.max(1, p - 1))}
            >
              ‹ {lang === 'ar' ? 'السابق' : 'Prev'}
            </button>
            <button type="button" className="page-num-btn active">{pagination.page}</button>
            <button
              type="button"
              disabled={pagination.page >= pagination.totalPages || loading}
              className="page-nav-btn"
              onClick={() => setPage((p) => Math.min(pagination.totalPages, p + 1))}
            >
              {lang === 'ar' ? 'التالي' : 'Next'} ›
            </button>
          </div>
        </div>
      </section>
    </>
  );
}
