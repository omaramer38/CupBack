import { useState, useMemo } from 'react';
import { blockPlatformCustomer } from '../../utils/api.js';
import {
  sectionBoxStyle,
  tableSearchInputStyle,
  sortSelectStyle,
  tableStyle,
  thRowStyle,
  thStyle,
  trStyle,
  tdStyle,
  badgeCafeStyle,
  activeBadgeStyle,
  suspendedBadgeStyle,
  vipBadgeStyle,
  backBtnStyle,
  formatEGP,
  exportRowsToCsv
} from './styles.js';

export default function OrdersTab({ cafe, orders = [] }) {
  const [search, setSearch] = useState('');
  const [stateFilter, setStateFilter] = useState('ALL');
  const [paymentFilter, setPaymentFilter] = useState('ALL');
  const [blockingOrder, setBlockingOrder] = useState(null);
  const [blockReason, setBlockReason] = useState('طلب أوردر ولم يأتِ لاستلامه (No-show)');
  const [blockMessage, setBlockMessage] = useState('');
  const [blockingBusy, setBlockingBusy] = useState(false);
  const [blockedPhones, setBlockedPhones] = useState(() => new Set());

  const filteredOrders = useMemo(() => {
    const q = search.toLowerCase().trim();
    return orders.filter((o) => {
      const matchState = stateFilter === 'ALL' || o.state === stateFilter;
      const matchPay = paymentFilter === 'ALL' || o.paymentMethod === paymentFilter;
      const matchQ =
        !q ||
        String(o.id).toLowerCase().includes(q) ||
        String(o.customerName).toLowerCase().includes(q) ||
        String(o.customerPhone || '').toLowerCase().includes(q) ||
        String(o.offerCode || '').toLowerCase().includes(q);
      return matchState && matchPay && matchQ;
    });
  }, [orders, search, stateFilter, paymentFilter]);

  function handleExport() {
    exportRowsToCsv(
      `${cafe.id}_orders.csv`,
      ['رقم الطلب', 'العميل', 'رقم الموبايل', 'التاريخ', 'الدفع', 'الحالة', 'الخصم', 'الإجمالي', 'ربح المنصة'],
      filteredOrders.map((o) => [
        o.id,
        o.customerName,
        o.customerPhone || '',
        o.createdAt,
        o.paymentMethod,
        o.status,
        o.discount,
        o.total,
        o.platformFee
      ])
    );
  }

  async function handleConfirmOrderBlock(e) {
    e.preventDefault();
    if (!blockingOrder?.customerPhone || blockingBusy) return;
    setBlockingBusy(true);
    try {
      await blockPlatformCustomer({
        phone: blockingOrder.customerPhone,
        customerName: blockingOrder.customerName || '',
        reason: blockReason.trim() || 'طلب أوردر ولم يأتِ لاستلامه',
      });
      setBlockedPhones((prev) => {
        const next = new Set(prev);
        next.add(String(blockingOrder.customerPhone).trim());
        return next;
      });
      setBlockMessage(`تم حظر ${blockingOrder.customerName || blockingOrder.customerPhone} من الطلب عبر المنصة 🚫`);
      setBlockingOrder(null);
    } catch (err) {
      setBlockMessage(err.message || 'تعذر حظر العميل.');
    } finally {
      setBlockingBusy(false);
    }
  }

  return (
    <div style={sectionBoxStyle}>
      {blockMessage && (
        <div style={{ marginBottom: 12, padding: '8px 12px', borderRadius: 10, background: '#fef2f2', border: '1px solid #fecaca', color: '#991b1b', fontSize: 12.5, fontWeight: 700, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span>{blockMessage}</span>
          <button type="button" onClick={() => setBlockMessage('')} style={{ border: 'none', background: 'transparent', cursor: 'pointer', fontWeight: 900, color: '#991b1b' }}>×</button>
        </div>
      )}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12, marginBottom: 16 }}>
        <div>
          <h3 style={{ margin: 0, fontSize: 16, color: '#251710', fontWeight: 800 }}>
            🧾 سجل طلبات الكافيه ({orders.length} أحدث طلب)
          </h3>
          <p style={{ margin: '3px 0 0', fontSize: 12, color: '#7c6858' }}>
            متابعة الطلبات الفعلية، طريقة الدفع، الكوبونات المستخدمة، وحصة ربح المنصة من كل طلب مكتمل.
          </p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <input
            type="text"
            placeholder="🔍 رقم الطلب، العميل، الكوبون..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            style={tableSearchInputStyle}
          />
          <select value={stateFilter} onChange={(e) => setStateFilter(e.target.value)} style={sortSelectStyle}>
            <option value="ALL">كل الحالات</option>
            <option value="done">مكتمل</option>
            <option value="completed">Completed</option>
            <option value="pending">قيد الانتظار</option>
            <option value="preparing">قيد التحضير</option>
            <option value="cancelled">ملغي</option>
          </select>
          <select value={paymentFilter} onChange={(e) => setPaymentFilter(e.target.value)} style={sortSelectStyle}>
            <option value="ALL">كل طرق الدفع</option>
            <option value="cash">كاش</option>
            <option value="online">أونلاين</option>
          </select>
          <button onClick={handleExport} style={backBtnStyle}>⬇ تصدير CSV</button>
        </div>
      </div>

      <div style={{ overflowX: 'auto' }}>
        <table style={tableStyle}>
          <thead>
            <tr style={thRowStyle}>
              <th style={thStyle}>رقم الطلب</th>
              <th style={thStyle}>العميل</th>
              <th style={thStyle}>التاريخ</th>
              <th style={thStyle}>الدفع</th>
              <th style={thStyle}>الكوبون / الخصم</th>
              <th style={thStyle}>الحالة</th>
              <th style={thStyle}>الإجمالي</th>
              <th style={thStyle}>ربح المنصة</th>
            </tr>
          </thead>
          <tbody>
            {filteredOrders.length === 0 ? (
              <tr>
                <td colSpan={8} style={{ textAlign: 'center', padding: '36px 0', color: '#8c7b6d' }}>
                  لا توجد طلبات مطابقة للبحث.
                </td>
              </tr>
            ) : (
              filteredOrders.map((o) => {
                const isDone = o.state === 'done' || o.state === 'completed';
                const isCancelled = o.state === 'cancelled' || o.state === 'rejected';
                return (
                  <tr key={o.id} style={trStyle}>
                    <td style={tdStyle}><code dir="ltr">{o.id}</code></td>
                    <td style={tdStyle}>
                      <strong>{o.customerName}</strong>
                      {o.customerPhone && (
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap', marginTop: 2 }}>
                          <a href={`tel:${o.customerPhone}`} dir="ltr" style={{ fontSize: 11.5, color: '#0f766e', textDecoration: 'none', fontWeight: 700 }}>
                            📞 {o.customerPhone}
                          </a>
                          {blockedPhones.has(String(o.customerPhone).trim()) ? (
                            <span style={{ padding: '2px 7px', borderRadius: 8, background: '#fee2e2', color: '#991b1b', fontSize: 10.5, fontWeight: 800 }}>
                              🚫 تم الحظر
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => {
                                setBlockReason('طلب أوردر ولم يأتِ لاستلامه (No-show)');
                                setBlockingOrder(o);
                              }}
                              style={{ padding: '2px 7px', borderRadius: 8, border: '1px solid #fecaca', background: '#fef2f2', color: '#b91c1c', fontSize: 10.5, fontWeight: 800, cursor: 'pointer' }}
                              title="حظر هذا العميل من المنصة"
                            >
                              🚫 حظر
                            </button>
                          )}
                        </div>
                      )}
                    </td>
                    <td style={tdStyle}><span dir="ltr" style={{ fontSize: 11.5, color: '#7c6858' }}>{o.createdAt || '—'}</span></td>
                    <td style={tdStyle}><span style={badgeCafeStyle}>{o.paymentMethod === 'online' ? 'أونلاين' : 'كاش'}</span></td>
                    <td style={tdStyle}>
                      {o.offerCode ? (
                        <span style={vipBadgeStyle}>{o.offerCode} (-{formatEGP(o.discount)} ج.م)</span>
                      ) : o.discount > 0 ? (
                        <span style={{ color: '#dc2626', fontSize: 12 }}>-{formatEGP(o.discount)} ج.م</span>
                      ) : (
                        <span style={{ color: '#8c7b6d' }}>—</span>
                      )}
                    </td>
                    <td style={tdStyle}>
                      <span style={isDone ? activeBadgeStyle : isCancelled ? suspendedBadgeStyle : badgeCafeStyle}>
                        {o.status}
                      </span>
                    </td>
                    <td style={tdStyle}><strong style={{ color: '#15803d' }}>{formatEGP(o.total)} ج.م</strong></td>
                    <td style={tdStyle}><strong style={{ color: '#b96d3c' }}>{formatEGP(o.platformFee)} ج.م</strong></td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {blockingOrder && (
        <div
          style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.45)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 9999, padding: 16 }}
          onMouseDown={(e) => e.target === e.currentTarget && setBlockingOrder(null)}
        >
          <form onSubmit={handleConfirmOrderBlock} style={{ background: '#fff', borderRadius: 16, padding: 20, maxWidth: 420, width: '100%', display: 'grid', gap: 12 }}>
            <h4 style={{ margin: 0, fontSize: 15, fontWeight: 900, color: '#251710' }}>
              🚫 حظر العميل: {blockingOrder.customerName || blockingOrder.customerPhone}
            </h4>
            <div style={{ fontSize: 12, color: '#7c6858' }} dir="ltr">{blockingOrder.customerPhone}</div>
            <label style={{ display: 'grid', gap: 6, fontSize: 12.5, fontWeight: 700, color: '#5c4b3f' }}>
              سبب الحظر:
              <input
                type="text"
                value={blockReason}
                onChange={(e) => setBlockReason(e.target.value)}
                style={{ padding: '9px 12px', borderRadius: 10, border: '1px solid #dcd0c3', fontSize: 13 }}
                autoFocus
              />
            </label>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button type="button" onClick={() => setBlockingOrder(null)} style={{ padding: '8px 14px', borderRadius: 10, border: '1px solid #dcd0c3', background: '#fff', fontWeight: 700, cursor: 'pointer' }}>إلغاء</button>
              <button type="submit" disabled={blockingBusy} style={{ padding: '8px 16px', borderRadius: 10, border: 'none', background: '#b91c1c', color: '#fff', fontWeight: 800, cursor: 'pointer' }}>
                {blockingBusy ? 'جارِ الحظر...' : 'تأكيد الحظر'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
