import { useEffect, useState } from 'react';
import {
  getCafeFinanceOrders,
  getCafeFinanceSummary,
  getCafePlatformInvoices,
} from '../utils/api.js';

// Arabic Tafqeet Helper for Egyptian Pounds (kept exported for PlatformAdminDashboard receipts)
export function tafqeetEGP(num) {
  if (!num || isNaN(num) || num <= 0) return 'صفر جنيه مصري';
  const n = Math.floor(num);
  const ones = ['', 'واحد', 'اثنان', 'ثلاثة', 'أربعة', 'خمسة', 'ستة', 'سبعة', 'ثمانية', 'تسعة'];
  const tens = ['', 'عشرة', 'عشرون', 'ثلاثون', 'أربعون', 'خمسون', 'ستون', 'سبعون', 'ثمانون', 'تسعون'];
  const teens = ['عشرة', 'أحد عشر', 'اثنا عشر', 'ثلاثة عشر', 'أربعة عشر', 'خمسة عشر', 'ستة عشر', 'سبعة عشر', 'ثمانية عشر', 'تسعة عشر'];
  const hundreds = ['', 'مائة', 'مائتان', 'ثلاثمائة', 'أربعمائة', 'خمسمائة', 'ستمائة', 'سبعمائة', 'ثمانمائة', 'تسعمائة'];

  function convertGroup(val) {
    let res = '';
    const h = Math.floor(val / 100);
    const rem = val % 100;
    const t = Math.floor(rem / 10);
    const o = rem % 10;
    if (h > 0) res += hundreds[h];
    if (rem > 0) {
      if (res) res += ' و';
      if (rem >= 10 && rem <= 19) res += teens[rem - 10];
      else if (o > 0) res += ones[o] + (t > 0 ? ' و' + tens[t] : '');
      else if (t > 0) res += tens[t];
    }
    return res;
  }

  const thousands = Math.floor(n / 1000);
  const remainder = n % 1000;
  let text = '';
  if (thousands > 0) {
    if (thousands === 1) text += 'ألف';
    else if (thousands === 2) text += 'ألفان';
    else if (thousands >= 3 && thousands <= 10) text += convertGroup(thousands) + ' آلاف';
    else text += convertGroup(thousands) + ' ألف';
  }
  if (remainder > 0) {
    if (text) text += ' و';
    text += convertGroup(remainder);
  }
  return `فقط وقدره ${text} جنيه مصري لا غير`;
}

function currentMonthIso() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Cairo',
    year: 'numeric',
    month: '2-digit',
  }).format(new Date());
}

export default function FinanceHub({
  cafeId = '',
  cafeName = '',
  refreshTrigger = 0,
  notify,
  lang = 'ar',
}) {
  const isAr = lang === 'ar';
  const money = (n) =>
    `${new Intl.NumberFormat(isAr ? 'ar-EG' : 'en-US').format(Math.round((n || 0) * 100) / 100)} ${isAr ? 'ج.م' : 'EGP'}`;

  const [activeTab, setActiveTab] = useState('summary'); // 'summary' | 'orders'
  const [selectedMonth, setSelectedMonth] = useState(() => currentMonthIso());
  const [ordersPage, setOrdersPage] = useState(1);
  const [loading, setLoading] = useState(false);

  const [summary, setSummary] = useState({
    ordersCount: 0,
    netSales: 0,
    cashSales: 0,
    onlineSales: 0,
    totalDiscounts: 0,
    commissionRate: 0,
    fixedFeePerOrder: 0,
    monthlySubscriptionFee: 0,
    platformCommission: 0,
    cafeNetEarnings: 0,
    outstandingPlatformDue: 0,
  });

  const [invoices, setInvoices] = useState([]);
  const [ordersData, setOrdersData] = useState({
    items: [],
    pagination: { page: 1, pageSize: 25, total: 0, totalPages: 1 },
  });

  async function loadFinanceData(page = ordersPage) {
    if (!cafeId) return;
    setLoading(true);
    try {
      const [sumRes, invRes, ordRes] = await Promise.all([
        getCafeFinanceSummary(cafeId, { month: selectedMonth }),
        getCafePlatformInvoices(cafeId, { pageSize: 20 }),
        getCafeFinanceOrders(cafeId, { month: selectedMonth, page, pageSize: 25 }),
      ]);
      if (sumRes?.success && sumRes.data) setSummary(sumRes.data);
      if (invRes?.success && Array.isArray(invRes.data?.items)) setInvoices(invRes.data.items);
      if (ordRes?.success && ordRes.data) {
        setOrdersData({
          items: Array.isArray(ordRes.data.items) ? ordRes.data.items : [],
          pagination: ordRes.data.pagination || { page: 1, pageSize: 25, total: 0, totalPages: 1 },
        });
      }
    } catch (err) {
      notify?.(isAr ? `تعذر تحميل الحسابات: ${err.message}` : `Failed to load accounts: ${err.message}`);
    } finally {
      setLoading(false);
    }
  }

  async function loadOrdersPage(page) {
    if (!cafeId) return;
    setLoading(true);
    try {
      const ordRes = await getCafeFinanceOrders(cafeId, { month: selectedMonth, page, pageSize: 25 });
      if (ordRes?.success && ordRes.data) {
        setOrdersData({
          items: Array.isArray(ordRes.data.items) ? ordRes.data.items : [],
          pagination: ordRes.data.pagination || { page, pageSize: 25, total: 0, totalPages: 1 },
        });
      }
    } catch (err) {
      notify?.(isAr ? `تعذر تحميل الطلبات: ${err.message}` : `Failed to load orders: ${err.message}`);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    setOrdersPage(1);
    loadFinanceData(1);
  }, [cafeId, selectedMonth, refreshTrigger]);

  const invoiceStatusLabel = (status) => {
    const s = String(status || '').toUpperCase();
    if (s === 'PAID') return { text: isAr ? 'مسددة' : 'Paid', cls: 'completed' };
    if (s === 'PARTIALLY_PAID') return { text: isAr ? 'مسددة جزئياً' : 'Partial', cls: 'preparing' };
    if (s === 'OVERDUE') return { text: isAr ? 'متأخرة' : 'Overdue', cls: 'rejected' };
    return { text: isAr ? 'مفتوحة' : 'Issued', cls: 'preparing' };
  };

  return (
    <div className="finance-hub-pro">
      <div className="page-heading">
        <div>
          <span className="eyebrow">
            {isAr ? `حسابات المنصة · ${cafeName || cafeId}` : `Platform Accounts · ${cafeName || cafeId}`}
          </span>
          <h1>{isAr ? 'حسابات الطلبات والمنصة' : 'Platform Orders & Accounts'}</h1>
          <p>
            {isAr
              ? 'ملخص مبيعات طلبات التطبيق، حصة منصة CupBack، صافي مستحقات الكافيه، والفواتير الرسمية.'
              : 'Track completed platform order sales, CupBack commission, your net share, and invoices.'}
          </p>
        </div>

        <div className="heading-actions" style={{ display: 'flex', gap: '10px', alignItems: 'center' }}>
          <input
            type="month"
            className="text-input"
            style={{ width: 'auto', minWidth: '155px' }}
            value={selectedMonth}
            onChange={(e) => setSelectedMonth(e.target.value || currentMonthIso())}
          />
        </div>
      </div>

      {/* 4 Core Platform-Only KPI Cards */}
      <div className="stats-grid customer-stats-grid" style={{ marginBottom: '20px' }}>
        <div className="stat-card stat-card-rich">
          <div className="stat-card-header">
            <span className="stat-icon-wrap" style={{ background: 'rgba(67, 131, 106, 0.14)', color: '#2e7d32' }}>💵</span>
            <span className="stat-tag success-tag">{summary.ordersCount} {isAr ? 'طلب مكتمل' : 'orders'}</span>
          </div>
          <div className="stat-card-title">{isAr ? 'إجمالي مبيعات الطلبات' : 'Completed Order Sales'}</div>
          <div className="stat-card-val-row">
            <span className="stat-main-number text-success">{loading ? '...' : money(summary.netSales)}</span>
          </div>
          <div className="stat-sub-info">
            <span>
              {isAr
                ? `كاش: ${money(summary.cashSales)} · أونلاين: ${money(summary.onlineSales)}`
                : `Cash: ${money(summary.cashSales)} · Online: ${money(summary.onlineSales)}`}
            </span>
          </div>
        </div>

        <div className="stat-card stat-card-rich">
          <div className="stat-card-header">
            <span className="stat-icon-wrap" style={{ background: 'rgba(185, 109, 60, 0.14)', color: '#b96d3c' }}>🏦</span>
            <span className="stat-tag fire-tag">
              {summary.commissionRate > 0 ? `${summary.commissionRate}%` : (summary.fixedFeePerOrder > 0 ? `${money(summary.fixedFeePerOrder)} / طلب` : '0%')}
            </span>
          </div>
          <div className="stat-card-title">{isAr ? 'حصة المنصة (العمولة)' : 'Platform Share'}</div>
          <div className="stat-card-val-row">
            <span className="stat-main-number">{loading ? '...' : money(summary.platformCommission)}</span>
          </div>
          <div className="stat-sub-info">
            <span>
              {isAr
                ? `نسبة ${summary.commissionRate}%${summary.fixedFeePerOrder > 0 ? ` + ${money(summary.fixedFeePerOrder)} / طلب` : ''}`
                : `${summary.commissionRate}% commission`}
            </span>
          </div>
        </div>

        <div className="stat-card stat-card-rich">
          <div className="stat-card-header">
            <span className="stat-icon-wrap" style={{ background: 'rgba(22, 101, 52, 0.14)', color: '#166534' }}>📊</span>
            <span className="stat-tag success-tag">{isAr ? 'صافي الكافيه' : 'Cafe Share'}</span>
          </div>
          <div className="stat-card-title">{isAr ? 'صافي أرباحك من الطلبات' : 'Your Net Earnings'}</div>
          <div className="stat-card-val-row">
            <span className="stat-main-number" style={{ color: '#166534' }}>
              {loading ? '...' : money(summary.cafeNetEarnings)}
            </span>
          </div>
          <div className="stat-sub-info">
            <span>{isAr ? 'إجمالي المبيعات − حصة المنصة' : 'Order Sales − Platform Share'}</span>
          </div>
        </div>

        <div className="stat-card stat-card-rich">
          <div className="stat-card-header">
            <span className="stat-icon-wrap" style={{ background: 'rgba(30, 64, 175, 0.12)', color: '#1d4ed8' }}>🧾</span>
            <span className="stat-tag">{invoices.length} {isAr ? 'فاتورة' : 'invoices'}</span>
          </div>
          <div className="stat-card-title">{isAr ? 'مستحقات فواتير المنصة' : 'Open Platform Balance'}</div>
          <div className="stat-card-val-row">
            <span className="stat-main-number" style={{ color: summary.outstandingPlatformDue > 0 ? '#b91c1c' : '#166534' }}>
              {loading ? '...' : money(summary.outstandingPlatformDue)}
            </span>
          </div>
          <div className="stat-sub-info">
            <span>
              {summary.monthlySubscriptionFee > 0
                ? (isAr ? `الاشتراك الشهري: ${money(summary.monthlySubscriptionFee)}` : `Monthly fee: ${money(summary.monthlySubscriptionFee)}`)
                : (isAr ? 'الرصيد المفتوح لحساب المنصة' : 'Outstanding invoices balance')}
            </span>
          </div>
        </div>
      </div>

      {/* 2 Clean Tabs */}
      <div className="menu-categories-ribbon" style={{ marginBottom: '16px' }}>
        <button
          type="button"
          className={`cat-pill-btn ${activeTab === 'summary' ? 'active' : ''}`}
          onClick={() => setActiveTab('summary')}
        >
          <span>📊</span>
          <span>{isAr ? 'ملخص الحسابات والفواتير' : 'Summary & Invoices'}</span>
        </button>
        <button
          type="button"
          className={`cat-pill-btn ${activeTab === 'orders' ? 'active' : ''}`}
          onClick={() => setActiveTab('orders')}
        >
          <span>🧾</span>
          <span>{isAr ? 'تفاصيل الطلبات المكتملة' : 'Completed Orders Ledger'}</span>
          <span className="cat-count-badge">{ordersData.pagination.total}</span>
        </button>
      </div>

      {/* TAB 1: Summary + Real Platform Invoices */}
      {activeTab === 'summary' && (
        <div style={{ display: 'grid', gap: '18px' }}>
          <section className="panel customers-table-panel">
            <div className="table-wrap">
              <table className="customers-table-pro">
                <thead>
                  <tr>
                    <th>{isAr ? 'البند' : 'Item'}</th>
                    <th>{isAr ? 'التفاصيل' : 'Details'}</th>
                    <th>{isAr ? 'المبلغ' : 'Amount'}</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td><strong>{isAr ? 'مبيعات الطلبات المكتملة (كاش)' : 'Completed Orders (Cash)'}</strong></td>
                    <td>{isAr ? 'تحصيل مباشر عند استلام العميل من الكافيه' : 'Collected in cash at cafe'}</td>
                    <td><strong>{money(summary.cashSales)}</strong></td>
                  </tr>
                  <tr>
                    <td><strong>{isAr ? 'مبيعات الطلبات المكتملة (أونلاين)' : 'Completed Orders (Online)'}</strong></td>
                    <td>{isAr ? 'تحصيل إلكتروني عبر التطبيق' : 'Collected online via app'}</td>
                    <td><strong>{money(summary.onlineSales)}</strong></td>
                  </tr>
                  <tr>
                    <td><strong>{isAr ? 'خصومات العروض والولاء المطبقة' : 'Order Discounts Applied'}</strong></td>
                    <td>{isAr ? 'إجمالي الخصومات الممنوحة للعملاء على الطلبات' : 'Total customer discounts on completed orders'}</td>
                    <td>{money(summary.totalDiscounts)}</td>
                  </tr>
                  <tr>
                    <td><strong>{isAr ? 'حصة منصة CupBack من الطلبات' : 'CupBack Commission Share'}</strong></td>
                    <td>
                      {isAr
                        ? `نسبة ${summary.commissionRate}%${summary.fixedFeePerOrder > 0 ? ` + ${money(summary.fixedFeePerOrder)} / طلب` : ''}`
                        : `${summary.commissionRate}% + fixed fee`}
                    </td>
                    <td style={{ color: '#b96d3c', fontWeight: 700 }}>− {money(summary.platformCommission)}</td>
                  </tr>
                  <tr>
                    <td><strong>{isAr ? 'صافي أرباح الكافيه من الطلبات' : 'Cafe Net Earnings from Orders'}</strong></td>
                    <td>{isAr ? 'إجمالي المبيعات − حصة المنصة' : 'Total Sales − Platform Share'}</td>
                    <td style={{ color: '#166534', fontWeight: 800, fontSize: '15px' }}>{money(summary.cafeNetEarnings)}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </section>

          <section className="panel customers-table-panel">
            <div style={{ padding: '14px 18px', borderBottom: '1px solid #f0e8de' }}>
              <h3 style={{ margin: 0, fontSize: '15px' }}>{isAr ? 'فواتير المنصة الصادرة للكافيه' : 'Platform Invoices'}</h3>
            </div>
            {invoices.length > 0 ? (
              <div className="table-wrap">
                <table className="customers-table-pro">
                  <thead>
                    <tr>
                      <th>{isAr ? 'رقم الفاتورة' : 'Invoice #'}</th>
                      <th>{isAr ? 'الفترة' : 'Period'}</th>
                      <th>{isAr ? 'الطلبات' : 'Orders'}</th>
                      <th>{isAr ? 'المستحق' : 'Total Due'}</th>
                      <th>{isAr ? 'المدفوع' : 'Paid'}</th>
                      <th>{isAr ? 'المتبقي' : 'Remaining'}</th>
                      <th>{isAr ? 'الحالة' : 'Status'}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {invoices.map((inv) => {
                      const st = invoiceStatusLabel(inv.status);
                      return (
                        <tr key={inv.id}>
                          <td><strong>{inv.invoiceNumber}</strong></td>
                          <td>{inv.periodStart} → {inv.periodEnd}</td>
                          <td>{inv.ordersCount}</td>
                          <td>{money(inv.totalDue)}</td>
                          <td style={{ color: '#166534', fontWeight: 700 }}>{money(inv.paid)}</td>
                          <td style={{ color: inv.remaining > 0 ? '#b91c1c' : '#166534', fontWeight: 700 }}>{money(inv.remaining)}</td>
                          <td><span className={`status-pill ${st.cls}`}><i />{st.text}</span></td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="empty-state-pro" style={{ padding: '28px 16px' }}>
                <p style={{ margin: 0 }}>{isAr ? 'لا توجد فواتير صادرة من المنصة حتى الآن.' : 'No platform invoices issued yet.'}</p>
              </div>
            )}
          </section>
        </div>
      )}

      {/* TAB 2: Completed Orders Accounting Ledger */}
      {activeTab === 'orders' && (
        <section className="panel customers-table-panel">
          {ordersData.items.length > 0 ? (
            <>
              <div className="table-wrap">
                <table className="customers-table-pro">
                  <thead>
                    <tr>
                      <th>{isAr ? 'رقم الطلب' : 'Order #'}</th>
                      <th>{isAr ? 'العميل' : 'Customer'}</th>
                      <th>{isAr ? 'التاريخ' : 'Date'}</th>
                      <th>{isAr ? 'الدفع' : 'Method'}</th>
                      <th>{isAr ? 'الإجمالي' : 'Total'}</th>
                      <th>{isAr ? 'حصة المنصة' : 'Platform Fee'}</th>
                      <th>{isAr ? 'صافي الكافيه' : 'Cafe Net'}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {ordersData.items.map((ord) => (
                      <tr key={ord.id}>
                        <td><strong>{ord.id}</strong></td>
                        <td>{ord.customerName}</td>
                        <td style={{ direction: 'ltr', textAlign: 'start' }}>{ord.createdAt}</td>
                        <td>{ord.paymentMethod === 'cash' ? (isAr ? 'كاش' : 'Cash') : (isAr ? 'أونلاين' : 'Online')}</td>
                        <td><strong>{money(ord.total)}</strong></td>
                        <td style={{ color: '#b96d3c' }}>− {money(ord.platformFee)}</td>
                        <td style={{ color: '#166534', fontWeight: 700 }}>{money(ord.cafeNet)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {ordersData.pagination.totalPages > 1 && (
                <div className="table-pagination" style={{ padding: '12px 18px' }}>
                  <button
                    type="button"
                    className="button button-secondary"
                    disabled={ordersPage <= 1}
                    onClick={() => {
                      const next = Math.max(1, ordersPage - 1);
                      setOrdersPage(next);
                      loadOrdersPage(next);
                    }}
                  >
                    {isAr ? 'السابق' : 'Prev'}
                  </button>
                  <span>
                    {isAr
                      ? `صفحة ${ordersData.pagination.page} من ${ordersData.pagination.totalPages}`
                      : `Page ${ordersData.pagination.page} of ${ordersData.pagination.totalPages}`}
                  </span>
                  <button
                    type="button"
                    className="button button-secondary"
                    disabled={ordersPage >= ordersData.pagination.totalPages}
                    onClick={() => {
                      const next = ordersPage + 1;
                      setOrdersPage(next);
                      loadOrdersPage(next);
                    }}
                  >
                    {isAr ? 'التالي' : 'Next'}
                  </button>
                </div>
              )}
            </>
          ) : (
            <div className="empty-state-pro">
              <div className="empty-state-icon">🧾</div>
              <h3>{isAr ? 'لا توجد طلبات مكتملة في هذا الشهر' : 'No completed orders in this month'}</h3>
              <p>{isAr ? 'عند إتمام الطلبات وتسليمها للعملاء ستظهر تفاصيلها وحصة المنصة وصافي ربحك هنا تلقائياً.' : 'Completed orders will appear here automatically.'}</p>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
