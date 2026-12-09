import { useEffect, useMemo, useState } from 'react';
import { orderStatusMap } from '../../data/ownerDashboardData.js';
import { getCafeSalesReport } from '../../utils/api.js';
import { PageHeading } from '../common/DashboardPrimitives.jsx';

function Dashboard({
  cafeId = '',
  range,
  setRange,
  setActive,
  ordersRows,
  onAdvance,
  onReject,
  products,
  cafeStatus,
  openModal,
  onToggleStock,
  refreshTrigger = 0,
  isOwner = true,
  canCreateOrder = true,
  canManageMenu = true,
  canManageStock = true,
  canViewReports = true,
  notify,
  lang = 'ar',
  t,
}) {
  const [orderFilter, setOrderFilter] = useState('all');
  const [salesReport, setSalesReport] = useState(null);

  useEffect(() => {
    if (!cafeId || !canViewReports) {
      setSalesReport(null);
      return undefined;
    }
    let active = true;
    const apiRange = (range === 'اليوم' || range === 'Today')
      ? 'today'
      : (range === 'آخر ٧ أيام' || range === 'Last 7 Days')
        ? 'week'
        : 'month';
    getCafeSalesReport(cafeId, { range: apiRange, includeTransactions: '0' })
      .then((res) => {
        if (active && res?.success && res.data) {
          setSalesReport(res.data);
        }
      })
      .catch(() => {});
    return () => { active = false; };
  }, [cafeId, range, canViewReports, refreshTrigger]);

  const fmtNum = (n, decimals = 0) => new Intl.NumberFormat(lang === 'ar' ? 'ar-EG' : 'en-US', {
    maximumFractionDigits: decimals,
    minimumFractionDigits: decimals,
  }).format(Number(n || 0));

  const summary = salesReport?.summary || {
    net: 0,
    ordersCount: 0,
    avgOrder: 0,
    discounts: 0,
    cashTotal: 0,
    digitalTotal: 0,
  };

  const cards = canViewReports ? [
    {
      label: (range === 'اليوم' || range === 'Today') ? t('todaySales') : (range === 'آخر ٧ أيام' || range === 'Last 7 Days') ? t('weekSales') : t('monthSales'),
      value: fmtNum(summary.net, 0),
      suffix: t('currency'),
      delta: `${fmtNum(summary.cashTotal, 0)} ${lang === 'ar' ? 'كاش' : 'Cash'}`,
      icon: '↗',
      tone: 'gold',
      sub: `${fmtNum(summary.digitalTotal, 0)} ${lang === 'ar' ? 'رقمي' : 'Digital'}`,
    },
    {
      label: t('totalOrders'),
      value: fmtNum(summary.ordersCount, 0),
      suffix: lang === 'ar' ? 'طلب' : 'orders',
      delta: lang === 'ar' ? 'مكتمل' : 'completed',
      icon: '▤',
      tone: 'blue',
      sub: `${fmtNum(ordersRows.filter((o) => ['new', 'preparing', 'ready'].includes(o.state)).length)} ${lang === 'ar' ? 'نشط الآن' : 'active now'}`,
    },
    {
      label: t('avgOrder'),
      value: fmtNum(summary.avgOrder, 1),
      suffix: t('currency'),
      delta: lang === 'ar' ? 'متوسط' : 'avg',
      icon: '◉',
      tone: 'green',
      sub: lang === 'ar' ? 'لكل طلب' : 'per order',
    },
    {
      label: t('discountsApplied'),
      value: fmtNum(summary.discounts, 0),
      suffix: t('currency'),
      delta: lang === 'ar' ? 'خصومات مطبقة' : 'applied discounts',
      icon: '％',
      tone: 'rose',
      sub: lang === 'ar' ? 'على طلبات مكتملة' : 'on completed orders',
    },
  ] : [
    {
      label: t('filterNew'),
      value: fmtNum(ordersRows.filter((o) => o.state === 'new').length),
      suffix: lang === 'ar' ? 'طلب' : 'orders',
      delta: lang === 'ar' ? 'تحتاج استجابة' : 'needs action',
      icon: '🔔',
      tone: 'gold',
      sub: lang === 'ar' ? 'طلبات جديدة' : 'new orders',
    },
    {
      label: t('filterPrep'),
      value: fmtNum(ordersRows.filter((o) => o.state === 'preparing').length),
      suffix: lang === 'ar' ? 'طلب' : 'orders',
      delta: lang === 'ar' ? 'في البار' : 'on bar',
      icon: '☕',
      tone: 'blue',
      sub: lang === 'ar' ? 'قيد التحضير' : 'preparing',
    },
    {
      label: t('filterReady'),
      value: fmtNum(ordersRows.filter((o) => o.state === 'ready').length),
      suffix: lang === 'ar' ? 'طلب' : 'orders',
      delta: lang === 'ar' ? 'بانتظار التسليم' : 'ready for pickup',
      icon: '✓',
      tone: 'green',
      sub: lang === 'ar' ? 'جاهز للاستلام' : 'ready',
    },
    {
      label: t('menuKpiTotal'),
      value: fmtNum(products.filter((p) => p.stock).length),
      suffix: `/ ${fmtNum(products.length)}`,
      delta: lang === 'ar' ? 'متوفر' : 'in stock',
      icon: '▦',
      tone: 'rose',
      sub: lang === 'ar' ? 'أصناف المنيو' : 'menu items',
    },
  ];

  const topSellingItems = useMemo(() => {
    const reported = Array.isArray(salesReport?.topProducts) ? salesReport.topProducts : [];
    if (reported.length > 0) {
      return reported.slice(0, 4).map((item) => {
        const matched = products.find((p) => p.id === item.id || p.name === item.name);
        return {
          id: item.id || matched?.id || item.name,
          name: lang === 'en' ? (item.nameEn || matched?.nameEn || item.name) : (item.name || matched?.name),
          category: matched?.category || item.category || '',
          price: matched?.price || `${Math.round(Number(item.revenue || 0) / Math.max(1, Number(item.quantity || 1)))} ${t('currency')}`,
          image: matched?.image || 'https://images.unsplash.com/photo-1514432324607-a09d9b4aefdd?w=400&h=400&fit=crop',
          quantity: Number(item.quantity || 0),
          productRef: matched || null,
        };
      });
    }
    return products.slice(0, 4).map((prod) => ({
      id: prod.id || prod.name,
      name: lang === 'en' ? (prod.nameEn || prod.name) : prod.name,
      category: lang === 'en' ? (prod.categoryEn || prod.category) : prod.category,
      price: prod.price,
      image: prod.image,
      quantity: Number(prod.soldToday || 0),
      productRef: prod,
    }));
  }, [salesReport, products, lang]);

  const filteredOrders = useMemo(() => {
    if (orderFilter === 'all') return ordersRows;
    return ordersRows.filter((o) => o.state === orderFilter);
  }, [ordersRows, orderFilter]);

  const outOfStockItem = products.find((p) => !p.stock);

  return (
    <>
      <PageHeading
        eyebrow={t('dashEyebrow')}
        title={t('dashTitle')}
        description={t('dashDesc')}
      >
        {canCreateOrder && (
          <button className="button button-primary" onClick={() => openModal({ type: 'new_order' })}>
            ＋ <span>{t('quickOrderBtn')}</span>
          </button>
        )}
        {canManageMenu && (
          <button className="button button-secondary" onClick={() => openModal({ type: 'product' })}>
            ＋ <span>{t('addMenuItemBtn')}</span>
          </button>
        )}
        {canViewReports && (
          <button className="button button-secondary" onClick={() => setActive('reports')}>
            ▥ <span>{t('viewReportsBtn')}</span>
          </button>
        )}
      </PageHeading>

      {/* شريط حالة الكافيه والشيفت التفاعلي */}
      <div className={`welcome-strip ${!cafeStatus.isOpen ? 'closed-strip' : ''}`}>
        <div className="welcome-copy">
          <div className="welcome-kicker">
            <span className="live-dot" style={{ background: cafeStatus.badgeColor, boxShadow: `0 0 0 3px ${cafeStatus.badgeColor}33` }} />
            {cafeStatus.isOpen ? t('shiftActive') : t('shiftClosed')}
          </div>
          <strong>{cafeStatus.isOpen ? t('goodCoffeeDay') : t('ordersPaused')}</strong>
          <span>{cafeStatus.note}</span>
        </div>
        <div className="welcome-decoration">
          <div className="cup-steam">〰</div>
          <div className="cup">☕</div>
        </div>
        <div className="welcome-status">
          <span>{t('branchStatusLabel')}</span>
          <strong>
            <i style={{ background: cafeStatus.badgeColor }} /> {cafeStatus.label}
          </strong>
          {isOwner && (
            <button onClick={() => openModal({ type: 'cafe_status', currentStatus: cafeStatus })}>
              {t('editCafeStatus')} <span>⚙</span>
            </button>
          )}
        </div>
      </div>

      {/* شريط التنبيهات والويدجت التشغيلي السريع */}
      {canManageStock && (
        <div className="dashboard-operational-strip">
          {outOfStockItem ? (
            <div className="op-widget alert-widget">
              <div className="op-icon warning">⚠️</div>
              <div className="op-content">
                <strong>{t('stockAlertTitle').replace('{name}', outOfStockItem.name)}</strong>
                <p>{t('stockAlertDesc')}</p>
              </div>
              <button
                className="button button-primary compact-btn"
                onClick={async () => {
                  await onToggleStock?.(outOfStockItem.id || outOfStockItem.name, true);
                  notify(lang === 'ar' ? `تمت إعادة توفر صنف "${outOfStockItem.name}" في المنيو` : `Item "${outOfStockItem.name}" restocked in menu`);
                }}
              >
                {t('restoreStockBtn')}
              </button>
            </div>
          ) : (
            <div className="op-widget ok-widget">
              <div className="op-icon ok">✓</div>
              <div className="op-content">
                <strong>{t('stockOkTitle')}</strong>
                <p>{t('stockOkDesc').replace('{n}', products.length)}</p>
              </div>
              <button className="button button-secondary compact-btn" onClick={() => setActive('menu')}>
                {t('viewMenuBtn')}
              </button>
            </div>
          )}
        </div>
      )}

      {/* ملخص الأرقام مع فلتر الفترة */}
      {canViewReports && (
        <div className="section-row">
          <div>
            <h2>{t('perfTitle')}</h2>
            <span>{t('perfSub').replace('{range}', range)}</span>
          </div>
          <select className="select-control" value={range} onChange={(e) => setRange(e.target.value)}>
            <option value={lang === 'ar' ? 'اليوم' : 'Today'}>{t('rangeToday')}</option>
            <option value={lang === 'ar' ? 'آخر ٧ أيام' : 'Last 7 Days'}>{t('rangeWeek')}</option>
            <option value={lang === 'ar' ? 'هذا الشهر' : 'This Month'}>{t('rangeMonth')}</option>
          </select>
        </div>
      )}

      <div className="stats-grid">
        {cards.map((card) => (
          <div className="stat-card" key={card.label}>
            <div className="stat-top">
              <span>{card.label}</span>
              <i className={`stat-icon ${card.tone}`}>{card.icon}</i>
            </div>
            <div className="stat-number">
              {card.value}
              <small>{card.suffix}</small>
            </div>
            <div className="stat-foot">
              <span className="delta">{card.delta}</span>
              <span>{card.sub}</span>
              <span className="sparkline">⌁⌁⌁</span>
            </div>
          </div>
        ))}
      </div>

      {/* المخطط والأكثر مبيعاً */}
      {(canViewReports || canManageStock) && (
        <div className="dashboard-grid">
          {canViewReports && (
            <section className="panel sales-panel">
              <div className="panel-heading">
                <div>
                  <h2>{t('salesTrendTitle')}</h2>
                  <span>{t('salesTrendSub')} {range}</span>
                </div>
                <button className="more-button" onClick={() => setActive('reports')} dangerouslySetInnerHTML={{ __html: t('detailedReport') }} />
              </div>
              <div className="chart-total">
                <strong>
                  {fmtNum(summary.net, 0)} <small>{t('currency')}</small>
                </strong>
                <span className="delta">{fmtNum(summary.ordersCount, 0)} {lang === 'ar' ? 'طلب مكتمل' : 'completed orders'}</span>
              </div>
              <SalesChart points={salesReport?.trendDataPoints || []} range={range} lang={lang} />
            </section>
          )}

          {canManageStock && (
            <section className="panel category-panel">
              <div className="panel-heading">
                <div>
                  <h2>{t('topSellingTitle')}</h2>
                  <span>{t('topSellingSub')}</span>
                </div>
                <button className="more-button" onClick={() => setActive('menu')} dangerouslySetInnerHTML={{ __html: t('fullMenuLink') }} />
              </div>
              <div className="top-selling-list">
                {topSellingItems.map((prod, idx) => (
                  <div className="product-rank-row" key={prod.id || prod.name}>
                    <span className="rank-num">0{idx + 1}</span>
                    <img src={prod.image} alt={prod.name} />
                    <div className="product-rank-info">
                      <strong>{prod.name}</strong>
                      <span>{prod.category ? `${prod.category} · ` : ''}{prod.price}</span>
                    </div>
                    <div className="product-rank-metrics">
                      <b>{fmtNum(prod.quantity)} <small>{lang === 'ar' ? 'طلب' : 'orders'}</small></b>
                      {canManageMenu && prod.productRef && (
                        <button
                          className="edit-mini-btn"
                          onClick={() => openModal({ type: 'product', product: prod.productRef })}
                          title={lang === 'ar' ? 'تعديل هذا المنتج' : 'Edit item'}
                        >
                          {lang === 'ar' ? 'تعديل ✎' : 'Edit ✎'}
                        </button>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      )}

      {/* جدول الطلبات مع تحكم مباشر */}
      {canCreateOrder && (
        <section className="panel recent-orders">
          <div className="panel-heading">
            <div>
              <h2>{t('liveOrdersTitle')}</h2>
              <span>{t('liveOrdersSub')}</span>
            </div>
            <div className="heading-actions">
              <button className="button button-primary compact-btn" onClick={() => openModal({ type: 'new_order' })}>
                ＋ {t('quickOrderBtn')}
              </button>
              <button className="more-button" onClick={() => setActive('orders')}>
                {t('allOrdersLink')} ({ordersRows.length}) <b>{lang === 'en' ? '→' : '←'}</b>
              </button>
            </div>
          </div>

          <div className="filter-tabs table-filters-inside">
            {[
              { id: 'all', label: t('filterAll') },
              { id: 'new', label: t('filterNew'), count: ordersRows.filter((o) => o.state === 'new').length },
              { id: 'preparing', label: t('filterPrep') },
              { id: 'ready', label: t('filterReady') },
            ].map((f) => (
              <button key={f.id} className={orderFilter === f.id ? 'selected' : ''} onClick={() => setOrderFilter(f.id)}>
                {f.label} {f.count > 0 && <b>{f.count}</b>}
              </button>
            ))}
          </div>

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
                {filteredOrders.slice(0, 5).map((order) => {
                  const customerName = lang === 'en' && order.customerEn ? order.customerEn : order.customer;
                  const itemsText = lang === 'en' && order.itemsEn ? order.itemsEn : order.items;
                  const timeText = lang === 'en' && order.timeEn ? order.timeEn : order.time;
                  const totalText = typeof order.total === 'number' ? `${order.total} ${t('currency')}` : (lang === 'en' && order.totalEn ? order.totalEn : order.total);
                  const statusLabel = orderStatusMap[lang]?.[order.state] || order.status;

                  return (
                    <tr key={order.id}>
                      <td className="order-id">
                        <button
                          className="order-id-link"
                          onClick={() => openModal({ type: 'order_detail', order })}
                          title={lang === 'ar' ? 'عرض الفاتورة' : 'View receipt'}
                        >
                          {order.id}
                        </button>
                      </td>
                      <td>
                        <strong>{customerName}</strong>
                        {(order.customerPhone || order.phone) && (
                          <div>
                            <a
                              href={`tel:${order.customerPhone || order.phone}`}
                              dir="ltr"
                              style={{ fontSize: 11.5, fontWeight: 700, color: '#0f766e', textDecoration: 'none' }}
                            >
                              📞 {order.customerPhone || order.phone}
                            </a>
                          </div>
                        )}
                      </td>
                      <td className="muted-cell">{itemsText}</td>
                      <td className="muted-cell">{timeText}</td>
                      <td><strong>{totalText}</strong></td>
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
                        ) : (
                          <span className="muted-cell">{t('actCompleted')}</span>
                        )}
                      </td>
                      <td>
                        <button
                          className="table-action subtle-action view-receipt-btn"
                          onClick={() => openModal({ type: 'order_detail', order })}
                          title={lang === 'ar' ? 'عرض فاتورة الطلب' : 'View Receipt'}
                        >
                          {t('actViewBill')}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </>
  );
}

function SalesChart({ points = [], range, lang = 'ar' }) {
  const chartConfig = useMemo(() => {
    const validPoints = Array.isArray(points) && points.length > 0
      ? points
      : (range === 'اليوم' || range === 'Today'
        ? (lang === 'en' ? ['8 AM', '12 PM', '4 PM', '8 PM'] : ['٨ ص', '١٢ م', '٤ م', '٨ م']).map((lbl) => ({ label: lbl, amount: 0 }))
        : [{ label: lang === 'en' ? 'Period' : 'الفترة', amount: 0 }]);

    const maxAmount = Math.max(...validPoints.map((p) => Number(p.amount || 0)), 1);
    const stepX = validPoints.length > 1 ? 720 / (validPoints.length - 1) : 720;
    const coords = validPoints.map((p, idx) => {
      const x = validPoints.length > 1 ? Math.round(idx * stepX) : 360;
      const ratio = Math.max(0, Math.min(1, Number(p.amount || 0) / maxAmount));
      const y = Math.round(160 - ratio * 140);
      return { x, y };
    });

    const linePath = coords.length === 1
      ? `M0 ${coords[0].y} L720 ${coords[0].y}`
      : coords.map((pt, i) => `${i === 0 ? 'M' : 'L'}${pt.x} ${pt.y}`).join(' ');
    const fillPath = `${linePath} V180 H0Z`;
    const fmtTick = (val) => new Intl.NumberFormat(lang === 'ar' ? 'ar-EG' : 'en-US', { maximumFractionDigits: 0 }).format(val);

    return {
      path: linePath,
      fill: fillPath,
      xLabels: validPoints.slice(0, 7).map((p) => (lang === 'en' ? (p.labelEn || p.label) : (p.labelAr || p.label))),
      yLabels: [fmtTick(maxAmount), fmtTick(Math.round(maxAmount * 0.66)), fmtTick(Math.round(maxAmount * 0.33)), fmtTick(0)],
    };
  }, [points, range, lang]);

  return (
    <div className="chart">
      <div className="chart-y">
        {chartConfig.yLabels.map((lbl, idx) => (
          <span key={`${lbl}-${idx}`}>{lbl}</span>
        ))}
      </div>
      <div className="chart-plot">
        <div className="chart-grid">
          <i />
          <i />
          <i />
          <i />
        </div>
        <svg viewBox="0 0 720 180" preserveAspectRatio="none" role="img" aria-label="منحنى المبيعات">
          <defs>
            <linearGradient id="fill" x1="0" x2="0" y1="0" y2="1">
              <stop offset="0%" stopColor="#c57a42" stopOpacity=".24" />
              <stop offset="100%" stopColor="#c57a42" stopOpacity="0" />
            </linearGradient>
          </defs>
          <path d={chartConfig.fill} fill="url(#fill)" />
          <path
            d={chartConfig.path}
            fill="none"
            stroke="#b96d3c"
            strokeWidth="3.5"
            vectorEffect="non-scaling-stroke"
            strokeLinecap="round"
          />
        </svg>
        <div className="chart-x">
          {chartConfig.xLabels.map((lbl, idx) => (
            <span key={`${lbl}-${idx}`}>{lbl}</span>
          ))}
        </div>
      </div>
    </div>
  );
}

export default Dashboard;
