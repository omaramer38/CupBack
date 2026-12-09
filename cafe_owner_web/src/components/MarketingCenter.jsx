import { useEffect, useState, useMemo } from 'react';
import {
  getMarketingCafes,
  getMarketingCampaigns,
  getMarketingPolicy,
  createMarketingCampaign,
  updateMarketingCampaign,
  deleteMarketingCampaign,
  previewMarketingAudience,
  previewMarketingCohortPlan,
  saveMarketingCohortPlan,
  approveMarketingCampaign,
  approveAutoAreaCampaign,
  setMarketingCampaignAction,
  updateMarketingCafeLocation,
  updateMarketingPolicy,
  getMarketingCafeOffers,
  getMarketingCafeMedia,
  uploadMarketingImage,
  getMarketingTelemetry,
  getMarketingCampaignRecipients,
  estimateMarketingAudience,
  sendMarketingTestPush,
} from '../utils/api.js';
import AutoAreaCampaignPanel from './AutoAreaCampaignPanel.jsx';
import CampaignAnalyticsModal from './CampaignAnalyticsModal.jsx';

// Visual Design Tokens matching PlatformAdminDashboard
const THEME = {
  primary: '#6d4c41',
  primaryHover: '#533830',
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

const STATUS_MAP = {
  draft: { label: 'مسودة', color: '#6b7280', bg: '#f3f4f6' },
  audience_preview: { label: 'معاينة الجمهور', color: '#2563eb', bg: '#eff6ff' },
  cohort_plan_proposed: { label: 'خطة مقترحة', color: '#d97706', bg: '#fffbeb' },
  scheduled: { label: 'مجدولة', color: '#0891b2', bg: '#ecfeff' },
  running: { label: 'نشطة الآن', color: '#16a34a', bg: '#edfbf2' },
  paused: { label: 'موقوفة مؤقتاً', color: '#ea580c', bg: '#fff7ed' },
  completed: { label: 'مكتملة', color: '#059669', bg: '#ecfdf5' },
  cancelled: { label: 'ملغاة', color: '#dc2626', bg: '#fef2f2' },
  expired: { label: 'منتهية', color: '#9ca3af', bg: '#f9fafb' },
  // Recipient statuses
  proposed: { label: 'مقترح', color: '#d97706', bg: '#fffbeb' },
  queued: { label: 'في الانتظار', color: '#0891b2', bg: '#ecfeff' },
  deferred: { label: 'مؤجل (سياسة التهدئة)', color: '#8b5cf6', bg: '#f5f3ff' },
  reserved: { label: 'محجوز للإرسال', color: '#2563eb', bg: '#eff6ff' },
  sending: { label: 'جارٍ الإرسال', color: '#2563eb', bg: '#eff6ff' },
  accepted: { label: 'تم التسليم لـ FCM', color: '#16a34a', bg: '#edfbf2' },
  rejected: { label: 'مرفوض (جهاز غير صالح)', color: '#dc2626', bg: '#fef2f2' },
  skipped: { label: 'تم تخطيه', color: '#6b7280', bg: '#f3f4f6' },
  unknown: { label: 'حالة غير مؤكدة', color: '#d97706', bg: '#fffbeb' },
};

function toLocalDateTimeInputValue(value) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

async function compressImageForPush(file, maxWidth = 1024, quality = 0.82) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('تعذر قراءة ملف الصورة.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => resolve(reader.result); // Fallback to original if browser can't decode
      img.onload = () => {
        const scale = img.width > maxWidth ? maxWidth / img.width : 1;
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) return resolve(reader.result);
        ctx.drawImage(img, 0, 0, w, h);
        const webp = canvas.toDataURL('image/webp', quality);
        if (webp.startsWith('data:image/webp')) return resolve(webp);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

const REASON_LABELS = {
  ELIGIBLE: { label: 'مؤهلون للإرسال', color: THEME.success, desc: 'حسابات نشطة وافقت على التسويق ولديهم أجهزة متاحة وتجاوزوا فترات التهدئة.' },
  EXCLUDED_NO_MARKETING_CONSENT: { label: 'بانتظار موافقة العميل', color: THEME.textMuted, desc: 'العميل لم يفعل خيار استلام الإشعارات التسويقية من حسابه.' },
  EXCLUDED_INVALID_DEVICE: { label: 'لا يوجد جهاز مسجل للـ Push', color: '#f59e0b', desc: 'العميل ليس لديه جهاز موبايل مفعل حالياً لاستقبال رسائل FCM.' },
  EXCLUDED_DAILY_LIMIT: { label: 'استهلك الكوتة اليومية', color: '#ef4444', desc: 'تجاوز الحد الأقصى للإشعارات اليومية بتوقيت القاهرة.' },
  EXCLUDED_MINIMUM_GAP: { label: 'في فترة الفاصل الزمني', color: '#8b5cf6', desc: 'تلقى إشعاراً مؤخراً ولم تنته ساعات الفاصل الأدنى بعد.' },
  EXCLUDED_CAFE_COOLDOWN: { label: 'في فترة تهدئة الكافيه', color: '#ec4899', desc: 'تلقى إشعاراً من هذا الكافيه نفسه خلال فترة التهدئة المحددة.' },
};

function formatCooldownHours(hours) {
  const h = Number(hours) || 24;
  if (h >= 24 && h % 24 === 0) {
    const days = Math.round(h / 24);
    if (days === 1) return 'يوم واحد (24 ساعة)';
    if (days === 2) return 'يومان (48 ساعة)';
    if (days >= 3 && days <= 10) return `${days} أيام (${h} ساعة)`;
    return `${days} يوماً (${h} ساعة)`;
  }
  return `${h} ساعة`;
}

export default function MarketingCenter() {
  const [activeTab, setActiveTab] = useState('hub'); // 'hub', 'create', 'cohort', 'telemetry', 'policy'
  const [busy, setBusy] = useState(true);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');

  // Core Data
  const [policy, setPolicy] = useState(null);
  const [cafes, setCafes] = useState([]);
  const [campaigns, setCampaigns] = useState([]);
  const [campaignsTotalCount, setCampaignsTotalCount] = useState(0);
  const [campaignPage, setCampaignPage] = useState(1);
  const [telemetry, setTelemetry] = useState(null);
  const [loadingTelemetry, setLoadingTelemetry] = useState(false);

  // Filters for Campaigns Hub
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [cafeFilter, setCafeFilter] = useState('ALL');

  // Campaign Form State
  const [editingCampaignId, setEditingCampaignId] = useState(null);
  const [availableOffers, setAvailableOffers] = useState([]);
  const [loadingOffers, setLoadingOffers] = useState(false);
  const [cafeMediaAssets, setCafeMediaAssets] = useState([]);
  const [loadingMedia, setLoadingMedia] = useState(false);
  const [uploadingImage, setUploadingImage] = useState(false);
  const [imageInputMode, setImageInputMode] = useState('cafe_assets'); // 'cafe_assets' | 'upload' | 'url'
  const [campaignForm, setCampaignForm] = useState({
    cafeId: '',
    offerId: '',
    title: '',
    body: '',
    titleEn: '',
    bodyEn: '',
    imageUrl: '',
    imageDisplayMode: 'both', // 'thumbnail' | 'banner' | 'both'
    scheduledAt: '',
    expiresAt: '',
    priority: 100,
    audience: {
      type: 'consented_push_users',
      cafeRelation: 'all',
      inactiveDays: '',
      minOrdersCount: '',
      platform: 'all',
      registeredWithinDays: '',
    },
  });
  const [estimatedAudienceCount, setEstimatedAudienceCount] = useState(null);
  const [estimatingAudience, setEstimatingAudience] = useState(false);
  const [testPhone, setTestPhone] = useState('');
  const [sendingTestPush, setSendingTestPush] = useState(false);
  const [telemetryStatusFilter, setTelemetryStatusFilter] = useState('ALL');

  // Simulator Preview Device Type
  const [simPlatform, setSimPlatform] = useState('ios'); // 'ios' | 'android'
  const [simLang, setSimLang] = useState('ar');

  // Cohort Planning State
  const [selectedCampaignIds, setSelectedCampaignIds] = useState([]);
  const [cairoDate, setCairoDate] = useState(new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' }));
  const [planResult, setPlanResult] = useState(null);
  const [confirmTruncatedPlan, setConfirmTruncatedPlan] = useState(false);

  // Audience Preview Modal State
  const [audienceModalCampaign, setAudienceModalCampaign] = useState(null);
  const [analyticsModalCampaign, setAnalyticsModalCampaign] = useState(null);
  const [audienceBreakdown, setAudienceBreakdown] = useState(null);
  const [campaignRecipientsList, setCampaignRecipientsList] = useState([]);
  const [recipientsTotal, setRecipientsTotal] = useState(0);
  const [recipientsPage, setRecipientsPage] = useState(1);
  const [recipientsStatusFilter, setRecipientsStatusFilter] = useState('ALL');
  const [audienceModalTab, setAudienceModalTab] = useState('recipients'); // 'recipients' | 'reasons'
  const [loadingAudience, setLoadingAudience] = useState(false);

  // Cafe Coordinates State
  const [cafeSearch, setCafeSearch] = useState('');
  const [cafeDrafts, setCafeDrafts] = useState({});

  // Flash Notifications
  function notify(msg) {
    setNotice(msg);
    setTimeout(() => setNotice(''), 5000);
  }

  function notifyError(msg) {
    setError(msg);
    setTimeout(() => setError(''), 7000);
  }

  // Load All Marketing Data (lazy-loads telemetry, offers, and media only when their tabs open)
  async function loadData(pageOverride = campaignPage) {
    setBusy(true);
    setError('');
    try {
      const safePage = Math.max(1, Number(pageOverride) || 1);
      const [policyRes, cafesRes, campaignsRes] = await Promise.all([
        getMarketingPolicy().catch(() => ({ data: null })),
        getMarketingCafes().catch(() => ({ data: [] })),
        getMarketingCampaigns({ limit: 20, offset: (safePage - 1) * 20 }).catch(() => ({ data: [] })),
      ]);

      setPolicy(policyRes?.data || null);
      setCafes(cafesRes?.data || []);
      const campRows = campaignsRes?.data || [];
      setCampaigns(campRows);
      setCampaignsTotalCount(campRows[0]?._totalCount ?? campRows.length);

      // Initialize drafts for cafe locations
      const drafts = {};
      (cafesRes?.data || []).forEach((c) => {
        drafts[c.cafeId] = {
          latitude: c.latitude ?? '',
          longitude: c.longitude ?? '',
          nearbyRadiusMeters: c.nearbyRadiusMeters ?? '',
        };
      });
      setCafeDrafts(drafts);

      // Pre-select first cafe without fetching offers/media until Create Studio opens
      if (!campaignForm.cafeId && cafesRes?.data?.length) {
        const firstCafeId = cafesRes.data[0].cafeId;
        setCampaignForm((prev) => ({ ...prev, cafeId: firstCafeId }));
      }
      if (activeTab === 'telemetry') {
        fetchTelemetry();
      }
    } catch (err) {
      notifyError(err.message || 'تعذر تحميل بيانات التسويق.');
    } finally {
      setBusy(false);
    }
  }

  async function fetchTelemetry() {
    setLoadingTelemetry(true);
    try {
      const res = await getMarketingTelemetry();
      setTelemetry(res?.data || null);
    } catch {
      // Keep previous telemetry on transient error
    } finally {
      setLoadingTelemetry(false);
    }
  }

  useEffect(() => {
    loadData(campaignPage);
  }, [campaignPage]);

  useEffect(() => {
    if (activeTab === 'telemetry' && !telemetry && !loadingTelemetry) {
      fetchTelemetry();
    }
  }, [activeTab]);

  useEffect(() => {
    if (activeTab === 'create' && campaignForm.cafeId && !availableOffers.length && !mediaAssets.length) {
      fetchOffersForCafe(campaignForm.cafeId);
      fetchMediaForCafe(campaignForm.cafeId);
    }
  }, [activeTab, campaignForm.cafeId]);

  // Fetch offers whenever the selected cafe in form changes
  async function fetchOffersForCafe(cafeId) {
    if (!cafeId) {
      setAvailableOffers([]);
      return;
    }
    setLoadingOffers(true);
    try {
      const res = await getMarketingCafeOffers(cafeId);
      setAvailableOffers(res?.data || []);
    } catch {
      setAvailableOffers([]);
    } finally {
      setLoadingOffers(false);
    }
  }

  // Fetch cafe media assets (logo, cover, gallery, products)
  async function fetchMediaForCafe(cafeId) {
    if (!cafeId) {
      setCafeMediaAssets([]);
      return;
    }
    setLoadingMedia(true);
    try {
      const res = await getMarketingCafeMedia(cafeId);
      setCafeMediaAssets(res?.data || []);
    } catch {
      setCafeMediaAssets([]);
    } finally {
      setLoadingMedia(false);
    }
  }

  function handleCafeChange(newCafeId) {
    setCampaignForm((prev) => ({ ...prev, cafeId: newCafeId, offerId: '', imageUrl: '' }));
    fetchOffersForCafe(newCafeId);
    fetchMediaForCafe(newCafeId);
  }

  function buildCleanAudiencePayload(aud = campaignForm.audience) {
    const clean = { type: 'consented_push_users' };
    if (aud?.cafeRelation && aud.cafeRelation !== 'all') clean.cafeRelation = aud.cafeRelation;
    if (aud?.platform && aud.platform !== 'all') clean.platform = aud.platform;
    if (aud?.inactiveDays) clean.inactiveDays = Number(aud.inactiveDays);
    if (aud?.minOrdersCount) clean.minOrdersCount = Number(aud.minOrdersCount);
    if (aud?.registeredWithinDays) clean.registeredWithinDays = Number(aud.registeredWithinDays);
    return clean;
  }

  useEffect(() => {
    if (activeTab !== 'create' || !campaignForm.cafeId) {
      setEstimatedAudienceCount(null);
      return;
    }
    let cancelled = false;
    setEstimatingAudience(true);
    const timer = setTimeout(async () => {
      try {
        const res = await estimateMarketingAudience({
          cafeId: campaignForm.cafeId,
          audience: buildCleanAudiencePayload(campaignForm.audience),
        });
        if (!cancelled) setEstimatedAudienceCount(res?.data?.eligibleCount ?? null);
      } catch {
        if (!cancelled) setEstimatedAudienceCount(null);
      } finally {
        if (!cancelled) setEstimatingAudience(false);
      }
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [activeTab, campaignForm.cafeId, campaignForm.audience]);

  // Handle direct file upload from user device (compressed client-side first)
  async function handleImageFileUpload(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      notifyError('يرجى اختيار ملف صورة صالح (PNG, JPEG, WebP).');
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      notifyError('حجم الصورة كبير جداً. الحد الأقصى المسموح به 10 ميجابايت قبل الضغط.');
      return;
    }

    setUploadingImage(true);
    try {
      const dataUrl = await compressImageForPush(file, 1024, 0.82);
      const res = await uploadMarketingImage({ dataUrl, filename: file.name });
      if (res?.data?.url) {
        setCampaignForm((prev) => ({ ...prev, imageUrl: res.data.url }));
        const kb = res.data.sizeBytes ? Math.round(res.data.sizeBytes / 1024) : null;
        notify(`تم ضغط ورفع الصورة بنجاح${kb ? ` (${kb} KB)` : ''}! 🎉`);
      } else {
        throw new Error(res?.error || 'فشل رفع الصورة');
      }
    } catch (err) {
      notifyError(err.message || 'تعذر رفع الصورة.');
    } finally {
      setUploadingImage(false);
    }
  }

  // Filtered campaigns
  const filteredCampaigns = useMemo(() => {
    return campaigns.filter((camp) => {
      if (statusFilter !== 'ALL' && camp.status !== statusFilter) return false;
      if (cafeFilter !== 'ALL' && camp.cafeId !== cafeFilter) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.trim().toLowerCase();
        const inTitle = (camp.title || '').toLowerCase().includes(q);
        const inTitleEn = (camp.titleEn || '').toLowerCase().includes(q);
        const inBody = (camp.body || '').toLowerCase().includes(q);
        const inCafe = (camp.cafeName || camp.cafeId || '').toLowerCase().includes(q);
        if (!inTitle && !inTitleEn && !inBody && !inCafe) return false;
      }
      return true;
    });
  }, [campaigns, statusFilter, cafeFilter, searchQuery]);

  // Campaign Form Actions
  function resetCampaignForm() {
    setEditingCampaignId(null);
    setCampaignForm({
      cafeId: cafes[0]?.cafeId || '',
      offerId: '',
      title: '',
      body: '',
      titleEn: '',
      bodyEn: '',
      imageUrl: '',
      imageDisplayMode: 'both',
      scheduledAt: '',
      expiresAt: '',
      priority: 100,
      audience: {
        type: 'consented_push_users',
        cafeRelation: 'all',
        inactiveDays: '',
        minOrdersCount: '',
        platform: 'all',
        registeredWithinDays: '',
      },
    });
    setCafeMediaAssets([]);
    if (cafes[0]?.cafeId) {
      fetchOffersForCafe(cafes[0].cafeId);
      fetchMediaForCafe(cafes[0].cafeId);
    }
  }

  function startEditCampaign(camp) {
    setEditingCampaignId(camp.id);
    const aud = camp.audience || {};
    setCampaignForm({
      cafeId: camp.cafeId || '',
      offerId: camp.offerId || '',
      title: camp.title || '',
      body: camp.body || '',
      titleEn: camp.titleEn || '',
      bodyEn: camp.bodyEn || '',
      imageUrl: camp.imageUrl || '',
      imageDisplayMode: camp.imageDisplayMode || 'both',
      scheduledAt: toLocalDateTimeInputValue(camp.scheduledAt),
      expiresAt: toLocalDateTimeInputValue(camp.expiresAt),
      priority: camp.priority || 100,
      audience: {
        type: 'consented_push_users',
        cafeRelation: aud.cafeRelation || 'all',
        inactiveDays: aud.inactiveDays ? String(aud.inactiveDays) : '',
        minOrdersCount: aud.minOrdersCount ? String(aud.minOrdersCount) : '',
        platform: aud.platform || 'all',
        registeredWithinDays: aud.registeredWithinDays ? String(aud.registeredWithinDays) : '',
      },
    });
    fetchOffersForCafe(camp.cafeId);
    fetchMediaForCafe(camp.cafeId);
    setActiveTab('create');
  }

  function duplicateCampaign(camp) {
    setEditingCampaignId(null);
    const aud = camp.audience || {};
    setCampaignForm({
      cafeId: camp.cafeId || '',
      offerId: camp.offerId || '',
      title: `${camp.title || ''} (نسخة)`.trim(),
      body: camp.body || '',
      titleEn: camp.titleEn ? `${camp.titleEn} (Copy)` : '',
      bodyEn: camp.bodyEn || '',
      imageUrl: camp.imageUrl || '',
      imageDisplayMode: camp.imageDisplayMode || 'both',
      scheduledAt: '',
      expiresAt: '',
      priority: camp.priority || 100,
      audience: {
        type: 'consented_push_users',
        cafeRelation: aud.cafeRelation || 'all',
        inactiveDays: aud.inactiveDays ? String(aud.inactiveDays) : '',
        minOrdersCount: aud.minOrdersCount ? String(aud.minOrdersCount) : '',
        platform: aud.platform || 'all',
        registeredWithinDays: aud.registeredWithinDays ? String(aud.registeredWithinDays) : '',
      },
    });
    fetchOffersForCafe(camp.cafeId);
    fetchMediaForCafe(camp.cafeId);
    setActiveTab('create');
    notify('تم نسخ الحملة كمسودة جديدة — عدّل الموعد أو المحتوى ثم احفظها.');
  }

  function exportRecipientsCsv() {
    if (!campaignRecipientsList.length) return;
    const esc = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const headers = ['العميل', 'الهاتف', 'الحالة', 'موعد الجدولة', 'طلب خلال 4 ساعات', 'قيمة الطلب (ج.م)'];
    const rows = campaignRecipientsList.map((r) => [
      r.customerName || '',
      r.customerPhone || '',
      STATUS_MAP[r.status]?.label || r.status || '',
      r.plannedSendAt ? new Date(r.plannedSendAt).toLocaleString('ar-EG') : '',
      r.hasOrderedWithin4h ? 'نعم' : 'لا',
      r.attributedOrder?.total ?? 0,
    ]);
    const csv = '\uFEFF' + [headers, ...rows].map((row) => row.map(esc).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `campaign-${audienceModalCampaign?.id?.slice(0, 8) || 'recipients'}-p${recipientsPage}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function handleSaveCampaign(e) {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        cafeId: campaignForm.cafeId,
        offerId: campaignForm.offerId || null,
        title: campaignForm.title.trim(),
        body: campaignForm.body.trim(),
        titleEn: campaignForm.titleEn.trim() || null,
        bodyEn: campaignForm.bodyEn.trim() || null,
        imageUrl: campaignForm.imageUrl?.trim() || null,
        imageDisplayMode: campaignForm.imageDisplayMode || 'both',
        scheduledAt: campaignForm.scheduledAt ? new Date(campaignForm.scheduledAt).toISOString() : null,
        expiresAt: campaignForm.expiresAt ? new Date(campaignForm.expiresAt).toISOString() : null,
        priority: Number(campaignForm.priority) || 100,
        audience: buildCleanAudiencePayload(campaignForm.audience),
        kind: 'scheduled_offer',
      };

      if (editingCampaignId) {
        await updateMarketingCampaign(editingCampaignId, payload);
        notify('تم تحديث مسودة الحملة بنجاح ✓');
      } else {
        const res = await createMarketingCampaign(payload);
        notify('تم إنشاء مسودة الحملة بنجاح 🚀');
        if (res.data?.id) {
          setSelectedCampaignIds((prev) => [...new Set([...prev, res.data.id])]);
        }
      }

      resetCampaignForm();
      await loadData();
      setActiveTab('hub');
    } catch (err) {
      notifyError(err.message || 'فشل حفظ الحملة.');
    } finally {
      setSaving(false);
    }
  }

  async function handleSendTestPush() {
    if (!testPhone.trim() || !campaignForm.title.trim() || !campaignForm.body.trim()) {
      notifyError('أدخل رقم الهاتف وعنوان ونص الإشعار أولاً لإرسال تجربة.');
      return;
    }
    setSendingTestPush(true);
    try {
      const res = await sendMarketingTestPush({
        phoneNumber: testPhone.trim(),
        cafeId: campaignForm.cafeId,
        offerId: campaignForm.offerId || null,
        title: campaignForm.title.trim(),
        body: campaignForm.body.trim(),
        imageUrl: campaignForm.imageUrl?.trim() || null,
      });
      notify(`تم إرسال الإشعار التجريبي إلى ${res?.data?.successCount ?? 1} جهاز ✓`);
    } catch (err) {
      notifyError(err.message || 'تعذر إرسال الإشعار التجريبي.');
    } finally {
      setSendingTestPush(false);
    }
  }

  async function fetchRecipientsPage(campaignId, page = 1, status = 'ALL') {
    const recipsRes = await getMarketingCampaignRecipients(campaignId, { page, pageSize: 50, status });
    const data = recipsRes?.data;
    if (Array.isArray(data)) {
      setCampaignRecipientsList(data);
      setRecipientsTotal(data.length);
    } else {
      setCampaignRecipientsList(data?.items || []);
      setRecipientsTotal(data?.total || 0);
    }
    setRecipientsPage(page);
    setRecipientsStatusFilter(status);
  }

  // Audience Preview Modal
  async function openAudienceModal(camp) {
    setAudienceModalCampaign(camp);
    setLoadingAudience(true);
    setAudienceBreakdown(null);
    setCampaignRecipientsList([]);
    setRecipientsTotal(0);
    setRecipientsPage(1);
    setRecipientsStatusFilter('ALL');
    setAudienceModalTab(camp.recipientCount > 0 ? 'recipients' : 'reasons');
    try {
      const [breakdownRes] = await Promise.all([
        previewMarketingAudience(camp.id).catch(() => ({ data: {} })),
        fetchRecipientsPage(camp.id, 1, 'ALL').catch(() => {}),
      ]);
      setAudienceBreakdown(breakdownRes?.data || {});
    } catch (err) {
      notifyError(err.message || 'تعذر فحص الجمهور.');
    } finally {
      setLoadingAudience(false);
    }
  }

  // Cohort Plan Preview & Save
  async function handlePreviewPlan(e) {
    e.preventDefault();
    if (!selectedCampaignIds.length) {
      notifyError('يرجى اختيار حملة واحدة على الأقل لجدولة التوزيع.');
      return;
    }
    setSaving(true);
    try {
      const res = await previewMarketingCohortPlan({
        campaignIds: selectedCampaignIds,
        cairoDate,
      });
      setPlanResult(res?.data || null);
      setConfirmTruncatedPlan(false);
      if (res?.data?.truncated) {
        notify('⚠️ تنبيه: الجمهور المؤهل تجاوز 50,000 صف وتم اقتطاعه. راجع التحذير قبل الاعتماد.');
      } else {
        notify('تمت معاينة خطة التوزيع بدون حفظ. راجع الأعداد ثم اعتمدها.');
      }
    } catch (err) {
      notifyError(err.message || 'تعذر توليد خطة التوزيع.');
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveCohortPlan() {
    if (!selectedCampaignIds.length) return;
    if (planResult?.truncated && !confirmTruncatedPlan) {
      notifyError('يرجى تأكيد الموافقة على حفظ الخطة الجزئية أولاً أو تضييق شروط الجمهور.');
      return;
    }
    setSaving(true);
    try {
      const res = await saveMarketingCohortPlan({
        campaignIds: selectedCampaignIds,
        cairoDate,
        allowTruncated: Boolean(confirmTruncatedPlan),
      });
      setPlanResult(res?.data || null);
      notify('تم حفظ خطة التوزيع بنجاح وتحويل الحملات لحالة (خطة مقترحة) ✓');
      await loadData();
    } catch (err) {
      notifyError(err.message || 'تعذر حفظ خطة التوزيع.');
    } finally {
      setSaving(false);
    }
  }

  // Approve Campaign
  async function handleApproveCampaign(campaignId) {
    setSaving(true);
    try {
      await approveMarketingCampaign(campaignId);
      notify('تم اعتماد وجدولة الحملة بنجاح للإرسال الآلي 🔔');
      await loadData();
    } catch (err) {
      notifyError(err.message || 'تعذر اعتماد الحملة.');
    } finally {
      setSaving(false);
    }
  }

  // Quick 1-Click Schedule & Approve for today (Cairo)
  async function handleQuickLaunchCampaign(campaignId) {
    setSaving(true);
    try {
      const todayCairo = new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' });
      await saveMarketingCohortPlan({ campaignIds: [campaignId], cairoDate: todayCairo });
      await approveMarketingCampaign(campaignId);
      notify('تمت جدولة الحملة واعتمادها للإرسال التلقائي بضغطة واحدة ⚡');
      await loadData();
    } catch (err) {
      notifyError(err.message || 'تعذر الإطلاق السريع للحملة.');
    } finally {
      setSaving(false);
    }
  }

  // Campaign State Changes (Pause, Resume, Cancel)
  async function handleCampaignAction(campaignId, action) {
    setSaving(true);
    try {
      await setMarketingCampaignAction(campaignId, action);
      const actionLabels = { pause: 'إيقاف مؤقت', resume: 'استئناف', cancel: 'إلغاء' };
      notify(`تم تنفيذ ${actionLabels[action] || action} على الحملة بنجاح.`);
      await loadData();
    } catch (err) {
      notifyError(err.message || 'تعذر تنفيذ الإجراء.');
      await loadData();
    } finally {
      setSaving(false);
    }
  }

  // Permanently Delete Campaign
  async function handleDeleteCampaign(camp) {
    if (!window.confirm(`هل أنت متأكد من حذف الحملة "${camp.title}" نهائياً من قاعدة البيانات؟ لن تظهر مرة أخرى.`)) {
      return;
    }
    setSaving(true);
    try {
      await deleteMarketingCampaign(camp.id);
      setCampaigns((prev) => prev.filter((c) => c.id !== camp.id));
      setSelectedCampaignIds((prev) => prev.filter((id) => id !== camp.id));
      notify('تم حذف الحملة نهائياً بنجاح 🗑️');
      await loadData();
    } catch (err) {
      notifyError(err.message || 'تعذر حذف الحملة.');
    } finally {
      setSaving(false);
    }
  }

  // Save Policy
  async function handleSavePolicy(e) {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await updateMarketingPolicy({
        pushDailyLimit: Number(policy.pushDailyLimit),
        cafeDailyPushLimit: Number(policy.cafeDailyPushLimit),
        minGapHours: Number(policy.minGapHours),
        cafeCooldownHours: Number(policy.cafeCooldownHours),
        cohortWindowsPerDay: Number(policy.cohortWindowsPerDay),
        inAppCooldownHours: Number(policy.inAppCooldownHours),
        nearbyRadiusMeters: Number(policy.nearbyRadiusMeters),
        enabled: Boolean(policy.enabled),
      });
      setPolicy(res.data);
      notify('تم تحديث سياسة إرسال الإشعارات وحفظ الإصدار الجديد ✓');
    } catch (err) {
      notifyError(err.message || 'تعذر حفظ السياسة.');
    } finally {
      setSaving(false);
    }
  }

  // Save Cafe Location
  async function handleSaveCafeLocation(cafeId) {
    const draft = cafeDrafts[cafeId] || {};
    setSaving(true);
    try {
      await updateMarketingCafeLocation(cafeId, {
        latitude: draft.latitude === '' ? null : Number(draft.latitude),
        longitude: draft.longitude === '' ? null : Number(draft.longitude),
        nearbyRadiusMeters: draft.nearbyRadiusMeters === '' ? null : Number(draft.nearbyRadiusMeters),
      });
      notify('تم حفظ إحداثيات الفرع ونطاق القرب بنجاح ✓');
      await loadData();
    } catch (err) {
      notifyError(err.message || 'فشل حفظ إحداثيات الفرع.');
    } finally {
      setSaving(false);
    }
  }

  // KPI Metrics Calculations
  const stats = useMemo(() => {
    const total = campaigns.length;
    const active = campaigns.filter((c) => ['scheduled', 'running'].includes(c.status)).length;
    const proposed = campaigns.filter((c) => c.status === 'cohort_plan_proposed').length;
    const drafts = campaigns.filter((c) => c.status === 'draft').length;
    const totalRecipients = campaigns.reduce((acc, c) => acc + (c.recipientCount || 0), 0);
    return { total, active, proposed, drafts, totalRecipients };
  }, [campaigns]);

  // Selected Cafe Object in Form
  const selectedCafeObj = cafes.find((c) => c.cafeId === campaignForm.cafeId);
  const selectedOfferObj = availableOffers.find((o) => o.id === campaignForm.offerId);

  return (
    <div dir="rtl" style={{ display: 'grid', gap: 20, fontFamily: 'Cairo, sans-serif', color: THEME.textDark }}>
      {/* 1. Header Banner */}
      <header
        style={{
          background: 'linear-gradient(135deg, #2b1b12 0%, #462c1d 60%, #6d4c41 100%)',
          borderRadius: 16,
          padding: '24px 28px',
          color: '#ffffff',
          boxShadow: '0 4px 20px rgba(35,23,15,0.15)',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: 16,
        }}
      >
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
            <span style={{ fontSize: 22 }}>📣</span>
            <span style={{ fontSize: 12, fontWeight: 800, color: '#e8cbb6', letterSpacing: 0.5 }}>
              منصة CupBack الذكية للتسويق المباشر
            </span>
            <span
              style={{
                fontSize: 11,
                padding: '2px 8px',
                borderRadius: 20,
                background: policy?.enabled ? 'rgba(34,197,94,0.2)' : 'rgba(239,68,68,0.2)',
                color: policy?.enabled ? '#86efac' : '#fca5a5',
                border: `1px solid ${policy?.enabled ? 'rgba(34,197,94,0.4)' : 'rgba(239,68,68,0.4)'}`,
                fontWeight: 700,
              }}
            >
              {policy?.enabled ? 'الإرسال مفعل ✓' : 'الإرسال معطل ✕'}
            </span>
          </div>
          <h1 style={{ margin: 0, fontSize: 24, fontWeight: 800, color: '#ffffff' }}>
            إدارة الإشعارات التسويقية والعروض القريبة
          </h1>
          <p style={{ margin: '6px 0 0', fontSize: 13, color: '#d8c2b2', maxWidth: 720, lineHeight: 1.6 }}>
            نظام إرسال ذكي متوافق 100% مع معايير Apple و Google وخصوصية موقع العميل. عزل تام عن إشعارات الطلبات التشغيلية مع ضبط تلقائي للكوتة اليومية وفترات التهدئة.
          </p>
        </div>

        {/* Quick Action Button */}
        <div style={{ display: 'flex', gap: 10 }}>
          <button
            onClick={() => {
              resetCampaignForm();
              setActiveTab('create');
            }}
            style={{
              background: 'linear-gradient(135deg, #b96d3c 0%, #8c4a20 100%)',
              color: '#fff',
              border: 0,
              borderRadius: 10,
              padding: '10px 18px',
              fontSize: 13,
              fontWeight: 800,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              boxShadow: '0 4px 12px rgba(185,109,60,0.3)',
            }}
          >
            <span>＋</span> إنشاء حملة جديدة
          </button>
        </div>
      </header>

      {/* Notifications and Alerts */}
      {notice && (
        <div
          role="status"
          style={{
            background: THEME.successBg,
            border: `1px solid #bbf7d0`,
            borderRadius: 12,
            padding: '12px 16px',
            color: '#15803d',
            fontSize: 13,
            fontWeight: 700,
            display: 'flex',
            alignItems: 'center',
            gap: 10,
          }}
        >
          <span>✓</span> {notice}
        </div>
      )}
      {error && (
        <div
          role="alert"
          style={{
            background: THEME.dangerBg,
            border: `1px solid #fecaca`,
            borderRadius: 12,
            padding: '12px 16px',
            color: '#b91c1c',
            fontSize: 13,
            fontWeight: 700,
            display: 'flex',
            alignItems: 'center',
            gap: 10,
          }}
        >
          <span>⚠️</span> {error}
        </div>
      )}

      {/* 2. Top Navigation Tabs */}
      <nav
        style={{
          display: 'flex',
          gap: 6,
          background: THEME.cardBg,
          padding: 6,
          borderRadius: 14,
          border: `1px solid ${THEME.border}`,
          overflowX: 'auto',
        }}
      >
        {[
          { id: 'hub', label: '📣 الحملات والإعلانات', badge: campaigns.length },
          { id: 'auto_area', label: '📍 عروض المناطق التلقائية' },
          { id: 'create', label: editingCampaignId ? '✏️ تعديل الحملة والـ Simulator' : '✍️ استوديو الحملة والـ Simulator' },
          { id: 'cohort', label: '🗓️ تخطيط وتوزيع النوافذ', badge: stats.proposed > 0 ? stats.proposed : null },
          { id: 'telemetry', label: '📊 التحليلات وسجل الإرسال' },
          { id: 'policy', label: '⚙️ سياسة الإرسال والفروع' },
        ].map((tab) => {
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              style={{
                border: 0,
                background: isActive ? THEME.primary : 'transparent',
                color: isActive ? '#ffffff' : THEME.textMuted,
                padding: '10px 16px',
                borderRadius: 10,
                fontSize: 13,
                fontWeight: isActive ? 800 : 600,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                transition: 'all 0.15s ease',
                whiteSpace: 'nowrap',
              }}
            >
              {tab.label}
              {tab.badge != null && (
                <span
                  style={{
                    background: isActive ? 'rgba(255,255,255,0.25)' : THEME.accentLight,
                    color: isActive ? '#ffffff' : THEME.accent,
                    fontSize: 11,
                    padding: '2px 7px',
                    borderRadius: 20,
                    fontWeight: 700,
                  }}
                >
                  {tab.badge}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* ========================================================================= */}
      {/* TAB: AUTO PREFERRED-AREA CAMPAIGNS */}
      {/* ========================================================================= */}
      {activeTab === 'auto_area' && (
        <AutoAreaCampaignPanel
          policy={policy}
          onToggleMarketingEnabled={async (nextEnabled) => {
            if (!policy) return;
            try {
              const res = await updateMarketingPolicy({ ...policy, enabled: nextEnabled });
              setPolicy(res?.data || { ...policy, enabled: nextEnabled });
              notify(nextEnabled ? 'تم تفعيل نظام الإرسال التسويقي.' : 'تم إيقاف نظام الإرسال التسويقي مؤقتاً.');
            } catch (err) {
              notifyError(err.message || 'تعذر تحديث حالة النظام.');
            }
          }}
          onNotify={notify}
          onError={notifyError}
          onCreated={async () => {
            await loadData();
            setActiveTab('hub');
          }}
        />
      )}

      {/* ========================================================================= */}
      {/* TAB 1: CAMPAIGNS HUB (قائمة الحملات مع الفلاتر والبحث) */}
      {/* ========================================================================= */}
      {activeTab === 'hub' && (
        <div style={{ display: 'grid', gap: 18 }}>
          {/* Top KPI Cards */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 12 }}>
            <div style={{ background: THEME.cardBg, padding: 16, borderRadius: 14, border: `1px solid ${THEME.border}` }}>
              <span style={{ fontSize: 12, fontWeight: 700, color: THEME.textMuted }}>إجمالي الحملات</span>
              <div style={{ fontSize: 24, fontWeight: 900, color: THEME.primary, marginTop: 4 }}>{stats.total}</div>
              <span style={{ fontSize: 11, color: THEME.textSub }}>حملة مسجلة بالمنصة</span>
            </div>
            <div style={{ background: THEME.cardBg, padding: 16, borderRadius: 14, border: `1px solid ${THEME.border}` }}>
              <span style={{ fontSize: 12, fontWeight: 700, color: THEME.textMuted }}>الحملات النشطة والمجدولة</span>
              <div style={{ fontSize: 24, fontWeight: 900, color: THEME.success, marginTop: 4 }}>{stats.active}</div>
              <span style={{ fontSize: 11, color: THEME.textSub }}>جاهزة أو جارية في الطابور</span>
            </div>
            <div style={{ background: THEME.cardBg, padding: 16, borderRadius: 14, border: `1px solid ${THEME.border}` }}>
              <span style={{ fontSize: 12, fontWeight: 700, color: THEME.textMuted }}>خطط بانتظار الاعتماد</span>
              <div style={{ fontSize: 24, fontWeight: 900, color: THEME.warning, marginTop: 4 }}>{stats.proposed}</div>
              <span style={{ fontSize: 11, color: THEME.textSub }}>تم توزيع النوافذ وبانتظار اعتماد الأدمن</span>
            </div>
            <div style={{ background: THEME.cardBg, padding: 16, borderRadius: 14, border: `1px solid ${THEME.border}` }}>
              <span style={{ fontSize: 12, fontWeight: 700, color: THEME.textMuted }}>المستلمون المستهدفون</span>
              <div style={{ fontSize: 24, fontWeight: 900, color: THEME.accent, marginTop: 4 }}>{stats.totalRecipients}</div>
              <span style={{ fontSize: 11, color: THEME.textSub }}>إجمالي العملاء المجدولين</span>
            </div>
          </div>

          {/* Search & Filter Toolbar */}
          <div
            style={{
              background: THEME.cardBg,
              padding: 16,
              borderRadius: 14,
              border: `1px solid ${THEME.border}`,
              display: 'flex',
              flexWrap: 'wrap',
              gap: 12,
              alignItems: 'center',
              justifyContent: 'space-between',
            }}
          >
            {/* Search Input */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flex: '1 1 260px' }}>
              <span style={{ color: THEME.textSub, fontSize: 14 }}>🔍</span>
              <input
                type="text"
                placeholder="ابحث بعنوان الحملة، النص، أو اسم الكافيه..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                style={{
                  width: '100%',
                  padding: '9px 12px',
                  borderRadius: 8,
                  border: `1px solid ${THEME.borderLight}`,
                  background: THEME.bgLight,
                  font: 'inherit',
                  fontSize: 13,
                  outline: 'none',
                }}
              />
              {searchQuery && (
                <button
                  onClick={() => setSearchQuery('')}
                  style={{ border: 0, background: 'none', cursor: 'pointer', color: THEME.textSub, fontSize: 12 }}
                >
                  ✕
                </button>
              )}
            </div>

            {/* Cafe Filter Dropdown */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span style={{ fontSize: 12, fontWeight: 700, color: THEME.textMuted }}>الكافيه:</span>
              <select
                value={cafeFilter}
                onChange={(e) => setCafeFilter(e.target.value)}
                style={{
                  padding: '8px 12px',
                  borderRadius: 8,
                  border: `1px solid ${THEME.borderLight}`,
                  background: THEME.bgLight,
                  font: 'inherit',
                  fontSize: 12,
                  fontWeight: 600,
                  outline: 'none',
                }}
              >
                <option value="ALL">جميع الكافيهات ({cafes.length})</option>
                {cafes.map((c) => (
                  <option key={c.cafeId} value={c.cafeId}>
                    {c.nameAr || c.cafeId}
                  </option>
                ))}
              </select>
            </div>

            {/* Status Filter Pills */}
            <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', alignItems: 'center' }}>
              {[
                { id: 'ALL', label: 'الكل' },
                { id: 'draft', label: 'مسودة' },
                { id: 'cohort_plan_proposed', label: 'خطة مقترحة' },
                { id: 'scheduled', label: 'مجدولة' },
                { id: 'running', label: 'نشطة' },
                { id: 'paused', label: 'موقوفة' },
                { id: 'completed', label: 'مكتملة' },
              ].map((pill) => {
                const isSelected = statusFilter === pill.id;
                return (
                  <button
                    key={pill.id}
                    onClick={() => setStatusFilter(pill.id)}
                    style={{
                      border: `1px solid ${isSelected ? THEME.primary : THEME.borderLight}`,
                      background: isSelected ? THEME.primary : THEME.bgLight,
                      color: isSelected ? '#ffffff' : THEME.textMuted,
                      padding: '5px 10px',
                      borderRadius: 8,
                      fontSize: 11.5,
                      fontWeight: isSelected ? 800 : 600,
                      cursor: 'pointer',
                    }}
                  >
                    {pill.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Campaigns Cards List */}
          {busy ? (
            <div style={{ padding: 40, textAlign: 'center', color: THEME.textMuted }}>جارٍ تحميل الحملات...</div>
          ) : filteredCampaigns.length === 0 ? (
            <div
              style={{
                background: THEME.cardBg,
                padding: 40,
                borderRadius: 14,
                border: `1px dashed ${THEME.border}`,
                textAlign: 'center',
                color: THEME.textMuted,
              }}
            >
              <span style={{ fontSize: 32, display: 'block', marginBottom: 8 }}>📭</span>
              <strong>لا توجد حملات تطابق البحث والفلاتر الحالية.</strong>
              <p style={{ margin: '6px 0 16px', fontSize: 12, color: THEME.textSub }}>
                يمكنك إنشاء مسودة حملة جديدة وتوزيعها عبر النوافذ الذكية.
              </p>
              <button
                onClick={() => {
                  resetCampaignForm();
                  setActiveTab('create');
                }}
                style={{
                  background: THEME.primary,
                  color: '#fff',
                  border: 0,
                  borderRadius: 8,
                  padding: '8px 16px',
                  fontWeight: 800,
                  fontSize: 12,
                  cursor: 'pointer',
                }}
              >
                إنشاء حملة الآن
              </button>
            </div>
          ) : (
            <div style={{ display: 'grid', gap: 12 }}>
              {filteredCampaigns.map((camp) => {
                const statusMeta = STATUS_MAP[camp.status] || { label: camp.status, color: '#6b7280', bg: '#f3f4f6' };
                const isProposed = camp.status === 'cohort_plan_proposed';
                const isScheduled = camp.status === 'scheduled';
                const isRunning = camp.status === 'running';
                const isPaused = camp.status === 'paused';
                const isDraft = camp.status === 'draft';

                return (
                  <article
                    key={camp.id}
                    style={{
                      background: THEME.cardBg,
                      borderRadius: 14,
                      border: `1px solid ${THEME.border}`,
                      padding: '18px 20px',
                      display: 'grid',
                      gap: 12,
                      boxShadow: '0 2px 8px rgba(35,23,15,0.02)',
                    }}
                  >
                    {/* Header Row: Title, Cafe, Status Badge */}
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', flexWrap: 'wrap', gap: 10 }}>
                      <div style={{ display: 'flex', gap: 12, alignItems: 'flex-start' }}>
                        {camp.imageUrl && (
                          <img
                            src={camp.imageUrl}
                            alt="Campaign thumbnail"
                            style={{ width: 52, height: 52, borderRadius: 10, objectFit: 'cover', border: `1px solid ${THEME.borderLight}`, flexShrink: 0 }}
                            onError={(e) => { e.currentTarget.style.display = 'none'; }}
                          />
                        )}
                        <div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                            <span
                              style={{
                                background: THEME.accentLight,
                                color: THEME.accent,
                                fontSize: 11,
                                fontWeight: 800,
                                padding: '2px 8px',
                                borderRadius: 6,
                              }}
                            >
                              {camp.kind === 'auto_preferred_area' || !camp.cafeId
                                ? '📍 حملة مناطق مفضلة تلقائية'
                                : `☕ ${camp.cafeName || camp.cafeId}`}
                            </span>
                            <h3 style={{ margin: 0, fontSize: 16, fontWeight: 800, color: THEME.textDark }}>
                              {camp.title}
                            </h3>
                            {camp.titleEn && (
                              <span style={{ fontSize: 13, color: THEME.textSub, direction: 'ltr' }}>
                                ({camp.titleEn})
                              </span>
                            )}
                            {camp.imageUrl && (
                              <span
                                style={{
                                  background: '#f1f5f9',
                                  color: '#475569',
                                  fontSize: 10.5,
                                  fontWeight: 700,
                                  padding: '2px 6px',
                                  borderRadius: 4,
                                  border: '1px solid #e2e8f0',
                                }}
                                title="طريقة عرض الصورة في الإشعار"
                              >
                                {camp.imageDisplayMode === 'thumbnail' ? '🖼️ مصغرة فقط' : camp.imageDisplayMode === 'banner' ? '🎴 بانر فقط' : '✨ مصغرة وبانر'}
                              </span>
                            )}
                          </div>
                          <p style={{ margin: '6px 0 0', fontSize: 13, color: THEME.textMuted, lineHeight: 1.6 }}>
                            {camp.body}
                          </p>
                        </div>
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <span
                          style={{
                            background: statusMeta.bg,
                            color: statusMeta.color,
                            fontSize: 11.5,
                            fontWeight: 800,
                            padding: '4px 10px',
                            borderRadius: 20,
                            border: `1px solid ${statusMeta.color}33`,
                          }}
                        >
                          ● {statusMeta.label}
                        </span>
                        <span style={{ fontSize: 11, color: THEME.textSub }}>v{camp.version}</span>
                      </div>
                    </div>

                    {/* Metadata Strip */}
                    <div
                      style={{
                        display: 'flex',
                        flexWrap: 'wrap',
                        gap: 16,
                        background: THEME.bgLight,
                        padding: '8px 12px',
                        borderRadius: 8,
                        fontSize: 12,
                        color: THEME.textMuted,
                      }}
                    >
                      <span>
                        👥 <b>المستلمون:</b> {camp.recipientCount ?? 0} عميل
                      </span>
                      {camp.scheduledAt && (
                        <span>
                          📅 <b>موعد الجدولة:</b> {new Date(camp.scheduledAt).toLocaleString('ar-EG')}
                        </span>
                      )}
                      {camp.expiresAt && (
                        <span>
                          ⏳ <b>تاريخ الانتهاء:</b> {new Date(camp.expiresAt).toLocaleString('ar-EG')}
                        </span>
                      )}
                      <span>
                        ⭐ <b>الأولوية:</b> {camp.priority || 100}
                      </span>
                    </div>

                    {/* 4-Hour Order Attribution & Delivery Performance */}
                    <div
                      style={{
                        display: 'grid',
                        gap: 8,
                        background: '#f0fdf4',
                        border: '1px solid #bbf7d0',
                        padding: '10px 14px',
                        borderRadius: 8,
                        fontSize: 12,
                        color: '#15803d',
                      }}
                    >
                      <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 16 }}>
                        <span>
                          📡 <b>تم الإرسال الفعلي:</b> {camp.sentCount ?? 0} من أصل {camp.recipientCount ?? 0} عميل
                        </span>
                        <span>
                          👁️ <b>فتحوا الإشعار:</b> {camp.openedCount ?? 0} ({camp.sentCount > 0 ? Math.round(((camp.openedCount || 0) / camp.sentCount) * 100) : 0}%)
                        </span>
                        <span>
                          🛍️ <b>طلبوا خلال 4 ساعات من الإشعار:</b> <b>{camp.convertedCount ?? 0}</b> عميل ({camp.ordersCount ?? 0} طلب)
                        </span>
                        <span>
                          💰 <b>مبيعات الإشعار المحققة:</b> <b>{(camp.revenueEgp ?? 0).toFixed(2)}</b> ج.م
                        </span>
                      </div>
                      {(camp.recipientCount ?? 0) > 0 && (
                        <div style={{ height: 6, borderRadius: 4, background: '#dcfce7', overflow: 'hidden' }}>
                          <div
                            style={{
                              height: '100%',
                              width: `${Math.min(100, Math.round(((camp.sentCount || 0) / camp.recipientCount) * 100))}%`,
                              background: THEME.success,
                              transition: 'width 0.3s ease',
                            }}
                          />
                        </div>
                      )}
                    </div>

                    {/* Action Buttons Toolbar */}
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'flex-end',
                        flexWrap: 'wrap',
                        gap: 8,
                        borderTop: `1px solid ${THEME.borderLight}`,
                        paddingTop: 10,
                      }}
                    >
                      {/* Duplicate Campaign Button */}
                      <button
                        type="button"
                        onClick={() => duplicateCampaign(camp)}
                        style={{
                          border: `1px solid ${THEME.border}`,
                          background: '#fff',
                          color: THEME.textDark,
                          borderRadius: 8,
                          padding: '6px 12px',
                          fontSize: 12,
                          fontWeight: 700,
                          cursor: 'pointer',
                        }}
                      >
                        نسخ 📋
                      </button>
                      {/* Detailed Analytics Button */}
                      <button
                        type="button"
                        onClick={() => setAnalyticsModalCampaign(camp)}
                        style={{
                          border: `1px solid ${THEME.info}44`,
                          background: THEME.infoBg,
                          color: THEME.info,
                          borderRadius: 8,
                          padding: '6px 12px',
                          fontSize: 12,
                          fontWeight: 800,
                          cursor: 'pointer',
                        }}
                      >
                        التحليلات المفصلة 📊
                      </button>

                      {/* Audience Preview Button */}
                      <button
                        onClick={() => openAudienceModal(camp)}
                        style={{
                          border: `1px solid ${THEME.border}`,
                          background: '#fff',
                          color: THEME.textDark,
                          borderRadius: 8,
                          padding: '6px 12px',
                          fontSize: 12,
                          fontWeight: 700,
                          cursor: 'pointer',
                        }}
                      >
                        معاينة فئات الجمهور 👥
                      </button>

                      {/* Quick 1-Click Launch (Draft) */}
                      {isDraft && (
                        <button
                          type="button"
                          disabled={saving}
                          onClick={() =>
                            camp.kind === 'auto_preferred_area'
                              ? (async () => {
                                  setSaving(true);
                                  try {
                                    await approveAutoAreaCampaign(camp.id);
                                    notify('تم إطلاق حملة المناطق المفضلة بنجاح.');
                                    await loadData();
                                  } catch (err) {
                                    notifyError(err.message || 'تعذر إطلاق الحملة.');
                                  } finally {
                                    setSaving(false);
                                  }
                                })()
                              : handleQuickLaunchCampaign(camp.id)
                          }
                          style={{
                            border: 0,
                            background: THEME.accent,
                            color: '#fff',
                            borderRadius: 8,
                            padding: '6px 12px',
                            fontSize: 12,
                            fontWeight: 800,
                            cursor: 'pointer',
                          }}
                        >
                          جدولة واعتماد سريع ⚡
                        </button>
                      )}

                      {/* Edit Button (Draft or Proposed) */}
                      {(isDraft || isProposed) && (
                        <button
                          onClick={() => startEditCampaign(camp)}
                          style={{
                            border: `1px solid ${THEME.border}`,
                            background: '#fff',
                            color: THEME.primary,
                            borderRadius: 8,
                            padding: '6px 12px',
                            fontSize: 12,
                            fontWeight: 700,
                            cursor: 'pointer',
                          }}
                        >
                          تعديل ✏️
                        </button>
                      )}

                      {/* Approve & Schedule Button */}
                      {isProposed && (
                        <button
                          disabled={saving}
                          onClick={() => handleApproveCampaign(camp.id)}
                          style={{
                            border: 0,
                            background: THEME.success,
                            color: '#fff',
                            borderRadius: 8,
                            padding: '6px 14px',
                            fontSize: 12,
                            fontWeight: 800,
                            cursor: 'pointer',
                            display: 'flex',
                            alignItems: 'center',
                            gap: 4,
                          }}
                        >
                          اعتماد وجدولة الإرسال ✓
                        </button>
                      )}

                      {/* Pause Button */}
                      {(isScheduled || isRunning) && (
                        <button
                          disabled={saving}
                          onClick={() => handleCampaignAction(camp.id, 'pause')}
                          style={{
                            border: 0,
                            background: THEME.warning,
                            color: '#fff',
                            borderRadius: 8,
                            padding: '6px 12px',
                            fontSize: 12,
                            fontWeight: 800,
                            cursor: 'pointer',
                          }}
                        >
                          إيقاف مؤقت ⏸
                        </button>
                      )}

                      {/* Resume Button */}
                      {isPaused && (
                        <button
                          disabled={saving}
                          onClick={() => handleCampaignAction(camp.id, 'resume')}
                          style={{
                            border: 0,
                            background: THEME.success,
                            color: '#fff',
                            borderRadius: 8,
                            padding: '6px 12px',
                            fontSize: 12,
                            fontWeight: 800,
                            cursor: 'pointer',
                          }}
                        >
                          استئناف الإرسال ▶
                        </button>
                      )}

                      {/* Cancel Button */}
                      {!['cancelled', 'completed', 'expired'].includes(camp.status) && (
                        <button
                          disabled={saving}
                          onClick={() => {
                            if (window.confirm('هل أنت متأكد من إلغاء هذه الحملة؟ سيتم إيقاف أي دفعات مجدولة.')) {
                              handleCampaignAction(camp.id, 'cancel');
                            }
                          }}
                          style={{
                            border: 0,
                            background: THEME.dangerBg,
                            color: THEME.danger,
                            borderRadius: 8,
                            padding: '6px 12px',
                            fontSize: 12,
                            fontWeight: 700,
                            cursor: 'pointer',
                          }}
                        >
                          إلغاء الحملة ✕
                        </button>
                      )}

                      {/* Permanent Delete Button */}
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => handleDeleteCampaign(camp)}
                        style={{
                          border: `1px solid #fca5a5`,
                          background: '#fff',
                          color: '#b91c1c',
                          borderRadius: 8,
                          padding: '6px 12px',
                          fontSize: 12,
                          fontWeight: 800,
                          cursor: 'pointer',
                        }}
                      >
                        حذف نهائي 🗑️
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}

          {campaignsTotalCount > 0 && (
            <div style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: 10,
              marginTop: 14,
              padding: '12px 16px',
              background: THEME.cardBg,
              borderRadius: 12,
              border: `1px solid ${THEME.border}`,
            }}>
              <span style={{ fontSize: 12, color: THEME.textMuted, fontWeight: 600 }}>
                عرض {filteredCampaigns.length} من أصل {campaignsTotalCount} حملة (صفحة {campaignPage} من {Math.max(1, Math.ceil(campaignsTotalCount / 20))})
              </span>
              {campaignsTotalCount > 20 && (
                <div style={{ display: 'flex', gap: 8 }}>
                  <button
                    type="button"
                    disabled={campaignPage <= 1 || busy}
                    onClick={() => setCampaignPage((p) => Math.max(1, p - 1))}
                    style={{
                      border: `1px solid ${THEME.border}`,
                      borderRadius: 8,
                      padding: '6px 14px',
                      background: campaignPage <= 1 ? '#f5f0eb' : '#fff',
                      color: campaignPage <= 1 ? '#b0a396' : THEME.textMain,
                      fontSize: 12,
                      fontWeight: 700,
                      cursor: campaignPage <= 1 ? 'not-allowed' : 'pointer',
                    }}
                  >
                    السابق
                  </button>
                  <button
                    type="button"
                    disabled={campaignPage >= Math.ceil(campaignsTotalCount / 20) || busy}
                    onClick={() => setCampaignPage((p) => p + 1)}
                    style={{
                      border: `1px solid ${THEME.border}`,
                      borderRadius: 8,
                      padding: '6px 14px',
                      background: campaignPage >= Math.ceil(campaignsTotalCount / 20) ? '#f5f0eb' : '#fff',
                      color: campaignPage >= Math.ceil(campaignsTotalCount / 20) ? '#b0a396' : THEME.textMain,
                      fontSize: 12,
                      fontWeight: 700,
                      cursor: campaignPage >= Math.ceil(campaignsTotalCount / 20) ? 'not-allowed' : 'pointer',
                    }}
                  >
                    التالي
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* ========================================================================= */}
      {/* TAB 2: CAMPAIGN STUDIO WITH LIVE PHONE SIMULATOR (إنشاء الحملة ومحاكي الموبايل) */}
      {/* ========================================================================= */}
      {activeTab === 'create' && (
        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(320px, 1.2fr) minmax(300px, 0.8fr)', gap: 24, alignItems: 'start' }}>
          {/* Column 1: Form */}
          <form
            onSubmit={handleSaveCampaign}
            style={{
              background: THEME.cardBg,
              borderRadius: 16,
              border: `1px solid ${THEME.border}`,
              padding: 24,
              display: 'grid',
              gap: 16,
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h2 style={{ margin: 0, fontSize: 18, fontWeight: 800, color: THEME.primary }}>
                {editingCampaignId ? '✏️ تعديل مسودة الحملة' : '✍️ إنشاء حملة إشعارات جديدة'}
              </h2>
              {editingCampaignId && (
                <button
                  type="button"
                  onClick={resetCampaignForm}
                  style={{ border: 0, background: 'none', color: THEME.textSub, cursor: 'pointer', fontSize: 12 }}
                >
                  إلغاء التعديل
                </button>
              )}
            </div>

            {/* Cafe Selector */}
            <label style={{ display: 'grid', gap: 6, fontSize: 12.5, fontWeight: 700, color: THEME.textMuted }}>
              الكافيه المستهدف <b style={{ color: THEME.danger }}>*</b>
              <select
                required
                value={campaignForm.cafeId}
                onChange={(e) => handleCafeChange(e.target.value)}
                style={{
                  padding: '10px 12px',
                  borderRadius: 10,
                  border: `1px solid ${THEME.borderLight}`,
                  background: THEME.bgLight,
                  font: 'inherit',
                  fontSize: 13,
                  outline: 'none',
                }}
              >
                <option value="">اختر كافيه...</option>
                {cafes.map((c) => (
                  <option key={c.cafeId} value={c.cafeId}>
                    {c.nameAr || c.cafeId}
                  </option>
                ))}
              </select>
            </label>

            {/* Linked Offer Selector (Optional) */}
            <label style={{ display: 'grid', gap: 6, fontSize: 12.5, fontWeight: 700, color: THEME.textMuted }}>
              ربط الحملة بعرض / كوبون خصم من الكافيه (اختياري)
              <select
                value={campaignForm.offerId}
                onChange={(e) => setCampaignForm((prev) => ({ ...prev, offerId: e.target.value }))}
                disabled={loadingOffers || !campaignForm.cafeId}
                style={{
                  padding: '10px 12px',
                  borderRadius: 10,
                  border: `1px solid ${THEME.borderLight}`,
                  background: THEME.bgLight,
                  font: 'inherit',
                  fontSize: 13,
                  outline: 'none',
                }}
              >
                <option value="">بدون ربط بعرض محدد (إشعار عام)</option>
                {availableOffers.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.title} — (كود: {o.code} | خصم {o.discountValue}{o.discountType === 'percentage' ? '%' : ' ج.م'})
                  </option>
                ))}
              </select>
              {loadingOffers && <small style={{ color: THEME.textSub }}>جارٍ فحص عروض الكافيه...</small>}
            </label>

            {/* Title (Arabic) */}
            <label style={{ display: 'grid', gap: 6, fontSize: 12.5, fontWeight: 700, color: THEME.textMuted }}>
              عنوان الإشعار (عربي) <b style={{ color: THEME.danger }}>*</b>
              <input
                required
                maxLength="160"
                placeholder="مثال: خصم 20% على قهوتك المفضلة اليوم فقط!"
                value={campaignForm.title}
                onChange={(e) => setCampaignForm((prev) => ({ ...prev, title: e.target.value }))}
                style={{
                  padding: '10px 12px',
                  borderRadius: 10,
                  border: `1px solid ${THEME.borderLight}`,
                  background: THEME.bgLight,
                  font: 'inherit',
                  fontSize: 13,
                  outline: 'none',
                }}
              />
              <small style={{ color: THEME.textSub, textAlign: 'left' }}>{campaignForm.title.length}/160</small>
            </label>

            {/* Body (Arabic) */}
            <label style={{ display: 'grid', gap: 6, fontSize: 12.5, fontWeight: 700, color: THEME.textMuted }}>
              نص الإشعار المقترح (عربي) <b style={{ color: THEME.danger }}>*</b>
              <textarea
                required
                maxLength="1000"
                rows="3"
                placeholder="مثال: اطلب الآن من فرعنا واستمتع بمشروبك المفضل مع قطعتك المجانية عبر CupBack..."
                value={campaignForm.body}
                onChange={(e) => setCampaignForm((prev) => ({ ...prev, body: e.target.value }))}
                style={{
                  padding: '10px 12px',
                  borderRadius: 10,
                  border: `1px solid ${THEME.borderLight}`,
                  background: THEME.bgLight,
                  font: 'inherit',
                  fontSize: 13,
                  outline: 'none',
                  resize: 'vertical',
                }}
              />
              <small style={{ color: THEME.textSub, textAlign: 'left' }}>{campaignForm.body.length}/1000</small>
            </label>

            {/* Optional English Title & Body */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              <label style={{ display: 'grid', gap: 6, fontSize: 12, fontWeight: 700, color: THEME.textMuted }}>
                Title (English, optional)
                <input
                  maxLength="160"
                  placeholder="e.g. 20% Off Your Coffee Today!"
                  value={campaignForm.titleEn}
                  onChange={(e) => setCampaignForm((prev) => ({ ...prev, titleEn: e.target.value }))}
                  style={{
                    padding: '8px 10px',
                    borderRadius: 8,
                    border: `1px solid ${THEME.borderLight}`,
                    background: THEME.bgLight,
                    font: 'inherit',
                    fontSize: 12,
                    direction: 'ltr',
                  }}
                />
              </label>

              <label style={{ display: 'grid', gap: 6, fontSize: 12, fontWeight: 700, color: THEME.textMuted }}>
                Body (English, optional)
                <input
                  maxLength="1000"
                  placeholder="e.g. Visit us now and enjoy your favorite brew..."
                  value={campaignForm.bodyEn}
                  onChange={(e) => setCampaignForm((prev) => ({ ...prev, bodyEn: e.target.value }))}
                  style={{
                    padding: '8px 10px',
                    borderRadius: 8,
                    border: `1px solid ${THEME.borderLight}`,
                    background: THEME.bgLight,
                    font: 'inherit',
                    fontSize: 12,
                    direction: 'ltr',
                  }}
                />
              </label>
            </div>

            {/* Thumbnail / Image Selection & Upload Section */}
            <div
              style={{
                display: 'grid',
                gap: 12,
                padding: '14px 16px',
                borderRadius: 12,
                border: `1px solid ${THEME.border}`,
                background: '#fff',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
                <div>
                  <div style={{ fontSize: 13, fontWeight: 800, color: THEME.textDark, display: 'flex', alignItems: 'center', gap: 6 }}>
                    🖼️ الصورة المصغرة للإعلان (Thumbnail)
                    <span style={{ fontSize: 10, background: '#f3f4f6', color: '#666', padding: '1px 6px', borderRadius: 4, fontWeight: 600 }}>اختياري</span>
                  </div>
                  <div style={{ fontSize: 11.5, color: THEME.textSub, marginTop: 2 }}>
                    اختر صورة من وسائط الكافيه المحفوظة، أو ارفع صورة من جهازك، أو الصق رابطاً مباشراً.
                  </div>
                </div>

                {/* Mode Selector Tabs */}
                <div style={{ display: 'flex', gap: 4, background: THEME.bgLight, padding: 3, borderRadius: 8, border: `1px solid ${THEME.borderLight}` }}>
                  <button
                    type="button"
                    onClick={() => setImageInputMode('cafe_assets')}
                    style={{
                      padding: '4px 10px',
                      borderRadius: 6,
                      border: 'none',
                      background: imageInputMode === 'cafe_assets' ? THEME.primary : 'transparent',
                      color: imageInputMode === 'cafe_assets' ? '#fff' : THEME.textMuted,
                      fontSize: 11,
                      fontWeight: 700,
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      gap: 4,
                    }}
                  >
                    ☕ صور الكافيه ({cafeMediaAssets.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setImageInputMode('upload')}
                    style={{
                      padding: '4px 10px',
                      borderRadius: 6,
                      border: 'none',
                      background: imageInputMode === 'upload' ? THEME.primary : 'transparent',
                      color: imageInputMode === 'upload' ? '#fff' : THEME.textMuted,
                      fontSize: 11,
                      fontWeight: 700,
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      gap: 4,
                    }}
                  >
                    📁 رفع من جهازك
                  </button>
                  <button
                    type="button"
                    onClick={() => setImageInputMode('url')}
                    style={{
                      padding: '4px 10px',
                      borderRadius: 6,
                      border: 'none',
                      background: imageInputMode === 'url' ? THEME.primary : 'transparent',
                      color: imageInputMode === 'url' ? '#fff' : THEME.textMuted,
                      fontSize: 11,
                      fontWeight: 700,
                      cursor: 'pointer',
                    }}
                  >
                    🔗 رابط مباشر
                  </button>
                </div>
              </div>

              {/* MODE 1: Cafe Saved Media Assets */}
              {imageInputMode === 'cafe_assets' && (
                <div>
                  {loadingMedia ? (
                    <div style={{ padding: '16px', textAlign: 'center', fontSize: 12, color: THEME.textMuted }}>
                      جارِ استرجاع وسائط وصور الكافيه...
                    </div>
                  ) : cafeMediaAssets.length === 0 ? (
                    <div
                      style={{
                        padding: '16px',
                        borderRadius: 8,
                        background: THEME.bgLight,
                        border: `1px dashed ${THEME.borderLight}`,
                        textAlign: 'center',
                        fontSize: 12,
                        color: THEME.textMuted,
                      }}
                    >
                      لا توجد صور محفوظة لهذا الكافيه حالياً في النظام (لوجو، غلاف، أو صور منتجات).
                      <div style={{ marginTop: 6 }}>
                        <button
                          type="button"
                          onClick={() => setImageInputMode('upload')}
                          style={{
                            background: THEME.accent,
                            color: '#fff',
                            border: 'none',
                            borderRadius: 6,
                            padding: '4px 10px',
                            fontSize: 11.5,
                            fontWeight: 700,
                            cursor: 'pointer',
                          }}
                        >
                          📁 اضغط هنا لرفع صورة من جهازك
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div
                      style={{
                        display: 'grid',
                        gridTemplateColumns: 'repeat(auto-fill, minmax(130px, 1fr))',
                        gap: 10,
                        maxHeight: 180,
                        overflowY: 'auto',
                        padding: '4px 2px',
                      }}
                    >
                      {cafeMediaAssets.map((asset, idx) => {
                        const isSelected = campaignForm.imageUrl === asset.url;
                        return (
                          <div
                            key={idx}
                            onClick={() => setCampaignForm((prev) => ({ ...prev, imageUrl: isSelected ? '' : asset.url }))}
                            style={{
                              border: isSelected ? `2px solid ${THEME.success}` : `1px solid ${THEME.borderLight}`,
                              borderRadius: 8,
                              padding: 6,
                              background: isSelected ? THEME.successBg : THEME.bgLight,
                              cursor: 'pointer',
                              display: 'flex',
                              flexDirection: 'column',
                              alignItems: 'center',
                              gap: 6,
                              position: 'relative',
                              transition: 'all 0.15s ease',
                            }}
                          >
                            <div style={{ width: 64, height: 64, borderRadius: 6, overflow: 'hidden', background: '#e5e7eb' }}>
                              <img
                                src={asset.url}
                                alt={asset.title}
                                style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                                onError={(e) => { e.currentTarget.src = 'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="100%" height="100%" fill="%23eee"/><text x="50%" y="50%" font-size="20" text-anchor="middle" dominant-baseline="middle">☕</text></svg>'; }}
                              />
                            </div>
                            <span
                              style={{
                                fontSize: 10.5,
                                fontWeight: 700,
                                color: isSelected ? THEME.success : THEME.textDark,
                                textAlign: 'center',
                                maxWidth: '100%',
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                whiteSpace: 'nowrap',
                              }}
                            >
                              {asset.title}
                            </span>
                            {isSelected && (
                              <div
                                style={{
                                  position: 'absolute',
                                  top: 4,
                                  right: 4,
                                  width: 18,
                                  height: 18,
                                  borderRadius: '50%',
                                  background: THEME.success,
                                  color: '#fff',
                                  fontSize: 11,
                                  fontWeight: 900,
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                }}
                              >
                                ✓
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {/* MODE 2: File Upload */}
              {imageInputMode === 'upload' && (
                <div>
                  <label
                    style={{
                      border: `2px dashed ${THEME.accent}`,
                      borderRadius: 10,
                      padding: '20px 16px',
                      background: THEME.accentLight,
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: 8,
                      cursor: uploadingImage ? 'wait' : 'pointer',
                      textAlign: 'center',
                    }}
                  >
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/gif"
                      onChange={handleImageFileUpload}
                      disabled={uploadingImage}
                      style={{ display: 'none' }}
                    />
                    <div style={{ fontSize: 24 }}>{uploadingImage ? '⏳' : '📁'}</div>
                    <div style={{ fontSize: 12.5, fontWeight: 800, color: THEME.textDark }}>
                      {uploadingImage ? 'جارِ رفع الصورة ومعالجتها على السيرفر...' : 'اضغط هنا لاختيار صورة من جهازك'}
                    </div>
                    <div style={{ fontSize: 11, color: THEME.textSub }}>
                      تدعم الصيغ PNG, JPG, WebP بحجم أقصى 5 ميجابايت. سيتم تحويلها لعنوان عام مناسب لـ FCM.
                    </div>
                  </label>
                </div>
              )}

              {/* MODE 3: Direct URL */}
              {imageInputMode === 'url' && (
                <div>
                  <input
                    type="url"
                    placeholder="https://example.com/photo.jpg"
                    value={campaignForm.imageUrl}
                    onChange={(e) => setCampaignForm((prev) => ({ ...prev, imageUrl: e.target.value }))}
                    style={{
                      width: '100%',
                      boxSizing: 'border-box',
                      padding: '9px 12px',
                      borderRadius: 8,
                      border: `1px solid ${THEME.borderLight}`,
                      background: THEME.bgLight,
                      font: 'inherit',
                      fontSize: 12.5,
                      direction: 'ltr',
                      outline: 'none',
                    }}
                  />
                </div>
              )}

              {/* Currently Selected Image Preview Strip */}
              {campaignForm.imageUrl && (
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    padding: '8px 12px',
                    borderRadius: 8,
                    background: THEME.bgLight,
                    border: `1px solid ${THEME.borderLight}`,
                    gap: 12,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
                    <div style={{ width: 42, height: 42, borderRadius: 6, overflow: 'hidden', flexShrink: 0, background: '#eee' }}>
                      <img
                        src={campaignForm.imageUrl}
                        alt="Selected thumbnail"
                        style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                        onError={(e) => { e.currentTarget.style.display = 'none'; }}
                      />
                    </div>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: 11.5, fontWeight: 800, color: THEME.success }}>
                        ✓ تم اختيار هذه الصورة المصغرة للإشعار
                      </div>
                      <div
                        style={{
                          fontSize: 10.5,
                          color: THEME.textSub,
                          direction: 'ltr',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                          maxWidth: 320,
                        }}
                      >
                        {campaignForm.imageUrl}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setCampaignForm((prev) => ({ ...prev, imageUrl: '' }))}
                    style={{
                      background: '#fee2e2',
                      color: '#b91c1c',
                      border: 'none',
                      borderRadius: 6,
                      padding: '5px 10px',
                      fontSize: 11,
                      fontWeight: 700,
                      cursor: 'pointer',
                      flexShrink: 0,
                    }}
                  >
                    ✕ إزالة الصورة
                  </button>
                </div>
              )}

              {/* Image Display Mode Selector (Thumbnail vs Banner vs Both) */}
              {campaignForm.imageUrl && (
                <div
                  style={{
                    padding: '10px 12px',
                    borderRadius: 8,
                    background: '#f8fafc',
                    border: '1px solid #e2e8f0',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 8,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                    <div style={{ fontSize: 12, fontWeight: 800, color: THEME.textDark }}>
                      طريقة ظهور الصورة في إشعار الموبايل:
                    </div>
                    <span style={{ fontSize: 11, color: THEME.textMuted }}>
                      {campaignForm.imageDisplayMode === 'thumbnail'
                        ? '🖼️ صورة مصغرة فقط (Thumbnail)'
                        : campaignForm.imageDisplayMode === 'banner'
                        ? '🎴 بانر كبير فقط (Banner)'
                        : '✨ كلاهما معاً (أيقونة مصغرة + بانر)'}
                    </span>
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 6 }}>
                    <button
                      type="button"
                      onClick={() => setCampaignForm((prev) => ({ ...prev, imageDisplayMode: 'thumbnail' }))}
                      style={{
                        padding: '8px 10px',
                        borderRadius: 6,
                        border: `1.5px solid ${campaignForm.imageDisplayMode === 'thumbnail' ? THEME.primary : THEME.borderLight}`,
                        background: campaignForm.imageDisplayMode === 'thumbnail' ? THEME.bgLight : '#fff',
                        color: campaignForm.imageDisplayMode === 'thumbnail' ? THEME.primary : THEME.textDark,
                        fontWeight: campaignForm.imageDisplayMode === 'thumbnail' ? 800 : 600,
                        fontSize: 11.5,
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: 6,
                        transition: 'all 0.15s ease',
                      }}
                    >
                      <span>🖼️</span> مصغرة فقط
                    </button>

                    <button
                      type="button"
                      onClick={() => setCampaignForm((prev) => ({ ...prev, imageDisplayMode: 'banner' }))}
                      style={{
                        padding: '8px 10px',
                        borderRadius: 6,
                        border: `1.5px solid ${campaignForm.imageDisplayMode === 'banner' ? THEME.primary : THEME.borderLight}`,
                        background: campaignForm.imageDisplayMode === 'banner' ? THEME.bgLight : '#fff',
                        color: campaignForm.imageDisplayMode === 'banner' ? THEME.primary : THEME.textDark,
                        fontWeight: campaignForm.imageDisplayMode === 'banner' ? 800 : 600,
                        fontSize: 11.5,
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: 6,
                        transition: 'all 0.15s ease',
                      }}
                    >
                      <span>🎴</span> بانر كبير فقط
                    </button>

                    <button
                      type="button"
                      onClick={() => setCampaignForm((prev) => ({ ...prev, imageDisplayMode: 'both' }))}
                      style={{
                        padding: '8px 10px',
                        borderRadius: 6,
                        border: `1.5px solid ${campaignForm.imageDisplayMode === 'both' ? THEME.primary : THEME.borderLight}`,
                        background: campaignForm.imageDisplayMode === 'both' ? THEME.bgLight : '#fff',
                        color: campaignForm.imageDisplayMode === 'both' ? THEME.primary : THEME.textDark,
                        fontWeight: campaignForm.imageDisplayMode === 'both' ? 800 : 600,
                        fontSize: 11.5,
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: 6,
                        transition: 'all 0.15s ease',
                      }}
                    >
                      <span>✨</span> كلاهما معاً
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Schedule & Expiry Row */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              <label style={{ display: 'grid', gap: 6, fontSize: 12, fontWeight: 700, color: THEME.textMuted }}>
                تاريخ ووقت بدء الجدولة
                <input
                  type="datetime-local"
                  value={campaignForm.scheduledAt}
                  onChange={(e) => setCampaignForm((prev) => ({ ...prev, scheduledAt: e.target.value }))}
                  style={{
                    padding: '8px 10px',
                    borderRadius: 8,
                    border: `1px solid ${THEME.borderLight}`,
                    background: THEME.bgLight,
                    font: 'inherit',
                    fontSize: 12,
                  }}
                />
              </label>

              <label style={{ display: 'grid', gap: 6, fontSize: 12, fontWeight: 700, color: THEME.textMuted }}>
                تاريخ انتهاء صلاحية العرض
                <input
                  type="datetime-local"
                  value={campaignForm.expiresAt}
                  onChange={(e) => setCampaignForm((prev) => ({ ...prev, expiresAt: e.target.value }))}
                  style={{
                    padding: '8px 10px',
                    borderRadius: 8,
                    border: `1px solid ${THEME.borderLight}`,
                    background: THEME.bgLight,
                    font: 'inherit',
                    fontSize: 12,
                  }}
                />
              </label>
            </div>

            {/* Priority & Audience Targeting Filters */}
            <div
              style={{
                display: 'grid',
                gap: 12,
                padding: '14px 16px',
                borderRadius: 12,
                border: `1px solid ${THEME.border}`,
                background: '#fff',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                <div style={{ fontSize: 13, fontWeight: 800, color: THEME.textDark }}>
                  🎯 فلاتر استهداف الجمهور (اختياري)
                </div>
                <div
                  style={{
                    fontSize: 12,
                    fontWeight: 800,
                    padding: '4px 10px',
                    borderRadius: 20,
                    background: THEME.successBg,
                    color: THEME.success,
                    border: '1px solid #bbf7d0',
                  }}
                >
                  {estimatingAudience
                    ? 'جارٍ حساب الجمهور...'
                    : estimatedAudienceCount != null
                    ? `الجمهور المطابق المؤهل: ${estimatedAudienceCount.toLocaleString('ar-EG')} عميل`
                    : 'اختر كافيه لحساب الجمهور'}
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 10 }}>
                <label style={{ display: 'grid', gap: 4, fontSize: 11.5, fontWeight: 700, color: THEME.textMuted }}>
                  العلاقة مع الكافيه
                  <select
                    value={campaignForm.audience.cafeRelation}
                    onChange={(e) => setCampaignForm((prev) => ({
                      ...prev,
                      audience: { ...prev.audience, cafeRelation: e.target.value },
                    }))}
                    style={{ padding: '7px 10px', borderRadius: 8, border: `1px solid ${THEME.borderLight}`, background: THEME.bgLight, font: 'inherit', fontSize: 12 }}
                  >
                    <option value="all">جميع العملاء</option>
                    <option value="ordered_from_cafe">طلبوا من الكافيه سابقاً</option>
                    <option value="never_ordered_from_cafe">عملاء جدد (لم يطلبوا منه)</option>
                  </select>
                </label>

                <label style={{ display: 'grid', gap: 4, fontSize: 11.5, fontWeight: 700, color: THEME.textMuted }}>
                  غير نشط منذ (Win-back)
                  <select
                    value={campaignForm.audience.inactiveDays}
                    onChange={(e) => setCampaignForm((prev) => ({
                      ...prev,
                      audience: { ...prev.audience, inactiveDays: e.target.value },
                    }))}
                    style={{ padding: '7px 10px', borderRadius: 8, border: `1px solid ${THEME.borderLight}`, background: THEME.bgLight, font: 'inherit', fontSize: 12 }}
                  >
                    <option value="">بدون تحديد</option>
                    <option value="7">لم يطلب منذ 7 أيام</option>
                    <option value="14">لم يطلب منذ 14 يوماً</option>
                    <option value="30">لم يطلب منذ 30 يوماً</option>
                    <option value="60">لم يطلب منذ 60 يوماً</option>
                  </select>
                </label>

                <label style={{ display: 'grid', gap: 4, fontSize: 11.5, fontWeight: 700, color: THEME.textMuted }}>
                  الحد الأدنى للطلبات (VIP)
                  <select
                    value={campaignForm.audience.minOrdersCount}
                    onChange={(e) => setCampaignForm((prev) => ({
                      ...prev,
                      audience: { ...prev.audience, minOrdersCount: e.target.value },
                    }))}
                    style={{ padding: '7px 10px', borderRadius: 8, border: `1px solid ${THEME.borderLight}`, background: THEME.bgLight, font: 'inherit', fontSize: 12 }}
                  >
                    <option value="">الكل</option>
                    <option value="2">2 طلب فأكثر</option>
                    <option value="5">5 طلبات فأكثر</option>
                    <option value="10">10 طلبات فأكثر (VIP)</option>
                  </select>
                </label>

                <label style={{ display: 'grid', gap: 4, fontSize: 11.5, fontWeight: 700, color: THEME.textMuted }}>
                  نوع الجهاز
                  <select
                    value={campaignForm.audience.platform}
                    onChange={(e) => setCampaignForm((prev) => ({
                      ...prev,
                      audience: { ...prev.audience, platform: e.target.value },
                    }))}
                    style={{ padding: '7px 10px', borderRadius: 8, border: `1px solid ${THEME.borderLight}`, background: THEME.bgLight, font: 'inherit', fontSize: 12 }}
                  >
                    <option value="all">Android + iOS</option>
                    <option value="android">Android فقط</option>
                    <option value="ios">iOS فقط</option>
                  </select>
                </label>

                <label style={{ display: 'grid', gap: 4, fontSize: 11.5, fontWeight: 700, color: THEME.textMuted }}>
                  تسجيل الحساب
                  <select
                    value={campaignForm.audience.registeredWithinDays}
                    onChange={(e) => setCampaignForm((prev) => ({
                      ...prev,
                      audience: { ...prev.audience, registeredWithinDays: e.target.value },
                    }))}
                    style={{ padding: '7px 10px', borderRadius: 8, border: `1px solid ${THEME.borderLight}`, background: THEME.bgLight, font: 'inherit', fontSize: 12 }}
                  >
                    <option value="">كل الحسابات</option>
                    <option value="7">مسجل خلال آخر 7 أيام</option>
                    <option value="30">مسجل خلال آخر 30 يوماً</option>
                  </select>
                </label>

                <label style={{ display: 'grid', gap: 4, fontSize: 11.5, fontWeight: 700, color: THEME.textMuted }}>
                  أولوية الحملة (1-1000)
                  <input
                    type="number"
                    min="1"
                    max="1000"
                    value={campaignForm.priority}
                    onChange={(e) => setCampaignForm((prev) => ({ ...prev, priority: e.target.value }))}
                    style={{
                      padding: '7px 10px',
                      borderRadius: 8,
                      border: `1px solid ${THEME.borderLight}`,
                      background: THEME.bgLight,
                      font: 'inherit',
                      fontSize: 12,
                    }}
                  />
                </label>
              </div>
            </div>

            {/* Test Push Box */}
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                flexWrap: 'wrap',
                padding: '10px 14px',
                borderRadius: 10,
                background: THEME.bgLight,
                border: `1px dashed ${THEME.border}`,
              }}
            >
              <span style={{ fontSize: 12, fontWeight: 800, color: THEME.textDark }}>🧪 إرسال تجريبي قبل الحفظ:</span>
              <input
                type="tel"
                placeholder="رقم هاتف العميل للاختبار (مثال: 010...)"
                value={testPhone}
                onChange={(e) => setTestPhone(e.target.value)}
                style={{
                  flex: 1,
                  minWidth: 180,
                  padding: '7px 10px',
                  borderRadius: 8,
                  border: `1px solid ${THEME.borderLight}`,
                  background: '#fff',
                  font: 'inherit',
                  fontSize: 12,
                }}
              />
              <button
                type="button"
                disabled={sendingTestPush}
                onClick={handleSendTestPush}
                style={{
                  background: THEME.accent,
                  color: '#fff',
                  border: 0,
                  borderRadius: 8,
                  padding: '7px 14px',
                  fontSize: 12,
                  fontWeight: 800,
                  cursor: 'pointer',
                }}
              >
                {sendingTestPush ? 'جارٍ الإرسال...' : 'إرسال تجربة 📲'}
              </button>
            </div>

            {/* Submit Button */}
            <button
              type="submit"
              disabled={saving || !campaignForm.cafeId}
              style={{
                background: THEME.primary,
                color: '#fff',
                border: 0,
                borderRadius: 10,
                padding: '12px 20px',
                fontSize: 14,
                fontWeight: 800,
                cursor: 'pointer',
                marginTop: 8,
                boxShadow: '0 4px 12px rgba(109,76,65,0.2)',
              }}
            >
              {saving ? 'جارٍ الحفظ...' : editingCampaignId ? 'حفظ تعديلات الحملة ✓' : 'حفظ كمسودة حملة 🚀'}
            </button>
          </form>

          {/* Column 2: Interactive Phone Simulator */}
          <div
            style={{
              background: THEME.cardBg,
              borderRadius: 16,
              border: `1px solid ${THEME.border}`,
              padding: 24,
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
            }}
          >
            <div style={{ width: '100%', display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
              <h3 style={{ margin: 0, fontSize: 15, fontWeight: 800, color: THEME.primary }}>
                📱 محاكي شاشة القفل (Live Preview)
              </h3>
              <div style={{ display: 'flex', gap: 6 }}>
                <button
                  type="button"
                  onClick={() => setSimPlatform(simPlatform === 'ios' ? 'android' : 'ios')}
                  style={{
                    border: `1px solid ${THEME.border}`,
                    background: THEME.bgLight,
                    padding: '4px 8px',
                    borderRadius: 6,
                    fontSize: 11,
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  {simPlatform === 'ios' ? ' iOS' : '🤖 Android'}
                </button>
                <button
                  type="button"
                  onClick={() => setSimLang(simLang === 'ar' ? 'en' : 'ar')}
                  style={{
                    border: `1px solid ${THEME.border}`,
                    background: THEME.bgLight,
                    padding: '4px 8px',
                    borderRadius: 6,
                    fontSize: 11,
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  {simLang === 'ar' ? 'العربية' : 'English'}
                </button>
              </div>
            </div>

            {/* Phone Body Frame */}
            <div
              style={{
                width: 290,
                height: 560,
                borderRadius: 44,
                background: '#121212',
                padding: 12,
                boxShadow: '0 20px 40px rgba(0,0,0,0.3), inset 0 0 0 2px #333',
                position: 'relative',
                display: 'flex',
                flexDirection: 'column',
                boxSizing: 'border-box',
              }}
            >
              {/* Screen Screen Wallpaper */}
              <div
                style={{
                  width: '100%',
                  height: '100%',
                  borderRadius: 34,
                  background: 'linear-gradient(180deg, #1f1b24 0%, #302b38 40%, #17141d 100%)',
                  overflow: 'hidden',
                  display: 'flex',
                  flexDirection: 'column',
                  position: 'relative',
                  padding: '16px 14px',
                  boxSizing: 'border-box',
                }}
              >
                {/* Dynamic Island / Notch */}
                <div
                  style={{
                    width: 90,
                    height: 22,
                    background: '#000',
                    borderRadius: 20,
                    margin: '0 auto 20px',
                  }}
                />

                {/* Clock on Lockscreen */}
                <div style={{ textAlign: 'center', color: '#ffffff', marginBottom: 24 }}>
                  <div style={{ fontSize: 11, opacity: 0.8, fontWeight: 600 }}>الأحد، ٢٢ نوفمبر</div>
                  <div style={{ fontSize: 44, fontWeight: 300, letterSpacing: -1, lineHeight: 1.1, marginTop: 4 }}>
                    09:41
                  </div>
                </div>

                {/* Push Notification Card */}
                <div
                  style={{
                    background: 'rgba(255, 255, 255, 0.85)',
                    backdropFilter: 'blur(20px)',
                    WebkitBackdropFilter: 'blur(20px)',
                    borderRadius: 16,
                    padding: 12,
                    boxShadow: '0 8px 24px rgba(0,0,0,0.25)',
                    color: '#1a1a1a',
                    direction: simLang === 'ar' ? 'rtl' : 'ltr',
                    textAlign: simLang === 'ar' ? 'right' : 'left',
                  }}
                >
                  {/* App Icon + Name + Cafe Tag */}
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <div
                        style={{
                          width: 20,
                          height: 20,
                          borderRadius: 6,
                          background: THEME.primary,
                          color: '#fff',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          fontSize: 11,
                          fontWeight: 900,
                        }}
                      >
                        ☕
                      </div>
                      <span style={{ fontSize: 11, fontWeight: 800, color: '#333' }}>CupBack</span>
                      <span style={{ fontSize: 9.5, color: '#666', background: '#ececec', padding: '1px 5px', borderRadius: 4 }}>
                        {selectedCafeObj?.nameAr || 'كافيه الشريك'}
                      </span>
                    </div>
                    <span style={{ fontSize: 10, color: '#888' }}>الآن</span>
                  </div>

                  {/* Title & Body + Small Thumbnail (صورة مصغرة للإشعار) */}
                  <div style={{ display: 'flex', gap: 10, alignItems: 'flex-start', justifyContent: 'space-between' }}>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <h4 style={{ margin: '0 0 3px', fontSize: 12.5, fontWeight: 800, color: '#111', lineHeight: 1.3 }}>
                        {simLang === 'en' && campaignForm.titleEn
                          ? campaignForm.titleEn
                          : campaignForm.title || (simLang === 'ar' ? 'عنوان الإشعار التسويقي...' : 'Notification Title...')}
                      </h4>

                      <p style={{ margin: 0, fontSize: 11.5, color: '#444', lineHeight: 1.4 }}>
                        {simLang === 'en' && campaignForm.bodyEn
                          ? campaignForm.bodyEn
                          : campaignForm.body || (simLang === 'ar' ? 'نص العرض الترويجي سيظهر هنا للعميل فور الإرسال...' : 'Campaign body message appears here...')}
                      </p>
                    </div>

                    {campaignForm.imageUrl && (campaignForm.imageDisplayMode === 'thumbnail' || campaignForm.imageDisplayMode === 'both') && (
                      <div
                        style={{
                          width: 44,
                          height: 44,
                          borderRadius: 8,
                          overflow: 'hidden',
                          flexShrink: 0,
                          border: '1px solid rgba(0,0,0,0.1)',
                          background: '#f1f1f1',
                          boxShadow: '0 1px 3px rgba(0,0,0,0.06)',
                        }}
                        title="صورة الإشعار المصغرة"
                      >
                        <img
                          src={campaignForm.imageUrl}
                          alt="Thumbnail"
                          style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
                          onError={(e) => { e.currentTarget.style.display = 'none'; }}
                        />
                      </div>
                    )}
                  </div>

                  {/* Discount Offer Pill */}
                  {selectedOfferObj && (
                    <div
                      style={{
                        marginTop: 8,
                        background: '#fef3c7',
                        border: '1px solid #fde68a',
                        borderRadius: 6,
                        padding: '3px 8px',
                        fontSize: 10.5,
                        color: '#92400e',
                        fontWeight: 700,
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 4,
                      }}
                    >
                      🏷️ كود: {selectedOfferObj.code} (خصم {selectedOfferObj.discountValue}{selectedOfferObj.discountType === 'percentage' ? '%' : ' ج.م'})
                    </div>
                  )}

                  {/* Rich Image Preview in Simulator */}
                  {campaignForm.imageUrl && (campaignForm.imageDisplayMode === 'banner' || campaignForm.imageDisplayMode === 'both') && (
                    <div style={{ marginTop: 8, borderRadius: 8, overflow: 'hidden', maxHeight: 110, border: '1px solid #eee' }}>
                      <img
                        src={campaignForm.imageUrl}
                        alt="Banner preview"
                        style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
                        onError={(e) => { e.currentTarget.style.display = 'none'; }}
                      />
                    </div>
                  )}
                </div>

                {/* Bottom Torch & Camera Lockscreen Buttons */}
                <div style={{ marginTop: 'auto', display: 'flex', justifyContent: 'space-between', padding: '0 8px 8px' }}>
                  <div style={{ width: 36, height: 36, borderRadius: '50%', background: 'rgba(255,255,255,0.2)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 14 }}>
                    🔦
                  </div>
                  <div style={{ width: 36, height: 36, borderRadius: '50%', background: 'rgba(255,255,255,0.2)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 14 }}>
                    📷
                  </div>
                </div>
              </div>
            </div>

            <div style={{ marginTop: 14, fontSize: 11.5, color: THEME.textSub, textAlign: 'center', lineHeight: 1.5 }}>
              🛡️ الإشعار يراعي فترات التهدئة ({formatCooldownHours(policy?.cafeCooldownHours || 24)} بين إشعارات الكافيه الواحد) وسقف {policy?.pushDailyLimit || 4} إشعارات يومياً للعميل.
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* TAB 3: COHORT PLANNING (تخطيط وتوزيع النوافذ اليومية) */}
      {/* ========================================================================= */}
      {activeTab === 'cohort' && (
        <div style={{ display: 'grid', gap: 20 }}>
          <div
            style={{
              background: THEME.cardBg,
              padding: 24,
              borderRadius: 16,
              border: `1px solid ${THEME.border}`,
            }}
          >
            <h2 style={{ margin: '0 0 6px', fontSize: 18, fontWeight: 800, color: THEME.primary }}>
              🗓️ جدولة وتوزيع النوافذ المتوازنة (Cohort Windows)
            </h2>
            <p style={{ margin: '0 0 16px', fontSize: 13, color: THEME.textMuted, lineHeight: 1.6 }}>
              توزيع العملاء بالتساوي على مدار اليوم بتوقيت القاهرة ({policy?.cohortWindowsPerDay || 4} نوافذ)، مع ضمان عدم إرسال أكثر من إشعار للعميل في نفس النافذة ومنع أي تضارب بين الكافيهات.
            </p>

            <form onSubmit={handlePreviewPlan} style={{ display: 'grid', gap: 16 }}>
              <div style={{ display: 'flex', gap: 16, alignItems: 'flex-end', flexWrap: 'wrap' }}>
                <label style={{ display: 'grid', gap: 6, fontSize: 12.5, fontWeight: 700, color: THEME.textMuted }}>
                  تاريخ الخطة (بتوقيت القاهرة Africa/Cairo)
                  <input
                    type="date"
                    required
                    value={cairoDate}
                    onChange={(e) => setCairoDate(e.target.value)}
                    style={{
                      padding: '9px 12px',
                      borderRadius: 8,
                      border: `1px solid ${THEME.borderLight}`,
                      background: THEME.bgLight,
                      font: 'inherit',
                      fontSize: 13,
                    }}
                  />
                </label>

                <button
                  type="submit"
                  disabled={saving || !selectedCampaignIds.length}
                  style={{
                    background: THEME.primary,
                    color: '#fff',
                    border: 0,
                    borderRadius: 8,
                    padding: '10px 18px',
                    fontSize: 13,
                    fontWeight: 800,
                    cursor: 'pointer',
                  }}
                >
                  {saving ? 'جارٍ التحليل...' : 'معاينة خطة التوزيع (Dry-Run) 🔍'}
                </button>
              </div>

              {/* Campaign Checkboxes to include */}
              <div>
                <div style={{ fontSize: 12.5, fontWeight: 700, color: THEME.textMuted, marginBottom: 8 }}>
                  اختر الحملات المراد جدولتها في هذا اليوم ({selectedCampaignIds.length} محددة):
                </div>
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fill, minmax(260px, 1fr))',
                    gap: 10,
                    maxHeight: 220,
                    overflowY: 'auto',
                    border: `1px solid ${THEME.borderLight}`,
                    padding: 12,
                    borderRadius: 10,
                    background: THEME.bgLight,
                  }}
                >
                  {campaigns.map((camp) => {
                    const isSelected = selectedCampaignIds.includes(camp.id);
                    const isLocked = ['scheduled', 'running', 'completed', 'cancelled'].includes(camp.status);
                    return (
                      <label
                        key={camp.id}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 8,
                          padding: 8,
                          borderRadius: 8,
                          background: isSelected ? '#fff' : 'transparent',
                          border: `1px solid ${isSelected ? THEME.primary : 'transparent'}`,
                          cursor: isLocked ? 'not-allowed' : 'pointer',
                          opacity: isLocked ? 0.6 : 1,
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={isSelected}
                          disabled={isLocked}
                          onChange={(e) => {
                            if (e.target.checked) {
                              setSelectedCampaignIds((prev) => [...new Set([...prev, camp.id])]);
                            } else {
                              setSelectedCampaignIds((prev) => prev.filter((id) => id !== camp.id));
                            }
                          }}
                        />
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <strong style={{ fontSize: 12, display: 'block', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                            {camp.title}
                          </strong>
                          <span style={{ fontSize: 11, color: THEME.textSub }}>{camp.cafeName || camp.cafeId} ({STATUS_MAP[camp.status]?.label || camp.status})</span>
                        </div>
                      </label>
                    );
                  })}
                </div>
              </div>
            </form>

            {/* Plan Preview Result Card */}
            {planResult && (
              <div
                style={{
                  marginTop: 20,
                  padding: 20,
                  borderRadius: 14,
                  background: THEME.bgLight,
                  border: `1px solid ${THEME.border}`,
                  display: 'grid',
                  gap: 14,
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap' }}>
                  <div>
                    <h3 style={{ margin: 0, fontSize: 16, fontWeight: 800, color: THEME.primary }}>
                      📊 نتيجة معاينة التوزيع: {planResult.expectedRecipientCount} مستلم متوقع
                    </h3>
                    <span style={{ fontSize: 12, color: THEME.textSub }}>
                      تم استبعاد {planResult.excludedCount} عميل وفقاً لحدود التكرار وفترات التهدئة.
                    </span>
                  </div>
                  <button
                    type="button"
                    disabled={saving || (planResult.truncated && !confirmTruncatedPlan)}
                    onClick={handleSaveCohortPlan}
                    style={{
                      background: (planResult.truncated && !confirmTruncatedPlan) ? '#9ca3af' : THEME.success,
                      color: '#fff',
                      border: 0,
                      borderRadius: 8,
                      padding: '10px 18px',
                      fontSize: 13,
                      fontWeight: 800,
                      cursor: (planResult.truncated && !confirmTruncatedPlan) ? 'not-allowed' : 'pointer',
                    }}
                  >
                    اعتماد وحفظ الخطة المقترحة ✓
                  </button>
                </div>
                {planResult.truncated && (
                  <div
                    style={{
                      background: '#fffbeb',
                      border: '1px solid #f59e0b',
                      borderRadius: 8,
                      padding: '10px 14px',
                      color: '#92400e',
                      fontSize: 12.5,
                      display: 'grid',
                      gap: 8,
                    }}
                  >
                    <strong>
                      ⚠️ تنبيه اقتطاع الجمهور: النتائج تجاوزت الحد الأقصى (50,000 صف)، لذا شملت الخطة أصحاب الكافيهات المفضلة وأول 50,000 صف فقط.
                    </strong>
                    <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontWeight: 700 }}>
                      <input
                        type="checkbox"
                        checked={confirmTruncatedPlan}
                        onChange={(e) => setConfirmTruncatedPlan(e.target.checked)}
                      />
                      أؤكد رغبتي في اعتماد وحفظ الخطة الجزئية (أو سأقوم بتضييق فلاتر الجمهور).
                    </label>
                  </div>
                )}

                {/* Cafe breakdown */}
                <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
                  {Object.entries(planResult.countsByCafe || {}).map(([cId, count]) => (
                    <div
                      key={cId}
                      style={{
                        background: '#fff',
                        padding: '6px 12px',
                        borderRadius: 8,
                        border: `1px solid ${THEME.borderLight}`,
                        fontSize: 12,
                        fontWeight: 700,
                      }}
                    >
                      ☕ {cafes.find((c) => c.cafeId === cId)?.nameAr || cId}: <span style={{ color: THEME.primary }}>{count} مستلم</span>
                    </div>
                  ))}
                </div>

                {/* Windows strip */}
                <div style={{ fontSize: 11.5, color: THEME.textMuted }}>
                  <b>نوافذ الإرسال المحددة:</b> {(planResult.windows || []).map((w) => w.id).join(' | ')}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* TAB 4: TELEMETRY & DELIVERY LOGS (التحليلات وسجل محاولات الإرسال) */}
      {/* ========================================================================= */}
      {activeTab === 'telemetry' && (
        <div style={{ display: 'grid', gap: 20 }}>
          {/* Summary Strip */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 12 }}>
            <div style={{ background: THEME.cardBg, padding: 16, borderRadius: 14, border: `1px solid ${THEME.border}` }}>
              <span style={{ fontSize: 12, fontWeight: 700, color: THEME.textMuted }}>إجمالي الإرسال اليوم</span>
              <div style={{ fontSize: 24, fontWeight: 900, color: THEME.primary, marginTop: 4 }}>
                {(telemetry?.exposureCounts || []).reduce((acc, row) => acc + (row.count || 0), 0)}
              </div>
              <span style={{ fontSize: 11, color: THEME.textSub }}>رسائل Push و In-App مسجلة</span>
            </div>

            <div style={{ background: THEME.cardBg, padding: 16, borderRadius: 14, border: `1px solid ${THEME.border}` }}>
              <span style={{ fontSize: 12, fontWeight: 700, color: THEME.textMuted }}>معدل نجاح المزود (FCM)</span>
              <div style={{ fontSize: 24, fontWeight: 900, color: THEME.success, marginTop: 4 }}>
                {telemetry?.fcmSuccessRate != null ? `${telemetry.fcmSuccessRate}%` : '—'}
              </div>
              <span style={{ fontSize: 11, color: THEME.textSub }}>
                {telemetry?.attemptStats?.total > 0
                  ? `${telemetry.attemptStats.accepted} ناجحة من أصل ${telemetry.attemptStats.total} محاولة (آخر 30 يوم)`
                  : 'لا توجد محاولات إرسال مسجلة بعد'}
              </span>
            </div>

            <div style={{ background: THEME.cardBg, padding: 16, borderRadius: 14, border: `1px solid ${THEME.border}` }}>
              <span style={{ fontSize: 12, fontWeight: 700, color: THEME.textMuted }}>سقف اليوم للعميل الواحد</span>
              <div style={{ fontSize: 24, fontWeight: 900, color: THEME.accent, marginTop: 4 }}>
                {policy?.pushDailyLimit || 4} إشعارات
              </div>
              <span style={{ fontSize: 11, color: THEME.textSub }}>حماية من السبام بتوقيت القاهرة</span>
            </div>

            <div style={{ background: THEME.cardBg, padding: 16, borderRadius: 14, border: `1px solid ${THEME.border}` }}>
              <span style={{ fontSize: 12, fontWeight: 700, color: THEME.textMuted }}>فترة تبريد الكافيه</span>
              <div style={{ fontSize: 20, fontWeight: 900, color: THEME.primary, marginTop: 6 }}>
                {formatCooldownHours(policy?.cafeCooldownHours ?? 240)}
              </div>
              <span style={{ fontSize: 11, color: THEME.textSub }}>بين أي رسالتين من نفس الفرع</span>
            </div>

            <div style={{ background: THEME.cardBg, padding: 16, borderRadius: 14, border: `1px solid ${THEME.border}` }}>
              <span style={{ fontSize: 12, fontWeight: 700, color: THEME.textMuted }}>طابور الإرسال وحماية الـ VPS</span>
              <div style={{ fontSize: 24, fontWeight: 900, color: THEME.info, marginTop: 4 }}>
                {(telemetry?.queueSummary?.queued || 0) + (telemetry?.queueSummary?.deferred || 0)} في الانتظار
              </div>
              <span style={{ fontSize: 11, color: THEME.textSub }}>
                سقف {telemetry?.queueSummary?.maxPerMinute || 300}/دقيقة | طلبات حية (1د): {telemetry?.queueSummary?.liveOrders1m || 0}
              </span>
            </div>
          </div>

          {/* Recent Delivery Attempts Table */}
          <div
            style={{
              background: THEME.cardBg,
              padding: 20,
              borderRadius: 16,
              border: `1px solid ${THEME.border}`,
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginBottom: 14 }}>
              <h3 style={{ margin: 0, fontSize: 16, fontWeight: 800, color: THEME.primary }}>
                📋 آخر محاولات الإرسال الفعلية (سجل FCM)
              </h3>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <select
                  value={telemetryStatusFilter}
                  onChange={(e) => setTelemetryStatusFilter(e.target.value)}
                  style={{ padding: '6px 10px', borderRadius: 8, border: `1px solid ${THEME.borderLight}`, background: THEME.bgLight, font: 'inherit', fontSize: 12 }}
                >
                  <option value="ALL">كل المحاولات ({telemetry?.recentAttempts?.length || 0})</option>
                  <option value="accepted">ناجحة فقط</option>
                  <option value="failed">فاشلة مؤقتاً</option>
                  <option value="rejected">مرفوضة (توكن غير صالح)</option>
                </select>
                <button
                  type="button"
                  disabled={busy}
                  onClick={loadData}
                  style={{
                    padding: '6px 12px',
                    borderRadius: 8,
                    border: `1px solid ${THEME.border}`,
                    background: '#fff',
                    color: THEME.primary,
                    fontSize: 12,
                    fontWeight: 800,
                    cursor: 'pointer',
                  }}
                >
                  تحديث 🔄
                </button>
              </div>
            </div>
            {(!telemetry?.recentAttempts || telemetry.recentAttempts.length === 0) ? (
              <div style={{ padding: 24, textAlign: 'center', color: THEME.textMuted, fontSize: 13 }}>
                لا توجد سجلات محاولات إرسال حديثة حتى الآن.
              </div>
            ) : (
              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12 }}>
                  <thead>
                    <tr style={{ background: THEME.bgLight, borderBottom: `1px solid ${THEME.border}` }}>
                      <th style={{ padding: '10px 12px', textAlign: 'right' }}>الحملة</th>
                      <th style={{ padding: '10px 12px', textAlign: 'right' }}>الكافيه</th>
                      <th style={{ padding: '10px 12px', textAlign: 'right' }}>حالة المزود</th>
                      <th style={{ padding: '10px 12px', textAlign: 'right' }}>التفاصيل / المعرف</th>
                      <th style={{ padding: '10px 12px', textAlign: 'right' }}>التوقيت</th>
                    </tr>
                  </thead>
                  <tbody>
                    {telemetry.recentAttempts
                      .filter((row) => telemetryStatusFilter === 'ALL' || row.providerStatus === telemetryStatusFilter)
                      .map((row) => {
                        const statusInfo = row.providerStatus === 'accepted'
                          ? { label: 'تم التسليم ✓', bg: THEME.successBg, color: THEME.success }
                          : row.providerStatus === 'rejected'
                          ? { label: 'توكن مرفوض ✕', bg: THEME.dangerBg, color: THEME.danger }
                          : { label: 'فشل الإرسال ⚠️', bg: THEME.warningBg, color: THEME.warning };
                        const friendlyError = row.errorCode === 'messaging/invalid-argument'
                          ? 'توكن الجهاز غير صالح (تم تعطيله)'
                          : row.errorCode === 'messaging/registration-token-not-registered'
                          ? 'التطبيق محذوف أو التوكن منتهي'
                          : row.errorCode === 'messaging/invalid-registration-token'
                          ? 'صيغة التوكن غير صالحة'
                          : row.errorCode;
                        const shortMsgId = row.providerMessageId
                          ? row.providerMessageId.split('/').pop()
                          : '—';
                        return (
                          <tr key={row.id} style={{ borderBottom: `1px solid ${THEME.borderLight}` }}>
                            <td style={{ padding: '10px 12px', fontWeight: 700 }}>{row.campaignTitle || '—'}</td>
                            <td style={{ padding: '10px 12px' }}>{row.cafeName || '—'}</td>
                            <td style={{ padding: '10px 12px' }}>
                              <span
                                style={{
                                  background: statusInfo.bg,
                                  color: statusInfo.color,
                                  padding: '3px 8px',
                                  borderRadius: 6,
                                  fontWeight: 800,
                                  fontSize: 11.5,
                                }}
                              >
                                {statusInfo.label}
                              </span>
                            </td>
                            <td
                              style={{ padding: '10px 12px', color: row.errorCode ? THEME.danger : THEME.textSub }}
                              title={row.errorCode || row.providerMessageId || ''}
                            >
                              {friendlyError || <span style={{ direction: 'ltr', display: 'inline-block', fontFamily: 'monospace', fontSize: 11 }}>{shortMsgId}</span>}
                            </td>
                            <td style={{ padding: '10px 12px', color: THEME.textSub }}>
                              {new Date(row.attemptedAt).toLocaleString('ar-EG')}
                            </td>
                          </tr>
                        );
                      })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* TAB 5: POLICY & CAFE COORDINATES (سياسة الإرسال وإحداثيات الفروع) */}
      {/* ========================================================================= */}
      {activeTab === 'policy' && (
        <div style={{ display: 'grid', gap: 20 }}>
          {/* Policy Settings Form */}
          {policy && (
            <form
              onSubmit={handleSavePolicy}
              style={{
                background: THEME.cardBg,
                padding: 24,
                borderRadius: 16,
                border: `1px solid ${THEME.border}`,
                display: 'grid',
                gap: 16,
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div>
                  <h3 style={{ margin: 0, fontSize: 17, fontWeight: 800, color: THEME.primary }}>
                    ⚙️ ضوابط وسياسات الإرسال (Smart Marketing Policy)
                  </h3>
                  <small style={{ color: THEME.textSub }}>إصدار السياسة الحالي: v{policy.version}</small>
                </div>
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 800, cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={policy.enabled}
                    onChange={(e) => setPolicy((prev) => ({ ...prev, enabled: e.target.checked }))}
                  />
                  محرك التسويق مفعل
                </label>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 14 }}>
                <label style={{ display: 'grid', gap: 6, fontSize: 12, fontWeight: 700, color: THEME.textMuted }}>
                  سقف إشعارات Push اليومية لكل عميل (1-24)
                  <input
                    type="number"
                    min="1"
                    max="24"
                    value={policy.pushDailyLimit}
                    onChange={(e) => setPolicy((prev) => ({ ...prev, pushDailyLimit: e.target.value }))}
                    style={{ padding: '8px 10px', borderRadius: 8, border: `1px solid ${THEME.borderLight}` }}
                  />
                </label>

                <label style={{ display: 'grid', gap: 6, fontSize: 12, fontWeight: 700, color: THEME.textMuted }}>
                  الحد اليومي للحملة من كل كافيه (1-10,000 مستلم)
                  <input
                    type="number"
                    min="1"
                    max="10000"
                    value={policy.cafeDailyPushLimit}
                    onChange={(e) => setPolicy((prev) => ({ ...prev, cafeDailyPushLimit: e.target.value }))}
                    style={{ padding: '8px 10px', borderRadius: 8, border: `1px solid ${THEME.borderLight}` }}
                  />
                </label>

                <label style={{ display: 'grid', gap: 6, fontSize: 12, fontWeight: 700, color: THEME.textMuted }}>
                  أقل فاصل بين إشعارين للعميل (ساعة، 1-24)
                  <input
                    type="number"
                    min="1"
                    max="24"
                    value={policy.minGapHours}
                    onChange={(e) => setPolicy((prev) => ({ ...prev, minGapHours: e.target.value }))}
                    style={{ padding: '8px 10px', borderRadius: 8, border: `1px solid ${THEME.borderLight}` }}
                  />
                </label>

                <label style={{ display: 'grid', gap: 6, fontSize: 12, fontWeight: 700, color: THEME.textMuted }}>
                  فترة تهدئة الكافيه نفسه (ساعة، 24 = يوم واحد، 240 = 10 أيام)
                  <input
                    type="number"
                    min="0"
                    max="2160"
                    value={policy.cafeCooldownHours}
                    onChange={(e) => setPolicy((prev) => ({ ...prev, cafeCooldownHours: e.target.value }))}
                    style={{ padding: '8px 10px', borderRadius: 8, border: `1px solid ${THEME.borderLight}` }}
                  />
                </label>

                <label style={{ display: 'grid', gap: 6, fontSize: 12, fontWeight: 700, color: THEME.textMuted }}>
                  عدد نوافذ التخطيط في اليوم (1-24)
                  <input
                    type="number"
                    min="1"
                    max="24"
                    value={policy.cohortWindowsPerDay}
                    onChange={(e) => setPolicy((prev) => ({ ...prev, cohortWindowsPerDay: e.target.value }))}
                    style={{ padding: '8px 10px', borderRadius: 8, border: `1px solid ${THEME.borderLight}` }}
                  />
                </label>

                <label style={{ display: 'grid', gap: 6, fontSize: 12, fontWeight: 700, color: THEME.textMuted }}>
                  تبريد عروض الـ In-App (ساعة)
                  <input
                    type="number"
                    min="0"
                    max="2160"
                    value={policy.inAppCooldownHours}
                    onChange={(e) => setPolicy((prev) => ({ ...prev, inAppCooldownHours: e.target.value }))}
                    style={{ padding: '8px 10px', borderRadius: 8, border: `1px solid ${THEME.borderLight}` }}
                  />
                </label>

                <label style={{ display: 'grid', gap: 6, fontSize: 12, fontWeight: 700, color: THEME.textMuted }}>
                  نصف قطر العروض القريبة الافتراضي (متر)
                  <input
                    type="number"
                    min="50"
                    max="50000"
                    value={policy.nearbyRadiusMeters}
                    onChange={(e) => setPolicy((prev) => ({ ...prev, nearbyRadiusMeters: e.target.value }))}
                    style={{ padding: '8px 10px', borderRadius: 8, border: `1px solid ${THEME.borderLight}` }}
                  />
                </label>
              </div>

              <button
                type="submit"
                disabled={saving}
                style={{
                  background: THEME.primary,
                  color: '#fff',
                  border: 0,
                  borderRadius: 8,
                  padding: '10px 18px',
                  fontWeight: 800,
                  fontSize: 13,
                  cursor: 'pointer',
                  justifySelf: 'start',
                  marginTop: 6,
                }}
              >
                {saving ? 'جارٍ الحفظ...' : 'حفظ تعديلات السياسة ✓'}
              </button>
            </form>
          )}

          {/* Branch Coordinates & Geofencing Management */}
          <div
            style={{
              background: THEME.cardBg,
              padding: 24,
              borderRadius: 16,
              border: `1px solid ${THEME.border}`,
              display: 'grid',
              gap: 16,
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
              <div>
                <h3 style={{ margin: 0, fontSize: 17, fontWeight: 800, color: THEME.primary }}>
                  📍 إحداثيات ونطاقات فروع الكافيهات (Geofence Configuration)
                </h3>
                <p style={{ margin: '4px 0 0', fontSize: 12, color: THEME.textSub }}>
                  تطبيق العميل يقوم بتحميل هذه الإحداثيات وحساب المسافة محلياً على الهاتف لحماية خصوصية الموقع التامة.
                </p>
              </div>

              {/* Cafe Search in coordinates */}
              <input
                type="text"
                placeholder="ابحث باسم الكافيه..."
                value={cafeSearch}
                onChange={(e) => setCafeSearch(e.target.value)}
                style={{
                  padding: '6px 12px',
                  borderRadius: 8,
                  border: `1px solid ${THEME.borderLight}`,
                  background: THEME.bgLight,
                  fontSize: 12,
                  outline: 'none',
                }}
              />
            </div>

            <div style={{ display: 'grid', gap: 12 }}>
              {cafes
                .filter((c) => !cafeSearch.trim() || (c.nameAr || c.cafeId).toLowerCase().includes(cafeSearch.trim().toLowerCase()))
                .map((c) => {
                  const draft = cafeDrafts[c.cafeId] || {};
                  return (
                    <div
                      key={c.cafeId}
                      style={{
                        border: `1px solid ${THEME.borderLight}`,
                        borderRadius: 12,
                        padding: 14,
                        display: 'grid',
                        gridTemplateColumns: 'minmax(180px, 1.2fr) repeat(3, minmax(130px, 1fr)) auto',
                        gap: 12,
                        alignItems: 'end',
                        background: THEME.bgLight,
                      }}
                    >
                      <div>
                        <strong style={{ fontSize: 13, color: THEME.textDark }}>{c.nameAr || c.cafeId}</strong>
                        <small style={{ display: 'block', color: THEME.textSub, fontSize: 11 }}>كود: {c.cafeId}</small>
                      </div>

                      <label style={{ display: 'grid', gap: 4, fontSize: 11.5, fontWeight: 700, color: THEME.textMuted }}>
                        Latitude (خط العرض)
                        <input
                          type="number"
                          step="0.000001"
                          placeholder="مثال: 30.0444"
                          value={draft.latitude ?? ''}
                          onChange={(e) =>
                            setCafeDrafts((prev) => ({
                              ...prev,
                              [c.cafeId]: { ...prev[c.cafeId], latitude: e.target.value },
                            }))
                          }
                          style={{
                            padding: '7px 10px',
                            borderRadius: 6,
                            border: `1px solid ${THEME.borderLight}`,
                            background: '#fff',
                            font: 'inherit',
                            fontSize: 12,
                          }}
                        />
                      </label>

                      <label style={{ display: 'grid', gap: 4, fontSize: 11.5, fontWeight: 700, color: THEME.textMuted }}>
                        Longitude (خط الطول)
                        <input
                          type="number"
                          step="0.000001"
                          placeholder="مثال: 31.2357"
                          value={draft.longitude ?? ''}
                          onChange={(e) =>
                            setCafeDrafts((prev) => ({
                              ...prev,
                              [c.cafeId]: { ...prev[c.cafeId], longitude: e.target.value },
                            }))
                          }
                          style={{
                            padding: '7px 10px',
                            borderRadius: 6,
                            border: `1px solid ${THEME.borderLight}`,
                            background: '#fff',
                            font: 'inherit',
                            fontSize: 12,
                          }}
                        />
                      </label>

                      <label style={{ display: 'grid', gap: 4, fontSize: 11.5, fontWeight: 700, color: THEME.textMuted }}>
                        النطاق (متر، افتراضي: 200)
                        <input
                          type="number"
                          step="1"
                          min="50"
                          max="50000"
                          placeholder="200"
                          value={draft.nearbyRadiusMeters ?? ''}
                          onChange={(e) =>
                            setCafeDrafts((prev) => ({
                              ...prev,
                              [c.cafeId]: { ...prev[c.cafeId], nearbyRadiusMeters: e.target.value },
                            }))
                          }
                          style={{
                            padding: '7px 10px',
                            borderRadius: 6,
                            border: `1px solid ${THEME.borderLight}`,
                            background: '#fff',
                            font: 'inherit',
                            fontSize: 12,
                          }}
                        />
                      </label>

                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => handleSaveCafeLocation(c.cafeId)}
                        style={{
                          background: THEME.primary,
                          color: '#fff',
                          border: 0,
                          borderRadius: 6,
                          padding: '8px 14px',
                          fontSize: 12,
                          fontWeight: 700,
                          cursor: 'pointer',
                        }}
                      >
                        حفظ
                      </button>
                    </div>
                  );
                })}
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* AUDIENCE PREVIEW MODAL (معاينة وتحليل الجمهور بالألوان والنسب) */}
      {/* ========================================================================= */}
      {audienceModalCampaign && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(0,0,0,0.6)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 9999,
            padding: 16,
          }}
        >
          <div
            style={{
              background: '#fff',
              borderRadius: 16,
              width: '100%',
              maxWidth: 580,
              padding: 24,
              boxShadow: '0 20px 40px rgba(0,0,0,0.2)',
              display: 'grid',
              gap: 16,
              position: 'relative',
            }}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div>
                <h3 style={{ margin: 0, fontSize: 17, fontWeight: 800, color: THEME.primary }}>
                  👥 فحص وتدقيق جمهور ومستلمي الحملة
                </h3>
                <span style={{ fontSize: 12, color: THEME.textSub }}>
                  حملة: {audienceModalCampaign.title} ({audienceModalCampaign.cafeName || audienceModalCampaign.cafeId})
                </span>
              </div>
              <button
                onClick={() => setAudienceModalCampaign(null)}
                style={{ border: 0, background: 'none', cursor: 'pointer', fontSize: 18, color: THEME.textSub }}
              >
                ✕
              </button>
            </div>

            {/* Modal Subtabs */}
            <div style={{ display: 'flex', gap: 8, borderBottom: `1px solid ${THEME.borderLight}`, paddingBottom: 8 }}>
              <button
                type="button"
                onClick={() => setAudienceModalTab('recipients')}
                style={{
                  background: audienceModalTab === 'recipients' ? THEME.primary : 'none',
                  color: audienceModalTab === 'recipients' ? '#fff' : THEME.textMuted,
                  border: 0,
                  borderRadius: 6,
                  padding: '6px 14px',
                  fontSize: 12.5,
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                📋 سجل المستلمين والطلبات خلال 4 ساعات ({recipientsTotal || campaignRecipientsList.length})
              </button>
              <button
                type="button"
                onClick={() => setAudienceModalTab('reasons')}
                style={{
                  background: audienceModalTab === 'reasons' ? THEME.primary : 'none',
                  color: audienceModalTab === 'reasons' ? '#fff' : THEME.textMuted,
                  border: 0,
                  borderRadius: 6,
                  padding: '6px 14px',
                  fontSize: 12.5,
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                🔍 فحص الأهلية والاستبعاد (Eligibility)
              </button>
            </div>

            {loadingAudience ? (
              <div style={{ padding: 40, textAlign: 'center', color: THEME.textMuted }}>
                جارٍ فحص شرائح العملاء والموافقات وسجلات الإرسال...
              </div>
            ) : audienceModalTab === 'recipients' ? (
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10, gap: 8, flexWrap: 'wrap' }}>
                  <select
                    value={recipientsStatusFilter}
                    onChange={(e) => fetchRecipientsPage(audienceModalCampaign.id, 1, e.target.value)}
                    style={{ padding: '6px 10px', borderRadius: 8, border: `1px solid ${THEME.borderLight}`, background: THEME.bgLight, font: 'inherit', fontSize: 12 }}
                  >
                    <option value="ALL">كل الحالات ({recipientsTotal})</option>
                    <option value="accepted">تم التسليم لـ FCM</option>
                    <option value="opened">تم فتح الإشعار</option>
                    <option value="queued">في الانتظار</option>
                    <option value="deferred">مؤجل</option>
                    <option value="rejected">مرفوض</option>
                    <option value="skipped">تم تخطيه</option>
                  </select>
                  {campaignRecipientsList.length > 0 && (
                    <button
                      type="button"
                      onClick={exportRecipientsCsv}
                      style={{
                        padding: '6px 12px',
                        borderRadius: 8,
                        border: `1px solid ${THEME.border}`,
                        background: '#fff',
                        color: THEME.primary,
                        fontSize: 12,
                        fontWeight: 800,
                        cursor: 'pointer',
                      }}
                    >
                      تصدير CSV 📥
                    </button>
                  )}
                  {recipientsTotal > 50 && (
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12 }}>
                      <button
                        type="button"
                        disabled={recipientsPage <= 1}
                        onClick={() => fetchRecipientsPage(audienceModalCampaign.id, recipientsPage - 1, recipientsStatusFilter)}
                        style={{ padding: '4px 10px', borderRadius: 6, border: `1px solid ${THEME.border}`, background: '#fff', cursor: 'pointer' }}
                      >
                        السابق
                      </button>
                      <span>صفحة {recipientsPage} من {Math.ceil(recipientsTotal / 50)}</span>
                      <button
                        type="button"
                        disabled={recipientsPage >= Math.ceil(recipientsTotal / 50)}
                        onClick={() => fetchRecipientsPage(audienceModalCampaign.id, recipientsPage + 1, recipientsStatusFilter)}
                        style={{ padding: '4px 10px', borderRadius: 6, border: `1px solid ${THEME.border}`, background: '#fff', cursor: 'pointer' }}
                      >
                        التالي
                      </button>
                    </div>
                  )}
                </div>
                {campaignRecipientsList.length === 0 ? (
                  <div style={{ padding: 30, textAlign: 'center', color: THEME.textMuted }}>
                    لا يوجد مستلمون مسجلون في هذه الحملة حتى الآن (الحملة لا تزال مسودة أو لم يتم اعتماد خطتها).
                  </div>
                ) : (
                  <div style={{ display: 'grid', gap: 8, maxHeight: 360, overflowY: 'auto' }}>
                    {campaignRecipientsList.map((recip) => (
                      <div
                        key={recip.id}
                        style={{
                          padding: '10px 14px',
                          borderRadius: 8,
                          background: recip.hasOrderedWithin4h ? '#f0fdf4' : THEME.bgLight,
                          border: `1px solid ${recip.hasOrderedWithin4h ? '#86efac' : THEME.borderLight}`,
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          flexWrap: 'wrap',
                          gap: 8,
                        }}
                      >
                        <div>
                          <strong style={{ fontSize: 13, color: THEME.textDark }}>
                            👤 {recip.customerName || 'عميل المسابقة/التطبيق'}
                          </strong>
                          <div style={{ fontSize: 11.5, color: THEME.textMuted, marginTop: 2 }}>
                            📱 {recip.customerPhone || 'مسجل بدون رقم'} | 🕒 موعد الجدولة: {recip.plannedSendAt ? new Date(recip.plannedSendAt).toLocaleTimeString('ar-EG') : 'فوري'}
                          </div>
                        </div>

                        <div style={{ textAlign: 'left' }}>
                          <span
                            style={{
                              fontSize: 11,
                              fontWeight: 800,
                              padding: '2px 8px',
                              borderRadius: 12,
                              background: ['sent', 'delivered', 'accepted'].includes(recip.status) ? '#dcfce7' : '#f3f4f6',
                              color: ['sent', 'delivered', 'accepted'].includes(recip.status) ? '#15803d' : '#4b5563',
                            }}
                          >
                            ● {STATUS_MAP[recip.status]?.label || recip.status}
                          </span>

                          <div style={{ marginTop: 4, fontSize: 11.5, fontWeight: 700 }}>
                            {recip.hasOrderedWithin4h ? (
                              <span style={{ color: '#16a34a' }}>
                                🛍️ طلب خلال 4 ساعات (#{recip.attributedOrder?.orderId?.slice(0, 6)} - {recip.attributedOrder?.total} ج.م)
                              </span>
                            ) : (
                              <span style={{ color: THEME.textSub }}>
                                لم يطلب خلال 4 ساعات
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
                <div style={{ marginTop: 12, display: 'flex', justifyContent: 'flex-end' }}>
                  <button
                    onClick={() => setAudienceModalCampaign(null)}
                    style={{
                      background: THEME.primary,
                      color: '#fff',
                      border: 0,
                      borderRadius: 8,
                      padding: '8px 16px',
                      fontWeight: 800,
                      cursor: 'pointer',
                    }}
                  >
                    إغلاق
                  </button>
                </div>
              </div>
            ) : !audienceBreakdown || Object.keys(audienceBreakdown).length === 0 ? (
              <div style={{ padding: 30, textAlign: 'center', color: THEME.textMuted }}>
                لا توجد بيانات استبعاد متوفرة حالياً.
              </div>
            ) : (
              <div style={{ display: 'grid', gap: 12 }}>
                {Object.entries(audienceBreakdown).map(([code, count]) => {
                  let meta = REASON_LABELS[code] || { label: code, color: THEME.textMuted, desc: '' };
                  if (code === 'EXCLUDED_CAFE_COOLDOWN') {
                    const cdText = formatCooldownHours(policy?.cafeCooldownHours || 24);
                    meta = {
                      ...meta,
                      label: `في فترة تهدئة الكافيه (${cdText})`,
                      desc: `تلقى إشعاراً من هذا الكافيه نفسه خلال فترة التهدئة المحددة (${cdText}).`,
                    };
                  } else if (code === 'EXCLUDED_MINIMUM_GAP') {
                    const gapText = `${policy?.minGapHours || 4} ساعات`;
                    meta = {
                      ...meta,
                      label: `في فترة الفاصل الزمني (${gapText})`,
                      desc: `تلقى إشعاراً مؤخراً ولم تنته ساعات الفاصل الأدنى (${gapText}) بعد.`,
                    };
                  }
                  const totalCandidates = Object.values(audienceBreakdown).reduce((a, b) => a + b, 0);
                  const pct = totalCandidates > 0 ? Math.round((count / totalCandidates) * 100) : 0;

                  return (
                    <div
                      key={code}
                      style={{
                        background: THEME.bgLight,
                        borderRadius: 10,
                        padding: 12,
                        border: `1px solid ${THEME.borderLight}`,
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
                        <span style={{ fontWeight: 800, fontSize: 13, color: meta.color }}>
                          {meta.label}
                        </span>
                        <span style={{ fontSize: 12, fontWeight: 900, color: THEME.textDark }}>
                          {count} عميل ({pct}%)
                        </span>
                      </div>
                      <div
                        style={{
                          height: 6,
                          borderRadius: 3,
                          background: '#e5e7eb',
                          overflow: 'hidden',
                          marginBottom: 4,
                        }}
                      >
                        <div
                          style={{
                            height: '100%',
                            width: `${pct}%`,
                            background: meta.color,
                            borderRadius: 3,
                          }}
                        />
                      </div>
                      <small style={{ color: THEME.textSub, fontSize: 11 }}>{meta.desc}</small>
                    </div>
                  );
                })}

                <div style={{ marginTop: 8, display: 'flex', justifyContent: 'flex-end' }}>
                  <button
                    onClick={() => setAudienceModalCampaign(null)}
                    style={{
                      background: THEME.primary,
                      color: '#fff',
                      border: 0,
                      borderRadius: 8,
                      padding: '8px 16px',
                      fontWeight: 800,
                      cursor: 'pointer',
                    }}
                  >
                    إغلاق المعاينة
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
      {analyticsModalCampaign && (
        <CampaignAnalyticsModal
          campaign={analyticsModalCampaign}
          onClose={() => setAnalyticsModalCampaign(null)}
        />
      )}
    </div>
  );
}
