import { useEffect, useState, useCallback } from 'react';
import { getMarketingCampaignAnalytics } from '../utils/api.js';

const THEME = {
  primary: '#6d4c41',
  accent: '#b96d3c',
  accentLight: '#fdf7f2',
  bgLight: '#faf7f4',
  cardBg: '#ffffff',
  border: '#ebdcd0',
  borderLight: '#f0e6de',
  textDark: '#23170f',
  textMuted: '#7c6858',
  textSub: '#9a8778',
  success: '#16a34a',
  successBg: '#edfbf2',
  warning: '#d97706',
  warningBg: '#fffbeb',
  danger: '#dc2626',
  dangerBg: '#fef2f2',
  info: '#2563eb',
  infoBg: '#eff6ff',
};

const RECIPIENT_STATUS_LABELS = {
  queued: { label: 'في الانتظار', color: '#0891b2', bg: '#ecfeff' },
  reserved: { label: 'محجوز', color: '#2563eb', bg: '#eff6ff' },
  sending: { label: 'جارٍ الإرسال', color: '#2563eb', bg: '#eff6ff' },
  accepted: { label: 'مقبول من FCM', color: '#16a34a', bg: '#edfbf2' },
  rejected: { label: 'فشل / مرفوض', color: '#dc2626', bg: '#fef2f2' },
  skipped: { label: 'تم التخطي', color: '#6b7280', bg: '#f3f4f6' },
  deferred: { label: 'مؤجل', color: '#8b5cf6', bg: '#f5f3ff' },
  unknown: { label: 'غير مؤكد', color: '#d97706', bg: '#fffbeb' },
};

export default function CampaignAnalyticsModal({ campaign, onClose }) {
  const [section, setSection] = useState('overview'); // 'overview' | 'areas' | 'cafes' | 'offers' | 'recipients'
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [data, setData] = useState(null);
  const [selectedAreaDetail, setSelectedAreaDetail] = useState(null);

  // Filters for Recipients Table
  const [filters, setFilters] = useState({
    page: 1,
    pageSize: 20,
    areaId: 'ALL',
    cafeId: 'ALL',
    offerId: 'ALL',
    status: 'ALL',
    dateFrom: '',
    dateTo: '',
  });

  const loadAnalytics = useCallback(async () => {
    if (!campaign?.id) return;
    setLoading(true);
    setError('');
    try {
      const res = await getMarketingCampaignAnalytics(campaign.id, filters);
      setData(res?.data || null);
    } catch (err) {
      setError(err.message || 'تعذر تحميل تحليلات الحملة.');
    } finally {
      setLoading(false);
    }
  }, [campaign?.id, filters]);

  useEffect(() => {
    loadAnalytics();
  }, [loadAnalytics]);

  if (!campaign) return null;

  const ov = data?.overview || {};
  const areas = data?.areas || [];
  const cafes = data?.cafes || [];
  const offers = data?.offers || [];
  const recipients = data?.recipients || { items: [], total: 0, page: 1, pageSize: 20 };
  const timeline = Array.isArray(data?.timeline) ? data.timeline : [];
  const totalPages = Math.max(1, Math.ceil((recipients.total || 0) / (recipients.pageSize || 20)));
  const notConfirmedDelivered = Math.max(0, (ov.fcmAcceptedCount ?? 0) - (ov.confirmedDeliveredCount ?? 0));

  function handleExportCsv() {
    if (!data) return;
    const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const lines = [
      ['Section', 'Metric / Name', 'Area', 'Cafe', 'Count / Value', 'FCM Accepted', 'Confirmed Delivered', 'Opened', 'Orders (4h)', 'Revenue (EGP)'],
      ['Overview', 'Unique Customers', '', '', ov.uniqueCustomers ?? 0, ov.fcmAcceptedCount ?? 0, ov.confirmedDeliveredCount ?? 0, ov.openedCount ?? 0, '', ''],
      ['Overview', 'Pending', '', '', ov.pendingCount ?? 0, '', '', '', '', ''],
      ['Overview', 'Failed / Not Delivered', '', '', ov.failedOrNotDeliveredCount ?? 0, '', '', '', '', ''],
      ['Overview', 'Skipped', '', '', ov.skippedCount ?? 0, '', '', '', '', ''],
      ...areas.map((a) => ['Area', a.areaName, a.cityName || '', '', a.targetedCustomers ?? 0, a.fcmAccepted ?? 0, a.confirmedDelivered ?? 0, a.opened ?? 0, '', '']),
      ...cafes.map((c) => ['Cafe', c.cafeName, c.areaName, c.cafeName, c.targetedCustomers ?? 0, c.fcmAccepted ?? 0, c.confirmedDelivered ?? 0, c.opened ?? 0, '', '']),
      ...offers.map((o) => ['Offer', o.offerTitle, o.areaName, o.cafeName, o.exposedCustomers ?? 0, '', '', o.openedCount ?? 0, o.attributedOrdersCount ?? 0, Number(o.attributedRevenueEgp || 0).toFixed(2)]),
    ];
    const csv = '\uFEFF' + lines.map((row) => row.map(esc).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `campaign-${campaign.id}-analytics.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(20, 12, 6, 0.55)',
        zIndex: 1200,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 16,
      }}
    >
      <div
        style={{
          background: '#fff',
          borderRadius: 18,
          width: 'min(1180px, 96vw)',
          maxHeight: '92vh',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          border: `1px solid ${THEME.border}`,
          boxShadow: '0 24px 60px rgba(0,0,0,0.22)',
        }}
      >
        {/* Header */}
        <div
          style={{
            padding: '16px 22px',
            background: THEME.bgLight,
            borderBottom: `1px solid ${THEME.border}`,
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 12,
          }}
        >
          <div>
            <h2 style={{ margin: 0, fontSize: 17, fontWeight: 900, color: THEME.textDark }}>
              📊 لوحة تحليلات الحملة: {campaign.title}
            </h2>
            <div style={{ fontSize: 12, color: THEME.textMuted, marginTop: 4, display: 'flex', gap: 14, flexWrap: 'wrap' }}>
              <span>النوع: <b>{data?.campaign?.kind || campaign.kind || 'standard'}</b></span>
              <span>الحالة: <b>{data?.campaign?.status || campaign.status}</b></span>
              {data?.campaign?.scheduledAt && <span>مجدولة: {new Date(data.campaign.scheduledAt).toLocaleString('ar-EG')}</span>}
              {data?.campaign?.approvedAt && <span>اعتمدت: {new Date(data.campaign.approvedAt).toLocaleString('ar-EG')}</span>}
            </div>
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            {data && (
              <button
                type="button"
                onClick={handleExportCsv}
                style={{
                  border: `1px solid ${THEME.success}44`,
                  background: THEME.successBg,
                  color: THEME.success,
                  borderRadius: 10,
                  padding: '7px 14px',
                  fontWeight: 800,
                  cursor: 'pointer',
                }}
              >
                📥 تصدير CSV
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              style={{
                border: `1px solid ${THEME.border}`,
                background: '#fff',
                color: THEME.textDark,
                borderRadius: 10,
                padding: '7px 14px',
                fontWeight: 800,
                cursor: 'pointer',
              }}
            >
              إغلاق ✕
            </button>
          </div>
        </div>

        {/* Sub-navigation */}
        <div
          style={{
            display: 'flex',
            gap: 8,
            padding: '10px 22px',
            borderBottom: `1px solid ${THEME.borderLight}`,
            background: '#fff',
            overflowX: 'auto',
          }}
        >
          {[
            { id: 'overview', label: '📈 نظرة عامة والجدول الزمني' },
            { id: 'areas', label: `📍 المناطق (${areas.length})` },
            { id: 'cafes', label: `☕ الكافيهات (${cafes.length})` },
            { id: 'offers', label: `🏷️ العروض (${offers.length})` },
            { id: 'recipients', label: `📨 سجل التسليم المفصل (${recipients.total ?? 0})` },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSection(tab.id)}
              style={{
                border: 0,
                background: section === tab.id ? THEME.primary : THEME.bgLight,
                color: section === tab.id ? '#fff' : THEME.textDark,
                padding: '8px 14px',
                borderRadius: 10,
                fontSize: 12.5,
                fontWeight: 800,
                cursor: 'pointer',
                whiteSpace: 'nowrap',
              }}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Body */}
        <div style={{ padding: 22, overflowY: 'auto', display: 'grid', gap: 18 }}>
          {error && (
            <div style={{ background: THEME.dangerBg, color: THEME.danger, padding: 12, borderRadius: 10, fontSize: 13 }}>
              {error}
            </div>
          )}

          {loading && !data ? (
            <div style={{ padding: 40, textAlign: 'center', color: THEME.textMuted }}>جارٍ تحميل التحليلات...</div>
          ) : (
            <>
              {/* A. Overview */}
              {section === 'overview' && (
                <div style={{ display: 'grid', gap: 18 }}>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(175px, 1fr))', gap: 12 }}>
                    {[
                      { label: 'عملاء فريدون للإشعار', value: ov.uniqueCustomers ?? 0, sub: 'بدون تكرار', color: THEME.primary, bg: THEME.accentLight },
                      { label: 'في قائمة الانتظار (Queued)', value: ov.queuedCount ?? 0, sub: 'جاهز للـ Worker', color: '#0891b2', bg: '#ecfeff' },
                      { label: 'مقبول من FCM', value: ov.fcmAcceptedCount ?? 0, sub: 'قبول المزود فقط', color: THEME.accent, bg: THEME.accentLight },
                      { label: 'تم التسليم المؤكد', value: ov.confirmedDeliveredCount ?? 0, sub: 'تأكيد فعلي من الجهاز', color: THEME.success, bg: THEME.successBg },
                      { label: 'غير مؤكد التسليم', value: notConfirmedDelivered, sub: 'FCM مقبول بدون تأكيد جهاز', color: THEME.warning, bg: THEME.warningBg },
                      { label: 'فشل / لم يُسلّم', value: ov.failedOrNotDeliveredCount ?? 0, sub: `محاولات فاشلة: ${ov.failedAttemptsCount ?? 0}`, color: THEME.danger, bg: THEME.dangerBg },
                      { label: 'قيد الانتظار (Pending)', value: ov.pendingCount ?? 0, sub: 'لم يُعالج بعد', color: '#6b7280', bg: '#f3f4f6' },
                      { label: 'تم التخطي', value: ov.skippedCount ?? 0, sub: 'مستبعد بسياسات الإرسال', color: '#6b7280', bg: '#f3f4f6' },
                      { label: 'فتح الإشعار (Opened)', value: ov.openedCount ?? 0, sub: 'فتح فعلي بالتطبيق', color: THEME.success, bg: THEME.successBg },
                    ].map((card) => (
                      <div key={card.label} style={{ background: card.bg, border: `1px solid ${THEME.borderLight}`, borderRadius: 12, padding: 12 }}>
                        <div style={{ fontSize: 11.5, fontWeight: 700, color: THEME.textMuted }}>{card.label}</div>
                        <div style={{ fontSize: 22, fontWeight: 900, color: card.color, marginTop: 4 }}>{card.value}</div>
                        <div style={{ fontSize: 10.5, color: THEME.textSub, marginTop: 2 }}>{card.sub}</div>
                      </div>
                    ))}
                  </div>

                  <div style={{ background: THEME.infoBg, border: `1px solid ${THEME.info}33`, borderRadius: 10, padding: 12, fontSize: 12, color: THEME.textDark }}>
                    ℹ️ <b>ملاحظة دقة القياس:</b> رقم <b>مقبول من FCM</b> يمثل استلام خوادم Firebase للرسالة فقط، بينما <b>تم التسليم المؤكد</b> يُحتسب فقط عند وصول إشارة تأكيد فعلية من جهاز العميل. {data?.attributionModel?.cafeAttribution || ''}
                  </div>

                  {/* Skipped Reasons */}
                  {ov.skippedReasons && Object.keys(ov.skippedReasons).length > 0 && (
                    <div style={{ background: THEME.bgLight, border: `1px solid ${THEME.border}`, borderRadius: 12, padding: 14 }}>
                      <h4 style={{ margin: '0 0 10px', fontSize: 13.5, fontWeight: 800 }}>تفصيل أسباب التخطي والاستبعاد</h4>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
                        {Object.entries(ov.skippedReasons).map(([code, count]) => (
                          <div key={code} style={{ background: '#fff', border: `1px solid ${THEME.border}`, borderRadius: 8, padding: '6px 12px', fontSize: 12 }}>
                            <code>{code}</code>: <b>{count}</b> عميل
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Timeline */}
                  <div style={{ background: THEME.bgLight, border: `1px solid ${THEME.border}`, borderRadius: 12, padding: 14 }}>
                    <h4 style={{ margin: '0 0 10px', fontSize: 13.5, fontWeight: 800 }}>⏱️ سجل أحداث الحملة</h4>
                    {timeline.length === 0 ? (
                      <div style={{ fontSize: 12, color: THEME.textMuted }}>لا توجد أحداث مسجلة بعد.</div>
                    ) : (
                      <div style={{ display: 'grid', gap: 8, fontSize: 12 }}>
                        {timeline.map((ev) => (
                          <div key={ev.id} style={{ background: '#fff', padding: '8px 12px', borderRadius: 8, border: `1px solid ${THEME.borderLight}`, display: 'flex', justifyContent: 'space-between', gap: 10 }}>
                            <span><b>{ev.action}</b> {ev.reason ? `— ${ev.reason}` : ''}</span>
                            <span style={{ color: THEME.textMuted }}>{ev.createdAt ? new Date(ev.createdAt).toLocaleString('ar-EG') : '—'}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* B. Area-Level Analytics */}
              {section === 'areas' && (
                <div style={{ display: 'grid', gap: 14 }}>
                  <div style={{ overflowX: 'auto' }}>
                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5 }}>
                      <thead>
                        <tr style={{ background: THEME.bgLight, textAlign: 'right' }}>
                          {['المنطقة', 'المستهدفون', 'مقبول FCM', 'تسليم مؤكد', 'فاشل', 'معلق', 'مفتوح', 'الكافيهات', 'العروض', 'التفاصيل'].map((h) => (
                            <th key={h} style={{ padding: '10px 8px', borderBottom: `1px solid ${THEME.border}` }}>{h}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {areas.map((a) => (
                          <tr key={a.areaId} style={{ borderBottom: `1px solid ${THEME.borderLight}` }}>
                            <td style={{ padding: '10px 8px', fontWeight: 800 }}>{a.areaName} {a.cityName ? `(${a.cityName})` : ''}</td>
                            <td style={{ padding: '10px 8px', fontWeight: 700 }}>{a.targetedCustomers ?? 0}</td>
                            <td style={{ padding: '10px 8px', color: THEME.accent, fontWeight: 700 }}>{a.fcmAccepted ?? 0}</td>
                            <td style={{ padding: '10px 8px', color: THEME.success, fontWeight: 800 }}>{a.confirmedDelivered ?? 0}</td>
                            <td style={{ padding: '10px 8px', color: THEME.danger }}>{a.failed ?? 0}</td>
                            <td style={{ padding: '10px 8px' }}>{a.pending ?? 0}</td>
                            <td style={{ padding: '10px 8px', color: THEME.success }}>{a.opened ?? 0}</td>
                            <td style={{ padding: '10px 8px' }}>{a.cafesCount ?? 0}</td>
                            <td style={{ padding: '10px 8px' }}>{a.offersCount ?? 0}</td>
                            <td style={{ padding: '10px 8px' }}>
                              <button
                                type="button"
                                onClick={() => setSelectedAreaDetail(selectedAreaDetail?.areaId === a.areaId ? null : a)}
                                style={{ border: `1px solid ${THEME.border}`, background: '#fff', borderRadius: 6, padding: '4px 8px', fontSize: 11.5, cursor: 'pointer' }}
                              >
                                {selectedAreaDetail?.areaId === a.areaId ? 'إخفاء' : 'عرض الكافيهات والعروض'}
                              </button>
                            </td>
                          </tr>
                        ))}
                        {areas.length === 0 && (
                          <tr>
                            <td colSpan={10} style={{ padding: 24, textAlign: 'center', color: THEME.textMuted }}>لا توجد بيانات مناطق لهذه الحملة.</td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>

                  {selectedAreaDetail && (
                    <div style={{ background: THEME.bgLight, border: `1px solid ${THEME.border}`, borderRadius: 12, padding: 14, display: 'grid', gap: 10 }}>
                      <h4 style={{ margin: 0, fontSize: 13.5, fontWeight: 800 }}>
                        تفاصيل منطقة: {selectedAreaDetail.areaName}
                      </h4>
                      <div style={{ fontSize: 12, color: THEME.textMuted }}>
                        الكافيهات المرتبطة ({cafes.filter((c) => c.areaId === selectedAreaDetail.areaId).length}):{' '}
                        {cafes.filter((c) => c.areaId === selectedAreaDetail.areaId).map((c) => `${c.cafeName} (${c.selectedOffers} عروض)`).join('، ') || '—'}
                      </div>
                      <div style={{ fontSize: 12, color: THEME.textMuted }}>
                        العروض المدرجة ({offers.filter((o) => o.areaId === selectedAreaDetail.areaId).length}):{' '}
                        {offers.filter((o) => o.areaId === selectedAreaDetail.areaId).map((o) => `${o.offerTitle} [${o.cafeName}]`).join('، ') || '—'}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* C. Cafe-Level Analytics */}
              {section === 'cafes' && (
                <div style={{ overflowX: 'auto' }}>
                  <div style={{ marginBottom: 10, fontSize: 12, color: THEME.textMuted }}>
                    نموذج الإسناد: <code>multi_offer_attribution</code> — يُحتسب العميل ضمن الكافيه إذا تضمن إشعاره عرضاً واحداً على الأقل لهذا الكافيه.
                  </div>
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5 }}>
                    <thead>
                      <tr style={{ background: THEME.bgLight, textAlign: 'right' }}>
                        {['الكافيه', 'المنطقة', 'العروض المدرجة', 'العملاء المستهدفون', 'مقبول FCM', 'تسليم مؤكد', 'فاشل', 'مفتوح'].map((h) => (
                          <th key={h} style={{ padding: '10px 8px', borderBottom: `1px solid ${THEME.border}` }}>{h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {cafes.map((c) => (
                        <tr key={`${c.cafeId}-${c.areaId}`} style={{ borderBottom: `1px solid ${THEME.borderLight}` }}>
                          <td style={{ padding: '10px 8px', fontWeight: 800 }}>{c.cafeName}</td>
                          <td style={{ padding: '10px 8px' }}>{c.areaName}</td>
                          <td style={{ padding: '10px 8px' }}>{c.selectedOffers}</td>
                          <td style={{ padding: '10px 8px', fontWeight: 700 }}>{c.targetedCustomers}</td>
                          <td style={{ padding: '10px 8px', color: THEME.accent }}>{c.fcmAccepted}</td>
                          <td style={{ padding: '10px 8px', color: THEME.success, fontWeight: 800 }}>{c.confirmedDelivered}</td>
                          <td style={{ padding: '10px 8px', color: THEME.danger }}>{c.failed}</td>
                          <td style={{ padding: '10px 8px' }}>{c.opened}</td>
                        </tr>
                      ))}
                      {cafes.length === 0 && (
                        <tr>
                          <td colSpan={8} style={{ padding: 24, textAlign: 'center', color: THEME.textMuted }}>لا توجد بيانات كافيهات لهذه الحملة.</td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              )}

              {/* D. Offer-Level Analytics */}
              {section === 'offers' && (
                <div style={{ overflowX: 'auto' }}>
                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5 }}>
                    <thead>
                      <tr style={{ background: THEME.bgLight, textAlign: 'right' }}>
                        {['العرض', 'الكود', 'الكافيه', 'المنطقة', 'العملاء المعرضون', 'مفتوح', 'مشاهدات العرض', 'طلبات (4س)', 'الإيراد (ج.م)'].map((h) => (
                          <th key={h} style={{ padding: '10px 8px', borderBottom: `1px solid ${THEME.border}` }}>{h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {offers.map((o) => (
                        <tr key={`${o.offerId}-${o.areaId}`} style={{ borderBottom: `1px solid ${THEME.borderLight}` }}>
                          <td style={{ padding: '10px 8px', fontWeight: 800 }}>{o.offerTitle}</td>
                          <td style={{ padding: '10px 8px', fontFamily: 'monospace' }}>{o.offerCode || '—'}</td>
                          <td style={{ padding: '10px 8px' }}>{o.cafeName}</td>
                          <td style={{ padding: '10px 8px' }}>{o.areaName}</td>
                          <td style={{ padding: '10px 8px', fontWeight: 700 }}>{o.exposedCustomers}</td>
                          <td style={{ padding: '10px 8px', color: THEME.success }}>{o.openedCount}</td>
                          <td style={{ padding: '10px 8px' }}>{o.offerDetailViews}</td>
                          <td style={{ padding: '10px 8px', fontWeight: 700 }}>{o.attributedOrdersCount}</td>
                          <td style={{ padding: '10px 8px', fontWeight: 800 }}>{Number(o.attributedRevenueEgp || 0).toFixed(2)}</td>
                        </tr>
                      ))}
                      {offers.length === 0 && (
                        <tr>
                          <td colSpan={9} style={{ padding: 24, textAlign: 'center', color: THEME.textMuted }}>لا توجد عروض مسجلة لهذه الحملة.</td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              )}

              {/* E. Paginated Delivery Status Table */}
              {section === 'recipients' && (
                <div style={{ display: 'grid', gap: 12 }}>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, background: THEME.bgLight, padding: 12, borderRadius: 12 }}>
                    <select
                      value={filters.areaId}
                      onChange={(e) => setFilters((f) => ({ ...f, areaId: e.target.value, page: 1 }))}
                      style={{ padding: '7px 10px', borderRadius: 8, border: `1px solid ${THEME.border}`, fontSize: 12 }}
                    >
                      <option value="ALL">كل المناطق</option>
                      {areas.map((a) => (
                        <option key={a.areaId} value={a.areaId}>{a.areaName}</option>
                      ))}
                    </select>

                    <select
                      value={filters.cafeId}
                      onChange={(e) => setFilters((f) => ({ ...f, cafeId: e.target.value, page: 1 }))}
                      style={{ padding: '7px 10px', borderRadius: 8, border: `1px solid ${THEME.border}`, fontSize: 12 }}
                    >
                      <option value="ALL">كل الكافيهات</option>
                      {cafes.map((c) => (
                        <option key={c.cafeId} value={c.cafeId}>{c.cafeName}</option>
                      ))}
                    </select>

                    <select
                      value={filters.offerId}
                      onChange={(e) => setFilters((f) => ({ ...f, offerId: e.target.value, page: 1 }))}
                      style={{ padding: '7px 10px', borderRadius: 8, border: `1px solid ${THEME.border}`, fontSize: 12 }}
                    >
                      <option value="ALL">كل العروض</option>
                      {offers.map((o) => (
                        <option key={o.offerId} value={o.offerId}>{o.offerTitle}</option>
                      ))}
                    </select>

                    <select
                      value={filters.status}
                      onChange={(e) => setFilters((f) => ({ ...f, status: e.target.value, page: 1 }))}
                      style={{ padding: '7px 10px', borderRadius: 8, border: `1px solid ${THEME.border}`, fontSize: 12 }}
                    >
                      <option value="ALL">كل الحالات</option>
                      {Object.entries(RECIPIENT_STATUS_LABELS).map(([k, v]) => (
                        <option key={k} value={k}>{v.label}</option>
                      ))}
                    </select>

                    <input
                      type="date"
                      value={filters.dateFrom}
                      onChange={(e) => setFilters((f) => ({ ...f, dateFrom: e.target.value, page: 1 }))}
                      style={{ padding: '6px 10px', borderRadius: 8, border: `1px solid ${THEME.border}`, fontSize: 12 }}
                    />
                    <input
                      type="date"
                      value={filters.dateTo}
                      onChange={(e) => setFilters((f) => ({ ...f, dateTo: e.target.value, page: 1 }))}
                      style={{ padding: '6px 10px', borderRadius: 8, border: `1px solid ${THEME.border}`, fontSize: 12 }}
                    />
                  </div>

                  <div style={{ overflowX: 'auto' }}>
                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
                      <thead>
                        <tr style={{ background: THEME.bgLight, textAlign: 'right' }}>
                          {['العميل', 'المناطق', 'العروض المطابقة', 'الحالة', 'المحاولات', 'آخر محاولة', 'تأكيد الجهاز', 'الفتح', 'السبب'].map((h) => (
                            <th key={h} style={{ padding: '9px 8px', borderBottom: `1px solid ${THEME.border}` }}>{h}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {(recipients.items || []).map((r) => {
                          const st = RECIPIENT_STATUS_LABELS[r.status] || { label: r.status, color: '#6b7280', bg: '#f3f4f6' };
                          const matched = Array.isArray(r.matchedItems) ? r.matchedItems : [];
                          const uniqueAreas = [...new Set(matched.map((m) => m.areaName).filter(Boolean))];
                          const uniqueOffers = [...new Set(matched.map((m) => m.offerTitle).filter(Boolean))];
                          return (
                            <tr key={r.id || r.recipientId} style={{ borderBottom: `1px solid ${THEME.borderLight}` }}>
                              <td style={{ padding: '9px 8px', fontFamily: 'monospace' }}>{r.customerPhone || r.customerId}</td>
                              <td style={{ padding: '9px 8px' }}>{uniqueAreas.join('، ') || '—'}</td>
                              <td style={{ padding: '9px 8px' }}>{uniqueOffers.slice(0, 3).join('، ') || '—'}</td>
                              <td style={{ padding: '9px 8px' }}>
                                <span style={{ background: st.bg, color: st.color, padding: '2px 8px', borderRadius: 12, fontWeight: 700 }}>{st.label}</span>
                              </td>
                              <td style={{ padding: '9px 8px' }}>{r.attemptCount ?? 0}</td>
                              <td style={{ padding: '9px 8px' }}>{r.lastAttemptAt ? new Date(r.lastAttemptAt).toLocaleString('ar-EG') : '—'}</td>
                              <td style={{ padding: '9px 8px' }}>{r.deliveredAt ? new Date(r.deliveredAt).toLocaleString('ar-EG') : '—'}</td>
                              <td style={{ padding: '9px 8px' }}>{r.openedAt ? new Date(r.openedAt).toLocaleString('ar-EG') : '—'}</td>
                              <td style={{ padding: '9px 8px', color: THEME.danger }}>{r.lastErrorCode || r.reasonCode || '—'}</td>
                            </tr>
                          );
                        })}
                        {(recipients.items || []).length === 0 && (
                          <tr>
                            <td colSpan={9} style={{ padding: 24, textAlign: 'center', color: THEME.textMuted }}>لا توجد سجلات مطابقة للفلتر الحالي.</td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>

                  {/* Pagination */}
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 12.5 }}>
                    <span style={{ color: THEME.textMuted }}>
                      صفحة {recipients.page} من {totalPages} (الإجمالي: {recipients.total})
                    </span>
                    <div style={{ display: 'flex', gap: 8 }}>
                      <button
                        type="button"
                        disabled={filters.page <= 1}
                        onClick={() => setFilters((f) => ({ ...f, page: Math.max(1, f.page - 1) }))}
                        style={{ padding: '6px 12px', borderRadius: 8, border: `1px solid ${THEME.border}`, background: '#fff', cursor: 'pointer' }}
                      >
                        السابق
                      </button>
                      <button
                        type="button"
                        disabled={filters.page >= totalPages}
                        onClick={() => setFilters((f) => ({ ...f, page: Math.min(totalPages, f.page + 1) }))}
                        style={{ padding: '6px 12px', borderRadius: 8, border: `1px solid ${THEME.border}`, background: '#fff', cursor: 'pointer' }}
                      >
                        التالي
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
