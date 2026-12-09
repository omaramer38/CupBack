import {
  headerCardStyle,
  backBtnStyle,
  suspendedBadgeStyle,
  activeBadgeStyle,
  primaryCollectBtnStyle,
  activateActionBtnStyle,
  suspendActionBtnStyle,
  refreshBtnStyle,
  deleteActionBtnStyle,
  sortSelectStyle
} from './styles.js';

export default function CafeHeader({
  cafe,
  reviewsCount,
  averageRating,
  dateFrom,
  dateTo,
  onDateFromChange,
  onDateToChange,
  onApplyDateRange,
  onResetDateRange,
  onClose,
  onCollect,
  onEditProfile,
  onSuspend,
  onReactivate,
  onRefresh,
  onDelete
}) {
  return (
    <div style={headerCardStyle}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 16 }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
            <button
              onClick={onClose}
              style={backBtnStyle}
              title="الرجوع إلى قائمة الكافيهات"
            >
              ← العودة إلى قائمة الكافيهات
            </button>
            <span style={{ color: '#c59d7b' }}>/</span>
            <span style={{ fontSize: 12, color: '#7c6858', fontWeight: 600 }}>تفاصيل كافيه (SaaS Admin)</span>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
            <div
              style={{
                width: 52,
                height: 52,
                borderRadius: 14,
                background: cafe.brandColor || '#b96d3c',
                color: '#fff',
                display: 'grid',
                placeItems: 'center',
                fontWeight: 800,
                fontSize: 24,
                boxShadow: '0 4px 12px rgba(0,0,0,0.12)',
                flexShrink: 0
              }}
            >
              ☕
            </div>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                <h1 style={{ margin: 0, fontSize: 24, color: '#251710', fontWeight: 900 }}>
                  {cafe.nameAr}
                </h1>
                {cafe.nameEn && (
                  <span dir="ltr" style={{ fontSize: 14, color: '#8c7b6d', fontWeight: 600 }}>
                    ({cafe.nameEn})
                  </span>
                )}
                {cafe.isSuspended ? (
                  <span style={suspendedBadgeStyle}>🛑 موقوف إدارياً في التطبيق</span>
                ) : (
                  <span style={activeBadgeStyle}>🟢 نشط ومتاح في المنصة</span>
                )}
              </div>

              <div style={{ fontSize: 12.5, color: '#7c6858', marginTop: 4, display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
                <span>📍 {cafe.location || '—'}</span>
                <span>•</span>
                <span>📞 <span dir="ltr">{cafe.phone || '—'}</span></span>
                <span>•</span>
                <span>
                  {reviewsCount > 0
                    ? `⭐ ${averageRating.toFixed(1)} (${reviewsCount} تقييم)`
                    : 'لا توجد تقييمات حتى الآن'}
                </span>
                <span>•</span>
                <span>كود: <code dir="ltr">{cafe.id}</code></span>
              </div>
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <button
            onClick={() => onCollect(cafe)}
            style={primaryCollectBtnStyle}
            title="تسجيل تحصيل كاش أو إيجار أو عمولة لهذا الكافيه"
          >
            💵 تسجيل تحصيل فوري
          </button>

          <button
            onClick={onEditProfile}
            style={refreshBtnStyle}
            title="تعديل بيانات الكافيه الأساسية"
          >
            ✏️ تعديل البيانات
          </button>

          {cafe.isSuspended ? (
            <button
              onClick={() => onReactivate(cafe)}
              style={activateActionBtnStyle}
              title="إعادة تنشيط الكافيه وإتاحته في التطبيق"
            >
              ▶ إعادة تفعيل الكافيه
            </button>
          ) : (
            <button
              onClick={() => onSuspend(cafe)}
              style={suspendActionBtnStyle}
              title="تجميد وإيقاف الكافيه مؤقتاً"
            >
              ⏸ إيقاف الكافيه مؤقتاً
            </button>
          )}

          <button
            onClick={onRefresh}
            style={refreshBtnStyle}
            title="تحديث بيانات الكافيه"
          >
            🔄 تحديث
          </button>

          <button
            onClick={() => onDelete(cafe)}
            style={deleteActionBtnStyle}
            title="حذف الكافيه نهائياً"
          >
            🗑️ حذف
          </button>
        </div>
      </div>

      {/* Date Range Filter Bar */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', marginTop: 14, paddingTop: 12, borderTop: '1px solid #f3ebe3' }}>
        <span style={{ fontSize: 12, fontWeight: 700, color: '#7c6858' }}>📅 فلتر الفترة الزمنية للمؤشرات والطلبات:</span>
        <label style={{ fontSize: 11.5, color: '#7c6858', display: 'flex', alignItems: 'center', gap: 5 }}>
          من:
          <input
            type="date"
            value={dateFrom}
            onChange={(e) => onDateFromChange(e.target.value)}
            style={sortSelectStyle}
          />
        </label>
        <label style={{ fontSize: 11.5, color: '#7c6858', display: 'flex', alignItems: 'center', gap: 5 }}>
          إلى:
          <input
            type="date"
            value={dateTo}
            onChange={(e) => onDateToChange(e.target.value)}
            style={sortSelectStyle}
          />
        </label>
        <button onClick={onApplyDateRange} style={backBtnStyle}>تطبيق الفلتر</button>
        {(dateFrom || dateTo) && (
          <button onClick={onResetDateRange} style={{ ...backBtnStyle, color: '#dc2626' }}>إلغاء الفلتر</button>
        )}
      </div>
    </div>
  );
}
