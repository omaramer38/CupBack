import { useEffect, useState } from 'react';
import {
  previewAutoAreaCampaign,
  createAutoAreaCampaign,
  getAutoAreaRecurringSchedule,
  updateAutoAreaRecurringSchedule,
} from '../utils/api.js';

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

export default function AutoAreaCampaignPanel({ policy, onToggleMarketingEnabled, onCreated, onNotify, onError }) {
  const [form, setForm] = useState({
    title: 'عروض جديدة في منطقتك المفضلة ☕',
    body: 'اكتشف أحدث عروض الكافيهات المتاحة الآن في مناطقك المختارة.',
    titleEn: 'New offers in your preferred area',
    bodyEn: 'Check out the latest cafe offers available in your selected areas.',
    maxOffersPerArea: 6,
    maxOffersPerCafePerArea: 2,
    scheduledAt: '',
    expiresAt: '',
    launchNow: true,
  });
  const [previewLoading, setPreviewLoading] = useState(false);
  const [creating, setCreating] = useState(false);
  const [togglingPolicy, setTogglingPolicy] = useState(false);
  const [preview, setPreview] = useState(null);
  const [expandedAreaId, setExpandedAreaId] = useState(null);

  const [recurring, setRecurring] = useState({
    enabled: false,
    dayOfWeek: 4,
    hour: 16,
    maxOffersPerArea: 6,
    maxOffersPerCafePerArea: 2,
    title: 'عروض نهاية الأسبوع في مناطقك المفضلة ☕',
    body: 'اكتشف أحدث عروض الكافيهات المتاحة الآن في مناطقك المختارة.',
    lastRunCairoDate: null,
  });
  const [savingRecurring, setSavingRecurring] = useState(false);

  useEffect(() => {
    let active = true;
    getAutoAreaRecurringSchedule()
      .then((res) => {
        if (!active || !res?.data) return;
        setRecurring((prev) => ({ ...prev, ...res.data }));
      })
      .catch(() => {});
    return () => { active = false; };
  }, []);

  async function handleSaveRecurring() {
    setSavingRecurring(true);
    try {
      const res = await updateAutoAreaRecurringSchedule(recurring);
      if (res?.data) setRecurring((prev) => ({ ...prev, ...res.data }));
      onNotify?.(
        recurring.enabled
          ? 'تم تفعيل وحفظ الجدولة المتكررة التلقائية بنجاح.'
          : 'تم حفظ إيقاف الجدولة المتكررة.',
      );
    } catch (err) {
      onError?.(err.message || 'تعذر حفظ الجدولة المتكررة.');
    } finally {
      setSavingRecurring(false);
    }
  }

  async function handlePreview() {
    setPreviewLoading(true);
    try {
      const res = await previewAutoAreaCampaign({
        maxOffersPerArea: Number(form.maxOffersPerArea) || 6,
        maxOffersPerCafePerArea: Number(form.maxOffersPerCafePerArea) || 2,
      });
      setPreview(res?.data || null);
      if (res?.data?.areas?.length > 0) {
        setExpandedAreaId(res.data.areas[0].areaId);
      }
    } catch (err) {
      onError?.(err.message || 'تعذر معاينة المناطق والعروض المؤهلة.');
    } finally {
      setPreviewLoading(false);
    }
  }

  async function handleCreate(launchNowFlag) {
    if (!form.title.trim() || !form.body.trim()) {
      onError?.('يرجى إدخال عنوان ونص الإشعار.');
      return;
    }
    setCreating(true);
    try {
      const idempotencyKey = `auto-area-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const payload = {
        title: form.title.trim(),
        body: form.body.trim(),
        titleEn: form.titleEn.trim() || null,
        bodyEn: form.bodyEn.trim() || null,
        maxOffersPerArea: Number(form.maxOffersPerArea) || 6,
        maxOffersPerCafePerArea: Number(form.maxOffersPerCafePerArea) || 2,
        scheduledAt: form.scheduledAt ? new Date(form.scheduledAt).toISOString() : null,
        expiresAt: form.expiresAt ? new Date(form.expiresAt).toISOString() : null,
        launchNow: Boolean(launchNowFlag),
        idempotencyKey,
      };
      const res = await createAutoAreaCampaign(payload);
      onNotify?.(
        launchNowFlag
          ? `تم إنشاء وإطلاق حملة المناطق المفضلة (${res?.data?.recipientCount ?? 0} عميل مستهدف).`
          : `تم حفظ مسودة حملة المناطق المفضلة (${res?.data?.recipientCount ?? 0} عميل مرشح).`,
      );
      onCreated?.(res?.data);
    } catch (err) {
      onError?.(err.message || 'تعذر إنشاء حملة المناطق المفضلة.');
    } finally {
      setCreating(false);
    }
  }

  return (
    <div style={{ display: 'grid', gap: 18 }}>
      {/* Header Banner */}
      <div
        style={{
          background: `linear-gradient(135deg, ${THEME.accentLight}, #fff)`,
          border: `1px solid ${THEME.border}`,
          borderRadius: 16,
          padding: 20,
          display: 'grid',
          gap: 8,
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
          <div>
            <h2 style={{ margin: 0, fontSize: 18, fontWeight: 900, color: THEME.textDark }}>
              📍 حملة المناطق المفضلة التلقائية (Automatic Preferred-Area Offers)
            </h2>
            <p style={{ margin: '6px 0 0', fontSize: 13, color: THEME.textMuted, lineHeight: 1.6 }}>
              يتم اكتشاف المناطق النشطة والعروض الفعالة في كل منطقة تلقائياً عبر خوارزمية توزيع عادل (Round-Robin) بين الكافيهات،
              واستهداف العملاء الذين اختاروا تلك المناطق ولديهم موافقة تسويقية سارية، مع إشعار واحد فقط لكل عميل بدون أي اختيار يدوي للكافيهات أو العملاء.
            </p>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            {policy && onToggleMarketingEnabled && (
              <button
                type="button"
                disabled={togglingPolicy}
                onClick={async () => {
                  setTogglingPolicy(true);
                  await onToggleMarketingEnabled(!policy.enabled);
                  setTogglingPolicy(false);
                }}
                style={{
                  border: 0,
                  background: policy.enabled ? THEME.success : THEME.danger,
                  color: '#fff',
                  padding: '8px 14px',
                  borderRadius: 20,
                  fontSize: 12,
                  fontWeight: 800,
                  cursor: 'pointer',
                }}
              >
                {policy.enabled ? '🟢 الإرسال مفعّل (اضغط للإيقاف)' : '🔴 الإرسال متوقف (اضغط للتفعيل)'}
              </button>
            )}
            <span
              style={{
                background: THEME.infoBg,
                color: THEME.info,
                padding: '6px 12px',
                borderRadius: 20,
                fontSize: 12,
                fontWeight: 800,
                border: `1px solid ${THEME.info}33`,
              }}
            >
              اكتشاف تلقائي 100% — بدون تحديد يدوي
            </span>
          </div>
        </div>
      </div>

      {/* Configuration Form */}
      <div
        style={{
          background: THEME.cardBg,
          border: `1px solid ${THEME.border}`,
          borderRadius: 16,
          padding: 20,
          display: 'grid',
          gap: 16,
        }}
      >
        <h3 style={{ margin: 0, fontSize: 15, fontWeight: 800, color: THEME.textDark }}>
          1. إعدادات قالب الإشعار وضوابط الاختيار التلقائي
        </h3>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 14 }}>
          <label style={{ display: 'grid', gap: 6, fontSize: 12.5, fontWeight: 700, color: THEME.textDark }}>
            عنوان الإشعار (عربي) *
            <input
              type="text"
              value={form.title}
              onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
              style={{ padding: '10px 12px', borderRadius: 10, border: `1px solid ${THEME.border}`, fontSize: 13 }}
            />
          </label>
          <label style={{ display: 'grid', gap: 6, fontSize: 12.5, fontWeight: 700, color: THEME.textDark }}>
            عنوان الإشعار (English - اختياري)
            <input
              type="text"
              dir="ltr"
              value={form.titleEn}
              onChange={(e) => setForm((f) => ({ ...f, titleEn: e.target.value }))}
              style={{ padding: '10px 12px', borderRadius: 10, border: `1px solid ${THEME.border}`, fontSize: 13 }}
            />
          </label>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 14 }}>
          <label style={{ display: 'grid', gap: 6, fontSize: 12.5, fontWeight: 700, color: THEME.textDark }}>
            نص الإشعار (عربي) *
            <textarea
              rows={2}
              value={form.body}
              onChange={(e) => setForm((f) => ({ ...f, body: e.target.value }))}
              style={{ padding: '10px 12px', borderRadius: 10, border: `1px solid ${THEME.border}`, fontSize: 13, resize: 'vertical' }}
            />
          </label>
          <label style={{ display: 'grid', gap: 6, fontSize: 12.5, fontWeight: 700, color: THEME.textDark }}>
            نص الإشعار (English - اختياري)
            <textarea
              rows={2}
              dir="ltr"
              value={form.bodyEn}
              onChange={(e) => setForm((f) => ({ ...f, bodyEn: e.target.value }))}
              style={{ padding: '10px 12px', borderRadius: 10, border: `1px solid ${THEME.border}`, fontSize: 13, resize: 'vertical' }}
            />
          </label>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 14 }}>
          <label style={{ display: 'grid', gap: 6, fontSize: 12.5, fontWeight: 700, color: THEME.textDark }}>
            الحد الأقصى للعروض لكل منطقة
            <input
              type="number"
              min={1}
              max={20}
              value={form.maxOffersPerArea}
              onChange={(e) => setForm((f) => ({ ...f, maxOffersPerArea: e.target.value }))}
              style={{ padding: '10px 12px', borderRadius: 10, border: `1px solid ${THEME.border}`, fontSize: 13 }}
            />
          </label>
          <label style={{ display: 'grid', gap: 6, fontSize: 12.5, fontWeight: 700, color: THEME.textDark }}>
            الحد الأقصى لعروض الكافيه في المنطقة
            <input
              type="number"
              min={1}
              max={10}
              value={form.maxOffersPerCafePerArea}
              onChange={(e) => setForm((f) => ({ ...f, maxOffersPerCafePerArea: e.target.value }))}
              style={{ padding: '10px 12px', borderRadius: 10, border: `1px solid ${THEME.border}`, fontSize: 13 }}
            />
          </label>
          <label style={{ display: 'grid', gap: 6, fontSize: 12.5, fontWeight: 700, color: THEME.textDark }}>
            موعد الجدولة (اختياري)
            <input
              type="datetime-local"
              value={form.scheduledAt}
              onChange={(e) => setForm((f) => ({ ...f, scheduledAt: e.target.value }))}
              style={{ padding: '10px 12px', borderRadius: 10, border: `1px solid ${THEME.border}`, fontSize: 13 }}
            />
          </label>
          <label style={{ display: 'grid', gap: 6, fontSize: 12.5, fontWeight: 700, color: THEME.textDark }}>
            تاريخ انتهاء الصلاحية (اختياري)
            <input
              type="datetime-local"
              value={form.expiresAt}
              onChange={(e) => setForm((f) => ({ ...f, expiresAt: e.target.value }))}
              style={{ padding: '10px 12px', borderRadius: 10, border: `1px solid ${THEME.border}`, fontSize: 13 }}
            />
          </label>
        </div>

        {/* Action Buttons */}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, paddingTop: 6 }}>
          <button
            type="button"
            disabled={previewLoading || creating}
            onClick={handlePreview}
            style={{
              background: THEME.infoBg,
              color: THEME.info,
              border: `1px solid ${THEME.info}44`,
              borderRadius: 10,
              padding: '10px 18px',
              fontSize: 13,
              fontWeight: 800,
              cursor: 'pointer',
            }}
          >
            {previewLoading ? 'جارٍ فحص المناطق والعروض...' : '🔍 معاينة المناطق والعروض المؤهلة والجمهور'}
          </button>

          <button
            type="button"
            disabled={creating || previewLoading}
            onClick={() => handleCreate(false)}
            style={{
              background: '#fff',
              color: THEME.primary,
              border: `1px solid ${THEME.border}`,
              borderRadius: 10,
              padding: '10px 18px',
              fontSize: 13,
              fontWeight: 800,
              cursor: 'pointer',
            }}
          >
            💾 حفظ كمسودة
          </button>

          <button
            type="button"
            disabled={creating || previewLoading}
            onClick={() => handleCreate(true)}
            style={{
              background: THEME.accent,
              color: '#fff',
              border: 0,
              borderRadius: 10,
              padding: '10px 20px',
              fontSize: 13,
              fontWeight: 900,
              cursor: 'pointer',
            }}
          >
            {creating ? 'جارٍ الإنشاء والإطلاق...' : '🚀 إطلاق الحملة التلقائية الآن'}
          </button>
        </div>
      </div>

      {/* Preview Results */}
      {preview && (
        <div
          style={{
            background: THEME.cardBg,
            border: `1px solid ${THEME.border}`,
            borderRadius: 16,
            padding: 20,
            display: 'grid',
            gap: 16,
          }}
        >
          <h3 style={{ margin: 0, fontSize: 15, fontWeight: 800, color: THEME.textDark }}>
            2. نتيجة المعاينة قبل الإرسال
          </h3>

          {/* Summary KPIs */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(160px, 1fr))', gap: 12 }}>
            {[
              { label: 'المناطق المؤهلة', value: preview.summary?.targetedAreasCount ?? 0, color: THEME.info, bg: THEME.infoBg },
              { label: 'العروض المختارة تلقائياً', value: preview.summary?.selectedOffersCount ?? 0, color: THEME.accent, bg: THEME.accentLight },
              { label: 'الكافيهات المشاركة', value: preview.summary?.eligibleCafesCount ?? 0, color: THEME.primary, bg: THEME.bgLight },
              { label: 'العملاء المستهدفون (فريد)', value: preview.summary?.eligibleCustomersCount ?? 0, color: THEME.success, bg: THEME.successBg },
              { label: 'المستبعدون / المؤجلون', value: preview.summary?.excludedCustomersCount ?? 0, color: THEME.warning, bg: THEME.warningBg },
            ].map((kpi) => (
              <div key={kpi.label} style={{ background: kpi.bg, borderRadius: 12, padding: 12, border: `1px solid ${THEME.borderLight}` }}>
                <div style={{ fontSize: 11.5, color: THEME.textMuted, fontWeight: 700 }}>{kpi.label}</div>
                <div style={{ fontSize: 22, fontWeight: 900, color: kpi.color, marginTop: 4 }}>{kpi.value}</div>
              </div>
            ))}
          </div>

          {preview.summary?.skippedReasons && Object.keys(preview.summary.skippedReasons).length > 0 && (
            <div style={{ background: THEME.warningBg, border: `1px solid ${THEME.warning}33`, borderRadius: 10, padding: 12, fontSize: 12 }}>
              <b>أسباب الاستبعاد:</b>{' '}
              {Object.entries(preview.summary.skippedReasons).map(([code, cnt]) => (
                <span key={code} style={{ marginInlineEnd: 12 }}>
                  <code>{code}</code>: <b>{cnt}</b>
                </span>
              ))}
            </div>
          )}

          {/* Area-by-Area Breakdown */}
          {(!preview.areas || preview.areas.length === 0) ? (
            <div style={{ padding: 20, textAlign: 'center', color: THEME.textMuted, background: THEME.bgLight, borderRadius: 12 }}>
              لا توجد مناطق مؤهلة حالياً (تأكد من وجود مناطق نشطة بها كافيهات فعالة وعروض نشطة).
            </div>
          ) : (
            <div style={{ display: 'grid', gap: 10 }}>
              {preview.areas.map((area) => {
                const isOpen = expandedAreaId === area.areaId;
                return (
                  <div key={area.areaId} style={{ border: `1px solid ${THEME.border}`, borderRadius: 12, overflow: 'hidden' }}>
                    <button
                      type="button"
                      onClick={() => setExpandedAreaId(isOpen ? null : area.areaId)}
                      style={{
                        width: '100%',
                        border: 0,
                        background: THEME.bgLight,
                        padding: '12px 16px',
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        cursor: 'pointer',
                        textAlign: 'right',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                        <span style={{ fontWeight: 900, fontSize: 14, color: THEME.textDark }}>
                          📍 {area.areaNameAr} {area.cityNameAr ? `(${area.cityNameAr})` : ''}
                        </span>
                        <span style={{ fontSize: 12, color: THEME.accent, fontWeight: 800 }}>
                          {area.selectedOffersCount ?? area.offers?.length ?? 0} عروض مختارة
                        </span>
                        <span style={{ fontSize: 12, color: THEME.success, fontWeight: 800 }}>
                          {area.eligibleCustomersCount ?? 0} عميل مستهدف
                        </span>
                      </div>
                      <span style={{ fontSize: 12, color: THEME.textMuted }}>{isOpen ? '▲ إخفاء' : '▼ تفاصيل العروض'}</span>
                    </button>

                    {isOpen && (
                      <div style={{ padding: 14, background: '#fff', display: 'grid', gap: 8 }}>
                        {(area.offers || []).map((offer, idx) => (
                          <div
                            key={offer.offerId}
                            style={{
                              display: 'flex',
                              justifyContent: 'space-between',
                              alignItems: 'center',
                              flexWrap: 'wrap',
                              gap: 8,
                              padding: '8px 12px',
                              borderRadius: 8,
                              background: THEME.bgLight,
                              fontSize: 12.5,
                            }}
                          >
                            <div>
                              <b>#{idx + 1} {offer.title}</b> — <span style={{ color: THEME.primary }}>☕ {offer.cafeName}</span>
                              {offer.code && (
                                <span style={{ marginInlineStart: 8, background: '#fff', padding: '2px 6px', borderRadius: 4, border: `1px solid ${THEME.border}`, fontFamily: 'monospace' }}>
                                  {offer.code}
                                </span>
                              )}
                            </div>
                            <div style={{ color: THEME.textMuted, fontSize: 12 }}>
                              {offer.discountType === 'percentage' ? `خصم ${offer.discountValue}%` : offer.discountType === 'fixed' ? `خصم ${offer.discountValue} ج.م` : offer.discountType}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Recurring Schedule Card */}
      <div
        style={{
          background: THEME.cardBg,
          border: `1px solid ${THEME.border}`,
          borderRadius: 16,
          padding: 20,
          display: 'grid',
          gap: 14,
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
          <div>
            <h3 style={{ margin: 0, fontSize: 15, fontWeight: 800, color: THEME.textDark }}>
              🔁 الجدولة المتكررة التلقائية (Recurring Auto-Campaign)
            </h3>
            <p style={{ margin: '4px 0 0', fontSize: 12, color: THEME.textMuted }}>
              شغّل حملة عروض المناطق أوتوماتيكياً في يوم وساعة محددة بتوقيت القاهرة بدون تدخل يدوي.
            </p>
          </div>
          <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, fontWeight: 800, cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={Boolean(recurring.enabled)}
              onChange={(e) => setRecurring((r) => ({ ...r, enabled: e.target.checked }))}
            />
            {recurring.enabled ? 'مفعّلة' : 'معطّلة'}
          </label>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 12 }}>
          <label style={{ display: 'grid', gap: 6, fontSize: 12, fontWeight: 700 }}>
            التكرار
            <select
              value={String(recurring.dayOfWeek)}
              onChange={(e) => setRecurring((r) => ({ ...r, dayOfWeek: e.target.value === 'daily' ? 'daily' : Number(e.target.value) }))}
              style={{ padding: '9px 10px', borderRadius: 10, border: `1px solid ${THEME.border}`, fontSize: 12.5 }}
            >
              <option value="daily">يومياً</option>
              <option value="6">كل سبت</option>
              <option value="0">كل أحد</option>
              <option value="1">كل إثنين</option>
              <option value="2">كل ثلاثاء</option>
              <option value="3">كل أربعاء</option>
              <option value="4">كل خميس</option>
              <option value="5">كل جمعة</option>
            </select>
          </label>
          <label style={{ display: 'grid', gap: 6, fontSize: 12, fontWeight: 700 }}>
            الساعة (بتوقيت القاهرة)
            <select
              value={Number(recurring.hour)}
              onChange={(e) => setRecurring((r) => ({ ...r, hour: Number(e.target.value) }))}
              style={{ padding: '9px 10px', borderRadius: 10, border: `1px solid ${THEME.border}`, fontSize: 12.5 }}
            >
              {Array.from({ length: 24 }, (_, h) => (
                <option key={h} value={h}>{String(h).padStart(2, '0')}:00</option>
              ))}
            </select>
          </label>
          <label style={{ display: 'grid', gap: 6, fontSize: 12, fontWeight: 700 }}>
            عنوان الإشعار التلقائي
            <input
              type="text"
              value={recurring.title}
              onChange={(e) => setRecurring((r) => ({ ...r, title: e.target.value }))}
              style={{ padding: '9px 10px', borderRadius: 10, border: `1px solid ${THEME.border}`, fontSize: 12.5 }}
            />
          </label>
          <label style={{ display: 'grid', gap: 6, fontSize: 12, fontWeight: 700 }}>
            نص الإشعار التلقائي
            <input
              type="text"
              value={recurring.body}
              onChange={(e) => setRecurring((r) => ({ ...r, body: e.target.value }))}
              style={{ padding: '9px 10px', borderRadius: 10, border: `1px solid ${THEME.border}`, fontSize: 12.5 }}
            />
          </label>
        </div>

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
          <span style={{ fontSize: 12, color: THEME.textMuted }}>
            {recurring.lastRunCairoDate ? `آخر تشغيل تلقائي: ${recurring.lastRunCairoDate}` : 'لم يتم التشغيل التلقائي بعد'}
          </span>
          <button
            type="button"
            disabled={savingRecurring}
            onClick={handleSaveRecurring}
            style={{
              border: 0,
              background: THEME.primary,
              color: '#fff',
              borderRadius: 10,
              padding: '9px 18px',
              fontSize: 12.5,
              fontWeight: 800,
              cursor: 'pointer',
            }}
          >
            {savingRecurring ? 'جارٍ الحفظ...' : '💾 حفظ الجدولة المتكررة'}
          </button>
        </div>
      </div>
    </div>
  );
}
