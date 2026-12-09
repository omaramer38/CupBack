import { useCallback, useEffect, useRef, useState } from 'react';
import {
  blockPlatformCustomer,
  getPlatformCustomers,
  unblockPlatformCustomer,
} from '../../utils/api.js';

function formatDisplayPhone(raw) {
  const s = String(raw || '').trim();
  if (/^20(1[0125]\d{8})$/.test(s)) return `0${s.slice(2)}`;
  if (/^\+20(1[0125]\d{8})$/.test(s)) return `0${s.slice(3)}`;
  return s;
}

function formatTelHref(raw) {
  const s = String(raw || '').trim();
  if (/^20(1[0125]\d{8})$/.test(s)) return `tel:+${s}`;
  if (/^01[0125]\d{8}$/.test(s)) return `tel:+20${s.slice(1)}`;
  return `tel:${s}`;
}

const QUICK_REASONS = [
  'طلب أوردر ولم يأتِ لاستلامه (No-show)',
  'مشكلة متكررة في الدفع عند الاستلام',
  'سوء استخدام العروض أو الكوبونات',
];

const cardStyle = {
  background: '#fff',
  borderRadius: 16,
  border: '1px solid #eadfd4',
  padding: 18,
  boxShadow: '0 4px 16px rgba(37,23,16,0.04)',
};

const inputStyle = {
  padding: '9px 12px',
  borderRadius: 10,
  border: '1px solid #dcd0c3',
  background: '#fff',
  fontSize: 13,
  color: '#251710',
  width: '100%',
  boxSizing: 'border-box',
};

const btnStyle = {
  padding: '8px 14px',
  borderRadius: 10,
  border: '1px solid #dcd0c3',
  background: '#fff',
  color: '#251710',
  fontSize: 12.5,
  fontWeight: 800,
  cursor: 'pointer',
};

export default function PlatformCustomersTab({ notify }) {
  const [customers, setCustomers] = useState([]);
  const [totalCount, setTotalCount] = useState(0);
  const [filter, setFilter] = useState('all'); // 'all' | 'blocked' | 'high_risk'
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busyKey, setBusyKey] = useState('');

  // Manual block form
  const [blockPhone, setBlockPhone] = useState('');
  const [blockName, setBlockName] = useState('');
  const [blockReason, setBlockReason] = useState(QUICK_REASONS[0]);

  // Inline block reason modal for existing customer row
  const [blockModalTarget, setBlockModalTarget] = useState(null);
  const [modalReason, setModalReason] = useState(QUICK_REASONS[0]);

  const PAGE_SIZE = 25;
  const loadAbortRef = useRef(null);
  const requestSeqRef = useRef(0);

  useEffect(() => {
    const t = setTimeout(() => {
      setPage(1);
      setDebouncedSearch(search.trim());
    }, 250);
    return () => clearTimeout(t);
  }, [search]);

  const loadCustomers = useCallback(async () => {
    loadAbortRef.current?.abort();
    const controller = new AbortController();
    loadAbortRef.current = controller;
    const reqSeq = ++requestSeqRef.current;

    setLoading(true);
    setError('');
    try {
      const offset = (page - 1) * PAGE_SIZE;
      const res = await getPlatformCustomers(
        {
          search: debouncedSearch,
          filter,
          limit: PAGE_SIZE,
          offset,
        },
        { signal: controller.signal },
      );
      if (controller.signal.aborted || reqSeq !== requestSeqRef.current) return;
      const data = res?.data || {};
      setCustomers(Array.isArray(data.customers) ? data.customers : []);
      setTotalCount(Number(data.totalCount || 0));
    } catch (err) {
      if (controller.signal.aborted || err?.name === 'AbortError' || reqSeq !== requestSeqRef.current) {
        return;
      }
      setError(err.message || 'تعذر تحميل قائمة العملاء.');
    } finally {
      if (reqSeq === requestSeqRef.current && !controller.signal.aborted) {
        setLoading(false);
      }
    }
  }, [page, debouncedSearch, filter]);

  useEffect(() => {
    loadCustomers();
    return () => {
      loadAbortRef.current?.abort();
    };
  }, [loadCustomers]);

  async function handleManualBlock(e) {
    e.preventDefault();
    if (busyKey) return;
    if (!blockPhone.trim()) {
      setError('أدخل رقم موبايل العميل المطلوب حظره.');
      return;
    }
    setBusyKey('manual');
    setError('');
    try {
      await blockPlatformCustomer({
        phone: blockPhone.trim(),
        customerName: blockName.trim(),
        reason: blockReason.trim() || QUICK_REASONS[0],
      });
      setBlockPhone('');
      setBlockName('');
      notify?.('تم حظر العميل وإيقاف قدرته على الطلب فوراً 🚫');
      await loadCustomers();
    } catch (err) {
      setError(err.message || 'فشل حظر العميل.');
    } finally {
      setBusyKey('');
    }
  }

  async function handleConfirmRowBlock(e) {
    e.preventDefault();
    if (!blockModalTarget || busyKey) return;
    setBusyKey(blockModalTarget.phoneNumber);
    setError('');
    try {
      await blockPlatformCustomer({
        phone: blockModalTarget.phoneNumber,
        customerName: blockModalTarget.fullName,
        reason: modalReason.trim() || QUICK_REASONS[0],
      });
      const blockedLabel = blockModalTarget.fullName || formatDisplayPhone(blockModalTarget.phoneNumber);
      setBlockModalTarget(null);
      notify?.(`تم حظر ${blockedLabel} بنجاح 🚫`);
      await loadCustomers();
    } catch (err) {
      setError(err.message || 'فشل تنفيذ الحظر.');
    } finally {
      setBusyKey('');
    }
  }

  async function handleUnblock(row) {
    if (busyKey) return;
    setBusyKey(row.phoneNumber || row.blockId);
    setError('');
    try {
      await unblockPlatformCustomer({
        blockId: row.blockId || '',
        phone: row.phoneNumber || '',
      });
      notify?.(`تم فك الحظر عن ${row.fullName || formatDisplayPhone(row.phoneNumber)} ✅`);
      await loadCustomers();
    } catch (err) {
      setError(err.message || 'فشل فك الحظر.');
    } finally {
      setBusyKey('');
    }
  }

  const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE));

  return (
    <div style={{ display: 'grid', gap: 18 }}>
      {/* Manual Quick Block Card */}
      <form onSubmit={handleManualBlock} style={cardStyle}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, flexWrap: 'wrap', gap: 8 }}>
          <div>
            <h3 style={{ margin: 0, fontSize: 16, fontWeight: 900, color: '#251710' }}>
              🚫 حظر عميل ومنعه من الطلب على المنصة
            </h3>
            <p style={{ margin: '4px 0 0', fontSize: 12, color: '#7c6858' }}>
              عند الحظر يتم إغلاق جلسات العميل النشطة فوراً ومنع أي طلبات أو تسجيل دخول جديد بنفس رقم الموبايل.
            </p>
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 10 }}>
          <label style={{ display: 'grid', gap: 4, fontSize: 12, fontWeight: 700, color: '#5c4b3f' }}>
            رقم الموبايل (إلزامي):
            <input
              type="text"
              dir="ltr"
              placeholder="01012345678"
              value={blockPhone}
              onChange={(e) => setBlockPhone(e.target.value)}
              style={inputStyle}
            />
          </label>
          <label style={{ display: 'grid', gap: 4, fontSize: 12, fontWeight: 700, color: '#5c4b3f' }}>
            اسم العميل (اختياري):
            <input
              type="text"
              placeholder="مثال: أحمد محمد"
              value={blockName}
              onChange={(e) => setBlockName(e.target.value)}
              style={inputStyle}
            />
          </label>
          <label style={{ display: 'grid', gap: 4, fontSize: 12, fontWeight: 700, color: '#5c4b3f' }}>
            سبب الحظر:
            <input
              type="text"
              value={blockReason}
              onChange={(e) => setBlockReason(e.target.value)}
              style={inputStyle}
            />
          </label>
        </div>

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginTop: 10 }}>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {QUICK_REASONS.map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => setBlockReason(r)}
                style={{
                  ...btnStyle,
                  padding: '4px 10px',
                  fontSize: 11,
                  background: blockReason === r ? '#fee2e2' : '#faf6f1',
                  borderColor: blockReason === r ? '#fca5a5' : '#e6d8ca',
                  color: blockReason === r ? '#991b1b' : '#5c4b3f',
                }}
              >
                {r}
              </button>
            ))}
          </div>
          <button
            type="submit"
            disabled={busyKey === 'manual'}
            style={{
              ...btnStyle,
              background: '#b91c1c',
              borderColor: '#b91c1c',
              color: '#fff',
              padding: '9px 18px',
            }}
          >
            {busyKey === 'manual' ? 'جارِ الحظر...' : '🚫 تأكيد الحظر فوراً'}
          </button>
        </div>
      </form>

      {/* Filter & Paginated Table */}
      <div style={cardStyle}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginBottom: 14 }}>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {[
              ['all', '👥 كل العملاء'],
              ['blocked', '🚫 المحظورون فقط'],
              ['high_risk', '⚠️ لديهم طلبات مرفوضة'],
            ].map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => { setFilter(id); setPage(1); }}
                style={{
                  ...btnStyle,
                  background: filter === id ? '#251710' : '#faf6f1',
                  color: filter === id ? '#fff' : '#4a3b32',
                  borderColor: filter === id ? '#251710' : '#e6d8ca',
                }}
              >
                {label}
              </button>
            ))}
          </div>

          <div style={{ display: 'flex', gap: 8, alignItems: 'center', minWidth: 260, flex: '0 1 340px' }}>
            <input
              type="text"
              placeholder="ابحث بالاسم أو رقم الموبايل..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              style={inputStyle}
            />
            <button type="button" onClick={loadCustomers} style={btnStyle} title="تحديث">
              ↻
            </button>
          </div>
        </div>

        {error && (
          <div style={{ padding: '10px 12px', borderRadius: 10, background: '#fef2f2', border: '1px solid #fecaca', color: '#991b1b', fontSize: 12.5, fontWeight: 700, marginBottom: 12 }}>
            {error}
          </div>
        )}

        {loading ? (
          <div style={{ padding: 36, textAlign: 'center', color: '#7c6858', fontWeight: 700 }}>
            جارٍ تحميل بيانات العملاء...
          </div>
        ) : customers.length === 0 ? (
          <div style={{ padding: 36, textAlign: 'center', color: '#8c7b6d', fontWeight: 700 }}>
            لا يوجد عملاء مطابقون للبحث الحالي.
          </div>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
              <thead>
                <tr style={{ background: '#faf6f1', borderBottom: '1px solid #eadfd4', textAlign: 'right' }}>
                  <th style={{ padding: '10px 12px' }}>العميل</th>
                  <th style={{ padding: '10px 12px' }}>رقم الموبايل</th>
                  <th style={{ padding: '10px 12px' }}>الطلبات</th>
                  <th style={{ padding: '10px 12px' }}>المرفوضة</th>
                  <th style={{ padding: '10px 12px' }}>الحالة والسبب</th>
                  <th style={{ padding: '10px 12px' }}>إجراء</th>
                </tr>
              </thead>
              <tbody>
                {customers.map((c) => {
                  const isBusy = busyKey === c.phoneNumber || (c.blockId && busyKey === c.blockId);
                  return (
                    <tr key={c.blockId || c.customerAccountId || c.phoneNumber} style={{ borderBottom: '1px solid #f2eae2' }}>
                      <td style={{ padding: '10px 12px', fontWeight: 800, color: '#251710' }}>
                        {c.fullName || 'عميل CupBack'}
                      </td>
                      <td style={{ padding: '10px 12px' }}>
                        <a href={formatTelHref(c.phoneNumber)} dir="ltr" style={{ fontWeight: 800, color: '#0f766e', textDecoration: 'none' }}>
                          📞 {formatDisplayPhone(c.phoneNumber)}
                        </a>
                      </td>
                      <td style={{ padding: '10px 12px', fontWeight: 700 }}>
                        {c.totalOrders ?? 0} <small style={{ color: '#7c6858' }}>({c.completedOrders ?? 0} مكتمل)</small>
                      </td>
                      <td style={{ padding: '10px 12px' }}>
                        <span style={{
                          padding: '3px 9px',
                          borderRadius: 999,
                          fontSize: 11.5,
                          fontWeight: 800,
                          background: (c.rejectedOrders || 0) > 0 ? '#fef2f2' : '#f3f4f6',
                          color: (c.rejectedOrders || 0) > 0 ? '#b91c1c' : '#6b7280',
                        }}>
                          {c.rejectedOrders ?? 0}
                        </span>
                      </td>
                      <td style={{ padding: '10px 12px' }}>
                        {c.isBlocked ? (
                          <div>
                            <span style={{ display: 'inline-block', padding: '2px 8px', borderRadius: 999, background: '#fee2e2', color: '#b91c1c', fontSize: 11, fontWeight: 900 }}>
                              🚫 محظور
                            </span>
                            {c.reason && (
                              <div style={{ fontSize: 11.5, color: '#7c2d12', marginTop: 3 }}>
                                {c.reason}
                              </div>
                            )}
                          </div>
                        ) : (
                          <span style={{ display: 'inline-block', padding: '2px 8px', borderRadius: 999, background: '#ecfdf5', color: '#166534', fontSize: 11, fontWeight: 900 }}>
                            ✓ نشط
                          </span>
                        )}
                      </td>
                      <td style={{ padding: '10px 12px' }}>
                        {c.isBlocked ? (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleUnblock(c)}
                            style={{ ...btnStyle, background: '#ecfdf5', color: '#166534', borderColor: '#86efac' }}
                          >
                            {isBusy ? '...' : '✅ فك الحظر'}
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => {
                              setModalReason(QUICK_REASONS[0]);
                              setBlockModalTarget(c);
                            }}
                            style={{ ...btnStyle, background: '#fef2f2', color: '#b91c1c', borderColor: '#fecaca' }}
                          >
                            {isBusy ? '...' : '🚫 حظر'}
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {totalPages > 1 && (
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 14, fontSize: 12.5, color: '#7c6858' }}>
            <span>صفحة {page} من {totalPages} (إجمالي {totalCount})</span>
            <div style={{ display: 'flex', gap: 8 }}>
              <button type="button" disabled={page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))} style={btnStyle}>
                السابق
              </button>
              <button type="button" disabled={page >= totalPages} onClick={() => setPage((p) => Math.min(totalPages, p + 1))} style={btnStyle}>
                التالي
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Block Reason Modal */}
      {blockModalTarget && (
        <div
          style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.48)', display: 'flex', alignItems: 'center', justifyContent: 'center', zIndex: 9999, padding: 16 }}
          onMouseDown={(e) => !busyKey && e.target === e.currentTarget && setBlockModalTarget(null)}
        >
          <form onSubmit={handleConfirmRowBlock} style={{ background: '#fff', borderRadius: 16, padding: 20, maxWidth: 440, width: '100%', display: 'grid', gap: 12 }}>
            <h4 style={{ margin: 0, fontSize: 15, fontWeight: 900, color: '#251710' }}>
              🚫 حظر العميل: {blockModalTarget.fullName || formatDisplayPhone(blockModalTarget.phoneNumber)}
            </h4>
            <div style={{ fontSize: 12.5, color: '#7c6858' }} dir="ltr">
              {formatDisplayPhone(blockModalTarget.phoneNumber)}
            </div>
            <label style={{ display: 'grid', gap: 6, fontSize: 12.5, fontWeight: 700, color: '#5c4b3f' }}>
              سبب الحظر:
              <input
                type="text"
                value={modalReason}
                onChange={(e) => setModalReason(e.target.value)}
                disabled={Boolean(busyKey)}
                style={inputStyle}
                autoFocus
              />
            </label>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {QUICK_REASONS.map((r) => (
                <button
                  key={r}
                  type="button"
                  disabled={Boolean(busyKey)}
                  onClick={() => setModalReason(r)}
                  style={{ ...btnStyle, padding: '4px 9px', fontSize: 11, background: '#faf6f1' }}
                >
                  {r}
                </button>
              ))}
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 4 }}>
              <button type="button" disabled={Boolean(busyKey)} onClick={() => setBlockModalTarget(null)} style={btnStyle}>إلغاء</button>
              <button
                type="submit"
                disabled={Boolean(busyKey)}
                style={{
                  ...btnStyle,
                  background: '#b91c1c',
                  borderColor: '#b91c1c',
                  color: '#fff',
                  opacity: busyKey ? 0.65 : 1,
                  cursor: busyKey ? 'not-allowed' : 'pointer',
                }}
              >
                {busyKey ? 'جارٍ الحظر...' : 'تأكيد الحظر'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
