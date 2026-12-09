import { useState, useMemo } from 'react';
import { ARABIC_FONTS, getFontFamilyCss } from '../../data/fontsData.js';
import { normalizeProductOptions } from '../../data/defaultVariants.js';

export default function ItemCustomizer({
  products = [],
  setProducts,
  defaultCafeFont = 'Cairo',
  defaultCafeColor = '#b96d3c',
  notify,
  isAr = true,
  onSaveProductConfig,
}) {
  const [selectedProdName, setSelectedProdName] = useState(products[0]?.name || '');
  const [searchTerm, setSearchTerm] = useState('');

  // Currently active product normalized with sizes & options
  const rawActiveProduct = useMemo(() => {
    return products.find((p) => p.name === selectedProdName) || products[0] || null;
  }, [products, selectedProdName]);

  const activeProduct = useMemo(() => {
    if (!rawActiveProduct) return null;
    return normalizeProductOptions(rawActiveProduct);
  }, [rawActiveProduct]);

  // Form states for the active product
  const [customFont, setCustomFont] = useState('default');
  const [customColor, setCustomColor] = useState('');
  const [customBadge, setCustomBadge] = useState('');
  const [customBadgeEn, setCustomBadgeEn] = useState('');
  const [customBadgeColor, setCustomBadgeColor] = useState('#b96d3c');
  const [cardBorderHighlight, setCardBorderHighlight] = useState(false);

  // Variants state (Sizes / Shots)
  const [hasSizes, setHasSizes] = useState(true);
  const [sizesList, setSizesList] = useState([]);
  const [newSizeName, setNewSizeName] = useState('');
  const [newSizeNameEn, setNewSizeNameEn] = useState('');
  const [newSizePrice, setNewSizePrice] = useState('80');

  // Sugar options state
  const [hasSugar, setHasSugar] = useState(true);
  const [sugarList, setSugarList] = useState([]);
  const [newSugarLabel, setNewSugarLabel] = useState('');
  const [newSugarLabelEn, setNewSugarLabelEn] = useState('');
  const [newSugarPrice, setNewSugarPrice] = useState('0');

  // Milk options state
  const [hasMilk, setHasMilk] = useState(true);
  const [milkList, setMilkList] = useState([]);
  const [newMilkLabel, setNewMilkLabel] = useState('');
  const [newMilkLabelEn, setNewMilkLabelEn] = useState('');
  const [newMilkPrice, setNewMilkPrice] = useState('15');

  // Extras state
  const [hasExtras, setHasExtras] = useState(true);
  const [extrasList, setExtrasList] = useState([]);
  const [newExtraLabel, setNewExtraLabel] = useState('');
  const [newExtraLabelEn, setNewExtraLabelEn] = useState('');
  const [newExtraPrice, setNewExtraPrice] = useState('10');

  // Active sub-section in customizer
  const [editSection, setEditSection] = useState('style'); // 'style' | 'sizes' | 'sugar' | 'milk' | 'extras'

  // When a product is selected from the strip, load its data
  const handleSelectProduct = (prod) => {
    const norm = normalizeProductOptions(prod);
    setSelectedProdName(norm.name);
    setCustomFont(norm.customFont || 'default');
    setCustomColor(norm.customColor || '');
    setCustomBadge(norm.customBadge || '');
    setCustomBadgeEn(norm.customBadgeEn || '');
    setCustomBadgeColor(norm.customBadgeColor || '#b96d3c');
    setCardBorderHighlight(Boolean(norm.cardBorderHighlight));

    setHasSizes(norm.hasSizes !== false);
    setSizesList(norm.sizes || []);

    setHasSugar(norm.hasSugarOptions !== false);
    setSugarList(norm.sugarOptions || []);

    setHasMilk(Boolean(norm.hasMilkOptions));
    setMilkList(norm.milkOptions || []);

    setHasExtras(norm.hasExtras !== false);
    setExtrasList(norm.extras || []);
  };

  // Sync state whenever activeProduct changes initially
  useMemo(() => {
    if (activeProduct) {
      setCustomFont(activeProduct.customFont || 'default');
      setCustomColor(activeProduct.customColor || '');
      setCustomBadge(activeProduct.customBadge || '');
      setCustomBadgeEn(activeProduct.customBadgeEn || '');
      setCustomBadgeColor(activeProduct.customBadgeColor || '#b96d3c');
      setCardBorderHighlight(Boolean(activeProduct.cardBorderHighlight));
      setHasSizes(activeProduct.hasSizes !== false);
      setSizesList(activeProduct.sizes || []);
      setHasSugar(activeProduct.hasSugarOptions !== false);
      setSugarList(activeProduct.sugarOptions || []);
      setHasMilk(Boolean(activeProduct.hasMilkOptions));
      setMilkList(activeProduct.milkOptions || []);
      setHasExtras(activeProduct.hasExtras !== false);
      setExtrasList(activeProduct.extras || []);
    }
  }, [activeProduct?.name]);

  // Add a new size / shot variant
  const handleAddSize = () => {
    if (!newSizeName.trim()) {
      notify(isAr ? 'يرجى كتابة اسم الحجم أولاً' : 'Enter size name first');
      return;
    }
    const priceNum = parseInt(newSizePrice, 10) || 75;
    const newVariant = {
      id: `sz_${Date.now()}`,
      name: newSizeName.trim(),
      nameEn: newSizeNameEn.trim() || newSizeName.trim(),
      price: priceNum,
      isDefault: sizesList.length === 0,
    };
    setSizesList((prev) => [...prev, newVariant]);
    setNewSizeName('');
    setNewSizeNameEn('');
    notify(isAr ? `تمت إضافة حجم "${newVariant.name}"` : 'Size added');
  };

  // Delete a size
  const handleDeleteSize = (id) => {
    setSizesList((prev) => prev.filter((s) => s.id !== id));
    notify(isAr ? 'تم حذف الحجم' : 'Size deleted');
  };

  // Add sugar option
  const handleAddSugar = () => {
    if (!newSugarLabel.trim()) return;
    const priceNum = parseInt(newSugarPrice, 10) || 0;
    const newSug = {
      id: `sug_${Date.now()}`,
      label: newSugarLabel.trim(),
      labelEn: newSugarLabelEn.trim() || newSugarLabel.trim(),
      price: priceNum,
    };
    setSugarList((prev) => [...prev, newSug]);
    setNewSugarLabel('');
    setNewSugarLabelEn('');
    notify(isAr ? 'تمت إضافة خيار السكر' : 'Sugar option added');
  };

  // Add milk option
  const handleAddMilk = () => {
    if (!newMilkLabel.trim()) return;
    const priceNum = parseInt(newMilkPrice, 10) || 0;
    const newM = {
      id: `milk_${Date.now()}`,
      label: newMilkLabel.trim(),
      labelEn: newMilkLabelEn.trim() || newMilkLabel.trim(),
      price: priceNum,
    };
    setMilkList((prev) => [...prev, newM]);
    setNewMilkLabel('');
    setNewMilkLabelEn('');
    notify(isAr ? 'تمت إضافة خيار الحليب' : 'Milk option added');
  };

  // Add extra
  const handleAddExtra = () => {
    if (!newExtraLabel.trim()) return;
    const priceNum = parseInt(newExtraPrice, 10) || 0;
    const newEx = {
      id: `ex_${Date.now()}`,
      label: newExtraLabel.trim(),
      labelEn: newExtraLabelEn.trim() || newExtraLabel.trim(),
      price: priceNum,
    };
    setExtrasList((prev) => [...prev, newEx]);
    setNewExtraLabel('');
    setNewExtraLabelEn('');
    notify(isAr ? 'تمت إضافة خيار الإضافة' : 'Extra added');
  };

  // Save all changes for the active product
  const handleSaveProductConfig = async () => {
    if (!activeProduct || !setProducts) return;

    const updatedConfig = {
      customFont,
      customColor,
      customBadge,
      customBadgeEn,
      customBadgeColor,
      cardBorderHighlight,
      hasSizes,
      sizes: sizesList,
      hasSugarOptions: hasSugar,
      sugarOptions: sugarList,
      hasMilkOptions: hasMilk,
      milkOptions: milkList,
      hasExtras,
      extras: extrasList,
    };
    setProducts((prev) =>
      prev.map((p) =>
        p.name === activeProduct.name
          ? {
              ...p,
              ...updatedConfig,
            }
          : p
      )
    );

    try {
      await onSaveProductConfig?.({ ...activeProduct, ...updatedConfig });
    } catch (error) {
      notify(isAr ? `تعذر حفظ إعدادات المنتج على الخادم: ${error.message}` : `Could not save product settings: ${error.message}`);
      return;
    }
    notify(
      isAr
        ? `تم حفظ خيارات ومظهر "${activeProduct.name}" بنجاح وربطها بالمحاكي والمنيو 🚀`
        : `Saved styling and options for "${activeProduct.nameEn || activeProduct.name}" 🚀`
    );
  };

  // Filtered products list for selector
  const filteredProducts = useMemo(() => {
    if (!searchTerm.trim()) return products;
    const term = searchTerm.toLowerCase();
    return products.filter(
      (p) =>
        p.name.toLowerCase().includes(term) ||
        (p.nameEn && p.nameEn.toLowerCase().includes(term)) ||
        p.category.toLowerCase().includes(term)
    );
  }, [products, searchTerm]);

  return (
    <section className="panel studio-panel per-item-customizer-panel">
      <div className="panel-heading">
        <div>
          <h2>{isAr ? 'تخصيص كل منتج بشكل منفصل (الأحجام، السكر، الخط، واللون)' : 'Individual Product Customizer'}</h2>
          <span>{isAr ? 'حدد خط ولون وشارة وأحجام (سنجل/دابل) وخيارات السكر والحليب والإضافات لكل صنف' : 'Configure typography, color, single/double shots, sugar & milk per item'}</span>
        </div>
      </div>

      {/* Product Selector Header Bar */}
      <div className="studio-section-group">
        <div className="item-search-row">
          <input
            type="text"
            className="text-input"
            placeholder={isAr ? '🔍 ابحث عن صنف بالاسم أو التصنيف...' : '🔍 Search item...'}
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
          />
          <small>{isAr ? `${filteredProducts.length} صنف متاح` : `${filteredProducts.length} items`}</small>
        </div>

        {/* Horizontal Chips Strip */}
        <div className="item-selector-cards-strip">
          {filteredProducts.map((p) => {
            const isSelected = activeProduct?.name === p.name;
            const pFont = p.customFont && p.customFont !== 'default' ? p.customFont : defaultCafeFont;
            const pColor = p.customColor || defaultCafeColor;

            return (
              <button
                type="button"
                key={p.name}
                className={`item-select-chip ${isSelected ? 'active' : ''}`}
                onClick={() => handleSelectProduct(p)}
                style={isSelected ? { borderColor: pColor, boxShadow: `0 0 0 2px ${pColor}33` } : undefined}
              >
                <img src={p.image} alt={p.name} className="item-chip-thumb" />
                <div className="item-chip-info">
                  <strong style={{ fontFamily: getFontFamilyCss(pFont) }}>{isAr ? p.name : p.nameEn || p.name}</strong>
                  <small style={{ color: pColor }}>{p.price}</small>
                </div>
                {p.customBadge && (
                  <span className="item-chip-badge" style={{ background: p.customBadgeColor || pColor }}>
                    {p.customBadge}
                  </span>
                )}
                {isSelected && <span className="item-check-indicator">✓</span>}
              </button>
            );
          })}
        </div>
      </div>

      <div className="studio-divider" />

      {/* Active Product Detailed Customizer */}
      {activeProduct && (
        <div className="item-detail-workbench">
          {/* Header Card of Active Product */}
          <div className="workbench-product-hero">
            <img src={activeProduct.image} alt={activeProduct.name} className="workbench-thumb" />
            <div className="workbench-meta">
              <span className="workbench-cat-tag">{activeProduct.category}</span>
              <h3 style={{ fontFamily: getFontFamilyCss(customFont !== 'default' ? customFont : defaultCafeFont), color: customColor || '#2b1c12' }}>
                {isAr ? activeProduct.name : activeProduct.nameEn || activeProduct.name}
              </h3>
              <div className="workbench-price-row">
                <strong style={{ color: customColor || defaultCafeColor }}>{activeProduct.price}</strong>
                {customBadge && (
                  <span className="workbench-badge-pill" style={{ background: customBadgeColor || customColor || defaultCafeColor }}>
                    {customBadge}
                  </span>
                )}
              </div>
            </div>

            <button
              type="button"
              className="button button-primary workbench-save-btn"
              onClick={handleSaveProductConfig}
            >
              💾 <span>{isAr ? 'حفظ إعدادات الصنف' : 'Save Config'}</span>
            </button>
          </div>

          {/* Sub-Tabs for this product */}
          <div className="workbench-subtabs">
            <button
              type="button"
              className={`workbench-subtab-btn ${editSection === 'style' ? 'active' : ''}`}
              onClick={() => setEditSection('style')}
            >
              🎨 {isAr ? 'المظهر والخط واللون' : 'Style & Typography'}
            </button>
            <button
              type="button"
              className={`workbench-subtab-btn ${editSection === 'sizes' ? 'active' : ''}`}
              onClick={() => setEditSection('sizes')}
            >
              ☕ {isAr ? `الأحجام والشوتات (${sizesList.length})` : `Sizes (${sizesList.length})`}
            </button>
            <button
              type="button"
              className={`workbench-subtab-btn ${editSection === 'sugar' ? 'active' : ''}`}
              onClick={() => setEditSection('sugar')}
            >
              🥄 {isAr ? `السكر (${sugarList.length})` : `Sugar (${sugarList.length})`}
            </button>
            <button
              type="button"
              className={`workbench-subtab-btn ${editSection === 'milk' ? 'active' : ''}`}
              onClick={() => setEditSection('milk')}
            >
              🥛 {isAr ? `الحليب (${milkList.length})` : `Milk (${milkList.length})`}
            </button>
            <button
              type="button"
              className={`workbench-subtab-btn ${editSection === 'extras' ? 'active' : ''}`}
              onClick={() => setEditSection('extras')}
            >
              ✨ {isAr ? `الإضافات والسيرب (${extrasList.length})` : `Extras (${extrasList.length})`}
            </button>
          </div>

          {/* SECTION 1: STYLE, FONT, COLOR & BADGES */}
          {editSection === 'style' && (
            <div className="workbench-section-card">
              <div className="form-fields-grid">
                <div>
                  <label className="field-label">✍️ {isAr ? 'خط هذا الصنف (Font Family):' : 'Custom Font:'}</label>
                  <select
                    className="select-control full-width"
                    value={customFont}
                    onChange={(e) => setCustomFont(e.target.value)}
                  >
                    <option value="default">{isAr ? 'افتراضي الكافيه العام' : 'Default Cafe Font'}</option>
                    {ARABIC_FONTS.map((f) => (
                      <option key={f.font} value={f.font}>
                        {f.name} — {f.categoryLabel}
                      </option>
                    ))}
                  </select>
                  {customFont !== 'default' && (
                    <div
                      className="font-live-preview-pill mt-8"
                      style={{
                        fontFamily: getFontFamilyCss(customFont),
                        padding: '6px 10px',
                        background: '#fffdfa',
                        border: '1.5px dashed #ebdcd0',
                        borderRadius: '8px',
                        textAlign: 'center',
                      }}
                    >
                      <small style={{ color: '#8c7b6d', display: 'block', fontSize: '10px' }}>
                        معاينة خط "{customFont}":
                      </small>
                      <span style={{ fontSize: '15px', fontWeight: 800, color: customColor || '#2b1c12' }}>
                        {activeProduct.name} ({activeProduct.price})
                      </span>
                    </div>
                  )}
                </div>

                <div>
                  <label className="field-label">🎨 {isAr ? 'لون تمييز الصنف (العنوان والسعر والزر):' : 'Accent Color:'}</label>
                  <div className="color-swatches-inline">
                    {['#b96d3c', '#2e6b52', '#d49b55', '#b91c1c', '#6b3e5a', '#26546c', '#0f766e', '#e11d48'].map((sh) => (
                      <button
                        type="button"
                        key={sh}
                        className={`mini-color-swatch-btn ${customColor === sh ? 'active' : ''}`}
                        style={{ background: sh }}
                        onClick={() => setCustomColor(sh)}
                      />
                    ))}
                    <input
                      type="color"
                      className="mini-native-color"
                      value={customColor || defaultCafeColor}
                      onChange={(e) => setCustomColor(e.target.value)}
                    />
                    {customColor && (
                      <button
                        type="button"
                        className="clear-color-btn"
                        onClick={() => setCustomColor('')}
                        title={isAr ? 'استعادة الافتراضي' : 'Reset'}
                      >
                        ✕
                      </button>
                    )}
                  </div>
                </div>
              </div>

              <div className="form-fields-grid mt-12">
                <div>
                  <label className="field-label">🏷️ {isAr ? 'شارة الصنف المميزة (بالعربية):' : 'Badge Tag (Arabic):'}</label>
                  <input
                    type="text"
                    className="text-input"
                    placeholder="مثال: 🌟 الأكثر طلباً أو ☕ توصية الباريستا"
                    value={customBadge}
                    onChange={(e) => setCustomBadge(e.target.value)}
                  />
                  <div className="quick-badge-chips mt-4">
                    {['🌟 الأكثر طلباً', '☕ توصية الباريستا', '🔥 جديد', '🌿 بدون سكر', '❄️ منعش للصيف'].map((b) => (
                      <button
                        type="button"
                        key={b}
                        className="quick-badge-chip"
                        onClick={() => setCustomBadge(b)}
                      >
                        {b}
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="field-label">🏷️ {isAr ? 'شارة الصنف المميزة (بالإنجليزية):' : 'Badge Tag (English):'}</label>
                  <input
                    type="text"
                    className="text-input"
                    placeholder="e.g. 🌟 Best Seller or ☕ Barista Pick"
                    value={customBadgeEn}
                    onChange={(e) => setCustomBadgeEn(e.target.value)}
                  />
                  <div className="mt-8">
                    <label className="field-label" style={{ fontSize: '11px' }}>{isAr ? 'لون خلفية الشارة:' : 'Badge Background Color:'}</label>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                      <input
                        type="color"
                        className="mini-native-color"
                        value={customBadgeColor}
                        onChange={(e) => setCustomBadgeColor(e.target.value)}
                      />
                      <span style={{ fontSize: '11.5px', fontFamily: 'monospace', fontWeight: 700 }}>{customBadgeColor}</span>
                    </div>
                  </div>
                </div>
              </div>

              <div className="highlight-toggle-wrap mt-12">
                <label className="stock-toggle-label">
                  <input
                    type="checkbox"
                    checked={cardBorderHighlight}
                    onChange={(e) => setCardBorderHighlight(e.target.checked)}
                  />
                  <span>
                    ✨ <b>{isAr ? 'إبراز الصنف بإطار متوهج وجذاب' : 'Card Glow Highlight'}</b>
                    <small style={{ display: 'block', color: '#7a6a5d', fontSize: '11px' }}>
                      {isAr ? 'يبرز الصنف فور فتح المنيو أو محاكي الهاتف' : 'Highlights the item card with soft glow'}
                    </small>
                  </span>
                </label>
              </div>
            </div>
          )}

          {/* SECTION 2: SIZES & SHOTS (سنجل / دابل / تريبل) */}
          {editSection === 'sizes' && (
            <div className="workbench-section-card">
              <div className="group-title-row">
                <div>
                  <label className="field-label">{isAr ? 'أحجام أو شوتات الصنف (سنجل / دابل / تريبل):' : 'Sizes & Shots (Single/Double/Triple):'}</label>
                  <small>{isAr ? 'تتيح للعميل في الهاتف اختيار حجمه المفضل مع تحديث السعر فورياً' : 'Allows customers to pick their size on mobile'}</small>
                </div>
                <label className="switch-toggle">
                  <input
                    type="checkbox"
                    checked={hasSizes}
                    onChange={(e) => setHasSizes(e.target.checked)}
                  />
                  <span className="slider round" />
                </label>
              </div>

              {hasSizes && (
                <div className="variants-editor-wrap mt-12">
                  {/* Current Sizes Table */}
                  <div className="variants-table-list">
                    {sizesList.map((sz, idx) => (
                      <div key={sz.id} className="variant-row-item">
                        <span className="variant-handle">☰</span>
                        <div className="variant-inputs-inline">
                          <input
                            type="text"
                            className="text-input"
                            value={sz.name}
                            placeholder="اسم الحجم بالعربي (سنجل)"
                            onChange={(e) => {
                              const updated = [...sizesList];
                              updated[idx].name = e.target.value;
                              setSizesList(updated);
                            }}
                          />
                          <input
                            type="text"
                            className="text-input"
                            value={sz.nameEn || ''}
                            placeholder="Size (English)"
                            onChange={(e) => {
                              const updated = [...sizesList];
                              updated[idx].nameEn = e.target.value;
                              setSizesList(updated);
                            }}
                          />
                          <div className="price-input-unit">
                            <input
                              type="number"
                              className="text-input"
                              value={sz.price}
                              onChange={(e) => {
                                const updated = [...sizesList];
                                updated[idx].price = parseInt(e.target.value, 10) || 0;
                                setSizesList(updated);
                              }}
                            />
                            <span>{isAr ? 'ج.م' : 'EGP'}</span>
                          </div>
                        </div>
                        <button
                          type="button"
                          className="variant-del-btn"
                          onClick={() => handleDeleteSize(sz.id)}
                          title={isAr ? 'حذف هذا الحجم' : 'Delete'}
                        >
                          ✕
                        </button>
                      </div>
                    ))}
                  </div>

                  {/* Add New Size Inline Box */}
                  <div className="add-variant-box mt-12">
                    <strong>{isAr ? '＋ إضافة حجم أو شوت جديد:' : '＋ Add Size / Shot:'}</strong>
                    <div className="add-variant-inputs mt-8">
                      <input
                        type="text"
                        className="text-input"
                        placeholder={isAr ? 'اسم الحجم (مثال: دابل كبير)' : 'Size Name (Arabic)'}
                        value={newSizeName}
                        onChange={(e) => setNewSizeName(e.target.value)}
                      />
                      <input
                        type="text"
                        className="text-input"
                        placeholder={isAr ? 'Size (e.g. Double Shot)' : 'Size (English)'}
                        value={newSizeNameEn}
                        onChange={(e) => setNewSizeNameEn(e.target.value)}
                      />
                      <input
                        type="number"
                        className="text-input w-100"
                        placeholder={isAr ? 'السعر (ج.م)' : 'Price'}
                        value={newSizePrice}
                        onChange={(e) => setNewSizePrice(e.target.value)}
                      />
                      <button
                        type="button"
                        className="button button-secondary"
                        onClick={handleAddSize}
                      >
                        ＋ {isAr ? 'إضافة الحجم' : 'Add Size'}
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* SECTION 3: SUGAR OPTIONS (مستوى السكر) */}
          {editSection === 'sugar' && (
            <div className="workbench-section-card">
              <div className="group-title-row">
                <div>
                  <label className="field-label">{isAr ? 'خيارات ومستويات السكر:' : 'Sugar Levels Customization:'}</label>
                  <small>{isAr ? 'يحدد العميل رغبته في السكر (بدون سكر، خفيف، مظبوط، ستيفيا)' : 'Customers choose sugar percentage'}</small>
                </div>
                <label className="switch-toggle">
                  <input
                    type="checkbox"
                    checked={hasSugar}
                    onChange={(e) => setHasSugar(e.target.checked)}
                  />
                  <span className="slider round" />
                </label>
              </div>

              {hasSugar && (
                <div className="variants-editor-wrap mt-12">
                  <div className="variants-table-list">
                    {sugarList.map((sug, idx) => (
                      <div key={sug.id} className="variant-row-item">
                        <span className="variant-handle">🥄</span>
                        <div className="variant-inputs-inline">
                          <input
                            type="text"
                            className="text-input"
                            value={sug.label}
                            onChange={(e) => {
                              const updated = [...sugarList];
                              updated[idx].label = e.target.value;
                              setSugarList(updated);
                            }}
                          />
                          <input
                            type="text"
                            className="text-input"
                            value={sug.labelEn || ''}
                            onChange={(e) => {
                              const updated = [...sugarList];
                              updated[idx].labelEn = e.target.value;
                              setSugarList(updated);
                            }}
                          />
                          <div className="price-input-unit">
                            <input
                              type="number"
                              className="text-input"
                              value={sug.price || 0}
                              onChange={(e) => {
                                const updated = [...sugarList];
                                updated[idx].price = parseInt(e.target.value, 10) || 0;
                                setSugarList(updated);
                              }}
                            />
                            <span>{isAr ? 'ج.م' : 'EGP'}</span>
                          </div>
                        </div>
                        <button
                          type="button"
                          className="variant-del-btn"
                          onClick={() => setSugarList((prev) => prev.filter((s) => s.id !== sug.id))}
                        >
                          ✕
                        </button>
                      </div>
                    ))}
                  </div>

                  {/* Add Sugar Box */}
                  <div className="add-variant-box mt-12">
                    <strong>{isAr ? '＋ إضافة خيار سكر جديد:' : '＋ Add Sugar Option:'}</strong>
                    <div className="add-variant-inputs mt-8">
                      <input
                        type="text"
                        className="text-input"
                        placeholder="مثال: سكر بني طبيعي"
                        value={newSugarLabel}
                        onChange={(e) => setNewSugarLabel(e.target.value)}
                      />
                      <input
                        type="text"
                        className="text-input"
                        placeholder="e.g. Brown Sugar"
                        value={newSugarLabelEn}
                        onChange={(e) => setNewSugarLabelEn(e.target.value)}
                      />
                      <input
                        type="number"
                        className="text-input w-100"
                        placeholder="+0"
                        value={newSugarPrice}
                        onChange={(e) => setNewSugarPrice(e.target.value)}
                      />
                      <button type="button" className="button button-secondary" onClick={handleAddSugar}>
                        ＋ {isAr ? 'إضافة' : 'Add'}
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* SECTION 4: MILK OPTIONS (نوع الحليب) */}
          {editSection === 'milk' && (
            <div className="workbench-section-card">
              <div className="group-title-row">
                <div>
                  <label className="field-label">{isAr ? 'خيارات وأنواع الحليب:' : 'Milk Options:'}</label>
                  <small>{isAr ? 'حليب شوفان، لوز، خالي الدسم، إلخ' : 'Oat, Almond, Skimmed, etc.'}</small>
                </div>
                <label className="switch-toggle">
                  <input
                    type="checkbox"
                    checked={hasMilk}
                    onChange={(e) => setHasMilk(e.target.checked)}
                  />
                  <span className="slider round" />
                </label>
              </div>

              {hasMilk && (
                <div className="variants-editor-wrap mt-12">
                  <div className="variants-table-list">
                    {milkList.map((m, idx) => (
                      <div key={m.id} className="variant-row-item">
                        <span className="variant-handle">🥛</span>
                        <div className="variant-inputs-inline">
                          <input
                            type="text"
                            className="text-input"
                            value={m.label}
                            onChange={(e) => {
                              const updated = [...milkList];
                              updated[idx].label = e.target.value;
                              setMilkList(updated);
                            }}
                          />
                          <input
                            type="text"
                            className="text-input"
                            value={m.labelEn || ''}
                            onChange={(e) => {
                              const updated = [...milkList];
                              updated[idx].labelEn = e.target.value;
                              setMilkList(updated);
                            }}
                          />
                          <div className="price-input-unit">
                            <input
                              type="number"
                              className="text-input"
                              value={m.price || 0}
                              onChange={(e) => {
                                const updated = [...milkList];
                                updated[idx].price = parseInt(e.target.value, 10) || 0;
                                setMilkList(updated);
                              }}
                            />
                            <span>{isAr ? 'ج.م' : 'EGP'}</span>
                          </div>
                        </div>
                        <button
                          type="button"
                          className="variant-del-btn"
                          onClick={() => setMilkList((prev) => prev.filter((item) => item.id !== m.id))}
                        >
                          ✕
                        </button>
                      </div>
                    ))}
                  </div>

                  <div className="add-variant-box mt-12">
                    <strong>{isAr ? '＋ إضافة نوع حليب جديد:' : '＋ Add Milk Option:'}</strong>
                    <div className="add-variant-inputs mt-8">
                      <input
                        type="text"
                        className="text-input"
                        placeholder="مثال: حليب جوز هند"
                        value={newMilkLabel}
                        onChange={(e) => setNewMilkLabel(e.target.value)}
                      />
                      <input
                        type="text"
                        className="text-input"
                        placeholder="e.g. Coconut Milk"
                        value={newMilkLabelEn}
                        onChange={(e) => setNewMilkLabelEn(e.target.value)}
                      />
                      <input
                        type="number"
                        className="text-input w-100"
                        placeholder="+15"
                        value={newMilkPrice}
                        onChange={(e) => setNewMilkPrice(e.target.value)}
                      />
                      <button type="button" className="button button-secondary" onClick={handleAddMilk}>
                        ＋ {isAr ? 'إضافة' : 'Add'}
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* SECTION 5: EXTRAS & SYRUPS (إضافات وسيرب) */}
          {editSection === 'extras' && (
            <div className="workbench-section-card">
              <div className="group-title-row">
                <div>
                  <label className="field-label">{isAr ? 'الإضافات والسيرب الإضافي:' : 'Extras & Syrups:'}</label>
                  <small>{isAr ? 'شوت إضافي، سيرب فانيليا، كراميل، كريمة مخفوقة' : 'Syrups, extra shots, cream, etc.'}</small>
                </div>
                <label className="switch-toggle">
                  <input
                    type="checkbox"
                    checked={hasExtras}
                    onChange={(e) => setHasExtras(e.target.checked)}
                  />
                  <span className="slider round" />
                </label>
              </div>

              {hasExtras && (
                <div className="variants-editor-wrap mt-12">
                  <div className="variants-table-list">
                    {extrasList.map((ex, idx) => (
                      <div key={ex.id} className="variant-row-item">
                        <span className="variant-handle">✨</span>
                        <div className="variant-inputs-inline">
                          <input
                            type="text"
                            className="text-input"
                            value={ex.label}
                            onChange={(e) => {
                              const updated = [...extrasList];
                              updated[idx].label = e.target.value;
                              setExtrasList(updated);
                            }}
                          />
                          <input
                            type="text"
                            className="text-input"
                            value={ex.labelEn || ''}
                            onChange={(e) => {
                              const updated = [...extrasList];
                              updated[idx].labelEn = e.target.value;
                              setExtrasList(updated);
                            }}
                          />
                          <div className="price-input-unit">
                            <input
                              type="number"
                              className="text-input"
                              value={ex.price || 0}
                              onChange={(e) => {
                                const updated = [...extrasList];
                                updated[idx].price = parseInt(e.target.value, 10) || 0;
                                setExtrasList(updated);
                              }}
                            />
                            <span>{isAr ? 'ج.م' : 'EGP'}</span>
                          </div>
                        </div>
                        <button
                          type="button"
                          className="variant-del-btn"
                          onClick={() => setExtrasList((prev) => prev.filter((item) => item.id !== ex.id))}
                        >
                          ✕
                        </button>
                      </div>
                    ))}
                  </div>

                  <div className="add-variant-box mt-12">
                    <strong>{isAr ? '＋ إضافة خيار أو سيرب جديد:' : '＋ Add Extra / Syrup:'}</strong>
                    <div className="add-variant-inputs mt-8">
                      <input
                        type="text"
                        className="text-input"
                        placeholder="مثال: سيرب بندق محمص"
                        value={newExtraLabel}
                        onChange={(e) => setNewExtraLabel(e.target.value)}
                      />
                      <input
                        type="text"
                        className="text-input"
                        placeholder="e.g. Roasted Hazelnut"
                        value={newExtraLabelEn}
                        onChange={(e) => setNewExtraLabelEn(e.target.value)}
                      />
                      <input
                        type="number"
                        className="text-input w-100"
                        placeholder="+10"
                        value={newExtraPrice}
                        onChange={(e) => setNewExtraPrice(e.target.value)}
                      />
                      <button type="button" className="button button-secondary" onClick={handleAddExtra}>
                        ＋ {isAr ? 'إضافة' : 'Add'}
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Bottom Save Action Bar */}
          <div className="workbench-footer-actions">
            <button
              type="button"
              className="button button-primary"
              onClick={handleSaveProductConfig}
            >
              💾 <span>{isAr ? `حفظ وتطبيق جميع إعدادات "${activeProduct.name}"` : 'Save All Settings'}</span>
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
