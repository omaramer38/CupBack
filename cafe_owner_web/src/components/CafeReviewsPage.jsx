import { useEffect, useState } from 'react';
import {
  getCafeReviews,
  replyToCafeReview,
  subscribeToRealtimeEvents,
} from '../utils/api.js';
import './CafeReviewsPage.css';

function formatReviewDate(value, lang) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return new Intl.DateTimeFormat(lang === 'ar' ? 'ar-EG' : 'en-US', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date);
}

function shortOrderId(orderId) {
  const raw = String(orderId || '').trim();
  if (!raw) return '—';
  return raw.length > 12 ? `#${raw.slice(0, 8)}` : `#${raw}`;
}

export default function CafeReviewsPage({ cafeId, lang = 'ar', canReply = true }) {
  const isArabic = lang === 'ar';
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [ratingFilter, setRatingFilter] = useState('all'); // 'all' | 'negative' | '1'..'5'
  const [withCommentOnly, setWithCommentOnly] = useState(false);
  const [unrepliedOnly, setUnrepliedOnly] = useState(false);
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [refreshKey, setRefreshKey] = useState(0);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // Owner reply inline state
  const [replyingId, setReplyingId] = useState(null);
  const [replyText, setReplyText] = useState('');
  const [replySaving, setReplySaving] = useState(false);
  const [copiedOrderId, setCopiedOrderId] = useState('');

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(search.trim());
      setPage(1);
    }, 300);
    return () => clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    const unsubscribe = subscribeToRealtimeEvents((event) => {
      if (event?.cafeId === cafeId && (event.action === 'review_created' || event.action === 'review_updated')) {
        setRefreshKey((v) => v + 1);
      }
    });
    return () => unsubscribe();
  }, [cafeId]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');

    getCafeReviews(cafeId, {
      page,
      pageSize,
      rating: ratingFilter,
      withComment: withCommentOnly,
      unreplied: unrepliedOnly,
      search: debouncedSearch,
    })
      .then((result) => {
        if (!result?.success || !result.data) {
          throw new Error(isArabic ? 'تعذر تحميل التقييمات.' : 'Could not load reviews.');
        }
        if (active) setData(result.data);
      })
      .catch((requestError) => {
        if (active) setError(requestError.message || (isArabic ? 'تعذر تحميل التقييمات.' : 'Could not load reviews.'));
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [cafeId, page, pageSize, ratingFilter, withCommentOnly, unrepliedOnly, debouncedSearch, refreshKey, isArabic]);

  const summary = data?.summary || {
    reviewCount: 0,
    averageRating: 0,
    commentCount: 0,
    distribution: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 },
  };
  const filteredCount = data?.filteredCount ?? summary.reviewCount ?? 0;
  const topTags = Array.isArray(data?.topTags) ? data.topTags : [];
  const reviews = data?.reviews || [];
  const totalPages = data?.totalPages || 0;
  const numberLocale = isArabic ? 'ar-EG' : 'en-US';
  const averageRating = summary.reviewCount
    ? new Intl.NumberFormat(numberLocale, { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(summary.averageRating)
    : '—';
  const maxRatingCount = Math.max(1, ...Object.values(summary.distribution));
  const negativeCount = (summary.distribution[1] || 0) + (summary.distribution[2] || 0);

  const handleSaveReply = async (reviewId) => {
    if (!replyText.trim() || replySaving) return;
    setReplySaving(true);
    try {
      const res = await replyToCafeReview(cafeId, reviewId, replyText.trim());
      if (!res?.success) throw new Error(res?.error || 'Failed');
      setReplyingId(null);
      setReplyText('');
      setRefreshKey((v) => v + 1);
    } catch (err) {
      setError(err.message);
    } finally {
      setReplySaving(false);
    }
  };

  return (
    <section className="cafe-reviews-page" aria-labelledby="cafe-reviews-title">
      <header className="cafe-reviews-hero">
        <div>
          <span className="cafe-reviews-eyebrow">{isArabic ? 'صوت العملاء · تقييمات تطبيق CupBack' : 'CUSTOMER VOICE · CUPBACK APP REVIEWS'}</span>
          <h1 id="cafe-reviews-title">{isArabic ? 'تقييمات الكافيه' : 'Cafe reviews'}</h1>
          <p>{isArabic ? 'التقييمات الجديدة بتظهر تلقائياً بعد استلام الطلب، وكتابة التعليق اختيارية.' : 'New reviews appear automatically after pickup; writing a comment is optional.'}</p>
        </div>
        <button
          type="button"
          className="cafe-reviews-refresh"
          onClick={() => setRefreshKey((value) => value + 1)}
          disabled={loading}
        >
          ↻ {isArabic ? 'تحديث التقييمات' : 'Refresh reviews'}
        </button>
      </header>

      <div className="cafe-reviews-summary">
        <section className="cafe-reviews-score" aria-label={isArabic ? 'متوسط تقييم الكافيه' : 'Cafe average rating'}>
          <span className="cafe-reviews-score-label">{isArabic ? 'المتوسط العام' : 'OVERALL AVERAGE'}</span>
          <div className="cafe-reviews-score-value" dir="ltr">{averageRating}<span>/5</span></div>
          <div className="cafe-reviews-stars" aria-hidden="true">
            {'★★★★★'.split('').map((star, index) => (
              <span key={index} className={index < Math.round(summary.averageRating) ? 'is-filled' : ''}>{star}</span>
            ))}
          </div>
          <p>
            {isArabic
              ? `${summary.reviewCount} تقييم · ${summary.commentCount} تعليق مكتوب`
              : `${summary.reviewCount} ratings · ${summary.commentCount} written comments`}
          </p>
          {topTags.length > 0 && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, justifyContent: 'center', marginTop: 10 }}>
              {topTags.map((t) => (
                <span
                  key={t.tag}
                  style={{ fontSize: 11, background: '#faf3eb', color: '#6d4c41', border: '1px solid #ead8c8', borderRadius: 999, padding: '2px 8px', fontWeight: 600 }}
                >
                  {t.tag} ({t.count})
                </span>
              ))}
            </div>
          )}
        </section>

        <section className="cafe-reviews-distribution" aria-label={isArabic ? 'توزيع التقييمات' : 'Rating distribution'}>
          {[5, 4, 3, 2, 1].map((rating) => {
            const count = summary.distribution[rating] || 0;
            const isActive = ratingFilter === String(rating);
            return (
              <button
                type="button"
                className="cafe-reviews-distribution-row"
                key={rating}
                onClick={() => {
                  setRatingFilter((prev) => (prev === String(rating) ? 'all' : String(rating)));
                  setPage(1);
                }}
                style={{
                  background: isActive ? '#fff4e6' : 'transparent',
                  border: isActive ? '1px solid #d97706' : '1px solid transparent',
                  borderRadius: 8,
                  padding: '3px 6px',
                  cursor: 'pointer',
                  width: '100%',
                  textAlign: 'inherit',
                }}
                title={isArabic ? `فلترة بتقييم ${rating} نجوم` : `Filter by ${rating} stars`}
              >
                <span>{rating} ★</span>
                <div className="cafe-reviews-track">
                  <span style={{ width: `${(count / maxRatingCount) * 100}%` }} />
                </div>
                <small>{count}</small>
              </button>
            );
          })}
        </section>
      </div>

      {/* Filters & Search Bar */}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center', justifyContent: 'space-between', margin: '14px 0', padding: '10px 14px', background: '#fff', border: '1px solid #eee4da', borderRadius: 12 }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          <button
            type="button"
            className={`cat-pill-btn ${ratingFilter === 'all' && !withCommentOnly && !unrepliedOnly ? 'active' : ''}`}
            onClick={() => { setRatingFilter('all'); setWithCommentOnly(false); setUnrepliedOnly(false); setPage(1); }}
          >
            {isArabic ? `الكل (${summary.reviewCount})` : `All (${summary.reviewCount})`}
          </button>
          <button
            type="button"
            className={`cat-pill-btn ${ratingFilter === 'negative' ? 'active' : ''} ${negativeCount > 0 ? 'has-alert' : ''}`}
            onClick={() => { setRatingFilter((prev) => (prev === 'negative' ? 'all' : 'negative')); setPage(1); }}
          >
            ⚠️ {isArabic ? `السلبية 1–2 ★ (${negativeCount})` : `Negative 1–2 ★ (${negativeCount})`}
          </button>
          <button
            type="button"
            className={`cat-pill-btn ${withCommentOnly ? 'active' : ''}`}
            onClick={() => { setWithCommentOnly((v) => !v); setPage(1); }}
          >
            💬 {isArabic ? `بتعليق مكتوب (${summary.commentCount})` : `With Comment (${summary.commentCount})`}
          </button>
          <button
            type="button"
            className={`cat-pill-btn ${unrepliedOnly ? 'active' : ''}`}
            onClick={() => { setUnrepliedOnly((v) => !v); setPage(1); }}
          >
            ⏳ {isArabic ? 'لم يُرد عليه' : 'Unreplied'}
          </button>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <select
            className="menu-select-box"
            value={pageSize}
            onChange={(e) => { setPageSize(Number(e.target.value)); setPage(1); }}
            aria-label={isArabic ? 'عدد التقييمات في الصفحة' : 'Reviews per page'}
          >
            <option value={10}>{isArabic ? '10 / صفحة' : '10 / page'}</option>
            <option value={20}>{isArabic ? '20 / صفحة' : '20 / page'}</option>
            <option value={50}>{isArabic ? '50 / صفحة' : '50 / page'}</option>
          </select>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, minWidth: 210 }}>
            <input
              type="text"
              className="text-input"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={isArabic ? 'ابحث باسم العميل، التعليق، أو رقم الطلب...' : 'Search name, comment, order...'}
              style={{ width: '100%' }}
            />
            {search && (
              <button type="button" className="clear-search-btn" onClick={() => setSearch('')}>✕</button>
            )}
          </div>
        </div>
      </div>

      <div className="cafe-reviews-list-heading">
        <div>
          <h2>{isArabic ? 'آراء العملاء' : 'Customer reviews'}</h2>
          <p>{isArabic ? 'الأحدث أولًا · لا تظهر أرقام هواتف العملاء' : 'Newest first · customer phone numbers are not shown'}</p>
        </div>
        {filteredCount > 0 && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <span>{isArabic ? `صفحة ${page} من ${totalPages} (${filteredCount} تقييم)` : `Page ${page} of ${totalPages} (${filteredCount})`}</span>
            {totalPages > 1 && (
              <div style={{ display: 'inline-flex', gap: 6 }}>
                <button type="button" className="page-nav-btn" onClick={() => setPage((v) => Math.max(1, v - 1))} disabled={page <= 1 || loading}>
                  ‹ {isArabic ? 'الأحدث' : 'Newer'}
                </button>
                <button type="button" className="page-nav-btn" onClick={() => setPage((v) => Math.min(totalPages, v + 1))} disabled={page >= totalPages || loading}>
                  {isArabic ? 'الأقدم' : 'Older'} ›
                </button>
              </div>
            )}
          </div>
        )}
      </div>

      {error && (
        <div className="cafe-reviews-state cafe-reviews-error" role="alert">
          <strong>{isArabic ? 'لم نتمكن من تحميل التقييمات' : 'Reviews could not be loaded'}</strong>
          <span>{error}</span>
        </div>
      )}

      {loading && (
        <div className="cafe-reviews-state" role="status">
          {isArabic ? 'جارٍ تحميل التقييمات…' : 'Loading reviews…'}
        </div>
      )}

      {!loading && !error && reviews.length === 0 && (
        <div className="cafe-reviews-state cafe-reviews-empty">
          <span aria-hidden="true">✦</span>
          <strong>
            {summary.reviewCount === 0
              ? (isArabic ? 'لسه مفيش تقييمات للكافيه' : 'No reviews yet')
              : (isArabic ? 'لا توجد تقييمات مطابقة للفلتر الحالي' : 'No reviews match current filters')}
          </strong>
          <p>
            {summary.reviewCount === 0
              ? (isArabic ? 'بعد ما العميل يستلم طلبه ويقيّمه، هتظهر النتيجة والتعليق هنا.' : 'Ratings and comments will appear here after customers review completed orders.')
              : (isArabic ? 'جرّب مسح البحث أو اختيار "الكل".' : 'Try clearing search or selecting All.')}
          </p>
        </div>
      )}

      {!loading && !error && reviews.length > 0 && (
        <div className="cafe-reviews-cards">
          {reviews.map((review) => (
            <article className="cafe-review-card" key={review.id}>
              <div className="cafe-review-card-top">
                <div className="cafe-review-customer">
                  <span className="cafe-review-avatar">{review.customerName?.trim()?.slice(0, 1) || 'ع'}</span>
                  <div>
                    <strong>{review.customerName || (isArabic ? 'عميل CupBack' : 'CupBack customer')}</strong>
                    <small>{formatReviewDate(review.createdAt, lang)}</small>
                  </div>
                </div>
                <div className="cafe-review-rating" aria-label={`${review.rating} / 5`}>
                  <span>{review.rating}</span>
                  <span aria-hidden="true">★</span>
                </div>
              </div>
              <p className={review.comment ? 'cafe-review-comment' : 'cafe-review-comment is-empty'}>
                {review.comment || (isArabic ? 'تقييم بالنجوم من غير تعليق مكتوب.' : 'Star rating without a written comment.')}
              </p>

              {/* Saved Owner Reply */}
              {review.ownerReply && (
                <div style={{ marginTop: 8, padding: '8px 12px', background: '#faf6f0', borderInlineStart: '3px solid #b96d3c', borderRadius: 8, fontSize: 12.5 }}>
                  <strong style={{ color: '#6d4c41', display: 'block', marginBottom: 2 }}>
                    ☕ {isArabic ? 'رد إدارة الكافيه:' : 'Cafe Reply:'}
                  </strong>
                  <span style={{ color: '#3e2b20' }}>{review.ownerReply}</span>
                </div>
              )}

              {/* Inline Reply Editor */}
              {canReply && replyingId === review.id && (
                <div style={{ marginTop: 10, display: 'grid', gap: 8 }}>
                  <textarea
                    className="text-input textarea"
                    rows={2}
                    maxLength={500}
                    value={replyText}
                    onChange={(e) => setReplyText(e.target.value)}
                    placeholder={isArabic ? 'اكتب رد الكافيه المهذب للعميل (حد أقصى 500 حرف)...' : 'Write cafe reply to customer (max 500 chars)...'}
                  />
                  <div style={{ display: 'flex', gap: 8 }}>
                    <button
                      type="button"
                      className="button button-primary"
                      disabled={replySaving || !replyText.trim()}
                      onClick={() => handleSaveReply(review.id)}
                    >
                      {replySaving ? '...' : (isArabic ? 'حفظ الرد' : 'Save Reply')}
                    </button>
                    <button
                      type="button"
                      className="button button-secondary"
                      onClick={() => { setReplyingId(null); setReplyText(''); }}
                    >
                      {isArabic ? 'إلغاء' : 'Cancel'}
                    </button>
                  </div>
                </div>
              )}

              <div className="cafe-review-card-bottom">
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <span title={review.orderId || ''}>
                    {isArabic ? 'رقم الطلب' : 'Order'}{' '}
                    <code dir="ltr">{shortOrderId(review.orderId)}</code>
                  </span>
                  {review.orderId && (
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(review.orderId);
                        setCopiedOrderId(review.id);
                        setTimeout(() => setCopiedOrderId(''), 1500);
                      }}
                      style={{ border: '1px solid #ead8c8', background: '#fff', borderRadius: 6, padding: '2px 7px', fontSize: 11, cursor: 'pointer', color: '#6d4c41' }}
                    >
                      {copiedOrderId === review.id ? '✓' : (isArabic ? 'نسخ' : 'Copy')}
                    </button>
                  )}
                  {canReply && (
                    <button
                      type="button"
                      onClick={() => {
                        setReplyingId(review.id);
                        setReplyText(review.ownerReply || '');
                      }}
                      style={{ border: '1px solid #d6c3b3', background: '#fffaf4', borderRadius: 6, padding: '2px 8px', fontSize: 11.5, cursor: 'pointer', color: '#6d4c41', fontWeight: 700 }}
                    >
                      💬 {review.ownerReply ? (isArabic ? 'تعديل الرد' : 'Edit Reply') : (isArabic ? 'رد على التقييم' : 'Reply')}
                    </button>
                  )}
                </div>
                {review.tags?.length > 0 && (
                  <div className="cafe-review-tags">
                    {review.tags.map((tag) => <span key={tag}>{tag}</span>)}
                  </div>
                )}
              </div>
            </article>
          ))}
        </div>
      )}

      {!loading && !error && totalPages > 1 && (
        <nav className="cafe-reviews-pagination" aria-label={isArabic ? 'صفحات التقييمات' : 'Review pages'}>
          <button type="button" onClick={() => setPage((value) => Math.max(1, value - 1))} disabled={page <= 1}>
            {isArabic ? 'الأحدث' : 'Newer'}
          </button>
          <span>{page} / {totalPages}</span>
          <button type="button" onClick={() => setPage((value) => Math.min(totalPages, value + 1))} disabled={page >= totalPages}>
            {isArabic ? 'الأقدم' : 'Older'}
          </button>
        </nav>
      )}
    </section>
  );
}
