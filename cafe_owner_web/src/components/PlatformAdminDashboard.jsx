import { useState, useEffect, useMemo, useRef, lazy, Suspense, Component } from 'react';
import MetricInfoTip from './common/MetricInfoTip.jsx';
import { compressImageFile } from '../utils/imageCompression.js';

class TabErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null };
  }
  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }
  componentDidUpdate(prevProps) {
    if (prevProps.resetKey !== this.props.resetKey && this.state.hasError) {
      this.setState({ hasError: false, error: null });
    }
  }
  render() {
    if (this.state.hasError) {
      return (
        <div style={{ padding: 28, background: '#fef2f2', border: '1px solid #fecaca', borderRadius: 14, color: '#991b1b', textAlign: 'center' }}>
          <div style={{ fontSize: 16, fontWeight: 800, marginBottom: 6 }}>⚠️ حدث خطأ أثناء عرض هذا القسم</div>
          <div style={{ fontSize: 12.5, fontFamily: 'monospace', direction: 'ltr', marginBottom: 12 }}>
            {this.state.error?.message || 'Unknown render error'}
          </div>
          <button
            type="button"
            onClick={() => this.setState({ hasError: false, error: null })}
            style={{ padding: '7px 16px', borderRadius: 8, border: '1px solid #dc2626', background: '#dc2626', color: '#fff', fontWeight: 700, cursor: 'pointer' }}
          >
            إعادة المحاولة
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}
import {
  getPlatformOverview,
  getPlatformCafes,
  getPlatformAreas,
  getPlatformCafeDeepDive,
  suspendPlatformCafe,
  reactivatePlatformCafe,
  deletePlatformCafe,
  updatePlatformCafeVisibility,
  uploadMarketingImage,
  onboardPlatformCafe,
  getPlatformContracts,
  savePlatformContract,
  getPlatformInvoices,
  getPlatformPayments,
  getTreasurySummary,
  collectPlatformPayment,
  getPlatformEarningsReport,
  getPlatformThemes,
  savePlatformTheme,
  deletePlatformTheme,
  setDefaultPlatformTheme,
  getPlatformFonts,
  addPlatformFont,
  deletePlatformFont,
  getPlatformCMS,
  getPlatformStudioOffers,
  updatePlatformCMSSection,
  updatePlatformSetting,
  ownerLogout
} from '../utils/api.js';
const CafeDetailsView = lazy(() => import('./CafeDetailsView.jsx'));
const TreasuryTab = lazy(() => import('./treasury/TreasuryTab.jsx'));
const ReportsTab = lazy(() => import('./reports/ReportsTab.jsx'));
const AlertsBellDrawer = lazy(() => import('./alerts/AlertsBellDrawer.jsx'));
const AreasAndOnboardingTab = lazy(() => import('./areas-onboarding/AreasAndOnboardingTab.jsx'));
import { tafqeetEGP } from './FinanceHub.jsx';
const MarketingCenter = lazy(() => import('./MarketingCenter.jsx'));
const CafesTab = lazy(() => import('./cafes/CafesTab.jsx'));
const PlatformCustomersTab = lazy(() => import('./customers/PlatformCustomersTab.jsx'));
const StudioTab = lazy(() => import('./studio/StudioTab.jsx'));
const GlobalSearchModal = lazy(() => import('./GlobalSearchModal.jsx'));
const ProductDiscountReport = lazy(() => import('./ProductDiscountReport.jsx').then((m) => ({ default: m.ProductDiscountReport })));

function formatCommission(rate) {
  if (!rate) return '0%';
  const clean = String(rate).replace('%', '').trim();
  const num = parseFloat(clean);
  if (isNaN(num)) return rate;
  return `${Number(num.toFixed(1))}%`;
}

export default function PlatformAdminDashboard({ session, onLogout }) {
  // Navigation tabs: overview (Command Center), cafes, billing, reports, studio
  const [activeTab, setActiveTab] = useState('overview');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // 1. Overview state
  const [overview, setOverview] = useState(null);

  // 2. Cafes state
  const [cafes, setCafes] = useState([]);
  const [areas, setAreas] = useState([]);
  const [cafeAreaFilter, setCafeAreaFilter] = useState('ALL');
  const [cafeSearch, setCafeSearch] = useState('');
  const [cafeStatusFilter, setCafeStatusFilter] = useState('ALL'); // ALL, ACTIVE, SUSPENDED
  const [cafeSortBy, setCafeSortBy] = useState('sales'); // sales, products, newest
  const [cafePage, setCafePage] = useState(1);
  const [cafeTotalCount, setCafeTotalCount] = useState(0);
  const cafeSearchMountedRef = useRef(false);
  const [selectedCafeDive, setSelectedCafeDive] = useState(null);
  const [showOnboardModal, setShowOnboardModal] = useState(false);
  const [suspendModalCafe, setSuspendModalCafe] = useState(null);
  const [suspendReason, setSuspendReason] = useState('');
  const [deleteModalCafe, setDeleteModalCafe] = useState(null);

  // 3. Billing & Collections state
  const [contracts, setContracts] = useState([]);
  const [invoices, setInvoices] = useState([]);
  const [payments, setPayments] = useState([]);
  const [treasurySummary, setTreasurySummary] = useState(null);
  const [billingSubTab, setBillingSubTab] = useState('invoices'); // 'invoices', 'treasury', 'contracts'
  const [billingSearch, setBillingSearch] = useState('');
  const [billingStatusFilter, setBillingStatusFilter] = useState('ALL'); // 'ALL', 'ISSUED', 'PARTIALLY_PAID', 'PAID'
  const [billingCafeFilter, setBillingCafeFilter] = useState('ALL');
  const [billingMonthFilter, setBillingMonthFilter] = useState('');
  const [billingAllocationFilter, setBillingAllocationFilter] = useState('ALL');
  const [billingDateFrom, setBillingDateFrom] = useState('');
  const [billingDateTo, setBillingDateTo] = useState('');
  const [billingPage, setBillingPage] = useState(1);
  const [billingTotalCount, setBillingTotalCount] = useState(null);
  const billingSearchMountedRef = useRef(false);
  const loadControllerRef = useRef(null);
  const deepDiveControllerRef = useRef(null);
  const [showGlobalSearch, setShowGlobalSearch] = useState(false);

  useEffect(() => {
    const onKeyDown = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setShowGlobalSearch((prev) => !prev);
      } else if (e.key === 'Escape') {
        setShowGlobalSearch(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);
  const [selectedInvoiceDetails, setSelectedInvoiceDetails] = useState(null);
  const [selectedReceiptVoucher, setSelectedReceiptVoucher] = useState(null);
  const [editingContract, setEditingContract] = useState(null);
  const [showCollectModal, setShowCollectModal] = useState(false);
  const [collectForm, setCollectForm] = useState({
    cafeId: '',
    invoiceId: '',
    amount: '',
    paymentMethod: 'CASH',
    allocationType: 'FULL_SETTLEMENT',
    monthsCovered: 1,
    transactionRef: '',
    notes: ''
  });

  // 4. Reports state
  const [earningsData, setEarningsData] = useState(null);
  const [reportYear, setReportYear] = useState('2026');
  const [reportMonth, setReportMonth] = useState('');
  const [reportAreaFilter, setReportAreaFilter] = useState('ALL');
  const [reportCafeFilter, setReportCafeFilter] = useState('ALL');
  const [reportPage, setReportPage] = useState(1);

  // 5. Studio state
  const [themes, setThemes] = useState([]);
  const [fonts, setFonts] = useState([]);
  const [cmsData, setCmsData] = useState(null);
  const [studioSubTab, setStudioSubTab] = useState('themes'); // 'themes' | 'banner' | 'search_categories' | 'layout'
  const [showThemeModal, setShowThemeModal] = useState(false);
  const [savingStudio, setSavingStudio] = useState(false);
  const [uploadingSideImage, setUploadingSideImage] = useState(false);
  const [themeForm, setThemeForm] = useState({
    id: '',
    nameAr: '',
    nameEn: '',
    fontId: 'font_cairo',
    isDefault: false,
    tokens: {
      primary: '#b96d3c',
      secondary: '#352216',
      accent: '#f3c78d',
      surface: '#ffffff',
      background: '#fbf9f5',
      textMain: '#241710',
      textMuted: '#7c6858',
      border: '#ecdccf',
      borderRadius: '16px',
    },
  });
  const DEFAULT_BANNER = {
    id: `banner_${Date.now()}`,
    name: 'بانر ترويجي جديد',
    isVisible: true,
    isActive: false,
    targetType: 'general',
    targetCafeId: null,
    targetCafeName: null,
    height: 170,
    backgroundType: 'gradient',
    backgroundColor: '#2D1B13',
    bgGradientStart: '#221208',
    bgGradientEnd: '#4A2512',
    backgroundImageUrl: '',
    bgOverlayOpacity: 0.45,
    showTag: true,
    tag: 'عرض حصري اليوم',
    tagEn: "Today's Exclusive",
    tagBgColor: '#ECA062',
    tagTextColor: '#221208',
    showTitle: true,
    title: 'خصم 50% على ثاني كوب',
    titleEn: '50% Off Your 2nd Cup',
    showSubtitle: true,
    subtitle: 'على جميع مشروبات اللاتيه والإسبريسو.',
    subtitleEn: 'On all latte & espresso handcrafted drinks.',
    showPromoCode: true,
    promoCode: 'CUP50',
    promoTextColor: '#ECA062',
    textColor: '#FFFFFF',
    showSideImage: true,
    sideImageUrl: 'https://images.unsplash.com/photo-1517701604599-bb29b565090c?w=600&auto=format&fit=crop&q=80',
    sideImageWidth: 85,
    sideImageHeight: 95,
    startsAt: null,
    endsAt: null,
  };
  const [bannersList, setBannersList] = useState([{ ...DEFAULT_BANNER, id: 'banner_default', isActive: true }]);
  const [bannerConfig, setBannerConfig] = useState({ mode: 'single', autoPlaySeconds: 4, fixedBannerId: null });
  const [editingBannerId, setEditingBannerId] = useState('banner_default');
  const [heroBannerForm, setHeroBannerForm] = useState({ ...DEFAULT_BANNER, id: 'banner_default', isActive: true });
  const [searchForm, setSearchForm] = useState({
    placeholderAr: 'ابحث عن قهوة، كافيه، أو مشروب...',
    placeholderEn: 'Search coffee, cafe, or drink...',
    showFilterButton: true,
  });
  const [categoriesList, setCategoriesList] = useState([
    { id: 'all', nameAr: '☕ الكل', nameEn: '☕ All' },
    { id: 'v60', nameAr: '✨ قهوة مختصة', nameEn: '✨ Specialty V60' },
    { id: 'cold_brew', nameAr: '❄️ مثلجات وكولد برو', nameEn: '❄️ Iced & Cold Brew' },
    { id: 'espresso', nameAr: '⚡ إسبريسو', nameEn: '⚡ Espresso' },
    { id: 'bakery', nameAr: '🥐 مخبوزات', nameEn: '🥐 Bakery' },
  ]);
  const [directoryFiltersList, setDirectoryFiltersList] = useState([
    { id: 'specialty', nameAr: 'قهوة مختصة', nameEn: 'Specialty Coffee' },
    { id: 'cold_drinks', nameAr: 'مشروبات باردة', nameEn: 'Cold Drinks' },
    { id: 'espresso', nameAr: 'إسبريسو', nameEn: 'Espresso' },
    { id: 'bakery', nameAr: 'مخبوزات وحلويات', nameEn: 'Bakery & Desserts' },
  ]);
  const DEFAULT_APP_COPY = {
    brandNameAr: 'CupBack',
    brandNameEn: 'CupBack',
    morningGreetingAr: 'صباح القهوة',
    morningGreetingEn: 'Coffee o’clock',
    afternoonGreetingAr: 'طاب يومك',
    afternoonGreetingEn: 'Good afternoon',
    eveningGreetingAr: 'مساء الروقان',
    eveningGreetingEn: 'Cozy evening',
    navLabels: {
      homeAr: 'الرئيسية',
      homeEn: 'Home',
      offersAr: 'العروض',
      offersEn: 'Offers',
      rewardsAr: 'المكافآت',
      rewardsEn: 'Rewards',
      cafesAr: 'المقاهي',
      cafesEn: 'Cafés',
      profileAr: 'حسابي',
      profileEn: 'Profile',
    },
  };
  const [appCopyForm, setAppCopyForm] = useState(DEFAULT_APP_COPY);
  const DEFAULT_OFFERS_SCREEN_CONFIG = {
    layoutMode: 'featured_plus_list',
    featuredOfferId: '',
    autoSelectMode: 'random',
    orderMode: 'random',
    pinnedCount: 10,
    pinnedOfferIds: [],
    showNearbyCard: true,
    showPreferredAreasCard: true,
    showPromoCode: true,
    maxOffers: 60,
    pageTitleAr: 'العروض',
    pageTitleEn: 'Offers',
    featuredBadgeAr: 'عرض مميز',
    featuredBadgeEn: 'Featured Offer',
    moreOffersTitleAr: 'عروض أخرى متاحة',
    moreOffersTitleEn: 'More offers',
    openCafeButtonAr: 'افتح المقهى وشوف المنيو',
    openCafeButtonEn: 'Open café & menu',
    nearbyTitleAr: 'عرض قريب منك',
    nearbyTitleEn: 'Nearby Offer',
    nearbySubtitleAr: 'عند الضغط فقط، ويُحسب القرب على هاتفك.',
    nearbySubtitleEn: 'Only on tap, calculated on your device.',
    nearbyButtonAr: 'اعثر على الأقرب',
    nearbyButtonEn: 'Find Nearest',
    preferredAreasTitleAr: 'عروض مناطقي المفضلة',
    preferredAreasTitleEn: 'Preferred Area Offers',
    preferredAreasSubtitleAr: 'تصفح أحدث عروض الكافيهات في المناطق التي اخترتها',
    preferredAreasSubtitleEn: 'Browse the latest café offers in your favorite areas',
  };
  const [offersScreenForm, setOffersScreenForm] = useState(DEFAULT_OFFERS_SCREEN_CONFIG);
  const [studioOffersList, setStudioOffersList] = useState([]);
  const DEFAULT_REWARDS_SCREEN_CONFIG = {
    showAllPartnerCafes: false,
    showSummaryCard: true,
    showFilterBar: true,
    showHowItWorks: true,
    enableQuickRedeem: true,
    orderMode: 'random',
    pinnedCount: 10,
    pinnedCafeIds: [],
    pageTitleAr: 'بطاقات الولاء والمكافآت',
    pageTitleEn: 'Loyalty & Rewards',
    bannerBadgeAr: 'برنامج ولاء CupBack',
    bannerBadgeEn: 'CupBack Rewards',
    bannerTitleAr: 'اجمع الأكواب، واستمتع بمكافأتك',
    bannerTitleEn: 'Collect Cups, Enjoy Your Reward',
    bannerSubtitleAr: 'لكل كافيه بطاقة أختام ومكافأة خاصة تتجدد فور استخدامها.',
    bannerSubtitleEn: 'Each partner café has its own stamp card & reward that resets upon redemption.',
    redeemButtonAr: 'استبدل مكافأتك الآن 🎁',
    redeemButtonEn: 'Redeem Reward Now 🎁',
    orderNowButtonAr: 'اطلب الآن',
    orderNowButtonEn: 'Order Now',
    howItWorksTitleAr: 'كيف يعمل برنامج ولاء CupBack؟ ☕',
    howItWorksTitleEn: 'How CupBack Loyalty Works ☕',
    rule1Ar: 'اطلب قهوتك من أي كافيه شريك أو اختمها على الكاونتر، ويُسجَّل الكوب تلقائياً في بطاقتك.',
    rule1En: 'Order from any partner café or scan at the counter, and your stamp is recorded automatically.',
    rule2Ar: 'لكل كافيه بطاقة أختام مستقلة وعدد أكواب ومكافأة خاصة يحددها المقهى.',
    rule2En: 'Each café defines its own stamp card target and custom reward.',
    rule3Ar: 'عند اكتمال بطاقتك، استبدل مكافأتك مباشرة من السلة وتبدأ فوراً دورة جديدة.',
    rule3En: 'Once complete, redeem your reward right from your cart and start a fresh cycle.',
  };
  const [rewardsScreenForm, setRewardsScreenForm] = useState(DEFAULT_REWARDS_SCREEN_CONFIG);
  const DEFAULT_CAFES_SCREEN_CONFIG = {
    showSearchBar: true,
    showFilterBar: true,
    showOpenNowFilter: true,
    showFavoritesFilter: true,
    showLoyaltyProgress: true,
    showActiveOfferBadge: true,
    showRatingBadge: true,
    hideClosedCafesByDefault: false,
    orderMode: 'random',
    pinnedCount: 10,
    pinnedCafeIds: [],
    pageTitleAr: 'الكافيهات',
    pageTitleEn: 'Cafés',
    subtitleAr: 'اعرف الكافيهات المفتوحة والعروض المتاحة',
    subtitleEn: 'Find open cafés and current offers',
    searchPlaceholderAr: 'ابحث باسم الكافيه أو الموقع...',
    searchPlaceholderEn: 'Search by café name or location...',
  };
  const [cafesScreenForm, setCafesScreenForm] = useState(DEFAULT_CAFES_SCREEN_CONFIG);
  const DEFAULT_HOME_SECTIONS = [
    { id: 'hero_banner', name: 'البنر الترويجي الرئيسي', isVisible: true, order: 1 },
    { id: 'active_order', name: 'شريط تتبع الطلب النشط', isVisible: true, order: 2 },
    { id: 'quick_reorder', name: 'مشروبك المعتاد (إعادة الطلب السريع)', title: 'مشروبك المعتاد بلمسة', titleEn: 'Your Usual in One Tap', isVisible: true, order: 3 },
    { id: 'categories', name: 'تصنيفات المشروبات', isVisible: true, order: 4 },
    { id: 'loyalty_program', name: 'برنامج الولاء والختم المجاني', title: 'كوبك السادس مجاناً دائماً', titleEn: 'Your 6th Cup Is Always Free', isVisible: true, order: 5 },
    { id: 'cafes_list', name: 'قائمة الكافيهات الشريكة', title: 'اختر المقهى الأقرب إليك', titleEn: 'Featured Cafés Near You', subtitleAr: 'شركاء معتمدون', subtitleEn: 'Verified Partners', isVisible: true, order: 6, itemCount: 8 },
    { id: 'top_products', name: 'المشروبات الأكثر طلباً', title: 'الأكثر شعبية في منطقتك', titleEn: 'Trending Drinks Near You', subtitleAr: 'منتج من كل كافيه', subtitleEn: 'One per café', isVisible: true, order: 7, itemCount: 4 },
  ];
  const [sectionsList, setSectionsList] = useState(DEFAULT_HOME_SECTIONS);
  const [newFontName, setNewFontName] = useState('');
  const [newFontFamily, setNewFontFamily] = useState('');

  // New Cafe Onboard Form
  const [onboardForm, setOnboardForm] = useState({
    nameAr: '',
    nameEn: '',
    phone: '',
    ownerPhone: '',
    ownerPassword: '',
    durationMonths: 1,
    periodPrice: 1500,
    fixedFee: 2,
    commissionPercent: 3
  });

  const handleDurationChange = (months) => {
    const m = Number(months);
    const currentRate = (onboardForm.periodPrice && onboardForm.durationMonths)
      ? Math.round(onboardForm.periodPrice / onboardForm.durationMonths)
      : 1500;
    setOnboardForm(prev => ({
      ...prev,
      durationMonths: m,
      periodPrice: currentRate * m
    }));
  };

  // Load initial data
  async function loadData(isSilent = false, { force = false } = {}) {
    loadControllerRef.current?.abort();
    const controller = new AbortController();
    loadControllerRef.current = controller;
    const requestOptions = { signal: controller.signal };
    if (!isSilent) setLoading(true);
    else setRefreshing(true);
    setError('');
    try {
      if (activeTab === 'overview') {
        const [oRes, iRes] = await Promise.all([
          getPlatformOverview(requestOptions),
          getPlatformInvoices({ limit: 4, includeLines: false, includeTotalCount: false }, requestOptions)
        ]);
        if (controller.signal.aborted) return;
        setOverview(oRes.data);
        setInvoices(iRes.data || []);
      } else if (activeTab === 'cafes') {
        const cafeOffset = Math.max(0, (cafePage - 1) * 25);
        const [res, areasRes] = await Promise.all([
          getPlatformCafes({
            areaId: cafeAreaFilter,
            search: cafeSearch,
            status: cafeStatusFilter,
            limit: 25,
            offset: cafeOffset,
          }, requestOptions),
          !areas.length ? getPlatformAreas(requestOptions).catch(() => ({ data: [] })) : Promise.resolve(null),
        ]);
        if (controller.signal.aborted) return;
        const rows = res.data || [];
        setCafes(rows);
        setCafeTotalCount(rows[0]?._totalCount ?? rows.length);
        if (areasRes?.data) setAreas(areasRes.data);
      } else if (activeTab === 'billing') {
        const cafeParam = billingCafeFilter !== 'ALL' ? billingCafeFilter : undefined;
        const searchParam = billingSearch.trim() || undefined;
        const pageOffset = Math.max(0, (billingPage - 1) * 20);
        const shouldFetchSummary = !treasurySummary || isSilent;
        const [cRes, iRes, pRes, sRes, cafesRes] = await Promise.all([
          billingSubTab === 'contracts'
            ? getPlatformContracts({ cafeId: cafeParam, search: searchParam, limit: 20, offset: pageOffset }, requestOptions)
            : Promise.resolve(null),
          billingSubTab === 'invoices'
            ? getPlatformInvoices({
                cafeId: cafeParam,
                status: billingStatusFilter !== 'ALL' ? billingStatusFilter : undefined,
                month: billingMonthFilter || undefined,
                search: searchParam,
                limit: 20,
                offset: pageOffset
              }, requestOptions)
            : Promise.resolve(null),
          billingSubTab === 'treasury'
            ? getPlatformPayments({
                cafeId: cafeParam,
                allocationType: billingAllocationFilter !== 'ALL' ? billingAllocationFilter : undefined,
                dateFrom: billingDateFrom || undefined,
                dateTo: billingDateTo || undefined,
                search: searchParam,
                limit: 20,
                offset: pageOffset
              }, requestOptions).catch(() => ({ data: [] }))
            : Promise.resolve(null),
          shouldFetchSummary ? getTreasurySummary(requestOptions).catch(() => ({ data: null })) : Promise.resolve(null),
          !cafes.length ? getPlatformCafes({ compact: true, limit: 200 }, requestOptions).catch(() => ({ data: [] })) : Promise.resolve(null)
        ]);
        if (controller.signal.aborted) return;
        if (cRes) {
          const rows = cRes.data || [];
          setContracts(rows);
          if (billingSubTab === 'contracts') setBillingTotalCount(rows[0]?._totalCount ?? rows.length);
        }
        if (iRes) {
          const rows = iRes.data || [];
          setInvoices(rows);
          if (billingSubTab === 'invoices') setBillingTotalCount(rows[0]?._totalCount ?? rows.length);
        }
        if (pRes) {
          const rows = pRes.data || [];
          setPayments(rows);
          if (billingSubTab === 'treasury') setBillingTotalCount(rows[0]?._totalCount ?? rows.length);
        }
        if (sRes?.data) setTreasurySummary(sRes.data);
        if (cafesRes?.data?.length) setCafes(cafesRes.data);
      } else if (activeTab === 'reports') {
        const [res, areasRes, cafesRes] = await Promise.all([
          getPlatformEarningsReport({
            year: reportYear,
            month: reportMonth || undefined,
            areaId: reportAreaFilter !== 'ALL' ? reportAreaFilter : undefined,
            cafeId: reportCafeFilter !== 'ALL' ? reportCafeFilter : undefined,
            limit: 25,
            offset: Math.max(0, (reportPage - 1) * 25),
          }, requestOptions),
          !areas.length ? getPlatformAreas(requestOptions).catch(() => ({ data: [] })) : Promise.resolve(null),
          !cafes.length ? getPlatformCafes({ compact: true, limit: 200 }, requestOptions).catch(() => ({ data: [] })) : Promise.resolve(null),
        ]);
        if (controller.signal.aborted) return;
        setEarningsData(res.data);
        if (areasRes?.data?.length) setAreas(areasRes.data);
        if (cafesRes?.data?.length) setCafes(cafesRes.data);
      } else if (activeTab === 'studio') {
        const [tRes, fRes, cRes, cafesRes, offersRes] = await Promise.all([
          studioSubTab === 'themes' ? getPlatformThemes(requestOptions) : Promise.resolve(null),
          studioSubTab === 'themes' ? getPlatformFonts(requestOptions) : Promise.resolve(null),
          studioSubTab !== 'themes' && (force || !cmsData) ? getPlatformCMS(requestOptions) : Promise.resolve(null),
          studioSubTab === 'banner' && (force || !cafes.length)
            ? getPlatformCafes({ compact: true, limit: 200 }, requestOptions)
            : Promise.resolve(null),
          studioSubTab === 'offers' ? getPlatformStudioOffers(requestOptions) : Promise.resolve(null),
        ]);
        if (controller.signal.aborted) return;
        if (Array.isArray(tRes?.data)) setThemes(tRes.data);
        if (Array.isArray(fRes?.data)) setFonts(fRes.data);
        if (cRes?.data) setCmsData(cRes.data);
        // Load banners list from server
        if (Array.isArray(cRes?.data?.banners) && cRes.data.banners.length) {
          setBannersList(cRes.data.banners);
          const active = cRes.data.banners.find(b => b.isActive) || cRes.data.banners[0];
          if (active) { setHeroBannerForm(active); setEditingBannerId(active.id); }
        } else if (cRes?.data?.heroBanner) {
          const fb = { ...DEFAULT_BANNER, ...cRes.data.heroBanner, id: cRes.data.heroBanner.id || 'banner_default', isActive: true };
          setBannersList([fb]);
          setHeroBannerForm(fb);
          setEditingBannerId(fb.id);
        }
        if (cRes?.data?.bannerConfig && typeof cRes.data.bannerConfig === 'object') {
          setBannerConfig({
            mode: cRes.data.bannerConfig.mode || 'single',
            autoPlaySeconds: Number(cRes.data.bannerConfig.autoPlaySeconds) || 4,
            fixedBannerId: cRes.data.bannerConfig.fixedBannerId || null,
          });
        }
        if (cRes?.data?.search && typeof cRes.data.search === 'object') setSearchForm(cRes.data.search);
        if (cRes?.data?.appCopy && typeof cRes.data.appCopy === 'object') setAppCopyForm(cRes.data.appCopy);
        if (cRes?.data?.offersScreen && typeof cRes.data.offersScreen === 'object') {
          setOffersScreenForm({
            ...DEFAULT_OFFERS_SCREEN_CONFIG,
            ...cRes.data.offersScreen,
            featuredOfferId: cRes.data.offersScreen.featuredOfferId || '',
            pinnedOfferIds: Array.isArray(cRes.data.offersScreen.pinnedOfferIds)
              ? cRes.data.offersScreen.pinnedOfferIds
              : [],
          });
        }
        if (cRes?.data?.rewardsScreen && typeof cRes.data.rewardsScreen === 'object') {
          setRewardsScreenForm({
            ...DEFAULT_REWARDS_SCREEN_CONFIG,
            ...cRes.data.rewardsScreen,
            pinnedCafeIds: Array.isArray(cRes.data.rewardsScreen.pinnedCafeIds)
              ? cRes.data.rewardsScreen.pinnedCafeIds
              : [],
          });
        }
        if (cRes?.data?.cafesScreen && typeof cRes.data.cafesScreen === 'object') {
          setCafesScreenForm({
            ...DEFAULT_CAFES_SCREEN_CONFIG,
            ...cRes.data.cafesScreen,
            pinnedCafeIds: Array.isArray(cRes.data.cafesScreen.pinnedCafeIds)
              ? cRes.data.cafesScreen.pinnedCafeIds
              : [],
          });
        }
        if (Array.isArray(cRes?.data?.categories) && cRes.data.categories.length) setCategoriesList(cRes.data.categories);
        if (Array.isArray(cRes?.data?.directoryFilters)) setDirectoryFiltersList(cRes.data.directoryFilters);
        if (Array.isArray(cRes?.data?.sections) && cRes.data.sections.length) {
          setSectionsList([...cRes.data.sections].sort((a, b) => (a.order ?? 999) - (b.order ?? 999)));
        }
        if (Array.isArray(cafesRes?.data) && cafesRes.data.length) setCafes(cafesRes.data);
        if (Array.isArray(offersRes?.data)) setStudioOffersList(offersRes.data);
      }
    } catch (err) {
      if (!controller.signal.aborted && err?.name !== 'AbortError') setError(err.message || 'تعذر تحميل بيانات المنصة.');
    } finally {
      if (loadControllerRef.current === controller) {
        loadControllerRef.current = null;
        setLoading(false);
        setRefreshing(false);
      }
    }
  }

  useEffect(() => {
    loadData(activeTab === 'studio');
    return () => {
      const pending = loadControllerRef.current;
      loadControllerRef.current = null;
      pending?.abort();
    };
  }, [activeTab, studioSubTab, reportYear, reportMonth, reportAreaFilter, reportCafeFilter, reportPage, billingSubTab, billingStatusFilter, billingCafeFilter, billingMonthFilter, billingAllocationFilter, billingDateFrom, billingDateTo, billingPage, cafeAreaFilter, cafeStatusFilter, cafePage]);

  useEffect(() => {
    if (activeTab !== 'cafes') deepDiveControllerRef.current?.abort();
  }, [activeTab]);

  useEffect(() => () => {
    deepDiveControllerRef.current?.abort();
  }, []);

  useEffect(() => {
    if (activeTab !== 'studio' || studioSubTab !== 'banner' || cafes.length > 0) return;
    let active = true;
    getPlatformCafes({ compact: true, limit: 200 })
      .then((res) => {
        if (!active) return;
        if (Array.isArray(res?.data) && res.data.length) setCafes(res.data);
      })
      .catch(() => {});
    return () => { active = false; };
  }, [activeTab, studioSubTab, cafes.length]);

  useEffect(() => {
    if (!showCollectModal || cafes.length > 0) return;
    let active = true;
    getPlatformCafes({ compact: true, limit: 200 })
      .then((res) => {
        if (!active) return;
        const rows = res?.data || [];
        if (rows.length > 0) {
          setCafes(rows);
          setCollectForm((prev) => (prev.cafeId ? prev : { ...prev, cafeId: rows[0].id }));
        }
      })
      .catch(() => {});
    return () => { active = false; };
  }, [showCollectModal, cafes.length]);

  useEffect(() => {
    if (!cafeSearchMountedRef.current) {
      cafeSearchMountedRef.current = true;
      return;
    }
    if (activeTab !== 'cafes') return;
    const t = setTimeout(() => {
      loadData(true);
    }, 300);
    return () => clearTimeout(t);
  }, [cafeSearch]);

  useEffect(() => {
    if (!billingSearchMountedRef.current) {
      billingSearchMountedRef.current = true;
      return;
    }
    if (activeTab !== 'billing') return;
    const t = setTimeout(() => {
      loadData(true);
    }, 300);
    return () => clearTimeout(t);
  }, [billingSearch]);

  const handleSaveContract = async (e) => {
    e.preventDefault();
    if (!editingContract) return;
    try {
      const rawPct = editingContract._commissionPct;
      const numPct = (rawPct !== '' && rawPct !== null && rawPct !== undefined)
        ? Number(rawPct)
        : (parseFloat(String(editingContract.commissionPercent || '').replace('%', '').trim()) || 0);
      const safePct = isNaN(numPct) ? 0 : Math.max(0, numPct);
      const bps = Math.round(safePct * 100);

      const targetCafeId = editingContract.cafeId || editingContract.cafe_id;
      const targetContractId = editingContract.id;

      await savePlatformContract({
        id: targetContractId,
        cafeId: targetCafeId,
        monthlyFee: Number(editingContract.monthlyFee || 0),
        commissionBps: bps === 0 ? '0' : bps,
        fixedFee: Number(editingContract.fixedFeePerOrder || 0),
        billingCycleDay: Number(editingContract.billingCycleDay || 1),
        notes: editingContract.notes || ''
      });

      // Optimistic update in UI in 0ms!
      setContracts(prev => prev.map(c => {
        if ((targetContractId && c.id === targetContractId) || (targetCafeId && c.cafeId === targetCafeId)) {
          return {
            ...c,
            monthlyFee: Number(editingContract.monthlyFee || 0),
            commissionBps: bps,
            commissionRate: safePct,
            commissionPercent: `${safePct}%`,
            fixedFeePerOrder: Number(editingContract.fixedFeePerOrder || 0),
            billingCycleDay: Number(editingContract.billingCycleDay || 1),
            notes: editingContract.notes || ''
          };
        }
        return c;
      }));

      notify('تم تحديث شروط العقد وحفظها بالداتابيز بنجاح!');
      setEditingContract(null);
      loadData(true);
    } catch (err) {
      setError(err.message || 'تعذر تحديث العقد.');
    }
  };

  // Instant 0ms Filtered Memos for Billing & Treasury
  const filteredInvoices = useMemo(() => {
    return invoices.filter((inv) => {
      if (billingStatusFilter !== 'ALL' && inv.status !== billingStatusFilter) return false;
      if (billingCafeFilter !== 'ALL' && inv.cafeId !== billingCafeFilter) return false;
      if (billingMonthFilter && !String(inv.periodStart || '').startsWith(billingMonthFilter)) return false;
      if (billingSearch.trim()) {
        const q = billingSearch.trim().toLowerCase();
        const matchesNumber = (inv.invoiceNumber || '').toLowerCase().includes(q);
        const matchesCafe = (inv.cafeName || '').toLowerCase().includes(q);
        if (!matchesNumber && !matchesCafe) return false;
      }
      return true;
    });
  }, [invoices, billingStatusFilter, billingCafeFilter, billingMonthFilter, billingSearch]);

  const filteredPayments = useMemo(() => {
    return payments.filter((pay) => {
      if (billingCafeFilter !== 'ALL' && pay.cafeId !== billingCafeFilter) return false;
      if (billingSearch.trim()) {
        const q = billingSearch.trim().toLowerCase();
        const matchesRec = (pay.receiptNumber || '').toLowerCase().includes(q);
        const matchesCafe = (pay.cafeName || '').toLowerCase().includes(q);
        const matchesRef = (pay.transactionReference || '').toLowerCase().includes(q);
        const matchesNotes = (pay.notes || '').toLowerCase().includes(q);
        if (!matchesRec && !matchesCafe && !matchesRef && !matchesNotes) return false;
      }
      return true;
    });
  }, [payments, billingCafeFilter, billingSearch]);

  const filteredContracts = useMemo(() => {
    // Deduplicate: Keep exactly 1 active contract per cafe (latest active)
    const seen = new Set();
    const uniqueContracts = [];
    for (const c of contracts) {
      const cafeKey = c.cafeId || c.cafeName;
      if (cafeKey && !seen.has(cafeKey)) {
        seen.add(cafeKey);
        uniqueContracts.push(c);
      }
    }

    return uniqueContracts.filter((c) => {
      if (billingCafeFilter !== 'ALL' && c.cafeId !== billingCafeFilter) return false;
      if (billingSearch.trim()) {
        const q = billingSearch.trim().toLowerCase();
        const matchesCafe = (c.cafeName || '').toLowerCase().includes(q);
        const matchesNotes = (c.notes || '').toLowerCase().includes(q);
        if (!matchesCafe && !matchesNotes) return false;
      }
      return true;
    });
  }, [contracts, billingCafeFilter, billingSearch]);

  function notify(msg) {
    setNotice(msg);
    setTimeout(() => setNotice(''), 4500);
  }

  // Filtered cafes for the Command Center table
  const filteredCafes = cafes
    .filter((c) => {
      if (cafeAreaFilter !== 'ALL' && c.areaId !== cafeAreaFilter) return false;
      if (cafeStatusFilter === 'ACTIVE') return !c.isSuspended;
      if (cafeStatusFilter === 'SUSPENDED') return c.isSuspended;
      return true;
    })
    .filter((c) => {
      if (!cafeSearch.trim()) return true;
      const q = cafeSearch.toLowerCase();
      return (
        c.nameAr?.toLowerCase().includes(q) ||
        c.nameEn?.toLowerCase().includes(q) ||
        c.phone?.includes(q) ||
        c.location?.toLowerCase().includes(q) ||
        c.id?.toLowerCase().includes(q)
      );
    })
    .sort((a, b) => {
      if (cafeSortBy === 'sales') return (b.totalSales || 0) - (a.totalSales || 0);
      if (cafeSortBy === 'products') return (b.productsCount || 0) - (a.productsCount || 0);
      if (cafeSortBy === 'revenue') return (b.platformRevenue || 0) - (a.platformRevenue || 0);
      return (a.nameAr || '').localeCompare(b.nameAr || '');
    });

  // Action Handlers
  async function handleSuspendCafe() {
    if (!suspendModalCafe) return;
    try {
      const cafeId = suspendModalCafe.id;
      await suspendPlatformCafe(cafeId, suspendReason);
      notify(`تم إيقاف كافيه "${suspendModalCafe.nameAr}" مؤقتاً بنجاح.`);
      setSuspendModalCafe(null);
      setSuspendReason('');
      loadData(true);
      if (selectedCafeDive?.cafe?.id === cafeId) {
        handleDeepDive(cafeId);
      }
    } catch (err) {
      setError(err.message || 'فشل إيقاف الكافيه.');
    }
  }

  async function handleReactivateCafe(cafe) {
    try {
      await reactivatePlatformCafe(cafe.id);
      notify(`تم إعادة تنشيط كافيه "${cafe.nameAr}" بنجاح.`);
      loadData(true);
      if (selectedCafeDive?.cafe?.id === cafe.id) {
        handleDeepDive(cafe.id);
      }
    } catch (err) {
      setError(err.message || 'فشل تنشيط الكافيه.');
    }
  }

  async function handleToggleCafeVisibility(cafe) {
    const nextListed = cafe.isListed === false;
    try {
      await updatePlatformCafeVisibility(cafe.id, {
        isListed: nextListed,
        isTest: nextListed ? false : Boolean(cafe.isTest),
      });
      notify(
        nextListed
          ? `تم إظهار كافيه "${cafe.nameAr}" في دليل التطبيق.`
          : `تم إخفاء كافيه "${cafe.nameAr}" من دليل التطبيق بنجاح.`
      );
      loadData(true);
    } catch (err) {
      setError(err.message || 'فشل تحديث ظهور الكافيه في الدليل.');
    }
  }

  async function handleDeleteCafe() {
    if (!deleteModalCafe) return;
    try {
      await deletePlatformCafe(deleteModalCafe.id);
      notify(`تم حذف كافيه "${deleteModalCafe.nameAr}" وبياناته بالكامل.`);
      setDeleteModalCafe(null);
      if (selectedCafeDive?.cafe?.id === deleteModalCafe.id) {
        setSelectedCafeDive(null);
      }
      deepDiveControllerRef.current?.abort();
      loadData(true);
    } catch (err) {
      setError(err.message || 'فشل حذف الكافيه.');
    }
  }

  async function handleDeepDive(cafeId, dateParams = {}) {
    deepDiveControllerRef.current?.abort();
    const controller = new AbortController();
    deepDiveControllerRef.current = controller;
    setLoading(true);
    try {
      const res = await getPlatformCafeDeepDive(cafeId, dateParams, { signal: controller.signal });
      if (controller.signal.aborted) return;
      setSelectedCafeDive(res.data);
    } catch (err) {
      if (!controller.signal.aborted && err?.name !== 'AbortError') setError(err.message || 'تعذر جلب تفاصيل الكافيه.');
    } finally {
      if (deepDiveControllerRef.current === controller) {
        deepDiveControllerRef.current = null;
        setLoading(false);
      }
    }
  }

  async function handleOnboardSubmit(e) {
    e.preventDefault();
    try {
      const months = Number(onboardForm.durationMonths || 1);
      const price = Number(onboardForm.periodPrice || 1500);
      const payload = {
        nameAr: onboardForm.nameAr,
        nameEn: onboardForm.nameEn,
        phone: onboardForm.phone,
        ownerPhone: onboardForm.ownerPhone,
        ownerPassword: onboardForm.ownerPassword,
        durationMonths: months,
        periodPrice: price,
        monthlyFee: Math.round(price / months),
        commissionPercent: Number(onboardForm.commissionPercent || 0),
        commissionBps: Math.round(Number(onboardForm.commissionPercent || 0) * 100),
        fixedFee: Number(onboardForm.fixedFee || 0)
      };
      await onboardPlatformCafe(payload);
      notify(`تمت إضافة كافيه "${onboardForm.nameAr}" بنجاح وتجهيز حسابه وعقده!`);
      setShowOnboardModal(false);
      setOnboardForm({
        nameAr: '',
        nameEn: '',
        phone: '',
        ownerPhone: '',
        ownerPassword: '',
        durationMonths: 1,
        periodPrice: 1500,
        fixedFee: 2,
        commissionPercent: 3
      });
      loadData(true);
      if (selectedCafeDive?.cafe?.id) {
        handleDeepDive(selectedCafeDive.cafe.id);
      }
    } catch (err) {
      setError(err.message || 'فشل إضافة الكافيه.');
    }
  }

  async function handleCollectSubmit(e) {
    e.preventDefault();
    if (!collectForm.cafeId) {
      setError('اختر كافيه قبل تسجيل التحصيل.');
      return;
    }
    try {
      const res = await collectPlatformPayment(collectForm);
      const isReset = res.data?.isOrdersReset;
      const count = res.data?.settledOrdersCount || 0;
      const receipt = res.data?.receiptNumber || 'تم';
      if (isReset && count > 0) {
        notify(`تم تسجيل التحصيل وتصفير عداد الأوردرات بنجاح (${count} أوردر)! رقم الإيصال: ${receipt}`);
      } else {
        notify(`تم تسجيل التحصيل بنجاح! رقم الإيصال: ${receipt}`);
      }
      setShowCollectModal(false);

      // Optimistic update so UI reflects immediately in 0ms without waiting for re-fetch
      const collectedAmt = Number(collectForm.amount || 0);
      if (collectForm.invoiceId) {
        setInvoices(prev => prev.map(inv => {
          if (inv.id === collectForm.invoiceId || inv.invoiceNumber === collectForm.invoiceId) {
            const newPaid = Number(inv.paid || 0) + collectedAmt;
            const newRem = Math.max(0, Number(inv.totalDue || 0) - newPaid);
            return {
              ...inv,
              paid: newPaid,
              remaining: newRem,
              status: newRem <= 0 ? 'PAID' : 'PARTIALLY_PAID'
            };
          }
          return inv;
        }));
      } else {
        setInvoices(prev => {
          let remToAllocate = collectedAmt;
          return prev.map(inv => {
            if (inv.cafeId === collectForm.cafeId && remToAllocate > 0 && inv.remaining > 0) {
              const alloc = Math.min(remToAllocate, Number(inv.remaining));
              remToAllocate -= alloc;
              const newPaid = Number(inv.paid || 0) + alloc;
              const newRem = Math.max(0, Number(inv.totalDue || 0) - newPaid);
              return {
                ...inv,
                paid: newPaid,
                remaining: newRem,
                status: newRem <= 0 ? 'PAID' : 'PARTIALLY_PAID'
              };
            }
            return inv;
          });
        });
      }

      // Add to payments list optimistically
      const newPayRecord = {
        id: res.data?.paymentId || `pay_${Date.now()}`,
        receiptNumber: receipt,
        cafeId: collectForm.cafeId,
        cafeNameAr: cafes.find(c => c.id === collectForm.cafeId)?.nameAr || 'كافيه',
        amount: collectedAmt,
        paymentMethod: collectForm.paymentMethod || 'CASH',
        intendedAllocationType: collectForm.allocationType,
        createdAt: new Date().toISOString(),
        notes: collectForm.notes
      };
      setPayments(prev => [newPayRecord, ...prev]);

      setCollectForm({
        cafeId: cafes[0]?.id || '',
        invoiceId: '',
        amount: '',
        paymentMethod: 'CASH',
        allocationType: 'FULL_SETTLEMENT',
        monthsCovered: 1,
        transactionRef: '',
        notes: ''
      });
      loadData(true);
      if (selectedCafeDive?.cafe?.id) {
        handleDeepDive(selectedCafeDive.cafe.id);
      }
    } catch (err) {
      setError(err.message || 'فشل تسجيل التحصيل.');
    }
  }

  function openCollectForCafe(cafe) {
    if (cafe?.id) {
      setCafes((prev) => (prev.some((item) => item.id === cafe.id) ? prev : [...prev, cafe]));
    }
    const uncollectedOrders = Number(cafe.ordersCount || 0);
    const fixedFee = Number(cafe.contract?.fixedFeePerOrder ?? 0);
    const monthlyFee = Number(cafe.contract?.monthlyFee ?? 0);
    const orderCut = (Number(cafe.platformRevenue) > 0)
      ? Number(cafe.platformRevenue)
      : Math.round(uncollectedOrders * fixedFee);

    // If there are uncollected orders, default to ORDER_FEES, else MONTHLY_RENT
    const alloc = uncollectedOrders > 0 || orderCut > 0 ? 'ORDER_FEES' : 'MONTHLY_RENT';
    const initialAmt = alloc === 'ORDER_FEES' ? orderCut : monthlyFee;
    const initialNotes = alloc === 'ORDER_FEES'
      ? `تحصيل عمولة ${uncollectedOrders} أوردر وتصفير الدورة للكافيه`
      : `تحصيل إيجار شهري - ${cafe.nameAr}`;

    setCollectForm({
      cafeId: cafe.id,
      amount: initialAmt,
      paymentMethod: 'CASH',
      allocationType: alloc,
      monthsCovered: 1,
      transactionRef: '',
      notes: initialNotes
    });
    setShowCollectModal(true);
  }

  const handleAllocationTypeChange = (type) => {
    const c = cafes.find(item => item.id === collectForm.cafeId) || cafes[0] || {};
    const ords = Number(c.ordersCount || 0);
    const mFee = Number(c.contract?.monthlyFee ?? 0);
    const fFee = Number(c.contract?.fixedFeePerOrder ?? 0);
    const oCut = Number(c.platformRevenue) > 0 ? Number(c.platformRevenue) : Math.round(ords * fFee);
    const months = Number(collectForm.monthsCovered || 1);

    let newAmt = collectForm.amount;
    let newNotes = collectForm.notes;

    if (type === 'ORDER_FEES') {
      newAmt = oCut;
      newNotes = `تحصيل عمولة ${ords} أوردر وتصفير العداد لـ ${c.nameAr || ''}`;
    } else if (type === 'MONTHLY_RENT') {
      newAmt = mFee * months;
      newNotes = `تحصيل إيجار شهري (${months} شهر) لـ ${c.nameAr || ''}`;
    } else if (type === 'FULL_SETTLEMENT') {
      newAmt = oCut + (mFee * months);
      newNotes = `تسوية شاملة: إيجار ${months} شهر + عمولة ${ords} أوردر لـ ${c.nameAr || ''}`;
    }

    setCollectForm(prev => ({
      ...prev,
      allocationType: type,
      amount: newAmt,
      notes: newNotes
    }));
  };

  const handleCafeChangeInCollect = (cId) => {
    const c = cafes.find(item => item.id === cId) || {};
    const ords = Number(c.ordersCount || 0);
    const mFee = Number(c.contract?.monthlyFee ?? 0);
    const fFee = Number(c.contract?.fixedFeePerOrder ?? 0);
    const oCut = Number(c.platformRevenue) > 0 ? Number(c.platformRevenue) : Math.round(ords * fFee);
    const months = Number(collectForm.monthsCovered || 1);

    let newAmt = oCut;
    if (collectForm.allocationType === 'MONTHLY_RENT') newAmt = mFee * months;
    else if (collectForm.allocationType === 'FULL_SETTLEMENT') newAmt = oCut + (mFee * months);

    setCollectForm(prev => ({
      ...prev,
      cafeId: cId,
      amount: newAmt,
      notes: `تحصيل من ${c.nameAr || cId}`
    }));
  };

  async function handleAddFont(e) {
    e.preventDefault();
    setSavingStudio(true);
    try {
      await addPlatformFont({ displayName: newFontName, fontFamily: newFontFamily });
      notify('تمت إضافة الخط بنجاح.');
      setNewFontName('');
      setNewFontFamily('');
      loadData(true);
      if (selectedCafeDive?.cafe?.id) {
        handleDeepDive(selectedCafeDive.cafe.id);
      }
    } catch (err) {
      setError(err.message || 'فشل إضافة الخط.');
    } finally {
      setSavingStudio(false);
    }
  }

  async function handleDeleteFont(fontId) {
    if (!fontId) return;
    setSavingStudio(true);
    try {
      await deletePlatformFont(fontId);
      notify('تم حذف الخط بنجاح.');
      loadData(true, { force: true });
    } catch (err) {
      setError(err.message || 'تعذر حذف الخط (تأكد أنه غير مرتبط بثيم).');
    } finally {
      setSavingStudio(false);
    }
  }

  async function handleDeleteTheme(themeId) {
    if (!confirm('هل أنت متأكد من حذف هذا الثيم؟')) return;
    try {
      await deletePlatformTheme(themeId);
      notify('تم حذف الثيم بنجاح.');
      loadData(true);
      if (selectedCafeDive?.cafe?.id) {
        handleDeepDive(selectedCafeDive.cafe.id);
      }
    } catch (err) {
      setError(err.message || 'فشل حذف الثيم.');
    }
  }

  async function handleSetDefaultTheme(themeId) {
    setSavingStudio(true);
    try {
      await setDefaultPlatformTheme(themeId);
      notify('تم تفعيل الثيم كثيم رسمي معتمد لتطبيق الموبايل بنجاح! ⭐');
      loadData(true);
    } catch (err) {
      setError(err.message || 'فشل تفعيل الثيم.');
    } finally {
      setSavingStudio(false);
    }
  }

  function handleOpenThemeModal(theme = null) {
    if (theme) {
      setThemeForm({
        id: theme.id,
        nameAr: theme.nameAr || '',
        nameEn: theme.nameEn || '',
        fontId: theme.fontId || 'font_cairo',
        isDefault: Boolean(theme.isDefault),
        tokens: {
          primary: theme.tokens?.primary || '#b96d3c',
          secondary: theme.tokens?.secondary || '#352216',
          accent: theme.tokens?.accent || '#f3c78d',
          surface: theme.tokens?.surface || '#ffffff',
          background: theme.tokens?.background || '#fbf9f5',
          textMain: theme.tokens?.textMain || '#241710',
          textMuted: theme.tokens?.textMuted || '#7c6858',
          border: theme.tokens?.border || '#ecdccf',
          borderRadius: theme.tokens?.borderRadius || '16px',
        },
      });
    } else {
      setThemeForm({
        id: '',
        nameAr: '',
        nameEn: '',
        fontId: fonts[0]?.id || 'font_cairo',
        isDefault: false,
        tokens: {
          primary: '#b96d3c',
          secondary: '#352216',
          accent: '#f3c78d',
          surface: '#ffffff',
          background: '#fbf9f5',
          textMain: '#241710',
          textMuted: '#7c6858',
          border: '#ecdccf',
          borderRadius: '16px',
        },
      });
    }
    setShowThemeModal(true);
  }

  async function handleSaveThemeSubmit(e) {
    e.preventDefault();
    setSavingStudio(true);
    try {
      await savePlatformTheme(themeForm);
      notify('تم حفظ الثيم بنجاح وحفظ ألوانه في قاعدة البيانات ✓');
      setShowThemeModal(false);
      loadData(true);
    } catch (err) {
      setError(err.message || 'فشل حفظ الثيم.');
    } finally {
      setSavingStudio(false);
    }
  }

  async function handleSaveHeroBanner(e, options = {}) {
    if (e) e.preventDefault();
    const makeFixed = Boolean(options?.makeFixed);
    setSavingStudio(true);
    try {
      const targetId = heroBannerForm.id || `banner_${Date.now()}`;
      const { _isDraft: _ignoredDraft, ...cleanForm } = heroBannerForm;
      const normalizedForm = { ...cleanForm, id: targetId, ...(makeFixed ? { isActive: true, isVisible: true } : {}) };
      // Build the updated list with the edited banner merged in (skip unrelated unsaved drafts)
      let updatedList = bannersList
        .filter((b) => !b._isDraft || b.id === targetId)
        .map((b) =>
          b.id === targetId
            ? normalizedForm
            : (makeFixed ? { ...b, isActive: false } : b)
        );
      // If not found in list, add it
      if (!updatedList.find((b) => b.id === targetId)) {
        updatedList.push(normalizedForm);
      }
      setBannersList(updatedList);
      const result = await updatePlatformCMSSection('banners', updatedList);
      const savedBanners = result?.data?.data;
      const savedHero = result?.data?.heroBanner;
      if (!Array.isArray(savedBanners) || !savedHero) {
        throw new Error('لم يرجع السيرفر تأكيد حفظ البنر.');
      }
      const savedEdited = savedBanners.find(b => b.id === targetId) || savedHero;
      setBannersList(savedBanners);
      setHeroBannerForm(savedEdited);
      setEditingBannerId(savedEdited.id);

      let nextConfig = bannerConfig;
      if (makeFixed) {
        nextConfig = {
          mode: bannerConfig.mode || 'single',
          autoPlaySeconds: Number(bannerConfig.autoPlaySeconds) || 4,
          fixedBannerId: savedEdited.id,
        };
        await updatePlatformCMSSection('bannerConfig', nextConfig);
        setBannerConfig(nextConfig);
      }

      setCmsData((prev) => prev ? { ...prev, banners: savedBanners, heroBanner: makeFixed ? savedEdited : savedHero, bannerConfig: nextConfig } : prev);
      notify(makeFixed ? 'تم حفظ وتفعيل البانر الأساسي الثابت في التطبيق بنجاح! 📌' : 'تم حفظ ونشر المحتوى في تطبيق الموبايل بنجاح! 🎴');
      return { ok: true, banner: savedEdited };
    } catch (err) {
      setError(err.message || 'فشل حفظ البنر الترويجي.');
      return { ok: false };
    } finally {
      setSavingStudio(false);
    }
  }

  async function handleBannerImageUpload(event, field) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setError('اختار ملف صورة صالح.');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setError('حجم الصورة يجب ألا يتجاوز 5 ميجابايت.');
      return;
    }

    setUploadingSideImage(true);
    setError('');
    try {
      const dataUrl = await compressImageFile(file, {
        maxWidth: 1024,
        maxHeight: 1024,
        quality: 0.82,
      });
      const result = await uploadMarketingImage({ dataUrl, filename: file.name });
      const imageUrl = result?.data?.relativeUrl || result?.data?.url;
      if (!imageUrl) throw new Error(result?.error || 'فشل رفع الصورة.');
      setHeroBannerForm((current) => ({ ...current, [field]: imageUrl }));
      notify('تم رفع الصورة. احفظ البنر لنشرها في التطبيق.');
    } catch (err) {
      setError(err.message || 'فشل رفع الصورة.');
    } finally {
      setUploadingSideImage(false);
    }
  }

  async function handleActivateBanner(bannerId) {
    const updatedList = bannersList.map(b => ({ ...b, isActive: b.id === bannerId }));
    setBannersList(updatedList);
    const active = updatedList.find(b => b.id === bannerId);
    if (active) { setHeroBannerForm(active); setEditingBannerId(active.id); }
    setSavingStudio(true);
    try {
      await updatePlatformCMSSection('banners', updatedList);
      notify('تم تفعيل البنر في التطبيق بنجاح! ✅');
    } catch (err) {
      setError(err.message || 'فشل تفعيل البنر.');
    } finally {
      setSavingStudio(false);
    }
  }

  function handleAddNewBanner() {
    const newBanner = { ...DEFAULT_BANNER, id: `banner_${Date.now()}`, name: `بانر جديد ${bannersList.length + 1}`, isActive: false, _isDraft: true };
    setBannersList(prev => [...prev, newBanner]);
    setHeroBannerForm(newBanner);
    setEditingBannerId(newBanner.id);
  }

  async function handleDeleteBanner(bannerId) {
    if (bannersList.length <= 1) { setError('لا يمكن حذف آخر بنر موجود.'); return; }
    const wasActive = bannersList.find(b => b.id === bannerId)?.isActive;
    const wasFixed = bannerConfig?.fixedBannerId === bannerId;
    let updatedList = bannersList.filter(b => b.id !== bannerId);
    if ((wasActive || wasFixed) && updatedList.length) {
      updatedList[0] = { ...updatedList[0], isActive: true };
    }
    setBannersList(updatedList);
    setHeroBannerForm(updatedList[0]);
    setEditingBannerId(updatedList[0].id);
    setSavingStudio(true);
    try {
      await updatePlatformCMSSection('banners', updatedList);
      if (wasFixed && updatedList.length) {
        const nextConfig = {
          mode: bannerConfig.mode || 'single',
          autoPlaySeconds: Number(bannerConfig.autoPlaySeconds) || 4,
          fixedBannerId: updatedList[0].id,
        };
        await updatePlatformCMSSection('bannerConfig', nextConfig);
        setBannerConfig(nextConfig);
      }
      notify('تم حذف البنر بنجاح.');
    } catch (err) {
      setError(err.message || 'فشل حذف البنر.');
    } finally {
      setSavingStudio(false);
    }
  }

  async function handleToggleBannerVisibility(bannerId) {
    const updatedList = bannersList
      .filter((b) => !b._isDraft || b.id === bannerId)
      .map((b) =>
        b.id === bannerId ? { ...b, isVisible: b.isVisible === false, _isDraft: undefined } : b
      );
    setBannersList(updatedList);
    if (heroBannerForm.id === bannerId) {
      const nextForm = updatedList.find((b) => b.id === bannerId);
      if (nextForm) setHeroBannerForm(nextForm);
    }
    setSavingStudio(true);
    try {
      const result = await updatePlatformCMSSection('banners', updatedList);
      const savedBanners = result?.data?.data;
      if (Array.isArray(savedBanners)) {
        setBannersList(savedBanners);
        setCmsData((prev) => prev ? { ...prev, banners: savedBanners } : prev);
      }
      notify('تم تحديث حالة ظهور الشريحة في التطبيق.');
    } catch (err) {
      setError(err.message || 'تعذر تحديث حالة الظهور.');
    } finally {
      setSavingStudio(false);
    }
  }

  async function handleSaveBannerConfig(nextConfig) {
    const payload = {
      mode: nextConfig?.mode || bannerConfig.mode || 'single',
      autoPlaySeconds: Number(nextConfig?.autoPlaySeconds ?? bannerConfig.autoPlaySeconds) || 4,
      fixedBannerId: nextConfig?.fixedBannerId !== undefined ? nextConfig.fixedBannerId : bannerConfig.fixedBannerId,
    };
    setBannerConfig(payload);
    setSavingStudio(true);
    try {
      // Merge current form edits and sync isActive with fixedBannerId, then persist banners + bannerConfig together
      const mergedList = bannersList.map((b) =>
        b.id === heroBannerForm?.id ? { ...heroBannerForm } : b
      );
      if (heroBannerForm?.id && !mergedList.some((b) => b.id === heroBannerForm.id)) {
        mergedList.push({ ...heroBannerForm });
      }
      const syncedBanners = payload.fixedBannerId
        ? mergedList.map((b) => ({ ...b, isActive: b.id === payload.fixedBannerId }))
        : mergedList;

      const bannersRes = await updatePlatformCMSSection('banners', syncedBanners);
      const savedBanners = Array.isArray(bannersRes?.data?.data) ? bannersRes.data.data : syncedBanners;
      setBannersList(savedBanners);
      if (heroBannerForm?.id) {
        const updatedForm = savedBanners.find((b) => b.id === heroBannerForm.id);
        if (updatedForm) setHeroBannerForm(updatedForm);
      }

      const res = await updatePlatformCMSSection('bannerConfig', payload);
      const savedConfig = res?.data?.data || payload;
      setBannerConfig(savedConfig);
      setCmsData((prev) => prev ? { ...prev, banners: savedBanners, bannerConfig: savedConfig } : prev);
      notify('تم تفعيل طريقة عرض البنرات ونشرها في التطبيق بنجاح! 🚀');
      return true;
    } catch (err) {
      setError(err.message || 'تعذر حفظ وضع عرض البنرات.');
      return false;
    } finally {
      setSavingStudio(false);
    }
  }

  async function handleSaveSearchConfig(e) {
    e.preventDefault();
    setSavingStudio(true);
    try {
      const res = await updatePlatformCMSSection('search', searchForm);
      const saved = res?.data?.data || searchForm;
      setSearchForm(saved);
      setCmsData((prev) => (prev ? { ...prev, search: saved } : prev));
      notify('تم حفظ إعدادات شريط البحث في التطبيق بنجاح! 🔍');
    } catch (err) {
      setError(err.message || 'فشل حفظ إعدادات البحث.');
    } finally {
      setSavingStudio(false);
    }
  }

  async function handleSaveAppCopy(e) {
    if (e?.preventDefault) e.preventDefault();
    setSavingStudio(true);
    try {
      const res = await updatePlatformCMSSection('copy', appCopyForm);
      const saved = res?.data?.data || appCopyForm;
      setAppCopyForm(saved);
      setCmsData((prev) => (prev ? { ...prev, appCopy: saved } : prev));
      notify('تم حفظ نصوص الهوية والتحية والشريط السفلي بنجاح! ✍️');
      return true;
    } catch (err) {
      setError(err.message || 'فشل حفظ نصوص الهوية والشريط السفلي.');
      return false;
    } finally {
      setSavingStudio(false);
    }
  }

  async function handleSaveOffersScreen(e) {
    if (e?.preventDefault) e.preventDefault();
    setSavingStudio(true);
    try {
      const res = await updatePlatformCMSSection('offersScreen', offersScreenForm);
      const saved = res?.data?.data || offersScreenForm;
      setOffersScreenForm({
        ...DEFAULT_OFFERS_SCREEN_CONFIG,
        ...saved,
        featuredOfferId: saved.featuredOfferId || '',
      });
      setCmsData((prev) => (prev ? { ...prev, offersScreen: saved } : prev));
      notify('تم حفظ إعدادات صفحة العروض ونشرها للتطبيق بنجاح! 🎁');
      return true;
    } catch (err) {
      setError(err.message || 'فشل حفظ إعدادات صفحة العروض.');
      return false;
    } finally {
      setSavingStudio(false);
    }
  }

  async function handleSaveRewardsScreen(e) {
    if (e?.preventDefault) e.preventDefault();
    setSavingStudio(true);
    try {
      const res = await updatePlatformCMSSection('rewardsScreen', rewardsScreenForm);
      const saved = res?.data?.data || rewardsScreenForm;
      setRewardsScreenForm({
        ...DEFAULT_REWARDS_SCREEN_CONFIG,
        ...saved,
      });
      setCmsData((prev) => (prev ? { ...prev, rewardsScreen: saved } : prev));
      notify('تم حفظ إعدادات صفحة المكافآت والولاء ونشرها للتطبيق بنجاح! 🏆');
      return true;
    } catch (err) {
      setError(err.message || 'فشل حفظ إعدادات صفحة المكافآت.');
      return false;
    } finally {
      setSavingStudio(false);
    }
  }

  async function handleSaveCafesScreen(e) {
    if (e?.preventDefault) e.preventDefault();
    setSavingStudio(true);
    try {
      const res = await updatePlatformCMSSection('cafesScreen', cafesScreenForm);
      const saved = res?.data?.data || cafesScreenForm;
      setCafesScreenForm({
        ...DEFAULT_CAFES_SCREEN_CONFIG,
        ...saved,
      });
      setCmsData((prev) => (prev ? { ...prev, cafesScreen: saved } : prev));
      notify('تم حفظ إعدادات صفحة الكافيهات ونشرها للتطبيق بنجاح! ☕');
      return true;
    } catch (err) {
      setError(err.message || 'فشل حفظ إعدادات صفحة الكافيهات.');
      return false;
    } finally {
      setSavingStudio(false);
    }
  }

  function handleAddCategory() {
    setCategoriesList((prev) => [
      ...prev,
      { id: `cat_${Date.now()}`, nameAr: '☕ تصنيف جديد', nameEn: '☕ New Category' },
    ]);
  }

  function handleRemoveCategory(idx) {
    setCategoriesList((prev) => prev.filter((_, i) => i !== idx));
  }

  function handleUpdateCategory(idx, field, val) {
    setCategoriesList((prev) => prev.map((item, i) => (i === idx ? { ...item, [field]: val } : item)));
  }

  async function handleSaveCategories() {
    setSavingStudio(true);
    try {
      const res = await updatePlatformCMSSection('categories', categoriesList);
      const saved = Array.isArray(res?.data?.data) ? res.data.data : categoriesList;
      setCategoriesList(saved);
      setCmsData((prev) => (prev ? { ...prev, categories: saved } : prev));
      notify('تم حفظ وتحديث تصنيفات المشروبات في التطبيق بنجاح! 🏷️');
    } catch (err) {
      setError(err.message || 'فشل حفظ التصنيفات.');
    } finally {
      setSavingStudio(false);
    }
  }

  function handleAddDirectoryFilter() {
    setDirectoryFiltersList((prev) => [
      ...prev,
      { id: `directory_${Date.now()}`, nameAr: 'تصنيف جديد', nameEn: 'New category' },
    ]);
  }

  function handleRemoveDirectoryFilter(idx) {
    setDirectoryFiltersList((prev) => prev.filter((_, i) => i !== idx));
  }

  function handleUpdateDirectoryFilter(idx, field, val) {
    setDirectoryFiltersList((prev) => prev.map((item, i) => (i === idx ? { ...item, [field]: val } : item)));
  }

  async function handleSaveDirectoryFilters() {
    setSavingStudio(true);
    try {
      const res = await updatePlatformCMSSection('directoryFilters', directoryFiltersList);
      const saved = Array.isArray(res?.data?.data) ? res.data.data : directoryFiltersList;
      setDirectoryFiltersList(saved);
      setCmsData((prev) => (prev ? { ...prev, directoryFilters: saved } : prev));
      notify('تم حفظ فلاتر دليل الكافيهات وتحديثها في التطبيق.');
    } catch (err) {
      setError(err.message || 'فشل حفظ فلاتر دليل الكافيهات.');
    } finally {
      setSavingStudio(false);
    }
  }

  function handleToggleSection(secId) {
    setSectionsList((prev) => prev.map((s) => (s.id === secId ? { ...s, isVisible: !s.isVisible } : s)));
  }

  function handleMoveSection(secId, direction) {
    setSectionsList((prev) => {
      const idx = prev.findIndex((s) => s.id === secId);
      if (idx < 0) return prev;
      const targetIdx = idx + direction;
      if (targetIdx < 0 || targetIdx >= prev.length) return prev;
      const copy = [...prev];
      const [moved] = copy.splice(idx, 1);
      copy.splice(targetIdx, 0, moved);
      return copy.map((sec, i) => ({ ...sec, order: i + 1 }));
    });
  }

  function handleUpdateSectionTitle(secId, title) {
    setSectionsList((prev) => prev.map((s) => (s.id === secId ? { ...s, title } : s)));
  }

  function handleUpdateSectionField(secId, field, value) {
    setSectionsList((prev) => prev.map((s) => (s.id === secId ? { ...s, [field]: value } : s)));
  }

  function handleUpdateSectionItemCount(secId, value) {
    const itemCount = Math.min(24, Math.max(1, Number.parseInt(value, 10) || 1));
    setSectionsList((prev) => prev.map((s) => (s.id === secId ? { ...s, itemCount } : s)));
  }

  async function handleSaveSections() {
    setSavingStudio(true);
    try {
      const ordered = sectionsList.map((s, idx) => ({ ...s, order: idx + 1 }));
      const res = await updatePlatformCMSSection('sections', ordered);
      const savedSections = Array.isArray(res?.data?.data) ? res.data.data : ordered;
      setSectionsList(savedSections);
      setCmsData((prev) => (prev ? { ...prev, sections: savedSections } : prev));
      notify('تم حفظ ترتيب وأقسام الصفحة الرئيسية للتطبيق بنجاح! 📱');
      return true;
    } catch (err) {
      setError(err.message || 'فشل حفظ تخطيط الصفحة الرئيسية.');
      return false;
    } finally {
      setSavingStudio(false);
    }
  }

  return (
    <div dir="rtl" style={pageRootStyle}>
      {/* ==================================================================== */}
      {/* 1. FIXED LUXURY RTL SIDEBAR (سايد بار جانبية يمين) */}
      {/* ==================================================================== */}
      <aside style={sidebarStyle} className="platform-admin-sidebar">
        {/* Brand Header */}
        <div style={sidebarBrandBoxStyle}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
              <div style={brandIconBoxStyle}>👑</div>
              <div>
                <div style={{ color: '#fff', fontWeight: 800, fontSize: 13, letterSpacing: '-0.2px', lineHeight: 1.2 }}>
                  CupBack Central
                </div>
                <div style={{ color: '#c59d7b', fontSize: 10, fontWeight: 600, marginTop: 1 }}>
                  لوحة تحكم المنصة
                </div>
              </div>
            </div>
            <span style={superAdminBadgeStyle}>Super</span>
          </div>

          {/* Realtime Live Pulse */}
          <div style={sidebarPulsePillStyle}>
            <span style={pulseDotAnimStyle} />
            <span style={{ color: '#d1fae5', fontSize: 11, fontWeight: 700, flex: 1 }}>
              {overview?.activeUsersNow ?? 0} متصل بالتطبيق
            </span>
            <span style={livePulseBadgeStyle}>مباشر</span>
          </div>
        </div>

        {/* Navigation Categories */}
        <div style={sidebarNavListStyle} className="platform-admin-nav-scroll">
          {/* Group 1: Operations */}
          <div style={navGroupHeadingStyle}>التحكم والعمليات</div>
          <button
            onClick={() => { setActiveTab('overview'); setSelectedCafeDive(null); }}
            style={sidebarNavButtonStyle(activeTab === 'overview')}
            title="مركز العمليات والتحكم"
          >
            <span style={navIconBoxStyle(activeTab === 'overview')}>⚡</span>
            <span style={{ flex: 1, textAlign: 'right', fontWeight: activeTab === 'overview' ? 800 : 600, fontSize: 12.5 }}>
              مركز العمليات
            </span>
            <span style={sidebarCountBadgeStyle(activeTab === 'overview')}>Live</span>
          </button>

          <button
            onClick={() => { setActiveTab('cafes'); setSelectedCafeDive(null); }}
            style={sidebarNavButtonStyle(activeTab === 'cafes')}
            title="الكافيهات"
          >
            <span style={navIconBoxStyle(activeTab === 'cafes')}>☕</span>
            <span style={{ flex: 1, textAlign: 'right', fontWeight: activeTab === 'cafes' ? 800 : 600, fontSize: 12.5 }}>
              الكافيهات
            </span>
            <span style={sidebarCountBadgeStyle(activeTab === 'cafes')}>{overview?.totalCafes ?? cafes.length}</span>
          </button>

          <button
            onClick={() => { setActiveTab('marketing'); setSelectedCafeDive(null); }}
            style={sidebarNavButtonStyle(activeTab === 'marketing')}
            title="تسويق المنصة والإشعارات"
          >
            <span style={navIconBoxStyle(activeTab === 'marketing')}>📣</span>
            <span style={{ flex: 1, textAlign: 'right', fontWeight: activeTab === 'marketing' ? 800 : 600, fontSize: 12.5 }}>
              التسويق والإشعارات
            </span>
          </button>

          <button
            onClick={() => { setActiveTab('areas_onboarding'); setSelectedCafeDive(null); }}
            style={sidebarNavButtonStyle(activeTab === 'areas_onboarding')}
            title="إدارة المناطق والمدن وطلبات انضمام الكافيهات"
          >
            <span style={navIconBoxStyle(activeTab === 'areas_onboarding')}>🗺️</span>
            <span style={{ flex: 1, textAlign: 'right', fontWeight: activeTab === 'areas_onboarding' ? 800 : 600, fontSize: 12.5 }}>
              المناطق وطلبات الانضمام
            </span>
          </button>

          <button
            onClick={() => { setActiveTab('customers_blocks'); setSelectedCafeDive(null); }}
            style={sidebarNavButtonStyle(activeTab === 'customers_blocks')}
            title="إدارة حسابات العملاء وحظر المخالفين"
          >
            <span style={navIconBoxStyle(activeTab === 'customers_blocks')}>🚫</span>
            <span style={{ flex: 1, textAlign: 'right', fontWeight: activeTab === 'customers_blocks' ? 800 : 600, fontSize: 12.5 }}>
              العملاء والحظر
            </span>
          </button>

          {/* Group 2: Finance & Treasury */}
          <div style={{ ...navGroupHeadingStyle, marginTop: 14 }}>الخزينة والمالية</div>
          <button
            onClick={() => { setActiveTab('billing'); setSelectedCafeDive(null); }}
            style={sidebarNavButtonStyle(activeTab === 'billing')}
            title="الخزينة والتحصيل المالي"
          >
            <span style={navIconBoxStyle(activeTab === 'billing')}>💰</span>
            <span style={{ flex: 1, textAlign: 'right', fontWeight: activeTab === 'billing' ? 800 : 600, fontSize: 12.5 }}>
              الخزينة والتحصيلات
            </span>
          </button>

          <button
            onClick={() => { setActiveTab('reports'); setSelectedCafeDive(null); }}
            style={sidebarNavButtonStyle(activeTab === 'reports')}
            title="تقارير الأرباح والشهور"
          >
            <span style={navIconBoxStyle(activeTab === 'reports')}>📈</span>
            <span style={{ flex: 1, textAlign: 'right', fontWeight: activeTab === 'reports' ? 800 : 600, fontSize: 12.5 }}>
              تقارير الأرباح
            </span>
          </button>

          {/* Group 3: Studio & App Appearance */}
          <div style={{ ...navGroupHeadingStyle, marginTop: 14 }}>الهوية والشاشات</div>
          <button
            onClick={() => { setActiveTab('studio'); setSelectedCafeDive(null); }}
            style={sidebarNavButtonStyle(activeTab === 'studio')}
            title="استوديو الثيمات والخطوط"
          >
            <span style={navIconBoxStyle(activeTab === 'studio')}>🎨</span>
            <span style={{ flex: 1, textAlign: 'right', fontWeight: activeTab === 'studio' ? 800 : 600, fontSize: 12.5 }}>
              استوديو الثيمات
            </span>
          </button>
        </div>

        {/* Sidebar Footer User Info */}
        <div style={sidebarFooterBoxStyle}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <div style={userAvatarStyle}>👑</div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ color: '#fff', fontSize: 11, fontWeight: 700, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {session?.email || 'admin@cupback.com'}
              </div>
              <div style={{ color: '#10b981', fontSize: 9.5, fontWeight: 700, display: 'flex', alignItems: 'center', gap: 4 }}>
                <span style={{ width: 5, height: 5, borderRadius: '50%', background: '#10b981', display: 'inline-block' }} />
                Super Admin
              </div>
            </div>
            <button
              onClick={() => { ownerLogout().then(() => onLogout()); }}
              style={sidebarLogoutBtnStyle}
              title="تسجيل خروج"
            >
              ⎋ خروج
            </button>
          </div>
        </div>
      </aside>

      {/* ==================================================================== */}
      {/* 2. MAIN WORKSPACE CONTENT AREA */}
      {/* ==================================================================== */}
      <div style={mainAreaStyle}>
        {/* Top Header Bar */}
        <header style={topHeaderStyle}>
          <div>
            <div style={{ fontSize: 12, color: '#8c7b6d', fontWeight: 600 }}>
              لوحة تحكم مالك المنصة • CupBack Administration
            </div>
            <h1 style={{ margin: '2px 0 0', fontSize: 20, color: '#251710', fontWeight: 800 }}>
              {selectedCafeDive ? (
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                  <span>☕ كافيه {selectedCafeDive.cafe?.nameAr || 'الكافيه'}</span>
                  <span style={{ fontSize: 12, background: '#f5eee6', color: '#7c6858', padding: '2px 8px', borderRadius: 12, fontWeight: 700 }}>
                    كود {selectedCafeDive.cafe?.id}
                  </span>
                  {selectedCafeDive.cafe?.isSuspended ? (
                    <span style={suspendedBadgeStyle}>🛑 موقوف</span>
                  ) : (
                    <span style={activeBadgeStyle}>🟢 نشط</span>
                  )}
                </span>
              ) : (
                <>
                  {activeTab === 'overview' && '⚡ مركز العمليات والتحكم الشامل'}
                  {activeTab === 'cafes' && (
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                      <span>☕ الكافيهات</span>
                      <span style={{ fontSize: 12, background: '#f5eee6', color: '#7c6858', padding: '2px 8px', borderRadius: 12, fontWeight: 700 }}>
                        {overview?.totalCafes ?? cafes.length} كافيه
                      </span>
                    </span>
                  )}
                  {activeTab === 'billing' && '💰 الخزينة وسجل التحصيلات المالية'}
                  {activeTab === 'marketing' && '📣 سياسة التسويق والعروض القريبة'}
                  {activeTab === 'reports' && '📈 تقارير الأرباح والشهور والمستحقات'}
                  {activeTab === 'studio' && '🎨 استوديو الثيمات والخطوط والواجهات'}
                </>
              )}
            </h1>
          </div>

          {/* Top Quick Actions */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <button
              type="button"
              onClick={() => setShowGlobalSearch(true)}
              style={{ ...refreshBtnStyle, background: '#faf6f2', borderColor: '#dccfc1', color: '#251710' }}
              title="بحث سريع في المنصة (Ctrl + K)"
            >
              🔍 بحث سريع <kbd style={{ fontSize: 10, background: '#ede4da', padding: '1px 5px', borderRadius: 4, marginRight: 4 }}>Ctrl+K</kbd>
            </button>
            <Suspense fallback={null}>
              <AlertsBellDrawer
                onNavigateToCafe={(id) => {
                  setActiveTab('cafes');
                  handleDeepDive(id);
                }}
                onNavigateToOnboarding={() => {
                  setSelectedCafeDive(null);
                  setActiveTab('areas_onboarding');
                }}
              />
            </Suspense>
            <button
              onClick={() => loadData(true, { force: true })}
              style={refreshBtnStyle}
              title="تحديث البيانات فورياً"
            >
              {refreshing ? '⏳ جاري التحديث…' : '🔄 تحديث فوري'}
            </button>

            {(activeTab === 'cafes' || activeTab === 'billing') && (
              <button
                onClick={() => setShowCollectModal(true)}
                style={secondaryActionBtnStyle}
              >
                💵 تسجيل تحصيل كاش
              </button>
            )}

            {(activeTab === 'overview' || activeTab === 'cafes') && (
              <button
                onClick={() => setShowOnboardModal(true)}
                style={primaryActionBtnStyle}
              >
                + إضافة كافيه جديد
              </button>
            )}
          </div>
        </header>

        {/* Toast Notices */}
        {notice && <div style={noticeToastStyle}>✨ {notice}</div>}
        {error && <div style={errorToastStyle}>⚠️ {error}</div>}

        <main style={{ padding: '18px 24px', maxWidth: 1440, width: '100%', minWidth: 0, boxSizing: 'border-box', overflowX: 'hidden' }}>
          {loading && (
            <div style={{ textAlign: 'center', padding: '60px 0', fontSize: 16, color: '#7c6858' }}>
              ⏳ جارٍ معالجة البيانات وتحميل العمليات الحية…
            </div>
          )}

          {/* ================================================================ */}
          {/* DEDICATED COMPREHENSIVE CAFE DETAILS PAGE */}
          {/* ================================================================ */}
          {!loading && selectedCafeDive && (
            <Suspense fallback={<div style={{ padding: 24, textAlign: 'center', color: '#7c6858' }}>جارٍ تحميل تفاصيل الكافيه...</div>}>
              <CafeDetailsView
                cafeDive={selectedCafeDive}
                onClose={() => setSelectedCafeDive(null)}
                onCollect={openCollectForCafe}
                onSuspend={(c) => setSuspendModalCafe(c)}
                onReactivate={handleReactivateCafe}
                onDelete={(c) => setDeleteModalCafe(c)}
                onRefresh={(params) => handleDeepDive(selectedCafeDive.cafe.id, params)}
              />
            </Suspense>
          )}

          {/* ================================================================ */}
          {/* TAB 1: THE COMMAND CENTER (الصفحة الأولى الشاملة) */}
          {/* ================================================================ */}
          {!loading && !selectedCafeDive && activeTab === 'marketing' && (
            <Suspense fallback={<div style={{ padding: 24, textAlign: 'center', color: '#7c6858' }}>جارٍ تحميل مركز التسويق...</div>}>
              <MarketingCenter />
            </Suspense>
          )}

          {!loading && !selectedCafeDive && activeTab === 'areas_onboarding' && (
            <Suspense fallback={<div style={{ padding: 24, textAlign: 'center', color: '#7c6858' }}>جارٍ تحميل المناطق والانضمام...</div>}>
              <AreasAndOnboardingTab
                onRefreshPlatform={() => loadData(true)}
                onNotify={(msg, isErr) => (isErr ? setError(msg) : notify(msg))}
              />
            </Suspense>
          )}

          {!loading && !selectedCafeDive && activeTab === 'overview' && overview && (
            <div style={{ display: 'grid', gap: 20 }}>
              {/* 1. TOP LIVE METRICS STRIP */}
              <div style={kpiGridStyle}>
                {/* Metric 1: Live Pulse */}
                <div style={kpiCardStyle}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span style={kpiLabelStyle}>متصلون بالمنصة الآن</span>
                    <span style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 10.5, color: '#15803d', fontWeight: 800, background: '#ecfdf5', padding: '2px 7px', borderRadius: 6 }}>
                      <span style={livePulseDotStyle} /> مباشر
                    </span>
                  </div>
                  <div style={{ fontSize: 24, fontWeight: 900, color: '#15803d', marginTop: 8 }}>
                    {overview.activeUsersNow} <span style={{ fontSize: 13, fontWeight: 700, color: '#15803d' }}>عميل</span>
                  </div>
                  <div style={{ fontSize: 11, color: '#16a34a', marginTop: 4, fontWeight: 600 }}>
                    موزعين على {overview.totalCafes} كافيهات
                  </div>
                </div>

                {/* Metric 2: Total GMV */}
                <div style={kpiCardStyle}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                    <span style={{ ...kpiLabelStyle, display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                      إجمالي المبيعات (GMV)
                      <MetricInfoTip
                        title="إجمالي مبيعات الكافيهات"
                        description="مجموع قيمة الأوردرات التي طلبها العملاء عبر التطبيق في كل الكافيهات (لا يشمل الأوردرات المرفوضة)."
                      />
                    </span>
                    <span style={{ fontSize: 10.5, color: '#7c6858', background: '#f5eee6', padding: '2px 7px', borderRadius: 6, fontWeight: 700 }}>
                      شامل
                    </span>
                  </div>
                  <div style={{ fontSize: 24, fontWeight: 900, color: '#251710', marginTop: 8 }}>
                    {overview.totalGmv?.toLocaleString()} <span style={{ fontSize: 13, fontWeight: 700, color: '#8c7b6d' }}>ج.م</span>
                  </div>
                  <div style={{ fontSize: 11, color: '#7c6858', marginTop: 4 }}>
                    عبر <strong>{overview.totalOrders}</strong> أوردر فعلي
                  </div>
                </div>

                {/* Metric 3: Platform Net Earnings */}
                <div style={{ ...kpiCardStyle, background: 'linear-gradient(180deg, #fffcf8 0%, #fff 100%)', borderColor: '#f0d7c2' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                    <span style={{ ...kpiLabelStyle, color: '#9a5327', display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                      عمولات المنصة من الأوردرات
                      <MetricInfoTip
                        title="عمولات ورسوم الأوردرات"
                        description="إجمالي النسبة المئوية + الرسم الثابت المستحق للمنصة عن كل أوردر حسب عقد كل كافيه (يضاف إليها الإيجار الشهري عند إصدار الفواتير)."
                      />
                    </span>
                    <span style={{ fontSize: 10.5, background: 'rgba(185,109,60,0.15)', color: '#b96d3c', padding: '2px 7px', borderRadius: 6, fontWeight: 800 }}>
                      أرباحي 💰
                    </span>
                  </div>
                  <div style={{ fontSize: 24, fontWeight: 900, color: '#b96d3c', marginTop: 8 }}>
                    {overview.totalPlatformEarnings?.toLocaleString()} <span style={{ fontSize: 13, fontWeight: 700, color: '#b96d3c' }}>ج.م</span>
                  </div>
                  <div style={{ fontSize: 11, color: '#166534', marginTop: 4, fontWeight: 700 }}>
                    عمولة نسبية + رسوم ثابتة للأوردرات
                  </div>
                </div>

                {/* Metric 4: Collected in Treasury */}
                <div style={kpiCardStyle}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                    <span style={{ ...kpiLabelStyle, display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                      المحصل بالخزينة
                      <MetricInfoTip
                        title="إجمالي الكاش المحصل فعلياً"
                        description="مجموع المبالغ النقدية (الكاش) اللي استلمتها فعلياً من الكافيهات واتسجلت بسندات قبض سارية (مطروحاً منها أي سند معكوس)."
                      />
                    </span>
                    <span style={{ fontSize: 10.5, color: '#15803d', background: '#ecfdf5', padding: '2px 7px', borderRadius: 6, fontWeight: 700 }}>
                      كاش
                    </span>
                  </div>
                  <div style={{ fontSize: 24, fontWeight: 900, color: '#15803d', marginTop: 8 }}>
                    {overview.totalCollected?.toLocaleString()} <span style={{ fontSize: 13, fontWeight: 700, color: '#15803d' }}>ج.م</span>
                  </div>
                  <div style={{ fontSize: 11, color: '#7c6858', marginTop: 4 }}>
                    دخل الخزينة كاش
                  </div>
                </div>

                {/* Metric 5: Outstanding */}
                <div style={kpiCardStyle}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                    <span style={{ ...kpiLabelStyle, display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                      مستحقات معلقة
                      <MetricInfoTip
                        title="المتبقي على الكافيهات"
                        description="إجمالي الفلوس المتبقية ليك عند الكافيهات من الفواتير الشهرية الصادرة ولم تُسدد بعد (إجمالي الفواتير الصادرة ناقص المسدد منها)."
                      />
                    </span>
                    <span style={{ fontSize: 10.5, color: overview.totalOutstanding > 0 ? '#dc2626' : '#15803d', background: overview.totalOutstanding > 0 ? '#fef2f2' : '#ecfdf5', padding: '2px 7px', borderRadius: 6, fontWeight: 700 }}>
                      مطالبات
                    </span>
                  </div>
                  <div style={{ fontSize: 24, fontWeight: 900, color: overview.totalOutstanding > 0 ? '#dc2626' : '#15803d', marginTop: 8 }}>
                    {overview.totalOutstanding?.toLocaleString()} <span style={{ fontSize: 13, fontWeight: 700, color: overview.totalOutstanding > 0 ? '#dc2626' : '#15803d' }}>ج.م</span>
                  </div>
                  <div style={{ fontSize: 11, color: '#7c6858', marginTop: 4 }}>
                    فواتير قيد السداد والتحصيل
                  </div>
                </div>
              </div>

              {/* 1B. BUSINESS INTELLIGENCE STRIP: MONTHLY RUN-RATE, MOM GROWTH, AOV */}
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 14 }}>
                <div style={{ ...kpiCardStyle, borderTop: '3px solid #166534' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                    <span style={{ ...kpiLabelStyle, display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                      الربح المتوقع للشهر الحالي
                      <MetricInfoTip
                        title="صافي دخلك المتوقع هذا الشهر"
                        description="عبارة عن: (مجموع الإيجارات الشهرية الثابتة لكل العقود النشطة) + (عمولات الأوردرات الفعلية من أول الشهر لحد النهاردة)."
                      />
                    </span>
                    <span style={{ fontSize: 10.5, background: '#f0fdf4', color: '#166534', padding: '2px 7px', borderRadius: 6, fontWeight: 800 }}>
                      تقديري للشهر
                    </span>
                  </div>
                  <div style={{ fontSize: 22, fontWeight: 900, color: '#166534', marginTop: 6 }}>
                    {(overview.currentMonthExpectedRevenue ?? 0).toLocaleString()} <span style={{ fontSize: 12.5, fontWeight: 700 }}>ج.م</span>
                  </div>
                  <div style={{ fontSize: 11, color: '#7c6858', marginTop: 4 }}>
                    إيجارات ({(overview.activeMonthlyRent ?? 0).toLocaleString()}) + عمولات ({(overview.currentMonthOrderFees ?? 0).toLocaleString()})
                  </div>
                </div>

                <div style={{ ...kpiCardStyle, borderTop: '3px solid #0284c7' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                    <span style={{ ...kpiLabelStyle, display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                      نمو الشهر الحالي عن السابق
                      <MetricInfoTip
                        title="مقارنة أداء الشهر الحالي بالشهر الماضي"
                        description="نسبة التغير في مبيعات وأوردرات الشهر الحالي حتى اليوم مقارنة بالفترة نفسها من الشهر السابق، مع مراعاة عدد أيام الشهر."
                      />
                    </span>
                    <span style={{ fontSize: 10.5, background: '#e0f2fe', color: '#0369a1', padding: '2px 7px', borderRadius: 6, fontWeight: 800 }}>
                      {overview.currentMonthOrders ?? 0} أوردر
                    </span>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'baseline', gap: 12, marginTop: 6 }}>
                    <span style={{
                      fontSize: 22,
                      fontWeight: 900,
                      color: overview.momGmvGrowthPct == null ? '#7c6858' : (overview.momGmvGrowthPct >= 0 ? '#166534' : '#dc2626')
                    }}>
                      {overview.momGmvGrowthPct == null ? '—' : `${overview.momGmvGrowthPct >= 0 ? '+' : ''}${overview.momGmvGrowthPct}%`}
                    </span>
                    <span style={{ fontSize: 11.5, color: '#7c6858', fontWeight: 700 }}>
                      في المبيعات ({(overview.currentMonthGmv ?? 0).toLocaleString()} ج.م)
                    </span>
                  </div>
                  <div style={{ fontSize: 11, color: '#7c6858', marginTop: 4 }}>
                    نمو الأوردرات: <strong>{overview.momOrdersGrowthPct == null ? 'لا توجد بيانات للشهر السابق' : `${overview.momOrdersGrowthPct >= 0 ? '+' : ''}${overview.momOrdersGrowthPct}%`}</strong>
                  </div>
                </div>

                <div style={{ ...kpiCardStyle, borderTop: '3px solid #b96d3c' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                    <span style={{ ...kpiLabelStyle, display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                      متوسط قيمة الأوردر
                      <MetricInfoTip
                        title="متوسط فاتورة الأوردر الواحد"
                        description="يعني العميل في المتوسط بيطلب بكام في الأوردر الواحد (إجمالي مبيعات التطبيق ÷ عدد الأوردرات الفعلية). كل ما زاد الرقم ده، عائدك من النسبة بيزيد."
                      />
                    </span>
                    <span style={{ fontSize: 10.5, background: '#fdf4ec', color: '#b96d3c', padding: '2px 7px', borderRadius: 6, fontWeight: 800 }}>
                      متوسط السلة
                    </span>
                  </div>
                  <div style={{ fontSize: 22, fontWeight: 900, color: '#251710', marginTop: 6 }}>
                    {(overview.averageOrderValue ?? 0).toLocaleString()} <span style={{ fontSize: 12.5, fontWeight: 700 }}>ج.م</span>
                  </div>
                  <div style={{ fontSize: 11, color: '#7c6858', marginTop: 4 }}>
                    محسوب من {overview.totalOrders ?? 0} أوردر فعلي
                  </div>
                </div>
              </div>

              {/* 2. QUICK SHORTCUT TO CAFES HUB */}
              <div style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                flexWrap: 'wrap',
                gap: 14,
                padding: '14px 20px',
                background: '#ffffff',
                borderRadius: 14,
                border: '1px solid #ebdcd0',
                boxShadow: '0 2px 8px rgba(35,23,15,0.03)'
              }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                  <div style={{
                    width: 36,
                    height: 36,
                    borderRadius: 10,
                    background: 'rgba(185,109,60,0.12)',
                    color: '#b96d3c',
                    display: 'grid',
                    placeItems: 'center',
                    fontSize: 18
                  }}>
                    ☕
                  </div>
                  <div>
                    <div style={{ fontWeight: 800, fontSize: 14, color: '#251710', display: 'flex', alignItems: 'center', gap: 8 }}>
                      <span>الكافيهات</span>
                      <span style={{ fontSize: 11, background: '#f5eee6', color: '#7c6858', padding: '2px 8px', borderRadius: 12, fontWeight: 700 }}>
                        {overview.totalCafes} كافيه مسجل
                      </span>
                    </div>
                    <div style={{ fontSize: 11.5, color: '#7c6858', marginTop: 2 }}>
                      عرض وإدارة كافة الكافيهات، الأسعار، العقود، والتحصيل المالي
                    </div>
                  </div>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <button
                    onClick={() => setShowOnboardModal(true)}
                    style={primaryActionBtnStyle}
                  >
                    + إضافة كافيه جديد
                  </button>

                  <button
                    onClick={() => setActiveTab('cafes')}
                    style={{
                      border: '1px solid #dccfc1',
                      borderRadius: 8,
                      padding: '8px 16px',
                      background: '#fff',
                      color: '#b96d3c',
                      fontWeight: 800,
                      fontSize: 12.5,
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      gap: 6,
                      fontFamily: 'Cairo, sans-serif'
                    }}
                  >
                    <span>فتح الكافيهات</span>
                    <span>←</span>
                  </button>
                </div>
              </div>

              {/* 3. PRODUCT SALES & PRICING INSIGHTS */}
              <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 1fr', gap: 20 }}>
                {/* Global Top 5 Products */}
                <div style={sectionBoxStyle}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
                    <h3 style={{ margin: 0, fontSize: 16, color: '#251710', fontWeight: 800 }}>
                      🏆 أكثر المنتجات مبيعاً خلال آخر 90 يومًا (Global Top 5)
                    </h3>
                    <span style={{ fontSize: 11, color: '#7c6858' }}>آخر 90 يومًا</span>
                  </div>

                  <table style={tableStyle}>
                    <thead>
                      <tr style={thRowStyle}>
                        <th style={thStyle}>المنتج</th>
                        <th style={thStyle}>الكافيه</th>
                        <th style={thStyle}>السعر</th>
                        <th style={thStyle}>الكمية المباعة</th>
                        <th style={thStyle}>إجمالي المبيعات</th>
                      </tr>
                    </thead>
                    <tbody>
                      {overview.topGlobalProducts?.map((p, idx) => (
                        <tr key={p.productId || idx} style={trStyle}>
                          <td style={tdStyle}>
                            <div style={{ fontWeight: 800, color: '#251710' }}>{p.productName}</div>
                          </td>
                          <td style={tdStyle}>
                            <span style={badgeCafeStyle}>{p.cafeName}</span>
                          </td>
                          <td style={tdStyle}>
                            <strong>{p.price} ج.م</strong>
                          </td>
                          <td style={tdStyle}>
                            <strong style={{ color: '#b96d3c' }}>{p.unitsSold} كوب</strong>
                          </td>
                          <td style={tdStyle}>
                            <strong style={{ color: '#166534' }}>{p.totalSales?.toLocaleString()} ج.م</strong>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Best Seller Per Cafe */}
                <div style={sectionBoxStyle}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
                    <h3 style={{ margin: 0, fontSize: 16, color: '#251710', fontWeight: 800 }}>
                      ☕ الأكثر مبيعًا داخل أفضل {overview.topPerCafeLimit || 10} كافيهات
                    </h3>
                    <span style={{ fontSize: 11, color: '#7c6858' }}>آخر 90 يومًا · بحد أقصى {overview.topPerCafeLimit || 10} كافيهات</span>
                  </div>

                  <div style={{ display: 'grid', gap: 10 }}>
                    {overview.topPerCafe?.map((entry) => (
                      <div
                        key={entry.cafeId}
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          padding: '12px 16px',
                          background: '#faf7f4',
                          borderRadius: 12,
                          border: '1px solid #ede4da'
                        }}
                      >
                        <div>
                          <div style={{ fontWeight: 800, fontSize: 14, color: '#251710' }}>
                            {entry.cafeName}
                          </div>
                          <div style={{ fontSize: 12, color: '#b96d3c', marginTop: 2, fontWeight: 700 }}>
                            {entry.productName}
                          </div>
                        </div>
                        <div style={{ textAlign: 'left' }}>
                          <div style={{ fontWeight: 800, color: '#166534', fontSize: 14 }}>
                            {entry.unitsSold} كوب مباع
                          </div>
                          <div style={{ fontSize: 11, color: '#7c6858' }}>
                            إجمالي: {entry.totalSales?.toLocaleString()} ج.م
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* 4. RECENT INVOICES & TREASURY SUMMARY */}
              <div style={sectionBoxStyle}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
                  <div>
                    <h3 style={{ margin: 0, fontSize: 16, color: '#251710', fontWeight: 800 }}>
                      📑 آخر الفواتير والمطالبات المالية الصادرة
                    </h3>
                    <p style={{ margin: '2px 0 0', fontSize: 12, color: '#7c6858' }}>
                      متابعة تحصيل اشتراكات الكافيهات ونسب الطلبات
                    </p>
                  </div>
                  <button
                    onClick={() => setActiveTab('billing')}
                    style={actionBtnStyle}
                  >
                    عرض كل الفواتير والخزينة ←
                  </button>
                </div>

                <table style={tableStyle}>
                  <thead>
                    <tr style={thRowStyle}>
                      <th style={thStyle}>رقم الفاتورة</th>
                      <th style={thStyle}>الكافيه</th>
                      <th style={thStyle}>الفترة</th>
                      <th style={thStyle}>الطلبات</th>
                      <th style={thStyle}>إجمالي المطالبة</th>
                      <th style={thStyle}>المسدد</th>
                      <th style={thStyle}>المتبقي</th>
                      <th style={thStyle}>الحالة</th>
                    </tr>
                  </thead>
                  <tbody>
                    {invoices.slice(0, 4).map((inv) => (
                      <tr key={inv.id} style={trStyle}>
                        <td style={tdStyle}><code>{inv.invoiceNumber}</code></td>
                        <td style={tdStyle}><strong>{inv.cafeName}</strong></td>
                        <td style={tdStyle}>{inv.periodStart} إلى {inv.periodEnd}</td>
                        <td style={tdStyle}>{inv.ordersCount} أوردر</td>
                        <td style={tdStyle}><strong style={{ color: '#b96d3c' }}>{inv.totalDue?.toLocaleString()} ج.م</strong></td>
                        <td style={tdStyle}><span style={{ color: '#166534', fontWeight: 700 }}>{inv.paid?.toLocaleString()} ج.م</span></td>
                        <td style={tdStyle}><strong style={{ color: inv.remaining > 0 ? '#dc2626' : '#555' }}>{inv.remaining?.toLocaleString()} ج.م</strong></td>
                        <td style={tdStyle}>
                          {inv.status === 'PAID' && <span style={activeBadgeStyle}>مدفوعة بالكامل</span>}
                          {inv.status === 'PARTIALLY_PAID' && <span style={{ ...activeBadgeStyle, background: '#fff3e0', color: '#e65100' }}>مدفوعة جزئياً</span>}
                          {inv.status === 'ISSUED' && <span style={{ ...activeBadgeStyle, background: '#f5f5f5', color: '#555' }}>قيد التحصيل</span>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* ================================================================ */}
          {/* TAB 2: CAFES MANAGEMENT & EXPANDED DIRECTORY */}
          {/* ================================================================ */}
          {showGlobalSearch && (
            <Suspense fallback={null}>
              <GlobalSearchModal
                open={showGlobalSearch}
                onClose={() => setShowGlobalSearch(false)}
                onSelectCafe={(c) => {
                  setActiveTab('cafes');
                  handleDeepDive(c.id);
                }}
                onSelectInvoice={(inv) => {
                  setSelectedCafeDive(null);
                  setActiveTab('billing');
                  setBillingSubTab('invoices');
                  setBillingSearch(inv.invoiceNumber || '');
                  setBillingPage(1);
                }}
                onSelectPayment={(p) => {
                  setSelectedCafeDive(null);
                  setActiveTab('billing');
                  setBillingSubTab('treasury');
                  setBillingSearch(p.receiptNumber || '');
                  setBillingPage(1);
                }}
                onSelectCampaign={() => {
                  setSelectedCafeDive(null);
                  setActiveTab('marketing');
                }}
              />
            </Suspense>
          )}
          {!loading && activeTab === 'cafes' && !selectedCafeDive && (
            <Suspense fallback={<div style={{ padding: 24, textAlign: 'center', color: '#7c6858' }}>جارٍ تحميل الكافيهات...</div>}>
              <CafesTab
                cafes={cafes}
                filteredCafes={filteredCafes}
                areas={areas}
                cafeTotalCount={cafeTotalCount}
                cafePage={cafePage}
                setCafePage={setCafePage}
                cafePageSize={25}
                cafeStatusFilter={cafeStatusFilter}
                setCafeStatusFilter={(v) => { setCafePage(1); setCafeStatusFilter(v); }}
                cafeSearch={cafeSearch}
                setCafeSearch={(v) => { setCafePage(1); setCafeSearch(v); }}
                cafeAreaFilter={cafeAreaFilter}
                setCafeAreaFilter={(v) => { setCafePage(1); setCafeAreaFilter(v); }}
                cafeSortBy={cafeSortBy}
                setCafeSortBy={setCafeSortBy}
                onDeepDive={(id) => handleDeepDive(id)}
                onCollectCafe={(c) => openCollectForCafe(c)}
                onReactivateCafe={(c) => handleReactivateCafe(c)}
                onSuspendCafe={(c) => setSuspendModalCafe(c)}
                onDeleteCafe={(c) => setDeleteModalCafe(c)}
                onToggleCafeVisibility={(c) => handleToggleCafeVisibility(c)}
              />
            </Suspense>
          )}

          {/* ================================================================ */}
          {/* TAB 3: BILLING, INVOICES & TREASURY */}
          {/* ================================================================ */}
          {!loading && !selectedCafeDive && activeTab === 'billing' && (
            <Suspense fallback={<div style={{ padding: 24, textAlign: 'center', color: '#7c6858' }}>جارٍ تحميل الخزينة...</div>}>
              <TreasuryTab
                treasurySummary={treasurySummary}
                invoices={invoices}
                payments={payments}
                cafes={cafes}
                billingSubTab={billingSubTab}
                setBillingSubTab={(tab) => { setBillingPage(1); setBillingSubTab(tab); }}
                billingSearch={billingSearch}
                setBillingSearch={(v) => { setBillingPage(1); setBillingSearch(v); }}
                billingCafeFilter={billingCafeFilter}
                setBillingCafeFilter={(v) => { setBillingPage(1); setBillingCafeFilter(v); }}
                billingStatusFilter={billingStatusFilter}
                setBillingStatusFilter={(v) => { setBillingPage(1); setBillingStatusFilter(v); }}
                billingMonthFilter={billingMonthFilter}
                setBillingMonthFilter={(v) => { setBillingPage(1); setBillingMonthFilter(v); }}
                allocationFilter={billingAllocationFilter}
                setAllocationFilter={(v) => { setBillingPage(1); setBillingAllocationFilter(v); }}
                dateFrom={billingDateFrom}
                setDateFrom={(v) => { setBillingPage(1); setBillingDateFrom(v); }}
                dateTo={billingDateTo}
                setDateTo={(v) => { setBillingPage(1); setBillingDateTo(v); }}
                billingPage={billingPage}
                setBillingPage={setBillingPage}
                totalCount={billingTotalCount}
                filteredInvoices={filteredInvoices}
                filteredPayments={filteredPayments}
                filteredContracts={filteredContracts}
                onSelectInvoice={(inv) => setSelectedInvoiceDetails(inv)}
                onCollectInvoice={(inv, remaining) => {
                  setCollectForm({
                    cafeId: inv.cafeId,
                    invoiceId: inv.id,
                    amount: remaining,
                    paymentMethod: 'CASH',
                    allocationType: 'FULL_SETTLEMENT',
                    monthsCovered: 1,
                    transactionRef: '',
                    notes: 'سداد مطالبة ' + inv.invoiceNumber + ' - ' + (inv.cafeNameAr || inv.cafeName || '')
                  });
                  setShowCollectModal(true);
                }}
                onCollectCafe={(c) => {
                  setCollectForm({
                    cafeId: c.cafeId,
                    invoiceId: '',
                    amount: Number(c.outstandingBalance || c.monthlyFee || 0),
                    paymentMethod: 'CASH',
                    allocationType: 'FULL_SETTLEMENT',
                    monthsCovered: 1,
                    transactionRef: '',
                    notes: 'تحصيل مستحقات ' + (c.cafeName || '')
                  });
                  setShowCollectModal(true);
                }}
                onViewReceipt={(p) => setSelectedReceiptVoucher(p)}
                onEditContract={(c) => {
                  const commVal = c.commissionBps != null
                    ? Number(c.commissionBps) / 100
                    : (c.commissionRate != null ? Number(c.commissionRate) : (parseFloat(String(c.commissionPercent || '0').replace('%', '')) || 0));
                  setEditingContract({ ...c, _commissionPct: commVal });
                }}
                onRefreshData={() => loadData(true)}
                onNotify={(msg, isErr) => (isErr ? setError(msg) : notify(msg))}
              />
            </Suspense>
          )}

          {/* ================================================================ */}
          {/* TAB 4: EARNINGS & FINANCIAL REPORTS */}
          {/* ================================================================ */}
          {!loading && !selectedCafeDive && activeTab === 'reports' && earningsData && (
            <Suspense fallback={<div style={{ padding: 24, textAlign: 'center', color: '#7c6858' }}>جارٍ تحميل التقارير...</div>}>
              <ReportsTab
                earningsData={earningsData}
                cafes={cafes}
                areas={areas}
                reportYear={reportYear}
                setReportYear={(v) => { setReportPage(1); setReportYear(v); }}
                reportMonth={reportMonth}
                setReportMonth={(v) => { setReportPage(1); setReportMonth(v); }}
                areaFilter={reportAreaFilter}
                setAreaFilter={(v) => { setReportPage(1); setReportAreaFilter(v); }}
                cafeFilter={reportCafeFilter}
                setCafeFilter={(v) => { setReportPage(1); setReportCafeFilter(v); }}
                reportPage={reportPage}
                setReportPage={setReportPage}
              />
            </Suspense>
          )}

          {/* ================================================================ */}
          {/* TAB 4.5: CUSTOMERS & PLATFORM MODERATION (BLOCKS) */}
          {/* ================================================================ */}
          {!loading && !selectedCafeDive && activeTab === 'customers_blocks' && (
            <TabErrorBoundary resetKey={activeTab}>
              <Suspense fallback={<div style={{ padding: 24, textAlign: 'center', color: '#7c6858' }}>جارٍ تحميل إدارة العملاء والحظر...</div>}>
                <PlatformCustomersTab notify={notify} />
              </Suspense>
            </TabErrorBoundary>
          )}

          {/* ================================================================ */}
          {/* TAB 5: THEME & UI STUDIO */}
          {/* ================================================================ */}
          {!loading && !selectedCafeDive && activeTab === 'studio' && (
            <TabErrorBoundary resetKey={`${activeTab}-${studioSubTab}`}>
              <Suspense fallback={<div style={{ padding: 24, textAlign: 'center', color: '#7c6858' }}>جارٍ تحميل استوديو الواجهات...</div>}>
                <StudioTab
                  ctx={{
                    studioSubTab, setStudioSubTab, themes, fonts, cafes, bannersList, bannerConfig, setBannerConfig, handleSaveBannerConfig, editingBannerId, setEditingBannerId,
                    heroBannerForm, setHeroBannerForm, searchForm, setSearchForm, appCopyForm, setAppCopyForm, offersScreenForm, setOffersScreenForm, studioOffersList, rewardsScreenForm, setRewardsScreenForm, cafesScreenForm, setCafesScreenForm, categoriesList, directoryFiltersList,
                    sectionsList, newFontName, setNewFontName, newFontFamily, setNewFontFamily, savingStudio,
                    showThemeModal, setShowThemeModal, themeForm, setThemeForm, uploadingSideImage,
                    handleOpenThemeModal, handleSetDefaultTheme, handleDeleteTheme, handleAddFont, handleDeleteFont,
                    handleActivateBanner, handleDeleteBanner, handleAddNewBanner, handleSaveHeroBanner, handleBannerImageUpload, handleToggleBannerVisibility,
                    handleSaveSearchConfig, handleSaveAppCopy, handleSaveOffersScreen, handleSaveRewardsScreen, handleSaveCafesScreen, handleAddCategory, handleUpdateCategory, handleRemoveCategory, handleSaveCategories,
                    handleAddDirectoryFilter, handleUpdateDirectoryFilter, handleRemoveDirectoryFilter, handleSaveDirectoryFilters,
                    handleToggleSection, handleMoveSection, handleUpdateSectionTitle, handleUpdateSectionField, handleUpdateSectionItemCount, handleSaveSections, handleSaveThemeSubmit,
                    sectionBoxStyle, primaryActionBtnStyle, actionBtnStyle, inputStyle, sortSelectStyle
                  }}
                />
              </Suspense>
            </TabErrorBoundary>
          )}

        </main>
      </div>

      {/* ==================================================================== */}
      {/* MODAL 2: ONBOARD NEW CAFE */}
      {/* ==================================================================== */}
      {showOnboardModal && (
        <div style={modalBackdropStyle}>
          <div style={{ ...modalCardStyle, maxWidth: 580, width: '100%', maxHeight: '92vh', overflowY: 'auto' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 18, borderBottom: '1px solid #f0e6dc', paddingBottom: 12 }}>
              <div>
                <h3 style={{ margin: 0, fontSize: 18, color: '#251710', fontWeight: 800 }}>إضافة كافيه جديد وتوثيق العقد</h3>
                <p style={{ margin: '4px 0 0', fontSize: 12, color: '#7a6a5d' }}>
                  إدخال بيانات الكافيه وتحديد شروط التعاقد والاشتراك ونسب الأرباح يدوياً
                </p>
              </div>
              <button onClick={() => setShowOnboardModal(false)} style={modalCloseBtnStyle}>✕</button>
            </div>

            <form onSubmit={handleOnboardSubmit} style={{ display: 'grid', gap: 14 }}>
              {/* القسم الأول: بيانات الكافيه والحساب */}
              <div style={{ display: 'grid', gap: 10 }}>
                <div style={{ fontSize: 13, fontWeight: 800, color: '#b96d3c', display: 'flex', alignItems: 'center', gap: 6 }}>
                  <span>🏪</span> بيانات الكافيه وحساب الدخول
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                  <label style={labelStyle}>
                    اسم الكافيه بالعربية *
                    <input required placeholder="مثال: سبيشالتي كافيه" value={onboardForm.nameAr} onChange={(e) => setOnboardForm({ ...onboardForm, nameAr: e.target.value })} style={inputStyle} />
                  </label>
                  <label style={labelStyle}>
                    اسم الكافيه بالإنجليزية
                    <input placeholder="مثال: Specialty Cafe" value={onboardForm.nameEn} onChange={(e) => setOnboardForm({ ...onboardForm, nameEn: e.target.value })} style={inputStyle} />
                  </label>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                  <label style={labelStyle}>
                    رقم هاتف الكافيه *
                    <input required placeholder="01012345678" value={onboardForm.phone} onChange={(e) => setOnboardForm({ ...onboardForm, phone: e.target.value })} style={inputStyle} />
                  </label>
                  <label style={labelStyle}>
                    هاتف المالك (للدخول باللوحة) *
                    <input required placeholder="01012345678" value={onboardForm.ownerPhone} onChange={(e) => setOnboardForm({ ...onboardForm, ownerPhone: e.target.value })} style={inputStyle} />
                  </label>
                </div>

                <label style={labelStyle}>
                  كلمة المرور لحساب مالك الكافيه *
                  <input required type="password" autoComplete="new-password" minLength={12} value={onboardForm.ownerPassword} onChange={(e) => setOnboardForm({ ...onboardForm, ownerPassword: e.target.value })} style={inputStyle} />
                </label>
              </div>

              {/* القسم الثاني: شروط التعاقد والاتفاق المالي */}
              <div style={{
                background: '#faf6f0',
                border: '1px solid #ebdccb',
                borderRadius: 14,
                padding: '14px 16px',
                display: 'grid',
                gap: 12
              }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <div style={{ fontSize: 13, fontWeight: 800, color: '#251710', display: 'flex', alignItems: 'center', gap: 6 }}>
                    <span>📜</span> شروط التعاقد ونموذج الأرباح
                  </div>
                  <span style={{ fontSize: 11, background: '#ebdccb', color: '#634832', padding: '2px 8px', borderRadius: 6, fontWeight: 700 }}>
                    تحديد يدوي مرن
                  </span>
                </div>

                {/* مدة العقد وسعر الاشتراك */}
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                  <label style={labelStyle}>
                    مدة العقد / الاشتراك
                    <select
                      value={onboardForm.durationMonths}
                      onChange={(e) => handleDurationChange(e.target.value)}
                      style={{ ...inputStyle, background: '#fff', cursor: 'pointer' }}
                    >
                      <option value={1}>شهر واحد (1 شهر)</option>
                      <option value={3}>3 شهور (ربع سنوي)</option>
                      <option value={6}>6 شهور (نصف سنوي)</option>
                      <option value={12}>سنة كاملة (12 شهر)</option>
                    </select>
                  </label>

                  <label style={labelStyle}>
                    سعر الاشتراك المتفق عليه للمدة (ج.م) *
                    <input
                      type="number"
                      required
                      min="0"
                      value={onboardForm.periodPrice}
                      onChange={(e) => setOnboardForm({ ...onboardForm, periodPrice: e.target.value })}
                      style={{ ...inputStyle, background: '#fff' }}
                    />
                    <span style={{ fontSize: 11, color: '#8c7662', display: 'block', marginTop: 3 }}>
                      {Number(onboardForm.durationMonths) > 1
                        ? `(يعادل ~ ${Math.round((Number(onboardForm.periodPrice) || 0) / (Number(onboardForm.durationMonths) || 1))} ج.م / شهرياً)`
                        : '(اشتراك شهري)'}
                    </span>
                  </label>
                </div>

                {/* مكسب المنصة على كل أوردر */}
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                  <label style={labelStyle}>
                    مكسب ثابت على كل أوردر (ج.م) *
                    <input
                      type="number"
                      step="0.5"
                      min="0"
                      required
                      placeholder="مثال: 2 أو 3"
                      value={onboardForm.fixedFee}
                      onChange={(e) => setOnboardForm({ ...onboardForm, fixedFee: e.target.value })}
                      style={{ ...inputStyle, background: '#fff' }}
                    />
                    <span style={{ fontSize: 11, color: '#8c7662', display: 'block', marginTop: 3 }}>
                      مبلغ ثابت يقتطع من كل طلب ناجح
                    </span>
                  </label>

                  <label style={labelStyle}>
                    نسبة مئوية من قيمة كل أوردر (%) *
                    <input
                      type="number"
                      step="0.1"
                      min="0"
                      max="100"
                      required
                      placeholder="مثال: 3"
                      value={onboardForm.commissionPercent}
                      onChange={(e) => setOnboardForm({ ...onboardForm, commissionPercent: e.target.value })}
                      style={{ ...inputStyle, background: '#fff' }}
                    />
                    <span style={{ fontSize: 11, color: '#8c7662', display: 'block', marginTop: 3 }}>
                      نسبة عمولة متغيرة من إجمالي الأوردر
                    </span>
                  </label>
                </div>

                {/* شريط ملخص الاتفاقية المباشر */}
                <div style={{
                  background: '#f3ece2',
                  border: '1px dashed #d5beaa',
                  borderRadius: 10,
                  padding: '9px 12px',
                  fontSize: 12,
                  color: '#5c3e26',
                  lineHeight: 1.6
                }}>
                  <strong>📌 ملخص الاتفاقية: </strong>
                  مدة العقد <strong>{Number(onboardForm.durationMonths) === 1 ? 'شهر واحد' : Number(onboardForm.durationMonths) === 3 ? '3 شهور' : Number(onboardForm.durationMonths) === 6 ? '6 شهور' : 'سنة كاملة'}</strong> بإجمالي <strong>{Number(onboardForm.periodPrice || 0).toLocaleString()} ج.م</strong>
                  {Number(onboardForm.durationMonths) > 1 && ` (بمعدل ~ ${Math.round((Number(onboardForm.periodPrice) || 0) / (Number(onboardForm.durationMonths) || 1))} ج.م/شهر)`}
                  {' + '}
                  مكسب المنصة: <strong>{Number(onboardForm.fixedFee) || 0} ج.م</strong>
                  {Number(onboardForm.commissionPercent) > 0 ? ` + نسبة ${onboardForm.commissionPercent}%` : ''}
                  {' عن كل أوردر مكتمل.'}
                </div>
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 6 }}>
                <button type="button" onClick={() => setShowOnboardModal(false)} style={actionBtnStyle}>إلغاء</button>
                <button type="submit" style={primaryActionBtnStyle}>حفظ وإضافة الكافيه وتوثيق العقد ✓</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ==================================================================== */}
      {/* MODAL 3: COLLECT PAYMENT & RESET ORDERS */}
      {/* ==================================================================== */}
      {showCollectModal && (() => {
        const currentCollectCafe = cafes.find(c => c.id === collectForm.cafeId) || cafes[0] || {};
        const fixedFee = Number(currentCollectCafe.contract?.fixedFeePerOrder ?? 0);
        const commRate = currentCollectCafe.contract?.commissionRate || '0%';
        const monthlyFee = Number(currentCollectCafe.contract?.monthlyFee ?? 0);

        // إذا كان التحصيل مرتبط بفاتورة محددة، نجيب بيانات الفاتورة مش الكافيه الحي
        const linkedInvoice = collectForm.invoiceId
          ? invoices.find(i => i.id === collectForm.invoiceId || i.invoiceNumber === collectForm.invoiceId)
          : null;

        // عدد الأوردرات: من الفاتورة لو مرتبط بيها، أو من الكافيه الحي
        const uncollectedOrders = linkedInvoice
          ? Number(linkedInvoice.ordersCount || 0)
          : Number(currentCollectCafe.ordersCount || 0);

        // مستحق الأوردرات: من المتبقي بالفاتورة لو مرتبط، أو حساب حي
        const calculatedOrdersFee = linkedInvoice
          ? Number(linkedInvoice.remaining || linkedInvoice.totalDue || 0)
          : (Number(currentCollectCafe.platformRevenue) > 0
            ? Number(currentCollectCafe.platformRevenue)
            : Math.round(uncollectedOrders * fixedFee));

        return (
          <div style={modalBackdropStyle}>
            <div style={{ ...modalCardStyle, maxWidth: 580, width: '100%', maxHeight: '92vh', overflowY: 'auto' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 16, borderBottom: '1px solid #f0e6dc', paddingBottom: 12 }}>
                <div>
                  <h3 style={{ margin: 0, fontSize: 18, color: '#251710', fontWeight: 800 }}>💵 تسجيل تحصيل دفعة وتوثيق الإيصال</h3>
                  <p style={{ margin: '4px 0 0', fontSize: 12, color: '#7a6a5d' }}>
                    تحديد بنود التحصيل (عمولة الأوردرات أو إيجار شهري) مع تصفير عداد الطلبات تلقائياً للدورة الجديدة
                  </p>
                </div>
                <button onClick={() => setShowCollectModal(false)} style={modalCloseBtnStyle}>✕</button>
              </div>

              <form onSubmit={handleCollectSubmit} style={{ display: 'grid', gap: 14 }}>
                {/* 1. اختيار الكافيه */}
                <label style={labelStyle}>
                  الكافيه المراد التحصيل منه *
                  <select
                    value={collectForm.cafeId}
                    onChange={(e) => handleCafeChangeInCollect(e.target.value)}
                    style={{ ...inputStyle, background: '#fff', cursor: 'pointer', fontWeight: 700 }}
                  >
                    {cafes.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.nameAr} ({c.nameEn || c.id})
                      </option>
                    ))}
                  </select>
                </label>

                {collectForm.invoiceId && (
                  <div style={{ background: '#ecfdf5', border: '1px solid #a7f3d0', borderRadius: 8, padding: '8px 12px', fontSize: 13, color: '#065f46', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                    <span>🔗 <strong>التحصيل مرتبط بفاتورة محددة:</strong> سيتم تسوية الفاتورة وتحديث حالتها بالداتابيز فوراً</span>
                    <button
                      type="button"
                      onClick={() => setCollectForm(prev => ({ ...prev, invoiceId: '' }))}
                      style={{ border: 'none', background: 'transparent', color: '#047857', cursor: 'pointer', fontSize: 12, textDecoration: 'underline', fontWeight: 700 }}
                    >
                      إلغاء التخصيص
                    </button>
                  </div>
                )}

                {/* 2. بطاقة الوضع المالي */}
                {linkedInvoice ? (
                  /* لو مرتبط بفاتورة: نعرض بيانات الفاتورة بالظبط */
                  <div style={{
                    background: '#fdf8ec',
                    border: '2px solid #f59e0b',
                    borderRadius: 12,
                    padding: '12px 14px',
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))',
                    gap: 10
                  }}>
                    <div>
                      <span style={{ fontSize: 11, color: '#8c7662', display: 'block' }}>📋 رقم الفاتورة</span>
                      <strong style={{ fontSize: 13, color: '#251710' }}>{linkedInvoice.invoiceNumber}</strong>
                    </div>
                    <div>
                      <span style={{ fontSize: 11, color: '#8c7662', display: 'block' }}>📦 عدد الأوردرات</span>
                      <strong style={{ fontSize: 14, color: '#b96d3c' }}>{uncollectedOrders} أوردر</strong>
                      <span style={{ fontSize: 10, color: '#9d8876', display: 'block' }}>إجمالي مبيعات: {Number(linkedInvoice.grossOrders || 0).toLocaleString()} ج.م</span>
                    </div>
                    <div>
                      <span style={{ fontSize: 11, color: '#8c7662', display: 'block' }}>💰 المستحق الأصلي</span>
                      <strong style={{ fontSize: 14, color: '#251710' }}>{Number(linkedInvoice.totalDue || 0).toLocaleString()} ج.م</strong>
                    </div>
                    <div>
                      <span style={{ fontSize: 11, color: '#8c7662', display: 'block' }}>✅ المسدد حتى الآن</span>
                      <strong style={{ fontSize: 14, color: '#166534' }}>{Number(linkedInvoice.paid || 0).toLocaleString()} ج.م</strong>
                    </div>
                    <div>
                      <span style={{ fontSize: 11, color: '#8c7662', display: 'block' }}>🔴 المتبقي مطلوب</span>
                      <strong style={{ fontSize: 16, color: '#dc2626' }}>{Number(linkedInvoice.remaining || 0).toLocaleString()} ج.م</strong>
                    </div>
                  </div>
                ) : (
                  /* لو تحصيل جديد: نعرض بيانات الكافيه الحية */
                  <div style={{
                    background: '#fbf8f4',
                    border: '1px solid #ebdccb',
                    borderRadius: 12,
                    padding: '12px 14px',
                    display: 'grid',
                    gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))',
                    gap: 10
                  }}>
                    <div>
                      <span style={{ fontSize: 11, color: '#8c7662', display: 'block' }}>الطلبات غير المحصلة</span>
                      <strong style={{ fontSize: 14, color: uncollectedOrders > 0 ? '#b96d3c' : '#166534' }}>
                        {uncollectedOrders} أوردر
                      </strong>
                      <span style={{ fontSize: 10, color: '#9d8876', display: 'block' }}>({fixedFee} ج.م/طلب {commRate ? `+ ${commRate}` : ''})</span>
                    </div>

                    <div>
                      <span style={{ fontSize: 11, color: '#8c7662', display: 'block' }}>مستحق الأوردرات</span>
                      <strong style={{ fontSize: 14, color: calculatedOrdersFee > 0 ? '#b96d3c' : '#166534' }}>
                        {calculatedOrdersFee.toLocaleString()} ج.م
                      </strong>
                      <span style={{ fontSize: 10, color: '#9d8876', display: 'block' }}>أرباح طلبات معلقة</span>
                    </div>

                    <div>
                      <span style={{ fontSize: 11, color: '#8c7662', display: 'block' }}>اشتراك العقد</span>
                      <strong style={{ fontSize: 14, color: '#251710' }}>
                        {monthlyFee.toLocaleString()} ج.م
                      </strong>
                      <span style={{ fontSize: 10, color: '#9d8876', display: 'block' }}>إيجار شهري ثابت</span>
                    </div>
                  </div>
                )}

                {/* 3. بند التحصيل المطلوب */}
                <div style={{ display: 'grid', gap: 8 }}>
                  <span style={labelStyle}>اختر بند التحصيل المطلوب *</span>
                  <div style={{ display: 'grid', gap: 8 }}>
                    {/* لو مرتبط بفاتورة: نعرض خيار سداد الفاتورة كاملاً مع المبلغ الصح */}
                    {linkedInvoice ? (
                      <>
                        {/* خيار 1: سداد المتبقي من الفاتورة (الأهم) */}
                        <div
                          onClick={() => setCollectForm(prev => ({ ...prev, allocationType: 'FULL_SETTLEMENT', amount: Number(linkedInvoice.remaining || 0) }))}
                          style={{
                            border: collectForm.allocationType === 'FULL_SETTLEMENT' ? '2px solid #166534' : '1px solid #a7f3d0',
                            background: collectForm.allocationType === 'FULL_SETTLEMENT' ? '#ecfdf5' : '#f0fdf4',
                            borderRadius: 10,
                            padding: '10px 14px',
                            cursor: 'pointer',
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            transition: 'all 0.15s ease'
                          }}
                        >
                          <div>
                            <div style={{ fontWeight: 800, fontSize: 13, color: '#065f46', display: 'flex', alignItems: 'center', gap: 6 }}>
                              <span>✅</span> سداد المتبقي من الفاتورة (موصى به)
                              <span style={{ fontSize: 10.5, background: '#dcfce7', color: '#15803d', padding: '1px 7px', borderRadius: 6, fontWeight: 700 }}>
                                تسوية كاملة ✓
                              </span>
                            </div>
                            <div style={{ fontSize: 11, color: '#047857', marginTop: 3 }}>
                              سداد المتبقي <strong>{Number(linkedInvoice.remaining || 0).toLocaleString()} ج.م</strong> من أصل <strong>{Number(linkedInvoice.totalDue || 0).toLocaleString()} ج.م</strong> إجمالي الفاتورة
                            </div>
                          </div>
                          <strong style={{ fontSize: 16, color: '#166534' }}>
                            {Number(linkedInvoice.remaining || 0).toLocaleString()} ج.م
                          </strong>
                        </div>

                        {/* خيار 2: دفعة جزئية */}
                        <div
                          onClick={() => setCollectForm(prev => ({ ...prev, allocationType: 'ORDER_FEES', amount: '' }))}
                          style={{
                            border: collectForm.allocationType === 'ORDER_FEES' ? '2px solid #b96d3c' : '1px solid #dccfc1',
                            background: collectForm.allocationType === 'ORDER_FEES' ? '#faf3ed' : '#fff',
                            borderRadius: 10,
                            padding: '10px 14px',
                            cursor: 'pointer',
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            transition: 'all 0.15s ease'
                          }}
                        >
                          <div>
                            <div style={{ fontWeight: 800, fontSize: 13, color: '#251710', display: 'flex', alignItems: 'center', gap: 6 }}>
                              <span>💰</span> دفعة جزئية على حساب الفاتورة
                            </div>
                            <div style={{ fontSize: 11, color: '#7a6a5d', marginTop: 3 }}>
                              سداد مبلغ أقل من المتبقي — ستصبح الفاتورة "مدفوعة جزئياً"
                            </div>
                          </div>
                          <span style={{ fontSize: 12, color: '#8c7662' }}>تحديد يدوي</span>
                        </div>
                      </>
                    ) : (
                      <>
                        {/* خيار 1: عمولة الأوردرات */}
                        <div
                          onClick={() => handleAllocationTypeChange('ORDER_FEES')}
                          style={{
                            border: collectForm.allocationType === 'ORDER_FEES' ? '2px solid #b96d3c' : '1px solid #dccfc1',
                            background: collectForm.allocationType === 'ORDER_FEES' ? '#faf3ed' : '#fff',
                            borderRadius: 10,
                            padding: '10px 14px',
                            cursor: 'pointer',
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            transition: 'all 0.15s ease'
                          }}
                        >
                          <div>
                            <div style={{ fontWeight: 800, fontSize: 13, color: '#251710', display: 'flex', alignItems: 'center', gap: 6 }}>
                              <span>📦</span> عمولة وأرباح الأوردرات فقط
                              <span style={{ fontSize: 10.5, background: '#dcfce7', color: '#15803d', padding: '1px 7px', borderRadius: 6, fontWeight: 700 }}>
                                تصفير الأوردرات ✓
                              </span>
                            </div>
                            <div style={{ fontSize: 11, color: '#7a6a5d', marginTop: 3 }}>
                              تحصيل عمولة <strong>{uncollectedOrders} أوردر</strong> وتصفير العداد إلى (0 طلب) للدورة القادمة
                            </div>
                          </div>
                          <strong style={{ fontSize: 14, color: '#b96d3c' }}>
                            {calculatedOrdersFee.toLocaleString()} ج.م
                          </strong>
                        </div>

                        {/* خيار 2: إيجار / اشتراك شهري */}
                        <div
                          onClick={() => handleAllocationTypeChange('MONTHLY_RENT')}
                          style={{
                            border: collectForm.allocationType === 'MONTHLY_RENT' ? '2px solid #b96d3c' : '1px solid #dccfc1',
                            background: collectForm.allocationType === 'MONTHLY_RENT' ? '#faf3ed' : '#fff',
                            borderRadius: 10,
                            padding: '10px 14px',
                            cursor: 'pointer',
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            transition: 'all 0.15s ease'
                          }}
                        >
                          <div>
                            <div style={{ fontWeight: 800, fontSize: 13, color: '#251710', display: 'flex', alignItems: 'center', gap: 6 }}>
                              <span>🏢</span> اشتراك / إيجار العقد الشهري
                            </div>
                            <div style={{ fontSize: 11, color: '#7a6a5d', marginTop: 3 }}>
                              سداد قيمة اشتراك المنصة الشهري وتوثيق الإيصال بالخزينة
                            </div>
                          </div>
                          <strong style={{ fontSize: 14, color: '#251710' }}>
                            {(monthlyFee * Number(collectForm.monthsCovered || 1)).toLocaleString()} ج.م
                          </strong>
                        </div>

                        {/* خيار 3: تحصيل شامل (اشتراك + أوردرات) */}
                        <div
                          onClick={() => handleAllocationTypeChange('FULL_SETTLEMENT')}
                          style={{
                            border: collectForm.allocationType === 'FULL_SETTLEMENT' ? '2px solid #b96d3c' : '1px solid #dccfc1',
                            background: collectForm.allocationType === 'FULL_SETTLEMENT' ? '#faf3ed' : '#fff',
                            borderRadius: 10,
                            padding: '10px 14px',
                            cursor: 'pointer',
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            transition: 'all 0.15s ease'
                          }}
                        >
                          <div>
                            <div style={{ fontWeight: 800, fontSize: 13, color: '#251710', display: 'flex', alignItems: 'center', gap: 6 }}>
                              <span>💎</span> تحصيل شامل (اشتراك العقد + عمولة الأوردرات)
                              <span style={{ fontSize: 10.5, background: '#dcfce7', color: '#15803d', padding: '1px 7px', borderRadius: 6, fontWeight: 700 }}>
                                تسوية وتصفير ✓
                              </span>
                            </div>
                            <div style={{ fontSize: 11, color: '#7a6a5d', marginTop: 3 }}>
                              سداد إيجار الشهر + عمولة {uncollectedOrders} أوردر وتصفير عداد الطلبات دفعة واحدة
                            </div>
                          </div>
                          <strong style={{ fontSize: 14, color: '#166534' }}>
                            {(calculatedOrdersFee + (monthlyFee * Number(collectForm.monthsCovered || 1))).toLocaleString()} ج.م
                          </strong>
                        </div>

                        {/* خيار 4: مبلغ مخصص */}
                        <div
                          onClick={() => handleAllocationTypeChange('CUSTOM')}
                          style={{
                            border: collectForm.allocationType === 'CUSTOM' ? '2px solid #b96d3c' : '1px solid #dccfc1',
                            background: collectForm.allocationType === 'CUSTOM' ? '#faf3ed' : '#fff',
                            borderRadius: 10,
                            padding: '10px 14px',
                            cursor: 'pointer',
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            transition: 'all 0.15s ease'
                          }}
                        >
                          <div>
                            <div style={{ fontWeight: 800, fontSize: 13, color: '#251710', display: 'flex', alignItems: 'center', gap: 6 }}>
                              <span>✍️</span> مبلغ مخصص / دفعة نقدية أخرى
                            </div>
                            <div style={{ fontSize: 11, color: '#7a6a5d', marginTop: 3 }}>
                              كتابة أي مبلغ يدوي متفق عليه
                            </div>
                          </div>
                          <span style={{ fontSize: 12, color: '#8c7662' }}>تحديد يدوي</span>
                        </div>
                      </>
                    )}
                  </div>
                </div>

                {/* 4. المبلغ المحصل وعدد الشهور */}
                <div style={{ display: 'grid', gridTemplateColumns: (collectForm.allocationType === 'MONTHLY_RENT' || collectForm.allocationType === 'FULL_SETTLEMENT') ? '1.2fr 0.8fr' : '1fr', gap: 10 }}>
                  <label style={labelStyle}>
                    المبلغ المحصل الفعلي (ج.م) *
                    <input
                      required
                      type="number"
                      step="any"
                      min="1"
                      placeholder="المبلغ بالجنية"
                      value={collectForm.amount}
                      onChange={(e) => setCollectForm({ ...collectForm, amount: e.target.value })}
                      style={{ ...inputStyle, background: '#fff', fontSize: 15, fontWeight: 800, color: '#166534' }}
                    />
                  </label>

                  {(collectForm.allocationType === 'MONTHLY_RENT' || collectForm.allocationType === 'FULL_SETTLEMENT') && (
                    <label style={labelStyle}>
                      عدد الشهور المغطاة
                      <select
                        value={collectForm.monthsCovered}
                        onChange={(e) => {
                          const m = Number(e.target.value);
                          const baseRent = monthlyFee * m;
                          const total = collectForm.allocationType === 'FULL_SETTLEMENT' ? calculatedOrdersFee + baseRent : baseRent;
                          setCollectForm(prev => ({ ...prev, monthsCovered: m, amount: total }));
                        }}
                        style={{ ...inputStyle, background: '#fff', cursor: 'pointer' }}
                      >
                        <option value={1}>شهر واحد (1)</option>
                        <option value={2}>شهران (2)</option>
                        <option value={3}>3 شهور (ربع سنوي)</option>
                        <option value={6}>6 شهور (نصف سنوي)</option>
                        <option value={12}>سنة كاملة (12)</option>
                      </select>
                    </label>
                  )}
                </div>

                {/* 5. طريقة الدفع ورقم الإيصال */}
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                  <label style={labelStyle}>
                    طريقة الدفع
                    <input
                      readOnly
                      value="💵 كاش مباشر (نقدي)"
                      style={{ ...inputStyle, background: '#f8f4ee', color: '#166534', fontWeight: 800, cursor: 'default' }}
                    />
                  </label>

                  <label style={labelStyle}>
                    رقم الإيصال / المرجع (اختياري)
                    <input
                      placeholder="رقم الإيصال الورقي إن وجد"
                      value={collectForm.transactionRef}
                      onChange={(e) => setCollectForm({ ...collectForm, transactionRef: e.target.value })}
                      style={{ ...inputStyle, background: '#fff' }}
                    />
                  </label>
                </div>

                {/* 6. ملاحظات التحصيل */}
                <label style={labelStyle}>
                  ملاحظات التحصيل والتسوية
                  <input
                    placeholder="ملاحظات توثيق الدفعة"
                    value={collectForm.notes}
                    onChange={(e) => setCollectForm({ ...collectForm, notes: e.target.value })}
                    style={{ ...inputStyle, background: '#fff' }}
                  />
                </label>

                {/* 7. شريط الأثر المباشر في السيستم (Live System Impact) */}
                {(collectForm.allocationType === 'ORDER_FEES' || collectForm.allocationType === 'FULL_SETTLEMENT') ? (
                  <div style={{
                    background: '#f0fdf4',
                    border: '1px solid #bbf7d0',
                    borderRadius: 10,
                    padding: '10px 12px',
                    fontSize: 12,
                    color: '#166534',
                    lineHeight: 1.6
                  }}>
                    <strong>⚡ تصفير الأوردرات: </strong>
                    عند تأكيد هذا التحصيل، سيتم تحصيل <strong>{Number(collectForm.amount || 0).toLocaleString()} ج.م</strong>، وتصفير عداد الأوردرات لهذا الكافيه ليعود إلى <strong>(0 طلب)</strong>، وستبدأ الأوردرات الجديدة في الحساب من الصفر لحظياً.
                  </div>
                ) : (
                  <div style={{
                    background: '#f8fafc',
                    border: '1px solid #e2e8f0',
                    borderRadius: 10,
                    padding: '10px 12px',
                    fontSize: 12,
                    color: '#334155',
                    lineHeight: 1.6
                  }}>
                    <strong>ℹ️ توثيق الخزينة: </strong>
                    سيتم إصدار إيصال تحصيل رسمي بمبلغ <strong>{Number(collectForm.amount || 0).toLocaleString()} ج.م</strong> وإيداعه في الخزينة المالية للمنصة.
                  </div>
                )}

                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 4 }}>
                  <button type="button" onClick={() => setShowCollectModal(false)} style={actionBtnStyle}>إلغاء</button>
                  <button type="submit" style={primaryActionBtnStyle}>
                    {(collectForm.allocationType === 'ORDER_FEES' || collectForm.allocationType === 'FULL_SETTLEMENT')
                      ? 'تأكيد التحصيل وتصفير الأوردرات ✓'
                      : 'تأكيد التحصيل وإصدار الإيصال ✓'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        );
      })()}

      {/* ==================================================================== */}
      {/* MODAL 4: SUSPEND CAFE */}
      {/* ==================================================================== */}
      {suspendModalCafe && (
        <div style={modalBackdropStyle}>
          <div style={modalCardStyle}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <h3 style={{ margin: 0, fontSize: 18, color: '#b91c1c', fontWeight: 800 }}>
                إيقاف وتجميد كافيه: {suspendModalCafe.nameAr}
              </h3>
              <button onClick={() => setSuspendModalCafe(null)} style={modalCloseBtnStyle}>✕</button>
            </div>
            <p style={{ fontSize: 13, color: '#555', margin: '0 0 14px', lineHeight: 1.6 }}>
              تجميد الكافيه سيخفيه فوراً من تطبيق العملاء ويمنع استلام طلبات جديدة حتى إعادة التنشيط.
            </p>
            <label style={labelStyle}>
              سبب الإيقاف المؤقت:
              <textarea
                required
                rows={3}
                placeholder="مثال: تأخر في سداد المستحقات الشهرية أو أعمال صيانة"
                value={suspendReason}
                onChange={(e) => setSuspendReason(e.target.value)}
                style={{ ...inputStyle, resize: 'vertical' }}
              />
            </label>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 14 }}>
              <button type="button" onClick={() => setSuspendModalCafe(null)} style={actionBtnStyle}>إلغاء</button>
              <button type="button" onClick={handleSuspendCafe} style={{ ...primaryActionBtnStyle, background: '#b91c1c' }}>
                تأكيد الإيقاف والتجميد ⏸
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ==================================================================== */}
      {/* MODAL 5: CONFIRM DELETE CAFE */}
      {/* ==================================================================== */}
      {deleteModalCafe && (
        <div style={modalBackdropStyle}>
          <div style={modalCardStyle}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <h3 style={{ margin: 0, fontSize: 18, color: '#dc2626', fontWeight: 800 }}>
                حذف الكافيه نهائياً: {deleteModalCafe.nameAr}
              </h3>
              <button onClick={() => setDeleteModalCafe(null)} style={modalCloseBtnStyle}>✕</button>
            </div>
            <div style={{ background: '#fef2f2', border: '1px solid #fecaca', borderRadius: 10, padding: 12, marginBottom: 14 }}>
              <div style={{ color: '#991b1b', fontWeight: 800, fontSize: 13 }}>⚠️ تحذير أمني هام:</div>
              <div style={{ color: '#b91c1c', fontSize: 12, marginTop: 4, lineHeight: 1.6 }}>
                سيتم مسح بيانات الكافيه بالكامل من قاعدة البيانات العلائقية (قائمة المنتجات، حساب المالك، العقود، والتقارير). هذا الإجراء لا يمكن الرجوع عنه!
              </div>
            </div>
            <p style={{ fontSize: 13, color: '#374151', margin: '0 0 16px' }}>
              هل أنت متأكد تماماً من رغبتك في حذف <strong>{deleteModalCafe.nameAr}</strong>؟
            </p>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
              <button type="button" onClick={() => setDeleteModalCafe(null)} style={actionBtnStyle}>تراجع</button>
              <button type="button" onClick={handleDeleteCafe} style={{ ...primaryActionBtnStyle, background: '#dc2626' }}>
                نعم، احذف الكافيه نهائياً 🗑️
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ==================================================================== */}
      {/* MODAL 6: INVOICE DETAILS BREAKDOWN */}
      {/* ==================================================================== */}
      {selectedInvoiceDetails && (
        <div style={modalBackdropStyle}>
          <div style={{ ...modalCardStyle, maxWidth: 640 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
              <div>
                <h3 style={{ margin: 0, fontSize: 18, color: '#251710', fontWeight: 800 }}>
                  تفاصيل المطالبة: {selectedInvoiceDetails.invoiceNumber}
                </h3>
                <span style={{ fontSize: 12, color: '#7c6858' }}>
                  كافيه {selectedInvoiceDetails.cafeName} · عن الفترة من {selectedInvoiceDetails.periodStart} إلى {selectedInvoiceDetails.periodEnd}
                </span>
              </div>
              <button onClick={() => setSelectedInvoiceDetails(null)} style={modalCloseBtnStyle}>✕</button>
            </div>

            {/* Quick Financial Summary */}
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 10, background: '#fdf9f5', border: '1px solid #ebdcd0', borderRadius: 10, padding: 12, marginBottom: 16 }}>
              <div>
                <span style={{ fontSize: 11, color: '#7c6858', display: 'block' }}>إجمالي المستحق</span>
                <strong style={{ fontSize: 16, color: '#b96d3c' }}>
                  {selectedInvoiceDetails.totalDue?.toLocaleString()} ج.م
                </strong>
              </div>
              <div>
                <span style={{ fontSize: 11, color: '#7c6858', display: 'block' }}>المسدد</span>
                <strong style={{ fontSize: 16, color: '#166534' }}>
                  {selectedInvoiceDetails.paid?.toLocaleString()} ج.م
                </strong>
              </div>
              <div>
                <span style={{ fontSize: 11, color: '#7c6858', display: 'block' }}>المتبقي المطلوب</span>
                <strong style={{ fontSize: 16, color: selectedInvoiceDetails.remaining > 0 ? '#dc2626' : '#166534' }}>
                  {selectedInvoiceDetails.remaining?.toLocaleString()} ج.م
                </strong>
              </div>
            </div>

            {/* Line Items Breakdown */}
            <h4 style={{ margin: '0 0 10px', fontSize: 14, color: '#251710', fontWeight: 800 }}>
              تفقيط بنود الفاتورة والشروط المطبقة:
            </h4>
            <div style={{ border: '1px solid #ebdcd0', borderRadius: 8, overflow: 'hidden', marginBottom: 16 }}>
              <table style={{ ...tableStyle, fontSize: 12 }}>
                <thead>
                  <tr style={{ background: '#f5eee6', borderBottom: '1px solid #ebdcd0' }}>
                    <th style={{ padding: '8px 10px', color: '#555' }}>البند</th>
                    <th style={{ padding: '8px 10px', color: '#555' }}>الوصف والاحتساب</th>
                    <th style={{ padding: '8px 10px', color: '#555', textAlign: 'left' }}>المبلغ</th>
                  </tr>
                </thead>
                <tbody>
                  {(selectedInvoiceDetails.lines && selectedInvoiceDetails.lines.length > 0) ? (
                    selectedInvoiceDetails.lines.map((line, idx) => (
                      <tr key={idx} style={{ borderBottom: '1px solid #f0e6dc' }}>
                        <td style={{ padding: '8px 10px' }}>
                          <span style={{ fontWeight: 700, color: '#251710' }}>
                            {line.type === 'MONTHLY_RENT' ? '🏢 إيجار شهري' : line.type === 'COMMISSION' ? '📊 عمولة طلبات' : line.type === 'FIXED_PER_ORDER' ? '📦 رسوم أوردرات' : line.type}
                          </span>
                        </td>
                        <td style={{ padding: '8px 10px', color: '#666' }}>{line.description}</td>
                        <td style={{ padding: '8px 10px', textAlign: 'left', fontWeight: 800, color: '#b96d3c' }}>
                          {line.amount?.toLocaleString()} ج.م
                        </td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan={3} style={{ padding: '12px', textAlign: 'center', color: '#888' }}>
                        تتضمن اشتراك المنصة الشهري وعمولة {selectedInvoiceDetails.ordersCount} أوردر مسجل.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
              <button
                type="button"
                onClick={() => setSelectedInvoiceDetails(null)}
                style={actionBtnStyle}
              >
                إغلاق
              </button>
              {selectedInvoiceDetails.remaining > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    const inv = selectedInvoiceDetails;
                    setSelectedInvoiceDetails(null);
                    setCollectForm({
                      cafeId: inv.cafeId,
                      invoiceId: inv.id,
                      amount: inv.remaining,
                      paymentMethod: 'CASH',
                      allocationType: 'FULL_SETTLEMENT',
                      monthsCovered: 1,
                      transactionRef: '',
                      notes: `سداد مطالبة ${inv.invoiceNumber} - ${inv.cafeNameAr || ''}`
                    });
                    setShowCollectModal(true);
                  }}
                  style={primaryActionBtnStyle}
                >
                  💵 سداد هذه المطالبة الآن ({selectedInvoiceDetails.remaining?.toLocaleString()} ج.م)
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ==================================================================== */}
      {/* MODAL 7: OFFICIAL PAYMENT RECEIPT VOUCHER */}
      {/* ==================================================================== */}
      {selectedReceiptVoucher && (
        <div style={modalBackdropStyle}>
          <div style={{ ...modalCardStyle, maxWidth: 580, border: '2px solid #b96d3c' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '2px solid #ede3da', paddingBottom: 12, marginBottom: 16 }}>
              <div>
                <div style={{ fontSize: 11, color: '#b96d3c', fontWeight: 800, textTransform: 'uppercase' }}>
                  CupBack Central · إدارة المنصة والخزينة
                </div>
                <h3 style={{ margin: '2px 0 0', fontSize: 18, color: '#251710', fontWeight: 900 }}>
                  سند قبض واستلام نقدية رسمي
                </h3>
              </div>
              <button onClick={() => setSelectedReceiptVoucher(null)} style={modalCloseBtnStyle}>✕</button>
            </div>

            {/* Receipt Details Box */}
            <div style={{ display: 'grid', gap: 12, background: '#faf6f2', padding: 16, borderRadius: 10, border: '1px solid #ebdcd0', marginBottom: 16 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: 12, color: '#7c6858' }}>رقم السند المالي:</span>
                <span style={{ fontFamily: 'monospace', fontWeight: 800, fontSize: 14, color: '#166534', background: '#dcfce7', padding: '2px 8px', borderRadius: 6 }}>
                  {selectedReceiptVoucher.receiptNumber}
                </span>
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: 12, color: '#7c6858' }}>تاريخ ووقت التحصيل:</span>
                <strong style={{ fontSize: 12.5, color: '#251710' }}>{selectedReceiptVoucher.collectedAt}</strong>
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: 12, color: '#7c6858' }}>استلمنا من السادة:</span>
                <strong style={{ fontSize: 14, color: '#251710' }}>{selectedReceiptVoucher.cafeName}</strong>
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderTop: '1px dashed #dccfc1', paddingTop: 8 }}>
                <span style={{ fontSize: 12, color: '#7c6858' }}>المبلغ رقماً:</span>
                <strong style={{ fontSize: 18, color: '#166534' }}>
                  {Number(selectedReceiptVoucher.amount).toLocaleString()} ج.م
                </strong>
              </div>

              <div style={{ background: '#fff', padding: '8px 12px', borderRadius: 6, border: '1px solid #e6dacd' }}>
                <span style={{ fontSize: 11, color: '#8c7662', display: 'block' }}>المبلغ بالحروف (التفقيط الرسمي):</span>
                <strong style={{ fontSize: 13, color: '#251710' }}>
                  {tafqeetEGP(selectedReceiptVoucher.amount)}
                </strong>
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: 12, color: '#7c6858' }}>طريقة الاستلام:</span>
                <strong style={{ fontSize: 12.5, color: '#251710' }}>
                  {selectedReceiptVoucher.paymentMethod === 'CASH' && '💵 نقداً بالخزينة (Cash)'}
                  {selectedReceiptVoucher.paymentMethod === 'INSTAPAY' && '⚡ تحويل إنستاباي (InstaPay)'}
                  {selectedReceiptVoucher.paymentMethod === 'BANK_TRANSFER' && '🏛️ تحويل بنكي رسمي'}
                </strong>
              </div>

              {selectedReceiptVoucher.transactionReference && (
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ fontSize: 12, color: '#7c6858' }}>رقم العملية / المرجع:</span>
                  <code style={{ fontSize: 12, color: '#555' }}>{selectedReceiptVoucher.transactionReference}</code>
                </div>
              )}

              {selectedReceiptVoucher.notes && (
                <div style={{ fontSize: 12, color: '#666', borderTop: '1px dashed #dccfc1', paddingTop: 6 }}>
                  <strong>ملاحظات:</strong> {selectedReceiptVoucher.notes}
                </div>
              )}
            </div>

            {/* Stamp and Signature Simulation */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '10px 14px', border: '1px solid #e6dacd', borderRadius: 8, marginBottom: 16 }}>
              <div>
                <span style={{ fontSize: 11, color: '#7c6858', display: 'block' }}>أمين الخزينة المسؤول:</span>
                <strong style={{ fontSize: 12 }}>إدارة تحصيلات المنصة Central</strong>
              </div>
              <div style={{ border: '2px dashed #b96d3c', borderRadius: '50%', width: 54, height: 54, display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#b96d3c', fontSize: 10, fontWeight: 900, transform: 'rotate(-10deg)' }}>
                معتمد ✓
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
              <button
                type="button"
                onClick={() => setSelectedReceiptVoucher(null)}
                style={actionBtnStyle}
              >
                إغلاق
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                style={primaryActionBtnStyle}
              >
                🖨️ طباعة سند القبض
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ==================================================================== */}
      {/* MODAL 8: EDIT CONTRACT TERMS */}
      {/* ==================================================================== */}
      {editingContract && (
        <div style={modalBackdropStyle}>
          <div style={{ ...modalCardStyle, maxWidth: 520 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
              <h3 style={{ margin: 0, fontSize: 18, color: '#251710', fontWeight: 800 }}>
                تعديل شروط عقد: {editingContract.cafeName}
              </h3>
              <button onClick={() => setEditingContract(null)} style={modalCloseBtnStyle}>✕</button>
            </div>

            <form onSubmit={handleSaveContract} style={{ display: 'grid', gap: 12 }}>
              <label style={labelStyle}>
                الإيجار الشهري الثابت (ج.م) *
                <input
                  required
                  type="number"
                  min="0"
                  step="any"
                  value={editingContract.monthlyFee}
                  onChange={(e) => setEditingContract({ ...editingContract, monthlyFee: e.target.value })}
                  style={inputStyle}
                />
              </label>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                <label style={labelStyle}>
                  النسبة المئوية على الأوردر (%) *
                  <input
                    required
                    type="number"
                    min="0"
                    max="100"
                    step="0.1"
                    value={editingContract._commissionPct ?? ''}
                    onChange={(e) => setEditingContract({ ...editingContract, _commissionPct: e.target.value })}
                    style={inputStyle}
                    placeholder="مثال: 3.5"
                  />
                </label>

                <label style={labelStyle}>
                  الرسم الثابت للأوردر (ج.م) *
                  <input
                    required
                    type="number"
                    min="0"
                    step="any"
                    value={editingContract.fixedFeePerOrder}
                    onChange={(e) => setEditingContract({ ...editingContract, fixedFeePerOrder: e.target.value })}
                    style={inputStyle}
                  />
                </label>
              </div>

              <label style={labelStyle}>
                يوم دورة الفاتورة من كل شهر (1 - 28) *
                <input
                  required
                  type="number"
                  min="1"
                  max="28"
                  value={editingContract.billingCycleDay}
                  onChange={(e) => setEditingContract({ ...editingContract, billingCycleDay: e.target.value })}
                  style={inputStyle}
                />
              </label>

              <label style={labelStyle}>
                ملاحظات وشروط إضافية:
                <textarea
                  rows={2}
                  value={editingContract.notes || ''}
                  onChange={(e) => setEditingContract({ ...editingContract, notes: e.target.value })}
                  style={{ ...inputStyle, resize: 'vertical' }}
                />
              </label>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 8 }}>
                <button type="button" onClick={() => setEditingContract(null)} style={actionBtnStyle}>
                  إلغاء
                </button>
                <button type="submit" style={primaryActionBtnStyle}>
                  حفظ الشروط بالداتابيز ✓
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

// ============================================================================
// STYLES & LAYOUT SYSTEM
// ============================================================================
const pageRootStyle = {
  minHeight: '100vh',
  background: '#f8f5f0',
  fontFamily: 'Cairo, sans-serif',
  color: '#251710'
};

const sidebarStyle = {
  width: 240,
  position: 'fixed',
  top: 0,
  right: 0,
  bottom: 0,
  height: '100vh',
  zIndex: 100,
  background: '#160e0a',
  borderLeft: '1px solid #281910',
  display: 'flex',
  flexDirection: 'column',
  boxShadow: '-4px 0 24px rgba(0,0,0,0.22)',
  boxSizing: 'border-box'
};

const sidebarBrandBoxStyle = {
  padding: '16px 14px 12px',
  borderBottom: '1px solid #281910',
  background: 'linear-gradient(180deg, #20130c 0%, #160e0a 100%)'
};

const brandIconBoxStyle = {
  width: 32,
  height: 32,
  borderRadius: 8,
  background: 'linear-gradient(135deg, #b96d3c 0%, #7d421d 100%)',
  display: 'grid',
  placeItems: 'center',
  fontSize: 15,
  boxShadow: '0 2px 6px rgba(185,109,60,0.3)',
  flexShrink: 0
};

const superAdminBadgeStyle = {
  background: 'rgba(185,109,60,0.18)',
  color: '#deb887',
  border: '1px solid rgba(185,109,60,0.35)',
  fontSize: 9,
  fontWeight: 800,
  padding: '2px 6px',
  borderRadius: 5,
  letterSpacing: '0.2px',
  whiteSpace: 'nowrap'
};

const sidebarPulsePillStyle = {
  display: 'flex',
  alignItems: 'center',
  gap: 7,
  background: 'rgba(255,255,255,0.04)',
  border: '1px solid rgba(255,255,255,0.08)',
  padding: '5px 9px',
  borderRadius: 8,
  marginTop: 10
};

const livePulseBadgeStyle = {
  fontSize: 9,
  color: '#22c55e',
  background: 'rgba(34,197,94,0.12)',
  padding: '1px 5px',
  borderRadius: 4,
  fontWeight: 800
};

const pulseDotAnimStyle = {
  width: 7,
  height: 7,
  borderRadius: '50%',
  background: '#22c55e',
  boxShadow: '0 0 8px #22c55e'
};

const sidebarNavListStyle = {
  flex: 1,
  overflowY: 'auto',
  overflowX: 'hidden',
  padding: '10px 8px'
};

const navGroupHeadingStyle = {
  fontSize: 10,
  fontWeight: 800,
  color: '#715e4f',
  textTransform: 'uppercase',
  padding: '6px 8px 3px',
  letterSpacing: '0.3px'
};

const navIconBoxStyle = (active) => ({
  width: 24,
  height: 24,
  borderRadius: 6,
  display: 'grid',
  placeItems: 'center',
  fontSize: 13,
  background: active ? '#b96d3c' : 'rgba(255,255,255,0.04)',
  color: active ? '#fff' : '#a89887',
  flexShrink: 0,
  transition: 'all 0.15s ease'
});

const sidebarNavButtonStyle = (active) => ({
  width: '100%',
  display: 'flex',
  alignItems: 'center',
  gap: 9,
  padding: '8px 10px',
  borderRadius: 8,
  border: active ? '1px solid rgba(185,109,60,0.4)' : '1px solid transparent',
  background: active ? 'rgba(185,109,60,0.16)' : 'transparent',
  color: active ? '#fff' : '#b3a393',
  cursor: 'pointer',
  marginBottom: 2,
  transition: 'all 0.15s ease',
  fontFamily: 'Cairo, sans-serif',
  boxSizing: 'border-box'
});

const sidebarCountBadgeStyle = (active) => ({
  background: active ? '#b96d3c' : '#2b1b12',
  color: active ? '#fff' : '#c29d7c',
  fontSize: 10,
  fontWeight: 700,
  padding: '1px 6px',
  borderRadius: 5
});

const sidebarFooterBoxStyle = {
  padding: '10px 12px',
  borderTop: '1px solid #281910',
  background: '#120b07'
};

const userAvatarStyle = {
  width: 28,
  height: 28,
  borderRadius: 7,
  background: '#b96d3c',
  color: '#fff',
  display: 'grid',
  placeItems: 'center',
  fontSize: 13,
  flexShrink: 0
};

const sidebarLogoutBtnStyle = {
  padding: '5px 9px',
  borderRadius: 6,
  border: '1px solid #3d2315',
  background: '#22130a',
  color: '#f87171',
  fontSize: 11,
  fontWeight: 700,
  cursor: 'pointer',
  fontFamily: 'Cairo, sans-serif',
  whiteSpace: 'nowrap',
  display: 'flex',
  alignItems: 'center',
  gap: 3,
  flexShrink: 0
};

const mainAreaStyle = {
  marginRight: 240,
  minHeight: '100vh',
  background: '#f8f6f3',
  width: 'calc(100% - 240px)',
  maxWidth: 'calc(100% - 240px)',
  boxSizing: 'border-box',
  overflowX: 'hidden'
};

const topHeaderStyle = {
  background: '#ffffff',
  borderBottom: '1px solid #ebdcd0',
  padding: '13px 26px',
  display: 'flex',
  justifyContent: 'space-between',
  alignItems: 'center',
  position: 'sticky',
  top: 0,
  zIndex: 40,
  width: '100%',
  boxSizing: 'border-box'
};

const primaryActionBtnStyle = {
  border: 0,
  borderRadius: 8,
  padding: '8px 14px',
  background: '#b96d3c',
  color: '#fff',
  fontWeight: 800,
  fontSize: 12.5,
  cursor: 'pointer',
  boxShadow: '0 2px 7px rgba(185,109,60,0.28)',
  fontFamily: 'Cairo, sans-serif',
  transition: 'all 0.15s ease'
};

const secondaryActionBtnStyle = {
  border: '1px solid #dccfc1',
  borderRadius: 8,
  padding: '7px 12px',
  background: '#ffffff',
  color: '#251710',
  fontWeight: 700,
  fontSize: 12.5,
  cursor: 'pointer',
  fontFamily: 'Cairo, sans-serif',
  transition: 'all 0.15s ease'
};

const refreshBtnStyle = {
  border: '1px solid #e2d7cb',
  borderRadius: 8,
  padding: '7px 11px',
  background: '#faf7f4',
  color: '#7c6858',
  fontWeight: 700,
  fontSize: 12,
  cursor: 'pointer',
  fontFamily: 'Cairo, sans-serif'
};

const kpiGridStyle = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
  gap: 12
};

const kpiCardStyle = {
  background: '#ffffff',
  padding: '14px 16px',
  borderRadius: 14,
  boxShadow: '0 2px 8px rgba(35,23,15,0.03)',
  border: '1px solid #ebdcd0',
  display: 'flex',
  flexDirection: 'column',
  justifyContent: 'space-between',
  boxSizing: 'border-box'
};

const kpiLabelStyle = {
  fontSize: 11.5,
  fontWeight: 700,
  color: '#7c6858'
};

const livePulseDotStyle = {
  width: 7,
  height: 7,
  borderRadius: '50%',
  background: '#16a34a',
  boxShadow: '0 0 7px #16a34a'
};

const sectionBoxStyle = {
  background: '#ffffff',
  padding: '18px 20px',
  borderRadius: 14,
  boxShadow: '0 2px 10px rgba(35,23,15,0.03)',
  border: '1px solid #ebdcd0',
  boxSizing: 'border-box',
  width: '100%'
};

const searchInputStyle = {
  padding: '6px 12px',
  borderRadius: 8,
  border: '1px solid #dccfc1',
  background: '#faf7f4',
  fontSize: 12,
  width: 200,
  outline: 'none',
  fontFamily: 'Cairo, sans-serif'
};

const clearSearchBtnStyle = {
  position: 'absolute',
  left: 8,
  top: 7,
  border: 0,
  background: 'none',
  cursor: 'pointer',
  color: '#888',
  fontSize: 11
};

const filterToggleBoxStyle = {
  display: 'flex',
  background: '#faf7f4',
  padding: 2,
  borderRadius: 8,
  border: '1px solid #ede4da'
};

const filterToggleBtnStyle = (active) => ({
  border: 0,
  borderRadius: 6,
  padding: '5px 10px',
  background: active ? '#b96d3c' : 'transparent',
  color: active ? '#fff' : '#7c6858',
  fontWeight: active ? 800 : 600,
  fontSize: 11.5,
  cursor: 'pointer',
  fontFamily: 'Cairo, sans-serif'
});

const sortSelectStyle = {
  padding: '6px 10px',
  borderRadius: 8,
  border: '1px solid #dccfc1',
  background: '#fff',
  fontSize: 11.5,
  fontWeight: 600,
  fontFamily: 'Cairo, sans-serif'
};

const tableStyle = {
  width: '100%',
  borderCollapse: 'collapse',
  textAlign: 'right',
  tableLayout: 'auto'
};

const thRowStyle = {
  borderBottom: '2px solid #ede3da'
};

const thStyle = {
  padding: '10px 12px',
  fontSize: 11.5,
  fontWeight: 800,
  color: '#7c6858',
  whiteSpace: 'nowrap'
};

const trStyle = {
  borderBottom: '1px solid #f3ebe3'
};

const tdStyle = {
  padding: '11px 12px',
  fontSize: 12.5,
  verticalAlign: 'middle'
};

const badgeCafeStyle = {
  background: '#fdf6f0',
  color: '#b96d3c',
  padding: '3px 8px',
  borderRadius: 6,
  fontSize: 11,
  fontWeight: 700
};

const activeBadgeStyle = {
  background: '#e8f5e9',
  color: '#15803d',
  padding: '3px 8px',
  borderRadius: 6,
  fontSize: 10.5,
  fontWeight: 800,
  display: 'inline-flex',
  alignItems: 'center',
  gap: 4,
  whiteSpace: 'nowrap'
};

const suspendedBadgeStyle = {
  background: '#ffebee',
  color: '#c62828',
  padding: '3px 8px',
  borderRadius: 6,
  fontSize: 10.5,
  fontWeight: 800,
  display: 'inline-flex',
  alignItems: 'center',
  gap: 4,
  whiteSpace: 'nowrap'
};

const actionBtnStyle = {
  border: '1px solid #dccfc1',
  borderRadius: 6,
  padding: '5px 9px',
  background: '#fff',
  color: '#251710',
  fontSize: 11.5,
  fontWeight: 700,
  cursor: 'pointer',
  fontFamily: 'Cairo, sans-serif',
  whiteSpace: 'nowrap',
  transition: 'all 0.15s ease'
};

const collectQuickBtnStyle = {
  border: '1px solid #bbf7d0',
  borderRadius: 6,
  padding: '5px 9px',
  background: '#f0fdf4',
  color: '#166534',
  fontSize: 11.5,
  fontWeight: 700,
  cursor: 'pointer',
  fontFamily: 'Cairo, sans-serif',
  whiteSpace: 'nowrap',
  transition: 'all 0.15s ease'
};

const suspendIconBtnStyle = {
  border: '1px solid #fecdd3',
  borderRadius: 6,
  width: 27,
  height: 27,
  display: 'grid',
  placeItems: 'center',
  background: '#fff1f2',
  color: '#be123c',
  fontSize: 11.5,
  cursor: 'pointer',
  transition: 'all 0.15s ease'
};

const activateIconBtnStyle = {
  border: '1px solid #a7f3d0',
  borderRadius: 6,
  width: 27,
  height: 27,
  display: 'grid',
  placeItems: 'center',
  background: '#ecfdf5',
  color: '#047857',
  fontSize: 11.5,
  cursor: 'pointer',
  transition: 'all 0.15s ease'
};

const deleteIconBtnStyle = {
  border: '1px solid #fecaca',
  borderRadius: 6,
  width: 27,
  height: 27,
  display: 'grid',
  placeItems: 'center',
  background: '#fef2f2',
  color: '#dc2626',
  fontSize: 11.5,
  cursor: 'pointer',
  transition: 'all 0.15s ease'
};

const labelStyle = {
  display: 'block',
  fontSize: 12,
  fontWeight: 700,
  color: '#251710'
};

const inputStyle = {
  display: 'block',
  boxSizing: 'border-box',
  width: '100%',
  marginTop: 4,
  padding: '10px 12px',
  border: '1px solid #dccfc1',
  borderRadius: 10,
  font: 'inherit',
  fontSize: 13,
  outline: 'none',
  background: '#faf7f4',
  fontFamily: 'Cairo, sans-serif'
};

const modalBackdropStyle = {
  position: 'fixed',
  top: 0,
  left: 0,
  right: 0,
  bottom: 0,
  background: 'rgba(0,0,0,0.55)',
  display: 'grid',
  placeItems: 'center',
  zIndex: 9999,
  padding: 20,
  backdropFilter: 'blur(3px)'
};

const modalCardStyle = {
  background: '#fff',
  padding: 28,
  borderRadius: 20,
  width: 'min(520px, 100%)',
  boxShadow: '0 20px 60px rgba(0,0,0,0.25)'
};

const modalCloseBtnStyle = {
  border: 0,
  background: '#f3ece4',
  width: 28,
  height: 28,
  borderRadius: 8,
  cursor: 'pointer',
  fontSize: 14,
  color: '#6d5a4c'
};

const noticeToastStyle = {
  background: '#e8f5e9',
  color: '#15803d',
  padding: '12px 24px',
  borderRadius: 12,
  margin: '16px 32px 0',
  fontWeight: 700,
  fontSize: 14,
  border: '1px solid #c8e6c9'
};

const errorToastStyle = {
  background: '#ffebee',
  color: '#c62828',
  padding: '12px 24px',
  borderRadius: 12,
  margin: '16px 32px 0',
  fontWeight: 700,
  fontSize: 14,
  border: '1px solid #ffcdd2'
};
