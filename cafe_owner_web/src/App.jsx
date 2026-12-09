import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { DEFAULT_BRANDING_CONFIG } from './data/brandingData.js';
import {
  dict,
  getSections,
  initialCustomers,
  initialOffers,
  orderStatusMap,
  orders,
  products,
} from './data/ownerDashboardData.js';
import {
  getCafeDetails,
  updateCafeStatus as apiUpdateCafeStatus,
  updateCafeBranding as apiUpdateCafeBranding,
  uploadCafeBrandingImage as apiUploadCafeBrandingImage,
  saveProduct as apiSaveProduct,
  deleteProduct as apiDeleteProduct,
  toggleProductStock as apiToggleProductStock,
  restockAllCafeProducts as apiRestockAllProducts,
  updateOrderStatus as apiUpdateOrderStatus,
  createQuickOrder as apiCreateQuickOrder,
  getCafeOrders as apiGetCafeOrders,
  getCafeSalesReport,
  subscribeToRealtimeEvents,
  getOwnerSession,
  getPlatformSession,
  ownerLogout,
  createCafeCustomer as apiCreateCafeCustomer,
  applyCafeCustomerDiscounts as apiApplyCafeCustomerDiscounts,
  getCafeCustomers as apiGetCafeCustomers,
  getCafeOffers as apiGetCafeOffers,
  createOffer as apiCreateOffer,
  updateOffer as apiUpdateOffer,
  toggleOffer as apiToggleOffer,
  deleteOffer as apiDeleteOffer,
  getCafeLoyaltyPrograms as apiGetCafeLoyaltyPrograms,
  createLoyaltyProgram as apiCreateLoyaltyProgram,
  updateLoyaltyProgram as apiUpdateLoyaltyProgram,
  toggleLoyaltyProgramApi as apiToggleLoyaltyProgram,
  setPrimaryLoyaltyProgramApi as apiSetPrimaryLoyaltyProgram,
  deleteLoyaltyProgramApi as apiDeleteLoyaltyProgram,
  getCafeStaff as apiGetCafeStaff,
  createCafeStaff as apiCreateCafeStaff,
  updateCafeStaff as apiUpdateCafeStaff,
  deleteCafeStaff as apiDeleteCafeStaff,
} from './utils/api.js';
import { resolveOwnerHeader } from './utils/owner-header.js';
import {
  applyIncomingOrderCount,
  applyOrderStateTransitionCount,
  countNewOrders,
  formatOrdersBadge,
} from './utils/orderFormatters.js';

const Dashboard = lazy(() => import('./components/dashboard/DashboardOverview.jsx'));
const OrdersPage = lazy(() => import('./components/orders/OrdersPage.jsx'));
const MenuPage = lazy(() => import('./components/menu/MenuPage.jsx'));
const OffersPage = lazy(() => import('./components/offers/OffersPage.jsx'));
const StaffPage = lazy(() => import('./components/staff/StaffPage.jsx'));
const Modal = lazy(() => import('./components/modals/OwnerActionModal.jsx'));
const FinanceHub = lazy(() => import('./components/FinanceHub.jsx'));
const ReportsPage = lazy(() => import('./components/ReportsPage.jsx'));
const SettingsPage = lazy(() => import('./components/SettingsPage.jsx'));
const CafeReviewsPage = lazy(() => import('./components/CafeReviewsPage.jsx'));
const CustomersPage = lazy(() => import('./components/customers/CustomersPage.jsx'));
const BrandingStudio = lazy(() => import('./components/BrandingStudio.jsx'));
const OwnerLogin = lazy(() => import('./components/OwnerLogin.jsx'));
const PlatformAdminDashboard = lazy(() => import('./components/PlatformAdminDashboard.jsx'));

function App() {
  const [lang, setLang] = useState('ar');
  const [ownerSession, setOwnerSession] = useState(null);
  const [cafeIdentity, setCafeIdentity] = useState(null);
  const [currentCafeId, setCurrentCafeId] = useState('');
  const ownerHeader = resolveOwnerHeader({
    language: lang,
    ownerName: ownerSession?.name,
    cafe: cafeIdentity?.id === currentCafeId ? cafeIdentity : null,
  });
  const t = (key) => {
    if (key === 'cafeName') return ownerHeader.cafeName;
    if (key === 'ownerName') return ownerHeader.ownerName;
    if (key === 'dashTitle') return ownerHeader.dashboardTitle;
    if (key === 'shiftActive') return ownerHeader.shiftActive;
    return dict[lang]?.[key] || dict.ar?.[key] || key;
  };
  const sections = useMemo(() => getSections(lang), [lang]);
  const [active, setActive] = useState('home');
  const [customers, setCustomers] = useState(initialCustomers);
  const [customersSummary, setCustomersSummary] = useState(null);
  const [customersPagination, setCustomersPagination] = useState(null);
  const [customersRefreshTrigger, setCustomersRefreshTrigger] = useState(0);
  const [search, setSearch] = useState('');
  const [range, setRange] = useState('اليوم');
  const [notice, setNotice] = useState('');
  const [modal, setModal] = useState(null);
  const [onlyUnavailable, setOnlyUnavailable] = useState(false);
  const [productRows, setProductRows] = useState(products);
  const [ordersRows, setOrdersRows] = useState(orders);
  const ordersRowsRef = useRef(ordersRows);
  ordersRowsRef.current = ordersRows;
  const [newOrdersCount, setNewOrdersCount] = useState(0);
  const [published, setPublished] = useState(false);
  const [brandingConfig, setBrandingConfig] = useState(DEFAULT_BRANDING_CONFIG);
  const [brandColor, setBrandColor] = useState('#b96d3c');
  const [brandFont, setBrandFont] = useState('Cairo');
  const [offersList, setOffersList] = useState(initialOffers);
  const [loyaltyPrograms, setLoyaltyPrograms] = useState([]);
  const [staffList, setStaffList] = useState([]);
  const [staffSummary, setStaffSummary] = useState({ totalCount: 0, activeCount: 0, invitedCount: 0, suspendedCount: 0 });
  const [staffLoading, setStaffLoading] = useState(false);
  const [financeRefreshTrigger, setFinanceRefreshTrigger] = useState(0);
  const [cafeStatus, setCafeStatus] = useState({
    isOpen: true,
    stateKey: 'open',
    label: 'مفتوح لاستقبال الطلبات',
    note: 'الشيفت يسير بانتظام واستقبال الطلبات متاح لجميع العملاء.',
    badgeColor: '#4b9a73',
  });
  const [platformCategories, setPlatformCategories] = useState([
    { id: 'hot', nameAr: 'قهوة ساخنة', nameEn: 'Hot Coffee' },
    { id: 'cold', nameAr: 'قهوة باردة', nameEn: 'Cold Drinks' },
    { id: 'smoothie', nameAr: 'سموزي وعصائر', nameEn: 'Smoothies & Juices' },
    { id: 'bakery', nameAr: 'مخبوزات', nameEn: 'Bakery & Desserts' },
    { id: 'specialty', nameAr: 'ماتشا وسبيشالتي', nameEn: 'Matcha & Specialty' },
  ]);

  const loadPlatformCategories = async () => {
    try {
      const res = await fetch('/api/app-config');
      if (!res.ok) return;
      const payload = await res.json();
      const cfg = payload?.data || payload || {};
      const combined = [
        ...(Array.isArray(cfg.directoryFilters) ? cfg.directoryFilters : []),
        ...(Array.isArray(cfg.categories) ? cfg.categories : []),
      ];
      const seen = new Set();
      const normalized = [];
      for (const item of combined) {
        const nameAr = String(item?.nameAr || item?.name || '').trim();
        const id = String(item?.id || '').toLowerCase();
        if (!nameAr || id === 'all' || nameAr === 'الكل' || nameAr.includes('الكل')) continue;
        if (seen.has(nameAr)) continue;
        seen.add(nameAr);
        normalized.push({
          id: item?.id || nameAr,
          nameAr,
          nameEn: String(item?.nameEn || nameAr).trim(),
        });
      }
      if (normalized.length > 0) setPlatformCategories(normalized);
    } catch (_) {}
  };

  useEffect(() => {
    loadPlatformCategories();
  }, []);
  const [notifications, setNotifications] = useState([
    { id: 1, title: 'طلب جديد #1048 من مريم حسن', time: 'منذ 3 دقائق', unread: true, type: 'order' },
    { id: 2, title: 'تنبيه مخزون: صنف كولد برو نفد', time: 'منذ نصف ساعة', unread: true, type: 'stock' },
    { id: 3, title: 'حملة سموزي البلوبري حققت 148 تسليم', time: 'اليوم، 2:30 م', unread: false, type: 'campaign' },
  ]);
  const [showNotifications, setShowNotifications] = useState(false);
  const [isApiConnected, setIsApiConnected] = useState(false);
  const [authChecked, setAuthChecked] = useState(false);

  useEffect(() => {
    let active = true;
    const expireSession = () => {
      setOwnerSession(null);
      ownerLogout().catch(() => {});
    };
    window.addEventListener('cupback:auth-expired', expireSession);
    getOwnerSession().then((result) => {
      if (!active) return;
      setOwnerSession(result.data);
      if (result.data.cafeId) setCurrentCafeId(result.data.cafeId);
      setAuthChecked(true);
    }).catch(async () => {
      try {
        const platRes = await getPlatformSession();
        if (active && platRes?.data?.role === 'platform_admin') {
          setOwnerSession(platRes.data);
        } else if (active) {
          setOwnerSession(null);
        }
      } catch {
        if (active) setOwnerSession(null);
      } finally {
        if (active) setAuthChecked(true);
      }
    });
    return () => {
      active = false;
      window.removeEventListener('cupback:auth-expired', expireSession);
    };
  }, []);

  const isCafeOwner = !ownerSession || ownerSession.role === 'cafe_owner';
  const hasPermission = (permKey) => {
    if (!ownerSession || ownerSession.role === 'cafe_owner') return true;
    return Array.isArray(ownerSession.permissions) && ownerSession.permissions.includes(permKey);
  };
  const canAccessSection = (sectionId) => {
    if (isCafeOwner) return true;
    if (sectionId === 'home') return true;
    if (sectionId === 'orders') return hasPermission('orders');
    if (sectionId === 'menu') return hasPermission('menu') || hasPermission('stock');
    if (sectionId === 'customers' || sectionId === 'offers') return hasPermission('customers');
    if (sectionId === 'reviews') return hasPermission('customers') || ownerSession?.roleKey === 'cafe_manager';
    if (sectionId === 'staff') return ownerSession?.roleKey === 'cafe_manager' || hasPermission('payroll');
    if (sectionId === 'payroll') return hasPermission('payroll');
    if (sectionId === 'reports') return hasPermission('reports');
    if (sectionId === 'branding' || sectionId === 'settings') return isCafeOwner;
    return true;
  };

  useEffect(() => {
    if (ownerSession && ownerSession.role === 'cafe_staff' && !canAccessSection(active)) {
      setActive('home');
    }
  }, [ownerSession, active]);

  async function refreshStaffList() {
    if (!currentCafeId) return;
    setStaffLoading(true);
    try {
      const res = await apiGetCafeStaff(currentCafeId, { pageSize: 100 });
      if (res?.success && res.data) {
        setStaffList(Array.isArray(res.data.items) ? res.data.items : []);
        if (res.data.summary) setStaffSummary(res.data.summary);
      }
    } catch (_) {
      // Non-manager staff roles get 403 on staff directory; keep empty list silently.
    } finally {
      setStaffLoading(false);
    }
  }

  useEffect(() => {
    if (!authChecked || !ownerSession) return;
    let isMounted = true;

    async function loadCafe() {
      try {
        const res = await getCafeDetails(currentCafeId);
        if (res && res.success && res.data && isMounted) {
          const d = res.data;
          setIsApiConnected(true);
          setCafeIdentity({
            id: currentCafeId,
            name: d.name || d.branding?.name,
            nameEn: d.nameEn || d.branding?.nameEn,
            ownerName: d.ownerName,
          });
          if (Array.isArray(d.menu)) {
            setProductRows(d.menu);
            try { localStorage.setItem(`cupback_products_${currentCafeId}`, JSON.stringify(d.menu)); } catch (_) {}
          }
          if (Array.isArray(d.orders)) {
            setOrdersRows(d.orders);
            setNewOrdersCount(
              typeof d.newOrdersCount === 'number'
                ? d.newOrdersCount
                : countNewOrders(d.orders),
            );
          } else if (typeof d.newOrdersCount === 'number') {
            setNewOrdersCount(d.newOrdersCount);
          }
          if (d.status) setCafeStatus(d.status);
          if (d.branding && typeof d.branding === 'object') {
            setBrandingConfig((prev) => {
              const merged = {
                ...prev,
                ...d.branding,
                ...(d.rating !== undefined ? { rating: d.rating } : {}),
                ...(d.reviewsCount !== undefined ? { reviewsCount: d.reviewsCount } : {}),
              };
              try { localStorage.setItem(`cupback_branding_${currentCafeId}`, JSON.stringify(merged)); } catch (_) {}
              return merged;
            });
            setPublished(true);
            if (d.branding.primaryColor) setBrandColor(d.branding.primaryColor);
            if (d.branding.fontFamily) setBrandFont(d.branding.fontFamily);
          }
          if (Array.isArray(d.offers)) setOffersList(d.offers);
          if (Array.isArray(d.loyaltyPrograms)) setLoyaltyPrograms(d.loyaltyPrograms);
          if (Array.isArray(d.customers)) setCustomers(d.customers);
          if (d.customersSummary) setCustomersSummary(d.customersSummary);
          if (d.customersPagination) setCustomersPagination(d.customersPagination);
          refreshStaffList();
        }
      } catch (err) {
        if (isMounted) setIsApiConnected(false);
      }
    }

    loadCafe();

    const unsubscribe = subscribeToRealtimeEvents((event) => {
      if (!isMounted) return;
      setIsApiConnected(true);
      if (event.type === 'resync' || event.action === 'resync') {
        loadCafe();
        loadPlatformCategories();
        return;
      }

      if ((event.action === 'stamp_recorded' || event.action === 'customer_created' || event.action === 'customer_discounts_updated') && event.cafeId === currentCafeId) {
        setCustomersRefreshTrigger((n) => n + 1);
      }
      if ((event.action === 'offer_added' || event.action === 'offer_updated' || event.action === 'offer_toggled' || event.action === 'offer_deleted' || event.action === 'new_order') && event.cafeId === currentCafeId) {
        apiGetCafeOffers(currentCafeId).then((res) => {
          if (res?.success && Array.isArray(res.data)) setOffersList(res.data);
        }).catch(() => {});
      }
      if ((event.action === 'loyalty_updated' || event.action === 'stamp_recorded' || event.action === 'new_order') && event.cafeId === currentCafeId) {
        apiGetCafeLoyaltyPrograms(currentCafeId).then((res) => {
          if (res?.success && Array.isArray(res.data)) setLoyaltyPrograms(res.data);
        }).catch(() => {});
      }
      if (event.action === 'staff_updated' && event.cafeId === currentCafeId) {
        refreshStaffList();
        setFinanceRefreshTrigger((n) => n + 1);
      }
      if ((event.action === 'finance_updated' || event.action === 'order_status_updated') && event.cafeId === currentCafeId) {
        setFinanceRefreshTrigger((n) => n + 1);
      }
      if (event.action === 'new_order' && event.cafeId === currentCafeId) {
        const newOrd = event.order;
        const snapshotRows = ordersRowsRef.current;
        setOrdersRows((prev) => [newOrd, ...prev.filter((o) => o.id !== newOrd.id)]);
        setNewOrdersCount((c) => applyIncomingOrderCount(c, { prevRows: snapshotRows, incomingOrder: newOrd }));
        setCustomersRefreshTrigger((n) => n + 1);
        setNotifications((prev) => [
          {
            id: Date.now(),
            title: `طلب جديد ${newOrd.id} من ${newOrd.customerName || newOrd.customer}`,
            time: 'الآن',
            unread: true,
            type: 'order',
          },
          ...prev,
        ]);
        notify(lang === 'ar' ? `🔔 وصل طلب جديد من تطبيق الموبايل (${newOrd.id})!` : `🔔 New order from mobile app (${newOrd.id})!`);
      } else if (event.action === 'order_status_updated' && event.cafeId === currentCafeId) {
        const targetOrderId = event.orderId || event.order?.id;
        const nextState = event.state || event.order?.state;
        const nextStatus = event.status || event.order?.status;
        const snapshotRows = ordersRowsRef.current;
        setNewOrdersCount((c) => applyOrderStateTransitionCount(c, {
          prevRows: snapshotRows,
          orderId: targetOrderId,
          previousState: event.previousState || null,
          nextState,
        }));
        setOrdersRows((prev) =>
          prev.map((o) =>
            (o.id === targetOrderId || o.id === `#${targetOrderId}` || `#${o.id}` === targetOrderId)
              ? { ...o, state: nextState, status: nextStatus }
              : o
          )
        );
      } else if (event.action === 'stock_toggled' && event.cafeId === currentCafeId) {
        setProductRows((prev) =>
          prev.map((p) =>
            (p.id === event.productId || p.name === event.productId)
              ? { ...p, stock: event.stock, isAvailable: event.stock }
              : p
          )
        );
      } else if (event.action === 'product_added' && event.cafeId === currentCafeId && event.product) {
        setProductRows((prev) => [event.product, ...prev.filter((p) => p.id !== event.product.id)]);
      } else if (event.action === 'product_updated' && event.cafeId === currentCafeId && event.product) {
        setProductRows((prev) => prev.map((p) => (p.id === event.product.id ? { ...p, ...event.product } : p)));
      } else if (event.action === 'product_deleted' && event.cafeId === currentCafeId && event.productId) {
        setProductRows((prev) => prev.filter((p) => p.id !== event.productId));
      } else if (event.action === 'restock_all' && event.cafeId === currentCafeId) {
        setProductRows((prev) => prev.map((p) => ({ ...p, stock: true, isAvailable: true })));
      } else if (event.action === 'status_updated' && event.cafeId === currentCafeId) {
        if (event.status) setCafeStatus(event.status);
      } else if (event.type === 'app_config_updated' && ['categories', 'directoryFilters'].includes(event.section)) {
        loadPlatformCategories();
      } else if (event.action === 'branding_updated' && event.cafeId === currentCafeId) {
        if (event.branding) {
          setCafeIdentity((prev) => {
            const current = prev?.id === currentCafeId ? prev : {};
            return {
              ...current,
              id: currentCafeId,
              name: event.branding.name || current.name,
              nameEn: event.branding.nameEn || current.nameEn,
            };
          });
          setBrandingConfig((prev) => ({ ...prev, ...event.branding }));
          try { localStorage.setItem(`cupback_branding_${currentCafeId}`, JSON.stringify(event.branding)); } catch (_) {}
        }
        // Note: Global theme colors and fonts are controlled centrally by Platform Admin.
      }
    });

    return () => {
      isMounted = false;
      unsubscribe();
    };
  }, [currentCafeId, lang, authChecked, ownerSession]);

  async function handleToggleStockDirect(productIdOrName, nextState) {
    const targetProd = productRows.find((r) => r.id === productIdOrName || r.name === productIdOrName);
    const prodId = targetProd?.id || productIdOrName;
    try {
      const result = await apiToggleProductStock(currentCafeId, prodId, nextState);
      if (!result?.success) throw new Error(result?.error || 'تعذر تحديث المخزون.');
    } catch (error) {
      setProductRows((prev) =>
        prev.map((p) => (p.id === prodId || p.name === productIdOrName ? { ...p, stock: !nextState, isAvailable: !nextState } : p))
      );
      notify(lang === 'ar' ? `لم يتم تحديث المخزون: ${error.message}` : `Stock was not updated: ${error.message}`);
      return;
    }
    setProductRows((prev) => {
      const next = prev.map((p) => (p.id === prodId || p.name === productIdOrName ? { ...p, stock: nextState, isAvailable: nextState } : p));
      try { localStorage.setItem(`cupback_products_${currentCafeId}`, JSON.stringify(next)); } catch (_) {}
      return next;
    });
  }

  const current = sections.find((item) => item.id === active) || sections[0];
  const filteredCustomers = useMemo(() => customers.filter((customer) => `${customer.name} ${customer.phone}`.includes(search.trim())), [customers, search]);
  const filteredProducts = onlyUnavailable ? productRows.filter((product) => !product.stock) : productRows;
  const notify = (message) => { setNotice(message); window.setTimeout(() => setNotice(''), 2800); };

  async function advanceOrder(id) {
    const snapshotRows = ordersRowsRef.current;
    const targetOrder = snapshotRows.find((order) => order.id === id);
    if (!targetOrder) return;
    const previousOrder = { state: targetOrder.state, status: targetOrder.status };
    const nextState = targetOrder.state === 'new' ? 'preparing' : targetOrder.state === 'preparing' ? 'ready' : 'done';
    const nextStatus = orderStatusMap[lang]?.[nextState] || orderStatusMap.ar[nextState];
    setOrdersRows((rows) => rows.map((order) =>
      order.id === id ? { ...order, state: nextState, status: nextStatus } : order
    ));
    setNewOrdersCount((c) => applyOrderStateTransitionCount(c, {
      prevRows: snapshotRows,
      orderId: id,
      previousState: previousOrder.state,
      nextState,
    }));
    try {
      const response = await apiUpdateOrderStatus(id, nextState, nextStatus);
      if (response?.success && response.data) {
        setOrdersRows((rows) => rows.map((order) =>
          order.id === id ? { ...order, ...response.data } : order
        ));
        notify(lang === 'ar' ? `تم تحديث حالة الطلب ${id} بنجاح` : `Order ${id} status updated successfully`);
      }
    } catch (error) {
      setOrdersRows((rows) => rows.map((order) =>
        order.id === id ? { ...order, ...previousOrder } : order
      ));
      setNewOrdersCount((c) => applyOrderStateTransitionCount(c, {
        prevRows: [{ id, state: nextState }],
        orderId: id,
        previousState: nextState,
        nextState: previousOrder.state,
      }));
      notify(error?.message || (lang === 'ar' ? 'تعذر تحديث حالة الطلب' : 'Could not update order status'));
    }
  }

  function rejectOrder(id, reason) {
    const snapshotRows = ordersRowsRef.current;
    const targetOrder = snapshotRows.find((order) => order.id === id);
    const previousOrder = targetOrder ? { state: targetOrder.state, status: targetOrder.status, rejectionReason: targetOrder.rejectionReason } : null;
    setOrdersRows((rows) => rows.map((order) => order.id === id ? { ...order, state: 'rejected', status: orderStatusMap[lang]?.rejected || 'مرفوض', rejectionReason: reason } : order));
    setNewOrdersCount((c) => applyOrderStateTransitionCount(c, {
      prevRows: snapshotRows,
      orderId: id,
      previousState: previousOrder?.state || null,
      nextState: 'rejected',
    }));
    setModal(null);
    notify(lang === 'ar' ? `تم رفض الطلب ${id} مع إشعار العميل بالسبب` : `Order ${id} rejected with reason`);
    apiUpdateOrderStatus(id, 'rejected', 'مرفوض', reason).catch((err) => {
      console.warn(err);
      if (previousOrder) {
        setOrdersRows((rows) => rows.map((order) => order.id === id ? { ...order, ...previousOrder } : order));
        setNewOrdersCount((c) => applyOrderStateTransitionCount(c, {
          prevRows: [{ id, state: 'rejected' }],
          orderId: id,
          previousState: 'rejected',
          nextState: previousOrder.state,
        }));
      }
    });
  }

  async function saveDiscount(payload) {
    const targetType = payload?.targetType || 'single';
    const targetCustomer = payload?.targetCustomer || (typeof payload === 'string' ? payload : '');
    const discountTypeRaw = payload?.type || arguments[2] || 'نسبة';
    const discountType = discountTypeRaw === 'free' ? 'free' : (discountTypeRaw === 'نسبة' || discountTypeRaw === 'percentage' ? 'percentage' : 'fixed');
    const discountValue = Number(payload?.value ?? arguments[1] ?? 15) || 0;
    const customTitle = payload?.title || arguments[3] || '';
    const conflictPolicy = payload?.conflictPolicy || 'best_offer';
    const minOrder = Number(payload?.minOrder) || 0;
    const maxCap = Number(payload?.maxCap) || 0;
    const validFrom = payload?.validFrom || '';
    const validUntil = payload?.validUntil || '';
    const maxUsages = Math.max(1, Math.min(50, parseInt(payload?.maxUsages, 10) || 1));

    let targetMode = 'selected';
    let segment = '';
    let customerIds = [];

    if (targetType === 'selected' && Array.isArray(payload?.selectedCustomerIds) && payload.selectedCustomerIds.length > 0) {
      targetMode = 'selected';
      customerIds = payload.selectedCustomerIds;
    } else if (targetType === 'single') {
      const explicitId = payload?.targetCustomerId;
      const matched = customers.find((c) => c.id === explicitId || c.name === targetCustomer || c.id === targetCustomer);
      const resolvedId = explicitId || matched?.id;
      if (!resolvedId) {
        notify(lang === 'ar' ? 'تعذر تحديد العميل المستهدف' : 'Could not resolve target customer');
        return;
      }
      customerIds = [resolvedId];
    } else if (targetType === 'all') {
      targetMode = 'all';
    } else if (['vip', 'returning', 'new', 'at_risk', 'no_orders'].includes(targetType)) {
      targetMode = 'segment';
      segment = targetType;
    } else {
      targetMode = 'segment';
      segment = 'new';
    }

    try {
      const res = await apiApplyCafeCustomerDiscounts(currentCafeId, {
        targetMode,
        segment,
        customerIds,
        discountType,
        discountValue,
        customTitle,
        conflictPolicy,
        minOrder,
        maxCap,
        validFrom,
        validUntil,
        maxUsages,
      });
      if (!res?.success) throw new Error(res?.error || 'Failed to apply discount');
      setCustomersRefreshTrigger((n) => n + 1);
      setModal(null);
      const { updatedCount = 0, protectedCount = 0, discountText = '', discountTextEn = '' } = res.data || {};
      notify(
        lang === 'ar'
          ? `تم تفعيل (${discountText}) لـ ${updatedCount} عميل ${protectedCount > 0 ? `(مع حماية ${protectedCount} عميل من تضارب الخصومات)` : ''} 🛡️`
          : `Activated (${discountTextEn}) for ${updatedCount} patrons ${protectedCount > 0 ? `(${protectedCount} protected from stacking)` : ''} 🛡️`
      );
    } catch (err) {
      notify(lang === 'ar' ? `تعذر حفظ الخصم: ${err.message}` : `Failed to save discount: ${err.message}`);
    }
  }

  async function addCustomer(newCust) {
    try {
      const res = await apiCreateCafeCustomer(currentCafeId, {
        name: newCust.name,
        nameEn: newCust.nameEn,
        phone: newCust.phone,
        email: newCust.email,
        initialSpend: Number(newCust.initialSpend || 0),
        favoriteItem: newCust.favoriteItem,
        favoriteItemEn: newCust.favoriteItemEn,
      });
      if (!res?.success) throw new Error(res?.error || 'Failed to create customer');
      setCustomers((rows) => [res.data, ...rows]);
      setCustomersRefreshTrigger((n) => n + 1);
      setModal(null);
      notify(lang === 'ar' ? `تمت إضافة العميل "${newCust.name}" وحفظه في قاعدة البيانات بنجاح` : `Customer "${newCust.name}" saved to database successfully`);
    } catch (err) {
      notify(lang === 'ar' ? `تعذر إضافة العميل: ${err.message}` : `Failed to add customer: ${err.message}`);
    }
  }

  async function saveOffer(offerData) {
    try {
      const payload = {
        ...offerData,
        discountType: offerData.offerType === 'free_drink' ? 'freeItem' : offerData.offerType === 'fixed' ? 'fixed' : 'percentage',
        discountValue: Number(offerData.valueNum) || 0,
        description: offerData.detail || '',
        descriptionEn: offerData.detailEn || '',
      };
      const res = offerData.id
        ? await apiUpdateOffer(currentCafeId, offerData.id, payload)
        : await apiCreateOffer(currentCafeId, payload);
      if (!res?.success || !res.data) {
        throw new Error(res?.error || 'تعذر حفظ العرض على السيرفر.');
      }
      const savedOffer = res.data;
      setOffersList((rows) => {
        const exists = rows.some((o) => o.id === savedOffer.id);
        return exists
          ? rows.map((o) => (o.id === savedOffer.id ? savedOffer : o))
          : [savedOffer, ...rows];
      });
      if (offerData.applyToCustomers) {
        await saveDiscount({
          targetType: offerData.segmentKey,
          type: offerData.offerType === 'free_drink' ? 'free' : offerData.offerType === 'fixed' ? 'مبلغ ثابت' : 'نسبة',
          value: String(Number(offerData.valueNum) || 0),
          title: offerData.title,
          conflictPolicy: offerData.conflictPolicy,
          minOrder: offerData.minOrder,
          maxCap: offerData.maxCap,
          validUntil: offerData.validUntil || '',
          maxUsages: offerData.maxPerUser || 1,
        });
      } else {
        setModal(null);
        notify(
          offerData.id
            ? (lang === 'ar' ? `تم تحديث العرض "${savedOffer.title}" وحفظه في قاعدة البيانات ✓` : `Updated offer "${savedOffer.titleEn || savedOffer.title}" ✓`)
            : (lang === 'ar' ? `تم إنشاء العرض "${savedOffer.title}" وحفظه في قاعدة البيانات 🎉` : `Created offer "${savedOffer.titleEn || savedOffer.title}" 🎉`)
        );
      }
    } catch (err) {
      notify(lang === 'ar' ? `تعذر حفظ العرض: ${err.message}` : `Failed to save offer: ${err.message}`);
    }
  }

  async function toggleOfferStatus(id) {
    try {
      const res = await apiToggleOffer(currentCafeId, id);
      if (!res?.success || !res.data) throw new Error(res?.error || 'تعذر تحديث حالة العرض.');
      const updated = res.data;
      setOffersList((rows) => rows.map((o) => (o.id === id ? { ...o, ...updated } : o)));
      notify(
        updated.status === 'active' || updated.isActive
          ? (lang === 'ar' ? `تم تفعيل العرض "${updated.title}" 🚀` : `Activated "${updated.titleEn || updated.title}" 🚀`)
          : (lang === 'ar' ? `تم إيقاف العرض "${updated.title}" مؤقتاً` : `Paused "${updated.titleEn || updated.title}"`)
      );
    } catch (err) {
      notify(lang === 'ar' ? `تعذر تغيير الحالة: ${err.message}` : `Failed to toggle offer: ${err.message}`);
    }
  }

  async function duplicateOffer(offer) {
    try {
      const res = await apiCreateOffer(currentCafeId, {
        ...offer,
        id: undefined,
        code: `${offer.code || 'PROMO'}_2`.slice(0, 32),
        title: `${offer.title} (نسخة)`,
        titleEn: `${offer.titleEn || offer.title} (Copy)`,
        status: 'draft',
        isActive: false,
      });
      if (!res?.success || !res.data) throw new Error(res?.error || 'تعذر تكرار العرض.');
      setOffersList((rows) => [res.data, ...rows]);
      notify(lang === 'ar' ? `تم تكرار العرض كمسودة في قاعدة البيانات (${res.data.code})` : `Duplicated offer as draft (${res.data.code})`);
    } catch (err) {
      notify(lang === 'ar' ? `تعذر تكرار العرض: ${err.message}` : `Failed to duplicate offer: ${err.message}`);
    }
  }

  async function deleteOffer(id) {
    const target = offersList.find((o) => o.id === id);
    try {
      const res = await apiDeleteOffer(currentCafeId, id);
      if (!res?.success) throw new Error(res?.error || 'تعذر حذف العرض.');
      setOffersList((rows) => rows.filter((o) => o.id !== id));
      notify(lang === 'ar' ? `تم حذف العرض "${target?.title || ''}" من قاعدة البيانات` : `Deleted offer "${target?.titleEn || target?.title || ''}"`);
    } catch (err) {
      notify(lang === 'ar' ? `تعذر حذف العرض: ${err.message}` : `Failed to delete offer: ${err.message}`);
    }
  }

  function pushOfferToSegment(offer) {
    saveDiscount({
      targetType: offer.segmentKey || 'all',
      type: offer.offerType === 'free_drink' ? 'free' : offer.offerType === 'fixed' ? 'مبلغ ثابت' : 'نسبة',
      value: String(offer.valueNum || 0),
      title: lang === 'ar' ? offer.title : (offer.titleEn || offer.title),
      conflictPolicy: offer.conflictPolicy || 'best_offer',
      minOrder: offer.minOrder || 0,
      maxCap: offer.maxCap || 0,
      validUntil: offer.validUntil || '2026-12-31',
      maxUsages: offer.maxPerUser || 1,
    });
  }

  async function saveLoyaltyProgram(progData) {
    try {
      const res = progData.id
        ? await apiUpdateLoyaltyProgram(currentCafeId, progData.id, progData)
        : await apiCreateLoyaltyProgram(currentCafeId, progData);
      if (!res?.success || !res.data) throw new Error(res?.error || 'تعذر حفظ برنامج الولاء.');
      const listRes = await apiGetCafeLoyaltyPrograms(currentCafeId);
      if (listRes?.success && Array.isArray(listRes.data)) {
        setLoyaltyPrograms(listRes.data);
      }
      setModal(null);
      notify(
        progData.id
          ? (lang === 'ar' ? `تم تحديث برنامج الولاء "${res.data.title}" وحفظه في قاعدة البيانات ✓` : `Updated loyalty program "${res.data.titleEn || res.data.title}" ✓`)
          : (lang === 'ar' ? `تم إنشاء برنامج الولاء "${res.data.title}" وحفظه في قاعدة البيانات 🎉` : `Created loyalty program "${res.data.titleEn || res.data.title}" 🎉`)
      );
    } catch (err) {
      notify(lang === 'ar' ? `تعذر حفظ البرنامج: ${err.message}` : `Failed to save loyalty program: ${err.message}`);
    }
  }

  async function toggleLoyaltyProgram(id) {
    try {
      const res = await apiToggleLoyaltyProgram(currentCafeId, id);
      if (!res?.success || !res.data) throw new Error(res?.error || 'تعذر تغيير الحالة.');
      const updated = res.data;
      setLoyaltyPrograms((rows) => rows.map((p) => (p.id === id ? { ...p, ...updated } : p)));
      notify(
        updated.status === 'active'
          ? (lang === 'ar' ? `تم تفعيل برنامج "${updated.title}" 🚀` : `Activated "${updated.titleEn || updated.title}" 🚀`)
          : (lang === 'ar' ? `تم تجميد برنامج "${updated.title}" مؤقتاً` : `Paused "${updated.titleEn || updated.title}"`)
      );
    } catch (err) {
      notify(lang === 'ar' ? `تعذر تغيير الحالة: ${err.message}` : `Failed to toggle program: ${err.message}`);
    }
  }

  async function setPrimaryLoyaltyProgram(id) {
    try {
      const res = await apiSetPrimaryLoyaltyProgram(currentCafeId, id);
      if (!res?.success) throw new Error(res?.error || 'تعذر التعيين.');
      setLoyaltyPrograms((rows) => rows.map((p) => ({ ...p, isPrimary: p.id === id })));
      notify(lang === 'ar' ? 'تم تعيين هذا البرنامج ككارت الولاء الأساسي في تطبيق العميل ⭐' : 'Set as primary loyalty card in customer app ⭐');
    } catch (err) {
      notify(lang === 'ar' ? `تعذر التعيين: ${err.message}` : `Failed to set primary: ${err.message}`);
    }
  }

  async function deleteLoyaltyProgram(id) {
    const target = loyaltyPrograms.find((p) => p.id === id);
    try {
      const res = await apiDeleteLoyaltyProgram(currentCafeId, id);
      if (!res?.success) throw new Error(res?.error || 'تعذر حذف البرنامج.');
      setLoyaltyPrograms((rows) => rows.filter((p) => p.id !== id));
      notify(lang === 'ar' ? `تم حذف برنامج الولاء "${target?.title || ''}"` : `Deleted loyalty program "${target?.titleEn || target?.title || ''}"`);
    } catch (err) {
      notify(lang === 'ar' ? `تعذر حذف البرنامج: ${err.message}` : `Failed to delete program: ${err.message}`);
    }
  }

  async function saveStaffMember(empData) {
    try {
      if (empData.id) {
        const res = await apiUpdateCafeStaff(currentCafeId, empData.id, empData);
        if (!res?.success) throw new Error(res?.error || 'تعذر تحديث بيانات الموظف.');
        await refreshStaffList();
        notify(lang === 'ar' ? `تم تحديث بيانات وصلاحيات "${empData.name}" ✓` : `Updated "${empData.nameEn || empData.name}" ✓`);
        setModal(null);
      } else {
        const res = await apiCreateCafeStaff(currentCafeId, empData);
        if (!res?.success) throw new Error(res?.error || 'تعذر حفظ الموظف.');
        await refreshStaffList();
        if (res.data?.inviteToken) {
          notify(lang === 'ar' ? `تم إنشاء دعوة "${empData.name}" بنجاح ✉️` : `Invitation created for "${empData.nameEn || empData.name}" ✉️`);
          setModal({
            type: 'staff_invite_created',
            invite: {
              name: empData.name,
              phone: empData.phone,
              inviteToken: res.data.inviteToken,
              inviteExpiresAt: res.data.inviteExpiresAt,
            },
          });
        } else {
          notify(lang === 'ar' ? `تمت إضافة "${empData.name}" إلى فريق العمل 🎉` : `Added "${empData.nameEn || empData.name}" to team 🎉`);
          setModal(null);
        }
      }
    } catch (err) {
      notify(lang === 'ar' ? `خطأ: ${err.message}` : `Error: ${err.message}`);
    }
  }

  async function toggleStaffStatus(id) {
    const target = staffList.find((m) => m.id === id);
    if (!target) return;
    const nextStatus = target.status === 'active' ? 'suspended' : 'active';
    try {
      const res = await apiUpdateCafeStaff(currentCafeId, id, { status: nextStatus });
      if (!res?.success) throw new Error(res?.error || 'تعذر تغيير حالة الحساب.');
      await refreshStaffList();
      notify(
        nextStatus === 'active'
          ? (lang === 'ar' ? `تم تفعيل حساب "${target.name}" ✓` : `Reactivated "${target.nameEn || target.name}" ✓`)
          : (lang === 'ar' ? `تم إيقاف حساب "${target.name}" مؤقتاً` : `Suspended "${target.nameEn || target.name}"`)
      );
    } catch (err) {
      notify(lang === 'ar' ? `تعذر تحديث الحالة: ${err.message}` : `Failed to update status: ${err.message}`);
    }
  }

  async function removeStaffMember(id) {
    const target = staffList.find((m) => m.id === id);
    try {
      const res = await apiDeleteCafeStaff(currentCafeId, id);
      if (!res?.success) throw new Error(res?.error || 'تعذر إزالة الموظف.');
      await refreshStaffList();
      notify(lang === 'ar' ? `تمت إزالة "${target?.name || ''}" من ${ownerHeader.cafeName}` : `Removed "${target?.nameEn || target?.name || ''}" from cafe`);
    } catch (err) {
      notify(lang === 'ar' ? `تعذر إزالة الموظف: ${err.message}` : `Failed to remove staff: ${err.message}`);
    }
  }

  async function saveProduct(productData) {
    let serverResult;
    try {
      serverResult = await apiSaveProduct(currentCafeId, productData);
      if (!serverResult?.success) throw new Error(serverResult?.error || 'تعذر حفظ الصنف على السيرفر.');
    } catch (error) {
      notify(lang === 'ar' ? `لم يتم حفظ الصنف: ${error.message}` : `Product was not saved: ${error.message}`);
      return;
    }
    const rawPrice = parseInt(productData.price.toString().replace(/[^0-9]/g, ''), 10) || 75;
    let nextRows;
    if (productData.isEdit) {
      nextRows = productRows.map((p) => ((productData.id && p.id === productData.id) || p.name === productData.originalName || p.name === productData.name) ? {
        ...p,
        id: productData.id || p.id,
        name: productData.name,
        nameEn: productData.nameEn || p.nameEn || productData.name,
        category: productData.category,
        categoryEn: productData.categoryEn || p.categoryEn || productData.category,
        price: `${rawPrice} ج.م`,
        priceVal: rawPrice,
        costVal: productData.costVal || p.costVal || Math.round(rawPrice * 0.32),
        image: productData.image || p.image,
        stock: productData.stock,
        isAvailable: productData.stock,
        desc: productData.desc || p.desc,
        descEn: productData.descEn || p.descEn,
        calories: productData.calories !== undefined ? productData.calories : (p.calories ?? ''),
        hasSizes: Boolean(productData.hasSizes),
        sizes: Array.isArray(productData.sizes) ? productData.sizes : (p.sizes || []),
        hasSugarOptions: Boolean(productData.hasSugarOptions),
        sugarOptions: Array.isArray(productData.sugarOptions) ? productData.sugarOptions : (p.sugarOptions || []),
        hasMilkOptions: Boolean(productData.hasMilkOptions),
        milkOptions: Array.isArray(productData.milkOptions) ? productData.milkOptions : (p.milkOptions || []),
        hasExtras: Boolean(productData.hasExtras),
        extras: Array.isArray(productData.extras) ? productData.extras : (p.extras || []),
      } : p);
      setProductRows(nextRows);
      notify(`تم حفظ بيانات وإضافات صنف "${productData.name}" بنجاح ✓`);
    } else {
      const newProduct = {
        id: productData.id || `prod-${Date.now()}`,
        name: productData.name,
        nameEn: productData.nameEn || productData.name,
        category: productData.category,
        categoryEn: productData.categoryEn || productData.category,
        price: `${rawPrice} ج.م`,
        priceVal: rawPrice,
        productDiscountActive: Boolean(productData.productDiscountActive),
        productDiscountType: productData.productDiscountType || 'percentage',
        productDiscountValue: Number(productData.productDiscountValue) || 0,
        productDiscountStartsAt: productData.productDiscountStartsAt || '',
        productDiscountEndsAt: productData.productDiscountEndsAt || '',
        costVal: productData.costVal || Math.round(rawPrice * 0.32),
        image: productData.image || 'https://images.unsplash.com/photo-1514432324607-a09d9b4aefdd?w=400&h=400&fit=crop',
        stock: productData.stock !== false,
        isAvailable: productData.stock !== false,
        desc: productData.desc || 'صنف جديد مميز مضاف حديثاً لقائمة المقهى.',
        descEn: productData.descEn || 'Freshly added signature item on the cafe menu.',
        isBestSeller: false,
        soldToday: 0,
        calories: productData.calories ?? '',
        hasSizes: Boolean(productData.hasSizes),
        sizes: Array.isArray(productData.sizes) ? productData.sizes : [],
        hasSugarOptions: Boolean(productData.hasSugarOptions),
        sugarOptions: Array.isArray(productData.sugarOptions) ? productData.sugarOptions : [],
        hasMilkOptions: Boolean(productData.hasMilkOptions),
        milkOptions: Array.isArray(productData.milkOptions) ? productData.milkOptions : [],
        hasExtras: Boolean(productData.hasExtras),
        extras: Array.isArray(productData.extras) ? productData.extras : [],
      };
      nextRows = [newProduct, ...productRows];
      setProductRows(nextRows);
      notify(`تمت إضافة صنف "${productData.name}" إلى المنيو بنجاح 🎉`);
    }
    try {
      localStorage.setItem(`cupback_products_${currentCafeId}`, JSON.stringify(nextRows));
    } catch (_) {}
    setModal(null);
  }

  async function deleteProduct(productName) {
    const target = productRows.find((p) => p.name === productName || p.id === productName);
    const prodId = target?.id || productName;
    try {
      const result = await apiDeleteProduct(currentCafeId, prodId);
      if (!result?.success) throw new Error(result?.error || 'تعذر حذف الصنف من السيرفر.');
    } catch (error) {
      notify(lang === 'ar' ? `لم يتم الحذف: ${error.message}` : `Delete failed: ${error.message}`);
      return;
    }
    const nextRows = productRows.filter((p) => p.name !== productName && p.id !== productName);
    setProductRows(nextRows);
    try {
      localStorage.setItem(`cupback_products_${currentCafeId}`, JSON.stringify(nextRows));
    } catch (_) {}
    notify(`تم حذف صنف "${productName}" من المنيو`);
    setModal(null);
  }

  async function createQuickOrder(orderData) {
    let result;
    try {
      result = await apiCreateQuickOrder({
        ...orderData,
        cafeId: currentCafeId,
        orderType: 'pos',
        idempotencyKey: globalThis.crypto?.randomUUID?.() || `pos-${Date.now()}-${Math.random().toString(36).slice(2)}`,
      });
      if (!result?.success) throw new Error(result?.error || 'تعذر حفظ الطلب.');
    } catch (error) {
      notify(lang === 'ar' ? `لم يتم تسجيل الطلب: ${error.message}` : `Order was not saved: ${error.message}`);
      return;
    }
    const newOrder = result.data;
    const newId = newOrder.id;
    const snapshotRows = ordersRowsRef.current;
    setOrdersRows((rows) => [newOrder, ...rows.filter((o) => o.id !== newId)]);
    setNewOrdersCount((c) => applyIncomingOrderCount(c, { prevRows: snapshotRows, incomingOrder: newOrder }));
    setNotifications((notifs) => [
      { id: Date.now(), title: `طلب جديد ${newId} من ${newOrder.customer}`, time: 'الآن', unread: true, type: 'order' },
      ...notifs
    ]);
    notify(`تم تسجيل الطلب ${newId} بقيمة ${newOrder.total}`);
    setModal(null);
  }

  async function updateCafeStatus(statusData) {
    try {
      const result = await apiUpdateCafeStatus(currentCafeId, statusData);
      if (!result?.success) throw new Error(result?.error || 'تعذر تحديث حالة الكافيه.');
    } catch (error) {
      notify(lang === 'ar' ? `لم يتم تحديث الحالة: ${error.message}` : `Status was not updated: ${error.message}`);
      return;
    }
    setCafeStatus(statusData);
    notify(`تم تحديث حالة الكافيه: ${statusData.label}`);
    setModal(null);
  }

  if (!authChecked) return <div style={{ minHeight: '100vh', display: 'grid', placeItems: 'center', fontFamily: 'Cairo, sans-serif' }}>جارٍ التحقق من الجلسة…</div>;
  if (!ownerSession) return <Suspense fallback={null}><OwnerLogin onLogin={(session) => { setOwnerSession(session); if (session.cafeId) setCurrentCafeId(session.cafeId); }} /></Suspense>;

  if (ownerSession.role === 'platform_admin') {
    return <Suspense fallback={null}><PlatformAdminDashboard session={ownerSession} onLogout={() => setOwnerSession(null)} /></Suspense>;
  }

  return <Suspense fallback={null}><div className={`app-shell ${lang === 'en' ? 'ltr-mode' : 'rtl-mode'}`} dir={lang === 'en' ? 'ltr' : 'rtl'}>
    <aside className="sidebar">
      <div className="brand-lockup"><div className="brand-mark"><span>c</span></div><div><strong>cupback</strong><small>{lang === 'ar' ? 'بوابة الكافيه' : 'Cafe Portal'}</small></div></div>
      <div
        className="demo-chip"
        style={{
          background: isApiConnected ? 'rgba(34, 197, 94, 0.12)' : 'rgba(239, 68, 68, 0.15)',
          border: `1px solid ${isApiConnected ? 'rgba(34, 197, 94, 0.3)' : 'rgba(239, 68, 68, 0.4)'}`,
          cursor: isApiConnected ? 'default' : 'pointer',
        }}
        onClick={() => {
          if (!isApiConnected) {
            getCafeDetails(currentCafeId).then((res) => {
              if (res?.success) setIsApiConnected(true);
            }).catch(() => {});
          }
        }}
        title={isApiConnected ? 'متصل بالسيرفر' : 'اضغط لإعادة محاولة الاتصال بالسيرفر'}
      >
        <span className={`pulse ${isApiConnected ? 'pulse-live' : ''}`} style={{ background: isApiConnected ? '#22c55e' : '#ef4444' }} />
        {isApiConnected
          ? (lang === 'ar' ? 'متصل لحظياً بالموبايل · ' + currentCafeId : 'Live Sync with App · ' + currentCafeId)
          : (lang === 'ar' ? '⚠️ السيرفر غير متصل (اضغط للتوصيل)' : '⚠️ Backend Disconnected (Click to retry)')}
      </div>
      <div className="cafe-switch" title={lang === 'ar' ? 'نطاق الإدارة: كافيهك المحدد فقط' : 'Management Scope: Your cafe only'}>
        <div className="cafe-avatar">ز</div>
        <div className="cafe-name">
          <strong>{t('cafeName')}</strong>
          <span>{t('branchName')}</span>
        </div>
        <span className="chevron" style={{ fontSize: '11px', fontWeight: 800, color: '#b96d3c' }}>{currentCafeId}</span>
      </div>
      <nav className="nav-list" aria-label={lang === 'ar' ? 'القائمة الرئيسية' : 'Main Menu'}>
        {sections.filter((section) => canAccessSection(section.id)).map((section) => {
          const badgeLabel = section.id === 'orders' ? formatOrdersBadge(newOrdersCount) : (section.badge || '');
          return <div key={section.id}>
            {section.group && <div className="nav-group">{section.group}</div>}
            <button className={`nav-item ${active === section.id ? 'active' : ''}`} onClick={() => setActive(section.id)}>
              <span className="nav-icon">{section.icon}</span><span>{section.label}</span>{badgeLabel && <span className="nav-badge">{badgeLabel}</span>}
            </button>
          </div>;
        })}
      </nav>
      <div className="sidebar-bottom"><div className="help-card"><span className="help-icon">?</span><div><strong>{t('helpTitle')}</strong><small>{t('helpSub')}</small></div><span>↗</span></div><div className="user-mini"><div className="user-avatar">{ownerHeader.ownerName.slice(0, 1) || '☕'}</div><div><strong>{ownerHeader.ownerName}</strong><small>{isCafeOwner ? t('ownerRole') : (ownerSession?.roleLabel || (lang === 'ar' ? 'موظف الكافيه' : 'Cafe Staff'))}</small></div><button className="dots" title={lang === 'ar' ? 'تسجيل الخروج' : 'Sign out'} onClick={async () => { try { await ownerLogout(); } finally { setOwnerSession(null); } }}>↪</button></div></div>
    </aside>

    <main className="main-area">
      <header className="topbar">
        <div className="breadcrumb">
          <span>{t('cafeName')}</span><b>/</b><strong>{current.label}</strong>
        </div>
        <div className="top-actions">
          <span className="today-date">
            {new Date().toLocaleDateString(lang === 'ar' ? 'ar-EG' : 'en-US', {
              weekday: 'long',
              day: 'numeric',
              month: 'long',
              year: 'numeric',
            })}
          </span>
          <div className="notification-bell-wrap">
            <button
              className="icon-button notification"
              aria-label={t('notificationsTitle')}
              onClick={() => setShowNotifications(!showNotifications)}
            >
              ♧{notifications.some((n) => n.unread) && <i />}
            </button>
            {showNotifications && (
              <div className="notif-dropdown">
                <div className="notif-drop-head">
                  <strong>{t('notificationsTitle')}</strong>
                  <button
                    onClick={() => {
                      setNotifications((list) => list.map((item) => ({ ...item, unread: false })));
                      notify(lang === 'ar' ? 'تم تعيين كل التنبيهات كمقروءة' : 'All alerts marked as read');
                    }}
                  >
                    {t('markAllRead')}
                  </button>
                </div>
                <div className="notif-drop-items">
                  {notifications.map((n) => (
                    <div
                      key={n.id}
                      className={`notif-drop-item ${n.unread ? 'unread' : ''}`}
                      onClick={() => {
                        if (n.type === 'order') setActive('orders');
                        if (n.type === 'stock') setActive('menu');
                        setShowNotifications(false);
                      }}
                    >
                      <span className="notif-drop-indicator" />
                      <div>
                        <strong>{n.title}</strong>
                        <small>{n.time}</small>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
          <span className="top-divider" />
          <button
            className="language-toggle-btn"
            onClick={() => {
              const next = lang === 'ar' ? 'en' : 'ar';
              setLang(next);
              notify(next === 'en' ? 'Switched to English interface' : 'تم التحويل إلى الواجهة العربية');
            }}
            title={lang === 'ar' ? 'Switch to English' : 'التحويل للعربية'}
          >
            🌐 <span>{lang === 'ar' ? 'English' : 'عربي'}</span>
          </button>
        </div>
      </header>

      <div className="page-content">
        <Suspense fallback={<div className="panel" style={{ padding: 24, textAlign: 'center' }}>{lang === 'ar' ? 'جاري التحميل...' : 'Loading...'}</div>}>
        {active === 'home' && (
          <Dashboard
            cafeId={currentCafeId}
            range={range}
            setRange={setRange}
            setActive={setActive}
            ordersRows={ordersRows}
            onAdvance={advanceOrder}
            onReject={(order) => setModal({ type: 'reject', order })}
            products={productRows}
            cafeStatus={cafeStatus}
            openModal={setModal}
            onToggleStock={handleToggleStockDirect}
            refreshTrigger={financeRefreshTrigger}
            isOwner={isCafeOwner}
            canCreateOrder={hasPermission('orders')}
            canManageMenu={hasPermission('menu')}
            canManageStock={hasPermission('menu') || hasPermission('stock')}
            canViewReports={hasPermission('reports')}
            notify={notify}
            lang={lang}
            t={t}
          />
        )}
        {active === 'orders' && (
          <OrdersPage
            rows={ordersRows}
            cafeIdentity={cafeIdentity}
            onRefreshOrders={async (params = {}) => {
              const res = await apiGetCafeOrders(currentCafeId, { limit: 100, ...params });
              if (res?.success && Array.isArray(res.data)) {
                setOrdersRows(res.data);
                if (typeof res.newOrdersCount === 'number') {
                  setNewOrdersCount(res.newOrdersCount);
                }
              }
            }}
            onAdvance={advanceOrder}
            onReject={(order) => setModal({ type: 'reject', order })}
            openModal={setModal}
            notify={notify}
            lang={lang}
            t={t}
          />
        )}
        {active === 'menu' && (
          <MenuPage
            rows={productRows}
            ordersRows={ordersRows}
            setRows={setProductRows}
            openModal={setModal}
            notify={notify}
            lang={lang}
            t={t}
            onToggleStock={handleToggleStockDirect}
            onRestockAll={async () => {
              await apiRestockAllProducts(currentCafeId);
              setProductRows((prev) => {
                const next = prev.map((p) => ({ ...p, stock: true, isAvailable: true }));
                try { localStorage.setItem(`cupback_products_${currentCafeId}`, JSON.stringify(next)); } catch (_) {}
                return next;
              });
            }}
            onDeleteProduct={deleteProduct}
          />
        )}
        {active === 'customers' && (
          <CustomersPage
            cafeId={currentCafeId}
            cafeName={ownerHeader.cafeName}
            branchName={ownerHeader.branchLabel}
            customers={customers}
            initialSummary={customersSummary}
            initialPagination={customersPagination}
            refreshTrigger={customersRefreshTrigger}
            openModal={setModal}
            notify={notify}
            lang={lang}
            t={t}
          />
        )}
        {active === 'reviews' && (
          <CafeReviewsPage cafeId={currentCafeId} lang={lang} canReply={isCafeOwner} />
        )}
        {active === 'offers' && (
          <OffersPage
            offers={offersList}
            loyaltyPrograms={loyaltyPrograms}
            customers={customers}
            cafeName={ownerHeader.cafeName}
            branchName={ownerHeader.branchLabel}
            onToggleStatus={toggleOfferStatus}
            onDuplicate={duplicateOffer}
            onDelete={deleteOffer}
            onPushToSegment={pushOfferToSegment}
            onToggleLoyalty={toggleLoyaltyProgram}
            onSetPrimaryLoyalty={setPrimaryLoyaltyProgram}
            onDeleteLoyalty={deleteLoyaltyProgram}
            openModal={setModal}
            notify={notify}
            lang={lang}
            t={t}
          />
        )}
        {active === 'staff' && (
          <StaffPage
            staff={staffList}
            cafeName={ownerHeader.cafeName}
            branchName={ownerHeader.branchLabel}
            isOwner={isCafeOwner}
            loading={staffLoading}
            onToggleStatus={toggleStaffStatus}
            onRemove={removeStaffMember}
            openModal={setModal}
            notify={notify}
            lang={lang}
            t={t}
          />
        )}
        {active === 'payroll' && (
          <FinanceHub
            cafeId={currentCafeId}
            cafeName={ownerHeader.cafeName}
            refreshTrigger={financeRefreshTrigger}
            notify={notify}
            lang={lang}
          />
        )}
        {active === 'branding' && (
          <BrandingStudio
            products={productRows}
            setProducts={setProductRows}
            published={published}
            setPublished={setPublished}
            brandColor={brandColor}
            setBrandColor={setBrandColor}
            brandFont={brandFont}
            setBrandFont={setBrandFont}
            brandingConfig={brandingConfig}
            setBrandingConfig={setBrandingConfig}
            notify={notify}
            lang={lang}
            t={t}
            onSaveProductConfig={async (product) => {
              const result = await apiSaveProduct(currentCafeId, {
                ...product,
                id: product.id,
                originalName: product.name,
                isEdit: true,
              });
              if (!result?.success) throw new Error(result?.error || 'API save failed');
              try {
                const saved = result.data;
                const next = productRows.map((row) => row.id === product.id ? { ...row, ...saved } : row);
                localStorage.setItem(`cupback_products_${currentCafeId}`, JSON.stringify(next));
              } catch (_) {}
            }}
            onUploadBrandingImage={async (dataUrl) => {
              return apiUploadCafeBrandingImage(currentCafeId, dataUrl);
            }}
            onPublishBranding={async (config) => {
              const result = await apiUpdateCafeBranding(currentCafeId, config);
              if (!result?.success) throw new Error(result?.error || 'API save failed');
              setBrandingConfig(result.data);
              if (result.data?.primaryColor) setBrandColor(result.data.primaryColor);
              if (result.data?.fontFamily) setBrandFont(result.data.fontFamily);
              try {
                localStorage.setItem(`cupback_branding_${currentCafeId}`, JSON.stringify(result.data));
              } catch (_) {}
            }}
          />
        )}
        {active === 'reports' && (
          <ReportsPage
            range={range}
            setRange={setRange}
            notify={notify}
            lang={lang}
            setActive={setActive}
            cafeId={currentCafeId}
            cafeName={brandingConfig?.name || cafeMeta?.name || ''}
            cafeNameEn={brandingConfig?.nameEn || cafeMeta?.nameEn || ''}
            branchName={brandingConfig?.socials?.mapsLocation || cafeMeta?.location || ''}
            ownerName={ownerHeader.ownerName}
            refreshTrigger={financeRefreshTrigger}
          />
        )}
        {active === 'settings' && (
          <SettingsPage
            cafeId={currentCafeId}
            cafeNameAr={cafeIdentity?.name || ''}
            cafeNameEn={cafeIdentity?.nameEn || ''}
            branchName={ownerHeader.branchLabel}
            cafeStatus={cafeStatus}
            onUpdateCafeStatus={updateCafeStatus}
            notify={notify}
            lang={lang}
            t={t}
            setActive={setActive}
            openModal={setModal}
          />
        )}
        </Suspense>
      </div>
    </main>
    {notice && <div className="toast"><span>✓</span>{notice}</div>}
    {modal && (
      <Suspense fallback={null}>
        <Modal
          key={`${modal.type}-${modal.offer?.id || modal.program?.id || modal.employee?.id || modal.campaign?.id || modal.product?.name || modal.customer?.name || ''}`}
          modal={modal}
          close={() => setModal(null)}
          setModal={setModal}
          cafeId={currentCafeId}
          cafeName={ownerHeader.cafeName}
          branchName={ownerHeader.branchLabel}
          onRefreshCustomers={() => setCustomersRefreshTrigger((n) => n + 1)}
          customers={customers}
          products={productRows}
          platformCategories={platformCategories}
          onSaveDiscount={saveDiscount}
          onSaveOffer={saveOffer}
          onSaveLoyaltyProgram={saveLoyaltyProgram}
          onSaveStaffMember={saveStaffMember}
          onAddCustomer={addCustomer}
          onSaveProduct={saveProduct}
          onDeleteProduct={deleteProduct}
          onCreateOrder={createQuickOrder}
          onUpdateCafeStatus={updateCafeStatus}
          onAdvanceOrder={advanceOrder}
          onReject={rejectOrder}
          notify={notify}
          lang={lang}
          t={t}
        />
      </Suspense>
    )}
  </div></Suspense>;
}

export default App;
