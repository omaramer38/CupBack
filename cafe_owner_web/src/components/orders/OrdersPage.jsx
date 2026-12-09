import { useEffect, useMemo, useState } from 'react';
import { orderStatusMap } from '../../data/ownerDashboardData.js';
import { formatOrderDisplayTime, formatShortOrderId, getOrderAmount, getOrderIsoDate } from '../../utils/orderFormatters.js';
import { PageHeading } from '../common/DashboardPrimitives.jsx';

function OrdersPage({ rows, cafeIdentity, onRefreshOrders, onAdvance, onReject, openModal, notify, lang = 'ar', t }) {
  const [period, setPeriod] = useState('today');
  const [filter, setFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [refreshingOrders, setRefreshingOrders] = useState(false);
  const PAGE_SIZE = 25;

  // L8: Server-side filtering when period, status filter, or search changes (debounced)
  useEffect(() => {
    if (typeof onRefreshOrders !== 'function') return;
    const timer = setTimeout(() => {
      onRefreshOrders({
        period: period === 'yesterday' ? 'week' : period,
        status: filter,
        search: search.trim(),
      }).catch(() => {});
    }, search.trim() ? 280 : 0);
    return () => clearTimeout(timer);
  }, [period, filter, search]);

  const { todayStr, yesterdayStr, weekAgoStr, monthPrefix } = useMemo(() => {
    const now = new Date();
    const toIso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const yest = new Date(now);
    yest.setDate(yest.getDate() - 1);
    const week = new Date(now);
    week.setDate(week.getDate() - 6);
    return {
      todayStr: toIso(now),
      yesterdayStr: toIso(yest),
      weekAgoStr: toIso(week),
      monthPrefix: toIso(now).slice(0, 7),
    };
  }, []);

  // 1. Calculate Today's dedicated metrics dynamically from actual dates (excluding rejected from revenue)
  const todayOrders = useMemo(() => {
    return rows.filter((r) => getOrderIsoDate(r) === todayStr);
  }, [rows, todayStr]);

  const todayCount = todayOrders.length;
  const todayRevenue = useMemo(
    () => Math.round(todayOrders.filter((r) => r.state !== 'rejected').reduce((sum, r) => sum + getOrderAmount(r), 0) * 100) / 100,
    [todayOrders]
  );

  // 2. Filter orders by selected Period dynamically
  const periodOrders = useMemo(() => {
    return rows.filter((order) => {
      if (period === 'all') return true;
      const d = getOrderIsoDate(order);
      if (!d) return false;
      if (period === 'today') return d === todayStr;
      if (period === 'yesterday') return d === yesterdayStr;
      if (period === 'week') return d >= weekAgoStr;
      if (period === 'month') return d.startsWith(monthPrefix);
      return true;
    });
  }, [rows, period, todayStr, yesterdayStr, weekAgoStr, monthPrefix]);

  const periodTotalCount = periodOrders.length;
  const periodRevenue = useMemo(
    () => Math.round(periodOrders.filter((r) => r.state !== 'rejected').reduce((sum, r) => sum + getOrderAmount(r), 0) * 100) / 100,
    [periodOrders]
  );
  const periodNewCount = periodOrders.filter((r) => r.state === 'new').length;
  const periodPrepCount = periodOrders.filter((r) => r.state === 'preparing').length;
  const periodReadyCount = periodOrders.filter((r) => r.state === 'ready').length;

  // 3. Filter by Status & Search within the chosen period
  const filtered = useMemo(() => {
    return periodOrders.filter((order) => {
      if (filter !== 'all' && order.state !== filter) return false;
      if (search.trim()) {
        const query = search.toLowerCase().trim();
        const customerName = String(lang === 'en' && order.customerEn ? order.customerEn : (order.customer || '')).toLowerCase();
        const customerPhone = String(order.customerPhone || order.phone || '').toLowerCase();
        const items = String(lang === 'en' && order.itemsEn ? order.itemsEn : (order.items || '')).toLowerCase();
        const id = String(order.id || '').toLowerCase();
        const shortId = formatShortOrderId(order.id).toLowerCase();
        return id.includes(query) || shortId.includes(query) || customerName.includes(query) || customerPhone.includes(query) || items.includes(query);
      }
      return true;
    });
  }, [periodOrders, filter, search, lang]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pagedOrders = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return filtered.slice(start, start + PAGE_SIZE);
  }, [filtered, safePage]);

  const periodOptions = [
    { id: 'today', label: t('periodToday'), icon: '☀️' },
    { id: 'yesterday', label: t('periodYesterday'), icon: '⏳' },
    { id: 'week', label: t('periodWeek'), icon: '📅' },
    { id: 'month', label: t('periodMonth'), icon: '🗓️' },
    { id: 'all', label: t('periodAll'), icon: '♾️' },
  ];

  const filterTabs = [
    { id: 'all', label: t('filterAll'), count: periodTotalCount },
    { id: 'new', label: t('filterNew'), count: periodNewCount, badgeColor: '#b96d3c' },
    { id: 'preparing', label: t('filterPrep'), count: periodPrepCount, badgeColor: '#4d7b9d' },
    { id: 'ready', label: t('filterReady'), count: periodReadyCount, badgeColor: '#7c538f' },
    { id: 'done', label: t('filterDone'), count: periodOrders.filter((r) => r.state === 'done').length },
    { id: 'rejected', label: t('filterRejected'), count: periodOrders.filter((r) => r.state === 'rejected').length },
  ];

  const getPeriodTitle = () => {
    if (period === 'today') return lang === 'ar' ? 'إجمالي طلبات اليوم' : "Today's Orders";
    if (period === 'yesterday') return lang === 'ar' ? 'إجمالي طلبات أمس' : "Yesterday's Orders";
    if (period === 'week') return lang === 'ar' ? 'طلبات آخر ٧ أيام' : "Last 7 Days Orders";
    if (period === 'month') return lang === 'ar' ? 'طلبات هذا الشهر' : "This Month Orders";
    return lang === 'ar' ? 'إجمالي كل الطلبات' : 'All Recorded Orders';
  };

  const handleRealRefresh = async () => {
    setRefreshingOrders(true);
    try {
      if (onRefreshOrders) await onRefreshOrders();
      notify(lang === 'ar' ? 'تم تحديث قائمة الطلبات من السيرفر ✓' : 'Orders refreshed from server ✓');
    } catch {
      notify(lang === 'ar' ? 'تعذر تحديث الطلبات' : 'Failed to refresh orders');
    } finally {
      setRefreshingOrders(false);
    }
  };

  return (
    <>
      <PageHeading
        eyebrow={t('ordersEyebrow')}
        title={t('ordersMainTitle')}
        description={t('ordersMainDesc')}
      >
        <button
          type="button"
          className="button button-secondary"
          onClick={() => openModal({
            type: 'export_orders',
            filteredList: filtered,
            allList: rows,
            periodLabel: getPeriodTitle(),
            cafeName: lang === 'ar' ? (cafeIdentity?.name || 'الكافيه') : (cafeIdentity?.nameEn || cafeIdentity?.name || 'Cafe')
          })}
          title={lang === 'ar' ? 'تصدير الطلبات (Excel أو CSV)' : 'Export Orders (Excel or CSV)'}
        >
          📥 <span>{lang === 'ar' ? 'تصدير التقرير' : 'Export'}</span>
        </button>
        <button className="button button-secondary" disabled={refreshingOrders} onClick={handleRealRefresh}>
          ↻ <span>{refreshingOrders ? (lang === 'ar' ? 'جاري التحديث...' : 'Refreshing...') : t('refreshBtn')}</span>
        </button>
        <button className="button button-primary" onClick={() => openModal({ type: 'new_order' })}>
          ＋ <span>{t('quickOrderBtn')}</span>
        </button>
      </PageHeading>

      {/* شريط الفلترة الزمنية التفاعلي */}
      <div className="orders-period-bar">
        <div className="period-segmented-wrap">
          <span className="period-label">
            <i className="period-icon">📅</i> {t('periodFilter')}
          </span>
          <div className="period-pill-buttons">
            {periodOptions.map((opt) => (
              <button
                key={opt.id}
                className={`period-pill ${period === opt.id ? 'active' : ''}`}
                onClick={() => { setPeriod(opt.id); setPage(1); }}
              >
                <span className="opt-emoji">{opt.icon}</span>
                <span>{opt.label}</span>
                <small className="opt-count">
                  {opt.id === 'today'
                    ? todayCount
                    : opt.id === 'yesterday'
                    ? rows.filter((r) => getOrderIsoDate(r) === yesterdayStr).length
                    : opt.id === 'week'
                    ? rows.filter((r) => getOrderIsoDate(r) >= weekAgoStr).length
                    : opt.id === 'month'
                    ? rows.filter((r) => getOrderIsoDate(r).startsWith(monthPrefix)).length
                    : rows.length}
                </small>
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* 4 كروت مؤشرات الأداء المتجاوبة مع الفترة الزمنية */}
      <div className="stats-grid orders-kpi-grid">
        <div className="stat-card" onClick={() => setFilter('all')} style={{ cursor: 'pointer' }}>
          <div className="stat-top">
            <span>{getPeriodTitle()}</span>
            <i className="stat-icon gold">▤</i>
          </div>
          <div className="stat-number">
            {periodTotalCount} <small>{lang === 'ar' ? 'طلب' : 'orders'}</small>
          </div>
          <div className="stat-foot">
            <span className="delta">
              ⚡ {t('todayOrdersCountBadge').replace('{n}', todayCount)}
            </span>
            <span>{lang === 'ar' ? `المبيعات: ${periodRevenue} ج.م` : `Sales: ${periodRevenue} EGP`}</span>
          </div>
        </div>

        <div className="stat-card" onClick={() => setFilter('new')} style={{ cursor: 'pointer' }}>
          <div className="stat-top">
            <span>{t('ordersKpiNew')}</span>
            <i className="stat-icon rose">🔔</i>
          </div>
          <div className="stat-number" style={{ color: periodNewCount > 0 ? '#b96d3c' : undefined }}>
            {periodNewCount} <small>{lang === 'ar' ? 'يحتاج استجابة' : 'action required'}</small>
          </div>
          <div className="stat-foot">
            <span className="delta" style={{ background: '#fdf0ee', color: '#b55a50' }}>
              {periodNewCount > 0 ? (lang === 'ar' ? 'فوري' : 'Urgent') : '0'}
            </span>
            <span>{lang === 'ar' ? 'في الانتظار' : 'pending'}</span>
          </div>
        </div>

        <div className="stat-card" onClick={() => setFilter('preparing')} style={{ cursor: 'pointer' }}>
          <div className="stat-top">
            <span>{t('ordersKpiPrep')}</span>
            <i className="stat-icon blue">☕</i>
          </div>
          <div className="stat-number">
            {periodPrepCount} <small>{lang === 'ar' ? 'في البار' : 'at the bar'}</small>
          </div>
          <div className="stat-foot">
            <span className="delta" style={{ background: '#eaf2fa', color: '#456f96' }}>
              {lang === 'ar' ? 'جاري التحضير' : 'In progress'}
            </span>
            <span>{lang === 'ar' ? 'للباريستا' : 'barista'}</span>
          </div>
        </div>

        <div className="stat-card" onClick={() => setFilter('ready')} style={{ cursor: 'pointer' }}>
          <div className="stat-top">
            <span>{t('ordersKpiReady')}</span>
            <i className="stat-icon green">✓</i>
          </div>
          <div className="stat-number" style={{ color: periodReadyCount > 0 ? '#43836a' : undefined }}>
            {periodReadyCount} <small>{lang === 'ar' ? 'جاهز للتسليم' : 'ready for pickup'}</small>
          </div>
          <div className="stat-foot">
            <span className="delta" style={{ background: '#e9f3ec', color: '#3e7d56' }}>
              {lang === 'ar' ? 'في انتظار العميل' : 'awaiting customer'}
            </span>
          </div>
        </div>
      </div>

      {/* Orders Filter & Search Toolbar */}
      <div className="orders-toolbar-wrap">
        <div className="filter-tabs compact orders-tabs">
          {filterTabs.map((tab) => (
            <button
              key={tab.id}
              className={filter === tab.id ? 'selected' : ''}
              onClick={() => { setFilter(tab.id); setPage(1); }}
            >
              {tab.label}
              {tab.count > 0 && (
                <b style={tab.badgeColor ? { background: tab.badgeColor, color: '#fff', borderRadius: '4px', padding: '1px 5px', marginLeft: 4, marginRight: 4 } : undefined}>
                  {tab.count}
                </b>
              )}
            </button>
          ))}
        </div>

        <div className="searchbox orders-search">
          <span>⌕</span>
          <input
            value={search}
            onChange={(e) => { setSearch(e.target.value); setPage(1); }}
            placeholder={t('ordersSearchPlaceholder')}
          />
          {search && (
            <button className="search-clear-btn" onClick={() => setSearch('')}>×</button>
          )}
        </div>
      </div>

      {/* Orders Table Panel */}
      <section className="panel table-panel">
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>{t('thOrder')}</th>
                <th>{t('thCustomer')}</th>
                <th>{t('thItems')}</th>
                <th>{t('thTime')}</th>
                <th>{t('thTotal')}</th>
                <th>{t('thStatus')}</th>
                <th>{t('thAction')}</th>
                <th>{t('thBill')}</th>
              </tr>
            </thead>
            <tbody>
              {pagedOrders.map((order) => {
                const customerName = lang === 'en' && order.customerEn ? order.customerEn : order.customer;
                const itemsText = lang === 'en' && order.itemsEn ? order.itemsEn : order.items;
                const timeText = formatOrderDisplayTime(order, lang, todayStr);
                const totalText = typeof order.total === 'number' ? `${order.total} ${t('currency')}` : (lang === 'en' && order.totalEn ? order.totalEn : order.total);
                const statusLabel = orderStatusMap[lang]?.[order.state] || order.status;

                return (
                  <tr key={order.id} className={`order-row state-${order.state}`}>
                    <td className="order-id">
                      <button
                        className="order-id-link"
                        onClick={() => openModal({ type: 'order_detail', order })}
                        title={`${order.id} — ${lang === 'ar' ? 'عرض تفاصيل الفاتورة' : 'View receipt'}`}
                      >
                        {formatShortOrderId(order.id)}
                      </button>
                    </td>
                    <td>
                      <div className="customer-cell">
                        <div className="customer-avatar">
                          {customerName ? customerName[0] : 'ع'}
                        </div>
                        <div>
                          <strong>{customerName}</strong>
                          {(order.customerPhone || order.phone) && (
                            <div>
                              <a
                                href={`tel:${order.customerPhone || order.phone}`}
                                dir="ltr"
                                style={{ fontSize: 12, fontWeight: 700, color: '#0f766e', textDecoration: 'none', display: 'inline-block' }}
                                title={lang === 'ar' ? 'الاتصال بالعميل' : 'Call customer'}
                              >
                                📞 {order.customerPhone || order.phone}
                              </a>
                            </div>
                          )}
                          <small>{order.orderType || (order.state === 'new' ? (lang === 'ar' ? 'طلب جديد' : 'New order') : (lang === 'ar' ? 'عميل مقهى' : 'Cafe customer'))}</small>
                        </div>
                      </div>
                    </td>
                    <td className="items-cell">
                      <span>{itemsText}</span>
                      {order.customerNotes && (
                        <div style={{ fontSize: 11, color: '#b45309', marginTop: 2 }}>
                          📝 {order.customerNotes}
                        </div>
                      )}
                    </td>
                    <td className="muted-cell">{timeText}</td>
                    <td>
                      <strong className="order-total-val">{totalText}</strong>
                    </td>
                    <td>
                      <span className={`status-pill ${order.state}`}>{statusLabel}</span>
                    </td>
                    <td>
                      {order.state === 'new' ? (
                        <div className="order-actions">
                          <button className="table-action approve-btn" onClick={() => onAdvance(order.id)}>
                            {t('actAccept')}
                          </button>
                          <button className="table-action reject-action" onClick={() => onReject(order)}>
                            {t('actReject')}
                          </button>
                        </div>
                      ) : order.state === 'preparing' ? (
                        <button className="table-action ready-btn" onClick={() => onAdvance(order.id)}>
                          {t('actReady')}
                        </button>
                      ) : order.state === 'ready' ? (
                        <button className="table-action done-btn" onClick={() => onAdvance(order.id)}>
                          {t('actDeliver')}
                        </button>
                      ) : order.state === 'rejected' ? (
                        <span className="rejected-badge">{lang === 'ar' ? 'مرفوض ✕' : 'Rejected ✕'}</span>
                      ) : (
                        <span className="muted-cell">{t('actCompleted')}</span>
                      )}
                    </td>
                    <td>
                      <button
                        className="table-action subtle-action view-receipt-btn"
                        onClick={() => openModal({ type: 'order_detail', order })}
                        title={lang === 'ar' ? 'معاينة الفاتورة' : 'View Receipt'}
                      >
                        {t('actViewBill')}
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {totalPages > 1 && (
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '12px 16px', borderTop: '1px solid #f0e6dc', fontSize: 12.5, color: '#7c6858' }}>
              <span>
                {lang === 'ar' ? `صفحة ${safePage} من ${totalPages} (${filtered.length} طلب)` : `Page ${safePage} of ${totalPages} (${filtered.length} orders)`}
              </span>
              <div style={{ display: 'flex', gap: 8 }}>
                <button
                  type="button"
                  className="button button-secondary compact-btn"
                  disabled={safePage <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  {lang === 'ar' ? 'السابق' : 'Previous'}
                </button>
                <button
                  type="button"
                  className="button button-secondary compact-btn"
                  disabled={safePage >= totalPages}
                  onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                >
                  {lang === 'ar' ? 'التالي' : 'Next'}
                </button>
              </div>
            </div>
          )}
          {filtered.length === 0 && (
            <div className="empty-state orders-empty">
              <span className="empty-icon">☕</span>
              <strong>{lang === 'ar' ? 'لا توجد طلبات مطابقة لهذه الفترة' : 'No matching orders in this period'}</strong>
              <p>{lang === 'ar' ? 'جرّب التبديل لفترة أخرى مثل "هذا الشهر" أو "كل الفترات" لرؤية باقي الطلبات.' : 'Try switching to another period like "This Month" or "All Time".'}</p>
              <button className="button button-secondary compact-btn" onClick={() => { setPeriod('all'); setFilter('all'); setSearch(''); }}>
                {lang === 'ar' ? 'عرض كل الطلبات' : 'Show All Orders'}
              </button>
            </div>
          )}
        </div>
      </section>
    </>
  );
}

export default OrdersPage;
