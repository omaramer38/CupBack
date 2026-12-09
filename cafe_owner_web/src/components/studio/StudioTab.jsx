import { useEffect, useRef, useState } from 'react';
import { resolveMediaUrl } from '../../utils/api.js';
import { getLocalizedBannerText, resolveBannerDisplayPlan } from './bannerDisplayPlan.js';
import CuratedOrderEditor from './CuratedOrderEditor.jsx';
import './StudioTab.css';

function toLocalDateTimeValue(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function formatStudioCafeOptionLabel(cafe) {
  if (!cafe) return '';
  const displayName = cafe.nameAr || cafe.name || cafe.nameEn || cafe.id;
  const place = cafe.areaName || cafe.location || '';
  return place ? `${displayName} — ${place}` : displayName;
}

export default function StudioTab({ ctx = {} }) {
  const [previewSlideIdx, setPreviewSlideIdx] = useState(0);
  const [previewLang, setPreviewLang] = useState('ar');
  const [draftMode, setDraftMode] = useState(null);
  const [draftAutoPlay, setDraftAutoPlay] = useState(null);
  const [draftFixedId, setDraftFixedId] = useState(null);
  const [modeSavedMsg, setModeSavedMsg] = useState('');
  const [editorSavedMsg, setEditorSavedMsg] = useState('');
  const [layoutSavedMsg, setLayoutSavedMsg] = useState('');
  const [offersSavedMsg, setOffersSavedMsg] = useState('');
  const [rewardsSavedMsg, setRewardsSavedMsg] = useState('');
  const [cafesSavedMsg, setCafesSavedMsg] = useState('');
  const bannerEditorRef = useRef(null);
  const {
    studioSubTab = 'themes', setStudioSubTab, themes = [], fonts = [], cafes = [], bannersList = [], bannerConfig = { mode: 'single', autoPlaySeconds: 4, fixedBannerId: null }, handleSaveBannerConfig, editingBannerId, setEditingBannerId,
    heroBannerForm = {}, setHeroBannerForm, searchForm = {}, setSearchForm, appCopyForm = { navLabels: {} }, setAppCopyForm, offersScreenForm = {}, setOffersScreenForm, studioOffersList = [], rewardsScreenForm = {}, setRewardsScreenForm, cafesScreenForm = {}, setCafesScreenForm, categoriesList = [], directoryFiltersList = [],
    sectionsList = [], newFontName = '', setNewFontName, newFontFamily = '', setNewFontFamily, savingStudio = false,
    showThemeModal = false, setShowThemeModal, themeForm = { tokens: {} }, setThemeForm, uploadingSideImage = false,
    handleOpenThemeModal, handleSetDefaultTheme, handleDeleteTheme, handleAddFont, handleDeleteFont,
    handleActivateBanner, handleDeleteBanner, handleAddNewBanner, handleSaveHeroBanner, handleBannerImageUpload, handleToggleBannerVisibility,
    handleSaveSearchConfig, handleSaveAppCopy, handleSaveOffersScreen, handleSaveRewardsScreen, handleSaveCafesScreen, handleAddCategory, handleUpdateCategory, handleRemoveCategory, handleSaveCategories,
    handleAddDirectoryFilter, handleUpdateDirectoryFilter, handleRemoveDirectoryFilter, handleSaveDirectoryFilters,
    handleToggleSection, handleMoveSection, handleUpdateSectionTitle, handleUpdateSectionField, handleUpdateSectionItemCount, handleSaveSections, handleSaveThemeSubmit,
    sectionBoxStyle, primaryActionBtnStyle, actionBtnStyle, inputStyle, sortSelectStyle
  } = ctx;

  useEffect(() => {
    if (typeof document === 'undefined' || !Array.isArray(fonts) || fonts.length === 0) return;
    const families = [...new Set(
      fonts
        .map((f) => String(f?.googleFontName || f?.fontFamily || '').trim())
        .filter((name) => /^[a-zA-Z0-9 _-]{1,64}$/.test(name)),
    )];
    if (!families.length) return;
    const href = `https://fonts.googleapis.com/css2?${families.map((n) => `family=${encodeURIComponent(n).replace(/%20/g, '+')}:wght@400;600;700;800`).join('&')}&display=swap`;
    let link = document.getElementById('studio-dynamic-google-fonts');
    if (!link) {
      link = document.createElement('link');
      link.id = 'studio-dynamic-google-fonts';
      link.rel = 'stylesheet';
      document.head.appendChild(link);
    }
    if (link.href !== href) link.href = href;
  }, [fonts]);

  return (
            <div className="studio-page" style={{ display: 'grid', gap: 20 }}>
              {/* Top Studio Description & Sub-Tabs */}
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 14 }}>
                <p style={{ margin: 0, fontSize: 13, color: '#7c6858' }}>
                  تحكم مركزي مباشر ومربوط بقاعدة البيانات في ثيم، خطوط، بنرات، تصنيفات، وأقسام تطبيق الموبايل
                </p>

                {/* Sub-tab navigation pill buttons */}
                <div className="studio-tabs" role="tablist" aria-label="أقسام الاستوديو" style={{ display: 'flex', background: '#ede4da', padding: 4, borderRadius: 12, gap: 4 }}>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={studioSubTab === 'themes'}
                    onClick={() => setStudioSubTab('themes')}
                    style={{
                      padding: '8px 14px',
                      borderRadius: 8,
                      border: 'none',
                      background: studioSubTab === 'themes' ? '#fff' : 'transparent',
                      color: studioSubTab === 'themes' ? '#251710' : '#7c6858',
                      fontWeight: studioSubTab === 'themes' ? 800 : 600,
                      fontSize: 12.5,
                      cursor: 'pointer',
                      boxShadow: studioSubTab === 'themes' ? '0 2px 6px rgba(0,0,0,0.06)' : 'none',
                    }}
                  >
                    🎨 الثيمات والخطوط
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={studioSubTab === 'banner'}
                    onClick={() => setStudioSubTab('banner')}
                    style={{
                      padding: '8px 14px',
                      borderRadius: 8,
                      border: 'none',
                      background: studioSubTab === 'banner' ? '#fff' : 'transparent',
                      color: studioSubTab === 'banner' ? '#251710' : '#7c6858',
                      fontWeight: studioSubTab === 'banner' ? 800 : 600,
                      fontSize: 12.5,
                      cursor: 'pointer',
                      boxShadow: studioSubTab === 'banner' ? '0 2px 6px rgba(0,0,0,0.06)' : 'none',
                    }}
                  >
                    🎴 البنر الإعلاني والصورة
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={studioSubTab === 'search_categories'}
                    onClick={() => setStudioSubTab('search_categories')}
                    style={{
                      padding: '8px 14px',
                      borderRadius: 8,
                      border: 'none',
                      background: studioSubTab === 'search_categories' ? '#fff' : 'transparent',
                      color: studioSubTab === 'search_categories' ? '#251710' : '#7c6858',
                      fontWeight: studioSubTab === 'search_categories' ? 800 : 600,
                      fontSize: 12.5,
                      cursor: 'pointer',
                      boxShadow: studioSubTab === 'search_categories' ? '0 2px 6px rgba(0,0,0,0.06)' : 'none',
                    }}
                  >
                    🔍 البحث والتصنيفات
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={studioSubTab === 'layout'}
                    onClick={() => setStudioSubTab('layout')}
                    style={{
                      padding: '8px 14px',
                      borderRadius: 8,
                      border: 'none',
                      background: studioSubTab === 'layout' ? '#fff' : 'transparent',
                      color: studioSubTab === 'layout' ? '#251710' : '#7c6858',
                      fontWeight: studioSubTab === 'layout' ? 800 : 600,
                      fontSize: 12.5,
                      cursor: 'pointer',
                      boxShadow: studioSubTab === 'layout' ? '0 2px 6px rgba(0,0,0,0.06)' : 'none',
                    }}
                  >
                    📱 أقسام الشاشة الرئيسية
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={studioSubTab === 'offers'}
                    onClick={() => setStudioSubTab('offers')}
                    style={{
                      padding: '8px 14px',
                      borderRadius: 8,
                      border: 'none',
                      background: studioSubTab === 'offers' ? '#fff' : 'transparent',
                      color: studioSubTab === 'offers' ? '#251710' : '#7c6858',
                      fontWeight: studioSubTab === 'offers' ? 800 : 600,
                      fontSize: 12.5,
                      cursor: 'pointer',
                      boxShadow: studioSubTab === 'offers' ? '0 2px 6px rgba(0,0,0,0.06)' : 'none',
                    }}
                  >
                    🎁 صفحة العروض
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={studioSubTab === 'rewards'}
                    onClick={() => setStudioSubTab('rewards')}
                    style={{
                      padding: '8px 14px',
                      borderRadius: 8,
                      border: 'none',
                      background: studioSubTab === 'rewards' ? '#fff' : 'transparent',
                      color: studioSubTab === 'rewards' ? '#251710' : '#7c6858',
                      fontWeight: studioSubTab === 'rewards' ? 800 : 600,
                      fontSize: 12.5,
                      cursor: 'pointer',
                      boxShadow: studioSubTab === 'rewards' ? '0 2px 6px rgba(0,0,0,0.06)' : 'none',
                    }}
                  >
                    🏆 صفحة المكافآت
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={studioSubTab === 'cafes'}
                    onClick={() => setStudioSubTab('cafes')}
                    style={{
                      padding: '8px 14px',
                      borderRadius: 8,
                      border: 'none',
                      background: studioSubTab === 'cafes' ? '#fff' : 'transparent',
                      color: studioSubTab === 'cafes' ? '#251710' : '#7c6858',
                      fontWeight: studioSubTab === 'cafes' ? 800 : 600,
                      fontSize: 12.5,
                      cursor: 'pointer',
                      boxShadow: studioSubTab === 'cafes' ? '0 2px 6px rgba(0,0,0,0.06)' : 'none',
                    }}
                  >
                    ☕ صفحة الكافيهات
                  </button>
                </div>
              </div>

              {/* ======================================================== */}
              {/* SUB-TAB 1: THEMES & FONTS */}
              {/* ======================================================== */}
              {studioSubTab === 'themes' && (
                <div style={{ display: 'grid', gap: 20 }}>
                  <div className="studio-panel" style={sectionBoxStyle}>
                    <div className="studio-panel-heading" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
                      <div>
                        <h3 style={{ margin: 0, fontSize: 16, color: '#251710', fontWeight: 800 }}>
                          🎨 الثيمات المعتمدة في النظام
                        </h3>
                        <p style={{ margin: '3px 0 0', fontSize: 12, color: '#7c6858' }}>
                          الثيم النشط يُطبق على التطبيق. تقدر تراجع ألوانه وخطه قبل التفعيل.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleOpenThemeModal(null)}
                        style={primaryActionBtnStyle}
                      >
                        + إنشاء ثيم مخصص جديد
                      </button>
                    </div>

                    {themes.length === 0 ? (
                      <div className="studio-empty">
                        <span className="studio-empty-icon" aria-hidden="true">🎨</span>
                        <strong>لسه مفيش ثيمات</strong>
                        <span>أنشئ ثيمًا جديدًا عشان تحدد ألوان التطبيق وخطه.</span>
                      </div>
                    ) : <div className="studio-theme-grid" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(310px, 1fr))', gap: 16 }}>
                      {themes.map((t) => (
                        <div
                          key={t.id}
                          className={`studio-theme-card${t.isDefault ? ' is-active' : ''}`}
                          style={{
                            padding: 18,
                            borderRadius: 16,
                            border: t.isDefault ? '2.5px solid #166534' : '1px solid #ede4da',
                            background: t.isDefault ? '#f0fdf4' : '#fff',
                            boxShadow: '0 2px 8px rgba(0,0,0,0.03)',
                            position: 'relative',
                            display: 'flex',
                            flexDirection: 'column',
                            justifyContent: 'space-between',
                          }}
                        >
                          <div>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                              <div>
                                <strong style={{ fontSize: 15, color: '#251710', display: 'block' }}>{t.nameAr}</strong>
                                {t.nameEn && <span style={{ fontSize: 11.5, color: '#7c6858' }}>{t.nameEn}</span>}
                              </div>
                              {t.isDefault ? (
                                <span style={{ background: '#166534', color: '#fff', fontSize: 11, fontWeight: 800, padding: '3px 10px', borderRadius: 8 }}>
                                  ✓ الثيم النشط للتطبيق
                                </span>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => handleSetDefaultTheme(t.id)}
                                  disabled={savingStudio}
                                  style={{
                                    background: '#b96d3c',
                                    color: '#fff',
                                    border: 'none',
                                    borderRadius: 6,
                                    padding: '4px 9px',
                                    fontSize: 11,
                                    fontWeight: 700,
                                    cursor: 'pointer',
                                  }}
                                  title="اضغط لاعتماده فورياً في تطبيق الموبايل"
                                >
                                  ⭐ تفعيل للتطبيق
                                </button>
                              )}
                            </div>

                            <div style={{ fontSize: 12, color: '#7c6858', margin: '8px 0 12px' }}>
                              🔤 الخط المطبق: <strong>{t.fontName || t.fontFamily || 'Cairo'}</strong>
                            </div>

                            {/* Color Swatches Grid with labels */}
                            {t.tokens && (
                              <div className="studio-palette" style={{ background: '#faf7f4', padding: '10px 12px', borderRadius: 10, border: '1px solid #ebdcd0' }}>
                                <div style={{ fontSize: 11, fontWeight: 700, color: '#7c6858', marginBottom: 6 }}>بالتة ألوان الثيم:</div>
                                <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                                  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2 }}>
                                    <div style={{ width: 28, height: 28, borderRadius: 6, background: t.tokens.primary, border: '1px solid rgba(0,0,0,0.1)' }} />
                                    <span style={{ fontSize: 9.5, color: '#888' }}>رئيسي</span>
                                  </div>
                                  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2 }}>
                                    <div style={{ width: 28, height: 28, borderRadius: 6, background: t.tokens.secondary, border: '1px solid rgba(0,0,0,0.1)' }} />
                                    <span style={{ fontSize: 9.5, color: '#888' }}>ثانوي</span>
                                  </div>
                                  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2 }}>
                                    <div style={{ width: 28, height: 28, borderRadius: 6, background: t.tokens.accent, border: '1px solid rgba(0,0,0,0.1)' }} />
                                    <span style={{ fontSize: 9.5, color: '#888' }}>تمييز</span>
                                  </div>
                                  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2 }}>
                                    <div style={{ width: 28, height: 28, borderRadius: 6, background: t.tokens.surface, border: '1px solid rgba(0,0,0,0.15)' }} />
                                    <span style={{ fontSize: 9.5, color: '#888' }}>بطاقات</span>
                                  </div>
                                  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 2 }}>
                                    <div style={{ width: 28, height: 28, borderRadius: 6, background: t.tokens.background, border: '1px solid rgba(0,0,0,0.15)' }} />
                                    <span style={{ fontSize: 9.5, color: '#888' }}>خلفية</span>
                                  </div>
                                </div>
                              </div>
                            )}
                          </div>

                          <div style={{ marginTop: 14, display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                            <button
                              type="button"
                              onClick={() => handleOpenThemeModal(t)}
                              style={{ ...actionBtnStyle, color: '#251710' }}
                            >
                              ✏️ تعديل
                            </button>
                            {!t.isDefault && (
                              <button
                                type="button"
                                onClick={() => handleDeleteTheme(t.id)}
                                style={{ ...actionBtnStyle, color: '#b42318' }}
                              >
                                حذف
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>}
                  </div>

                  {/* Fonts Manager */}
                  <div className="studio-panel" style={sectionBoxStyle}>
                    <div className="studio-panel-heading studio-fonts-heading">
                      <div>
                        <h3 style={{ margin: 0, fontSize: 16, color: '#251710', fontWeight: 800 }}>🔤 الخطوط</h3>
                        <p style={{ margin: '3px 0 0', fontSize: 12, color: '#7c6858' }}>الخطوط المتاحة لاستخدامها في الثيمات.</p>
                      </div>
                      <span className="studio-count">{fonts.length} خط</span>
                    </div>
                    {fonts.length === 0 ? <div className="studio-empty studio-empty-compact">لا توجد خطوط مضافة حتى الآن.</div> : <div className="studio-font-grid" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 12, marginBottom: 16 }}>
                      {fonts.map((f) => (
                        <div key={f.id} className="studio-font-card" style={{ padding: '12px 14px', borderRadius: 12, background: '#faf7f4', border: '1px solid #ede4da', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
                          <div style={{ minWidth: 0 }}>
                            <div style={{ fontWeight: 700, fontFamily: f.fontFamily, fontSize: 15 }}>{f.displayName}</div>
                            <div dir="ltr" style={{ textAlign: 'right', fontSize: 11, color: '#7c6858', marginTop: 2 }}>{f.fontFamily} · Google Fonts</div>
                          </div>
                          {!f.isSystemDefault && handleDeleteFont && (
                            <button
                              type="button"
                              onClick={() => handleDeleteFont(f.id)}
                              disabled={savingStudio}
                              title="حذف الخط (غير مرتبط بثيم)"
                              style={{ background: '#fee2e2', color: '#b42318', border: 'none', borderRadius: 7, padding: '5px 8px', fontSize: 11, fontWeight: 700, cursor: 'pointer', flexShrink: 0 }}
                            >
                              حذف
                            </button>
                          )}
                        </div>
                      ))}
                    </div>}

                    <form onSubmit={handleAddFont} className="studio-font-form" style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
                      <input
                        required
                        placeholder="اسم الخط بالعربي (مثلاً: خط الكوفي)"
                        value={newFontName}
                        onChange={(e) => setNewFontName(e.target.value)}
                        style={{ ...inputStyle, width: 220 }}
                      />
                      <input
                        required
                        placeholder="اسم الخط في Google Fonts (e.g. Amiri)"
                        value={newFontFamily}
                        onChange={(e) => setNewFontFamily(e.target.value)}
                        style={{ ...inputStyle, width: 220 }}
                      />
                      <button type="submit" disabled={savingStudio} style={{ ...primaryActionBtnStyle, opacity: savingStudio ? 0.65 : 1 }}>{savingStudio ? 'جارٍ الحفظ…' : '+ إضافة خط'}</button>
                    </form>
                  </div>
                </div>
              )}

              {/* ======================================================== */}
              {/* SUB-TAB 2: HERO BANNER & IMAGE - Multi-Banner Manager */}
              {/* ======================================================== */}
              {studioSubTab === 'banner' && (() => {
                // Live preview background calculation
                const bgStyle = (() => {
                  if (heroBannerForm.backgroundType === 'image' && heroBannerForm.backgroundImageUrl) {
                    return {
                      backgroundImage: `linear-gradient(rgba(0,0,0,${heroBannerForm.bgOverlayOpacity ?? 0.45}), rgba(0,0,0,${heroBannerForm.bgOverlayOpacity ?? 0.45})), url(${resolveMediaUrl(heroBannerForm.backgroundImageUrl)})`,
                      backgroundSize: 'cover',
                      backgroundPosition: 'center',
                    };
                  }
                  if (heroBannerForm.backgroundType === 'color') {
                    return { background: heroBannerForm.backgroundColor || '#2D1B13' };
                  }
                  return { background: `linear-gradient(135deg, ${heroBannerForm.bgGradientStart || '#221208'} 0%, ${heroBannerForm.bgGradientEnd || '#4A2512'} 100%)` };
                })();

                return (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>

                    {/* ── Banner Display Mode + Fixed Banner vs Slider Slides Manager ── */}
                    {(() => {
                      const savedFixedId =
                        bannerConfig?.fixedBannerId && bannersList.some((b) => b.id === bannerConfig.fixedBannerId)
                          ? bannerConfig.fixedBannerId
                          : (bannersList.find((b) => b.isActive)?.id || bannersList[0]?.id || null);
                      const savedMode = bannerConfig?.mode || 'single';
                      const savedAutoPlay = Number(bannerConfig?.autoPlaySeconds) || 4;

                      const selectedMode = draftMode ?? savedMode;
                      const selectedAutoPlay = draftAutoPlay ?? savedAutoPlay;
                      const effectiveFixedId = (draftFixedId && bannersList.some((b) => b.id === draftFixedId))
                        ? draftFixedId
                        : savedFixedId;

                      const hasPendingModeChange =
                        selectedMode !== savedMode ||
                        selectedAutoPlay !== savedAutoPlay ||
                        effectiveFixedId !== savedFixedId;

                      const MODE_OPTIONS = [
                        { id: 'single', title: '📌 البانر الثابت فقط', desc: 'يعرض البانر الأساسي الثابت فقط في وش الصفحة' },
                        { id: 'carousel', title: '🎞️ السلايدر المتحرك فقط (Scroll)', desc: 'يعرض السلايدر فقط ويقلّب تلقائياً بين شرائح الكافيهات' },
                        { id: 'fixed_plus_carousel', title: '📌 البانر الثابت أولاً + السلايدر تحته', desc: 'البانر الثابت في وش الصفحة وبعده السلايدر المتحرك' },
                        { id: 'carousel_plus_fixed', title: '🎞️ السلايدر أولاً + البانر الثابت تحته', desc: 'السلايدر المتحرك فوق وبعده البانر الثابت بالأسفل' },
                      ];
                      const savedModeLabel = MODE_OPTIONS.find((o) => o.id === savedMode)?.title || '📌 البانر الثابت فقط';
                      const selectedModeLabel = MODE_OPTIONS.find((o) => o.id === selectedMode)?.title || '📌 البانر الثابت فقط';

                      const fixedBannerObj = bannersList.find((b) => b.id === effectiveFixedId) || bannersList[0];
                      const sliderSlides = bannersList.filter((b) => b.id !== effectiveFixedId);

                      const focusEditorFor = (banner) => {
                        setEditorSavedMsg('');
                        setHeroBannerForm(banner);
                        setEditingBannerId(banner.id);
                        setTimeout(() => {
                          bannerEditorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                        }, 60);
                      };

                      const handleAddSlideAndEdit = () => {
                        setEditorSavedMsg('');
                        handleAddNewBanner?.();
                        setTimeout(() => {
                          bannerEditorRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                        }, 80);
                      };

                      const handleActivateSelectedMode = async () => {
                        setModeSavedMsg('');
                        const ok = await handleSaveBannerConfig?.({
                          mode: selectedMode,
                          autoPlaySeconds: selectedAutoPlay,
                          fixedBannerId: effectiveFixedId,
                        });
                        if (ok) {
                          setDraftMode(null);
                          setDraftAutoPlay(null);
                          setDraftFixedId(null);
                          setModeSavedMsg(`✅ تم تفعيل «${selectedModeLabel}» ونشره في التطبيق بنجاح!`);
                        }
                      };

                      return (
                        <div style={{ display: 'grid', gap: 16 }}>
                          {/* 1. Display Mode Control */}
                          <div style={{
                            ...sectionBoxStyle,
                            border: hasPendingModeChange ? '2px solid #d97706' : sectionBoxStyle.border,
                          }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginBottom: 12 }}>
                              <div>
                                <h3 style={{ margin: 0, fontSize: 15.5, color: '#251710', fontWeight: 800 }}>📱 طريقة عرض البانر والسلايدر في الموبايل</h3>
                                <p style={{ margin: '3px 0 0', fontSize: 11.5, color: '#7c6858' }}>
                                  اختر واحداً من الأوضاع الأربعة أدناه، ثم اضغط زر <strong>«تفعيل هذا الاختيار ونشره في التطبيق»</strong> لتطبيقه فوراً على الموبايل.
                                </p>
                              </div>
                              <div style={{
                                padding: '5px 12px',
                                borderRadius: 99,
                                background: '#dcfce7',
                                border: '1px solid #86efac',
                                color: '#166534',
                                fontSize: 11.5,
                                fontWeight: 800,
                              }}>
                                🟢 المُفعّل حالياً في التطبيق: {savedModeLabel}
                              </div>
                            </div>

                            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 10 }}>
                              {MODE_OPTIONS.map((opt) => {
                                const isSelected = selectedMode === opt.id;
                                const isLive = savedMode === opt.id;
                                return (
                                  <button
                                    key={opt.id}
                                    type="button"
                                    disabled={savingStudio}
                                    onClick={() => {
                                      setDraftMode(opt.id);
                                      setModeSavedMsg('');
                                    }}
                                    style={{
                                      textAlign: 'right',
                                      padding: '11px 12px',
                                      borderRadius: 11,
                                      border: `2px solid ${isSelected ? '#b96d3c' : (isLive ? '#86efac' : '#ede4da')}`,
                                      background: isSelected ? '#fef5ed' : (isLive ? '#f3faf5' : '#fff'),
                                      cursor: 'pointer',
                                      display: 'grid',
                                      gap: 4,
                                    }}
                                  >
                                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                                      <span style={{ fontSize: 12.5, fontWeight: 800, color: isSelected ? '#9a5327' : '#251710' }}>
                                        {isSelected ? '✓ ' : ''}{opt.title}
                                      </span>
                                      {isLive && (
                                        <span style={{ fontSize: 9.5, background: '#dcfce7', color: '#166534', padding: '1px 6px', borderRadius: 99, fontWeight: 800 }}>
                                          مُفعّل
                                        </span>
                                      )}
                                    </div>
                                    <span style={{ fontSize: 11, color: '#7c6858' }}>{opt.desc}</span>
                                  </button>
                                );
                              })}
                            </div>

                            {/* Options + Explicit Activate Button */}
                            <div style={{
                              marginTop: 14,
                              paddingTop: 12,
                              borderTop: '1px solid #f0e6dc',
                              display: 'flex',
                              justifyContent: 'space-between',
                              alignItems: 'center',
                              flexWrap: 'wrap',
                              gap: 12,
                            }}>
                              <div style={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 14 }}>
                                {selectedMode !== 'carousel' && bannersList.length > 0 && (
                                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 7, fontSize: 12, fontWeight: 700, color: '#5a4638' }}>
                                    <span>📌 البانر الأساسي الثابت:</span>
                                    <select
                                      value={effectiveFixedId || ''}
                                      onChange={(e) => {
                                        setDraftFixedId(e.target.value || null);
                                        setModeSavedMsg('');
                                      }}
                                      style={{ ...inputStyle, minWidth: 190 }}
                                    >
                                      {bannersList.map((b) => (
                                        <option key={b.id} value={b.id}>
                                          {b.name || b.title || b.id}{b.targetType === 'cafe' && b.targetCafeName ? ` (${b.targetCafeName})` : ' (عام)'}
                                        </option>
                                      ))}
                                    </select>
                                  </label>
                                )}

                                {selectedMode !== 'single' && (
                                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, fontWeight: 700, color: '#5a4638' }}>
                                    ⏱️ التقليب التلقائي (ثانية):
                                    <input
                                      type="number"
                                      min={2}
                                      max={15}
                                      value={selectedAutoPlay}
                                      onChange={(e) => {
                                        setDraftAutoPlay(Math.max(2, Math.min(15, Number(e.target.value) || 4)));
                                        setModeSavedMsg('');
                                      }}
                                      style={{ ...inputStyle, width: 64, textAlign: 'center', padding: '5px 6px' }}
                                    />
                                  </label>
                                )}
                              </div>

                              <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                                <button
                                  type="button"
                                  disabled={savingStudio}
                                  onClick={handleActivateSelectedMode}
                                  style={{
                                    ...primaryActionBtnStyle,
                                    padding: '10px 18px',
                                    fontSize: 13,
                                    background: hasPendingModeChange ? '#b96d3c' : '#166534',
                                    boxShadow: hasPendingModeChange ? '0 4px 14px rgba(185,109,60,0.32)' : 'none',
                                  }}
                                >
                                  {savingStudio
                                    ? '⏳ جارِ التفعيل...'
                                    : hasPendingModeChange
                                      ? `🚀 تفعيل «${selectedModeLabel}» ونشره في التطبيق`
                                      : `✅ مُفعّل الآن في التطبيق (إعادة نشر)`}
                                </button>
                              </div>
                            </div>

                            {hasPendingModeChange && (
                              <div style={{
                                marginTop: 10,
                                padding: '8px 12px',
                                borderRadius: 9,
                                background: '#fffbeb',
                                border: '1px solid #fcd34d',
                                color: '#92400e',
                                fontSize: 12,
                                fontWeight: 700,
                              }}>
                                ⚠️ اخترت تعديلاً جديداً لم يُنشر بعد — اضغط زر <strong>«تفعيل «{selectedModeLabel}» ونشره في التطبيق»</strong> لكي يسمّع في التطبيق فوراً.
                              </div>
                            )}

                            {modeSavedMsg && !hasPendingModeChange && (
                              <div style={{
                                marginTop: 10,
                                padding: '8px 12px',
                                borderRadius: 9,
                                background: '#dcfce7',
                                border: '1px solid #86efac',
                                color: '#166534',
                                fontSize: 12,
                                fontWeight: 700,
                              }}>
                                {modeSavedMsg}
                              </div>
                            )}
                          </div>

                          {/* 2. Fixed Banner vs Slider Slides */}
                          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 16 }}>
                            {/* Fixed Banner Box */}
                            <div style={sectionBoxStyle}>
                              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10, gap: 8 }}>
                                <div>
                                  <h3 style={{ margin: 0, fontSize: 15, color: '#166534', fontWeight: 800 }}>📌 البانر الأساسي الثابت</h3>
                                  <p style={{ margin: '2px 0 0', fontSize: 11, color: '#7c6858' }}>
                                    البانر الرئيسي الثابت الذي يظهر في وش الصفحة (صورة أو عرض مكتوب).
                                  </p>
                                </div>
                              </div>

                              {fixedBannerObj && (
                                <div
                                  onClick={() => focusEditorFor(fixedBannerObj)}
                                  style={{
                                    padding: 12,
                                    borderRadius: 12,
                                    border: `2px solid ${fixedBannerObj.id === editingBannerId ? '#b96d3c' : '#86efac'}`,
                                    background: fixedBannerObj.id === editingBannerId ? '#fef5ed' : '#f3faf5',
                                    display: 'flex',
                                    alignItems: 'center',
                                    gap: 12,
                                    cursor: 'pointer',
                                  }}
                                >
                                  {(fixedBannerObj.backgroundImageUrl || fixedBannerObj.sideImageUrl) && (
                                    <img
                                      src={resolveMediaUrl(fixedBannerObj.backgroundImageUrl || fixedBannerObj.sideImageUrl)}
                                      alt=""
                                      style={{ width: 52, height: 52, borderRadius: 10, objectFit: 'cover', flexShrink: 0, border: '1px solid #d1d5db' }}
                                    />
                                  )}
                                  <div style={{ flex: 1, minWidth: 0 }}>
                                    <div style={{ fontWeight: 800, fontSize: 13, color: '#251710' }}>
                                      {fixedBannerObj.title || fixedBannerObj.name || 'البانر الأساسي'}
                                    </div>
                                    <div style={{ fontSize: 11, color: '#5a4638', marginTop: 2, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                      {fixedBannerObj.subtitle || 'بدون نص توضيحي'}
                                    </div>
                                    <div style={{ fontSize: 10.5, color: '#166534', fontWeight: 700, marginTop: 3 }}>
                                      {fixedBannerObj.targetType === 'cafe' ? `☕ ${fixedBannerObj.targetCafeName || 'كافيه محدد'}` : '🌍 عرض عام'}
                                      {fixedBannerObj.promoCode ? ` • 🏷️ ${fixedBannerObj.promoCode}` : ''}
                                    </div>
                                  </div>
                                  <button
                                    type="button"
                                    onClick={(e) => { e.stopPropagation(); focusEditorFor(fixedBannerObj); }}
                                    style={{ ...primaryActionBtnStyle, padding: '7px 11px', fontSize: 11, flexShrink: 0 }}
                                  >
                                    ✏️ تعديل المحتوى
                                  </button>
                                </div>
                              )}
                            </div>

                            {/* Slider Slides Box */}
                            <div style={sectionBoxStyle}>
                              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10, gap: 8, flexWrap: 'wrap' }}>
                                <div>
                                  <h3 style={{ margin: 0, fontSize: 15, color: '#9a5327', fontWeight: 800 }}>
                                    🎞️ شرائح السلايدر المتحرك ({sliderSlides.length})
                                  </h3>
                                  <p style={{ margin: '2px 0 0', fontSize: 11, color: '#7c6858' }}>
                                    أضف عروض كافيهات مختلفة (مقهى الزيتون، وسط البلد...) لتظهر وتقلب تلقائياً داخل السلايدر.
                                  </p>
                                </div>
                                <button
                                  type="button"
                                  onClick={handleAddSlideAndEdit}
                                  style={{ ...primaryActionBtnStyle, padding: '8px 13px', fontSize: 11.5 }}
                                >
                                  + إضافة شريحة / عرض كافيه للسلايدر
                                </button>
                              </div>

                              {sliderSlides.length === 0 ? (
                                <div style={{ padding: 16, borderRadius: 12, background: '#faf7f4', border: '1px dashed #d6c7b8', textAlign: 'center', fontSize: 12, color: '#7c6858' }}>
                                  لا توجد شرائح إضافية في السلايدر حتى الآن. اضغط <strong>«+ إضافة شريحة / عرض كافيه للسلايدر»</strong> لإضافة أول عرض بكلامه وصورته.
                                </div>
                              ) : (
                                <div style={{ display: 'grid', gap: 8, maxHeight: 260, overflowY: 'auto' }}>
                                  {sliderSlides.map((slide, idx) => (
                                    <div
                                      key={slide.id}
                                      onClick={() => focusEditorFor(slide)}
                                      style={{
                                        padding: '9px 12px',
                                        borderRadius: 11,
                                        border: `1.5px solid ${slide.id === editingBannerId ? '#b96d3c' : '#ede4da'}`,
                                        background: slide.id === editingBannerId ? '#fef5ed' : '#faf7f4',
                                        display: 'flex',
                                        alignItems: 'center',
                                        gap: 10,
                                        cursor: 'pointer',
                                      }}
                                    >
                                      {(slide.backgroundImageUrl || slide.sideImageUrl) && (
                                        <img
                                          src={resolveMediaUrl(slide.backgroundImageUrl || slide.sideImageUrl)}
                                          alt=""
                                          style={{ width: 44, height: 44, borderRadius: 8, objectFit: 'cover', flexShrink: 0, border: '1px solid #e2d5c8' }}
                                        />
                                      )}
                                      <div style={{ flex: 1, minWidth: 0 }}>
                                        <div style={{ fontWeight: 800, fontSize: 12.5, color: '#251710', display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                                          <span>#{idx + 1} {slide.title || slide.name || 'شريحة'}</span>
                                          <span style={{ fontSize: 10, background: '#ede4da', color: '#5a4638', padding: '1px 6px', borderRadius: 99 }}>
                                            {slide.targetType === 'cafe' ? `☕ ${slide.targetCafeName || 'كافيه محدد'}` : '🌍 عام'}
                                          </span>
                                          {slide.isVisible === false && (
                                            <span style={{ fontSize: 10, color: '#b42318', fontWeight: 700 }}>🔴 مخفي</span>
                                          )}
                                          {slide.targetCafeMissingOrSuspended && (
                                            <span style={{ fontSize: 10, background: '#fee2e2', color: '#991b1b', padding: '1px 6px', borderRadius: 99, fontWeight: 700 }}>⚠️ الكافيه معلق أو محذوف</span>
                                          )}
                                        </div>
                                        <div style={{ fontSize: 11, color: '#7c6858', marginTop: 2, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                                          {slide.subtitle || slide.name}
                                          {slide.promoCode ? ` • كود: ${slide.promoCode}` : ''}
                                        </div>
                                      </div>
                                      <div style={{ display: 'flex', gap: 5, flexShrink: 0, flexWrap: 'wrap' }}>
                                        <button
                                          type="button"
                                          onClick={(e) => { e.stopPropagation(); handleToggleBannerVisibility?.(slide.id); }}
                                          title={slide.isVisible === false ? 'إظهار في السلايدر' : 'إخفاء من السلايدر'}
                                          style={{
                                            background: slide.isVisible === false ? '#fee2e2' : '#e0f2fe',
                                            color: slide.isVisible === false ? '#b42318' : '#0369a1',
                                            border: 'none',
                                            borderRadius: 7,
                                            padding: '4px 8px',
                                            fontSize: 10.5,
                                            cursor: 'pointer',
                                            fontWeight: 700,
                                          }}
                                        >
                                          {slide.isVisible === false ? 'مخفي' : '👁️ مرئي'}
                                        </button>
                                        <button
                                          type="button"
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            setDraftFixedId(slide.id);
                                            handleSaveBannerConfig?.({
                                              mode: selectedMode,
                                              autoPlaySeconds: selectedAutoPlay,
                                              fixedBannerId: slide.id,
                                            });
                                          }}
                                          title="تعيين وتفعيل هذا البانر كبانر أساسي ثابت"
                                          style={{ background: '#dcfce7', color: '#166534', border: '1px solid #86efac', borderRadius: 7, padding: '4px 8px', fontSize: 10.5, cursor: 'pointer', fontWeight: 700 }}
                                        >
                                          📌 تفعيل كأساسي
                                        </button>
                                        <button
                                          type="button"
                                          onClick={(e) => { e.stopPropagation(); focusEditorFor(slide); }}
                                          style={{ background: '#fff', color: '#9a5327', border: '1px solid #e2d5c8', borderRadius: 7, padding: '4px 8px', fontSize: 10.5, cursor: 'pointer', fontWeight: 700 }}
                                        >
                                          ✏️ تعديل
                                        </button>
                                        <button
                                          type="button"
                                          onClick={(e) => { e.stopPropagation(); handleDeleteBanner(slide.id); }}
                                          style={{ background: '#fee2e2', color: '#b42318', border: 'none', borderRadius: 7, padding: '4px 7px', fontSize: 10.5, cursor: 'pointer', fontWeight: 700 }}
                                        >
                                          ✕
                                        </button>
                                      </div>
                                    </div>
                                  ))}
                                </div>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })()}

                    {/* ── Main Editor + Live Preview ── */}
                    <div className="studio-banner-editor-grid" style={{ display: 'grid', gridTemplateColumns: '1.2fr 1fr', gap: 20 }}>

                      {/* ── EDITOR FORM ── */}
                      <div ref={bannerEditorRef} style={sectionBoxStyle}>
                        {(() => {
                          const effectiveFixedId =
                            bannerConfig?.fixedBannerId && bannersList.some((b) => b.id === bannerConfig.fixedBannerId)
                              ? bannerConfig.fixedBannerId
                              : (bannersList.find((b) => b.isActive)?.id || bannersList[0]?.id || null);
                          const isEditingFixed = editingBannerId === effectiveFixedId;
                          return (
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14, flexWrap: 'wrap', gap: 8 }}>
                              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                                <h3 style={{ margin: 0, fontSize: 15, color: '#251710', fontWeight: 800 }}>
                                  ✏️ تعديل المحتوى: {heroBannerForm.name || 'البنر'}
                                </h3>
                                <span style={{
                                  fontSize: 10.5,
                                  fontWeight: 800,
                                  padding: '2px 8px',
                                  borderRadius: 99,
                                  background: isEditingFixed ? '#dcfce7' : '#fef3c7',
                                  color: isEditingFixed ? '#166534' : '#92400e',
                                }}>
                                  {isEditingFixed ? '📌 البانر الأساسي الثابت' : '🎞️ شريحة في السلايدر'}
                                </span>
                              </div>
                              <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                                <label style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>
                                  <input type="checkbox" checked={heroBannerForm.isVisible !== false}
                                    onChange={(e) => setHeroBannerForm(p => ({ ...p, isVisible: e.target.checked }))} />
                                  مرئي في التطبيق
                                </label>
                              </div>
                            </div>
                          );
                        })()}

                        <div style={{ display: 'grid', gap: 14 }}>

                          {/* Banner Name */}
                          <label style={{ display: 'grid', gap: 5, fontSize: 12, fontWeight: 700, color: '#7c6858' }}>
                            اسم البانر / الشريحة (للإدارة فقط)
                            <input type="text" value={heroBannerForm.name || ''}
                              onChange={(e) => setHeroBannerForm(p => ({ ...p, name: e.target.value }))}
                              style={inputStyle} placeholder="مثال: عرض مقهى الزيتون" />
                          </label>

                          {/* ── Target / Cafe Link ── */}
                          <fieldset style={{ border: '1px solid #ede4da', borderRadius: 10, padding: '10px 12px', margin: 0 }}>
                            <legend style={{ fontSize: 11, fontWeight: 700, color: '#7c6858', padding: '0 6px' }}>🎯 الكافيه المرتبط بالعرض</legend>
                            <div style={{ display: 'flex', gap: 8, marginBottom: 10 }}>
                              {['general', 'cafe'].map(t => (
                                <button key={t} type="button"
                                  onClick={() => setHeroBannerForm(p => ({ ...p, targetType: t, targetCafeId: null, targetCafeName: null }))}
                                  style={{ flex: 1, padding: '7px', borderRadius: 8, border: `1.5px solid ${heroBannerForm.targetType === t ? '#b96d3c' : '#ede4da'}`, background: heroBannerForm.targetType === t ? '#fef5ed' : '#fff', fontWeight: 700, fontSize: 12, cursor: 'pointer' }}>
                                  {t === 'general' ? '🌍 عام' : '☕ كافيه محدد'}
                                </button>
                              ))}
                            </div>
                            {heroBannerForm.targetType === 'cafe' && (
                              <select value={heroBannerForm.targetCafeId || ''}
                                onChange={(e) => {
                                  const sel = cafes.find(c => c.id === e.target.value);
                                  setHeroBannerForm(p => ({ ...p, targetCafeId: e.target.value || null, targetCafeName: sel?.nameAr || sel?.name || null }));
                                }}
                                style={{ ...inputStyle, width: '100%' }}>
                                <option value="">— اختر الكافيه —</option>
                                {cafes.map(c => <option key={c.id} value={c.id}>{c.nameAr || c.name}</option>)}
                              </select>
                            )}
                          </fieldset>

                          {/* ── Text Content (Arabic & English) ── */}
                          <fieldset style={{ border: '1px solid #ede4da', borderRadius: 10, padding: '10px 12px', margin: 0 }}>
                            <legend style={{ fontSize: 11, fontWeight: 700, color: '#7c6858', padding: '0 6px' }}>📝 الكلام اللي هيظهر على البانر (عربي وإنجليزي حسب لغة العميل)</legend>
                            <div style={{ display: 'grid', gap: 10 }}>
                              <div style={{ display: 'grid', gap: 6 }}>
                                <label style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>
                                  <input type="checkbox" checked={heroBannerForm.showTag !== false}
                                    onChange={(e) => setHeroBannerForm(p => ({ ...p, showTag: e.target.checked }))} />
                                  شارة العرض (Tag)
                                </label>
                                {heroBannerForm.showTag !== false && (
                                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                                    <input type="text" value={heroBannerForm.tag || ''}
                                      onChange={(e) => setHeroBannerForm(p => ({ ...p, tag: e.target.value }))}
                                      style={{ ...inputStyle, fontSize: 12 }} placeholder="عربي: عرض حصري اليوم" />
                                    <input type="text" value={heroBannerForm.tagEn || ''}
                                      onChange={(e) => setHeroBannerForm(p => ({ ...p, tagEn: e.target.value }))}
                                      style={{ ...inputStyle, fontSize: 12, direction: 'ltr' }} placeholder="English: Today's Exclusive" />
                                  </div>
                                )}
                              </div>
                              <div style={{ display: 'grid', gap: 6 }}>
                                <label style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>
                                  <input type="checkbox" checked={heroBannerForm.showTitle !== false}
                                    onChange={(e) => setHeroBannerForm(p => ({ ...p, showTitle: e.target.checked }))} />
                                  العنوان الرئيسي (Title)
                                </label>
                                {heroBannerForm.showTitle !== false && (
                                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                                    <input type="text" value={heroBannerForm.title || ''}
                                      onChange={(e) => setHeroBannerForm(p => ({ ...p, title: e.target.value }))}
                                      style={{ ...inputStyle, fontSize: 12 }} placeholder="عربي: خصم 50% على ثاني كوب" />
                                    <input type="text" value={heroBannerForm.titleEn || ''}
                                      onChange={(e) => setHeroBannerForm(p => ({ ...p, titleEn: e.target.value }))}
                                      style={{ ...inputStyle, fontSize: 12, direction: 'ltr' }} placeholder="English: 50% Off Your 2nd Cup" />
                                  </div>
                                )}
                              </div>
                              <div style={{ display: 'grid', gap: 6 }}>
                                <label style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>
                                  <input type="checkbox" checked={heroBannerForm.showSubtitle !== false}
                                    onChange={(e) => setHeroBannerForm(p => ({ ...p, showSubtitle: e.target.checked }))} />
                                  النص التوضيحي (Subtitle)
                                </label>
                                {heroBannerForm.showSubtitle !== false && (
                                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                                    <input type="text" value={heroBannerForm.subtitle || ''}
                                      onChange={(e) => setHeroBannerForm(p => ({ ...p, subtitle: e.target.value }))}
                                      style={{ ...inputStyle, fontSize: 12 }} placeholder="عربي: على جميع مشروبات اللاتيه..." />
                                    <input type="text" value={heroBannerForm.subtitleEn || ''}
                                      onChange={(e) => setHeroBannerForm(p => ({ ...p, subtitleEn: e.target.value }))}
                                      style={{ ...inputStyle, fontSize: 12, direction: 'ltr' }} placeholder="English: On all latte & espresso..." />
                                  </div>
                                )}
                              </div>
                              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                                <label style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>
                                  <input type="checkbox" checked={heroBannerForm.showPromoCode !== false}
                                    onChange={(e) => setHeroBannerForm(p => ({ ...p, showPromoCode: e.target.checked }))} />
                                  كود الخصم
                                </label>
                                {heroBannerForm.showPromoCode !== false && (
                                  <input type="text" value={heroBannerForm.promoCode || ''}
                                    onChange={(e) => setHeroBannerForm(p => ({ ...p, promoCode: e.target.value }))}
                                    style={{ ...inputStyle, fontSize: 12, direction: 'ltr' }} placeholder="CUP50" />
                                )}
                              </div>
                              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                                <label style={{ fontSize: 11, fontWeight: 700, color: '#7c6858', display: 'flex', gap: 6, alignItems: 'center' }}>
                                  لون النصوص:
                                  <input type="color" value={heroBannerForm.textColor || '#FFFFFF'}
                                    onChange={(e) => setHeroBannerForm(p => ({ ...p, textColor: e.target.value }))}
                                    style={{ width: 32, height: 26, border: 'none', borderRadius: 6, cursor: 'pointer' }} />
                                  <input type="text" value={heroBannerForm.textColor || '#FFFFFF'}
                                    onChange={(e) => setHeroBannerForm(p => ({ ...p, textColor: e.target.value }))}
                                    style={{ ...inputStyle, width: 78, fontSize: 11, direction: 'ltr' }} />
                                </label>
                                <label style={{ fontSize: 11, fontWeight: 700, color: '#7c6858', display: 'flex', gap: 6, alignItems: 'center' }}>
                                  لون الكود:
                                  <input type="color" value={heroBannerForm.promoTextColor || '#ECA062'}
                                    onChange={(e) => setHeroBannerForm(p => ({ ...p, promoTextColor: e.target.value }))}
                                    style={{ width: 32, height: 26, border: 'none', borderRadius: 6, cursor: 'pointer' }} />
                                  <input type="text" value={heroBannerForm.promoTextColor || '#ECA062'}
                                    onChange={(e) => setHeroBannerForm(p => ({ ...p, promoTextColor: e.target.value }))}
                                    style={{ ...inputStyle, width: 78, fontSize: 11, direction: 'ltr' }} />
                                </label>
                              </div>
                            </div>
                          </fieldset>

                          {/* ── Banner Schedule ── */}
                          <fieldset style={{ border: '1px solid #ede4da', borderRadius: 10, padding: '10px 12px', margin: 0 }}>
                            <legend style={{ fontSize: 11, fontWeight: 700, color: '#7c6858', padding: '0 6px' }}>📅 جدولة الظهور التلقائي (اختياري)</legend>
                            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                              <label style={{ display: 'grid', gap: 4, fontSize: 11, fontWeight: 700, color: '#7c6858' }}>
                                بداية العرض
                                <input
                                  type="datetime-local"
                                  value={toLocalDateTimeValue(heroBannerForm.startsAt)}
                                  onChange={(e) => setHeroBannerForm((p) => ({
                                    ...p,
                                    startsAt: e.target.value ? new Date(e.target.value).toISOString() : null,
                                  }))}
                                  style={{ ...inputStyle, fontSize: 11, direction: 'ltr' }}
                                />
                              </label>
                              <label style={{ display: 'grid', gap: 4, fontSize: 11, fontWeight: 700, color: '#7c6858' }}>
                                نهاية العرض
                                <input
                                  type="datetime-local"
                                  value={toLocalDateTimeValue(heroBannerForm.endsAt)}
                                  onChange={(e) => setHeroBannerForm((p) => ({
                                    ...p,
                                    endsAt: e.target.value ? new Date(e.target.value).toISOString() : null,
                                  }))}
                                  style={{ ...inputStyle, fontSize: 11, direction: 'ltr' }}
                                />
                              </label>
                            </div>
                            {(heroBannerForm.startsAt || heroBannerForm.endsAt) && (
                              <button
                                type="button"
                                onClick={() => setHeroBannerForm((p) => ({ ...p, startsAt: null, endsAt: null }))}
                                style={{ marginTop: 8, background: '#f5efe9', color: '#7c6858', border: '1px solid #e2d5c8', borderRadius: 7, padding: '4px 10px', fontSize: 11, fontWeight: 700, cursor: 'pointer' }}
                              >
                                مسح الجدولة (ظهور دائم)
                              </button>
                            )}
                          </fieldset>

                          {/* ── Background ── */}
                          <fieldset style={{ border: '1px solid #ede4da', borderRadius: 10, padding: '10px 12px', margin: 0 }}>
                            <legend style={{ fontSize: 11, fontWeight: 700, color: '#7c6858', padding: '0 6px' }}>🎨 صورة أو لون الخلفية</legend>
                            <div style={{ display: 'flex', gap: 7, marginBottom: 12 }}>
                              {[{ id: 'gradient', label: 'تدرج لوني' }, { id: 'color', label: 'لون سادة' }, { id: 'image', label: 'صورة خلفية' }].map(({ id, label }) => (
                                <button key={id} type="button" onClick={() => setHeroBannerForm(p => ({ ...p, backgroundType: id }))}
                                  style={{ flex: 1, padding: '7px', borderRadius: 8, border: `1.5px solid ${heroBannerForm.backgroundType === id ? '#b96d3c' : '#ede4da'}`, background: heroBannerForm.backgroundType === id ? '#fef5ed' : '#fff', fontWeight: 700, fontSize: 11, cursor: 'pointer' }}>
                                  {label}
                                </button>
                              ))}
                            </div>
                            {heroBannerForm.backgroundType === 'gradient' && (
                              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                                <label style={{ fontSize: 11, fontWeight: 700, color: '#7c6858', display: 'grid', gap: 5 }}>
                                  لون البداية
                                  <div style={{ display: 'flex', gap: 7, alignItems: 'center' }}>
                                    <input type="color" value={heroBannerForm.bgGradientStart || '#221208'}
                                      onChange={(e) => setHeroBannerForm(p => ({ ...p, bgGradientStart: e.target.value }))}
                                      style={{ width: 36, height: 32, border: 'none', borderRadius: 7, cursor: 'pointer' }} />
                                    <input type="text" value={heroBannerForm.bgGradientStart || '#221208'}
                                      onChange={(e) => setHeroBannerForm(p => ({ ...p, bgGradientStart: e.target.value }))}
                                      style={{ ...inputStyle, flex: 1, fontSize: 12 }} />
                                  </div>
                                </label>
                                <label style={{ fontSize: 11, fontWeight: 700, color: '#7c6858', display: 'grid', gap: 5 }}>
                                  لون النهاية
                                  <div style={{ display: 'flex', gap: 7, alignItems: 'center' }}>
                                    <input type="color" value={heroBannerForm.bgGradientEnd || '#4A2512'}
                                      onChange={(e) => setHeroBannerForm(p => ({ ...p, bgGradientEnd: e.target.value }))}
                                      style={{ width: 36, height: 32, border: 'none', borderRadius: 7, cursor: 'pointer' }} />
                                    <input type="text" value={heroBannerForm.bgGradientEnd || '#4A2512'}
                                      onChange={(e) => setHeroBannerForm(p => ({ ...p, bgGradientEnd: e.target.value }))}
                                      style={{ ...inputStyle, flex: 1, fontSize: 12 }} />
                                  </div>
                                </label>
                              </div>
                            )}
                            {heroBannerForm.backgroundType === 'color' && (
                              <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
                                <input type="color" value={heroBannerForm.backgroundColor || '#2D1B13'}
                                  onChange={(e) => setHeroBannerForm(p => ({ ...p, backgroundColor: e.target.value }))}
                                  style={{ width: 44, height: 36, border: 'none', borderRadius: 9, cursor: 'pointer' }} />
                                <input type="text" value={heroBannerForm.backgroundColor || '#2D1B13'}
                                  onChange={(e) => setHeroBannerForm(p => ({ ...p, backgroundColor: e.target.value }))}
                                  style={{ ...inputStyle, flex: 1 }} />
                              </div>
                            )}
                            {heroBannerForm.backgroundType === 'image' && (
                              <div style={{ display: 'grid', gap: 10 }}>
                                <label style={{ display: 'grid', gap: 7, fontSize: 11, fontWeight: 700, color: '#7c6858' }}>
                                  ارفع صورة الخلفية من جهازك (حد أقصى 5 ميجابايت)
                                  <input type="file" accept="image/png,image/jpeg,image/webp" onChange={(e) => handleBannerImageUpload(e, 'backgroundImageUrl')}
                                    disabled={uploadingSideImage}
                                    style={{ ...inputStyle, direction: 'ltr', fontSize: 11 }} />
                                </label>
                                <label style={{ display: 'grid', gap: 5, fontSize: 11, fontWeight: 700, color: '#7c6858' }}>
                                  أو الصق رابط الصورة مباشرة
                                  <div style={{ display: 'flex', gap: 6 }}>
                                    <input
                                      type="url"
                                      value={heroBannerForm.backgroundImageUrl || ''}
                                      onChange={(e) => setHeroBannerForm(p => ({ ...p, backgroundImageUrl: e.target.value }))}
                                      placeholder="https://..."
                                      style={{ ...inputStyle, flex: 1, direction: 'ltr', fontSize: 11.5 }}
                                    />
                                    {heroBannerForm.backgroundImageUrl && (
                                      <button
                                        type="button"
                                        onClick={() => setHeroBannerForm(p => ({ ...p, backgroundImageUrl: '' }))}
                                        style={{ background: '#fee2e2', color: '#b42318', border: 'none', borderRadius: 8, padding: '0 10px', fontSize: 11, fontWeight: 700, cursor: 'pointer' }}
                                      >
                                        مسح
                                      </button>
                                    )}
                                  </div>
                                </label>
                                {heroBannerForm.backgroundImageUrl && (
                                  <img src={heroBannerForm.backgroundImageUrl} alt="معاينة صورة الخلفية"
                                    style={{ width: '100%', maxHeight: 120, objectFit: 'cover', borderRadius: 8, border: '1px solid #ede4da' }} />
                                )}
                                <label style={{ fontSize: 11, fontWeight: 700, color: '#7c6858', display: 'grid', gap: 5 }}>
                                  شفافية الطبقة الداكنة ({Math.round((heroBannerForm.bgOverlayOpacity ?? 0.45) * 100)}%)
                                  <input type="range" min={0} max={1} step={0.05}
                                    value={heroBannerForm.bgOverlayOpacity ?? 0.45}
                                    onChange={(e) => setHeroBannerForm(p => ({ ...p, bgOverlayOpacity: Number(e.target.value) }))}
                                    style={{ width: '100%' }} />
                                </label>
                              </div>
                            )}
                          </fieldset>

                          {/* ── Side Image ── */}
                          <fieldset style={{ border: '1px solid #ede4da', borderRadius: 10, padding: '10px 12px', margin: 0 }}>
                            <legend style={{ fontSize: 11, fontWeight: 700, color: '#7c6858', padding: '0 6px' }}>🖼️ الصورة الجانبية (تظهر بجانب الكلام)</legend>
                            <label style={{ display: 'flex', gap: 7, alignItems: 'center', fontSize: 12, fontWeight: 700, cursor: 'pointer', marginBottom: 10 }}>
                              <input type="checkbox" checked={heroBannerForm.showSideImage !== false}
                                onChange={(e) => setHeroBannerForm(p => ({ ...p, showSideImage: e.target.checked }))} />
                              إظهار الصورة الجانبية
                            </label>
                            {heroBannerForm.showSideImage !== false && (
                              <div style={{ display: 'grid', gap: 10 }}>
                                <label style={{ display: 'grid', gap: 7, fontSize: 11, fontWeight: 700, color: '#7c6858' }}>
                                  ارفع صورة من جهازك (حد أقصى 5 ميجابايت)
                                  <input type="file" accept="image/png,image/jpeg,image/webp" onChange={(e) => handleBannerImageUpload(e, 'sideImageUrl')}
                                    disabled={uploadingSideImage}
                                    style={{ ...inputStyle, direction: 'ltr', fontSize: 11 }} />
                                </label>
                                <label style={{ display: 'grid', gap: 5, fontSize: 11, fontWeight: 700, color: '#7c6858' }}>
                                  أو الصق رابط الصورة مباشرة
                                  <div style={{ display: 'flex', gap: 6 }}>
                                    <input
                                      type="url"
                                      value={heroBannerForm.sideImageUrl || ''}
                                      onChange={(e) => setHeroBannerForm(p => ({ ...p, sideImageUrl: e.target.value }))}
                                      placeholder="https://..."
                                      style={{ ...inputStyle, flex: 1, direction: 'ltr', fontSize: 11.5 }}
                                    />
                                    {heroBannerForm.sideImageUrl && (
                                      <button
                                        type="button"
                                        onClick={() => setHeroBannerForm(p => ({ ...p, sideImageUrl: '' }))}
                                        style={{ background: '#fee2e2', color: '#b42318', border: 'none', borderRadius: 8, padding: '0 10px', fontSize: 11, fontWeight: 700, cursor: 'pointer' }}
                                      >
                                        مسح
                                      </button>
                                    )}
                                  </div>
                                </label>
                                {uploadingSideImage && <span style={{ fontSize: 11, color: '#8b7564' }}>جارٍ رفع الصورة...</span>}
                                {heroBannerForm.sideImageUrl && (
                                  <img src={resolveMediaUrl(heroBannerForm.sideImageUrl)} alt="معاينة الصورة الجانبية"
                                    style={{ width: 96, height: 72, objectFit: 'cover', borderRadius: 8, border: '1px solid #ede4da' }} />
                                )}
                                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                                  <label style={{ fontSize: 11, fontWeight: 700, color: '#7c6858', display: 'grid', gap: 5 }}>
                                    العرض (px)
                                    <input type="number" min={40} max={200} value={heroBannerForm.sideImageWidth || 85}
                                      onChange={(e) => setHeroBannerForm(p => ({ ...p, sideImageWidth: Number(e.target.value) }))}
                                      style={inputStyle} />
                                  </label>
                                  <label style={{ fontSize: 11, fontWeight: 700, color: '#7c6858', display: 'grid', gap: 5 }}>
                                    الارتفاع (px)
                                    <input type="number" min={40} max={250} value={heroBannerForm.sideImageHeight || 95}
                                      onChange={(e) => setHeroBannerForm(p => ({ ...p, sideImageHeight: Number(e.target.value) }))}
                                      style={inputStyle} />
                                  </label>
                                </div>
                              </div>
                            )}
                          </fieldset>

                          {/* ── Dimensions ── */}
                          <fieldset style={{ border: '1px solid #ede4da', borderRadius: 10, padding: '10px 12px', margin: 0 }}>
                            <legend style={{ fontSize: 11, fontWeight: 700, color: '#7c6858', padding: '0 6px' }}>📐 الأبعاد والارتفاع</legend>
                            <div style={{ display: 'flex', gap: 7, marginBottom: 10, flexWrap: 'wrap' }}>
                              {[{ label: 'صغير 135px', val: 135 }, { label: 'متوسط 170px', val: 170 }, { label: 'كبير 210px', val: 210 }].map(({ label, val }) => (
                                <button key={val} type="button" onClick={() => setHeroBannerForm(p => ({ ...p, height: val }))}
                                  style={{ padding: '6px 12px', borderRadius: 8, border: `1.5px solid ${heroBannerForm.height === val ? '#b96d3c' : '#ede4da'}`, background: heroBannerForm.height === val ? '#fef5ed' : '#fff', fontWeight: 700, fontSize: 11, cursor: 'pointer' }}>
                                  {label}
                                </button>
                              ))}
                              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                                <input type="number" min={80} max={400} value={heroBannerForm.height || 170}
                                  onChange={(e) => setHeroBannerForm(p => ({ ...p, height: Number(e.target.value) }))}
                                  style={{ ...inputStyle, width: 80, textAlign: 'center' }} />
                                <span style={{ fontSize: 11, color: '#7c6858' }}>px مخصص</span>
                              </div>
                            </div>
                          </fieldset>

                          {/* Save Buttons */}
                          {(() => {
                            const effectiveFixedId =
                              (draftFixedId && bannersList.some((b) => b.id === draftFixedId))
                                ? draftFixedId
                                : (bannerConfig?.fixedBannerId && bannersList.some((b) => b.id === bannerConfig.fixedBannerId)
                                  ? bannerConfig.fixedBannerId
                                  : (bannersList.find((b) => b.isActive)?.id || bannersList[0]?.id || null));
                            const isCurrentlyFixed = heroBannerForm.id === effectiveFixedId;
                            return (
                              <div style={{ display: 'grid', gap: 8, marginTop: 4 }}>
                                <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                                  <button
                                    type="button"
                                    onClick={async () => {
                                      setEditorSavedMsg('');
                                      const res = await handleSaveHeroBanner?.(null, { makeFixed: false });
                                      if (res?.ok) setEditorSavedMsg('✅ تم حفظ ونشر التعديلات في التطبيق بنجاح!');
                                    }}
                                    disabled={savingStudio}
                                    style={{ ...primaryActionBtnStyle, flex: 1, minWidth: 200, padding: '12px 18px', fontSize: 13 }}
                                  >
                                    {savingStudio ? '⏳ جارِ الحفظ والنشر...' : '💾 حفظ ونشر المحتوى في التطبيق'}
                                  </button>
                                  {!isCurrentlyFixed && (
                                    <button
                                      type="button"
                                      onClick={async () => {
                                        setEditorSavedMsg('');
                                        const res = await handleSaveHeroBanner?.(null, { makeFixed: true });
                                        if (res?.ok) {
                                          setDraftFixedId(null);
                                          setEditorSavedMsg('✅ تم حفظ البانر وتفعيله كبانر أساسي ثابت في التطبيق!');
                                        }
                                      }}
                                      disabled={savingStudio}
                                      style={{
                                        padding: '12px 16px',
                                        borderRadius: 12,
                                        border: '1.5px solid #166534',
                                        background: '#dcfce7',
                                        color: '#166534',
                                        fontWeight: 800,
                                        fontSize: 12.5,
                                        cursor: 'pointer',
                                      }}
                                    >
                                      📌 حفظ وتفعيله كبانر أساسي ثابت
                                    </button>
                                  )}
                                </div>
                                {editorSavedMsg && (
                                  <div style={{
                                    padding: '8px 12px',
                                    borderRadius: 9,
                                    background: '#dcfce7',
                                    border: '1px solid #86efac',
                                    color: '#166534',
                                    fontSize: 12,
                                    fontWeight: 700,
                                  }}>
                                    {editorSavedMsg}
                                  </div>
                                )}
                              </div>
                            );
                          })()}
                        </div>
                      </div>

                      {/* ── LIVE PREVIEW ── */}
                      <div style={sectionBoxStyle}>
                        {(() => {
                          const previewMode = draftMode ?? (bannerConfig?.mode || 'single');
                          const previewHasDraft =
                            (draftMode && draftMode !== (bannerConfig?.mode || 'single')) ||
                            (draftFixedId && draftFixedId !== bannerConfig?.fixedBannerId);
                          return (
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14, gap: 8, flexWrap: 'wrap' }}>
                              <h3 style={{ margin: 0, fontSize: 15, color: '#251710', fontWeight: 800 }}>
                                📱 المعاينة المباشرة كما يراها العميل في الموبايل
                              </h3>
                              <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                                <div style={{ display: 'inline-flex', background: '#efe7de', borderRadius: 99, padding: 2 }}>
                                  <button type="button" onClick={() => setPreviewLang('ar')}
                                    style={{ border: 0, borderRadius: 99, padding: '2px 9px', fontSize: 10.5, fontWeight: 800, cursor: 'pointer', background: previewLang === 'ar' ? '#fff' : 'transparent', color: '#251710' }}>
                                    عربي
                                  </button>
                                  <button type="button" onClick={() => setPreviewLang('en')}
                                    style={{ border: 0, borderRadius: 99, padding: '2px 9px', fontSize: 10.5, fontWeight: 800, cursor: 'pointer', background: previewLang === 'en' ? '#fff' : 'transparent', color: '#251710' }}>
                                    EN
                                  </button>
                                </div>
                                <span style={{
                                  fontSize: 11,
                                  fontWeight: 700,
                                  color: previewHasDraft ? '#92400e' : '#166534',
                                  background: previewHasDraft ? '#fef3c7' : '#dcfce7',
                                  border: `1px solid ${previewHasDraft ? '#fcd34d' : '#86efac'}`,
                                  padding: '2px 9px',
                                  borderRadius: 99,
                                }}>
                                  {previewHasDraft ? 'معاينة قبل التفعيل: ' : 'مُفعّل الآن: '}
                                  {previewMode === 'carousel'
                                    ? 'سلايدر متحرك فقط'
                                    : previewMode === 'fixed_plus_carousel'
                                      ? 'بانر ثابت + سلايدر تحته'
                                      : previewMode === 'carousel_plus_fixed'
                                        ? 'سلايدر + بانر ثابت تحته'
                                        : 'بانر ثابت فقط'}
                                </span>
                              </div>
                            </div>
                          );
                        })()}

                        {(() => {
                          const mergedBanners = bannersList.map((b) => (b.id === editingBannerId ? { ...b, ...heroBannerForm } : b));
                          const visiblePreviewBanners = mergedBanners.filter((b) => b.isVisible !== false);
                          const renderPreviewCard = (banner) => {
                            const tagText = getLocalizedBannerText(banner, 'tag', previewLang);
                            const titleText = getLocalizedBannerText(banner, 'title', previewLang);
                            const subtitleText = getLocalizedBannerText(banner, 'subtitle', previewLang);
                            const promoColor = banner.promoTextColor || '#ECA062';
                            const cardBg = banner.backgroundType === 'image' && banner.backgroundImageUrl
                              ? {
                                  backgroundImage: `linear-gradient(rgba(0,0,0,${banner.bgOverlayOpacity ?? 0.45}), rgba(0,0,0,${banner.bgOverlayOpacity ?? 0.45})), url(${resolveMediaUrl(banner.backgroundImageUrl)})`,
                                  backgroundSize: 'cover',
                                  backgroundPosition: 'center',
                                }
                              : banner.backgroundType === 'color'
                                ? { background: banner.backgroundColor || '#2D1B13' }
                                : { background: `linear-gradient(135deg, ${banner.bgGradientStart || '#221208'} 0%, ${banner.bgGradientEnd || '#4A2512'} 100%)` };

                            return (
                              <div dir={previewLang === 'en' ? 'ltr' : 'rtl'} style={{
                                ...cardBg,
                                minHeight: `${banner.height || 170}px`,
                                padding: 18,
                                borderRadius: 22,
                                boxShadow: '0 8px 24px rgba(34,18,8,0.28)',
                                border: '1px solid rgba(243,199,141,0.35)',
                                display: 'flex',
                                alignItems: 'center',
                                gap: 14,
                                transition: 'all 0.25s ease',
                              }}>
                                <div style={{ flex: 1, minWidth: 0 }}>
                                  <div style={{ display: 'flex', gap: 7, flexWrap: 'wrap', marginBottom: 8 }}>
                                    {banner.showTag !== false && tagText && (
                                      <span style={{ background: banner.tagBgColor || '#ECA062', color: banner.tagTextColor || '#221208', fontSize: 10, fontWeight: 900, padding: '3px 8px', borderRadius: 6 }}>
                                        {tagText}
                                      </span>
                                    )}
                                    {banner.targetType === 'cafe' && banner.targetCafeName && (
                                      <span style={{ background: 'rgba(0,0,0,0.4)', color: '#fff', fontSize: 10, fontWeight: 700, padding: '3px 8px', borderRadius: 6, border: '1px solid rgba(255,255,255,0.2)' }}>
                                        ☕ {banner.targetCafeName}
                                      </span>
                                    )}
                                  </div>
                                  {banner.showTitle !== false && titleText && (
                                    <h4 style={{ margin: '0 0 4px', fontSize: 17, fontWeight: 900, color: banner.textColor || '#fff', lineHeight: 1.25 }}>
                                      {titleText}
                                    </h4>
                                  )}
                                  {banner.showSubtitle !== false && subtitleText && (
                                    <p style={{ margin: '0 0 10px', fontSize: 11, color: banner.textColor || '#fff', opacity: 0.85, lineHeight: 1.4 }}>
                                      {subtitleText}
                                    </p>
                                  )}
                                  {banner.showPromoCode !== false && banner.promoCode && (
                                    <span style={{ background: 'rgba(255,255,255,0.12)', border: '1px solid rgba(255,255,255,0.22)', padding: '4px 9px', borderRadius: 7, fontSize: 10.5, color: promoColor, fontWeight: 800 }}>
                                      🏷️ {previewLang === 'en' ? 'CODE' : 'كود'}: {banner.promoCode}
                                    </span>
                                  )}
                                </div>
                                {banner.showSideImage !== false && banner.sideImageUrl && (
                                  <div style={{ width: banner.sideImageWidth || 85, height: banner.sideImageHeight || 95, borderRadius: 16, overflow: 'hidden', flexShrink: 0, background: 'rgba(255,255,255,0.08)' }}>
                                    <img src={resolveMediaUrl(banner.sideImageUrl)} alt="side"
                                      style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                                      onError={(e) => { e.currentTarget.style.display = 'none'; }} />
                                  </div>
                                )}
                              </div>
                            );
                          };

                          const mode = draftMode ?? (bannerConfig?.mode || 'single');
                          const previewFixedId =
                            (draftFixedId && mergedBanners.some((b) => b.id === draftFixedId))
                              ? draftFixedId
                              : (bannerConfig?.fixedBannerId && mergedBanners.some((b) => b.id === bannerConfig.fixedBannerId)
                                ? bannerConfig.fixedBannerId
                                : (mergedBanners.find((b) => b.isActive)?.id || mergedBanners[0]?.id || null));

                          if (visiblePreviewBanners.length === 0) {
                            return (
                              <div style={{ padding: 24, textAlign: 'center', background: '#faf7f4', borderRadius: 14, color: '#888', fontSize: 13 }}>
                                🔴 لا توجد بنرات مرئية حالياً لعرضها
                              </div>
                            );
                          }

                          const plan = resolveBannerDisplayPlan({
                            banners: visiblePreviewBanners,
                            bannerConfig: { mode, fixedBannerId: previewFixedId },
                            includeAllVisibleInPreview: true,
                          });
                          const carouselItems = plan.carouselBanners;
                          const fixedBanner = plan.fixedBanner;

                          if (mode === 'single') {
                            return (
                              <div>
                                <div style={{ fontSize: 10.5, color: '#166534', fontWeight: 700, marginBottom: 6 }}>📌 البانر الأساسي الثابت (في وش الصفحة):</div>
                                {fixedBanner && renderPreviewCard(fixedBanner)}
                              </div>
                            );
                          }

                          const safeIdx = carouselItems.length > 0 ? Math.min(previewSlideIdx, carouselItems.length - 1) : 0;
                          const activeSlide = carouselItems[safeIdx] || heroBannerForm;

                          const sliderBlock = carouselItems.length > 0 ? (
                            <div>
                              <div style={{ fontSize: 10.5, color: '#9a5327', fontWeight: 700, marginBottom: 4 }}>
                                🎞️ السلايدر المتحرك (يقلّب بين {carouselItems.length} {carouselItems.length === 1 ? 'شريحة' : 'شرائح'}):
                              </div>
                              {renderPreviewCard(activeSlide)}
                              {carouselItems.length > 1 && (
                                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 8, padding: '0 4px' }}>
                                  <button
                                    type="button"
                                    onClick={() => setPreviewSlideIdx((safeIdx - 1 + carouselItems.length) % carouselItems.length)}
                                    style={{ border: '1px solid #e2d5c8', background: '#fff', borderRadius: 8, padding: '3px 10px', fontSize: 12, fontWeight: 800, cursor: 'pointer' }}
                                  >
                                    ‹ السابق
                                  </button>
                                  <div style={{ display: 'flex', gap: 5, alignItems: 'center' }}>
                                    {carouselItems.map((item, idx) => (
                                      <button
                                        key={item.id}
                                        type="button"
                                        onClick={() => setPreviewSlideIdx(idx)}
                                        aria-label={`بنر ${idx + 1}`}
                                        style={{
                                          width: idx === safeIdx ? 18 : 7,
                                          height: 7,
                                          borderRadius: 99,
                                          border: 0,
                                          padding: 0,
                                          cursor: 'pointer',
                                          background: idx === safeIdx ? '#b96d3c' : '#d6c7b8',
                                          transition: 'all 0.2s ease',
                                        }}
                                      />
                                    ))}
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() => setPreviewSlideIdx((safeIdx + 1) % carouselItems.length)}
                                    style={{ border: '1px solid #e2d5c8', background: '#fff', borderRadius: 8, padding: '3px 10px', fontSize: 12, fontWeight: 800, cursor: 'pointer' }}
                                  >
                                    التالي ›
                                  </button>
                                </div>
                              )}
                            </div>
                          ) : null;

                          const fixedBlock = fixedBanner ? (
                            <div>
                              <div style={{ fontSize: 10.5, color: '#166534', fontWeight: 700, marginBottom: 4 }}>
                                📌 البانر الأساسي الثابت {mode === 'fixed_plus_carousel' ? '(في وش الصفحة)' : '(بالأسفل)'}:
                              </div>
                              {renderPreviewCard(fixedBanner)}
                            </div>
                          ) : null;

                          return (
                            <div style={{ display: 'grid', gap: 12 }}>
                              {mode === 'fixed_plus_carousel' ? (
                                <>
                                  {fixedBlock}
                                  {sliderBlock}
                                </>
                              ) : (
                                <>
                                  {sliderBlock}
                                  {fixedBlock}
                                </>
                              )}
                            </div>
                          );
                        })()}

                        <div style={{ marginTop: 16, padding: '10px 14px', background: '#faf7f4', borderRadius: 10, fontSize: 11, color: '#7c6858', lineHeight: 1.5 }}>
                          <strong>💡 تلميحات:</strong><br/>
                          • لإخفاء أي عنصر: أزل علامة ✓ من الخيار المقابل<br/>
                          • صورة الخلفية الكاملة: اختر "صورة خلفية" وأدخل رابط الصورة<br/>
                          • لربط البانر بكافيه: اختر "كافيه محدد" والنقر على البانر يفتح الكافيه مباشرةً
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })()}

              {/* ======================================================== */}
              {/* SUB-TAB 3: SEARCH & CATEGORIES */}
              {/* ======================================================== */}
              {studioSubTab === 'search_categories' && (
                <div className="studio-search-grid">
                  {/* Search Bar Config */}
                  <div style={sectionBoxStyle}>
                    <h3 style={{ margin: '0 0 16px', fontSize: 16, color: '#251710', fontWeight: 800 }}>
                      🔍 شريط البحث في الموبايل
                    </h3>
                    <form onSubmit={handleSaveSearchConfig} style={{ display: 'grid', gap: 14 }}>
                      <label style={{ display: 'grid', gap: 6, fontSize: 12, fontWeight: 700, color: '#7c6858' }}>
                        نص التلميح في شريط البحث (عربي)
                        <input
                          type="text"
                          value={searchForm.placeholderAr}
                          onChange={(e) => setSearchForm((prev) => ({ ...prev, placeholderAr: e.target.value }))}
                          style={inputStyle}
                        />
                      </label>
                      <label style={{ display: 'grid', gap: 6, fontSize: 12, fontWeight: 700, color: '#7c6858' }}>
                        نص التلميح في شريط البحث (إنجليزي)
                        <input
                          type="text"
                          value={searchForm.placeholderEn}
                          onChange={(e) => setSearchForm((prev) => ({ ...prev, placeholderEn: e.target.value }))}
                          style={{ ...inputStyle, direction: 'ltr' }}
                        />
                      </label>

                      {/* Search Bar Preview */}
                      <div style={{ marginTop: 10, padding: 14, background: '#faf7f4', borderRadius: 12, border: '1px solid #ede4da' }}>
                        <div style={{ fontSize: 11, fontWeight: 700, color: '#7c6858', marginBottom: 8 }}>المعاينة في التطبيق:</div>
                        <div style={{ display: 'flex', alignItems: 'center', background: '#fff', borderRadius: 14, padding: '9px 12px', border: '1px solid #e0d5c8', gap: 8 }}>
                          <span>🔍</span>
                          <span style={{ fontSize: 12, color: '#9E8B7E' }}>{searchForm.placeholderAr}</span>
                        </div>
                      </div>

                      <button
                        type="submit"
                        disabled={savingStudio}
                        style={{ ...primaryActionBtnStyle, marginTop: 8 }}
                      >
                        {savingStudio ? 'جارِ الحفظ...' : '💾 حفظ إعدادات البحث'}
                      </button>
                    </form>
                  </div>

                  {/* Café directory filters are managed separately from home menu categories. */}
                  <div style={sectionBoxStyle}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
                      <div>
                        <h3 style={{ margin: 0, fontSize: 16, color: '#251710', fontWeight: 800 }}>
                          ☕ فلاتر دليل الكافيهات
                        </h3>
                        <p style={{ margin: '3px 0 0', fontSize: 12, color: '#7c6858' }}>
                          أضف أو احذف تصنيفًا يطابق تصنيف الكافيه أو أحد أقسام منيوه.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={handleAddDirectoryFilter}
                        style={{ ...actionBtnStyle, background: '#ede4da', fontWeight: 800 }}
                      >
                        + فلتر جديد
                      </button>
                    </div>
                    <div style={{ display: 'grid', gap: 10 }}>
                      {directoryFiltersList.map((filter, idx) => (
                        <div key={filter.id || idx} style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                          <input
                            type="text"
                            value={filter.nameAr}
                            onChange={(e) => handleUpdateDirectoryFilter(idx, 'nameAr', e.target.value)}
                            style={{ ...inputStyle, flex: 1.5 }}
                            placeholder="اسم الفلتر بالعربي"
                          />
                          <input
                            type="text"
                            value={filter.nameEn || ''}
                            onChange={(e) => handleUpdateDirectoryFilter(idx, 'nameEn', e.target.value)}
                            style={{ ...inputStyle, flex: 1.2, direction: 'ltr' }}
                            placeholder="Filter name in English"
                          />
                          {directoryFiltersList.length > 1 && (
                            <button
                              type="button"
                              onClick={() => handleRemoveDirectoryFilter(idx)}
                              style={{ background: '#fee2e2', color: '#b91c1c', border: 'none', borderRadius: 6, padding: '7px 10px', cursor: 'pointer', fontWeight: 700 }}
                              title="حذف الفلتر"
                            >
                              ✕
                            </button>
                          )}
                        </div>
                      ))}
                    </div>
                    <button
                      type="button"
                      onClick={handleSaveDirectoryFilters}
                      disabled={savingStudio}
                      style={{ ...primaryActionBtnStyle, width: '100%', marginTop: 14 }}
                    >
                      {savingStudio ? 'جارِ الحفظ...' : '💾 حفظ فلاتر دليل الكافيهات'}
                    </button>
                  </div>

                  {/* Categories Chips Manager */}
                  <div style={sectionBoxStyle}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
                      <div>
                        <h3 style={{ margin: 0, fontSize: 16, color: '#251710', fontWeight: 800 }}>
                          🏷️ تصنيفات وأيقونات المشروبات (Categories)
                        </h3>
                        <p style={{ margin: '3px 0 0', fontSize: 12, color: '#7c6858' }}>
                          الشرائح التي تظهر أعلى الشاشة الرئيسية لفلترة المشروبات
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={handleAddCategory}
                        style={{ ...actionBtnStyle, background: '#ede4da', fontWeight: 800 }}
                      >
                        + تصنيف جديد
                      </button>
                    </div>

                    <div style={{ display: 'grid', gap: 10, maxHeight: 300, overflowY: 'auto', paddingRight: 4 }}>
                      {categoriesList.map((cat, idx) => (
                        <div
                          key={cat.id || idx}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: 10,
                            padding: '10px 12px',
                            background: '#faf7f4',
                            borderRadius: 10,
                            border: '1px solid #ede4da',
                          }}
                        >
                          <input
                            type="text"
                            value={cat.nameAr}
                            onChange={(e) => handleUpdateCategory(idx, 'nameAr', e.target.value)}
                            style={{ ...inputStyle, flex: 1.5 }}
                            placeholder="الاسم بالعربي (مثال: ☕ الكل)"
                          />
                          <input
                            type="text"
                            value={cat.nameEn || ''}
                            onChange={(e) => handleUpdateCategory(idx, 'nameEn', e.target.value)}
                            style={{ ...inputStyle, flex: 1.2, direction: 'ltr' }}
                            placeholder="English (e.g. ☕ All)"
                          />
                          {categoriesList.length > 1 && (
                            <button
                              type="button"
                              onClick={() => handleRemoveCategory(idx)}
                              style={{ background: '#fee2e2', color: '#b91c1c', border: 'none', borderRadius: 6, padding: '7px 10px', cursor: 'pointer', fontWeight: 700 }}
                              title="حذف التصنيف"
                            >
                              ✕
                            </button>
                          )}
                        </div>
                      ))}
                    </div>

                    {/* Live Preview Strip */}
                    <div style={{ marginTop: 14, padding: 12, background: '#fff', borderRadius: 12, border: '1px solid #ebdcd0' }}>
                      <div style={{ fontSize: 11, fontWeight: 700, color: '#7c6858', marginBottom: 8 }}>المعاينة كشرائح تفاعلية:</div>
                      <div style={{ display: 'flex', gap: 6, overflowX: 'auto', paddingBottom: 4 }}>
                        {categoriesList.map((cat, idx) => (
                          <div
                            key={idx}
                            style={{
                              padding: '5px 12px',
                              borderRadius: 18,
                              background: idx === 0 ? '#251710' : '#f7f3ed',
                              color: idx === 0 ? '#fff' : '#251710',
                              fontSize: 11.5,
                              fontWeight: 700,
                              whiteSpace: 'nowrap',
                              border: '1px solid #e0d5c8',
                            }}
                          >
                            {cat.nameAr}
                          </div>
                        ))}
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={handleSaveCategories}
                      disabled={savingStudio}
                      style={{ ...primaryActionBtnStyle, width: '100%', marginTop: 14 }}
                    >
                      {savingStudio ? 'جارِ الحفظ...' : '💾 حفظ وتحديث التصنيفات في الموبايل'}
                    </button>
                  </div>

                  {/* App Branding Copy, Greetings & Bottom Nav Labels (Ar + En) */}
                  <div style={{ ...sectionBoxStyle, gridColumn: '1 / -1' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14, flexWrap: 'wrap', gap: 10 }}>
                      <div>
                        <h3 style={{ margin: 0, fontSize: 16, color: '#251710', fontWeight: 800 }}>
                          ✍️ نصوص الهوية والتحية والشريط السفلي (عربي + إنجليزي)
                        </h3>
                        <p style={{ margin: '3px 0 0', fontSize: 12, color: '#7c6858' }}>
                          تحكم كامل في اسم البراند، رسائل الترحيب الصباحية/المسائية، وتسميات أزرار الشريط السفلي حسب لغة العميل
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={handleSaveAppCopy}
                        disabled={savingStudio}
                        style={primaryActionBtnStyle}
                      >
                        {savingStudio ? 'جارِ الحفظ...' : '💾 حفظ نصوص الهوية والتنقل'}
                      </button>
                    </div>

                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
                      <label style={{ display: 'grid', gap: 4, fontSize: 11.5, fontWeight: 700, color: '#7c6858' }}>
                        اسم الهوية بالهيدر (عربي)
                        <input type="text" value={appCopyForm.brandNameAr || ''}
                          onChange={(e) => setAppCopyForm((p) => ({ ...p, brandNameAr: e.target.value }))}
                          style={inputStyle} />
                      </label>
                      <label style={{ display: 'grid', gap: 4, fontSize: 11.5, fontWeight: 700, color: '#7c6858' }}>
                        اسم الهوية بالهيدر (EN)
                        <input type="text" value={appCopyForm.brandNameEn || ''}
                          onChange={(e) => setAppCopyForm((p) => ({ ...p, brandNameEn: e.target.value }))}
                          style={{ ...inputStyle, direction: 'ltr' }} />
                      </label>
                      <label style={{ display: 'grid', gap: 4, fontSize: 11.5, fontWeight: 700, color: '#7c6858' }}>
                        تحية الصباح (عربي)
                        <input type="text" value={appCopyForm.morningGreetingAr || ''}
                          onChange={(e) => setAppCopyForm((p) => ({ ...p, morningGreetingAr: e.target.value }))}
                          style={inputStyle} />
                      </label>
                      <label style={{ display: 'grid', gap: 4, fontSize: 11.5, fontWeight: 700, color: '#7c6858' }}>
                        تحية الصباح (EN)
                        <input type="text" value={appCopyForm.morningGreetingEn || ''}
                          onChange={(e) => setAppCopyForm((p) => ({ ...p, morningGreetingEn: e.target.value }))}
                          style={{ ...inputStyle, direction: 'ltr' }} />
                      </label>
                      <label style={{ display: 'grid', gap: 4, fontSize: 11.5, fontWeight: 700, color: '#7c6858' }}>
                        تحية الظهر (عربي)
                        <input type="text" value={appCopyForm.afternoonGreetingAr || ''}
                          onChange={(e) => setAppCopyForm((p) => ({ ...p, afternoonGreetingAr: e.target.value }))}
                          style={inputStyle} />
                      </label>
                      <label style={{ display: 'grid', gap: 4, fontSize: 11.5, fontWeight: 700, color: '#7c6858' }}>
                        تحية الظهر (EN)
                        <input type="text" value={appCopyForm.afternoonGreetingEn || ''}
                          onChange={(e) => setAppCopyForm((p) => ({ ...p, afternoonGreetingEn: e.target.value }))}
                          style={{ ...inputStyle, direction: 'ltr' }} />
                      </label>
                      <label style={{ display: 'grid', gap: 4, fontSize: 11.5, fontWeight: 700, color: '#7c6858' }}>
                        تحية المساء (عربي)
                        <input type="text" value={appCopyForm.eveningGreetingAr || ''}
                          onChange={(e) => setAppCopyForm((p) => ({ ...p, eveningGreetingAr: e.target.value }))}
                          style={inputStyle} />
                      </label>
                      <label style={{ display: 'grid', gap: 4, fontSize: 11.5, fontWeight: 700, color: '#7c6858' }}>
                        تحية المساء (EN)
                        <input type="text" value={appCopyForm.eveningGreetingEn || ''}
                          onChange={(e) => setAppCopyForm((p) => ({ ...p, eveningGreetingEn: e.target.value }))}
                          style={{ ...inputStyle, direction: 'ltr' }} />
                      </label>
                    </div>

                    <div style={{ marginTop: 14, paddingTop: 12, borderTop: '1px solid #ede4da' }}>
                      <div style={{ fontSize: 12, fontWeight: 800, color: '#251710', marginBottom: 8 }}>🧭 تسميات شريط التنقل السفلي:</div>
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 10 }}>
                        {[
                          { arKey: 'homeAr', enKey: 'homeEn', label: 'التبويب 1 (الرئيسية)' },
                          { arKey: 'offersAr', enKey: 'offersEn', label: 'التبويب 2 (العروض)' },
                          { arKey: 'rewardsAr', enKey: 'rewardsEn', label: 'التبويب 3 (المكافآت)' },
                          { arKey: 'cafesAr', enKey: 'cafesEn', label: 'التبويب 4 (المقاهي)' },
                          { arKey: 'profileAr', enKey: 'profileEn', label: 'التبويب 5 (حسابي)' },
                        ].map(({ arKey, enKey, label }) => (
                          <div key={arKey} style={{ background: '#faf7f4', padding: 9, borderRadius: 10, border: '1px solid #ede4da', display: 'grid', gap: 5 }}>
                            <span style={{ fontSize: 10.5, fontWeight: 800, color: '#7c6858' }}>{label}</span>
                            <input
                              type="text"
                              value={appCopyForm.navLabels?.[arKey] || ''}
                              onChange={(e) => setAppCopyForm((p) => ({ ...p, navLabels: { ...(p.navLabels || {}), [arKey]: e.target.value } }))}
                              style={{ ...inputStyle, padding: '4px 8px', fontSize: 11.5 }}
                              placeholder="عربي"
                            />
                            <input
                              type="text"
                              value={appCopyForm.navLabels?.[enKey] || ''}
                              onChange={(e) => setAppCopyForm((p) => ({ ...p, navLabels: { ...(p.navLabels || {}), [enKey]: e.target.value } }))}
                              style={{ ...inputStyle, padding: '4px 8px', fontSize: 11.5, direction: 'ltr' }}
                              placeholder="English"
                            />
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* ======================================================== */}
              {/* SUB-TAB 4: HOME SCREEN LAYOUT & SECTIONS */}
              {/* ======================================================== */}
              {studioSubTab === 'layout' && (
                <div style={sectionBoxStyle}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
                    <div>
                      <h3 style={{ margin: 0, fontSize: 16, color: '#251710', fontWeight: 800 }}>
                        📱 أقسام الصفحة الرئيسية في تطبيق الموبايل
                      </h3>
                      <p style={{ margin: '3px 0 0', fontSize: 12, color: '#7c6858' }}>
                        التحكم في إظهار أو إخفاء أقسام التطبيق وتعديل العناوين التي تظهر للعميل
                      </p>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                      {layoutSavedMsg && (
                        <span style={{ fontSize: 12, fontWeight: 700, color: '#166534', background: '#ecfdf5', border: '1px solid #bbf7d0', padding: '6px 12px', borderRadius: 10 }}>
                          {layoutSavedMsg}
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={async () => {
                          setLayoutSavedMsg('');
                          const ok = await handleSaveSections();
                          if (ok !== false) {
                            setLayoutSavedMsg('✅ تم حفظ الترتيب والإعدادات ونشرها للتطبيق');
                            setTimeout(() => setLayoutSavedMsg(''), 4000);
                          }
                        }}
                        disabled={savingStudio}
                        style={primaryActionBtnStyle}
                      >
                        {savingStudio ? 'جارِ الحفظ...' : '💾 حفظ التخطيط في التطبيق'}
                      </button>
                    </div>
                  </div>

                  <div style={{ display: 'grid', gap: 12 }}>
                    {sectionsList.map((sec, idx) => {
                      const icon = sec.id === 'hero_banner'
                        ? '🎴'
                        : sec.id === 'active_order'
                          ? '⏱️'
                          : sec.id === 'quick_reorder'
                            ? '⚡'
                            : sec.id === 'categories'
                              ? '🏷️'
                              : sec.id === 'cafes_list'
                                ? '☕'
                                : sec.id === 'top_products'
                                  ? '🥤'
                                  : '🎁';
                      return (
                      <div
                        key={sec.id}
                        className="studio-section-row"
                        style={{
                          padding: '14px 18px',
                          borderRadius: 12,
                          background: sec.isVisible ? '#fff' : '#faf7f4',
                          border: sec.isVisible ? '1.5px solid #ebdcd0' : '1px dashed #d1c5b8',
                          opacity: sec.isVisible ? 1 : 0.65,
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                            <button
                              type="button"
                              disabled={idx === 0 || !handleMoveSection}
                              onClick={() => handleMoveSection?.(sec.id, -1)}
                              title="تحريك لأعلى"
                              style={{
                                width: 26,
                                height: 22,
                                borderRadius: 6,
                                border: '1px solid #e2d5c8',
                                background: idx === 0 ? '#f5efe9' : '#fff',
                                color: idx === 0 ? '#bbb' : '#251710',
                                cursor: idx === 0 ? 'not-allowed' : 'pointer',
                                fontSize: 11,
                                lineHeight: 1,
                                padding: 0,
                              }}
                            >
                              ▲
                            </button>
                            <button
                              type="button"
                              disabled={idx === sectionsList.length - 1 || !handleMoveSection}
                              onClick={() => handleMoveSection?.(sec.id, 1)}
                              title="تحريك لأسفل"
                              style={{
                                width: 26,
                                height: 22,
                                borderRadius: 6,
                                border: '1px solid #e2d5c8',
                                background: idx === sectionsList.length - 1 ? '#f5efe9' : '#fff',
                                color: idx === sectionsList.length - 1 ? '#bbb' : '#251710',
                                cursor: idx === sectionsList.length - 1 ? 'not-allowed' : 'pointer',
                                fontSize: 11,
                                lineHeight: 1,
                                padding: 0,
                              }}
                            >
                              ▼
                            </button>
                          </div>
                          <span style={{ fontSize: 20 }}>{icon}</span>
                          <div>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                              <strong style={{ fontSize: 14, color: '#251710' }}>{sec.name}</strong>
                              <span style={{ fontSize: 10.5, color: '#8a7260', background: '#f5efe8', padding: '2px 7px', borderRadius: 99, fontWeight: 700 }}>
                                ترتيب #{idx + 1}
                              </span>
                            </div>
                            {sec.id === 'quick_reorder' && (
                              <div style={{ fontSize: 11, color: '#7c6858', marginTop: 3 }}>
                                يظهر تلقائياً للعميل الذي لديه طلب سابق (محلياً بدون أي طلبات إضافية على السيرفر)
                              </div>
                            )}
                            {(sec.title !== undefined || sec.titleEn !== undefined) && (
                              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 6 }}>
                                <input
                                  type="text"
                                  value={sec.title || ''}
                                  onChange={(e) => handleUpdateSectionTitle(sec.id, e.target.value)}
                                  style={{ ...inputStyle, padding: '4px 8px', fontSize: 11.5, width: 'min(220px, 100%)' }}
                                  placeholder="العنوان بالعربي"
                                />
                                <input
                                  type="text"
                                  value={sec.titleEn || ''}
                                  onChange={(e) => handleUpdateSectionField?.(sec.id, 'titleEn', e.target.value)}
                                  style={{ ...inputStyle, padding: '4px 8px', fontSize: 11.5, width: 'min(220px, 100%)', direction: 'ltr' }}
                                  placeholder="Title in English"
                                />
                              </div>
                            )}
                            {(sec.subtitleAr !== undefined || sec.subtitleEn !== undefined) && (
                              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 5 }}>
                                <input
                                  type="text"
                                  value={sec.subtitleAr || ''}
                                  onChange={(e) => handleUpdateSectionField?.(sec.id, 'subtitleAr', e.target.value)}
                                  style={{ ...inputStyle, padding: '4px 8px', fontSize: 11, width: 'min(220px, 100%)' }}
                                  placeholder="شارة فرعية (عربي)"
                                />
                                <input
                                  type="text"
                                  value={sec.subtitleEn || ''}
                                  onChange={(e) => handleUpdateSectionField?.(sec.id, 'subtitleEn', e.target.value)}
                                  style={{ ...inputStyle, padding: '4px 8px', fontSize: 11, width: 'min(220px, 100%)', direction: 'ltr' }}
                                  placeholder="Secondary label (EN)"
                                />
                              </div>
                            )}
                            {(sec.id === 'top_products' || sec.id === 'cafes_list') && (
                              <label style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 7, fontSize: 12, color: '#6b5749' }}>
                                {sec.id === 'cafes_list' ? 'عدد المقاهي الظاهرة' : 'عدد المنتجات الظاهرة'}
                                <input
                                  type="number"
                                  min="1"
                                  max="24"
                                  value={sec.itemCount ?? (sec.id === 'cafes_list' ? 8 : 4)}
                                  onChange={(e) => handleUpdateSectionItemCount(sec.id, e.target.value)}
                                  style={{ ...inputStyle, padding: '4px 8px', fontSize: 12, width: 72 }}
                                />
                              </label>
                            )}
                          </div>
                        </div>

                        <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontSize: 13, fontWeight: 700 }}>
                          <input
                            type="checkbox"
                            checked={sec.isVisible}
                            onChange={() => handleToggleSection(sec.id)}
                            style={{ width: 18, height: 18, cursor: 'pointer' }}
                          />
                          {sec.isVisible ? (
                            <span style={{ color: '#166534' }}>مفعل وظاهر</span>
                          ) : (
                            <span style={{ color: '#888' }}>مخفي</span>
                          )}
                        </label>
                      </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* ======================================================== */}
              {/* SUB-TAB 5: OFFERS SCREEN CONTROL */}
              {/* ======================================================== */}
              {studioSubTab === 'offers' && (
                <div style={sectionBoxStyle}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16, flexWrap: 'wrap', gap: 10 }}>
                    <div>
                      <h3 style={{ margin: 0, fontSize: 16, color: '#251710', fontWeight: 800 }}>
                        🎁 التحكم الكامل في صفحة العروض بالـ Mobile App
                      </h3>
                      <p style={{ margin: '3px 0 0', fontSize: 12, color: '#7c6858' }}>
                        حدّد نظام العرض (بطاقة مميزة كبيرة أم شبكة متساوية)، اختر العرض المميز المثبت من قاعدة البيانات، وتحكم في البطاقات والنصوص بالعربي والإنجليزي
                      </p>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                      {offersSavedMsg && (
                        <span style={{ fontSize: 12, fontWeight: 700, color: '#166534', background: '#ecfdf5', border: '1px solid #bbf7d0', padding: '6px 12px', borderRadius: 10 }}>
                          {offersSavedMsg}
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={async () => {
                          setOffersSavedMsg('');
                          const ok = await handleSaveOffersScreen?.();
                          if (ok !== false) {
                            setOffersSavedMsg('✅ تم حفظ إعدادات صفحة العروض ونشرها');
                            setTimeout(() => setOffersSavedMsg(''), 4000);
                          }
                        }}
                        disabled={savingStudio}
                        style={primaryActionBtnStyle}
                      >
                        {savingStudio ? 'جارِ الحفظ...' : '💾 حفظ إعدادات صفحة العروض'}
                      </button>
                    </div>
                  </div>

                  <div style={{ display: 'grid', gap: 16 }}>
                    {/* Layout Mode & Featured Offer Selection */}
                    <div style={{ border: '1px solid #eadfd4', borderRadius: 14, padding: 16, background: '#fdfbf8', display: 'grid', gap: 14 }}>
                      <div style={{ fontSize: 13.5, fontWeight: 800, color: '#251710' }}>
                        1) نظام عرض البطاقات والـ Featured Offer (من المتحكم في الحجم الكبير؟)
                      </div>

                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12 }}>
                        <label style={{ display: 'grid', gap: 6, fontSize: 12.5, fontWeight: 700, color: '#5c4b3f' }}>
                          وضع تخطيط صفحة العروض:
                          <select
                            value={offersScreenForm.layoutMode || 'featured_plus_list'}
                            onChange={(e) => setOffersScreenForm?.((p) => ({ ...p, layoutMode: e.target.value }))}
                            style={sortSelectStyle}
                          >
                            <option value="featured_plus_list">بطاقة عرض مميز كبير + قائمة باقي العروض</option>
                            <option value="list_only">كل العروض بحجم موحّد (بدون بطاقة كبيرة)</option>
                          </select>
                        </label>

                        {offersScreenForm.layoutMode !== 'list_only' && (
                          <>
                            <label style={{ display: 'grid', gap: 6, fontSize: 12.5, fontWeight: 700, color: '#5c4b3f' }}>
                              العرض المميز المثبت (Featured Offer):
                              <select
                                value={offersScreenForm.featuredOfferId || ''}
                                onChange={(e) => setOffersScreenForm?.((p) => ({ ...p, featuredOfferId: e.target.value }))}
                                style={sortSelectStyle}
                              >
                                <option value="">تلقائي حسب القاعدة المختارة</option>
                                {studioOffersList.map((offer) => (
                                  <option key={offer.id} value={offer.id}>
                                    {(offer.cafeName || offer.cafeId) + ' — ' + offer.title + (offer.code ? ` (${offer.code})` : '')}
                                  </option>
                                ))}
                              </select>
                            </label>

                            <label style={{ display: 'grid', gap: 6, fontSize: 12.5, fontWeight: 700, color: '#5c4b3f' }}>
                              الترتيب التلقائي (عند عدم تثبيت عرض):
                              <select
                                value={offersScreenForm.autoSelectMode || 'random'}
                                onChange={(e) => setOffersScreenForm?.((p) => ({ ...p, autoSelectMode: e.target.value }))}
                                style={sortSelectStyle}
                                disabled={Boolean(offersScreenForm.featuredOfferId)}
                              >
                                <option value="random">عشوائي عادل كل زيارة (بدون أولوية لكافيه — افتراضي)</option>
                                <option value="latest">أحدث عرض مضاف</option>
                                <option value="highest_discount">أكبر قيمة خصم</option>
                              </select>
                            </label>
                          </>
                        )}

                        <label style={{ display: 'grid', gap: 6, fontSize: 12.5, fontWeight: 700, color: '#5c4b3f' }}>
                          الحد الأقصى للعروض المحملة:
                          <input
                            type="number"
                            min="1"
                            max="100"
                            value={offersScreenForm.maxOffers ?? 60}
                            onChange={(e) => setOffersScreenForm?.((p) => ({ ...p, maxOffers: Number(e.target.value || 60) }))}
                            style={inputStyle}
                          />
                        </label>
                      </div>

                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 18, paddingTop: 4 }}>
                        <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5, fontWeight: 700, color: '#251710', cursor: 'pointer' }}>
                          <input
                            type="checkbox"
                            checked={offersScreenForm.showNearbyCard !== false}
                            onChange={(e) => setOffersScreenForm?.((p) => ({ ...p, showNearbyCard: e.target.checked }))}
                          />
                          إظهار بطاقة «عرض قريب منك»
                        </label>
                        <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5, fontWeight: 700, color: '#251710', cursor: 'pointer' }}>
                          <input
                            type="checkbox"
                            checked={offersScreenForm.showPreferredAreasCard !== false}
                            onChange={(e) => setOffersScreenForm?.((p) => ({ ...p, showPreferredAreasCard: e.target.checked }))}
                          />
                          إظهار بطاقة «عروض مناطقي المفضلة»
                        </label>
                        <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5, fontWeight: 700, color: '#251710', cursor: 'pointer' }}>
                          <input
                            type="checkbox"
                            checked={offersScreenForm.showPromoCode !== false}
                            onChange={(e) => setOffersScreenForm?.((p) => ({ ...p, showPromoCode: e.target.checked }))}
                          />
                          إظهار زر نسخ كود الخصم على البطاقات
                        </label>
                      </div>
                    </div>

                    <CuratedOrderEditor
                      title="ترتيب ظهور العروض في صفحة العروض"
                      entityLabel="عرض"
                      entityPluralLabel="عروض"
                      form={offersScreenForm}
                      setForm={setOffersScreenForm}
                      pinnedFieldKey="pinnedOfferIds"
                      items={studioOffersList}
                      formatItemLabel={(offer) =>
                        `${offer.cafeName || offer.cafeNameEn || offer.cafeId} — ${offer.title || offer.titleEn || offer.code || offer.id}${offer.code ? ` (${offer.code})` : ''}`
                      }
                      inputStyle={inputStyle}
                      sortSelectStyle={sortSelectStyle}
                      actionBtnStyle={actionBtnStyle}
                    />
                    {offersScreenForm.orderMode === 'pinned_then_random' &&
                      Number(offersScreenForm.maxOffers ?? 60) < Number(offersScreenForm.pinnedCount ?? 10) && (
                        <div style={{ fontSize: 12, fontWeight: 700, color: '#9a3412', background: '#fff7ed', border: '1px solid #fed7aa', borderRadius: 10, padding: '8px 12px' }}>
                          ⚠️ تنبيه: «الحد الأقصى للعروض المحملة» ({offersScreenForm.maxOffers ?? 60}) أقل من «عدد المراكز المثبتة» ({offersScreenForm.pinnedCount ?? 10})، وبالتالي سيتم قص العروض الزائدة في التطبيق حتى ترفع الحد الأقصى.
                        </div>
                      )}

                    {/* Bilingual Texts */}
                    <div style={{ border: '1px solid #eadfd4', borderRadius: 14, padding: 16, background: '#fdfbf8', display: 'grid', gap: 12 }}>
                      <div style={{ fontSize: 13.5, fontWeight: 800, color: '#251710' }}>
                        2) النصوص والعناوين (عربي / إنجليزي)
                      </div>
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 10 }}>
                        {[
                          ['عنوان الصفحة (عربي)', 'pageTitleAr', 'rtl'],
                          ['Page Title (EN)', 'pageTitleEn', 'ltr'],
                          ['شارة العرض المميز (عربي)', 'featuredBadgeAr', 'rtl'],
                          ['Featured Badge (EN)', 'featuredBadgeEn', 'ltr'],
                          ['عنوان باقي العروض (عربي)', 'moreOffersTitleAr', 'rtl'],
                          ['More Offers Title (EN)', 'moreOffersTitleEn', 'ltr'],
                          ['زر فتح المقهى (عربي)', 'openCafeButtonAr', 'rtl'],
                          ['Open Cafe Button (EN)', 'openCafeButtonEn', 'ltr'],
                          ['عنوان بطاقة القرب (عربي)', 'nearbyTitleAr', 'rtl'],
                          ['Nearby Title (EN)', 'nearbyTitleEn', 'ltr'],
                          ['وصف بطاقة القرب (عربي)', 'nearbySubtitleAr', 'rtl'],
                          ['Nearby Subtitle (EN)', 'nearbySubtitleEn', 'ltr'],
                          ['زر بطاقة القرب (عربي)', 'nearbyButtonAr', 'rtl'],
                          ['Nearby Button (EN)', 'nearbyButtonEn', 'ltr'],
                          ['عنوان المناطق المفضلة (عربي)', 'preferredAreasTitleAr', 'rtl'],
                          ['Preferred Areas Title (EN)', 'preferredAreasTitleEn', 'ltr'],
                          ['وصف المناطق المفضلة (عربي)', 'preferredAreasSubtitleAr', 'rtl'],
                          ['Preferred Areas Subtitle (EN)', 'preferredAreasSubtitleEn', 'ltr'],
                        ].map(([label, key, dir]) => (
                          <label key={key} style={{ display: 'grid', gap: 4, fontSize: 11.5, fontWeight: 700, color: '#6b5749' }}>
                            {label}
                            {key.toLowerCase().includes('subtitle') ? (
                              <textarea
                                rows={2}
                                value={offersScreenForm[key] || ''}
                                onChange={(e) => setOffersScreenForm?.((p) => ({ ...p, [key]: e.target.value }))}
                                style={{ ...inputStyle, direction: dir, fontSize: 12, resize: 'vertical' }}
                              />
                            ) : (
                              <input
                                type="text"
                                value={offersScreenForm[key] || ''}
                                onChange={(e) => setOffersScreenForm?.((p) => ({ ...p, [key]: e.target.value }))}
                                style={{ ...inputStyle, direction: dir, fontSize: 12 }}
                              />
                            )}
                          </label>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* ======================================================== */}
              {/* SUB-TAB 6: REWARDS & LOYALTY SCREEN CONTROL */}
              {/* ======================================================== */}
              {studioSubTab === 'rewards' && (
                <div style={sectionBoxStyle}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16, flexWrap: 'wrap', gap: 10 }}>
                    <div>
                      <h3 style={{ margin: 0, fontSize: 16, color: '#251710', fontWeight: 800 }}>
                        🏆 التحكم في صفحة المكافآت وبطاقات الولاء في التطبيق
                      </h3>
                      <p style={{ margin: '3px 0 0', fontSize: 12, color: '#7c6858' }}>
                        التحكم في ظهور بطاقات كل الكافيهات الشريكة أو النشطة فقط، زر الاستبدال السريع، وكافة النصوص والقواعد بالعربي والإنجليزي بدون أرقام ثابتة
                      </p>
                    </div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                      {rewardsSavedMsg && (
                        <span style={{ fontSize: 12, fontWeight: 700, color: '#166534', background: '#ecfdf5', border: '1px solid #bbf7d0', padding: '6px 12px', borderRadius: 10 }}>
                          {rewardsSavedMsg}
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={async () => {
                          setRewardsSavedMsg('');
                          const ok = await handleSaveRewardsScreen?.();
                          if (ok !== false) {
                            setRewardsSavedMsg('✅ تم حفظ إعدادات صفحة المكافآت ونشرها');
                            setTimeout(() => setRewardsSavedMsg(''), 4000);
                          }
                        }}
                        disabled={savingStudio}
                        style={primaryActionBtnStyle}
                      >
                        {savingStudio ? 'جارِ الحفظ...' : '💾 حفظ إعدادات صفحة المكافآت'}
                      </button>
                    </div>
                  </div>

                  <div style={{ display: 'grid', gap: 16 }}>
                    <div style={{ border: '1px solid #eadfd4', borderRadius: 14, padding: 16, background: '#fdfbf8', display: 'grid', gap: 12 }}>
                      <div style={{ fontSize: 13.5, fontWeight: 800, color: '#251710' }}>
                        1) خيارات العرض وسلوك البطاقات
                      </div>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 18 }}>
                        <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5, fontWeight: 700, color: '#251710', cursor: 'pointer' }}>
                          <input
                            type="checkbox"
                            checked={rewardsScreenForm.showAllPartnerCafes === true}
                            onChange={(e) => setRewardsScreenForm?.((p) => ({ ...p, showAllPartnerCafes: e.target.checked }))}
                          />
                          إظهار بطاقات كل المقاهي الشريكة حتى لو لم يطلب العميل منها (افتراضياً معطّل لتقليل التكلفة وعرض كافيهات العميل فقط)
                        </label>
                        <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5, fontWeight: 700, color: '#251710', cursor: 'pointer' }}>
                          <input
                            type="checkbox"
                            checked={rewardsScreenForm.showSummaryCard !== false}
                            onChange={(e) => setRewardsScreenForm?.((p) => ({ ...p, showSummaryCard: e.target.checked }))}
                          />
                          إظهار بطاقة الملخص العلوية (مجموع الأختام)
                        </label>
                        <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5, fontWeight: 700, color: '#251710', cursor: 'pointer' }}>
                          <input
                            type="checkbox"
                            checked={rewardsScreenForm.showFilterBar !== false}
                            onChange={(e) => setRewardsScreenForm?.((p) => ({ ...p, showFilterBar: e.target.checked }))}
                          />
                          إظهار شريط الفلاتر
                        </label>
                        <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5, fontWeight: 700, color: '#251710', cursor: 'pointer' }}>
                          <input
                            type="checkbox"
                            checked={rewardsScreenForm.enableQuickRedeem !== false}
                            onChange={(e) => setRewardsScreenForm?.((p) => ({ ...p, enableQuickRedeem: e.target.checked }))}
                          />
                          تفعيل زر استبدال المكافأة الفوري عند اكتمال البطاقة
                        </label>
                        <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5, fontWeight: 700, color: '#251710', cursor: 'pointer' }}>
                          <input
                            type="checkbox"
                            checked={rewardsScreenForm.showHowItWorks !== false}
                            onChange={(e) => setRewardsScreenForm?.((p) => ({ ...p, showHowItWorks: e.target.checked }))}
                          />
                          إظهار كارت «كيف يعمل برنامج الولاء»
                        </label>
                      </div>
                    </div>

                    <CuratedOrderEditor
                      title="ترتيب ظهور الكافيهات في صفحة المكافآت"
                      entityLabel="كافيه"
                      entityPluralLabel="كافيهات"
                      form={rewardsScreenForm}
                      setForm={setRewardsScreenForm}
                      pinnedFieldKey="pinnedCafeIds"
                      items={cafes.filter((c) => !c.isTest && !c.isSuspended && c.isListed !== false)}
                      formatItemLabel={formatStudioCafeOptionLabel}
                      inputStyle={inputStyle}
                      sortSelectStyle={sortSelectStyle}
                      actionBtnStyle={actionBtnStyle}
                    />
                    {rewardsScreenForm.orderMode === 'pinned_then_random' &&
                      rewardsScreenForm.showAllPartnerCafes !== true && (
                        <div style={{ fontSize: 12, fontWeight: 700, color: '#5c4b3f', background: '#fefce8', border: '1px solid #fde68a', borderRadius: 10, padding: '8px 12px' }}>
                          💡 ملاحظة: خيار «إظهار بطاقات كل المقاهي الشريكة» معطّل حالياً، لذلك سيُطبّق الترتيب المثبت على الكافيهات التي طلب منها العميل بالفعل فقط.
                        </div>
                      )}

                    <div style={{ border: '1px solid #eadfd4', borderRadius: 14, padding: 16, background: '#fdfbf8', display: 'grid', gap: 12 }}>
                      <div style={{ fontSize: 13.5, fontWeight: 800, color: '#251710' }}>
                        2) النصوص والقواعد الديناميكية (عربي / إنجليزي)
                      </div>
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 10 }}>
                        {[
                          ['عنوان الصفحة (عربي)', 'pageTitleAr', 'rtl'],
                          ['Page Title (EN)', 'pageTitleEn', 'ltr'],
                          ['شارة البنر العلوي (عربي)', 'bannerBadgeAr', 'rtl'],
                          ['Banner Badge (EN)', 'bannerBadgeEn', 'ltr'],
                          ['عنوان البنر الرئيسي (عربي)', 'bannerTitleAr', 'rtl'],
                          ['Banner Title (EN)', 'bannerTitleEn', 'ltr'],
                          ['وصف البنر (عربي)', 'bannerSubtitleAr', 'rtl'],
                          ['Banner Subtitle (EN)', 'bannerSubtitleEn', 'ltr'],
                          ['زر الاستبدال عند الاكتمال (عربي)', 'redeemButtonAr', 'rtl'],
                          ['Redeem Button (EN)', 'redeemButtonEn', 'ltr'],
                          ['زر اطلب الآن (عربي)', 'orderNowButtonAr', 'rtl'],
                          ['Order Now Button (EN)', 'orderNowButtonEn', 'ltr'],
                          ['عنوان شرح البرنامج (عربي)', 'howItWorksTitleAr', 'rtl'],
                          ['How It Works Title (EN)', 'howItWorksTitleEn', 'ltr'],
                          ['القاعدة 1 (عربي)', 'rule1Ar', 'rtl'],
                          ['Rule 1 (EN)', 'rule1En', 'ltr'],
                          ['القاعدة 2 (عربي)', 'rule2Ar', 'rtl'],
                          ['Rule 2 (EN)', 'rule2En', 'ltr'],
                          ['القاعدة 3 (عربي)', 'rule3Ar', 'rtl'],
                          ['Rule 3 (EN)', 'rule3En', 'ltr'],
                        ].map(([label, key, dir]) => (
                          <label key={key} style={{ display: 'grid', gap: 4, fontSize: 11.5, fontWeight: 700, color: '#6b5749' }}>
                            {label}
                            {(key.includes('Subtitle') || key.startsWith('rule')) ? (
                              <textarea
                                rows={2}
                                value={rewardsScreenForm[key] || ''}
                                onChange={(e) => setRewardsScreenForm?.((p) => ({ ...p, [key]: e.target.value }))}
                                style={{ ...inputStyle, direction: dir, fontSize: 12, resize: 'vertical' }}
                              />
                            ) : (
                              <input
                                type="text"
                                value={rewardsScreenForm[key] || ''}
                                onChange={(e) => setRewardsScreenForm?.((p) => ({ ...p, [key]: e.target.value }))}
                                style={{ ...inputStyle, direction: dir, fontSize: 12 }}
                              />
                            )}
                          </label>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* ======================================================== */}
              {/* SUB-TAB 8: CAFES SCREEN STUDIO CONTROLS */}
              {/* ======================================================== */}
              {studioSubTab === 'cafes' && (
                <div style={{ display: 'grid', gap: 20 }}>
                  <div className="studio-panel" style={sectionBoxStyle}>
                    <div className="studio-panel-heading" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12, marginBottom: 16 }}>
                      <div>
                        <h3 style={{ margin: 0, fontSize: 16, color: '#251710', fontWeight: 800 }}>
                          ☕ إعدادات ومحتوى صفحة الكافيهات (Cafés Directory)
                        </h3>
                        <p style={{ margin: '3px 0 0', fontSize: 12, color: '#7c6858' }}>
                          تحكم مباشر في خيارات الفلترة والعرض والعناوين ثنائية اللغة في شاشة دليل الكافيهات بالتطبيق.
                        </p>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                        {cafesSavedMsg && (
                          <span style={{ fontSize: 12, fontWeight: 700, color: '#166534', background: '#ecfdf5', border: '1px solid #bbf7d0', padding: '6px 12px', borderRadius: 10 }}>
                            {cafesSavedMsg}
                          </span>
                        )}
                        <button
                          type="button"
                          disabled={savingStudio}
                          onClick={async () => {
                            setCafesSavedMsg('');
                            const ok = await handleSaveCafesScreen?.();
                            if (ok !== false) {
                              setCafesSavedMsg('✅ تم حفظ إعدادات صفحة الكافيهات ونشرها');
                              setTimeout(() => setCafesSavedMsg(''), 4000);
                            }
                          }}
                          style={primaryActionBtnStyle}
                        >
                          {savingStudio ? 'جارٍ الحفظ...' : '💾 حفظ ونشر للتطبيق'}
                        </button>
                      </div>
                    </div>

                    <div style={{ display: 'grid', gap: 14 }}>
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 10, padding: 14, borderRadius: 14, border: '1px solid #ede4da', background: '#faf6f1' }}>
                        {[
                          ['showSearchBar', 'إظهار شريط البحث'],
                          ['showFilterBar', 'إظهار شريط فلاتر التصنيفات'],
                          ['showOpenNowFilter', 'إظهار فلتر «مفتوح الآن»'],
                          ['showFavoritesFilter', 'إظهار فلتر «المفضلة»'],
                          ['showLoyaltyProgress', 'إظهار شريط أختام الولاء أسفل كل كافيه'],
                          ['showActiveOfferBadge', 'إظهار شارة العرض النشط'],
                          ['showRatingBadge', 'إظهار تقييم النجوم'],
                          ['hideClosedCafesByDefault', 'إخفاء الكافيهات المغلقة تلقائياً في تبويب «الكل»'],
                        ].map(([key, label]) => (
                          <label key={key} style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontSize: 12.5, fontWeight: 700, color: '#251710' }}>
                            <input
                              type="checkbox"
                              checked={key === 'hideClosedCafesByDefault' ? cafesScreenForm[key] === true : cafesScreenForm[key] !== false}
                              onChange={(e) => setCafesScreenForm?.((p) => ({ ...p, [key]: e.target.checked }))}
                            />
                            {label}
                          </label>
                        ))}
                      </div>

                      <CuratedOrderEditor
                        title="ترتيب ظهور الكافيهات في صفحة المقاهي"
                        entityLabel="كافيه"
                        entityPluralLabel="كافيهات"
                        form={cafesScreenForm}
                        setForm={setCafesScreenForm}
                        pinnedFieldKey="pinnedCafeIds"
                        items={cafes.filter((c) => !c.isTest && !c.isSuspended && c.isListed !== false)}
                        formatItemLabel={formatStudioCafeOptionLabel}
                        inputStyle={inputStyle}
                        sortSelectStyle={sortSelectStyle}
                        actionBtnStyle={actionBtnStyle}
                      />

                      <div style={{ padding: 14, borderRadius: 14, border: '1px solid #ede4da', background: '#fff', display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 10 }}>
                        {[
                          ['عنوان الصفحة (عربي)', 'pageTitleAr', 'rtl'],
                          ['Page Title (EN)', 'pageTitleEn', 'ltr'],
                          ['العنوان الفرعي (عربي)', 'subtitleAr', 'rtl'],
                          ['Subtitle (EN)', 'subtitleEn', 'ltr'],
                          ['نص مربع البحث (عربي)', 'searchPlaceholderAr', 'rtl'],
                          ['Search Placeholder (EN)', 'searchPlaceholderEn', 'ltr'],
                        ].map(([label, key, dir]) => (
                          <label key={key} style={{ display: 'grid', gap: 4, fontSize: 11.5, fontWeight: 700, color: '#6b5749' }}>
                            {label}
                            {key.toLowerCase().includes('subtitle') ? (
                              <textarea
                                rows={2}
                                value={cafesScreenForm[key] || ''}
                                onChange={(e) => setCafesScreenForm?.((p) => ({ ...p, [key]: e.target.value }))}
                                style={{ ...inputStyle, direction: dir, fontSize: 12, resize: 'vertical' }}
                              />
                            ) : (
                              <input
                                type="text"
                                value={cafesScreenForm[key] || ''}
                                onChange={(e) => setCafesScreenForm?.((p) => ({ ...p, [key]: e.target.value }))}
                                style={{ ...inputStyle, direction: dir, fontSize: 12 }}
                              />
                            )}
                          </label>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* Theme Create / Edit Modal */}
              {showThemeModal && (
                <div
                  style={{
                    position: 'fixed',
                    top: 0,
                    left: 0,
                    right: 0,
                    bottom: 0,
                    background: 'rgba(0,0,0,0.5)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    zIndex: 9999,
                    padding: 20,
                  }}
                >
                  <div
                    style={{
                      background: '#fff',
                      borderRadius: 18,
                      width: '100%',
                      maxWidth: 620,
                      maxHeight: '90vh',
                      overflowY: 'auto',
                      padding: 24,
                      boxShadow: '0 20px 40px rgba(0,0,0,0.2)',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 18 }}>
                      <h3 style={{ margin: 0, fontSize: 17, color: '#251710', fontWeight: 800 }}>
                        {themeForm.id ? '✏️ تعديل ألوان وخط الثيم' : '✨ إنشاء ثيم مخصص جديد'}
                      </h3>
                      <button
                        type="button"
                        onClick={() => setShowThemeModal(false)}
                        style={{ background: 'none', border: 'none', fontSize: 18, cursor: 'pointer', color: '#888' }}
                      >
                        ✕
                      </button>
                    </div>

                    <form onSubmit={handleSaveThemeSubmit} style={{ display: 'grid', gap: 14 }}>
                      <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 1fr', gap: 12 }}>
                        <label style={{ display: 'grid', gap: 6, fontSize: 12, fontWeight: 700, color: '#7c6858' }}>
                          اسم الثيم (عربي)
                          <input
                            type="text"
                            required
                            value={themeForm.nameAr}
                            onChange={(e) => setThemeForm((prev) => ({ ...prev, nameAr: e.target.value }))}
                            style={inputStyle}
                            placeholder="مثال: ثيم القهوة الذهبية"
                          />
                        </label>
                        <label style={{ display: 'grid', gap: 6, fontSize: 12, fontWeight: 700, color: '#7c6858' }}>
                          اسم الثيم (إنجليزي)
                          <input
                            type="text"
                            value={themeForm.nameEn}
                            onChange={(e) => setThemeForm((prev) => ({ ...prev, nameEn: e.target.value }))}
                            style={{ ...inputStyle, direction: 'ltr' }}
                            placeholder="e.g. Golden Coffee"
                          />
                        </label>
                      </div>

                      <label style={{ display: 'grid', gap: 6, fontSize: 12, fontWeight: 700, color: '#7c6858' }}>
                        الخط المطبق على التطبيق
                        <select
                          value={themeForm.fontId}
                          onChange={(e) => setThemeForm((prev) => ({ ...prev, fontId: e.target.value }))}
                          style={sortSelectStyle}
                        >
                          {fonts.map((f) => (
                            <option key={f.id} value={f.id}>
                              {f.displayName} ({f.fontFamily})
                            </option>
                          ))}
                        </select>
                      </label>

                      {/* Color Palette Grid */}
                      <div style={{ background: '#faf7f4', padding: 14, borderRadius: 12, border: '1px solid #ebdcd0' }}>
                        <div style={{ fontSize: 12, fontWeight: 800, color: '#251710', marginBottom: 12 }}>
                          🎨 تخصيص ألوان الواجهة:
                        </div>

                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                          {/* Primary Color */}
                          <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, fontSize: 12, fontWeight: 700 }}>
                            اللون الرئيسي (Primary):
                            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                              <input
                                type="color"
                                value={themeForm.tokens.primary}
                                onChange={(e) => setThemeForm((prev) => ({ ...prev, tokens: { ...prev.tokens, primary: e.target.value } }))}
                                style={{ width: 34, height: 34, border: 'none', cursor: 'pointer', borderRadius: 6 }}
                              />
                              <input
                                type="text"
                                value={themeForm.tokens.primary}
                                onChange={(e) => setThemeForm((prev) => ({ ...prev, tokens: { ...prev.tokens, primary: e.target.value } }))}
                                style={{ ...inputStyle, width: 80, padding: 4, textAlign: 'center', fontSize: 11 }}
                              />
                            </div>
                          </label>

                          {/* Secondary Color */}
                          <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, fontSize: 12, fontWeight: 700 }}>
                            اللون الثانوي (Secondary):
                            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                              <input
                                type="color"
                                value={themeForm.tokens.secondary}
                                onChange={(e) => setThemeForm((prev) => ({ ...prev, tokens: { ...prev.tokens, secondary: e.target.value } }))}
                                style={{ width: 34, height: 34, border: 'none', cursor: 'pointer', borderRadius: 6 }}
                              />
                              <input
                                type="text"
                                value={themeForm.tokens.secondary}
                                onChange={(e) => setThemeForm((prev) => ({ ...prev, tokens: { ...prev.tokens, secondary: e.target.value } }))}
                                style={{ ...inputStyle, width: 80, padding: 4, textAlign: 'center', fontSize: 11 }}
                              />
                            </div>
                          </label>

                          {/* Accent Color */}
                          <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, fontSize: 12, fontWeight: 700 }}>
                            لون التمييز (Accent):
                            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                              <input
                                type="color"
                                value={themeForm.tokens.accent}
                                onChange={(e) => setThemeForm((prev) => ({ ...prev, tokens: { ...prev.tokens, accent: e.target.value } }))}
                                style={{ width: 34, height: 34, border: 'none', cursor: 'pointer', borderRadius: 6 }}
                              />
                              <input
                                type="text"
                                value={themeForm.tokens.accent}
                                onChange={(e) => setThemeForm((prev) => ({ ...prev, tokens: { ...prev.tokens, accent: e.target.value } }))}
                                style={{ ...inputStyle, width: 80, padding: 4, textAlign: 'center', fontSize: 11 }}
                              />
                            </div>
                          </label>

                          {/* Surface Card Color */}
                          <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, fontSize: 12, fontWeight: 700 }}>
                            لون البطاقات (Surface):
                            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                              <input
                                type="color"
                                value={themeForm.tokens.surface}
                                onChange={(e) => setThemeForm((prev) => ({ ...prev, tokens: { ...prev.tokens, surface: e.target.value } }))}
                                style={{ width: 34, height: 34, border: 'none', cursor: 'pointer', borderRadius: 6 }}
                              />
                              <input
                                type="text"
                                value={themeForm.tokens.surface}
                                onChange={(e) => setThemeForm((prev) => ({ ...prev, tokens: { ...prev.tokens, surface: e.target.value } }))}
                                style={{ ...inputStyle, width: 80, padding: 4, textAlign: 'center', fontSize: 11 }}
                              />
                            </div>
                          </label>

                          {/* Background Color */}
                          <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, fontSize: 12, fontWeight: 700 }}>
                            خلفية التطبيق (Background):
                            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                              <input
                                type="color"
                                value={themeForm.tokens.background}
                                onChange={(e) => setThemeForm((prev) => ({ ...prev, tokens: { ...prev.tokens, background: e.target.value } }))}
                                style={{ width: 34, height: 34, border: 'none', cursor: 'pointer', borderRadius: 6 }}
                              />
                              <input
                                type="text"
                                value={themeForm.tokens.background}
                                onChange={(e) => setThemeForm((prev) => ({ ...prev, tokens: { ...prev.tokens, background: e.target.value } }))}
                                style={{ ...inputStyle, width: 80, padding: 4, textAlign: 'center', fontSize: 11 }}
                              />
                            </div>
                          </label>

                          {/* Text Main Color */}
                          <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, fontSize: 12, fontWeight: 700 }}>
                            لون النصوص الرئيسية:
                            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                              <input
                                type="color"
                                value={themeForm.tokens.textMain}
                                onChange={(e) => setThemeForm((prev) => ({ ...prev, tokens: { ...prev.tokens, textMain: e.target.value } }))}
                                style={{ width: 34, height: 34, border: 'none', cursor: 'pointer', borderRadius: 6 }}
                              />
                              <input
                                type="text"
                                value={themeForm.tokens.textMain}
                                onChange={(e) => setThemeForm((prev) => ({ ...prev, tokens: { ...prev.tokens, textMain: e.target.value } }))}
                                style={{ ...inputStyle, width: 80, padding: 4, textAlign: 'center', fontSize: 11 }}
                              />
                            </div>
                          </label>

                          {/* Text Muted Color */}
                          <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, fontSize: 12, fontWeight: 700 }}>
                            لون النصوص الفرعية:
                            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                              <input
                                type="color"
                                value={themeForm.tokens.textMuted || '#7c6858'}
                                onChange={(e) => setThemeForm((prev) => ({ ...prev, tokens: { ...prev.tokens, textMuted: e.target.value } }))}
                                style={{ width: 34, height: 34, border: 'none', cursor: 'pointer', borderRadius: 6 }}
                              />
                              <input
                                type="text"
                                value={themeForm.tokens.textMuted || '#7c6858'}
                                onChange={(e) => setThemeForm((prev) => ({ ...prev, tokens: { ...prev.tokens, textMuted: e.target.value } }))}
                                style={{ ...inputStyle, width: 80, padding: 4, textAlign: 'center', fontSize: 11 }}
                              />
                            </div>
                          </label>

                          {/* Border Color */}
                          <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, fontSize: 12, fontWeight: 700 }}>
                            لون الحدود (Border):
                            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                              <input
                                type="color"
                                value={themeForm.tokens.border || '#ecdccf'}
                                onChange={(e) => setThemeForm((prev) => ({ ...prev, tokens: { ...prev.tokens, border: e.target.value } }))}
                                style={{ width: 34, height: 34, border: 'none', cursor: 'pointer', borderRadius: 6 }}
                              />
                              <input
                                type="text"
                                value={themeForm.tokens.border || '#ecdccf'}
                                onChange={(e) => setThemeForm((prev) => ({ ...prev, tokens: { ...prev.tokens, border: e.target.value } }))}
                                style={{ ...inputStyle, width: 80, padding: 4, textAlign: 'center', fontSize: 11 }}
                              />
                            </div>
                          </label>

                          {/* Border Radius */}
                          <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, fontSize: 12, fontWeight: 700 }}>
                            انحناء الحواف (Radius):
                            <select
                              value={themeForm.tokens.borderRadius || '16px'}
                              onChange={(e) => setThemeForm((prev) => ({ ...prev, tokens: { ...prev.tokens, borderRadius: e.target.value } }))}
                              style={{ ...sortSelectStyle, width: 122, padding: '5px 8px', fontSize: 11.5 }}
                            >
                              {['10px', '14px', '16px', '20px', '24px'].map((r) => (
                                <option key={r} value={r}>{r}</option>
                              ))}
                            </select>
                          </label>
                        </div>
                      </div>

                      <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, fontWeight: 700, cursor: 'pointer' }}>
                        <input
                          type="checkbox"
                          checked={themeForm.isDefault}
                          onChange={(e) => setThemeForm((prev) => ({ ...prev, isDefault: e.target.checked }))}
                        />
                        تعيين هذا الثيم كثيم افتراضي نشط للتطبيق فور الحفظ
                      </label>

                      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 12 }}>
                        <button
                          type="button"
                          onClick={() => setShowThemeModal(false)}
                          style={{ ...actionBtnStyle, padding: '10px 18px' }}
                        >
                          إلغاء
                        </button>
                        <button
                          type="submit"
                          disabled={savingStudio}
                          style={{ ...primaryActionBtnStyle, padding: '10px 22px' }}
                        >
                          {savingStudio ? 'جارِ الحفظ...' : '💾 حفظ الثيم'}
                        </button>
                      </div>
                    </form>
                  </div>
                </div>
              )}
            </div>
  );
}
