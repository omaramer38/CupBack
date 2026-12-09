import { useMemo, useState } from 'react';
import { exportOffersToCSV, exportOffersToExcel } from '../../utils/exporters.js';
import { PageHeading } from '../common/DashboardPrimitives.jsx';

function OffersPage({
  offers = [],
  loyaltyPrograms = [],
  customers = [],
  cafeName = 'كافيهك',
  branchName = '',
  onToggleStatus,
  onDuplicate,
  onDelete,
  onPushToSegment,
  onToggleLoyalty,
  onSetPrimaryLoyalty,
  onDeleteLoyalty,
  openModal,
  notify,
  lang = 'ar',
  t,
}) {
  const [viewMode, setViewMode] = useState('promos'); // 'promos' | 'loyalty'
  const [statusFilter, setStatusFilter] = useState('all');
  const [segmentFilter, setSegmentFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [sortBy, setSortBy] = useState('popular');
  const [copiedId, setCopiedId] = useState('');
  const [openMenuId, setOpenMenuId] = useState('');

  // Loyalty interactive cycle simulator state (Order 1..N -> Available -> Order N+1 Redeemed -> Reset)
  const [loyFilter, setLoyFilter] = useState('all');
  const primaryProgram = loyaltyPrograms.find((p) => p.isPrimary) || loyaltyPrograms[0] || {
    id: 'loy-1',
    title: 'كارت الأكواب',
    titleEn: 'Cup Stamp Card',
    requiredOrders: 6,
    rewardType: 'free_item',
    minSpend: 45,
    activeMembers: 0,
    unlockedAvailable: 0,
    redeemedCount: 0,
    retentionRate: 85,
  };
  const cycleLength = Math.max(2, Number(primaryProgram.requiredOrders) || 6);
  const [simProgress, setSimProgress] = useState(Math.max(1, cycleLength - 1));
  const [simLastEvent, setSimLastEvent] = useState('');
  const clampedProgress = Math.min(simProgress, cycleLength);
  const isRewardUnlocked = clampedProgress >= cycleLength;

  const fmtNum = (n) => new Intl.NumberFormat(lang === 'ar' ? 'ar-EG' : 'en-US').format(n);

  const countAudience = (segKey) => {
    if (!segKey || segKey === 'all') return customers.length;
    if (segKey === 'no_orders') return customers.filter((c) => (c.orders || 0) === 0 || c.segmentKey === 'no_orders').length;
    if (segKey === 'new') return customers.filter((c) => c.segmentKey === 'new' || ((c.orders || 0) > 0 && (c.orders || 0) <= 3)).length;
    return customers.filter((c) => c.segmentKey === segKey).length;
  };

  // Normalize server & local offer objects so status, valueLabel, and stats never show 0/2 bugs
  const normalizedOffers = useMemo(() => offers.map((o) => {
    const status = o.status || (o.isActive === false ? 'paused' : 'active');
    const valNum = Number(o.valueNum ?? o.discountValue ?? 0);
    const offerType = o.offerType || (o.discountType === 'freeItem' ? 'free_drink' : o.discountType === 'fixed' ? 'fixed' : 'percent');
    const valueLabel = o.valueLabel || (offerType === 'free_drink' ? 'مكافأة ولاء · مجاني' : offerType === 'fixed' ? `خصم ${valNum} ج.م` : `خصم ${valNum}٪`);
    const valueLabelEn = o.valueLabelEn || (offerType === 'free_drink' ? 'Loyalty · Free Drink' : offerType === 'fixed' ? `${valNum} EGP OFF` : `${valNum}% OFF`);
    const detail = o.detail || o.description || o.desc || '';
    const detailEn = o.detailEn || o.descriptionEn || detail;
    const segmentKey = o.segmentKey || (o.targetAudience === 'newCustomersOnly' ? 'new' : (o.targetAudience === 'vipCustomers' || o.targetAudience === 'loyalOnly') ? 'vip' : o.targetAudience === 'at_risk' ? 'at_risk' : 'all');
    return {
      ...o,
      status,
      isActive: status === 'active',
      offerType,
      valueNum: valNum,
      valueLabel,
      valueLabelEn,
      detail,
      detailEn,
      segmentKey,
      uses: Number(o.uses || 0),
      revenue: Number(o.revenue || 0),
      savings: Number(o.savings || 0),
    };
  }), [offers]);

  // Live KPI metrics
  const activeCount = normalizedOffers.filter((o) => o.status === 'active').length;
  const pausedCount = normalizedOffers.filter((o) => o.status === 'paused').length;
  const draftCount = normalizedOffers.filter((o) => o.status === 'draft').length;
  const totalUses = normalizedOffers.reduce((sum, o) => sum + o.uses, 0);
  const totalRevenue = normalizedOffers.reduce((sum, o) => sum + o.revenue, 0);
  const totalSavings = normalizedOffers.reduce((sum, o) => sum + o.savings, 0);
  const avgOfferOrder = totalUses > 0 ? Math.round(totalRevenue / totalUses) : 0;

  const statusTabs = [
    { id: 'all', icon: '🏷️', label: t('offersFilterAll'), count: normalizedOffers.length },
    { id: 'active', icon: '🟢', label: t('offersFilterActive'), count: activeCount },
    { id: 'paused', icon: '⏸️', label: t('offersFilterPaused'), count: pausedCount },
    { id: 'draft', icon: '📝', label: t('offersFilterDraft'), count: draftCount },
  ];

  const filteredOffers = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = normalizedOffers.filter((o) => {
      if (statusFilter !== 'all' && o.status !== statusFilter) return false;
      if (segmentFilter !== 'all' && o.segmentKey !== segmentFilter) return false;
      if (!q) return true;
      const haystack = `${o.title} ${o.titleEn || ''} ${o.detail} ${o.detailEn || ''} ${o.code || ''} ${o.tag || ''} ${o.tagEn || ''}`.toLowerCase();
      return haystack.includes(q);
    });

    return [...list].sort((a, b) => {
      if (sortBy === 'popular') return (b.uses || 0) - (a.uses || 0);
      if (sortBy === 'revenue') return (b.revenue || 0) - (a.revenue || 0);
      if (sortBy === 'ending') {
        const da = a.validUntil || '9999-12-31';
        const db = b.validUntil || '9999-12-31';
        return da.localeCompare(db);
      }
      return String(b.id).localeCompare(String(a.id));
    });
  }, [normalizedOffers, statusFilter, segmentFilter, search, sortBy]);

  const handleCopyCode = (offer) => {
    if (!offer.code) return;
    try {
      navigator.clipboard?.writeText(offer.code);
    } catch {
      // Clipboard API may be unavailable in restricted contexts
    }
    setCopiedId(offer.id);
    window.setTimeout(() => setCopiedId((curr) => (curr === offer.id ? '' : curr)), 1800);
    notify(lang === 'ar' ? `تم نسخ كود الخصم (${offer.code}) ✓` : `Copied promo code (${offer.code}) ✓`);
  };

  const policyBadge = (policy) => {
    if (policy === 'exclude_existing') {
      return {
        label: lang === 'ar' ? '⛔ حماية الميزانية' : '⛔ Budget Shield',
        cls: 'shield',
      };
    }
    if (policy === 'override') {
      return {
        label: lang === 'ar' ? '🔄 استبدال مباشر' : '🔄 Force Override',
        cls: 'override',
      };
    }
    return {
      label: lang === 'ar' ? '🛡️ الأقوى فقط' : '🛡️ Best Offer Wins',
      cls: 'best',
    };
  };

  const artMeta = (offerType) => {
    if (offerType === 'free_drink') return { icon: '☕', cls: 'violet' };
    if (offerType === 'fixed') return { icon: 'ج.م', cls: 'emerald' };
    if (offerType === 'bundle') return { icon: '🥐', cls: 'amber' };
    return { icon: '％', cls: 'caramel' };
  };

  return (
    <>
      <PageHeading
        eyebrow={t('offersEyebrow')}
        title={t('offersMainTitle')}
        description={t('offersMainDesc')}
      >
        {viewMode === 'promos' ? (
          <>
            <button
              type="button"
              className="button button-secondary"
              onClick={() => openModal({ type: 'profit_guide' })}
            >
              📖 {lang === 'ar' ? 'دليل حماية الأرباح' : 'Profit Guide'}
            </button>
            <div className="header-export-actions">
              <button
                type="button"
                className="export-pill-btn excel-btn"
                onClick={() => {
                  exportOffersToExcel(filteredOffers, {
                    cafeName,
                    branchName,
                    lang,
                    filterLabel: statusTabs.find((s) => s.id === statusFilter)?.label || t('offersFilterAll'),
                  });
                  notify(lang === 'ar' ? 'تم تنزيل تقرير العروض Excel بنجاح 📊' : 'Offers Excel report downloaded 📊');
                }}
              >
                📊 {lang === 'ar' ? 'Excel العروض' : 'Offers Excel'}
              </button>
              <button
                type="button"
                className="export-pill-btn"
                onClick={() => {
                  exportOffersToCSV(filteredOffers, { lang });
                  notify(lang === 'ar' ? 'تم تنزيل ملف CSV العروض بنجاح 📄' : 'Offers CSV downloaded 📄');
                }}
              >
                📄 CSV
              </button>
            </div>
            <button
              className="button button-secondary"
              onClick={() => openModal({ type: 'discount', customers })}
            >
              {t('offersTargetedBtn')}
            </button>
            <button
              className="button button-primary"
              onClick={() => openModal({ type: 'offer' })}
            >
              {t('offersCreateBtn')}
            </button>
          </>
        ) : (
          <>
            <button
              className="button button-secondary"
              onClick={() => openModal({ type: 'loyalty_preview', program: primaryProgram })}
            >
              {t('loySimBtn')}
            </button>
            <button
              className="button button-primary"
              onClick={() => openModal({ type: 'loyalty' })}
            >
              {t('loyCreateBtn')}
            </button>
          </>
        )}
      </PageHeading>

      {/* Unified Offers + Loyalty Hub Mode Switcher */}
      <div className="offers-hub-switcher" role="tablist" aria-label={t('offersMainTitle')}>
        <button
          type="button"
          role="tab"
          aria-selected={viewMode === 'promos'}
          className={`hub-tab-btn ${viewMode === 'promos' ? 'active' : ''}`}
          onClick={() => setViewMode('promos')}
        >
          <span className="hub-tab-icon">🎟️</span>
          <span>{t('tabPromos')}</span>
          <span className="hub-tab-badge">{fmtNum(normalizedOffers.length)}</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={viewMode === 'loyalty'}
          className={`hub-tab-btn ${viewMode === 'loyalty' ? 'active' : ''}`}
          onClick={() => setViewMode('loyalty')}
        >
          <span className="hub-tab-icon">🏆</span>
          <span>{t('tabLoyalty')}</span>
          <span className="hub-tab-badge">{fmtNum(loyaltyPrograms.length)}</span>
        </button>
      </div>

      {viewMode === 'promos' && (
        <>
          {/* 4 Live KPI Cards */}
          <div className="stats-grid customer-stats-grid">
        <div className="stat-card stat-card-rich">
          <div className="stat-card-header">
            <span className="stat-icon-wrap" style={{ background: 'rgba(67, 131, 106, 0.14)', color: '#2e7d32' }}>🏷️</span>
            <span className="stat-tag success-tag">
              {normalizedOffers.length > 0 ? Math.round((activeCount / normalizedOffers.length) * 100) : 0}% {lang === 'ar' ? 'نشطة' : 'live'}
            </span>
          </div>
          <div className="stat-card-title">{t('offersKpiActive')}</div>
          <div className="stat-card-val-row">
            <span className="stat-main-number">{fmtNum(activeCount)}</span>
            <span className="stat-unit">/ {fmtNum(normalizedOffers.length)} {lang === 'ar' ? 'عروض' : 'total'}</span>
          </div>
          <div className="stat-sub-info">
            <span>{t('offersKpiActiveSub')}</span>
          </div>
        </div>

        <div className="stat-card stat-card-rich">
          <div className="stat-card-header">
            <span className="stat-icon-wrap" style={{ background: 'rgba(185, 109, 60, 0.14)', color: '#b96d3c' }}>🎟️</span>
            <span className="stat-tag fire-tag">
              {lang === 'ar' ? `${fmtNum(avgOfferOrder)} ج.م متوسط السلة` : `${fmtNum(avgOfferOrder)} EGP avg`}
            </span>
          </div>
          <div className="stat-card-title">{t('offersKpiUses')}</div>
          <div className="stat-card-val-row">
            <span className="stat-main-number">{fmtNum(totalUses)}</span>
            <span className="stat-unit">{lang === 'ar' ? 'استخدام' : 'redemptions'}</span>
          </div>
          <div className="stat-sub-info">
            <span>{t('offersKpiUsesSub')}</span>
          </div>
        </div>

        <div className="stat-card stat-card-rich">
          <div className="stat-card-header">
            <span className="stat-icon-wrap" style={{ background: 'rgba(30, 64, 175, 0.12)', color: '#1d4ed8' }}>💰</span>
            <span className="stat-tag success-tag">↑ ROI {totalSavings > 0 ? `${(totalRevenue / totalSavings).toFixed(1)}x` : '—'}</span>
          </div>
          <div className="stat-card-title">{t('offersKpiSales')}</div>
          <div className="stat-card-val-row">
            <span className="stat-main-number text-success">{fmtNum(totalRevenue)}</span>
            <span className="stat-unit">{t('currency')}</span>
          </div>
          <div className="stat-sub-info">
            <span>{t('offersKpiSalesSub')}</span>
          </div>
        </div>

        <div className="stat-card stat-card-rich">
          <div className="stat-card-header">
            <span className="stat-icon-wrap" style={{ background: 'rgba(124, 58, 237, 0.12)', color: '#7c3aed' }}>🛡️</span>
            <span className="stat-tag" style={{ background: '#f3e8ff', color: '#6b21a8' }}>
              {lang === 'ar' ? 'منع التراكم مفعل' : 'Anti-Stacking ON'}
            </span>
          </div>
          <div className="stat-card-title">{t('offersKpiSavings')}</div>
          <div className="stat-card-val-row">
            <span className="stat-main-number">{fmtNum(totalSavings)}</span>
            <span className="stat-unit">{t('currency')}</span>
          </div>
          <div className="stat-sub-info">
            <span>{t('offersKpiSavingsSub')}</span>
          </div>
        </div>
      </div>

      {/* Status Filter Ribbon */}
      <div className="menu-categories-ribbon">
        {statusTabs.map((tab) => (
          <button
            key={tab.id}
            className={`cat-pill-btn ${statusFilter === tab.id ? 'active' : ''}`}
            onClick={() => setStatusFilter(tab.id)}
          >
            <span className="cat-icon">{tab.icon}</span>
            <span className="cat-label">{tab.label}</span>
            <span className="cat-count-badge">{fmtNum(tab.count)}</span>
          </button>
        ))}
      </div>

      {/* Search & Sort Toolbar */}
      <div className="menu-toolbar-pro">
        <div className="menu-search-wrap">
          <span className="search-icon">⌕</span>
          <input
            type="text"
            className="menu-search-input"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={t('offersSearchPlaceholder')}
          />
          {search && (
            <button className="clear-search-btn" onClick={() => setSearch('')}>✕</button>
          )}
        </div>

        <div className="menu-toolbar-controls">
          <div className="sort-selector-wrap">
            <label className="sort-label">🎯 {lang === 'ar' ? 'الشريحة:' : 'Segment:'}</label>
            <select
              className="menu-select-box"
              value={segmentFilter}
              onChange={(e) => setSegmentFilter(e.target.value)}
            >
              <option value="all">{lang === 'ar' ? 'كل الشرائح' : 'All Segments'}</option>
              <option value="new">{lang === 'ar' ? 'عملاء جدد' : 'New Customers'}</option>
              <option value="vip">{lang === 'ar' ? 'عملاء VIP' : 'VIP Regulars'}</option>
              <option value="returning">{lang === 'ar' ? 'عملاء عائدون' : 'Returning'}</option>
              <option value="at_risk">{lang === 'ar' ? 'عملاء غائبون' : 'Dormant'}</option>
            </select>
          </div>

          <div className="sort-selector-wrap">
            <label className="sort-label">⇅ {lang === 'ar' ? 'ترتيب:' : 'Sort:'}</label>
            <select
              className="menu-select-box"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value)}
            >
              <option value="popular">{t('offersSortPopular')}</option>
              <option value="revenue">{t('offersSortRevenue')}</option>
              <option value="ending">{t('offersSortEnding')}</option>
              <option value="newest">{t('offersSortNewest')}</option>
            </select>
          </div>

          <div className="items-counter-chip">
            <b>{fmtNum(filteredOffers.length)}</b> {lang === 'ar' ? 'عرض' : 'offers'}
          </div>
        </div>
      </div>

      {/* Offers Cards List */}
      {filteredOffers.length > 0 ? (
        <div className="offers-list-pro">
          {filteredOffers.map((offer) => {
            const art = artMeta(offer.offerType);
            const pol = policyBadge(offer.conflictPolicy);
            const audienceCount = countAudience(offer.segmentKey);
            const usagePct = offer.maxUses ? Math.min(100, Math.round(((offer.uses || 0) / offer.maxUses) * 100)) : null;
            const isMenuOpen = openMenuId === offer.id;

            return (
              <article className={`offer-card-pro status-${offer.status}`} key={offer.id}>
                <div className={`offer-art-pro ${art.cls}`}>
                  <span>{art.icon}</span>
                  <small>{lang === 'ar' ? offer.valueLabel : (offer.valueLabelEn || offer.valueLabel)}</small>
                </div>

                <div className="offer-body-pro">
                  <div className="offer-topline-pro">
                    <div className="offer-badges-wrap">
                      <span className="segment-tag amber">
                        {lang === 'ar' ? offer.tag : (offer.tagEn || offer.tag)} ({fmtNum(audienceCount)})
                      </span>
                      <span className={`offer-policy-pill ${pol.cls}`}>{pol.label}</span>
                      <span className="offer-channel-pill">
                        📲 {lang === 'ar' ? (offer.channel || 'تطبيق + QR') : (offer.channelEn || 'App + QR')}
                      </span>
                    </div>

                    <span className={`status-pill ${offer.status === 'active' ? 'completed' : offer.status === 'paused' ? 'preparing' : 'new'}`}>
                      <i />
                      {offer.status === 'active'
                        ? (lang === 'ar' ? 'نشط' : 'Active')
                        : offer.status === 'paused'
                        ? (lang === 'ar' ? 'موقوف مؤقتاً' : 'Paused')
                        : (lang === 'ar' ? 'مسودة' : 'Draft')}
                    </span>
                  </div>

                  <div className="offer-title-row">
                    <div>
                      <h3>{lang === 'ar' ? offer.title : (offer.titleEn || offer.title)}</h3>
                      <p>{lang === 'ar' ? offer.detail : (offer.detailEn || offer.detail)}</p>
                    </div>

                    {offer.code && (
                      <button
                        type="button"
                        className={`offer-code-pill ${copiedId === offer.id ? 'copied' : ''}`}
                        onClick={() => handleCopyCode(offer)}
                        title={t('offersCopyCode')}
                      >
                        <span className="code-text">{offer.code}</span>
                        <span className="code-copy-icon">{copiedId === offer.id ? '✓' : '⧉'}</span>
                      </button>
                    )}
                  </div>

                  {/* Rules & Conditions Strip */}
                  <div className="offer-rules-row">
                    <span className="offer-rule-chip">
                      🛒 {offer.minOrder > 0
                        ? (lang === 'ar' ? `حد أدنى ${fmtNum(offer.minOrder)} ج.م` : `Min ${fmtNum(offer.minOrder)} EGP`)
                        : (lang === 'ar' ? 'بدون حد أدنى' : 'No min spend')}
                    </span>
                    {offer.maxCap > 0 && (
                      <span className="offer-rule-chip">
                        ⚖️ {lang === 'ar' ? `سقف أقصى ${fmtNum(offer.maxCap)} ج.م` : `Cap ${fmtNum(offer.maxCap)} EGP`}
                      </span>
                    )}
                    <span className="offer-rule-chip">
                      👤 {lang === 'ar' ? `${fmtNum(offer.maxPerUser || 1)} مرة/عميل` : `${fmtNum(offer.maxPerUser || 1)}x/patron`}
                    </span>
                    <span className="offer-rule-chip">
                      ◷ {lang === 'ar' ? offer.endsLabel : (offer.endsLabelEn || offer.endsLabel)}
                    </span>
                  </div>

                  {/* Usage Progress & Revenue Strip */}
                  <div className="offer-metrics-strip">
                    <div className="offer-progress-block">
                      <div className="offer-progress-labels">
                        <span>
                          🎟️ {fmtNum(offer.uses || 0)} / {offer.maxUses ? fmtNum(offer.maxUses) : (lang === 'ar' ? 'غير محدود' : 'Unlimited')} {lang === 'ar' ? 'استخدام' : 'uses'}
                        </span>
                        {usagePct !== null && <b>{usagePct}%</b>}
                      </div>
                      <div className="menu-progress-track">
                        <div
                          className="menu-progress-bar"
                          style={{
                            width: `${usagePct !== null ? Math.max(4, usagePct) : 35}%`,
                            background: offer.status === 'active'
                              ? 'linear-gradient(90deg, #43836a 0%, #6cb38e 100%)'
                              : 'linear-gradient(90deg, #b96d3c 0%, #d89b6e 100%)',
                          }}
                        />
                      </div>
                    </div>

                    <div className="offer-financial-mini">
                      <div>
                        <small>{lang === 'ar' ? 'المبيعات' : 'Sales'}</small>
                        <strong>{fmtNum(offer.revenue || 0)} {t('currency')}</strong>
                      </div>
                      <div>
                        <small>{lang === 'ar' ? 'توفير العملاء' : 'Saved'}</small>
                        <strong className="saved-val">{fmtNum(offer.savings || 0)} {t('currency')}</strong>
                      </div>
                    </div>
                  </div>
                </div>

                <div className="offer-actions-pro">
                  <div className="offer-actions-top">
                    <button
                      type="button"
                      className="button button-secondary offer-sim-btn"
                      onClick={() => openModal({ type: 'offer_preview', offer })}
                    >
                      {t('offersPreviewBtn')}
                    </button>

                    <div className="offer-menu-wrap">
                      <button
                        type="button"
                        className="dots"
                        aria-label="More actions"
                        onClick={() => setOpenMenuId(isMenuOpen ? '' : offer.id)}
                      >
                        ···
                      </button>
                      {isMenuOpen && (
                        <div className="offer-dropdown-menu" onMouseLeave={() => setOpenMenuId('')}>
                          <button
                            type="button"
                            onClick={() => {
                              setOpenMenuId('');
                              onPushToSegment(offer);
                            }}
                          >
                            {t('offersPushSegmentBtn')}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setOpenMenuId('');
                              openModal({ type: 'offer_preview', offer });
                            }}
                          >
                            {t('offersPreviewBtn')}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setOpenMenuId('');
                              onDuplicate(offer);
                            }}
                          >
                            {t('offersDuplicateBtn')}
                          </button>
                          <button
                            type="button"
                            className="danger"
                            onClick={() => {
                              setOpenMenuId('');
                              onDelete(offer.id);
                            }}
                          >
                            {t('offersDeleteBtn')}
                          </button>
                        </div>
                      )}
                    </div>
                  </div>

                  <button
                    type="button"
                    className={`table-action ${offer.status === 'active' ? 'reject-action' : ''}`}
                    onClick={() => onToggleStatus(offer.id)}
                  >
                    {offer.status === 'active'
                      ? t('offersPauseBtn')
                      : offer.status === 'draft'
                      ? t('offersPublishBtn')
                      : t('offersActivateBtn')}
                  </button>

                  <button
                    type="button"
                    className="table-action"
                    onClick={() => openModal({ type: 'offer', offer })}
                  >
                    {offer.status === 'draft' ? t('offersCompleteSetupBtn') : t('offersEditBtn')}
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      ) : (
        <div className="empty-state-pro">
          <div className="empty-state-icon">🏷️</div>
          <h3>{lang === 'ar' ? 'لا توجد عروض مطابقة للتصفية' : 'No matching offers found'}</h3>
          <p>{lang === 'ar' ? 'جرّب تغيير حالة العرض أو البحث بكلمة أخرى أو إنشاء عرض جديد.' : 'Try changing filters, searching a different keyword, or creating a new offer.'}</p>
          <div className="empty-state-actions">
            <button
              className="button button-secondary"
              onClick={() => {
                setStatusFilter('all');
                setSegmentFilter('all');
                setSearch('');
              }}
            >
              ↻ {lang === 'ar' ? 'عرض جميع العروض' : 'Reset Filters'}
            </button>
            <button
              className="button button-primary"
              onClick={() => openModal({ type: 'offer' })}
            >
              {t('offersCreateBtn')}
            </button>
          </div>
        </div>
      )}
        </>
      )}

      {viewMode === 'loyalty' && (() => {
        const activeProgs = loyaltyPrograms.filter((p) => p.status === 'active').length;
        const pausedProgs = loyaltyPrograms.filter((p) => p.status === 'paused').length;
        const totalMembers = loyaltyPrograms.reduce((s, p) => s + (Number(p.activeMembers) || 0), 0);
        const totalAvailable = loyaltyPrograms.reduce((s, p) => s + (Number(p.unlockedAvailable) || 0), 0);
        const totalRedeemed = loyaltyPrograms.reduce((s, p) => s + (Number(p.redeemedCount) || 0), 0);

        const filteredProgs = loyaltyPrograms.filter((p) => {
          if (loyFilter === 'active') return p.status === 'active';
          if (loyFilter === 'paused') return p.status === 'paused';
          return true;
        });

        const rewardBadgeText = (prog) => {
          if (prog.rewardType === 'free_item') return lang === 'ar' ? 'مشروب / صنف مجاني ☕' : 'Free Item ☕';
          if (prog.rewardType === 'free_order') return lang === 'ar' ? 'طلب مجاني 100% 🎁' : '100% Free Order 🎁';
          if (prog.rewardType === 'fixed') return lang === 'ar' ? `خصم ${fmtNum(prog.rewardValue)} ج.م` : `${fmtNum(prog.rewardValue)} EGP OFF`;
          return lang === 'ar' ? `خصم ${fmtNum(prog.rewardValue)}٪` : `${fmtNum(prog.rewardValue)}% OFF`;
        };

        const scopeLabelText = (prog) => {
          if (prog.scope === 'specificCategory') {
            return lang === 'ar' ? `قسم: ${prog.targetCategory || 'مشروبات'}` : `Category: ${prog.targetCategory || 'Beverages'}`;
          }
          if (prog.scope === 'specificProduct') {
            return lang === 'ar' ? `صنف: ${prog.targetProduct || 'صنف محدد'}` : `Item: ${prog.targetProduct || 'Specific Item'}`;
          }
          return lang === 'ar' ? 'كل أصناف المنيو' : 'Entire Cafe Menu';
        };

        return (
          <>
            {/* 4 Live Loyalty KPI Cards */}
            <div className="stats-grid customer-stats-grid">
              <div className="stat-card stat-card-rich">
                <div className="stat-card-header">
                  <span className="stat-icon-wrap" style={{ background: 'rgba(185, 109, 60, 0.14)', color: '#b96d3c' }}>🏆</span>
                  <span className="stat-tag success-tag">{lang === 'ar' ? 'متعددة بالتوازي' : 'Concurrent'}</span>
                </div>
                <div className="stat-card-title">{t('loyKpiPrograms')}</div>
                <div className="stat-card-val-row">
                  <span className="stat-main-number">{fmtNum(activeProgs)}</span>
                  <span className="stat-unit">/ {fmtNum(loyaltyPrograms.length)} {lang === 'ar' ? 'برامج' : 'programs'}</span>
                </div>
                <div className="stat-sub-info">
                  <span>{t('loyKpiProgramsSub')}</span>
                </div>
              </div>

              <div className="stat-card stat-card-rich">
                <div className="stat-card-header">
                  <span className="stat-icon-wrap" style={{ background: 'rgba(30, 64, 175, 0.12)', color: '#1d4ed8' }}>👥</span>
                  <span className="stat-tag" style={{ background: '#eff6ff', color: '#1e40af' }}>
                    {fmtNum(primaryProgram.retentionRate ?? 0)}% {lang === 'ar' ? 'عودة' : 'retention'}
                  </span>
                </div>
                <div className="stat-card-title">{t('loyKpiMembers')}</div>
                <div className="stat-card-val-row">
                  <span className="stat-main-number">{fmtNum(totalMembers)}</span>
                  <span className="stat-unit">{lang === 'ar' ? 'مشترك' : 'patrons'}</span>
                </div>
                <div className="stat-sub-info">
                  <span>{t('loyKpiMembersSub')}</span>
                </div>
              </div>

              <div className="stat-card stat-card-rich">
                <div className="stat-card-header">
                  <span className="stat-icon-wrap" style={{ background: 'rgba(217, 119, 6, 0.14)', color: '#d97706' }}>🎁</span>
                  <span className="stat-tag fire-tag">status: available</span>
                </div>
                <div className="stat-card-title">{t('loyKpiAvailable')}</div>
                <div className="stat-card-val-row">
                  <span className="stat-main-number">{fmtNum(totalAvailable)}</span>
                  <span className="stat-unit">{lang === 'ar' ? 'مكافأة' : 'ready'}</span>
                </div>
                <div className="stat-sub-info">
                  <span>{t('loyKpiAvailableSub')}</span>
                </div>
              </div>

              <div className="stat-card stat-card-rich">
                <div className="stat-card-header">
                  <span className="stat-icon-wrap" style={{ background: 'rgba(67, 131, 106, 0.14)', color: '#2e7d32' }}>✓</span>
                  <span className="stat-tag success-tag">status: consumed</span>
                </div>
                <div className="stat-card-title">{t('loyKpiRedeemed')}</div>
                <div className="stat-card-val-row">
                  <span className="stat-main-number text-success">{fmtNum(totalRedeemed)}</span>
                  <span className="stat-unit">{lang === 'ar' ? 'استبدال' : 'redeemed'}</span>
                </div>
                <div className="stat-sub-info">
                  <span>{t('loyKpiRedeemedSub')}</span>
                </div>
              </div>
            </div>

            {/* Interactive Primary Loyalty Hero & N -> N+1 Cycle Simulator */}
            <div className="loyalty-hero-pro">
              <div className="loyalty-hero-info">
                <div className="loyalty-hero-kicker">
                  <span className="hero-primary-pill">⭐ {lang === 'ar' ? 'البرنامج الأساسي في التطبيق' : 'Primary Customer Card'}</span>
                  <span className="hero-cycle-pill">
                    {lang === 'ar' ? `طول الدورة: N = ${fmtNum(cycleLength)} طلبات مكتملة` : `Cycle Length: N = ${fmtNum(cycleLength)} Completed Orders`}
                  </span>
                </div>
                <h2>{lang === 'ar' ? primaryProgram.title : (primaryProgram.titleEn || primaryProgram.title)}</h2>
                <p>{lang === 'ar' ? primaryProgram.description : (primaryProgram.descriptionEn || primaryProgram.description)}</p>

                <div className="loyalty-numbers">
                  <div>
                    <strong>{fmtNum(primaryProgram.activeMembers || 0)}</strong>
                    <span>{lang === 'ar' ? 'مشترك نشط' : 'Active Members'}</span>
                  </div>
                  <div>
                    <strong>{fmtNum(primaryProgram.unlockedAvailable || 0)}</strong>
                    <span>{lang === 'ar' ? 'مكافآت مفتوحة الآن' : 'Unlocked Now'}</span>
                  </div>
                  <div>
                    <strong>{fmtNum(primaryProgram.redeemedCount || 0)}</strong>
                    <span>{lang === 'ar' ? 'مكافأة مستبدلة' : 'Redeemed'}</span>
                  </div>
                  <div>
                    <strong>{fmtNum(primaryProgram.retentionRate || 89)}%</strong>
                    <span>{lang === 'ar' ? 'نسبة العودة' : 'Retention Rate'}</span>
                  </div>
                </div>

                {/* Live Cycle Tester Controls */}
                <div className="loyalty-sim-controls">
                  <button
                    type="button"
                    className="loy-sim-btn primary"
                    disabled={isRewardUnlocked}
                    onClick={() => {
                      const next = Math.min(cycleLength, clampedProgress + 1);
                      setSimProgress(next);
                      setSimLastEvent(
                        next >= cycleLength
                          ? (lang === 'ar'
                              ? `🎉 اكتملت الدورة (${next}/${cycleLength})! تم فتح المكافأة في حالة available للاستخدام في الطلب #${cycleLength + 1}.`
                              : `🎉 Cycle complete (${next}/${cycleLength})! Reward unlocked as available for Order #${cycleLength + 1}.`)
                          : (lang === 'ar'
                              ? `✓ تم احتساب طلب مكتمل (${next}/${cycleLength}).`
                              : `✓ Completed order counted (${next}/${cycleLength}).`)
                      );
                    }}
                  >
                    ＋ {lang === 'ar' ? 'محاكاة طلب مكتمل' : 'Simulate Completed Order'}
                  </button>

                  <button
                    type="button"
                    className="loy-sim-btn redeem"
                    disabled={!isRewardUnlocked}
                    onClick={() => {
                      setSimProgress(0);
                      setSimLastEvent(
                        lang === 'ar'
                          ? `🎁 تم استبدال المكافأة في الطلب #${cycleLength + 1} (consumed) وتصفير العداد إلى 0/${cycleLength} — والطلب #${cycleLength + 1} مستبعد من الدورة الجديدة!`
                          : `🎁 Redeemed on Order #${cycleLength + 1} (consumed) & reset to 0/${cycleLength} — Order #${cycleLength + 1} excluded from Cycle 2!`
                      );
                    }}
                  >
                    🎁 {lang === 'ar' ? `استبدال في الطلب #${cycleLength + 1}` : `Redeem on Order #${cycleLength + 1}`}
                  </button>

                  <button
                    type="button"
                    className="loy-sim-btn ghost"
                    onClick={() =>
                      setSimLastEvent(
                        lang === 'ar'
                          ? `⛔ الطلب المرفوض أو الملغي لا يغيّر العداد (${clampedProgress}/${cycleLength}).`
                          : `⛔ Rejected/cancelled orders never increment cycle (${clampedProgress}/${cycleLength}).`
                      )
                    }
                  >
                    ✕ {lang === 'ar' ? 'طلب مرفوض' : 'Rejected Order'}
                  </button>

                  <button
                    type="button"
                    className="loy-sim-btn ghost"
                    onClick={() => openModal({ type: 'loyalty_preview', program: primaryProgram })}
                  >
                    📱 {lang === 'ar' ? 'معاينة تطبيق العميل' : 'Customer App View'}
                  </button>
                </div>

                {simLastEvent && <div className="loyalty-sim-feedback">{simLastEvent}</div>}
              </div>

              {/* Dynamic N-Cup Stamp Card Visual */}
              <div className="stamp-visual-pro">
                <div className="stamp-card-head">
                  <span>☕ {lang === 'ar' ? 'كارت العميل المباشر' : 'Live Customer Card'}</span>
                  <b>{fmtNum(clampedProgress)} / {fmtNum(cycleLength)}</b>
                </div>
                <div
                  className="stamp-grid-dynamic"
                  style={{ gridTemplateColumns: `repeat(${cycleLength <= 6 ? cycleLength : Math.ceil(cycleLength / 2)}, 1fr)` }}
                >
                  {Array.from({ length: cycleLength }, (_, i) => {
                    const filled = i < clampedProgress;
                    return (
                      <span className={`stamp-cup ${filled ? 'stamped' : ''}`} key={i}>
                        {filled ? '✓' : fmtNum(i + 1)}
                      </span>
                    );
                  })}
                  <span className={`stamp-cup reward-slot ${isRewardUnlocked ? 'unlocked' : ''}`} title={rewardBadgeText(primaryProgram)}>
                    🎁
                  </span>
                </div>
                <small>
                  {isRewardUnlocked
                    ? (lang === 'ar' ? `جاهز للاستبدال في الطلب رقم #${cycleLength + 1}!` : `Unlocked! Redeemable on Order #${cycleLength + 1}`)
                    : (lang === 'ar'
                        ? `متبقي ${fmtNum(cycleLength - clampedProgress)} طلبات مكتملة لفتح المكافأة`
                        : `${fmtNum(cycleLength - clampedProgress)} more completed orders to unlock`)}
                </small>
              </div>
            </div>

            {/* Filter Ribbon for Programs */}
            <div className="menu-categories-ribbon">
              <button className={`cat-pill-btn ${loyFilter === 'all' ? 'active' : ''}`} onClick={() => setLoyFilter('all')}>
                <span className="cat-icon">🏆</span>
                <span className="cat-label">{lang === 'ar' ? 'كل البرامج' : 'All Programs'}</span>
                <span className="cat-count-badge">{fmtNum(loyaltyPrograms.length)}</span>
              </button>
              <button className={`cat-pill-btn ${loyFilter === 'active' ? 'active' : ''}`} onClick={() => setLoyFilter('active')}>
                <span className="cat-icon">🟢</span>
                <span className="cat-label">{lang === 'ar' ? 'نشط' : 'Active'}</span>
                <span className="cat-count-badge">{fmtNum(activeProgs)}</span>
              </button>
              <button className={`cat-pill-btn ${loyFilter === 'paused' ? 'active' : ''}`} onClick={() => setLoyFilter('paused')}>
                <span className="cat-icon">❄️</span>
                <span className="cat-label">{lang === 'ar' ? 'مجمد مؤقتاً' : 'Frozen / Paused'}</span>
                <span className="cat-count-badge">{fmtNum(pausedProgs)}</span>
              </button>
            </div>

            {/* Loyalty Programs Cards List */}
            <div className="offers-list-pro">
              {filteredProgs.map((prog) => {
                const isPaused = prog.status === 'paused';
                return (
                  <article className={`offer-card-pro ${isPaused ? 'status-paused' : ''}`} key={prog.id}>
                    <div className={`offer-art-pro ${prog.rewardType === 'free_item' || prog.rewardType === 'free_order' ? 'violet' : prog.rewardType === 'fixed' ? 'emerald' : 'caramel'}`}>
                      <span>{fmtNum(prog.requiredOrders)}×</span>
                      <small>{lang === 'ar' ? 'طلبات مكتملة' : 'Orders Cycle'}</small>
                    </div>

                    <div className="offer-body-pro">
                      <div className="offer-topline-pro">
                        <div className="offer-badges-wrap">
                          {prog.isPrimary && (
                            <span className="segment-tag amber">⭐ {lang === 'ar' ? 'الأساسي' : 'Primary Card'}</span>
                          )}
                          <span className="offer-policy-pill best">{rewardBadgeText(prog)}</span>
                          <span className="offer-channel-pill">🎯 {scopeLabelText(prog)}</span>
                        </div>

                        <span className={`status-pill ${prog.status === 'active' ? 'completed' : 'preparing'}`}>
                          <i />
                          {prog.status === 'active'
                            ? (lang === 'ar' ? 'نشط' : 'Active')
                            : (lang === 'ar' ? 'مجمد مؤقتاً' : 'Frozen (Paused)')}
                        </span>
                      </div>

                      <div className="offer-title-row">
                        <div>
                          <h3>{lang === 'ar' ? prog.title : (prog.titleEn || prog.title)}</h3>
                          <p>{lang === 'ar' ? prog.description : (prog.descriptionEn || prog.description)}</p>
                        </div>
                      </div>

                      <div className="offer-rules-row">
                        <span className="offer-rule-chip">
                          🔄 {lang === 'ar' ? `الفتح عند ${fmtNum(prog.requiredOrders)} طلبات · الاستبدال في الطلب #${fmtNum(prog.requiredOrders + 1)}` : `Unlock at ${prog.requiredOrders} · Redeem Order #${prog.requiredOrders + 1}`}
                        </span>
                        <span className="offer-rule-chip">
                          🛒 {prog.minSpend > 0
                            ? (lang === 'ar' ? `حد أدنى ${fmtNum(prog.minSpend)} ج.م` : `Min ${fmtNum(prog.minSpend)} EGP`)
                            : (lang === 'ar' ? 'بدون حد أدنى' : 'No min spend')}
                        </span>
                        {prog.maxRewardCap > 0 && (
                          <span className="offer-rule-chip">
                            ⚖️ {lang === 'ar' ? `سقف ${fmtNum(prog.maxRewardCap)} ج.م` : `Cap ${fmtNum(prog.maxRewardCap)} EGP`}
                          </span>
                        )}
                        {isPaused && (
                          <span className="offer-rule-chip frozen-chip">
                            ❄️ {lang === 'ar' ? 'تجميد التقدم — المكافآت المفتوحة ما زالت صالحة' : 'Progress frozen — unlocked rewards still valid'}
                          </span>
                        )}
                      </div>

                      <div className="offer-metrics-strip">
                        <div className="offer-financial-mini" style={{ width: '100%', justifyContent: 'space-between' }}>
                          <div style={{ textAlign: 'start' }}>
                            <small>{lang === 'ar' ? 'مشتركون بالدورة' : 'In Cycle'}</small>
                            <strong>{fmtNum(prog.activeMembers || 0)}</strong>
                          </div>
                          <div>
                            <small>{lang === 'ar' ? 'مفتوحة (available)' : 'Available'}</small>
                            <strong>{fmtNum(prog.unlockedAvailable || 0)}</strong>
                          </div>
                          <div>
                            <small>{lang === 'ar' ? 'مستبدلة (consumed)' : 'Consumed'}</small>
                            <strong className="saved-val">{fmtNum(prog.redeemedCount || 0)}</strong>
                          </div>
                          <div>
                            <small>{lang === 'ar' ? 'الاحتفاظ' : 'Retention'}</small>
                            <strong>{fmtNum(prog.retentionRate || 85)}%</strong>
                          </div>
                        </div>
                      </div>
                    </div>

                    <div className="offer-actions-pro">
                      <button
                        type="button"
                        className="button button-secondary offer-sim-btn"
                        onClick={() => openModal({ type: 'loyalty_preview', program: prog })}
                      >
                        📱 {lang === 'ar' ? 'معاينة العميل' : 'Preview Card'}
                      </button>

                      {!prog.isPrimary && (
                        <button
                          type="button"
                          className="table-action"
                          onClick={() => onSetPrimaryLoyalty(prog.id)}
                        >
                          ⭐ {lang === 'ar' ? 'تعيين كأساسي' : 'Set Primary'}
                        </button>
                      )}

                      <button
                        type="button"
                        className={`table-action ${prog.status === 'active' ? 'reject-action' : ''}`}
                        onClick={() => onToggleLoyalty(prog.id)}
                      >
                        {prog.status === 'active'
                          ? (lang === 'ar' ? 'تجميد مؤقت' : 'Freeze / Pause')
                          : (lang === 'ar' ? 'استئناف البرنامج' : 'Resume Program')}
                      </button>

                      <button
                        type="button"
                        className="table-action"
                        onClick={() => openModal({ type: 'loyalty', program: prog })}
                      >
                        ✎ {lang === 'ar' ? 'تعديل البرنامج' : 'Edit Program'}
                      </button>

                      {!prog.isPrimary && (
                        <button
                          type="button"
                          className="table-action reject-action"
                          onClick={() => onDeleteLoyalty(prog.id)}
                        >
                          🗑 {lang === 'ar' ? 'حذف' : 'Delete'}
                        </button>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          </>
        );
      })()}
    </>
  );
}

export default OffersPage;
