import { useEffect, useRef, useState } from 'react';
import { DEFAULT_BRANDING_CONFIG } from '../data/brandingData.js';
import { compressImageFile } from '../utils/imageCompression.js';
import PhoneSimulator from './branding/PhoneSimulator.jsx';

export { DEFAULT_BRANDING_CONFIG };

function normalizeBrandingConfig(rawConfig, brandColor, brandFont) {
  const base = rawConfig && Object.keys(rawConfig).length > 0
    ? { ...DEFAULT_BRANDING_CONFIG, ...rawConfig }
    : { ...DEFAULT_BRANDING_CONFIG };
  const gallery = Array.isArray(base.gallery)
    ? base.gallery
    : Array.isArray(base.ambienceGallery)
      ? base.ambienceGallery
      : DEFAULT_BRANDING_CONFIG.gallery;
  return {
    ...base,
    gallery,
    workingHours: { ...DEFAULT_BRANDING_CONFIG.workingHours, ...(base.workingHours || {}) },
    announcement: { ...DEFAULT_BRANDING_CONFIG.announcement, ...(base.announcement || {}) },
    socials: { ...DEFAULT_BRANDING_CONFIG.socials, ...(base.socials || {}) },
    badges: Array.isArray(base.badges) ? base.badges : DEFAULT_BRANDING_CONFIG.badges,
    primaryColor: brandColor || base.primaryColor || DEFAULT_BRANDING_CONFIG.primaryColor,
    fontFamily: brandFont || base.fontFamily || DEFAULT_BRANDING_CONFIG.fontFamily,
  };
}

// ============================================================================
// MAIN COMPONENT: BRANDING STUDIO
// ============================================================================
export default function BrandingStudio({
  products = [],
  notify,
  lang = 'ar',
  published,
  setPublished,
  brandColor,
  setBrandColor,
  brandFont,
  setBrandFont,
  brandingConfig,
  setBrandingConfig,
  onPublishBranding,
  onUploadBrandingImage,
}) {
  const isAr = lang === 'ar';
  const tabsScrollRef = useRef(null);

  // Config state - Hydrated from parent brandingConfig so switching tabs NEVER resets changes!
  const [config, setConfig] = useState(() =>
    normalizeBrandingConfig(brandingConfig, brandColor, brandFont),
  );

  // Sync whenever parent brandingConfig is loaded or updated
  useEffect(() => {
    if (brandingConfig && Object.keys(brandingConfig).length > 0) {
      setConfig(normalizeBrandingConfig(brandingConfig, brandColor, brandFont));
    }
  }, [brandingConfig, brandColor, brandFont]);

  // Track if changes are pending publish
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const [uploadingTarget, setUploadingTarget] = useState(null); // 'cover' | 'logo' | 'gallery' | null

  // Studio tabs (Theme colors, fonts, and layout are managed globally by Platform Admin):
  // 'identity' | 'media' | 'badges' | 'gallery' | 'socials'
  const [studioTab, setStudioTab] = useState('identity');

  // Global Platform Admin theme for accurate PhoneSimulator preview (cached on server)
  const [globalTheme, setGlobalTheme] = useState(null);
  useEffect(() => {
    let active = true;
    fetch('/api/app-config')
      .then((r) => (r.ok ? r.json() : null))
      .then((payload) => {
        const theme = payload?.data?.theme || payload?.theme || null;
        if (active && theme) setGlobalTheme(theme);
      })
      .catch(() => {});
    return () => { active = false; };
  }, []);

  const simulatorConfig = globalTheme
    ? {
        ...config,
        primaryColor: globalTheme.tokens?.primary || config.primaryColor,
        accentColor: globalTheme.tokens?.accent || globalTheme.tokens?.secondary || config.accentColor,
        fontFamily: globalTheme.fontFamily || config.fontFamily,
        fontFamilyEn: globalTheme.fontFamily || config.fontFamilyEn,
        surfaceTheme: 'warm_cream',
        borderRadius: 'rounded',
        menuLayout: 'grid',
      }
    : { ...config, surfaceTheme: 'warm_cream', borderRadius: 'rounded', menuLayout: 'grid' };

  // Phone preview interactive state
  const [phoneLang, setPhoneLang] = useState('ar'); // 'ar' | 'en' (Dual language preview!)
  const [phoneThemeMode, setPhoneThemeMode] = useState('light'); // 'light' | 'dark'

  // New badge state for creation
  const [newBadgeIcon, setNewBadgeIcon] = useState('✨');
  const [newBadgeTextAr, setNewBadgeTextAr] = useState('');
  const [newBadgeTextEn, setNewBadgeTextEn] = useState('');

  // Smooth scroll helper for tabs
  const scrollTabs = (direction) => {
    if (tabsScrollRef.current) {
      const distance = direction === 'left' ? -240 : 240;
      tabsScrollRef.current.scrollBy({ left: distance, behavior: 'smooth' });
    }
  };

  // Update helper
  const updateConfig = (key, value) => {
    setConfig((prev) => {
      const next = { ...prev, [key]: value };
      if (setBrandingConfig) setBrandingConfig(next);
      return next;
    });
    setHasUnsavedChanges(true);
    setPublished(false);
    if (key === 'primaryColor' && setBrandColor) setBrandColor(value);
    if (key === 'fontFamily' && setBrandFont) setBrandFont(value);
  };

  const updateNestedConfig = (parentKey, key, value) => {
    setConfig((prev) => {
      const next = {
        ...prev,
        [parentKey]: { ...prev[parentKey], [key]: value },
      };
      if (setBrandingConfig) setBrandingConfig(next);
      return next;
    });
    setHasUnsavedChanges(true);
    setPublished(false);
  };

  // Compressed image upload handler (Cover, Logo, or Gallery)
  const handleImageFileUpload = async (file, target) => {
    if (!file) return;
    if (!onUploadBrandingImage) {
      notify(isAr ? 'خدمة رفع الصور غير مهيأة حالياً.' : 'Image upload handler is unavailable.');
      return;
    }
    setUploadingTarget(target);
    try {
      const maxDim = target === 'cover' ? 1024 : target === 'logo' ? 512 : 800;
      const compressedDataUrl = await compressImageFile(file, {
        maxWidth: maxDim,
        maxHeight: maxDim,
        quality: 0.82,
      });
      const result = await onUploadBrandingImage(compressedDataUrl);
      const uploadedUrl = result?.data?.url || result?.url;
      if (!result?.success || !uploadedUrl) {
        throw new Error(result?.error || 'Upload failed');
      }
      if (target === 'cover') {
        updateConfig('coverImage', uploadedUrl);
        notify(isAr ? 'تم ضغط ورفع صورة الغلاف بنجاح ✓' : 'Cover image uploaded ✓');
      } else if (target === 'logo') {
        setConfig((prev) => {
          const next = { ...prev, logoType: 'image', logoImage: uploadedUrl };
          if (setBrandingConfig) setBrandingConfig(next);
          return next;
        });
        setHasUnsavedChanges(true);
        setPublished(false);
        notify(isAr ? 'تم ضغط ورفع صورة الشعار بنجاح ✓' : 'Logo image uploaded ✓');
      } else if (target === 'gallery') {
        handleAddGalleryPhoto(uploadedUrl);
      }
    } catch (err) {
      notify(isAr ? `تعذر رفع الصورة: ${err.message}` : `Upload failed: ${err.message}`);
    } finally {
      setUploadingTarget(null);
    }
  };

  // Publish changes
  const handlePublish = async () => {
    const payload = {
      ...config,
      gallery: Array.isArray(config.gallery) ? config.gallery : [],
    };
    delete payload.ambienceGallery;
    try {
      await onPublishBranding?.(payload);
      setPublished(true);
      setHasUnsavedChanges(false);
    } catch (error) {
      setHasUnsavedChanges(true);
      setPublished(false);
      notify(isAr ? `تعذر نشر إعدادات الهوية على الخادم: ${error.message}` : `Could not publish branding: ${error.message}`);
      return;
    }
    notify(
      isAr
        ? 'تم نشر جميع تعديلات هوية ومظهر الكافيه بالعربية والإنجليزية لتطبيق العميل بنجاح 🎉'
        : 'Brand updates published live to customer app in both AR & EN 🎉'
    );
  };

  // Reset to default
  const handleReset = () => {
    if (window.confirm(isAr ? 'هل أنت متأكد من استعادة إعدادات الهوية الافتراضية؟' : 'Reset to default branding?')) {
      setConfig(DEFAULT_BRANDING_CONFIG);
      if (setBrandingConfig) setBrandingConfig(DEFAULT_BRANDING_CONFIG);
      if (setBrandColor) setBrandColor(DEFAULT_BRANDING_CONFIG.primaryColor);
      if (setBrandFont) setBrandFont(DEFAULT_BRANDING_CONFIG.fontFamily);
      setHasUnsavedChanges(true);
      setPublished(false);
      notify(isAr ? 'تمت استعادة الإعدادات الافتراضية' : 'Restored default settings');
    }
  };

  // Add new badge
  const handleAddBadge = () => {
    if (!newBadgeTextAr.trim()) {
      notify(isAr ? 'يرجى كتابة نص الشارة بالعربية أولاً' : 'Please provide Arabic badge text');
      return;
    }
    const newBadge = {
      id: `b_${Date.now()}`,
      text: newBadgeTextAr.trim(),
      textEn: newBadgeTextEn.trim() || newBadgeTextAr.trim(),
      icon: newBadgeIcon || '✨',
      enabled: true,
    };
    setConfig((prev) => {
      const next = { ...prev, badges: [...prev.badges, newBadge] };
      if (setBrandingConfig) setBrandingConfig(next);
      return next;
    });
    setNewBadgeTextAr('');
    setNewBadgeTextEn('');
    setHasUnsavedChanges(true);
    setPublished(false);
    notify(isAr ? 'تمت إضافة الشارة الجديدة بنجاح ✨' : 'New badge added successfully ✨');
  };

  // Remove badge
  const handleRemoveBadge = (badgeId) => {
    setConfig((prev) => {
      const next = { ...prev, badges: prev.badges.filter((b) => b.id !== badgeId) };
      if (setBrandingConfig) setBrandingConfig(next);
      return next;
    });
    setHasUnsavedChanges(true);
    setPublished(false);
    notify(isAr ? 'تم حذف الشارة' : 'Badge deleted');
  };

  // Add photo to gallery
  const handleAddGalleryPhoto = (url) => {
    if (!url) return;
    const currentGallery = Array.isArray(config.gallery) ? config.gallery : [];
    if (currentGallery.length >= 4) {
      notify(isAr ? 'الحد الأقصى لمعرض الأجواء هو 4 صور فقط' : 'Maximum 4 gallery photos allowed');
      return;
    }
    if (currentGallery.includes(url)) {
      notify(isAr ? 'هذه الصورة موجودة بالفعل في المعرض' : 'Photo already in gallery');
      return;
    }
    setConfig((prev) => {
      const prevGallery = Array.isArray(prev.gallery) ? prev.gallery : [];
      const next = { ...prev, gallery: [...prevGallery, url] };
      if (setBrandingConfig) setBrandingConfig(next);
      return next;
    });
    setHasUnsavedChanges(true);
    setPublished(false);
    notify(isAr ? 'تمت إضافة الصورة لمعرض أجواء الكافيه 📸' : 'Photo added to gallery 📸');
  };

  // Remove photo from gallery
  const handleRemoveGalleryPhoto = (idx) => {
    setConfig((prev) => {
      const prevGallery = Array.isArray(prev.gallery) ? prev.gallery : [];
      const next = {
        ...prev,
        gallery: prevGallery.filter((_, i) => i !== idx),
      };
      if (setBrandingConfig) setBrandingConfig(next);
      return next;
    });
    setHasUnsavedChanges(true);
    setPublished(false);
    notify(isAr ? 'تمت إزالة الصورة من المعرض' : 'Photo removed from gallery');
  };

  return (
    <div className="branding-studio-container">
      {/* Studio Page Header */}
      <div className="page-heading branding-heading">
        <div>
          <div className="eyebrow">
            {isAr
              ? `هوية الكافيه ومظهر التطبيق · ${config.name || ''}`
              : `Cafe Branding & UI Studio · ${config.nameEn || config.name || ''}`}
          </div>
          <h1>{isAr ? 'استوديو تصميم وهوية صفحة كافيهك' : 'Brand Identity & Cafe Page Studio'}</h1>
          <p>
            {isAr
              ? 'تحكم شامل في هوية وبيانات وصور وصفحة كافيهك بالعربية والإنجليزية كما تظهر للعملاء في تطبيق CupBack.'
              : 'Complete bilingual control over your cafe identity, covers, badges, gallery, and contact channels.'}
          </p>
        </div>

        <div className="heading-actions branding-header-actions">
          {/* Status pill */}
          <span className={`status-pill ${published && !hasUnsavedChanges ? 'completed' : 'preparing'}`}>
            {published && !hasUnsavedChanges
              ? (isAr ? '✓ آخر التغييرات منشورة للعملاء' : '✓ Live & Published')
              : (isAr ? '⚠️ تعديلات معلقة في المسودة' : '⚠️ Pending Changes in Draft')}
          </span>

          <button
            type="button"
            className="button button-secondary"
            onClick={handleReset}
            title={isAr ? 'استعادة إعدادات الهوية الأصلية' : 'Reset defaults'}
          >
            ↺ <span>{isAr ? 'استعادة الافتراضي' : 'Reset'}</span>
          </button>

          <button
            type="button"
            className="button button-primary publish-brand-btn"
            onClick={handlePublish}
          >
            🚀 <span>{isAr ? 'نشر التغييرات للعملاء' : 'Publish Live to App'}</span>
          </button>
        </div>
      </div>

      {/* Main Studio 2-Column Layout */}
      <div className="branding-studio-grid">
        {/* RIGHT COLUMN (IN RTL): CUSTOMIZATION CONTROLS PANEL */}
        <div className="studio-controls-column">
          {/* Subnav Tabs Bar With Smooth Scroll Navigation Buttons */}
          <div className="studio-tabs-bar-wrapper">
            <button
              type="button"
              className="tabs-scroll-arrow arrow-right"
              onClick={() => scrollTabs('right')}
              title={isAr ? 'التمرير للبداية (يمين)' : 'Scroll right'}
            >
              ›
            </button>

            <div
              className="studio-subnav-tabs"
              ref={tabsScrollRef}
              onWheel={(e) => {
                if (tabsScrollRef.current) {
                  tabsScrollRef.current.scrollLeft += e.deltaY;
                }
              }}
            >
              <button
                type="button"
                className={`studio-tab-btn ${studioTab === 'identity' ? 'active' : ''}`}
                onClick={() => setStudioTab('identity')}
              >
                <span>🏷️</span>
                <span>{isAr ? 'الهوية والبيانات' : 'Identity & Bio'}</span>
              </button>

              <button
                type="button"
                className={`studio-tab-btn ${studioTab === 'media' ? 'active' : ''}`}
                onClick={() => setStudioTab('media')}
              >
                <span>🖼️</span>
                <span>{isAr ? 'الغلاف والشعار' : 'Cover & Logo'}</span>
              </button>

              <button
                type="button"
                className={`studio-tab-btn ${studioTab === 'badges' ? 'active' : ''}`}
                onClick={() => setStudioTab('badges')}
              >
                <span>✨</span>
                <span>{isAr ? 'الشارات والإعلانات' : 'Badges & Ticker'}</span>
              </button>

              <button
                type="button"
                className={`studio-tab-btn ${studioTab === 'gallery' ? 'active' : ''}`}
                onClick={() => setStudioTab('gallery')}
              >
                <span>📸</span>
                <span>{isAr ? 'معرض الأجواء' : 'Ambience Gallery'}</span>
              </button>

              <button
                type="button"
                className={`studio-tab-btn ${studioTab === 'socials' ? 'active' : ''}`}
                onClick={() => setStudioTab('socials')}
              >
                <span>🌐</span>
                <span>{isAr ? 'التواصل والموقع' : 'Links & Map'}</span>
              </button>
            </div>

            <button
              type="button"
              className="tabs-scroll-arrow arrow-left"
              onClick={() => scrollTabs('left')}
              title={isAr ? 'التمرير للمزيد (يسار)' : 'Scroll left'}
            >
              ‹
            </button>
          </div>

          {/* TAB 1: MEDIA, COVER & LOGO */}
          {studioTab === 'media' && (
            <section className="panel studio-panel">
              <div className="panel-heading">
                <div>
                  <h2>{isAr ? 'الشعار وصورة الغلاف والمعرض' : 'Logo, Cover Banner & Gallery'}</h2>
                  <span>{isAr ? 'تحكم في الصور البصرية التي تميز كافيهك في أول نظرة' : 'First visual impressions on the customer mobile app'}</span>
                </div>
              </div>

              {/* Cover Banner Selection */}
              <div className="studio-section-group">
                <div className="group-title-row">
                  <label className="field-label">{isAr ? 'صورة غلاف الكافيه (Cover Banner):' : 'Cover Banner:'}</label>
                  <small>{isAr ? 'المقاس الموصى به: ١٢٠٠ × ٥٠٠ بكسل' : 'Recommended: 1200x500 px'}</small>
                </div>

                {/* Live Banner Preview in Editor */}
                <div
                  className="editor-cover-preview"
                  style={{
                    backgroundImage: config.coverImage
                      ? `linear-gradient(180deg, rgba(0,0,0,0.1) 0%, rgba(0,0,0,${config.coverOverlayOpacity}) 100%), url(${config.coverImage})`
                      : `linear-gradient(135deg, ${config.primaryColor || '#29190f'} 0%, #1a110b 100%)`,
                  }}
                >
                  <div className="cover-preview-content">
                    <span className="cover-badge-pill" style={{ background: config.primaryColor }}>
                      {config.logoValue}
                    </span>
                    <div>
                      <strong>{config.name}</strong>
                      <small>{config.tagline}</small>
                    </div>
                  </div>
                </div>

                {/* Cover Height & Overlay Controls */}
                <div className="form-fields-grid mt-12">
                  <div>
                    <label className="field-label">{isAr ? 'ارتفاع الغلاف في الهاتف:' : 'Cover Height in App:'}</label>
                    <select
                      className="select-control full-width"
                      value={config.coverHeight}
                      onChange={(e) => updateConfig('coverHeight', e.target.value)}
                    >
                      <option value="compact">{isAr ? 'مضغوط (115px) - تصفح سريع' : 'Compact (115px)'}</option>
                      <option value="standard">{isAr ? 'متوازن قياسي (145px) - متناسق' : 'Standard (145px)'}</option>
                      <option value="tall">{isAr ? 'عريض بارز (175px) - سينمائي' : 'Tall Hero (175px)'}</option>
                    </select>
                  </div>

                  <div>
                    <label className="field-label">{isAr ? `تعتيم الغلاف (${Math.round(config.coverOverlayOpacity * 100)}%):` : 'Overlay Gradient:'}</label>
                    <input
                      type="range"
                      min="0.1"
                      max="0.8"
                      step="0.05"
                      value={config.coverOverlayOpacity}
                      onChange={(e) => updateConfig('coverOverlayOpacity', parseFloat(e.target.value))}
                      className="slider-input full-width mt-4"
                    />
                  </div>
                </div>

                {/* Upload Compressed Cover Image */}
                <div className="custom-url-row mt-12">
                  <label className="button button-secondary" style={{ cursor: uploadingTarget === 'cover' ? 'wait' : 'pointer' }}>
                    {uploadingTarget === 'cover'
                      ? (isAr ? 'جاري ضغط ورفع الغلاف...' : 'Uploading cover...')
                      : (isAr ? '📤 رفع صورة غلاف من جهازك (يتم ضغطها تلقائياً)' : '📤 Upload Cover Image (Auto-Compressed)')}
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/gif"
                      style={{ display: 'none' }}
                      disabled={uploadingTarget !== null}
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        e.target.value = '';
                        if (file) handleImageFileUpload(file, 'cover');
                      }}
                    />
                  </label>
                </div>
              </div>

              <div className="studio-divider" />

              {/* Logo & Avatar Styling */}
              <div className="studio-section-group">
                <label className="field-label">{isAr ? 'شعار وهوية الكافيه (Logo & Brand Mark):' : 'Brand Logo & Mark:'}</label>

                <div className="logo-controls-grid">
                  <div className="logo-preview-box">
                    <div
                      className="brand-logo-display"
                      style={{
                        background: config.logoBg,
                        color: config.logoColor,
                        overflow: 'hidden',
                        borderRadius:
                          config.logoShape === 'circle'
                            ? '50%'
                            : config.logoShape === 'rounded'
                            ? '12px'
                            : '18px',
                        border:
                          config.logoBorder === 'accent'
                            ? `3px solid ${config.accentColor}`
                            : config.logoBorder === 'subtle'
                            ? '2px solid rgba(255,255,255,0.7)'
                            : 'none',
                        fontFamily: config.fontFamily,
                      }}
                    >
                      {config.logoType === 'image' && config.logoImage ? (
                        <img
                          src={config.logoImage}
                          alt={config.name || 'Logo'}
                          style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                        />
                      ) : (
                        config.logoValue
                      )}
                    </div>
                    <small>{isAr ? 'المعاينة في المتجر' : 'Live mark'}</small>
                  </div>

                  <div className="logo-options-fields">
                    <div>
                      <label className="field-label">{isAr ? 'رمز أو حرف الشعار المميز أو رفع صورة:' : 'Letter, Symbol or Upload Logo:'}</label>
                      <div className="symbol-chips">
                        {['ز', '☕', '🫘', '🥐', '✨', '🌿', 'Z', '👑'].map((sym) => (
                          <button
                            type="button"
                            key={sym}
                            className={`sym-chip ${config.logoType !== 'image' && config.logoValue === sym ? 'active' : ''}`}
                            onClick={() => {
                              setConfig((prev) => {
                                const next = { ...prev, logoType: 'letter', logoValue: sym };
                                if (setBrandingConfig) setBrandingConfig(next);
                                return next;
                              });
                              setHasUnsavedChanges(true);
                              setPublished(false);
                            }}
                          >
                            {sym}
                          </button>
                        ))}
                        <input
                          type="text"
                          maxLength={6}
                          className="text-input custom-sym-input"
                          placeholder={isAr ? 'مخصص' : 'Custom'}
                          value={config.logoValue}
                          onChange={(e) => {
                            const val = e.target.value;
                            setConfig((prev) => {
                              const next = { ...prev, logoType: 'letter', logoValue: val };
                              if (setBrandingConfig) setBrandingConfig(next);
                              return next;
                            });
                            setHasUnsavedChanges(true);
                            setPublished(false);
                          }}
                        />
                        <label className="button button-secondary" style={{ cursor: uploadingTarget === 'logo' ? 'wait' : 'pointer', padding: '6px 12px', fontSize: '12px' }}>
                          {uploadingTarget === 'logo'
                            ? (isAr ? 'جاري الرفع...' : 'Uploading...')
                            : (isAr ? '📤 رفع شعار صورة' : '📤 Upload Logo')}
                          <input
                            type="file"
                            accept="image/png,image/jpeg,image/webp,image/gif"
                            style={{ display: 'none' }}
                            disabled={uploadingTarget !== null}
                            onChange={(e) => {
                              const file = e.target.files?.[0];
                              e.target.value = '';
                              if (file) handleImageFileUpload(file, 'logo');
                            }}
                          />
                        </label>
                      </div>
                    </div>

                    <div className="form-fields-grid mt-12">
                      <div>
                        <label className="field-label">{isAr ? 'لون خلفية الشعار:' : 'Logo Background:'}</label>
                        <div className="mini-color-row">
                          <input
                            type="color"
                            className="mini-color-input"
                            value={config.logoBg}
                            onChange={(e) => updateConfig('logoBg', e.target.value)}
                          />
                          <span className="hex-label">{config.logoBg}</span>
                        </div>
                      </div>

                      <div>
                        <label className="field-label">{isAr ? 'لون رمز الشعار:' : 'Symbol Color:'}</label>
                        <div className="mini-color-row">
                          <input
                            type="color"
                            className="mini-color-input"
                            value={config.logoColor}
                            onChange={(e) => updateConfig('logoColor', e.target.value)}
                          />
                          <span className="hex-label">{config.logoColor}</span>
                        </div>
                      </div>

                      <div>
                        <label className="field-label">{isAr ? 'شكل إطار الشعار:' : 'Logo Shape:'}</label>
                        <select
                          className="select-control full-width"
                          value={config.logoShape}
                          onChange={(e) => updateConfig('logoShape', e.target.value)}
                        >
                          <option value="squircle">{isAr ? 'مربع منحني (Squircle)' : 'Squircle'}</option>
                          <option value="circle">{isAr ? 'دائري كامل (Circle)' : 'Circle'}</option>
                          <option value="rounded">{isAr ? 'حواف ناعمة (Rounded)' : 'Rounded'}</option>
                        </select>
                      </div>

                      <div>
                        <label className="field-label">{isAr ? 'إطار أو حواف الشعار:' : 'Border Outline:'}</label>
                        <select
                          className="select-control full-width"
                          value={config.logoBorder}
                          onChange={(e) => updateConfig('logoBorder', e.target.value)}
                        >
                          <option value="none">{isAr ? 'بدون إطار (Flat)' : 'None'}</option>
                          <option value="subtle">{isAr ? 'إطار أبيض ناعم' : 'Subtle White'}</option>
                          <option value="accent">{isAr ? 'إطار بلون التمييز (Accent)' : 'Accent Color'}</option>
                        </select>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </section>
          )}

          {/* TAB 4: IDENTITY, BIO & WORKING HOURS (FULL BILINGUAL) */}
          {studioTab === 'identity' && (
            <section className="panel studio-panel">
              <div className="panel-heading">
                <div>
                  <h2>{isAr ? 'الهوية والبيانات وساعات العمل (عربي وإنجليزي)' : 'Bilingual Identity, Bio & Hours'}</h2>
                  <span>{isAr ? 'خصص النصوص بالعربية والإنجليزية لتناسب جميع العملاء' : 'Manage cafe identity in both Arabic & English'}</span>
                </div>
              </div>

              {/* Cafe Names & Taglines */}
              <div className="studio-section-group">
                <div className="form-fields-grid">
                  <div>
                    <label className="field-label">🇸🇦 {isAr ? 'اسم الكافيه بالعربية *' : 'Cafe Name (Arabic) *'}</label>
                    <input
                      type="text"
                      className="text-input"
                      value={config.name}
                      onChange={(e) => updateConfig('name', e.target.value)}
                      required
                    />
                  </div>
                  <div>
                    <label className="field-label">🇬🇧 {isAr ? 'اسم الكافيه بالإنجليزية *' : 'Cafe Name (English) *'}</label>
                    <input
                      type="text"
                      className="text-input"
                      value={config.nameEn}
                      onChange={(e) => updateConfig('nameEn', e.target.value)}
                      required
                    />
                  </div>

                  <div>
                    <label className="field-label">🇸🇦 {isAr ? 'الوصف التسويقي بالعربية (Tagline):' : 'Tagline (Arabic):'}</label>
                    <textarea
                      className="text-input textarea"
                      rows={2}
                      value={config.tagline}
                      onChange={(e) => updateConfig('tagline', e.target.value)}
                    />
                  </div>
                  <div>
                    <label className="field-label">🇬🇧 {isAr ? 'الوصف التسويقي بالإنجليزية (Tagline):' : 'Tagline (English):'}</label>
                    <textarea
                      className="text-input textarea"
                      rows={2}
                      value={config.taglineEn}
                      onChange={(e) => updateConfig('taglineEn', e.target.value)}
                    />
                  </div>
                </div>
              </div>

              <div className="studio-divider" />

              {/* Working Hours & Operating Status */}
              <div className="studio-section-group">
                <label className="field-label">{isAr ? 'حالة التشغيل وساعات العمل:' : 'Operating Status & Hours:'}</label>

                <div className="status-mode-selector">
                  {[
                    { id: 'open', labelAr: 'مفتوح الآن ويستقبل الطلبات', labelEn: 'Open Now & Accepting Orders', color: '#22c55e' },
                    { id: 'busy', labelAr: 'أوقات الذروة (ضغط تشغيل)', labelEn: 'Peak Hours / High Volume', color: '#f59e0b' },
                    { id: 'closed', labelAr: 'مغلق مؤقتاً', labelEn: 'Temporarily Closed', color: '#ef4444' },
                  ].map((st) => (
                    <button
                      type="button"
                      key={st.id}
                      className={`status-chip-btn ${config.statusMode === st.id ? 'active' : ''}`}
                      onClick={() => updateConfig('statusMode', st.id)}
                    >
                      <span className="mini-color-indicator" style={{ background: st.color }} />
                      <span>{isAr ? st.labelAr : st.labelEn}</span>
                    </button>
                  ))}
                </div>

                <div className="form-fields-grid mt-12">
                  <div>
                    <label className="field-label">🇸🇦 {isAr ? 'ساعات ومواعيد العمل (بالعربية):' : 'Working Hours (Arabic):'}</label>
                    <input
                      type="text"
                      className="text-input"
                      value={config.workingHours.ar}
                      onChange={(e) => updateNestedConfig('workingHours', 'ar', e.target.value)}
                    />
                  </div>
                  <div>
                    <label className="field-label">🇬🇧 {isAr ? 'ساعات ومواعيد العمل (بالإنجليزية):' : 'Working Hours (English):'}</label>
                    <input
                      type="text"
                      className="text-input"
                      value={config.workingHours.en}
                      onChange={(e) => updateNestedConfig('workingHours', 'en', e.target.value)}
                    />
                  </div>
                </div>
              </div>

              <div className="studio-divider" />

              {/* Story / About Us */}
              <div className="studio-section-group">
                <div className="form-fields-grid">
                  <div>
                    <label className="field-label">🇸🇦 {isAr ? 'قصة الكافيه (تبويب "عن الكافيه" بالعربية):' : 'Our Story (Arabic):'}</label>
                    <textarea
                      className="text-input textarea"
                      rows={3}
                      value={config.story}
                      onChange={(e) => updateConfig('story', e.target.value)}
                    />
                  </div>
                  <div>
                    <label className="field-label">🇬🇧 {isAr ? 'قصة الكافيه (تبويب "About" بالإنجليزية):' : 'Our Story (English):'}</label>
                    <textarea
                      className="text-input textarea"
                      rows={3}
                      value={config.storyEn}
                      onChange={(e) => updateConfig('storyEn', e.target.value)}
                    />
                  </div>
                </div>
              </div>
            </section>
          )}

          {/* TAB 5: BADGES & TOP ANNOUNCEMENT TICKER */}
          {studioTab === 'badges' && (
            <section className="panel studio-panel">
              <div className="panel-heading">
                <div>
                  <h2>{isAr ? 'إدارة الشارات وشريط الإعلانات الترويجي' : 'Badges & Announcement Ticker'}</h2>
                  <span>{isAr ? 'تحكم كامل في إعلاناتك والشارات التسويقية بالعربية والإنجليزية' : 'Promotional bar and feature badges management'}</span>
                </div>
              </div>

              {/* Promotional Top Announcement Bar */}
              <div className="studio-section-group">
                <div className="group-title-row">
                  <div>
                    <label className="field-label">{isAr ? 'شريط الإعلانات الترويجي أعلى الشاشة (Announcement Ticker):' : 'Top Announcement Bar:'}</label>
                    <small>{isAr ? 'شريط ترويجي يظهر أعلى هاتف العميل لجذب الانتباه للعروض' : 'Pinned to the top of customer screen'}</small>
                  </div>
                  <label className="switch-toggle">
                    <input
                      type="checkbox"
                      checked={config.announcement.enabled}
                      onChange={(e) => updateNestedConfig('announcement', 'enabled', e.target.checked)}
                    />
                    <span className="slider round" />
                  </label>
                </div>

                {config.announcement.enabled && (
                  <div className="announcement-config-card mt-12">
                    <div className="form-fields-grid">
                      <div>
                        <label className="field-label">🇸🇦 {isAr ? 'نص العرض أو الإعلان (بالعربية):' : 'Announcement (Arabic):'}</label>
                        <input
                          type="text"
                          className="text-input"
                          value={config.announcement.text}
                          onChange={(e) => updateNestedConfig('announcement', 'text', e.target.value)}
                          placeholder="مثال: 🔥 كود خصم 15% على جميع طلبات اليوم"
                        />
                      </div>
                      <div>
                        <label className="field-label">🇬🇧 {isAr ? 'نص العرض أو الإعلان (بالإنجليزية):' : 'Announcement (English):'}</label>
                        <input
                          type="text"
                          className="text-input"
                          value={config.announcement.textEn}
                          onChange={(e) => updateNestedConfig('announcement', 'textEn', e.target.value)}
                          placeholder="e.g. 15% off all orders today"
                        />
                      </div>
                      <div>
                        <label className="field-label">{isAr ? 'لون خلفية الشريط:' : 'Bar Background:'}</label>
                        <div className="mini-color-row">
                          <input
                            type="color"
                            className="mini-color-input"
                            value={config.announcement.bg}
                            onChange={(e) => updateNestedConfig('announcement', 'bg', e.target.value)}
                          />
                          <span className="hex-label">{config.announcement.bg}</span>
                        </div>
                      </div>
                      <div>
                        <label className="field-label">{isAr ? 'لون النص:' : 'Text Color:'}</label>
                        <div className="mini-color-row">
                          <input
                            type="color"
                            className="mini-color-input"
                            value={config.announcement.color}
                            onChange={(e) => updateNestedConfig('announcement', 'color', e.target.value)}
                          />
                          <span className="hex-label">{config.announcement.color}</span>
                        </div>
                      </div>
                    </div>
                  </div>
                )}
              </div>

              <div className="studio-divider" />

              {/* Badges Manager */}
              <div className="studio-section-group">
                <div className="group-title-row">
                  <div>
                    <label className="field-label">{isAr ? 'شارات ومميزات الكافيه (Badges):' : 'Feature Badges:'}</label>
                    <small>{isAr ? 'تظهر ككبسولات مميزة تحت اسم الكافيه' : 'Badges displayed on cafe profile'}</small>
                  </div>
                  <label className="switch-toggle">
                    <input
                      type="checkbox"
                      checked={config.showBadges}
                      onChange={(e) => updateConfig('showBadges', e.target.checked)}
                    />
                    <span className="slider round" />
                  </label>
                </div>

                {config.showBadges && (
                  <>
                    {/* Existing Badges List */}
                    <div className="badges-manage-list mt-12">
                      {config.badges.map((badge, idx) => (
                        <div key={badge.id} className="badge-manage-item-detailed">
                          <div className="badge-item-top">
                            <span className="badge-icon-pill">{badge.icon}</span>
                            <div className="badge-inputs-inline">
                              <input
                                type="text"
                                className="text-input"
                                placeholder="العربية"
                                value={badge.text}
                                onChange={(e) => {
                                   const val = e.target.value;
                                   const updated = config.badges.map((item, i) => (i === idx ? { ...item, text: val } : item));
                                   updateConfig('badges', updated);
                                }}
                              />
                              <input
                                type="text"
                                className="text-input"
                                placeholder="English"
                                value={badge.textEn || ''}
                                onChange={(e) => {
                                   const val = e.target.value;
                                   const updated = config.badges.map((item, i) => (i === idx ? { ...item, textEn: val } : item));
                                   updateConfig('badges', updated);
                                }}
                              />
                            </div>
                            <label className="switch-toggle small-switch" title={isAr ? 'تفعيل/تعطيل' : 'Toggle'}>
                              <input
                                type="checkbox"
                                checked={badge.enabled}
                                onChange={(e) => {
                                   const checked = e.target.checked;
                                   const updated = config.badges.map((item, i) => (i === idx ? { ...item, enabled: checked } : item));
                                   updateConfig('badges', updated);
                                }}
                              />
                              <span className="slider round" />
                            </label>
                            <button
                              type="button"
                              className="badge-delete-btn"
                              onClick={() => handleRemoveBadge(badge.id)}
                              title={isAr ? 'حذف الشارة' : 'Delete badge'}
                            >
                              ✕
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>

                    {/* Add New Badge Box */}
                    <div className="add-badge-card mt-12">
                      <strong>{isAr ? '＋ إضافة شارة أو ميزة جديدة:' : '＋ Add New Feature Badge:'}</strong>
                      <div className="badge-icon-picker-row mt-8">
                        <span className="sub-label">{isAr ? 'الأيقونة:' : 'Icon:'}</span>
                        <div className="icon-chips-row">
                          {['✨', '☕', '🥐', '💻', '🚗', '🌿', '⚡', '🏆', '🎉', '🌟', '🧁', '🧊'].map((em) => (
                            <button
                              type="button"
                              key={em}
                              className={`em-chip ${newBadgeIcon === em ? 'active' : ''}`}
                              onClick={() => setNewBadgeIcon(em)}
                            >
                              {em}
                            </button>
                          ))}
                          <input
                            type="text"
                            maxLength={6}
                            className="text-input custom-em-input"
                            value={newBadgeIcon}
                            onChange={(e) => setNewBadgeIcon(e.target.value)}
                            placeholder="رمز"
                          />
                        </div>
                      </div>

                      <div className="form-fields-grid mt-8">
                        <input
                          type="text"
                          className="text-input"
                          placeholder={isAr ? 'نص الشارة بالعربية (مثال: محاصيل إثيوبية فاخرة)' : 'Badge text (Arabic)'}
                          value={newBadgeTextAr}
                          onChange={(e) => setNewBadgeTextAr(e.target.value)}
                        />
                        <input
                          type="text"
                          className="text-input"
                          placeholder={isAr ? 'نص الشارة بالإنجليزية (مثال: Single Origin Beans)' : 'Badge text (English)'}
                          value={newBadgeTextEn}
                          onChange={(e) => setNewBadgeTextEn(e.target.value)}
                        />
                      </div>

                      <button
                        type="button"
                        className="button button-secondary mt-8"
                        onClick={handleAddBadge}
                      >
                        ＋ {isAr ? 'حفظ وإضافة الشارة' : 'Add Badge'}
                      </button>
                    </div>
                  </>
                )}
              </div>
            </section>
          )}

          {/* TAB 6: AMBIENCE & PHOTO GALLERY */}
          {studioTab === 'gallery' && (
            <section className="panel studio-panel">
              <div className="panel-heading">
                <div>
                  <h2>{isAr ? 'معرض صور وأجواء الكافيه (Ambience Gallery)' : 'Cafe Atmosphere & Photo Gallery'}</h2>
                  <span>{isAr ? 'الصور تظهر للعميل في تبويب "عن الكافيه" لنقل تجربة المكان الواقعية' : 'Photos rendered in the About tab'}</span>
                </div>
              </div>

              {/* Current Gallery Photos */}
              <div className="studio-section-group">
                <label className="field-label">
                  {isAr
                    ? `الصور المعروضة حالياً في المعرض (${(config.gallery || []).length} / 4):`
                    : `Current Photos in Gallery (${(config.gallery || []).length} / 4):`}
                </label>
                {(config.gallery || []).length === 0 ? (
                  <p style={{ color: '#8a7a6d', fontSize: '13px', margin: '8px 0' }}>
                    {isAr ? 'لا توجد صور في المعرض حالياً. يمكنك رفع حتى 4 صور مضغوطة.' : 'No photos yet. You can upload up to 4 compressed photos.'}
                  </p>
                ) : (
                  <div className="gallery-manager-grid">
                    {(config.gallery || []).map((imgUrl, i) => (
                      <div key={i} className="gallery-manage-card" style={{ backgroundImage: `url(${imgUrl})` }}>
                        <button
                          type="button"
                          className="gallery-delete-btn"
                          onClick={() => handleRemoveGalleryPhoto(i)}
                          title={isAr ? 'حذف من المعرض' : 'Delete photo'}
                        >
                          ✕
                        </button>
                        <span className="photo-index-tag">#{i + 1}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="studio-divider" />

              {/* Upload Compressed Photo to Gallery */}
              <div className="studio-section-group">
                <label className="field-label">{isAr ? 'رفع صورة جديدة من جهازك (الحد الأقصى 4 صور):' : 'Upload New Photo (Max 4):'}</label>
                <div className="custom-url-row">
                  <label className="button button-secondary" style={{ cursor: uploadingTarget === 'gallery' ? 'wait' : 'pointer', opacity: (config.gallery || []).length >= 4 ? 0.55 : 1 }}>
                    {uploadingTarget === 'gallery'
                      ? (isAr ? 'جاري ضغط ورفع الصورة...' : 'Uploading photo...')
                      : (config.gallery || []).length >= 4
                        ? (isAr ? '✓ تم الوصول للحد الأقصى (4 صور)' : '✓ Max 4 photos reached')
                        : (isAr ? '📤 رفع صورة لمعرض الأجواء (يتم ضغطها تلقائياً)' : '📤 Upload Photo to Gallery')}
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp,image/gif"
                      style={{ display: 'none' }}
                      disabled={uploadingTarget !== null || (config.gallery || []).length >= 4}
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        e.target.value = '';
                        if (file) handleImageFileUpload(file, 'gallery');
                      }}
                    />
                  </label>
                </div>
              </div>
            </section>
          )}

          {/* TAB 8: SOCIALS & LOCATION */}
          {studioTab === 'socials' && (
            <section className="panel studio-panel">
              <div className="panel-heading">
                <div>
                  <h2>{isAr ? 'قنوات التواصل والموقع الجغرافي' : 'Social Channels & Location'}</h2>
                  <span>{isAr ? 'الروابط التي تظهر في تبويب "عن الكافيه" لمساعدة العملاء على متابعتك وزيارتك' : 'Direct links in the About tab'}</span>
                </div>
              </div>

              <div className="form-fields-grid">
                <div>
                  <label className="field-label">📸 {isAr ? 'حساب إنستجرام (Instagram):' : 'Instagram Handle:'}</label>
                  <input
                    type="text"
                    className="text-input"
                    value={config.socials.instagram}
                    onChange={(e) => updateNestedConfig('socials', 'instagram', e.target.value)}
                  />
                </div>

                <div>
                  <label className="field-label">💬 {isAr ? 'رقم الواتساب للطلبات السريعة:' : 'WhatsApp Direct:'}</label>
                  <input
                    type="text"
                    className="text-input"
                    value={config.socials.whatsapp}
                    onChange={(e) => updateNestedConfig('socials', 'whatsapp', e.target.value)}
                  />
                </div>

                <div>
                  <label className="field-label">🎵 {isAr ? 'حساب تيك توك (TikTok):' : 'TikTok Handle:'}</label>
                  <input
                    type="text"
                    className="text-input"
                    value={config.socials.tiktok}
                    onChange={(e) => updateNestedConfig('socials', 'tiktok', e.target.value)}
                  />
                </div>

                <div>
                  <label className="field-label">📘 {isAr ? 'صفحة فيسبوك (Facebook):' : 'Facebook Page:'}</label>
                  <input
                    type="text"
                    className="text-input"
                    value={config.socials.facebook}
                    onChange={(e) => updateNestedConfig('socials', 'facebook', e.target.value)}
                  />
                </div>

                <div>
                  <label className="field-label">🌐 {isAr ? 'الموقع الإلكتروني (Website):' : 'Website URL:'}</label>
                  <input
                    type="text"
                    className="text-input"
                    value={config.socials.website}
                    onChange={(e) => updateNestedConfig('socials', 'website', e.target.value)}
                  />
                </div>

                <div>
                  <label className="field-label">📞 {isAr ? 'رقم الهاتف المباشر (Phone):' : 'Phone Number:'}</label>
                  <input
                    type="text"
                    className="text-input"
                    value={config.socials.phone}
                    onChange={(e) => updateNestedConfig('socials', 'phone', e.target.value)}
                  />
                </div>

                <div>
                  <label className="field-label">📍 {isAr ? 'العنوان بالعربية:' : 'Address (Arabic):'}</label>
                  <input
                    type="text"
                    className="text-input"
                    value={config.socials.mapsLocation}
                    onChange={(e) => updateNestedConfig('socials', 'mapsLocation', e.target.value)}
                  />
                </div>

                <div>
                  <label className="field-label">📍 {isAr ? 'العنوان بالإنجليزية:' : 'Address (English):'}</label>
                  <input
                    type="text"
                    className="text-input"
                    value={config.socials.mapsLocationEn}
                    onChange={(e) => updateNestedConfig('socials', 'mapsLocationEn', e.target.value)}
                  />
                </div>
              </div>
            </section>
          )}

        </div>

        {/* =================================================================== */}
        {/* LEFT COLUMN (IN RTL): LIVE INTERACTIVE PHONE PREVIEW SIMULATOR      */}
        {/* =================================================================== */}
        <div className="studio-preview-column">
          <PhoneSimulator
            config={simulatorConfig}
            products={products}
            phoneLang={phoneLang}
            setPhoneLang={setPhoneLang}
            phoneThemeMode={phoneThemeMode}
            setPhoneThemeMode={setPhoneThemeMode}
            notify={notify}
          />
        </div>
      </div>
    </div>
  );
}
