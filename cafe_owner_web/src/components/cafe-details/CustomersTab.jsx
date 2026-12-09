import { useState, useEffect, useRef } from 'react';
import { getPlatformCafeCustomers } from '../../utils/api.js';
import {
  sectionBoxStyle,
  tableSearchInputStyle,
  tableStyle,
  thRowStyle,
  thStyle,
  trStyle,
  tdStyle,
  vipBadgeStyle,
  badgeCafeStyle,
  filterToggleBoxStyle,
  filterToggleBtnStyle,
  formatEGP
} from './styles.js';

const PAGE_SIZE = 10;

const paginationBtnStyle = (disabled) => ({
  border: '1px solid #e2d5c8',
  borderRadius: 8,
  padding: '6px 14px',
  background: disabled ? '#f5f0eb' : '#fff',
  color: disabled ? '#b0a396' : '#251710',
  fontSize: 12,
  fontWeight: 700,
  cursor: disabled ? 'not-allowed' : 'pointer',
  fontFamily: 'Cairo, sans-serif',
});

export default function CustomersTab({
  cafe,
  customers: initialCustomers = [],
  totalCount: initialTotalCount = 0,
  vipCustomersCount = 0,
}) {
  const [filter, setFilter] = useState('top'); // 'top' | 'newest' | 'recent_3h'
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [rows, setRows] = useState(initialCustomers);
  const [totalCount, setTotalCount] = useState(initialTotalCount || initialCustomers.length);
  const [loading, setLoading] = useState(initialCustomers.length === 0 && initialTotalCount > 0);
  const controllerRef = useRef(null);

  const requiredStamps = cafe.requiredOrdersForReward ?? 5;

  useEffect(() => {
    setPage(1);
    setFilter('top');
    setSearch('');
  }, [cafe.id]);

  useEffect(() => {
    const timer = setTimeout(async () => {
      controllerRef.current?.abort();
      const controller = new AbortController();
      controllerRef.current = controller;
      setLoading(true);
      try {
        const res = await getPlatformCafeCustomers(
          cafe.id,
          { filter, search, limit: PAGE_SIZE, offset: (page - 1) * PAGE_SIZE },
          { signal: controller.signal }
        );
        if (controller.signal.aborted) return;
        const data = res?.data || {};
        setRows(Array.isArray(data.items) ? data.items : []);
        setTotalCount(Number(data.totalCount ?? 0));
      } catch (err) {
        if (err?.name !== 'AbortError') {
          // Keep previous rows on transient error
        }
      } finally {
        if (controllerRef.current === controller) {
          controllerRef.current = null;
          setLoading(false);
        }
      }
    }, search.trim() ? 300 : 0);

    return () => {
      clearTimeout(timer);
      controllerRef.current?.abort();
    };
  }, [cafe.id, filter, page, search]);

  const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE));
  const avgSpent = rows.length
    ? Math.round(rows.reduce((acc, c) => acc + Number(c.totalSpent || 0), 0) / rows.length)
    : 0;

  return (
    <div style={sectionBoxStyle}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12, marginBottom: 14 }}>
        <div>
          <h3 style={{ margin: 0, fontSize: 16, color: '#251710', fontWeight: 800 }}>
            👥 زبائن الكافيه ({totalCount} زبون)
          </h3>
          <p style={{ margin: '3px 0 0', fontSize: 12, color: '#7c6858' }}>
            عرض 10 زبائن في الصفحة حسب الفلتر المختار (الأكثر طلباً، الزباين الجديدة، أو النشطين آخر 3 ساعات).
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          <span style={vipBadgeStyle}>👑 عملاء VIP: {vipCustomersCount}</span>
          <span style={badgeCafeStyle}>متوسط الصفحة: {formatEGP(avgSpent)} ج.م</span>
        </div>
      </div>

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginBottom: 14 }}>
        <div style={filterToggleBoxStyle}>
          <button
            type="button"
            onClick={() => { setPage(1); setFilter('top'); }}
            style={filterToggleBtnStyle(filter === 'top')}
          >
            🔥 الأكثر طلباً
          </button>
          <button
            type="button"
            onClick={() => { setPage(1); setFilter('newest'); }}
            style={filterToggleBtnStyle(filter === 'newest')}
          >
            ✨ الزباين الجديدة
          </button>
          <button
            type="button"
            onClick={() => { setPage(1); setFilter('recent_3h'); }}
            style={filterToggleBtnStyle(filter === 'recent_3h')}
          >
            ⏱️ طلبوا آخر 3 ساعات
          </button>
        </div>

        <input
          type="text"
          placeholder="🔍 ابحث باسم الزبون أو الهاتف..."
          value={search}
          onChange={(e) => { setPage(1); setSearch(e.target.value); }}
          style={tableSearchInputStyle}
        />
      </div>

      <div style={{ overflowX: 'auto', opacity: loading ? 0.65 : 1, transition: 'opacity 0.15s ease' }}>
        <table style={tableStyle}>
          <thead>
            <tr style={thRowStyle}>
              <th style={thStyle}>الزبون</th>
              <th style={thStyle}>رقم الهاتف</th>
              <th style={thStyle}>الشريحة</th>
              <th style={thStyle}>عدد الأوردرات</th>
              <th style={thStyle}>أختام الولاء</th>
              <th style={thStyle}>إجمالي الإنفاق</th>
              <th style={thStyle}>المشروب المفضل</th>
              <th style={thStyle}>آخر نشاط</th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td colSpan={8} style={{ textAlign: 'center', padding: '36px 0', color: '#8c7b6d' }}>
                  {loading ? 'جارٍ تحميل الزبائن...' : 'لا توجد بيانات زبائن مطابقة للفلتر أو البحث.'}
                </td>
              </tr>
            ) : (
              rows.map((c) => (
                <tr key={c.id || c.phone} style={trStyle}>
                  <td style={tdStyle}><strong>{c.name}</strong></td>
                  <td style={tdStyle}><code dir="ltr">{c.phone}</code></td>
                  <td style={tdStyle}>
                    <span style={(c.segment || '').includes('VIP') ? vipBadgeStyle : badgeCafeStyle}>
                      {c.segment || 'عميل'}
                    </span>
                  </td>
                  <td style={tdStyle}>
                    <strong style={{ color: '#b96d3c' }}>{Number(c.orders || 0)} أوردر</strong>
                  </td>
                  <td style={tdStyle}>
                    <span style={{ fontWeight: 800, color: '#15803d' }}>
                      ⭐ {Number(c.stampsCount || 0)} / {requiredStamps}
                    </span>
                  </td>
                  <td style={tdStyle}>
                    <strong style={{ color: '#15803d' }}>{formatEGP(c.totalSpent || 0)} ج.م</strong>
                  </td>
                  <td style={tdStyle}>{c.fav || '—'}</td>
                  <td style={tdStyle}><span dir="ltr" style={{ color: '#7c6858', fontSize: 11.5 }}>{c.lastVisit || '—'}</span></td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {totalCount > 0 && (
        <div style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: 10,
          marginTop: 14,
          paddingTop: 12,
          borderTop: '1px solid #f0e6dc',
        }}>
          <span style={{ fontSize: 12, color: '#7c6858', fontWeight: 600 }}>
            عرض {rows.length} من أصل {totalCount} زبون (صفحة {page} من {totalPages})
          </span>
          {totalPages > 1 && (
            <div style={{ display: 'flex', gap: 8 }}>
              <button
                type="button"
                disabled={page <= 1 || loading}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                style={paginationBtnStyle(page <= 1 || loading)}
              >
                السابق
              </button>
              <button
                type="button"
                disabled={page >= totalPages || loading}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                style={paginationBtnStyle(page >= totalPages || loading)}
              >
                التالي
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
