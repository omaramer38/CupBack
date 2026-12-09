import { useMemo, useState } from 'react';
import { calculateCustomItemPrice, normalizeProductOptions } from '../../data/defaultVariants.js';
import { getFontFamilyCss } from '../../data/fontsData.js';

export default function PhoneSimulator({
  config,
  products = [],
  phoneLang = 'ar',
  setPhoneLang,
  phoneThemeMode = 'light',
  setPhoneThemeMode,
  notify,
}) {
  const isPhoneAr = phoneLang === 'ar';
  const activePhoneFont = phoneLang === 'en' ? config.fontFamilyEn : config.fontFamily;
  const radiusPx = config.borderRadius === 'pill' ? '22px' : config.borderRadius === 'sharp' ? '4px' : '12px';

  // Tabs inside phone
  const [phoneTab, setPhoneTab] = useState('menu'); // 'menu' | 'about' | 'reviews'
  const [phoneCategory, setPhoneCategory] = useState('all');
  const [isFavorite, setIsFavorite] = useState(false);

  // Cart state inside phone simulator
  const [cartItems, setCartItems] = useState([]);
  const [isCartOpen, setIsCartOpen] = useState(false);

  // Product Customization Bottom Sheet state
  const [customizingProduct, setCustomizingProduct] = useState(null);
  const [selectedSizeId, setSelectedSizeId] = useState('single');
  const [selectedSugarId, setSelectedSugarId] = useState('s0');
  const [selectedMilkId, setSelectedMilkId] = useState('m_full');
  const [selectedExtraIds, setSelectedExtraIds] = useState([]);
  const [itemQuantity, setItemQuantity] = useState(1);

  // Computed phone theme background & text
  const phoneThemeStyles = useMemo(() => {
    const isDark = phoneThemeMode === 'dark' || config.surfaceTheme === 'dark_espresso';
    if (isDark) {
      return {
        bg: '#140d07',
        cardBg: '#21160d',
        text: '#f7eee7',
        textMuted: '#aa9889',
        border: '#3a291d',
      };
    }
    if (config.surfaceTheme === 'matcha_slate') {
      return {
        bg: '#f2f6f3',
        cardBg: '#ffffff',
        text: '#172e23',
        textMuted: '#587366',
        border: '#dce8df',
      };
    }
    if (config.surfaceTheme === 'pure_white') {
      return {
        bg: '#f8f9fa',
        cardBg: '#ffffff',
        text: '#1a1a1a',
        textMuted: '#666666',
        border: '#e9ecef',
      };
    }
    // Default: warm_cream
    return {
      bg: '#faf6f0',
      cardBg: '#ffffff',
      text: '#24170f',
      textMuted: '#78685c',
      border: '#ece2d6',
    };
  }, [config.surfaceTheme, phoneThemeMode]);

  // Categories list for phone menu preview
  const menuCategories = [
    { id: 'all', labelAr: 'الكل', labelEn: 'All' },
    { id: 'قهوة ساخنة', labelAr: 'قهوة ساخنة', labelEn: 'Hot Coffee' },
    { id: 'قهوة باردة', labelAr: 'قهوة باردة', labelEn: 'Cold Brew' },
    { id: 'مخبوزات وحلويات', labelAr: 'مخبوزات', labelEn: 'Pastries' },
  ];

  // Filtered products for phone
  const previewProducts = useMemo(() => {
    const normProds = products.map((p) => normalizeProductOptions(p));
    if (phoneCategory === 'all') return normProds.slice(0, 8);
    return normProds
      .filter((p) => p.category === phoneCategory || p.categoryEn === phoneCategory)
      .slice(0, 8);
  }, [products, phoneCategory]);

  // Open customization bottom sheet for a product
  const handleOpenCustomizer = (prod) => {
    const norm = normalizeProductOptions(prod);
    setCustomizingProduct(norm);
    setSelectedSizeId(norm.sizes?.[0]?.id || 'single');
    setSelectedSugarId(norm.sugarOptions?.[0]?.id || 's0');
    setSelectedMilkId(norm.milkOptions?.[0]?.id || 'm_full');
    setSelectedExtraIds([]);
    setItemQuantity(1);
  };

  // Toggle extras checkbox
  const handleToggleExtra = (extraId) => {
    setSelectedExtraIds((prev) =>
      prev.includes(extraId) ? prev.filter((id) => id !== extraId) : [...prev, extraId]
    );
  };

  // Unit price of currently customized item
  const currentCustomizedUnitPrice = useMemo(() => {
    if (!customizingProduct) return 0;
    return calculateCustomItemPrice(
      customizingProduct,
      selectedSizeId,
      selectedSugarId,
      selectedMilkId,
      selectedExtraIds
    );
  }, [customizingProduct, selectedSizeId, selectedSugarId, selectedMilkId, selectedExtraIds]);

  const currentCustomizedTotalPrice = currentCustomizedUnitPrice * itemQuantity;

  // Add customized item to simulator cart
  const handleConfirmAddToCart = () => {
    if (!customizingProduct) return;

    const sizeObj = customizingProduct.sizes?.find((s) => s.id === selectedSizeId);
    const sugarObj = customizingProduct.sugarOptions?.find((s) => s.id === selectedSugarId);
    const milkObj = customizingProduct.milkOptions?.find((m) => m.id === selectedMilkId);
    const extraObjs = customizingProduct.extras?.filter((e) => selectedExtraIds.includes(e.id)) || [];

    const newItem = {
      id: `cart-${Date.now()}`,
      productName: isPhoneAr ? customizingProduct.name : customizingProduct.nameEn || customizingProduct.name,
      image: customizingProduct.image,
      sizeName: isPhoneAr ? sizeObj?.name : sizeObj?.nameEn || sizeObj?.name,
      sugarName: customizingProduct.hasSugarOptions ? (isPhoneAr ? sugarObj?.label : sugarObj?.labelEn) : null,
      milkName: customizingProduct.hasMilkOptions ? (isPhoneAr ? milkObj?.label : milkObj?.labelEn) : null,
      extrasNames: extraObjs.map((e) => (isPhoneAr ? e.label : e.labelEn)),
      unitPrice: currentCustomizedUnitPrice,
      quantity: itemQuantity,
      totalPrice: currentCustomizedTotalPrice,
    };

    setCartItems((prev) => [...prev, newItem]);
    setCustomizingProduct(null);

    notify(
      isPhoneAr
        ? `أضيف "${customizingProduct.name}" (${sizeObj?.name || 'سنجل'}) لسلة المحاكي 🛒`
        : `Added "${customizingProduct.nameEn || customizingProduct.name}" to preview cart 🛒`
    );
  };

  // Cart total sum & count
  const cartTotalAmount = useMemo(() => {
    return cartItems.reduce((sum, item) => sum + item.totalPrice, 0);
  }, [cartItems]);

  const cartTotalCount = useMemo(() => {
    return cartItems.reduce((sum, item) => sum + item.quantity, 0);
  }, [cartItems]);

  return (
    <div className="studio-preview-column">
      {/* Top Simulator Controls Toolbar */}
      <div className="preview-top-toolbar">
        <div className="preview-title-badge">
          <span className="live-pulse-dot" />
          <span>{isPhoneAr ? 'محاكي هاتف العميل (تفاعلي)' : 'Live Mobile Simulator'}</span>
        </div>

        <div className="preview-toolbar-actions">
          {/* Dual-Language Toggle Button (AR / EN) */}
          <div className="phone-lang-selector" title="تبديل لغة العرض بين العربية والإنجليزية">
            <button
              type="button"
              className={`phone-lang-btn ${phoneLang === 'ar' ? 'active' : ''}`}
              onClick={() => setPhoneLang('ar')}
            >
              🇸🇦 عربي
            </button>
            <button
              type="button"
              className={`phone-lang-btn ${phoneLang === 'en' ? 'active' : ''}`}
              onClick={() => setPhoneLang('en')}
            >
              🇬🇧 EN
            </button>
          </div>

          {/* Day / Night Theme Toggle */}
          <div className="preview-mode-toggles">
            <button
              type="button"
              className={`theme-mode-btn ${phoneThemeMode === 'light' ? 'active' : ''}`}
              onClick={() => setPhoneThemeMode('light')}
              title={isPhoneAr ? 'الوضع النهاري' : 'Light Mode'}
            >
              ☀️
            </button>
            <button
              type="button"
              className={`theme-mode-btn ${phoneThemeMode === 'dark' ? 'active' : ''}`}
              onClick={() => setPhoneThemeMode('dark')}
              title={isPhoneAr ? 'الوضع الليلي' : 'Dark Mode'}
            >
              🌙
            </button>
          </div>
        </div>
      </div>

      {/* Realistic iPhone Simulator Frame */}
      <div
        className="iphone-device-frame"
        dir={isPhoneAr ? 'rtl' : 'ltr'}
        style={{ fontFamily: getFontFamilyCss(activePhoneFont) }}
      >
        {/* iPhone Dynamic Island */}
        <div className="iphone-island-wrap">
          <span className="iphone-time">9:41</span>
          <div className="dynamic-island">
            <span className="island-camera" />
          </div>
          <div className="iphone-status-icons">
            <span>5G</span>
            <span>▰</span>
          </div>
        </div>

        {/* Mobile Screen Viewport */}
        <div
          className="iphone-screen-viewport"
          style={{
            backgroundColor: phoneThemeStyles.bg,
            color: phoneThemeStyles.text,
            fontFamily: getFontFamilyCss(activePhoneFont),
          }}
        >
          {/* Top Announcement Bar */}
          {config.announcement?.enabled && (
            <div
              className="mobile-announcement-strip"
              style={{
                backgroundColor: config.announcement.bg,
                color: config.announcement.color,
              }}
            >
              <span>{isPhoneAr ? config.announcement.text : config.announcement.textEn || config.announcement.text}</span>
            </div>
          )}

          {/* Cover Banner */}
          <div
            className={`mobile-cover-banner height-${config.coverHeight || 'standard'}`}
            style={{
              backgroundImage: config.coverImage
                ? `linear-gradient(180deg, rgba(0,0,0,0.1) 0%, rgba(0,0,0,${config.coverOverlayOpacity || 0.45}) 100%), url(${config.coverImage})`
                : `linear-gradient(135deg, ${config.primaryColor || '#29190f'} 0%, #1a110b 100%)`,
            }}
          >
            <div className="mobile-cover-top-actions">
              <span
                className="mobile-circle-btn"
                onClick={() => notify(isPhoneAr ? 'زر الرجوع في تطبيق العميل' : 'Back button')}
              >
                {isPhoneAr ? '←' : '→'}
              </span>
              <div className="cover-action-buttons">
                <span
                  className={`mobile-circle-btn ${isFavorite ? 'fav-active' : ''}`}
                  onClick={() => {
                    setIsFavorite(!isFavorite);
                    notify(!isFavorite ? 'تمت إضافة الكافيه إلى المفضلة ❤️' : 'أزيل من المفضلة');
                  }}
                  title="Favorite"
                >
                  {isFavorite ? '❤️' : '♡'}
                </span>
                <span
                  className="mobile-circle-btn"
                  onClick={() => notify(isPhoneAr ? 'تم نسخ رابط الكافيه للمشاركة 🔗' : 'Cafe link copied 🔗')}
                  title="Share"
                >
                  ↗
                </span>
              </div>
            </div>
          </div>

          {/* Cafe Identity Header */}
          <div
            className="mobile-cafe-identity-card"
            style={{ backgroundColor: phoneThemeStyles.cardBg, borderColor: phoneThemeStyles.border }}
          >
            <div className="identity-avatar-row">
              {/* Brand Logo */}
              <div
                className={`mobile-brand-logo size-${config.logoSize || 'standard'}`}
                style={{
                  backgroundColor: config.logoBg,
                  color: config.logoColor,
                  overflow: 'hidden',
                  borderRadius:
                    config.logoShape === 'circle'
                      ? '50%'
                      : config.logoShape === 'rounded'
                      ? '12px'
                      : radiusPx,
                  border:
                    config.logoBorder === 'accent'
                      ? `3px solid ${config.accentColor}`
                      : config.logoBorder === 'subtle'
                      ? '2px solid rgba(255,255,255,0.7)'
                      : 'none',
                  fontFamily: getFontFamilyCss(activePhoneFont),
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

              <div className="identity-text-info">
                <h3 className="mobile-cafe-name" style={{ color: phoneThemeStyles.text }}>
                  {isPhoneAr ? config.name : config.nameEn || config.name}
                </h3>
                <p className="mobile-cafe-tagline" style={{ color: phoneThemeStyles.textMuted }}>
                  {isPhoneAr ? config.tagline : config.taglineEn || config.tagline}
                </p>
              </div>
            </div>

            {/* Rating & Location Meta */}
            <div className="mobile-meta-pills-row">
              {config.showRating && (
                <span className="mobile-rating-pill" style={{ borderColor: config.primaryColor }}>
                  ★ {config.rating} <small>({config.reviewsCount})</small>
                </span>
              )}

              {/* Status Indicator Pill */}
              <span className={`mobile-status-pill status-${config.statusMode || 'open'}`}>
                <span
                  className="mini-status-dot"
                  style={{
                    background:
                      config.statusMode === 'open'
                        ? '#22c55e'
                        : config.statusMode === 'busy'
                        ? '#f59e0b'
                        : '#ef4444',
                  }}
                />
                {config.statusMode === 'open'
                  ? isPhoneAr
                    ? 'مفتوح الآن'
                    : 'Open Now'
                  : config.statusMode === 'busy'
                  ? isPhoneAr
                    ? 'أوقات ذروة'
                    : 'Peak Hours'
                  : isPhoneAr
                  ? 'مغلق مؤقتاً'
                  : 'Closed'}
              </span>

              <span className="mobile-location-pill" style={{ color: phoneThemeStyles.textMuted }}>
                📍 {isPhoneAr ? 'كفر الشيخ' : 'Kafr El-Sheikh'}
              </span>
            </div>

            {/* Badges Strip */}
            {config.showBadges && (
              <div className="mobile-badges-scroll">
                {config.badges
                  ?.filter((b) => b.enabled)
                  .map((b) => (
                    <span
                      key={b.id}
                      className="mobile-badge-chip"
                      style={{
                        backgroundColor: `${config.primaryColor}15`,
                        color: config.primaryColor,
                        borderColor: `${config.primaryColor}35`,
                        borderRadius: radiusPx,
                      }}
                    >
                      {b.icon} {isPhoneAr ? b.text : b.textEn || b.text}
                    </span>
                  ))}
              </div>
            )}
          </div>

          {/* Navigation Tabs Inside Mobile App */}
          <div
            className="mobile-nav-segmented"
            style={{ borderColor: phoneThemeStyles.border, backgroundColor: phoneThemeStyles.cardBg }}
          >
            <button
              type="button"
              className={`mobile-tab-item ${phoneTab === 'menu' ? 'active' : ''}`}
              onClick={() => setPhoneTab('menu')}
              style={
                phoneTab === 'menu'
                  ? { color: config.primaryColor, borderBottomColor: config.primaryColor }
                  : { color: phoneThemeStyles.textMuted }
              }
            >
              {isPhoneAr ? 'المنيو' : 'Menu'}
            </button>
            <button
              type="button"
              className={`mobile-tab-item ${phoneTab === 'about' ? 'active' : ''}`}
              onClick={() => setPhoneTab('about')}
              style={
                phoneTab === 'about'
                  ? { color: config.primaryColor, borderBottomColor: config.primaryColor }
                  : { color: phoneThemeStyles.textMuted }
              }
            >
              {isPhoneAr ? 'عن الكافيه' : 'About'}
            </button>
            <button
              type="button"
              className={`mobile-tab-item ${phoneTab === 'reviews' ? 'active' : ''}`}
              onClick={() => setPhoneTab('reviews')}
              style={
                phoneTab === 'reviews'
                  ? { color: config.primaryColor, borderBottomColor: config.primaryColor }
                  : { color: phoneThemeStyles.textMuted }
              }
            >
              {isPhoneAr ? 'التقييمات' : 'Reviews'}
            </button>
          </div>

          {/* TAB 1: MENU PRODUCTS */}
          {phoneTab === 'menu' && (
            <div className="mobile-tab-content">
              {/* Category Filter Chips */}
              <div className="mobile-category-chips">
                {menuCategories.map((cat) => {
                  const isCatActive = phoneCategory === cat.id;
                  return (
                    <button
                      type="button"
                      key={cat.id}
                      className={`mobile-cat-pill ${isCatActive ? 'active' : ''}`}
                      onClick={() => setPhoneCategory(cat.id)}
                      style={
                        isCatActive
                          ? {
                              backgroundColor: config.primaryColor,
                              borderColor: config.primaryColor,
                              color: '#ffffff',
                              borderRadius: radiusPx,
                            }
                          : {
                              backgroundColor: phoneThemeStyles.cardBg,
                              borderColor: phoneThemeStyles.border,
                              color: phoneThemeStyles.text,
                              borderRadius: radiusPx,
                            }
                      }
                    >
                      {isPhoneAr ? cat.labelAr : cat.labelEn}
                    </button>
                  );
                })}
              </div>

              {/* Section Header */}
              <div className="mobile-section-header">
                <strong style={{ color: phoneThemeStyles.text }}>
                  {isPhoneAr ? 'قائمة الأصناف' : 'Menu Items'}
                </strong>
                <small style={{ color: config.primaryColor }}>
                  {isPhoneAr ? `(${previewProducts.length} صنف)` : `(${previewProducts.length} items)`}
                </small>
              </div>

              {/* Products Presentation: Grid / List / Cards */}
              <div className={`mobile-products-${config.menuLayout || 'grid'}`}>
                {previewProducts.map((prod) => {
                  const prodFontFamily = getFontFamilyCss(activePhoneFont);
                  const prodAccentColor = config.primaryColor;

                  return (
                    <div
                      key={prod.id || prod.name}
                      className={`mobile-product-card layout-${config.menuLayout || 'grid'}`}
                      onClick={() => handleOpenCustomizer(prod)}
                      style={{
                        backgroundColor: phoneThemeStyles.cardBg,
                        borderColor: phoneThemeStyles.border,
                        borderRadius: radiusPx,
                        cursor: 'pointer',
                      }}
                    >
                      <img src={prod.image} alt={prod.name} className="prod-img" />
                      <div className="prod-info">
                        <strong
                          className="prod-title"
                          style={{
                            color: phoneThemeStyles.text,
                            fontFamily: prodFontFamily,
                          }}
                        >
                          {isPhoneAr ? prod.name : prod.nameEn || prod.name}
                        </strong>

                        <div className="prod-meta-tags-row">
                          <span className="prod-badge-tag">
                            {isPhoneAr ? 'اختيار العملاء' : 'Popular'}
                          </span>

                          {config.showCalories && prod.calories !== undefined && prod.calories !== null && String(prod.calories).trim() !== '' && (
                            <span className="prod-cal-tag">
                              🔥 {String(prod.calories).replace(/\s*(kcal|سعرة)\s*/gi, '').trim()} {isPhoneAr ? 'سعرة' : 'kcal'}
                            </span>
                          )}
                        </div>

                        {/* Variants pill preview */}
                        {prod.hasSizes && prod.sizes && prod.sizes.length > 1 && (
                          <div className="prod-variants-preview-pill">
                            <span>☕ {prod.sizes.map((s) => (isPhoneAr ? s.name.split(' ')[0] : s.nameEn)).join(' / ')}</span>
                          </div>
                        )}

                        <div className="prod-bottom-row">
                          <span
                            className="prod-price"
                            style={{
                              color: prodAccentColor,
                              fontFamily: prodFontFamily,
                            }}
                          >
                            {prod.productDiscountActive ? `${Math.max(0, Number(prod.priceVal || 0) - (prod.productDiscountType === 'percentage' ? Number(prod.priceVal || 0) * Number(prod.productDiscountValue || 0) / 100 : Number(prod.productDiscountValue || 0))).toFixed(2)} ${isPhoneAr ? 'ج.م' : 'EGP'}` : (isPhoneAr ? prod.price : `${prod.priceVal || 75} EGP`)}
                            {prod.productDiscountActive && <small style={{ display: 'block', color: '#b91c1c', textDecoration: 'line-through' }}>{prod.priceVal} {isPhoneAr ? 'ج.م' : 'EGP'}</small>}
                          </span>

                          {config.showQuickAdd && (
                            <button
                              type="button"
                              className="prod-add-btn"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleOpenCustomizer(prod);
                              }}
                              style={{
                                backgroundColor: prodAccentColor,
                                color: '#ffffff',
                                borderRadius: config.borderRadius === 'pill' ? '50%' : '8px',
                              }}
                              title={isPhoneAr ? 'تخصيص وإضافة للسلة' : 'Customize & Add'}
                            >
                              ＋
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* TAB 2: ABOUT US */}
          {phoneTab === 'about' && (
            <div className="mobile-tab-content mobile-about-content">
              {/* Hours Card */}
              <div
                className="about-card"
                style={{
                  backgroundColor: phoneThemeStyles.cardBg,
                  borderColor: phoneThemeStyles.border,
                  borderRadius: radiusPx,
                }}
              >
                <h4 style={{ color: phoneThemeStyles.text }}>
                  ⏱️ {isPhoneAr ? 'ساعات ومواعيد العمل' : 'Opening Hours'}
                </h4>
                <p style={{ color: config.primaryColor, fontWeight: 700 }}>
                  {isPhoneAr ? config.workingHours?.ar : config.workingHours?.en}
                </p>
              </div>

              {/* Story Card */}
              <div
                className="about-card"
                style={{
                  backgroundColor: phoneThemeStyles.cardBg,
                  borderColor: phoneThemeStyles.border,
                  borderRadius: radiusPx,
                }}
              >
                <h4 style={{ color: phoneThemeStyles.text }}>
                  ☕ {isPhoneAr ? 'قصة المكان' : 'Our Story'}
                </h4>
                <p style={{ color: phoneThemeStyles.textMuted }}>
                  {isPhoneAr ? config.story : config.storyEn || config.story}
                </p>
              </div>

              {/* Ambience Gallery */}
              <div
                className="about-card"
                style={{
                  backgroundColor: phoneThemeStyles.cardBg,
                  borderColor: phoneThemeStyles.border,
                  borderRadius: radiusPx,
                }}
              >
                <h4 style={{ color: phoneThemeStyles.text }}>
                  📸 {isPhoneAr ? 'معرض صور الصالة' : 'Ambience Gallery'}
                </h4>
                {(config.gallery || config.ambienceGallery || []).length === 0 ? (
                  <p style={{ color: phoneThemeStyles.textMuted, fontSize: '12px', margin: '4px 0' }}>
                    {isPhoneAr ? 'لم يتم رفع صور للمعرض بعد' : 'No gallery photos uploaded yet'}
                  </p>
                ) : (
                  <div className="mobile-gallery-strip">
                    {(config.gallery || config.ambienceGallery || []).map((img, i) => (
                      <img
                        key={i}
                        src={img}
                        alt="Ambience"
                        className="gallery-thumb"
                        style={{ borderRadius: radiusPx }}
                      />
                    ))}
                  </div>
                )}
              </div>

              {/* Socials & Location */}
              <div
                className="about-card"
                style={{
                  backgroundColor: phoneThemeStyles.cardBg,
                  borderColor: phoneThemeStyles.border,
                  borderRadius: radiusPx,
                }}
              >
                <h4 style={{ color: phoneThemeStyles.text }}>
                  📍 {isPhoneAr ? 'العنوان وتواصل معنا' : 'Location & Contact'}
                </h4>
                <div className="mobile-social-links-list">
                  <div className="social-link-row">
                    <span>📍 {isPhoneAr ? 'العنوان:' : 'Address:'}</span>
                    <small>{isPhoneAr ? config.socials?.mapsLocation : config.socials?.mapsLocationEn || config.socials?.mapsLocation}</small>
                  </div>
                  {config.socials?.instagram && (
                    <div className="social-link-row">
                      <span>📸 {isPhoneAr ? 'إنستجرام:' : 'Instagram:'}</span>
                      <strong style={{ color: config.primaryColor }}>{config.socials.instagram}</strong>
                    </div>
                  )}
                  {config.socials?.whatsapp && (
                    <div className="social-link-row">
                      <span>💬 {isPhoneAr ? 'واتساب:' : 'WhatsApp:'}</span>
                      <strong style={{ color: config.primaryColor }}>{config.socials.whatsapp}</strong>
                    </div>
                  )}
                  {config.socials?.tiktok && (
                    <div className="social-link-row">
                      <span>🎵 {isPhoneAr ? 'تيك توك:' : 'TikTok:'}</span>
                      <strong style={{ color: config.primaryColor }}>{config.socials.tiktok}</strong>
                    </div>
                  )}
                  {config.socials?.facebook && (
                    <div className="social-link-row">
                      <span>📘 {isPhoneAr ? 'فيسبوك:' : 'Facebook:'}</span>
                      <strong style={{ color: config.primaryColor }}>{config.socials.facebook}</strong>
                    </div>
                  )}
                  {config.socials?.website && (
                    <div className="social-link-row">
                      <span>🌐 {isPhoneAr ? 'الموقع:' : 'Website:'}</span>
                      <strong style={{ color: config.primaryColor }}>{config.socials.website}</strong>
                    </div>
                  )}
                  {config.socials?.phone && (
                    <div className="social-link-row">
                      <span>📞 {isPhoneAr ? 'الهاتف:' : 'Phone:'}</span>
                      <strong style={{ color: config.primaryColor }}>{config.socials.phone}</strong>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* TAB 3: REVIEWS */}
          {phoneTab === 'reviews' && (
            <div className="mobile-tab-content mobile-reviews-content">
              <div className="reviews-summary-card"
                style={{
                  backgroundColor: phoneThemeStyles.cardBg,
                  borderColor: phoneThemeStyles.border,
                  borderRadius: radiusPx,
                }}
              >
                <div className="rating-huge" style={{ color: config.primaryColor }}>
                  {config.rating ?? '0.0'}
                </div>
                <div>
                  <div className="stars-gold">★★★★★</div>
                  <small style={{ color: phoneThemeStyles.textMuted }}>
                    {isPhoneAr
                      ? `بناءً على ${config.reviewsCount ?? 0} تقييم موثق`
                      : `Based on ${config.reviewsCount ?? 0} verified reviews`}
                  </small>
                </div>
              </div>

              <div
                className="review-item-card"
                style={{
                  backgroundColor: phoneThemeStyles.cardBg,
                  borderColor: phoneThemeStyles.border,
                  borderRadius: radiusPx,
                }}
              >
                <p style={{ color: phoneThemeStyles.textMuted, textAlign: 'center', margin: '8px 0' }}>
                  {isPhoneAr
                    ? 'تظهر هنا تقييمات العملاء الحقيقية بعد إتمام الطلبات.'
                    : 'Verified customer reviews will appear here after completed orders.'}
                </p>
              </div>
            </div>
          )}

          {/* ================================================================= */}
          {/* INTERACTIVE PRODUCT CUSTOMIZATION BOTTOM SHEET (سنجل/دابل/سكر/إضافات) */}
          {/* ================================================================= */}
          {customizingProduct && (
            <div className="phone-customizer-backdrop" onClick={() => setCustomizingProduct(null)}>
              <div
                className="phone-customizer-sheet"
                style={{
                  backgroundColor: phoneThemeStyles.cardBg,
                  color: phoneThemeStyles.text,
                  fontFamily: getFontFamilyCss(activePhoneFont),
                  borderColor: phoneThemeStyles.border,
                }}
                onClick={(e) => e.stopPropagation()}
              >
                {/* Drag Handle */}
                <div className="sheet-drag-handle" />

                <div className="sheet-header">
                  <img src={customizingProduct.image} alt={customizingProduct.name} className="sheet-prod-thumb" />
                  <div className="sheet-title-info">
                    <strong style={{ color: phoneThemeStyles.text }}>
                      {isPhoneAr ? customizingProduct.name : customizingProduct.nameEn || customizingProduct.name}
                    </strong>
                    <small style={{ color: phoneThemeStyles.textMuted }}>
                      {isPhoneAr ? customizingProduct.desc : customizingProduct.descEn || customizingProduct.desc}
                    </small>
                    <span className="sheet-base-price" style={{ color: config.primaryColor }}>
                      {currentCustomizedUnitPrice} {isPhoneAr ? 'ج.م' : 'EGP'}
                    </span>
                  </div>
                  <button
                    type="button"
                    className="sheet-close-btn"
                    onClick={() => setCustomizingProduct(null)}
                  >
                    ✕
                  </button>
                </div>

                <div className="sheet-scroll-body">
                  {/* 1. SIZES & SHOTS (سنجل / دابل / تريبل) */}
                  {customizingProduct.hasSizes && customizingProduct.sizes?.length > 0 && (
                    <div className="sheet-section">
                      <div className="sheet-section-title">
                        <span>☕ {isPhoneAr ? 'الحجم أو عدد الشوتات (مطلوب)' : 'Size / Shot (Required)'}</span>
                        <small className="req-pill">{isPhoneAr ? 'إجباري' : 'Required'}</small>
                      </div>
                      <div className="options-pill-grid">
                        {customizingProduct.sizes.map((s) => {
                          const isSel = selectedSizeId === s.id;
                          return (
                            <button
                              type="button"
                              key={s.id}
                              className={`opt-pill-btn ${isSel ? 'selected' : ''}`}
                              onClick={() => setSelectedSizeId(s.id)}
                              style={
                                isSel
                                  ? {
                                      backgroundColor: `${config.primaryColor}18`,
                                      borderColor: config.primaryColor,
                                      color: config.primaryColor,
                                      fontWeight: 800,
                                    }
                                  : {
                                      borderColor: phoneThemeStyles.border,
                                      color: phoneThemeStyles.text,
                                    }
                              }
                            >
                              <span>{isPhoneAr ? s.name : s.nameEn || s.name}</span>
                              <b>{s.price} {isPhoneAr ? 'ج.م' : 'EGP'}</b>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* 2. SUGAR LEVEL (مستوى السكر) */}
                  {customizingProduct.hasSugarOptions && (
                    <div className="sheet-section">
                      <div className="sheet-section-title">
                        <span>🥄 {isPhoneAr ? 'مستوى السكر المفضل:' : 'Sugar Level:'}</span>
                      </div>
                      <div className="options-pill-grid">
                        {customizingProduct.sugarOptions.map((sug) => {
                          const isSel = selectedSugarId === sug.id;
                          return (
                            <button
                              type="button"
                              key={sug.id}
                              className={`opt-pill-btn ${isSel ? 'selected' : ''}`}
                              onClick={() => setSelectedSugarId(sug.id)}
                              style={
                                isSel
                                  ? {
                                      backgroundColor: `${config.primaryColor}18`,
                                      borderColor: config.primaryColor,
                                      color: config.primaryColor,
                                    }
                                  : {
                                      borderColor: phoneThemeStyles.border,
                                      color: phoneThemeStyles.text,
                                    }
                              }
                            >
                              <span>{isPhoneAr ? sug.label : sug.labelEn}</span>
                              {sug.price > 0 && <small>+{sug.price} {isPhoneAr ? 'ج.م' : 'EGP'}</small>}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* 3. MILK OPTIONS (نوع الحليب) */}
                  {customizingProduct.hasMilkOptions && (
                    <div className="sheet-section">
                      <div className="sheet-section-title">
                        <span>🥛 {isPhoneAr ? 'نوع الحليب:' : 'Milk Choice:'}</span>
                      </div>
                      <div className="options-pill-grid">
                        {customizingProduct.milkOptions.map((m) => {
                          const isSel = selectedMilkId === m.id;
                          return (
                            <button
                              type="button"
                              key={m.id}
                              className={`opt-pill-btn ${isSel ? 'selected' : ''}`}
                              onClick={() => setSelectedMilkId(m.id)}
                              style={
                                isSel
                                  ? {
                                      backgroundColor: `${config.primaryColor}18`,
                                      borderColor: config.primaryColor,
                                      color: config.primaryColor,
                                    }
                                  : {
                                      borderColor: phoneThemeStyles.border,
                                      color: phoneThemeStyles.text,
                                    }
                              }
                            >
                              <span>{isPhoneAr ? m.label : m.labelEn}</span>
                              {m.price > 0 && <small>+{m.price} {isPhoneAr ? 'ج.م' : 'EGP'}</small>}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* 4. EXTRAS & SYRUPS (إضافات وسيرب) */}
                  {customizingProduct.hasExtras && customizingProduct.extras?.length > 0 && (
                    <div className="sheet-section">
                      <div className="sheet-section-title">
                        <span>✨ {isPhoneAr ? 'إضافات وسيرب (اختياري):' : 'Extras & Syrups (Optional):'}</span>
                      </div>
                      <div className="extras-checklist">
                        {customizingProduct.extras.map((ex) => {
                          const isChecked = selectedExtraIds.includes(ex.id);
                          return (
                            <label
                              key={ex.id}
                              className={`extra-check-row ${isChecked ? 'checked' : ''}`}
                              style={{ borderColor: phoneThemeStyles.border }}
                            >
                              <div className="extra-check-left">
                                <input
                                  type="checkbox"
                                  checked={isChecked}
                                  onChange={() => handleToggleExtra(ex.id)}
                                />
                                <span>{isPhoneAr ? ex.label : ex.labelEn}</span>
                              </div>
                              <span className="extra-price-tag" style={{ color: config.primaryColor }}>
                                +{ex.price} {isPhoneAr ? 'ج.م' : 'EGP'}
                              </span>
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* 5. QUANTITY STEPPER */}
                  <div className="quantity-stepper-row" style={{ borderColor: phoneThemeStyles.border }}>
                    <span>{isPhoneAr ? 'الكمية:' : 'Quantity:'}</span>
                    <div className="stepper-buttons">
                      <button
                        type="button"
                        onClick={() => setItemQuantity((q) => Math.max(1, q - 1))}
                        disabled={itemQuantity <= 1}
                      >
                        –
                      </button>
                      <strong>{itemQuantity}</strong>
                      <button
                        type="button"
                        onClick={() => setItemQuantity((q) => q + 1)}
                      >
                        ＋
                      </button>
                    </div>
                  </div>
                </div>

                {/* Confirm Add To Cart Button */}
                <div className="sheet-footer">
                  <button
                    type="button"
                    className="sheet-confirm-btn"
                    onClick={handleConfirmAddToCart}
                    style={{ backgroundColor: config.primaryColor, color: '#ffffff', borderRadius: radiusPx }}
                  >
                    <span>{isPhoneAr ? 'إضافة إلى السلة' : 'Add to Cart'}</span>
                    <strong>{currentCustomizedTotalPrice} {isPhoneAr ? 'ج.م' : 'EGP'}</strong>
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* ================================================================= */}
          {/* FLOATING CART BAR & CART DRAWER (سلة التسوق التفاعلية)            */}
          {/* ================================================================= */}
          {cartItems.length > 0 && !customizingProduct && (
            <div
              className="mobile-floating-cart-bar"
              style={{
                backgroundColor: config.primaryColor,
                borderRadius: radiusPx,
              }}
              onClick={() => setIsCartOpen(true)}
            >
              <div className="cart-bar-left">
                <span className="cart-bar-icon">🛒</span>
                <span>
                  {isPhoneAr
                    ? `${cartTotalCount} ${cartTotalCount === 1 ? 'صنف' : 'أصناف'} في السلة`
                    : `${cartTotalCount} item${cartTotalCount > 1 ? 's' : ''}`}
                </span>
              </div>
              <div className="cart-bar-right">
                <strong>{isPhoneAr ? `${cartTotalAmount} ج.م` : `${cartTotalAmount} EGP`}</strong>
                <span className="cart-bar-arrow">{isPhoneAr ? '❯' : '❮'}</span>
              </div>
            </div>
          )}

          {/* Cart View Drawer Modal */}
          {isCartOpen && (
            <div className="phone-customizer-backdrop" onClick={() => setIsCartOpen(false)}>
              <div
                className="phone-cart-sheet"
                style={{
                  backgroundColor: phoneThemeStyles.cardBg,
                  color: phoneThemeStyles.text,
                  fontFamily: getFontFamilyCss(activePhoneFont),
                  borderColor: phoneThemeStyles.border,
                }}
                onClick={(e) => e.stopPropagation()}
              >
                <div className="sheet-header">
                  <div>
                    <h3 style={{ margin: 0, fontSize: '14px', color: phoneThemeStyles.text }}>
                      🛒 {isPhoneAr ? 'سلة الطلب' : 'Your Order'} ({cartTotalCount})
                    </h3>
                    <small style={{ color: phoneThemeStyles.textMuted }}>
                      {isPhoneAr ? 'معاينة تجربة طلب العميل النهائية' : 'Previewing customer checkout experience'}
                    </small>
                  </div>
                  <button
                    type="button"
                    className="sheet-close-btn"
                    onClick={() => setIsCartOpen(false)}
                  >
                    ✕
                  </button>
                </div>

                <div className="cart-items-scroll-list">
                  {cartItems.map((item, idx) => (
                    <div key={idx} className="cart-item-row" style={{ borderColor: phoneThemeStyles.border }}>
                      <img src={item.image} alt={item.productName} className="cart-item-thumb" />
                      <div className="cart-item-details">
                        <strong style={{ color: phoneThemeStyles.text }}>{item.productName}</strong>
                        <div className="cart-item-specs-tags">
                          {item.sizeName && <span className="spec-tag">{item.sizeName}</span>}
                          {item.sugarName && <span className="spec-tag">{item.sugarName}</span>}
                          {item.milkName && <span className="spec-tag">{item.milkName}</span>}
                          {item.extrasNames?.map((ex, i) => (
                            <span key={i} className="spec-tag">{ex}</span>
                          ))}
                        </div>
                        <span className="cart-item-price" style={{ color: config.primaryColor }}>
                          {item.quantity} × {item.unitPrice} = {item.totalPrice} {isPhoneAr ? 'ج.م' : 'EGP'}
                        </span>
                      </div>
                      <button
                        type="button"
                        className="cart-remove-item-btn"
                        onClick={() => setCartItems((prev) => prev.filter((_, i) => i !== idx))}
                      >
                        ✕
                      </button>
                    </div>
                  ))}
                </div>

                <div className="cart-sheet-footer">
                  <div className="cart-footer-total-row">
                    <span>{isPhoneAr ? 'الإجمالي النهائي:' : 'Subtotal:'}</span>
                    <strong style={{ color: config.primaryColor, fontSize: '15px' }}>
                      {cartTotalAmount} {isPhoneAr ? 'ج.م' : 'EGP'}
                    </strong>
                  </div>
                  <div className="cart-footer-buttons">
                    <button
                      type="button"
                      className="cart-clear-btn"
                      onClick={() => {
                        setCartItems([]);
                        setIsCartOpen(false);
                      }}
                    >
                      {isPhoneAr ? 'تفريغ السلة' : 'Clear Cart'}
                    </button>
                    <button
                      type="button"
                      className="cart-checkout-btn"
                      style={{ backgroundColor: config.primaryColor, color: '#ffffff', borderRadius: radiusPx }}
                      onClick={() => {
                        notify(isPhoneAr ? 'محاكاة إتمام الطلب بنجاح في تطبيق العميل 🎉' : 'Order placed successfully 🎉');
                        setCartItems([]);
                        setIsCartOpen(false);
                      }}
                    >
                      {isPhoneAr ? 'إتمام الطلب التجريبي ❯' : 'Checkout Order ❯'}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Bottom Home Indicator */}
        <div className="iphone-home-bar" />
      </div>

      <div className="preview-footnote-box">
        <small>
          ℹ️ {isPhoneAr
            ? 'المعاينة تفاعلية وحية بالعربية والإنجليزية ومطابقة 100% لتطبيق الهواتف الذكية — اضغط على أي صنف لتجربة تخصيص الحجم والسكر والإضافات.'
            : 'Interactive preview matching customer app — click any item to preview Single/Double sizes, sugar, and extras.'}
        </small>
      </div>
    </div>
  );
}
