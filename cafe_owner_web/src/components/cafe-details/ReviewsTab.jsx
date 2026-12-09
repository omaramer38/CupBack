import { useState, useEffect, useCallback } from 'react';
import { getPlatformCafeReviews, setPlatformReviewVisibility } from '../../utils/api.js';
import {
  sectionBoxStyle,
  reviewCardStyle,
  reviewAvatarStyle,
  tableSearchInputStyle,
} from './styles.js';

export default function ReviewsTab({ cafeId, reviews: initialReviews = [], reviewsCount = 0, averageRating = 0, onRefresh }) {
  const [reviews, setReviews] = useState(initialReviews);
  const [summary, setSummary] = useState({ reviewCount: reviewsCount, averageRating });
  const [filteredCount, setFilteredCount] = useState(reviewsCount);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [totalPages, setTotalPages] = useState(1);
  const [visibility, setVisibility] = useState('all'); // 'all' | 'hidden' | 'visible'
  const [ratingFilter, setRatingFilter] = useState('all'); // 'all' | 'negative'
  const [unrepliedOnly, setUnrepliedOnly] = useState(false);
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(search.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [search]);

  const fetchReviews = useCallback(async () => {
    if (!cafeId) return;
    setLoading(true);
    setErrorMsg('');
    try {
      const res = await getPlatformCafeReviews(cafeId, {
        page,
        pageSize,
        rating: ratingFilter,
        unreplied: unrepliedOnly,
        visibility,
        search: debouncedSearch,
      });
      if (res?.success && res.data) {
        setReviews(res.data.reviews || []);
        setSummary(res.data.summary || { reviewCount: reviewsCount, averageRating });
        setFilteredCount(res.data.filteredCount ?? 0);
        setTotalPages(Math.max(1, res.data.totalPages || 1));
      }
    } catch (err) {
      setErrorMsg(err.message || 'تعذر تحميل التقييمات.');
    } finally {
      setLoading(false);
    }
  }, [cafeId, page, pageSize, ratingFilter, unrepliedOnly, visibility, debouncedSearch, reviewsCount, averageRating]);

  useEffect(() => {
    fetchReviews();
  }, [fetchReviews]);

  const handleToggleVisibility = async (rev) => {
    if (!cafeId || !rev?.id || busyId) return;
    setBusyId(rev.id);
    setErrorMsg('');
    try {
      const res = await setPlatformReviewVisibility(cafeId, rev.id, !rev.isHidden);
      if (!res?.success) throw new Error(res?.error || 'تعذر تحديث حالة التقييم.');
      await fetchReviews();
      if (typeof onRefresh === 'function') onRefresh();
    } catch (err) {
      setErrorMsg(err.message || 'تعذر تحديث حالة التقييم.');
    } finally {
      setBusyId('');
    }
  };

  const pillBtn = (active) => ({
    border: active ? '1px solid #251710' : '1px solid #e2d7cb',
    background: active ? '#251710' : '#fff',
    color: active ? '#fff' : '#3e2b20',
    borderRadius: 999,
    padding: '5px 12px',
    fontSize: 12,
    fontWeight: 700,
    cursor: 'pointer',
  });

  const paginationBar = (
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, padding: '8px 0', fontSize: 12, color: '#6d4c41' }}>
      <span>
        {loading
          ? 'جاري التحميل...'
          : `عرض ${reviews.length} من أصل ${filteredCount} تقييم (صفحة ${page} من ${totalPages})`}
      </span>
      <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
        <select
          value={pageSize}
          onChange={(e) => { setPageSize(Number(e.target.value)); setPage(1); }}
          style={{ border: '1px solid #d6c3b3', borderRadius: 8, padding: '4px 8px', fontSize: 12, background: '#fff' }}
        >
          <option value={10}>10 / صفحة</option>
          <option value={20}>20 / صفحة</option>
          <option value={50}>50 / صفحة</option>
        </select>
        <button
          type="button"
          disabled={page <= 1 || loading}
          onClick={() => setPage((p) => Math.max(1, p - 1))}
          style={{ border: '1px solid #d6c3b3', background: '#fff', borderRadius: 8, padding: '4px 10px', cursor: page <= 1 ? 'not-allowed' : 'pointer', fontWeight: 700 }}
        >
          ‹ السابق
        </button>
        <button
          type="button"
          disabled={page >= totalPages || loading}
          onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
          style={{ border: '1px solid #d6c3b3', background: '#fff', borderRadius: 8, padding: '4px 10px', cursor: page >= totalPages ? 'not-allowed' : 'pointer', fontWeight: 700 }}
        >
          التالي ›
        </button>
      </div>
    </div>
  );

  return (
    <div style={sectionBoxStyle}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12, marginBottom: 14 }}>
        <div>
          <h3 style={{ margin: 0, fontSize: 16, color: '#251710', fontWeight: 800 }}>
            💬 تقييمات وكومينتات زبائن الكافيه في التطبيق
          </h3>
          <p style={{ margin: '3px 0 0', fontSize: 12, color: '#7c6858' }}>
            يمكن لإدارة المنصة فقط إخفاء أو إظهار أي تعليق، مع بحث وفلترة وصفحات كاملة.
          </p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <div style={{ fontSize: 22, fontWeight: 900, color: '#b96d3c' }}>
            {summary.reviewCount > 0 ? `⭐ ${Number(summary.averageRating || 0).toFixed(1)}` : '—'}
          </div>
          <div style={{ fontSize: 11.5, color: '#7c6858' }}>بناءً على {summary.reviewCount} تقييم</div>
        </div>
      </div>

      {/* Filters & Search */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginBottom: 10, padding: '10px 12px', background: '#faf6f0', borderRadius: 10, border: '1px solid #ead8c8' }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
          <button type="button" style={pillBtn(visibility === 'all' && ratingFilter === 'all' && !unrepliedOnly)} onClick={() => { setVisibility('all'); setRatingFilter('all'); setUnrepliedOnly(false); setPage(1); }}>
            الكل
          </button>
          <button type="button" style={pillBtn(visibility === 'hidden')} onClick={() => { setVisibility((v) => (v === 'hidden' ? 'all' : 'hidden')); setPage(1); }}>
            🙈 المخفية فقط
          </button>
          <button type="button" style={pillBtn(ratingFilter === 'negative')} onClick={() => { setRatingFilter((r) => (r === 'negative' ? 'all' : 'negative')); setPage(1); }}>
            ⚠️ السلبية (1–2★)
          </button>
          <button type="button" style={pillBtn(unrepliedOnly)} onClick={() => { setUnrepliedOnly((u) => !u); setPage(1); }}>
            ⏳ لم يُرد عليه
          </button>
        </div>
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="🔍 ابحث باسم العميل، التعليق، أو رقم الطلب..."
          style={tableSearchInputStyle}
        />
      </div>

      {paginationBar}

      {errorMsg && (
        <div style={{ padding: '10px 14px', marginBottom: 12, borderRadius: 10, background: '#fef2f2', color: '#b91c1c', border: '1px solid #fecaca', fontSize: 12.5 }}>
          {errorMsg}
        </div>
      )}

      <div style={{ display: 'grid', gap: 12 }}>
        {!loading && reviews.length === 0 ? (
          <div style={{ textAlign: 'center', padding: '36px 0', color: '#8c7b6d' }}>
            لا توجد تقييمات مطابقة للبحث أو الفلتر الحالي.
          </div>
        ) : (
          reviews.map((rev) => (
            <div
              key={rev.id}
              style={{
                ...reviewCardStyle,
                opacity: rev.isHidden ? 0.72 : 1,
                border: rev.isHidden ? '1px dashed #ef4444' : reviewCardStyle.border,
                background: rev.isHidden ? '#fff8f8' : reviewCardStyle.background,
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10, flexWrap: 'wrap' }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <div style={reviewAvatarStyle}>{rev.customerName?.slice(0, 1) || 'ع'}</div>
                  <div>
                    <div style={{ fontWeight: 800, fontSize: 13, color: '#251710', display: 'flex', alignItems: 'center', gap: 8 }}>
                      <span>{rev.customerName}</span>
                      {rev.isHidden && (
                        <span style={{ fontSize: 10.5, padding: '2px 7px', borderRadius: 999, background: '#fee2e2', color: '#b91c1c', fontWeight: 700 }}>
                          🙈 مخفي عن العملاء والكافيه
                        </span>
                      )}
                    </div>
                    <div dir="ltr" style={{ fontSize: 11, color: '#8c7b6d' }}>{rev.createdAt ? String(rev.createdAt).slice(0, 16).replace('T', ' ') : (rev.date || '—')}</div>
                  </div>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                    {Array.from({ length: 5 }).map((_, i) => (
                      <span key={i} style={{ color: i < rev.rating ? '#eab308' : '#e2d7cb', fontSize: 15 }}>★</span>
                    ))}
                  </div>
                  {cafeId && (
                    <button
                      type="button"
                      disabled={busyId === rev.id}
                      onClick={() => handleToggleVisibility(rev)}
                      style={{
                        border: rev.isHidden ? '1px solid #86efac' : '1px solid #fca5a5',
                        background: rev.isHidden ? '#f0fdf4' : '#fef2f2',
                        color: rev.isHidden ? '#166534' : '#b91c1c',
                        borderRadius: 8,
                        padding: '4px 10px',
                        fontSize: 11.5,
                        fontWeight: 700,
                        cursor: 'pointer',
                      }}
                    >
                      {busyId === rev.id
                        ? '...'
                        : rev.isHidden
                        ? '👁️ إظهار الكومينت'
                        : '🙈 إخفاء الكومينت'}
                    </button>
                  )}
                </div>
              </div>

              <p style={{ fontSize: 12.5, color: rev.comment ? '#332317' : '#8c7b6d', margin: '10px 0 4px', lineHeight: 1.6 }}>
                {rev.comment ? `"${rev.comment}"` : 'تقييم بالنجوم من غير تعليق مكتوب.'}
              </p>
              {rev.ownerReply && (
                <div style={{ marginTop: 6, padding: '6px 10px', borderRadius: 8, background: '#faf6f0', borderInlineStart: '3px solid #b96d3c', fontSize: 11.5, color: '#5d493a' }}>
                  <strong>رد الكافيه:</strong> {rev.ownerReply}
                </div>
              )}
              {rev.orderId && (
                <div style={{ fontSize: 10.5, color: '#8c7b6d', marginTop: 6 }}>
                  الطلب: <code dir="ltr">{rev.orderId}</code>
                </div>
              )}
            </div>
          ))
        )}
      </div>

      {totalPages > 1 && paginationBar}
    </div>
  );
}
