import { useMemo, useState } from 'react';
import { getOrderIsoDate } from '../../utils/orderFormatters.js';
import { PageHeading } from '../common/DashboardPrimitives.jsx';

function MenuPage({ rows, ordersRows = [], setRows, openModal, notify, lang = 'ar', t, onToggleStock, onRestockAll, onDeleteProduct }) {
  const [search, setSearch] = useState('');
  const [selectedCat, setSelectedCat] = useState('all');
  const [sortBy, setSortBy] = useState('popular');
  const [viewMode, setViewMode] = useState('grid'); // 'grid' | 'table'

  // Compute real today's sales per product from actual non-rejected orders
  const enrichedRows = useMemo(() => {
    const now = new Date();
    const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    const soldMap = new Map();
    const revMap = new Map();
    for (const ord of ordersRows) {
      if (ord.state === 'rejected') continue;
      const d = getOrderIsoDate(ord);
      if (d !== todayStr) continue;
      for (const item of ord.itemsDetails || []) {
        const keyId = item.productId || '';
        const keyName = String(item.productName || item.name || '').trim();
        const qty = Number(item.qty || item.quantity || 1);
        const lineRev = Number(item.lineTotal ?? ((item.unitPrice || 0) * qty));
        if (keyId) {
          soldMap.set(keyId, (soldMap.get(keyId) || 0) + qty);
          revMap.set(keyId, (revMap.get(keyId) || 0) + lineRev);
        }
        if (keyName) {
          soldMap.set(keyName, (soldMap.get(keyName) || 0) + qty);
          revMap.set(keyName, (revMap.get(keyName) || 0) + lineRev);
        }
      }
    }
    return rows.map((p) => {
      const liveSold = soldMap.get(p.id) ?? soldMap.get(p.name) ?? 0;
      const liveRev = revMap.get(p.id) ?? revMap.get(p.name) ?? 0;
      return { ...p, soldToday: liveSold, revenueToday: Math.round(liveRev * 100) / 100 };
    });
  }, [rows, ordersRows]);

  // Metric computations
  const totalCount = enrichedRows.length;
  const inStockCount = enrichedRows.filter((p) => p.stock).length;
  const outOfStockCount = enrichedRows.filter((p) => !p.stock).length;
  const readinessPct = Math.round((inStockCount / (totalCount || 1)) * 100);

  // Best seller product (by actual today's sold count)
  const starProduct = useMemo(() => {
    if (!enrichedRows.length) return null;
    return [...enrichedRows].sort((a, b) => (b.soldToday || 0) - (a.soldToday || 0))[0];
  }, [enrichedRows]);

  // Dynamic Categories definitions from actual menu items
  const dynamicCategories = useMemo(() => {
    const counts = new Map();
    for (const p of enrichedRows) {
      const cat = String(p.category || '').trim();
      if (cat) counts.set(cat, (counts.get(cat) || 0) + 1);
    }
    return Array.from(counts.entries()).map(([catName, count]) => ({
      id: `cat:${catName}`,
      name: catName,
      label: catName,
      icon: catName.includes('بارد') ? '🧊' : catName.includes('مخبوز') ? '🥐' : catName.includes('ماتشا') ? '🍵' : catName.includes('سموز') || catName.includes('عصير') ? '🫐' : '☕',
      count,
    }));
  }, [enrichedRows]);

  const categories = [
    { id: 'all', label: t('catAll'), icon: '✨', count: totalCount },
    ...dynamicCategories,
    { id: 'out_of_stock', label: t('catOutOfStock'), icon: '⚡', count: outOfStockCount, highlight: outOfStockCount > 0 },
    { id: 'best_sellers', label: t('catBestSellers'), icon: '🔥', count: enrichedRows.filter((p) => p.isBestSeller || (p.soldToday || 0) > 0).length },
  ];

  // Restock All out of stock items in 1 single API call
  const handleRestockAll = async () => {
    setRows((items) => items.map((it) => ({ ...it, stock: true, isAvailable: true })));
    if (onRestockAll) {
      try {
        await onRestockAll();
      } catch (_) {}
    }
    notify(t('menuRestockAllDone'));
  };

  // Toggle single item stock
  const handleToggleStock = (productName) => {
    let nextState = false;
    setRows((items) =>
      items.map((it) => {
        if (it.name === productName || it.id === productName) {
          nextState = !it.stock;
          notify(
            lang === 'ar'
              ? `صنف "${it.name}" أصبح الآن ${nextState ? 'متوفراً للطلب' : 'معطلاً (نفد)'}`
              : `Item "${it.nameEn || it.name}" is now ${nextState ? 'In Stock' : 'Out of Stock'}`
          );
          return { ...it, stock: nextState, isAvailable: nextState };
        }
        return it;
      })
    );
    if (onToggleStock) {
      onToggleStock(productName, nextState);
    }
  };

  // Delete product
  const handleDelete = (product) => {
    const displayName = lang === 'ar' ? product.name : (product.nameEn || product.name);
    if (window.confirm(lang === 'ar' ? `هل أنت متأكد من حذف صنف "${displayName}" نهائياً من المنيو؟` : `Are you sure you want to permanently delete "${displayName}" from the menu?`)) {
      if (onDeleteProduct) {
        onDeleteProduct(product.id || product.name);
      } else {
        setRows((items) => items.filter((it) => it.name !== product.name && it.id !== product.id));
        notify(lang === 'ar' ? `تم حذف صنف "${displayName}"` : `Deleted item "${displayName}"`);
      }
    }
  };

  // Filtering & Sorting
  const filteredProducts = useMemo(() => {
    let result = [...enrichedRows];

    // Category filter
    if (selectedCat.startsWith('cat:')) {
      const targetCat = selectedCat.slice(4);
      result = result.filter((p) => String(p.category || '').trim() === targetCat);
    } else if (selectedCat === 'out_of_stock') {
      result = result.filter((p) => !p.stock);
    } else if (selectedCat === 'best_sellers') {
      result = result.filter((p) => p.isBestSeller || (p.soldToday || 0) > 0);
    }

    // Search filter
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      result = result.filter((p) =>
        (p.name && p.name.toLowerCase().includes(q)) ||
        (p.nameEn && p.nameEn.toLowerCase().includes(q)) ||
        (p.category && p.category.toLowerCase().includes(q)) ||
        (p.categoryEn && p.categoryEn.toLowerCase().includes(q)) ||
        (p.desc && p.desc.toLowerCase().includes(q)) ||
        (p.price && p.price.toLowerCase().includes(q))
      );
    }

    // Sorting
    if (sortBy === 'popular') {
      result.sort((a, b) => (b.soldToday || 0) - (a.soldToday || 0));
    } else if (sortBy === 'price_asc') {
      result.sort((a, b) => (a.priceVal || 0) - (b.priceVal || 0));
    } else if (sortBy === 'price_desc') {
      result.sort((a, b) => (b.priceVal || 0) - (a.priceVal || 0));
    } else if (sortBy === 'stock') {
      result.sort((a, b) => (b.stock ? 1 : 0) - (a.stock ? 1 : 0));
    }

    return result;
  }, [enrichedRows, selectedCat, search, sortBy]);

  return (
    <>
      <PageHeading
        eyebrow={t('menuEyebrow')}
        title={t('menuMainTitle')}
        description={t('menuMainDesc')}
      >
        {outOfStockCount > 0 && (
          <button className="button button-secondary" onClick={handleRestockAll}>
            {t('menuRestockAll')}
          </button>
        )}
        <button className="button button-primary" onClick={() => openModal({ type: 'product' })}>
          {t('menuAddProduct')}
        </button>
      </PageHeading>

      {/* 4 Top KPI Summary Cards */}
      <div className="stats-grid menu-stats-grid">
        {/* Card 1: Total Items */}
        <div className="stat-card stat-card-rich">
          <div className="stat-card-header">
            <span className="stat-icon-wrap" style={{ background: 'rgba(185, 109, 60, 0.12)', color: '#b96d3c' }}>📋</span>
            <span className="stat-tag">{totalCount} {lang === 'ar' ? 'صنفاً' : 'items'}</span>
          </div>
          <div className="stat-card-title">{t('menuKpiTotal')}</div>
          <div className="stat-card-val-row">
            <span className="stat-main-number">{totalCount}</span>
            <span className="stat-unit">{lang === 'ar' ? 'صنف مسجل' : 'in catalog'}</span>
          </div>
          <div className="stat-sub-info">
            <span>{dynamicCategories.length} {lang === 'ar' ? 'تصنيفات رئيسية نشطة' : 'active main categories'}</span>
          </div>
        </div>

        {/* Card 2: Readiness Rate */}
        <div className="stat-card stat-card-rich">
          <div className="stat-card-header">
            <span className="stat-icon-wrap" style={{ background: 'rgba(46, 125, 50, 0.12)', color: '#2e7d32' }}>⚡</span>
            <span className="stat-tag success-tag">{readinessPct}% {lang === 'ar' ? 'جاهزية' : 'Ready'}</span>
          </div>
          <div className="stat-card-title">{t('menuKpiReady')}</div>
          <div className="stat-card-val-row">
            <span className="stat-main-number">{readinessPct}%</span>
            <span className="stat-unit">({inStockCount}/{totalCount})</span>
          </div>
          <div className="menu-progress-track">
            <div className="menu-progress-bar" style={{ width: `${readinessPct}%` }} />
          </div>
          <div className="stat-sub-info">
            <span>{inStockCount} {t('menuKpiReadySub')}</span>
          </div>
        </div>

        {/* Card 3: Out of Stock Alert & Fast Restock */}
        <div className={`stat-card stat-card-rich ${outOfStockCount > 0 ? 'alert-border' : ''}`}>
          <div className="stat-card-header">
            <span className="stat-icon-wrap" style={{ background: outOfStockCount > 0 ? 'rgba(211, 47, 47, 0.12)' : 'rgba(46, 125, 50, 0.12)', color: outOfStockCount > 0 ? '#d32f2f' : '#2e7d32' }}>
              {outOfStockCount > 0 ? '⚠️' : '✓'}
            </span>
            <span className={`stat-tag ${outOfStockCount > 0 ? 'danger-tag' : 'success-tag'}`}>
              {outOfStockCount > 0 ? `${outOfStockCount} ${lang === 'ar' ? 'نواقص' : 'Out'}` : (lang === 'ar' ? 'مكتمل' : 'All Stocked')}
            </span>
          </div>
          <div className="stat-card-title">{t('menuKpiStockAlert')}</div>
          <div className="stat-card-val-row">
            <span className={`stat-main-number ${outOfStockCount > 0 ? 'text-danger' : 'text-success'}`}>{outOfStockCount}</span>
            <span className="stat-unit">{lang === 'ar' ? 'أصناف معطلة' : 'items disabled'}</span>
          </div>
          <div className="stat-sub-info" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span>{outOfStockCount > 0 ? t('menuKpiStockAlertSub') : (lang === 'ar' ? 'كل الأصناف متاحة للعملاء' : 'All items are ready')}</span>
            {outOfStockCount > 0 && (
              <button className="mini-restock-btn" onClick={handleRestockAll}>
                ⚡ {lang === 'ar' ? 'توفير الكل' : 'Restock'}
              </button>
            )}
          </div>
        </div>

        {/* Card 4: Star Product (Best Seller) */}
        {starProduct && (
          <div className="stat-card stat-card-rich star-card">
            <div className="stat-card-header">
              <span className="stat-icon-wrap" style={{ background: 'rgba(230, 81, 0, 0.12)', color: '#e65100' }}>🔥</span>
              <span className="stat-tag fire-tag">{t('bestSellerBadge')}</span>
            </div>
            <div className="stat-card-title">{t('menuKpiStar')}</div>
            <div className="star-product-body">
              <img src={starProduct.image} alt={starProduct.name} className="star-thumb" />
              <div className="star-info">
                <strong>{lang === 'ar' ? starProduct.name : (starProduct.nameEn || starProduct.name)}</strong>
                <small>
                  {starProduct.price} ·{' '}
                  {(starProduct.soldToday || 0) > 0
                    ? `${starProduct.soldToday} ${t('salesCountLabel')}`
                    : (lang === 'ar' ? 'لا توجد مبيعات اليوم بعد' : 'No sales today yet')}
                </small>
              </div>
            </div>
            <div className="stat-sub-info">
              <span>
                {lang === 'ar'
                  ? `إجمالي المبيعات اليومية: ${starProduct.revenueToday ?? ((starProduct.soldToday || 0) * Number(starProduct.priceVal || 0))} ج.م`
                  : `Daily Revenue: ${starProduct.revenueToday ?? ((starProduct.soldToday || 0) * Number(starProduct.priceVal || 0))} EGP`}
              </span>
            </div>
          </div>
        )}
      </div>

      {/* Categories Navigation Ribbon */}
      <div className="menu-categories-ribbon">
        {categories.map((cat) => {
          const isSelected = selectedCat === cat.id;
          return (
            <button
              key={cat.id}
              className={`cat-pill-btn ${isSelected ? 'active' : ''} ${cat.highlight ? 'has-alert' : ''}`}
              onClick={() => setSelectedCat(cat.id)}
            >
              <span className="cat-icon">{cat.icon}</span>
              <span className="cat-label">{cat.label}</span>
              <span className="cat-count-badge">{cat.count}</span>
            </button>
          );
        })}
      </div>

      {/* Interactive Toolbar */}
      <div className="menu-toolbar-pro">
        <div className="menu-search-wrap">
          <span className="search-icon">⌕</span>
          <input
            type="text"
            className="menu-search-input"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t('menuSearchPlaceholder')}
          />
          {search && (
            <button className="clear-search-btn" onClick={() => setSearch('')}>✕</button>
          )}
        </div>

        <div className="menu-toolbar-controls">
          {/* Sorting Dropdown */}
          <div className="sort-selector-wrap">
            <label className="sort-label">⇅ {lang === 'ar' ? 'الترتيب:' : 'Sort:'}</label>
            <select
              className="menu-select-box"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value)}
            >
              <option value="popular">{t('menuSortPopular')}</option>
              <option value="price_asc">{t('menuSortPriceAsc')}</option>
              <option value="price_desc">{t('menuSortPriceDesc')}</option>
              <option value="stock">{t('menuSortInStock')}</option>
            </select>
          </div>

          {/* View Mode Toggle: Grid vs Table */}
          <div className="view-mode-toggle">
            <button
              className={`view-btn ${viewMode === 'grid' ? 'active' : ''}`}
              onClick={() => setViewMode('grid')}
              title={t('menuViewGrid')}
            >
              ▦ {lang === 'ar' ? 'بطاقات' : 'Cards'}
            </button>
            <button
              className={`view-btn ${viewMode === 'table' ? 'active' : ''}`}
              onClick={() => setViewMode('table')}
              title={t('menuViewTable')}
            >
              ☷ {lang === 'ar' ? 'جدول' : 'Table'}
            </button>
          </div>

          {/* Quick Counter */}
          <div className="items-counter-chip">
            <b>{filteredProducts.length}</b> {lang === 'ar' ? 'أصناف معروضة' : 'items shown'}
          </div>
        </div>
      </div>

      {/* Grid View Mode */}
      {viewMode === 'grid' && (
        <div className="products-grid-pro">
          {filteredProducts.map((product) => {
            const isOutOfStock = !product.stock;
            const displayName = lang === 'ar' ? product.name : (product.nameEn || product.name);
            const secondaryName = lang === 'ar' ? product.nameEn : product.name;
            const displayCategory = lang === 'ar' ? product.category : (product.categoryEn || product.category);
            const displayDesc = lang === 'ar' ? product.desc : (product.descEn || product.desc);

            return (
              <article
                className={`product-card-pro ${isOutOfStock ? 'is-out-of-stock' : ''}`}
                key={product.id || product.name}
              >
                {/* Image & Floating Badges */}
                <div className="prod-thumb-container">
                  <img src={product.image} alt={displayName} className="prod-img" loading="lazy" />

                  {/* Category Pill Tag */}
                  <span className="prod-cat-badge">{displayCategory}</span>

                  {/* Best Seller Flame Badge */}
                  {product.isBestSeller && (
                    <span className="prod-flame-badge" title={t('bestSellerBadge')}>
                      🔥 {t('bestSellerBadge')}
                    </span>
                  )}

                  {/* Stock State Badge Overlay */}
                  <span className={`prod-stock-pill ${isOutOfStock ? 'depleted' : 'available'}`}>
                    <span className="pulse-dot" />
                    {isOutOfStock ? t('statusOutOfStock') : t('statusInStock')}
                  </span>
                </div>

                {/* Card Content Body */}
                <div className="prod-body-pro">
                  <div className="prod-title-group">
                    <h3 className="prod-title-main">
                      {displayName}
                    </h3>
                    {secondaryName && <span className="prod-title-sub">{secondaryName}</span>}
                  </div>

                  {displayDesc && (
                    <p className="prod-description" title={displayDesc}>
                      {displayDesc}
                    </p>
                  )}

                  {/* Meta Specs Row */}
                  <div className="prod-specs-row">
                    <span className="spec-item">
                      🔥 <b>{product.soldToday || 0}</b> {t('salesCountLabel')}
                    </span>
                    {product.calories !== undefined && product.calories !== null && String(product.calories).trim() !== '' && (
                      <span className="spec-item">
                        ⚡ <b>{String(product.calories).replace(/\s*(kcal|سعرة)\s*/gi, '').trim()}</b> {t('calorieLabel')}
                      </span>
                    )}
                    {(product.sizes?.length || product.variants?.length || 0) > 0 && (
                      <span className="spec-item" title={lang === 'ar' ? 'الأحجام المتاحة' : 'Available sizes'}>
                        🧩 <b>{product.sizes?.length || product.variants?.length}</b> {lang === 'ar' ? 'أحجام' : 'sizes'}
                      </span>
                    )}
                  </div>

                  {/* Pricing and Stock Toggle Section */}
                  <div className="prod-footer-pro">
                    <div className="prod-price-box">
                      {(() => {
                        const basePrice = Number(product.priceVal || 0);
                        const hasDiscount = Boolean(product.productDiscountActive) && Number(product.productDiscountValue) > 0;
                        const finalPrice = hasDiscount
                          ? Math.max(0, basePrice - (product.productDiscountType === 'percentage' ? (basePrice * Number(product.productDiscountValue)) / 100 : Number(product.productDiscountValue)))
                          : basePrice;
                        const marginPct = product.costVal && basePrice > 0
                          ? Math.round(((basePrice - Number(product.costVal)) / basePrice) * 100)
                          : null;
                        return (
                          <>
                            <strong
                              className="prod-price-val"
                              style={{ color: product.customColor || undefined }}
                            >
                              {hasDiscount ? `${finalPrice.toFixed(2)} ج.م` : product.price}
                            </strong>
                            {hasDiscount && (
                              <small style={{ color: '#b91c1c', textDecoration: 'line-through' }}>
                                {basePrice.toFixed(2)} ج.م · خصم {product.productDiscountType === 'percentage' ? `${product.productDiscountValue}%` : `${product.productDiscountValue} ج.م`}
                              </small>
                            )}
                            {marginPct !== null && (
                              <small className="prod-profit-margin">
                                {t('costMarginLabel')}: {marginPct}%
                              </small>
                            )}
                          </>
                        );
                      })()}
                    </div>

                    {/* Instant Interactive Stock Toggle Switch */}
                    <button
                      type="button"
                      className={`interactive-stock-switch ${product.stock ? 'is-active' : 'is-inactive'}`}
                      onClick={() => handleToggleStock(product.id || product.name)}
                      title={product.stock ? t('toggleToOutOfStock') : t('toggleToInStock')}
                    >
                      <span className="switch-slider" />
                      <span className="switch-text">
                        {product.stock ? t('statusInStock') : t('statusOutOfStock')}
                      </span>
                    </button>
                  </div>

                  {/* Action Buttons Row */}
                  <div className="prod-actions-row">
                    <button
                      type="button"
                      className="prod-btn-edit"
                      onClick={() => openModal({ type: 'product', product })}
                    >
                      {t('editProductBtn')}
                    </button>
                    <button
                      type="button"
                      className="prod-btn-delete"
                      onClick={() => handleDelete(product)}
                      title={t('deleteProductBtn')}
                    >
                      🗑
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Table View Mode */}
      {viewMode === 'table' && (
        <section className="panel menu-table-panel">
          <div className="table-wrap">
            <table className="menu-pro-table">
              <thead>
                <tr>
                  <th>{lang === 'ar' ? 'الصنف' : 'Item'}</th>
                  <th>{lang === 'ar' ? 'التصنيف' : 'Category'}</th>
                  <th>{lang === 'ar' ? 'السعر' : 'Price'}</th>
                  <th>{t('costMarginLabel')}</th>
                  <th>{lang === 'ar' ? 'المبيعات اليومية' : 'Daily Sales'}</th>
                  <th>{lang === 'ar' ? 'حالة التوفر' : 'Stock Availability'}</th>
                  <th>{t('actionsCol')}</th>
                </tr>
              </thead>
              <tbody>
                {filteredProducts.map((product) => {
                  const displayName = lang === 'ar' ? product.name : (product.nameEn || product.name);
                  const displayCategory = lang === 'ar' ? product.category : (product.categoryEn || product.category);
                  const isOutOfStock = !product.stock;

                  return (
                    <tr key={product.id || product.name} className={isOutOfStock ? 'row-out-of-stock' : ''}>
                      <td>
                        <div className="table-product-cell">
                          <img src={product.image} alt={displayName} className="table-product-thumb" />
                          <div className="table-product-info">
                            <strong>{displayName}</strong>
                            <small>{lang === 'ar' ? product.nameEn : product.name}</small>
                            {product.isBestSeller && <span className="mini-fire-badge">🔥 {t('bestSellerBadge')}</span>}
                          </div>
                        </div>
                      </td>
                      <td>
                        <span className="table-cat-tag">{displayCategory}</span>
                      </td>
                      <td>
                        {(() => {
                          const basePrice = Number(product.priceVal || 0);
                          const hasDiscount = Boolean(product.productDiscountActive) && Number(product.productDiscountValue) > 0;
                          const finalPrice = hasDiscount
                            ? Math.max(0, basePrice - (product.productDiscountType === 'percentage' ? (basePrice * Number(product.productDiscountValue)) / 100 : Number(product.productDiscountValue)))
                            : basePrice;
                          return (
                            <>
                              <strong className="table-price-val">
                                {hasDiscount ? `${finalPrice.toFixed(2)} ج.م` : product.price}
                              </strong>
                              {hasDiscount && (
                                <div style={{ fontSize: 10.5, color: '#b91c1c', textDecoration: 'line-through' }}>
                                  {basePrice.toFixed(2)} ج.م
                                </div>
                              )}
                            </>
                          );
                        })()}
                      </td>
                      <td>
                        <span className="table-margin-val">
                          {product.costVal && Number(product.priceVal || 0) > 0
                            ? `${Math.round(((Number(product.priceVal) - Number(product.costVal)) / Number(product.priceVal)) * 100)}%`
                            : '—'}
                        </span>
                      </td>
                      <td>
                        <span className="table-sold-badge">
                          {product.soldToday || 0} {lang === 'ar' ? 'طلب' : 'orders'}
                        </span>
                      </td>
                      <td>
                        <button
                          type="button"
                          className={`interactive-stock-switch ${product.stock ? 'is-active' : 'is-inactive'}`}
                          onClick={() => handleToggleStock(product.id || product.name)}
                        >
                          <span className="switch-slider" />
                          <span className="switch-text">{product.stock ? t('statusInStock') : t('statusOutOfStock')}</span>
                        </button>
                      </td>
                      <td>
                        <div className="table-actions-cell">
                          <button
                            type="button"
                            className="table-action subtle-action"
                            onClick={() => openModal({ type: 'product', product })}
                          >
                            ✎ {lang === 'ar' ? 'تعديل' : 'Edit'}
                          </button>
                          <button
                            type="button"
                            className="table-action reject-action"
                            onClick={() => handleDelete(product)}
                            title={t('deleteProductBtn')}
                          >
                            ✕
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Empty Search / Filter State */}
      {filteredProducts.length === 0 && (
        <div className="empty-state-pro">
          <div className="empty-state-icon">☕</div>
          <h3>{lang === 'ar' ? 'لا توجد أصناف مطابقة للبحث أو التصفية الحالية' : 'No menu items match your search or filter'}</h3>
          <p>{lang === 'ar' ? 'جرّب كتابة اسم آخر أو اختيار تصنيف مختلف من القائمة أعلاه.' : 'Try searching for another term or selecting a different category above.'}</p>
          <div className="empty-state-actions">
            <button
              className="button button-secondary"
              onClick={() => {
                setSearch('');
                setSelectedCat('all');
              }}
            >
              ↻ {lang === 'ar' ? 'إعادة ضبط كل الفلاتر' : 'Reset All Filters'}
            </button>
            <button
              className="button button-primary"
              onClick={() => openModal({ type: 'product' })}
            >
              {t('menuAddProduct')}
            </button>
          </div>
        </div>
      )}
    </>
  );
}

export default MenuPage;
