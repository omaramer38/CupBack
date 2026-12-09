import { useEffect, useMemo, useState } from 'react';
import { ROLE_PRESETS, STAFF_PERMISSIONS, orderStatusMap } from '../../data/ownerDashboardData.js';
import {
  getCafeCustomerOrders as apiGetCafeCustomerOrders,
  getCafeCustomers as apiGetCafeCustomers,
  getCafeStaffActivity as apiGetCafeStaffActivity,
  removeCafeCustomerDiscount as apiRemoveCafeCustomerDiscount,
  stampLoyaltyCup as apiStampLoyaltyCup,
  uploadCafeBrandingImage as apiUploadCafeBrandingImage,
} from '../../utils/api.js';
import {
  exportCustomersToCSV,
  exportCustomersToExcel,
  exportOrdersToCSV,
  exportOrdersToExcel,
} from '../../utils/exporters.js';
import { compressImageFile } from '../../utils/imageCompression.js';
import { money } from '../../utils/orderFormatters.js';

function Modal({
  modal,
  close,
  setModal,
  cafeId = '',
  cafeName = 'كافيهك',
  branchName = '',
  onRefreshCustomers,
  customers,
  products = [],
  platformCategories = [],
  onSaveDiscount,
  onSaveOffer,
  onSaveLoyaltyProgram,
  onSaveStaffMember,
  onAddCustomer,
  onSaveProduct,
  onDeleteProduct,
  onCreateOrder,
  onUpdateCafeStatus,
  onAdvanceOrder,
  onReject,
  notify,
  lang = 'ar',
  t,
}) {
  const [value, setValue] = useState('10');
  const [type, setType] = useState('نسبة');
  const [title, setTitle] = useState('');
  const customer = modal.customer || {};
  const [targetCustomer, setTargetCustomer] = useState(customer.name || '');
  const [targetCustomerId, setTargetCustomerId] = useState(customer.id || '');
  const [custSearchQuery, setCustSearchQuery] = useState('');
  const [custSearchResults, setCustSearchResults] = useState([]);
  const [customerOrders, setCustomerOrders] = useState([]);
  const [customerOrdersLoading, setCustomerOrdersLoading] = useState(false);
  const [reason, setReason] = useState('');

  // Flexible Custom Discount states
  const hasBulkSelected = Array.isArray(modal.selectedCustomerIds) && modal.selectedCustomerIds.length > 0;
  const [discountAudience, setDiscountAudience] = useState(
    hasBulkSelected ? 'selected' : (customer.name ? 'single' : 'all')
  );
  const [minSpend, setMinSpend] = useState('0');
  const [maxCap, setMaxCap] = useState('0');
  const [conflictPolicy, setConflictPolicy] = useState('best_offer'); // 'best_offer' | 'override' | 'exclude_existing'
  const [discountStartsAt, setDiscountStartsAt] = useState(() => new Date().toISOString().slice(0, 10));
  const [discountExpiry, setDiscountExpiry] = useState(() => new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10));
  const [discountMaxUsages, setDiscountMaxUsages] = useState('1');

  useEffect(() => {
    if (modal.type !== 'customer' || !customer.id) {
      setCustomerOrders([]);
      return;
    }
    let activeReq = true;
    setCustomerOrdersLoading(true);
    apiGetCafeCustomerOrders(cafeId, customer.id, 5)
      .then((res) => {
        if (activeReq && res?.success && Array.isArray(res.data)) {
          setCustomerOrders(res.data);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (activeReq) setCustomerOrdersLoading(false);
      });
    return () => { activeReq = false; };
  }, [modal.type, cafeId, customer.id]);

  useEffect(() => {
    if (modal.type !== 'discount' || discountAudience !== 'single') return;
    let activeReq = true;
    const timer = setTimeout(() => {
      apiGetCafeCustomers(cafeId, { search: custSearchQuery.trim(), pageSize: 20 })
        .then((res) => {
          if (activeReq && res?.success && Array.isArray(res.data)) {
            setCustSearchResults(res.data);
          }
        })
        .catch(() => {});
    }, 200);
    return () => {
      activeReq = false;
      clearTimeout(timer);
    };
  }, [modal.type, discountAudience, cafeId, custSearchQuery]);

  // Dynamic targeting list calculation for real-time conflict analysis
  const targetedSummaryCount = useMemo(() => {
    if (modal.type !== 'discount') return 0;
    if (discountAudience === 'selected') return modal.selectedCustomerIds?.length || 0;
    if (discountAudience === 'single') return (targetCustomerId || customer.id || targetCustomer || customer.name) ? 1 : 0;
    const s = modal.summary;
    if (s) {
      if (discountAudience === 'all') return s.totalCount || 0;
      if (discountAudience === 'vip') return s.vipCount || 0;
      if (discountAudience === 'returning') return s.returningCount || 0;
      if (discountAudience === 'new') return s.newCount || 0;
      if (discountAudience === 'at_risk') return s.atRiskCount || 0;
    }
    return (modal.customers || customers || []).length;
  }, [modal.type, modal.summary, modal.selectedCustomerIds, modal.customers, customers, discountAudience, targetCustomerId, targetCustomer, customer.id, customer.name]);

  const targetedCustomerList = useMemo(() => {
    if (modal.type !== 'discount') return [];
    const list = custSearchResults.length > 0 ? custSearchResults : (modal.customers || customers || []);
    if (discountAudience === 'single') {
      const cId = targetCustomerId || customer.id;
      const cName = targetCustomer || customer.name;
      return list.filter((c) => (cId && c.id === cId) || c.name === cName);
    }
    return list;
  }, [modal.type, custSearchResults, modal.customers, customers, discountAudience, targetCustomerId, targetCustomer, customer.id, customer.name]);

  const targetHasDiscountCount = targetedCustomerList.filter((c) => c.discount && c.discount !== 'لا يوجد' && c.discount !== 'None').length;

  // New Customer states
  const [newCustName, setNewCustName] = useState('');
  const [newCustNameEn, setNewCustNameEn] = useState('');
  const [newCustPhone, setNewCustPhone] = useState('');
  const [newCustSpend, setNewCustSpend] = useState('0');
  const [newCustFav, setNewCustFav] = useState('');
  const [exportScope, setExportScope] = useState('filtered');

  // Offer Create / Edit & Preview Simulator states
  const editingOffer = modal.offer || {};
  const [offerTitle, setOfferTitle] = useState(editingOffer.title || '');
  const [offerTitleEn, setOfferTitleEn] = useState(editingOffer.titleEn || '');
  const [offerDetail, setOfferDetail] = useState(editingOffer.detail || '');
  const [offerDetailEn, setOfferDetailEn] = useState(editingOffer.detailEn || '');
  const [offerCode, setOfferCode] = useState(editingOffer.code || 'CAFE15');
  const [offerType, setOfferType] = useState(editingOffer.offerType || 'percent');
  const [offerValueNum, setOfferValueNum] = useState(editingOffer.valueNum !== undefined ? String(editingOffer.valueNum) : '15');
  const [offerSegmentKey, setOfferSegmentKey] = useState(editingOffer.segmentKey || 'new');
  const [offerMinOrder, setOfferMinOrder] = useState(editingOffer.minOrder !== undefined ? String(editingOffer.minOrder) : '60');
  const [offerMaxCap, setOfferMaxCap] = useState(editingOffer.maxCap !== undefined ? String(editingOffer.maxCap) : '45');
  const [offerMaxUses, setOfferMaxUses] = useState(editingOffer.maxUses ? String(editingOffer.maxUses) : '');
  const [offerMaxPerUser, setOfferMaxPerUser] = useState(editingOffer.maxPerUser ? String(editingOffer.maxPerUser) : '1');
  const [offerValidUntil, setOfferValidUntil] = useState(editingOffer.validUntil || '2026-11-30');
  const [offerNoExpiry, setOfferNoExpiry] = useState(Boolean(editingOffer.id && !editingOffer.validUntil));
  const [offerConflictPolicy, setOfferConflictPolicy] = useState(editingOffer.conflictPolicy || 'best_offer');
  const [offerStatus, setOfferStatus] = useState(editingOffer.status || 'active');
  const [offerChannel, setOfferChannel] = useState(editingOffer.channel || 'تطبيق + QR');
  const [applyOfferToCrm, setApplyOfferToCrm] = useState(false);

  const [simSubtotal, setSimSubtotal] = useState('160');
  const [simHasOtherOffer, setSimHasOtherOffer] = useState(true);
  const [simOtherValue, setSimOtherValue] = useState('10');

  // Loyalty Program Create / Edit & Cycle Simulator states
  const editingProg = modal.program || {};
  const [loyTitle, setLoyTitle] = useState(editingProg.title || '');
  const [loyTitleEn, setLoyTitleEn] = useState(editingProg.titleEn || '');
  const [loyDesc, setLoyDesc] = useState(editingProg.description || '');
  const [loyDescEn, setLoyDescEn] = useState(editingProg.descriptionEn || '');
  const [loyRequiredOrders, setLoyRequiredOrders] = useState(editingProg.requiredOrders ? String(editingProg.requiredOrders) : '6');
  const [loyRewardType, setLoyRewardType] = useState(editingProg.rewardType || 'free_item');
  const [loyRewardValue, setLoyRewardValue] = useState(editingProg.rewardValue !== undefined ? String(editingProg.rewardValue) : '15');
  const [loyMaxCap, setLoyMaxCap] = useState(editingProg.maxRewardCap !== undefined ? String(editingProg.maxRewardCap) : '95');
  const [loyScope, setLoyScope] = useState(editingProg.scope || 'entireMenu');
  const [loyTargetCategory, setLoyTargetCategory] = useState(editingProg.targetCategory || 'قهوة باردة');
  const [loyTargetProduct, setLoyTargetProduct] = useState(editingProg.targetProduct || products[0]?.name || 'سبانش لاتيه مثلج');
  const [loyMinSpend, setLoyMinSpend] = useState(editingProg.minSpend !== undefined ? String(editingProg.minSpend) : '45');
  const [loyStatus, setLoyStatus] = useState(editingProg.status || 'active');
  const [loyIsPrimary, setLoyIsPrimary] = useState(Boolean(editingProg.isPrimary));
  const [simLoyOrderCount, setSimLoyOrderCount] = useState(Math.max(1, (Number(editingProg.requiredOrders) || 6) - 1));
  const [simLoyStackWithPromo, setSimLoyStackWithPromo] = useState(false);

  // Staff & RBAC Permissions states
  const editingEmp = modal.employee || {};
  const [empName, setEmpName] = useState(editingEmp.name || '');
  const [empNameEn, setEmpNameEn] = useState(editingEmp.nameEn || '');
  const [empPhone, setEmpPhone] = useState(editingEmp.phone || '');
  const [empEmail, setEmpEmail] = useState(editingEmp.email || '');
  const [empRoleKey, setEmpRoleKey] = useState(editingEmp.roleKey || 'barista');
  const [empRoleLabel, setEmpRoleLabel] = useState(editingEmp.roleLabel || 'باريستا');
  const [empPerms, setEmpPerms] = useState(editingEmp.permissions || ROLE_PRESETS.barista.perms);
  const [empStatus, setEmpStatus] = useState(editingEmp.status || 'active');
  const [empMode, setEmpMode] = useState('invite');
  const [empPassword, setEmpPassword] = useState('');
  const [staffActivityLogs, setStaffActivityLogs] = useState([]);
  const [staffActivityLoading, setStaffActivityLoading] = useState(false);

  useEffect(() => {
    if (modal.type !== 'staff_activity' || !editingEmp.id) return;
    let active = true;
    setStaffActivityLoading(true);
    apiGetCafeStaffActivity(cafeId, editingEmp.id, { pageSize: 30 })
      .then((res) => {
        if (active && res?.success && Array.isArray(res.data?.items)) {
          setStaffActivityLogs(res.data.items);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) setStaffActivityLoading(false);
      });
    return () => { active = false; };
  }, [modal.type, cafeId, editingEmp.id]);

  // Cafe Status states
  const currentStatus = modal.currentStatus || {};
  const [statusKey, setStatusKey] = useState(currentStatus.stateKey || 'open');
  const [statusNote, setStatusNote] = useState(currentStatus.note || 'الشيفت يسير بانتظام واستقبال الطلبات متاح لجميع العملاء.');

  // Quick POS Order states
  const [posCustomer, setPosCustomer] = useState('عميل صالة (طلب نقدي)');
  const [posItems, setPosItems] = useState({});

  // Product CRUD states
  const editingProduct = modal.product;
  const [prodName, setProdName] = useState(editingProduct?.name || '');
  const [prodNameEn, setProdNameEn] = useState(editingProduct?.nameEn || '');
  const [prodCategory, setProdCategory] = useState(
    editingProduct?.category || platformCategories[0]?.nameAr || 'قهوة ساخنة'
  );
  const [prodPrice, setProdPrice] = useState(editingProduct?.price?.replace(/[^0-9]/g, '') || '85');
  const [prodCost, setProdCost] = useState(String(editingProduct?.costVal ?? Math.round(Number(editingProduct?.priceVal || 85) * 0.32)));
  const [prodCalories, setProdCalories] = useState(() => {
    const raw = editingProduct?.calories;
    if (raw === undefined || raw === null || String(raw).trim() === '') return '';
    return String(raw).replace(/[^0-9.]/g, '');
  });
  const [prodStock, setProdStock] = useState(editingProduct ? editingProduct.stock : true);
  const [prodDiscountActive, setProdDiscountActive] = useState(Boolean(editingProduct?.productDiscountActive));
  const [prodDiscountType, setProdDiscountType] = useState(editingProduct?.productDiscountType || 'percentage');
  const [prodDiscountValue, setProdDiscountValue] = useState(String(editingProduct?.productDiscountValue || '10'));
  const [prodDiscountStartsAt, setProdDiscountStartsAt] = useState(editingProduct?.productDiscountStartsAt || '');
  const [prodDiscountEndsAt, setProdDiscountEndsAt] = useState(editingProduct?.productDiscountEndsAt || '');
  const [prodDesc, setProdDesc] = useState(editingProduct?.desc || '');
  const [prodDescEn, setProdDescEn] = useState(editingProduct?.descEn || '');
  const [prodImage, setProdImage] = useState(editingProduct?.image || 'https://images.unsplash.com/photo-1553530666-ba11a7da3888?w=400&h=400&fit=crop');
  const [prodHasSizes, setProdHasSizes] = useState(Boolean(editingProduct?.hasSizes || (editingProduct?.sizes?.length > 0)));
  const [prodSizes, setProdSizes] = useState(() => (Array.isArray(editingProduct?.sizes) ? editingProduct.sizes : []));
  const [prodHasSugar, setProdHasSugar] = useState(Boolean(editingProduct?.hasSugarOptions || (editingProduct?.sugarOptions?.length > 0)));
  const [prodSugarOptions, setProdSugarOptions] = useState(() => (Array.isArray(editingProduct?.sugarOptions) ? editingProduct.sugarOptions : []));
  const [prodHasMilk, setProdHasMilk] = useState(Boolean(editingProduct?.hasMilkOptions || (editingProduct?.milkOptions?.length > 0)));
  const [prodMilkOptions, setProdMilkOptions] = useState(() => (Array.isArray(editingProduct?.milkOptions) ? editingProduct.milkOptions : []));
  const [prodHasExtras, setProdHasExtras] = useState(Boolean(editingProduct?.hasExtras || (editingProduct?.extras?.length > 0)));
  const [prodExtras, setProdExtras] = useState(() => (Array.isArray(editingProduct?.extras) ? editingProduct.extras : []));

  // Image Presets for Quick Selection
  const imagePresets = [
    { label: 'سموزي بلوبري', url: 'https://images.unsplash.com/photo-1553530666-ba11a7da3888?w=320&h=320&fit=crop' },
    { label: 'سبانش لاتيه', url: 'https://images.unsplash.com/photo-1461023058943-07fcbe16d735?w=320&h=320&fit=crop' },
    { label: 'فلات وايت ساخن', url: 'https://images.unsplash.com/photo-1577968897966-3d4325b36b61?w=320&h=320&fit=crop' },
    { label: 'كولد برو منعش', url: 'https://images.unsplash.com/photo-1517701550927-30cf4ba1dba5?w=320&h=320&fit=crop' },
    { label: 'كرواسون زبدة', url: 'https://images.unsplash.com/photo-1555507036-ab1f4038808a?w=320&h=320&fit=crop' },
    { label: 'كوكيز شوكولاتة', url: 'https://images.unsplash.com/photo-1499636136210-6f4ee915583e?w=320&h=320&fit=crop' },
  ];

  // File Upload Handler — compresses client-side & uploads via S3/media endpoint (never stores base64 in catalog)
  const [prodImageUploading, setProdImageUploading] = useState(false);
  const handleFileUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setProdImageUploading(true);
    try {
      const compressedDataUrl = await compressImageFile(file, { maxWidth: 1024, maxHeight: 1024, quality: 0.82 });
      const res = await apiUploadCafeBrandingImage(cafeId, compressedDataUrl);
      const uploadedUrl = res?.data?.url || res?.url || '';
      if (!res?.success || !uploadedUrl) {
        throw new Error(res?.error || 'تعذر رفع الصورة إلى الخادم');
      }
      setProdImage(uploadedUrl);
      notify('تم ضغط ورفع الصورة بنجاح');
    } catch (err) {
      notify(err?.message || 'فشل رفع الصورة');
    } finally {
      setProdImageUploading(false);
      e.target.value = '';
    }
  };

  // Pos order total calculation
  const posTotal = useMemo(() => {
    return Object.entries(posItems).reduce((sum, [pName, qty]) => {
      if (qty <= 0) return sum;
      const found = products.find((p) => p.name === pName);
      const num = Number(found?.priceVal) || parseInt(found?.price?.replace(/[^0-9]/g, '') || '0', 10) || 75;
      const discounted = found?.productDiscountActive
        ? Math.max(0, num - (found.productDiscountType === 'percentage' ? num * Number(found.productDiscountValue || 0) / 100 : Number(found.productDiscountValue || 0)))
        : num;
      return sum + (discounted * qty);
    }, 0);
  }, [posItems, products]);

  const save = () => {
    if (modal.type === 'discount') {
      if (discountAudience === 'single' && !targetCustomerId && !customer.id && !targetCustomer && !customer.name) {
        return notify(lang === 'ar' ? 'اختار العميل المستهدف أولاً' : 'Please select target customer first');
      }
      if (discountStartsAt && discountExpiry && discountStartsAt > discountExpiry) {
        return notify(lang === 'ar' ? 'تاريخ بداية الخصم يجب أن يكون قبل أو يساوي تاريخ الانتهاء' : 'Start date must be on or before end date');
      }
      return onSaveDiscount({
        targetType: discountAudience,
        selectedCustomerIds: modal.selectedCustomerIds || [],
        targetCustomerId: targetCustomerId || customer.id,
        targetCustomer: targetCustomer || customer.name,
        type,
        value: type === 'free' ? '0' : value,
        title: title.trim() || (type === 'free' ? 'مشروب مجاني ترحيبي' : `عرض ${cafeName} ${value}٪`),
        conflictPolicy,
        minOrder: Number(minSpend) || 0,
        maxCap: Number(maxCap) || 0,
        validFrom: discountStartsAt,
        validUntil: discountExpiry,
        maxUsages: Number(discountMaxUsages) || 1,
      });
    }
    if (modal.type === 'new_customer') {
      if (!newCustName.trim()) return notify(lang === 'ar' ? 'اسم العميل مطلوب' : 'Customer name is required');
      const trimmedPhone = newCustPhone.trim();
      if (trimmedPhone && !/^(\+?20|0)?1[0125]\d{8}$/.test(trimmedPhone.replace(/[\s()-]/g, ''))) {
        return notify(lang === 'ar' ? 'صيغة رقم الموبايل المصري غير صحيحة (مثال: 01012345678)' : 'Invalid Egyptian mobile number');
      }
      return onAddCustomer({
        name: newCustName.trim(),
        nameEn: newCustNameEn.trim(),
        phone: trimmedPhone,
        initialSpend: newCustSpend,
        favoriteItem: newCustFav.trim(),
      });
    }
    if (modal.type === 'reject') {
      if (!reason.trim()) return notify('اكتب سبب رفض الطلب قبل التأكيد');
      return onReject(modal.order.id, reason.trim());
    }
    if (modal.type === 'cafe_status') {
      const statusMap = {
        open: { label: 'مفتوح لاستقبال الطلبات', badgeColor: '#4b9a73', isOpen: true },
        busy: { label: 'ضغط طلبات (وقت تحضير +١٥ د)', badgeColor: '#b96d3c', isOpen: true },
        break: { label: 'استراحة مؤقتة (٣٠ دقيقة)', badgeColor: '#caa042', isOpen: false },
        closed: { label: 'مغلق لباقي اليوم', badgeColor: '#b55a50', isOpen: false },
      };
      const chosen = statusMap[statusKey];
      return onUpdateCafeStatus({
        isOpen: chosen.isOpen,
        stateKey: statusKey,
        label: chosen.label,
        note: statusNote.trim() || 'لا توجد ملاحظات إضافية.',
        badgeColor: chosen.badgeColor,
      });
    }
    if (modal.type === 'new_order') {
      const activeItems = Object.entries(posItems).filter(([_, qty]) => qty > 0);
      if (activeItems.length === 0) return notify('برجاء اختيار صنف واحد على الأقل للطلب');
      const summary = activeItems.map(([name, qty]) => `${name} × ${qty}`).join('، ');
      return onCreateOrder({
        customerName: posCustomer.trim() || 'عميل صالة (طلب نقدي)',
        itemsSummary: summary,
        items: activeItems.map(([name, quantity]) => {
          const product = products.find((entry) => entry.name === name);
          const size = product?.sizes?.find((entry) => entry.isDefault) || product?.sizes?.[0];
          const milk = product?.milkOptions?.[0];
          const sugar = product?.sugarOptions?.[0];
          return {
            productId: product?.id,
            quantity,
            selectedSize: size?.name || size?.label || '',
            selectedAddOns: milk ? [milk.label || milk.name].filter(Boolean) : [],
            selectedSweetness: sugar?.label || sugar?.name || '',
          };
        }),
      });
    }
    if (modal.type === 'product') {
      if (!prodName.trim()) return notify('اسم الصنف بالعربي مطلوب');
      if (!prodPrice.trim()) return notify('سعر الصنف مطلوب');
      const matchedCat = platformCategories.find((c) => c.nameAr === prodCategory);
      return onSaveProduct({
        id: editingProduct?.id,
        isEdit: !!editingProduct,
        originalName: editingProduct?.name,
        name: prodName.trim(),
        nameEn: prodNameEn.trim() || prodName.trim(),
        category: prodCategory,
        categoryEn: matchedCat?.nameEn || editingProduct?.categoryEn || prodCategory,
        price: prodPrice.trim(),
        costVal: Number(prodCost) || 0,
        calories: prodCalories.trim() !== '' ? String(Math.max(0, Math.round(Number(prodCalories)))) : '',
        image: prodImage,
        stock: prodStock,
        productDiscountActive: prodDiscountActive,
        productDiscountType: prodDiscountType,
        productDiscountValue: Number(prodDiscountValue) || 0,
        productDiscountStartsAt: prodDiscountStartsAt,
        productDiscountEndsAt: prodDiscountEndsAt,
        desc: prodDesc.trim(),
        descEn: prodDescEn.trim(),
        hasSizes: Boolean(prodHasSizes && prodSizes.some((s) => String(s.name || '').trim())),
        sizes: prodHasSizes
          ? prodSizes
              .filter((s) => String(s.name || '').trim())
              .map((s, idx) => ({
                id: s.id || `size_${idx + 1}`,
                name: String(s.name).trim(),
                nameEn: String(s.nameEn || s.name).trim(),
                price: Math.max(0, Number(s.price ?? prodPrice ?? 0)),
                isDefault: Boolean(s.isDefault),
              }))
          : [],
        hasSugarOptions: Boolean(prodHasSugar && prodSugarOptions.some((o) => String(o.name || '').trim())),
        sugarOptions: prodHasSugar
          ? prodSugarOptions
              .filter((o) => String(o.name || '').trim())
              .map((o, idx) => ({
                id: o.id || `sugar_${idx + 1}`,
                name: String(o.name).trim(),
                nameEn: String(o.nameEn || o.name).trim(),
                extraPrice: Math.max(0, Number(o.extraPrice ?? 0)),
              }))
          : [],
        hasMilkOptions: Boolean(prodHasMilk && prodMilkOptions.some((o) => String(o.name || '').trim())),
        milkOptions: prodHasMilk
          ? prodMilkOptions
              .filter((o) => String(o.name || '').trim())
              .map((o, idx) => ({
                id: o.id || `milk_${idx + 1}`,
                name: String(o.name).trim(),
                nameEn: String(o.nameEn || o.name).trim(),
                extraPrice: Math.max(0, Number(o.extraPrice ?? 0)),
              }))
          : [],
        hasExtras: Boolean(prodHasExtras && prodExtras.some((o) => String(o.name || '').trim())),
        extras: prodHasExtras
          ? prodExtras
              .filter((o) => String(o.name || '').trim())
              .map((o, idx) => ({
                id: o.id || `extra_${idx + 1}`,
                name: String(o.name).trim(),
                nameEn: String(o.nameEn || o.name).trim(),
                extraPrice: Math.max(0, Number(o.extraPrice ?? 0)),
              }))
          : [],
      });
    }
    if (modal.type === 'offer') {
      if (!offerTitle.trim()) {
        return notify(lang === 'ar' ? 'اكتب عنوان العرض أولاً' : 'Please enter offer title first');
      }
      if (!offerCode.trim()) {
        return notify(lang === 'ar' ? 'اكتب كود الخصم أولاً' : 'Please enter promo code first');
      }
      const numVal = Number(offerValueNum) || 0;
      if (offerType !== 'free_drink' && numVal <= 0) {
        return notify(lang === 'ar' ? 'أدخل قيمة خصم صحيحة أكبر من صفر' : 'Enter a valid discount value greater than 0');
      }
      const channelEnMap = {
        'تطبيق + QR': 'App + QR',
        'تطبيق + إشعار': 'App + Push',
        'تطبيق فقط': 'App Only',
        'QR في الفرع': 'In-Cafe QR',
      };
      return onSaveOffer({
        id: editingOffer.id,
        title: offerTitle.trim(),
        titleEn: offerTitleEn.trim() || offerTitle.trim(),
        detail: offerDetail.trim() || (lang === 'ar' ? `عرض حصري من ${cafeName}` : `Exclusive offer from ${cafeName}`),
        detailEn: offerDetailEn.trim() || offerDetail.trim() || `Exclusive offer from ${cafeName}`,
        code: offerCode.trim().toUpperCase().replace(/\s+/g, ''),
        offerType,
        valueNum: offerType === 'free_drink' ? 0 : numVal,
        segmentKey: offerSegmentKey,
        minOrder: Number(offerMinOrder) || 0,
        maxCap: Number(offerMaxCap) || 0,
        maxUses: offerMaxUses && Number(offerMaxUses) > 0 ? Number(offerMaxUses) : null,
        maxPerUser: Number(offerMaxPerUser) || 1,
        validUntil: offerNoExpiry ? '' : offerValidUntil,
        conflictPolicy: offerConflictPolicy,
        status: offerStatus,
        channel: offerChannel,
        channelEn: channelEnMap[offerChannel] || 'App + QR',
        applyToCustomers: applyOfferToCrm,
      });
    }
    if (modal.type === 'loyalty') {
      if (!loyTitle.trim()) {
        return notify(lang === 'ar' ? 'اكتب اسم برنامج الولاء أولاً' : 'Please enter loyalty program title');
      }
      const reqN = Math.max(2, Math.min(30, Number(loyRequiredOrders) || 6));
      const valN = (loyRewardType === 'free_item' || loyRewardType === 'free_order') ? 0 : Math.max(1, Number(loyRewardValue) || 10);
      return onSaveLoyaltyProgram({
        id: editingProg.id,
        title: loyTitle.trim(),
        titleEn: loyTitleEn.trim() || loyTitle.trim(),
        description: loyDesc.trim() || (lang === 'ar' ? `اجمع ${reqN} طلبات مكتملة لتحصل على مكافأتك في الطلب #${reqN + 1}` : `Complete ${reqN} orders to unlock your reward on Order #${reqN + 1}`),
        descriptionEn: loyDescEn.trim() || loyDesc.trim() || `Complete ${reqN} orders to unlock your reward on Order #${reqN + 1}`,
        requiredOrders: reqN,
        rewardType: loyRewardType,
        rewardValue: valN,
        maxRewardCap: Number(loyMaxCap) || 0,
        scope: loyScope,
        targetCategory: loyScope === 'specificCategory' ? loyTargetCategory : '',
        targetProduct: loyScope === 'specificProduct' ? loyTargetProduct : '',
        minSpend: Number(loyMinSpend) || 0,
        status: loyStatus,
        isPrimary: loyIsPrimary,
      });
    }
    if (modal.type === 'staff') {
      if (!empName.trim()) {
        return notify(lang === 'ar' ? 'اكتب اسم الموظف أولاً' : 'Please enter employee name first');
      }
      const cleanedPhone = empPhone.trim().replace(/[\s()-]/g, '');
      if (!editingEmp.id && !/^(\+?20|0)?1[0125]\d{8}$/.test(cleanedPhone)) {
        return notify(lang === 'ar' ? 'أدخل رقم موبايل مصري صحيح (مثال: 01012345678)' : 'Valid Egyptian mobile number is required');
      }
      if (empPerms.length === 0) {
        return notify(lang === 'ar' ? 'اختر صلاحية واحدة على الأقل للموظف' : 'Select at least one permission');
      }
      if (!editingEmp.id && empMode === 'direct' && empPassword.length < 12) {
        return notify(lang === 'ar' ? 'كلمة مرور الموظف يجب أن لا تقل عن 12 حرفاً' : 'Employee password must be at least 12 characters');
      }
      const preset = ROLE_PRESETS[empRoleKey] || ROLE_PRESETS.custom;
      return onSaveStaffMember({
        id: editingEmp.id,
        mode: editingEmp.id ? 'direct' : empMode,
        ...(editingEmp.id ? {} : empMode === 'direct' ? { password: empPassword } : {}),
        name: empName.trim(),
        nameEn: empNameEn.trim() || empName.trim(),
        phone: empPhone.trim(),
        email: empEmail.trim(),
        roleKey: empRoleKey,
        roleLabel: empRoleLabel.trim() || preset.label.split(' (')[0],
        roleLabelEn: preset.labelEn,
        permissions: empPerms,
        status: !editingEmp.id && empMode === 'invite' ? 'invited' : empStatus,
      });
    }
    close();
    notify('تم حفظ التغيير في العرض التجريبي');
  };

  const modalTitle = () => {
    if (modal.type === 'profit_guide') return lang === 'ar' ? '📖 دليل حماية الأرباح وقواعد الخصومات الآمنة' : '📖 Owner Profit-Protection & Discount Guide';
    if (modal.type === 'discount') return customer.name ? (lang === 'ar' ? `خصم خاص لـ ${customer.name}` : `Special Discount for ${customer.name}`) : (lang === 'ar' ? 'إنشاء خصم موجه' : 'Create Custom Discount');
    if (modal.type === 'customer') return lang === 'ar' ? `الملف الشامل: ${customer.name || 'العميل'}` : `Customer Profile: ${customer.nameEn || customer.name || 'Customer'}`;
    if (modal.type === 'new_customer') return lang === 'ar' ? 'إضافة عميل جديد لقاعدة بيانات الكافيه' : 'Add New Customer to Directory';
    if (modal.type === 'payment') return lang === 'ar' ? `دفعة راتب · ${modal.employee?.n}` : `Salary Payment · ${modal.employee?.n}`;
    if (modal.type === 'reject') return lang === 'ar' ? `رفض الطلب ${modal.order.id}` : `Reject Order ${modal.order.id}`;
    if (modal.type === 'product') return editingProduct ? (lang === 'ar' ? `تعديل صنف: ${editingProduct.name}` : `Edit Item: ${editingProduct.name}`) : (lang === 'ar' ? 'إضافة صنف جديد للمنيو' : 'Add New Menu Item');
    if (modal.type === 'staff') return editingEmp.id ? (lang === 'ar' ? `تعديل الموظف والصلاحيات: ${editingEmp.name}` : `Edit Staff & RBAC: ${editingEmp.nameEn || editingEmp.name}`) : (lang === 'ar' ? 'إضافة موظف وتحديد صلاحياته' : 'Add Employee & Assign Permissions');
    if (modal.type === 'staff_invite_created') return lang === 'ar' ? 'تم إنشاء رابط دعوة الموظف' : 'Staff Invitation Ready';
    if (modal.type === 'staff_activity') return lang === 'ar' ? `سجل النشاط والصلاحيات · ${editingEmp.name || ''}` : `Audit Activity Log · ${editingEmp.nameEn || editingEmp.name || ''}`;
    if (modal.type === 'offer') return editingOffer.id ? (lang === 'ar' ? `تعديل العرض: ${editingOffer.title}` : `Edit Offer: ${editingOffer.titleEn || editingOffer.title}`) : (lang === 'ar' ? 'إنشاء عرض أو كود خصم جديد' : 'Create New Offer / Promo Code');
    if (modal.type === 'offer_preview') return lang === 'ar' ? `معاينة ومحاكاة السلة · ${editingOffer.code || editingOffer.title}` : `Cart & Anti-Stacking Simulator · ${editingOffer.code || editingOffer.titleEn || editingOffer.title}`;
    if (modal.type === 'loyalty') return editingProg.id ? (lang === 'ar' ? `تعديل برنامج الولاء: ${editingProg.title}` : `Edit Loyalty Program: ${editingProg.titleEn || editingProg.title}`) : (lang === 'ar' ? 'إنشاء برنامج ولاء جديد (Order-Count Cycle)' : 'Create New Loyalty Program');
    if (modal.type === 'loyalty_preview') return lang === 'ar' ? `معاينة شاشة العميل ومحاكي الدورة · ${editingProg.title || ''}` : `Customer App Loyalty Card & Cycle Simulator`;
    if (modal.type === 'cafe_status') return lang === 'ar' ? 'تعديل حالة فرع الكافيه' : 'Update Cafe Live Status';
    if (modal.type === 'new_order') return lang === 'ar' ? 'تسجيل طلب كاشير جديد (POS)' : 'Quick POS Order Entry';
    if (modal.type === 'order_detail') return lang === 'ar' ? `تفاصيل الفاتورة · ${modal.order.id}` : `Order Receipt · ${modal.order.id}`;
    return lang === 'ar' ? 'إعداد البرنامج' : 'Configure';
  };

  const isWide = ['new_order', 'product', 'customer', 'new_customer', 'discount', 'offer', 'offer_preview', 'loyalty', 'loyalty_preview', 'staff', 'staff_activity'].includes(modal.type);

  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <section className={`modal-card ${isWide ? 'wide-modal' : ''}`} role="dialog" aria-modal="true" aria-labelledby="modal-title">
        <div className="modal-heading">
          <div>
            <span className="eyebrow">
              {modal.type === 'cafe_status'
                ? 'التشغيل الحي'
                : modal.type === 'new_order'
                ? 'نقطة البيع (POS)'
                : modal.type === 'product'
                ? 'المنيو والمخزون'
                : modal.type === 'order_detail'
                ? 'إدارة الطلبات'
                : modal.type === 'offer' || modal.type === 'offer_preview' || modal.type === 'loyalty' || modal.type === 'loyalty_preview'
                ? (lang === 'ar' ? 'العروض وبرامج الولاء' : 'Offers & Loyalty Engine')
                : ['staff', 'staff_activity'].includes(modal.type)
                ? (lang === 'ar' ? 'إدارة الفريق والصلاحيات (RBAC)' : 'Team & Access Control')
                : 'إدارة الكافيه'}
            </span>
            <h2 id="modal-title">{modalTitle()}</h2>
          </div>
          <button className="modal-close" onClick={close} aria-label="إغلاق">×</button>
        </div>

        {modal.type === 'profit_guide' && (
          <div style={{ display: 'grid', gap: 14 }}>
            <div style={{ padding: 14, borderRadius: 12, background: '#f0fdf4', border: '1px solid #86efac' }}>
              <strong style={{ color: '#166534', display: 'block', marginBottom: 6, fontSize: 14 }}>
                ✅ {lang === 'ar' ? 'تعمل إيه عشان تكسب وتحمي هامش ربحك (زي أمازون ونون):' : 'Do’s — Protect Your Margins:'}
              </strong>
              <ul style={{ margin: 0, paddingInlineStart: 18, color: '#14532d', fontSize: 13, display: 'grid', gap: 6 }}>
                <li>{lang === 'ar' ? 'حدد دايماً "سقف أقصى للخصم (Max Cap)" في الخصومات النسبية (مثلاً: خصم 20% بحد أقصى 40 ج.م).' : 'Always set a Max Discount Cap on percentage promos.'}</li>
                <li>{lang === 'ar' ? 'حط "حد أدنى للطلب (Min Order)" يغطي تكلفة التشغيل والتغليف (مثلاً 80 ج.م أو أكثر).' : 'Set a Minimum Order value that covers preparation costs.'}</li>
                <li>{lang === 'ar' ? 'خلي الخصم الشخصي لمرة واحدة (Max Uses = 1) وبمدة قصيرة (من 3 إلى 7 أيام) مش شهر كامل.' : 'Keep personal vouchers single-use (1x) and short-lived (3–7 days).'}</li>
                <li>{lang === 'ar' ? 'استهدف شريحة معينة (زي العملاء الغائبين أو الـ VIP) بدل ما توزع خصم عام لكل العملاء.' : 'Target specific segments (dormant or VIP) instead of blanket discounts.'}</li>
              </ul>
            </div>

            <div style={{ padding: 14, borderRadius: 12, background: '#fef2f2', border: '1px solid #fca5a5' }}>
              <strong style={{ color: '#991b1b', display: 'block', marginBottom: 6, fontSize: 14 }}>
                ⛔ {lang === 'ar' ? 'حاجات بلاش تعملها عشان متخسرش:' : 'Don’ts — Avoid Margin Leaks:'}
              </strong>
              <ul style={{ margin: 0, paddingInlineStart: 18, color: '#7f1d1d', fontSize: 13, display: 'grid', gap: 6 }}>
                <li>{lang === 'ar' ? 'بلاش تفتح عرض بنسبة عالية لمدة شهر أو بدون حد أقصى للخصم.' : 'Do not run high-percentage uncapped offers for a full month.'}</li>
                <li>{lang === 'ar' ? 'بلاش تدي "مشروب مجاني" من غير حد أدنى للطلب أو بدون ربطه بعدد أختام الولاء.' : 'Avoid free items without minimum spend or loyalty cup requirements.'}</li>
              </ul>
            </div>

            <div style={{ padding: 14, borderRadius: 12, background: '#fffaf4', border: '1px solid #ead8c8' }}>
              <strong style={{ color: '#6d4c41', display: 'block', marginBottom: 6, fontSize: 14 }}>
                🛡️ {lang === 'ar' ? 'حماية تلقائية شغالة في السيستم لوحدها:' : 'Built-in Automatic Server Protections:'}
              </strong>
              <ul style={{ margin: 0, paddingInlineStart: 18, color: '#5d493a', fontSize: 13, display: 'grid', gap: 6 }}>
                <li>{lang === 'ar' ? 'منع الجمع بين خصمين: العميل في الموبايل يقدر يختار خصم واحد فقط في الطلب (يا خصمه الشخصي يا كود خصم).' : 'Strict Anti-Stacking: customer can pick only 1 discount per order.'}</li>
                <li>{lang === 'ar' ? 'الأصناف اللي عليها خصم منتج في المنيو مستبعدة تلقائياً من خصم الكود أو الخصم الشخصي.' : 'Items already on product discount are excluded from order-level codes.'}</li>
                <li>{lang === 'ar' ? 'بعد انتهاء تاريخ الصلاحية أو استهلاك عدد المرات، الخصم بيختفي فوراً ومش بيشتغل تاني.' : 'Expired or exhausted vouchers are automatically hidden and rejected server-side.'}</li>
              </ul>
            </div>

            <div className="modal-actions">
              <button type="button" className="button button-primary" onClick={close}>
                {lang === 'ar' ? 'فهمت، تمام 👍' : 'Got it 👍'}
              </button>
            </div>
          </div>
        )}

        {/* 1. Cafe Status Modal */}
        {modal.type === 'cafe_status' && (
          <div className="cafe-status-form">
            <p className="form-lead">
              {lang === 'ar'
                ? `اختر الحالة التشغيلية الحالية لـ ${cafeName || 'الكافيه'}، وستنعكس فورياً للعملاء في التطبيق:`
                : `Select current operational status for ${cafeName || 'your cafe'}:`}
            </p>
            <div className="status-selector-grid">
              <label className={`status-option ${statusKey === 'open' ? 'selected green' : ''}`}>
                <input type="radio" name="status" value="open" checked={statusKey === 'open'} onChange={() => setStatusKey('open')} />
                <span className="status-indicator-dot open" />
                <div>
                  <strong>مفتوح واستقبال الطلبات متاح</strong>
                  <small>الوضع الطبيعي: الطلبات تصل للباريستا فوراً بأوقات التحضير المعتادة.</small>
                </div>
              </label>

              <label className={`status-option ${statusKey === 'busy' ? 'selected amber' : ''}`}>
                <input type="radio" name="status" value="busy" checked={statusKey === 'busy'} onChange={() => setStatusKey('busy')} />
                <span className="status-indicator-dot busy" />
                <div>
                  <strong>ضغط طلبات وساعات ذروة (+١٥ دقيقة تحضير)</strong>
                  <small>ينبه العميل قبل الطلب باحتمال تأخر الاستلام نظراً للازدحام في الفرع.</small>
                </div>
              </label>

              <label className={`status-option ${statusKey === 'break' ? 'selected yellow' : ''}`}>
                <input type="radio" name="status" value="break" checked={statusKey === 'break'} onChange={() => setStatusKey('break')} />
                <span className="status-indicator-dot break" />
                <div>
                  <strong>استراحة مؤقتة (صلاة / تعقيم ٣٠ دقيقة)</strong>
                  <small>يمنع العملاء مؤقتاً من إرسال طلبات جديدة مع عداد تنازلي لإعادة الفتح.</small>
                </div>
              </label>

              <label className={`status-option ${statusKey === 'closed' ? 'selected red' : ''}`}>
                <input type="radio" name="status" value="closed" checked={statusKey === 'closed'} onChange={() => setStatusKey('closed')} />
                <span className="status-indicator-dot closed" />
                <div>
                  <strong>مغلق لباقي اليوم</strong>
                  <small>يظهر الفرع كمغلق في خريطة وقائمة كافيهات CupBack.</small>
                </div>
              </label>
            </div>

            <label className="field-label">رسالة أو ملاحظة تظهر للعملاء في التطبيق</label>
            <textarea
              className="text-input textarea"
              value={statusNote}
              onChange={(e) => setStatusNote(e.target.value)}
              placeholder="اكتب ملاحظة توضيحية للعميل..."
            />

            <div className="modal-actions">
              <button className="button button-secondary" onClick={close}>إلغاء</button>
              <button className="button button-primary" onClick={save}>حفظ ونشر الحالة فوراً</button>
            </div>
          </div>
        )}

        {/* 2. New Quick Order (POS) Modal */}
        {modal.type === 'new_order' && (
          <div className="quick-order-form">
            <div className="order-customer-row">
              <label className="field-label">اسم العميل / الطاولة</label>
              <input
                className="text-input"
                value={posCustomer}
                onChange={(e) => setPosCustomer(e.target.value)}
                placeholder="مثال: أحمد محمود أو طاولة 4"
              />
            </div>

            <div className="pos-products-list">
              <div className="pos-list-title">اختر الأصناف من المنيو:</div>
              <div className="pos-grid">
                {products.map((p) => {
                  const qty = posItems[p.name] || 0;
                  return (
                    <div className="pos-item-card" key={p.name}>
                      <img src={p.image} alt={p.name} />
                      <div className="pos-item-info">
                        <strong>{p.name}</strong>
                        <span>{p.price}</span>
                      </div>
                      <div className="pos-qty-controls">
                        <button
                          type="button"
                          className="qty-btn"
                          onClick={() => setPosItems((prev) => ({ ...prev, [p.name]: Math.max(0, qty - 1) }))}
                          disabled={qty === 0}
                        >
                          −
                        </button>
                        <span className="qty-val">{qty}</span>
                        <button
                          type="button"
                          className="qty-btn plus"
                          onClick={() => setPosItems((prev) => ({ ...prev, [p.name]: qty + 1 }))}
                        >
                          ＋
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="pos-summary-bar">
              <div>
                <span>إجمالي الطلب:</span>
                <strong>{posTotal} ج.م</strong>
              </div>
              <div className="modal-actions">
                <button className="button button-secondary" onClick={close}>إلغاء</button>
                <button className="button button-primary" onClick={save} disabled={posTotal === 0}>
                  تأكيد وتسجيل الطلب ✓
                </button>
              </div>
            </div>
          </div>
        )}

        {/* 3. Order Details / Bill Modal */}
        {modal.type === 'order_detail' && (
          <div className="order-detail-view">
            <div className="receipt-header">
              <div className="receipt-logo">CupBack</div>
              <h3>{t('cafeName')} · {t('branchName')}</h3>
              <span>{lang === 'ar' ? 'رقم الطلب:' : 'Order ID:'} <strong>{modal.order.id}</strong></span>
              <span>{lang === 'ar' ? 'الوقت:' : 'Time:'} <strong>{lang === 'en' && modal.order.timeEn ? modal.order.timeEn : modal.order.time}</strong></span>
            </div>

            <div className="receipt-box">
              <div className="receipt-row head">
                <span>{lang === 'ar' ? 'الصنف والبيان' : 'Item & Description'}</span>
                <span>{lang === 'ar' ? 'الحالة' : 'Status'}</span>
              </div>
              <div className="receipt-items-text">
                {lang === 'en' && modal.order.itemsEn ? modal.order.itemsEn : modal.order.items}
              </div>
              {Array.isArray(modal.order.itemsDetails) && modal.order.itemsDetails.map((line, index) => (
                <div key={`${line.productId || line.name}-${index}`} style={{ borderTop: '1px solid #eee4da', padding: '9px 0', fontSize: 12 }}>
                  <strong>{line.name} × {line.quantity}</strong>
                  <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', color: '#75685d', marginTop: 4 }}>
                    <span>قبل الخصم: {(Number(line.listUnitPrice || line.unitPrice) * Number(line.quantity || 1)).toFixed(2)} ج.م</span>
                    {Number(line.productDiscountTotal || 0) > 0 && <span style={{ color: '#b91c1c' }}>خصم الصنف: −{Number(line.productDiscountTotal).toFixed(2)} ج.م</span>}
                    <span>بعد الخصم: {(Number(line.unitPrice || 0) * Number(line.quantity || 1)).toFixed(2)} ج.م</span>
                  </div>
                </div>
              ))}
              {Number(modal.order.orderDiscount || 0) > 0 && <div style={{ color: '#b91c1c', padding: '6px 0' }}>خصومات الطلب/الكوبون: −{Number(modal.order.orderDiscount).toFixed(2)} ج.م</div>}
              <div className="receipt-row total-row">
                <span>{lang === 'ar' ? 'الإجمالي النهائي المستحق:' : 'Total Amount Due:'}</span>
                <b>{typeof modal.order.total === 'number' ? `${modal.order.total} ${t('currency')}` : (lang === 'en' && modal.order.totalEn ? modal.order.totalEn : modal.order.total)}</b>
              </div>
            </div>

            <div className="order-status-timeline">
              <span>{lang === 'ar' ? 'الحالة الحالية:' : 'Current Status:'} <strong className={`status-pill ${modal.order.state}`}>{orderStatusMap[lang]?.[modal.order.state] || modal.order.status}</strong></span>
              <span>{lang === 'ar' ? 'العميل:' : 'Customer:'} <strong>{lang === 'en' && modal.order.customerEn ? modal.order.customerEn : modal.order.customer}</strong></span>
              {(modal.order.customerPhone || modal.order.phone) && (
                <span>
                  {lang === 'ar' ? 'رقم الموبايل:' : 'Phone:'}{' '}
                  <a
                    href={`tel:${modal.order.customerPhone || modal.order.phone}`}
                    dir="ltr"
                    style={{ fontWeight: 800, color: '#0f766e', textDecoration: 'none' }}
                  >
                    📞 {modal.order.customerPhone || modal.order.phone}
                  </a>
                </span>
              )}
            </div>

            <div className="modal-actions">
              {modal.order.state === 'new' && (
                <>
                  <button className="button button-primary" onClick={() => { onAdvanceOrder(modal.order.id); close(); }}>
                    {t('actAccept')}
                  </button>
                  <button className="table-action reject-action" onClick={() => setModal({ type: 'reject', order: modal.order })}>
                    {t('actReject')}
                  </button>
                </>
              )}
              {modal.order.state === 'preparing' && (
                <button className="button button-primary" onClick={() => { onAdvanceOrder(modal.order.id); close(); }}>
                  {t('actReady')}
                </button>
              )}
              {modal.order.state === 'ready' && (
                <button className="button button-primary" onClick={() => { onAdvanceOrder(modal.order.id); close(); }}>
                  {t('actDeliver')}
                </button>
              )}
              <button className="button button-secondary" onClick={close}>
                {lang === 'ar' ? 'إغلاق الفاتورة' : 'Close Receipt'}
              </button>
            </div>
          </div>
        )}

        {/* 4. Complete Product CRUD Modal */}
        {modal.type === 'product' && (
          <div className="product-form-layout">
            <div className="product-fields-col">
              <div className="field-pair">
                <div>
                  <label className="field-label">اسم الصنف (بالعربية) <b className="required-mark">*</b></label>
                  <input
                    className="text-input"
                    value={prodName}
                    onChange={(e) => setProdName(e.target.value)}
                    placeholder="مثال: سموزي بلوبري مثلج"
                  />
                </div>
                <div>
                  <label className="field-label">اسم الصنف (English)</label>
                  <input
                    className="text-input"
                    value={prodNameEn}
                    onChange={(e) => setProdNameEn(e.target.value)}
                    placeholder="e.g. Blueberry Blast Smoothie"
                  />
                </div>
              </div>

              <div className="field-pair">
                <div>
                  <label className="field-label">التصنيف</label>
                  <select
                    className="select-control full-width"
                    value={prodCategory}
                    onChange={(e) => setProdCategory(e.target.value)}
                  >
                    {platformCategories.map((cat) => (
                      <option key={cat.id || cat.nameAr} value={cat.nameAr}>
                        {cat.nameAr}
                      </option>
                    ))}
                    {prodCategory && !platformCategories.some((c) => c.nameAr === prodCategory) && (
                      <option value={prodCategory}>{prodCategory}</option>
                    )}
                  </select>
                </div>
                <div>
                  <label className="field-label">السعر (ج.م) <b className="required-mark">*</b></label>
                  <input
                    className="text-input"
                    type="number"
                    value={prodPrice}
                    onChange={(e) => setProdPrice(e.target.value)}
                    placeholder="مثال: 85"
                  />
                </div>
              </div>

              <div style={{ border: '1px solid #ead8c8', background: '#fffaf4', borderRadius: 10, padding: 14, margin: '12px 0' }}>
                <strong style={{ display: 'block', marginBottom: 8 }}>🏷️ خصم خاص بهذا المنتج</strong>
                <label className="stock-toggle-label"><input type="checkbox" checked={prodDiscountActive} onChange={(e) => setProdDiscountActive(e.target.checked)} /> تفعيل الخصم</label>
                {prodDiscountActive && <>
                  <div className="field-pair" style={{ marginTop: 10 }}>
                    <div><label className="field-label">نوع الخصم</label><select className="select-control full-width" value={prodDiscountType} onChange={(e) => setProdDiscountType(e.target.value)}><option value="percentage">نسبة مئوية ٪</option><option value="fixed">مبلغ ثابت (ج.م)</option></select></div>
                    <div><label className="field-label">قيمة الخصم</label><input className="text-input" type="number" min="0.01" max={prodDiscountType === 'percentage' ? '100' : undefined} step="0.01" value={prodDiscountValue} onChange={(e) => setProdDiscountValue(e.target.value)} /></div>
                  </div>
                  <div className="field-pair" style={{ marginTop: 8 }}>
                    <div><label className="field-label">يبدأ في (اختياري)</label><input className="text-input" type="date" value={prodDiscountStartsAt} onChange={(e) => setProdDiscountStartsAt(e.target.value)} /></div>
                    <div><label className="field-label">ينتهي في (اختياري)</label><input className="text-input" type="date" value={prodDiscountEndsAt} onChange={(e) => setProdDiscountEndsAt(e.target.value)} /></div>
                  </div>
                  <small style={{ display: 'block', marginTop: 8, color: '#80644e' }}>السعر قبل الخصم: {Number(prodPrice || 0).toFixed(2)} ج.م — السعر بعد الخصم: {Math.max(0, Number(prodPrice || 0) - (prodDiscountType === 'percentage' ? Number(prodPrice || 0) * Math.min(100, Number(prodDiscountValue) || 0) / 100 : Number(prodDiscountValue) || 0)).toFixed(2)} ج.م</small>
                </>}
              </div>

              <div className="field-pair" style={{ margin: '8px 0 12px' }}>
                <div>
                  <label className="field-label">تكلفة إعداد الصنف (ج.م) — لحساب الربح التقديري</label>
                  <input className="text-input" type="number" min="0" step="0.01" value={prodCost} onChange={(e) => setProdCost(e.target.value)} />
                </div>
                <div>
                  <label className="field-label">
                    {lang === 'ar' ? 'السعرات الحرارية (اختياري — kcal)' : 'Calories (Optional — kcal)'}
                  </label>
                  <input
                    className="text-input"
                    type="number"
                    min="0"
                    step="1"
                    value={prodCalories}
                    onChange={(e) => setProdCalories(e.target.value)}
                    placeholder={lang === 'ar' ? 'مثال: 140 (اتركه فارغاً لعدم العرض)' : 'e.g. 140 (leave blank to hide)'}
                  />
                </div>
              </div>

              <label className="field-label">وصف مختصر للصنف</label>
              <textarea
                className="text-input textarea"
                value={prodDesc}
                onChange={(e) => setProdDesc(e.target.value)}
                placeholder="اكتب مكونات أو لمسة الصنف الخاصة لجذب العملاء..."
                rows={2}
              />

              <div className="stock-checkbox-wrap">
                <label className="stock-toggle-label">
                  <input
                    type="checkbox"
                    checked={prodStock}
                    onChange={(e) => setProdStock(e.target.checked)}
                  />
                  <span>الصنف متوفر حالياً في المنيو ومتاح لطلب العملاء على التطبيق</span>
                </label>
              </div>

              <label className="field-label">صورة الصنف</label>
              <div className="image-input-methods">
                <input
                  className="text-input"
                  value={prodImage}
                  onChange={(e) => setProdImage(e.target.value)}
                  placeholder="رابط الصورة (URL)"
                />
                <label className="upload-file-btn" style={prodImageUploading ? { opacity: 0.6, pointerEvents: 'none' } : undefined}>
                  {prodImageUploading ? '⏳ جاري الضغط والرفع...' : '↥ رفع صورة من الجهاز'}
                  <input type="file" accept="image/*" onChange={handleFileUpload} disabled={prodImageUploading} style={{ display: 'none' }} />
                </label>
              </div>

              <div className="preset-images-strip">
                <small>أو اختر صورة جاهزة سريعة:</small>
                <div className="preset-thumbs">
                  {imagePresets.map((pr) => (
                    <img
                      key={pr.label}
                      src={pr.url}
                      alt={pr.label}
                      title={pr.label}
                      className={prodImage === pr.url ? 'chosen' : ''}
                      onClick={() => setProdImage(pr.url)}
                    />
                  ))}
                </div>
              </div>

              {/* Dynamic Product Options: Sizes (Single/Double), Sugar, Milk, Extras (Paid or Free) */}
              <div style={{ border: '1px solid #ead8c8', background: '#fffaf4', borderRadius: 12, padding: 14, marginTop: 14, display: 'grid', gap: 12 }}>
                <strong style={{ fontSize: 13.5, color: '#251710' }}>
                  🧩 الأحجام والإضافات والخيارات المتاحة للعميل في التطبيق
                </strong>

                {/* 1. Sizes (e.g., Single / Double) */}
                <div style={{ borderTop: '1px solid #f0e3d6', paddingTop: 10 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                    <label className="stock-toggle-label" style={{ margin: 0 }}>
                      <input
                        type="checkbox"
                        checked={prodHasSizes}
                        onChange={(e) => {
                          const checked = e.target.checked;
                          setProdHasSizes(checked);
                          if (checked && prodSizes.length === 0) {
                            setProdSizes([
                              { id: 'single', name: 'سنجل (Single)', price: Number(prodPrice || 0), isDefault: true },
                              { id: 'double', name: 'دابل (Double)', price: Number(prodPrice || 0), isDefault: false },
                            ]);
                          }
                        }}
                      />
                      <span>تفعيل الأحجام (مثل: سنجل / دابل / وسط / كبير)</span>
                    </label>
                    {prodHasSizes && (
                      <button
                        type="button"
                        className="button button-secondary compact-btn"
                        onClick={() => setProdSizes((prev) => [...prev, { id: `size_${Date.now()}`, name: '', price: Number(prodPrice || 0), isDefault: prev.length === 0 }])}
                      >
                        + إضافة حجم
                      </button>
                    )}
                  </div>
                  {prodHasSizes && (
                    <div style={{ display: 'grid', gap: 6, marginTop: 8 }}>
                      {prodSizes.map((sz, idx) => (
                        <div key={sz.id || idx} style={{ display: 'grid', gridTemplateColumns: '1.4fr 0.8fr auto auto', gap: 6, alignItems: 'center' }}>
                          <input
                            className="text-input"
                            placeholder="اسم الحجم (مثلاً: دابل)"
                            value={sz.name}
                            onChange={(e) => setProdSizes((prev) => prev.map((item, i) => (i === idx ? { ...item, name: e.target.value } : item)))}
                          />
                          <input
                            className="text-input"
                            type="number"
                            min="0"
                            step="0.01"
                            placeholder="السعر (0 = مجاني)"
                            value={sz.price}
                            onChange={(e) => setProdSizes((prev) => prev.map((item, i) => (i === idx ? { ...item, price: e.target.value } : item)))}
                          />
                          <label style={{ fontSize: 11, display: 'inline-flex', alignItems: 'center', gap: 4, whiteSpace: 'nowrap', cursor: 'pointer' }}>
                            <input
                              type="radio"
                              name="defaultProdSize"
                              checked={Boolean(sz.isDefault)}
                              onChange={() => setProdSizes((prev) => prev.map((item, i) => ({ ...item, isDefault: i === idx })))}
                            />
                            افتراضي
                          </label>
                          <button
                            type="button"
                            className="table-action reject-action"
                            onClick={() => setProdSizes((prev) => prev.filter((_, i) => i !== idx))}
                            title="حذف الحجم"
                          >
                            ✕
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* 2. Sugar Options */}
                <div style={{ borderTop: '1px solid #f0e3d6', paddingTop: 10 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                    <label className="stock-toggle-label" style={{ margin: 0 }}>
                      <input
                        type="checkbox"
                        checked={prodHasSugar}
                        onChange={(e) => {
                          const checked = e.target.checked;
                          setProdHasSugar(checked);
                          if (checked && prodSugarOptions.length === 0) {
                            setProdSugarOptions([
                              { id: 'no_sugar', name: 'بدون سكر', extraPrice: 0 },
                              { id: 'less_sugar', name: 'سكر خفيف', extraPrice: 0 },
                              { id: 'extra_sugar', name: 'سكر زيادة', extraPrice: 0 },
                            ]);
                          }
                        }}
                      />
                      <span>خيارات السكر</span>
                    </label>
                    {prodHasSugar && (
                      <button
                        type="button"
                        className="button button-secondary compact-btn"
                        onClick={() => setProdSugarOptions((prev) => [...prev, { id: `sugar_${Date.now()}`, name: '', extraPrice: 0 }])}
                      >
                        + خيار سكر
                      </button>
                    )}
                  </div>
                  {prodHasSugar && (
                    <div style={{ display: 'grid', gap: 6, marginTop: 8 }}>
                      {prodSugarOptions.map((opt, idx) => (
                        <div key={opt.id || idx} style={{ display: 'grid', gridTemplateColumns: '1.5fr 0.8fr auto', gap: 6, alignItems: 'center' }}>
                          <input
                            className="text-input"
                            placeholder="مثلاً: سكر زيادة"
                            value={opt.name}
                            onChange={(e) => setProdSugarOptions((prev) => prev.map((item, i) => (i === idx ? { ...item, name: e.target.value } : item)))}
                          />
                          <input
                            className="text-input"
                            type="number"
                            min="0"
                            step="0.01"
                            placeholder="سعر إضافي (0 مجاني)"
                            value={opt.extraPrice}
                            onChange={(e) => setProdSugarOptions((prev) => prev.map((item, i) => (i === idx ? { ...item, extraPrice: e.target.value } : item)))}
                          />
                          <button
                            type="button"
                            className="table-action reject-action"
                            onClick={() => setProdSugarOptions((prev) => prev.filter((_, i) => i !== idx))}
                          >
                            ✕
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* 3. Milk Options */}
                <div style={{ borderTop: '1px solid #f0e3d6', paddingTop: 10 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                    <label className="stock-toggle-label" style={{ margin: 0 }}>
                      <input
                        type="checkbox"
                        checked={prodHasMilk}
                        onChange={(e) => {
                          const checked = e.target.checked;
                          setProdHasMilk(checked);
                          if (checked && prodMilkOptions.length === 0) {
                            setProdMilkOptions([
                              { id: 'full_milk', name: 'حليب كامل الدسم', extraPrice: 0 },
                              { id: 'oat_milk', name: 'حليب شوفان', extraPrice: 20 },
                            ]);
                          }
                        }}
                      />
                      <span>خيارات الحليب</span>
                    </label>
                    {prodHasMilk && (
                      <button
                        type="button"
                        className="button button-secondary compact-btn"
                        onClick={() => setProdMilkOptions((prev) => [...prev, { id: `milk_${Date.now()}`, name: '', extraPrice: 0 }])}
                      >
                        + نوع حليب
                      </button>
                    )}
                  </div>
                  {prodHasMilk && (
                    <div style={{ display: 'grid', gap: 6, marginTop: 8 }}>
                      {prodMilkOptions.map((opt, idx) => (
                        <div key={opt.id || idx} style={{ display: 'grid', gridTemplateColumns: '1.5fr 0.8fr auto', gap: 6, alignItems: 'center' }}>
                          <input
                            className="text-input"
                            placeholder="مثلاً: حليب شوفان"
                            value={opt.name}
                            onChange={(e) => setProdMilkOptions((prev) => prev.map((item, i) => (i === idx ? { ...item, name: e.target.value } : item)))}
                          />
                          <input
                            className="text-input"
                            type="number"
                            min="0"
                            step="0.01"
                            placeholder="سعر إضافي (0 مجاني)"
                            value={opt.extraPrice}
                            onChange={(e) => setProdMilkOptions((prev) => prev.map((item, i) => (i === idx ? { ...item, extraPrice: e.target.value } : item)))}
                          />
                          <button
                            type="button"
                            className="table-action reject-action"
                            onClick={() => setProdMilkOptions((prev) => prev.filter((_, i) => i !== idx))}
                          >
                            ✕
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* 4. Extras (e.g., Extra Ice, Extra Shot, Syrup - Free or Paid) */}
                <div style={{ borderTop: '1px solid #f0e3d6', paddingTop: 10 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                    <label className="stock-toggle-label" style={{ margin: 0 }}>
                      <input
                        type="checkbox"
                        checked={prodHasExtras}
                        onChange={(e) => {
                          const checked = e.target.checked;
                          setProdHasExtras(checked);
                          if (checked && prodExtras.length === 0) {
                            setProdExtras([
                              { id: 'extra_ice', name: 'ثلج إضافي', extraPrice: 0 },
                              { id: 'extra_shot', name: 'شوت إسبريسو إضافي', extraPrice: 15 },
                            ]);
                          }
                        }}
                      />
                      <span>إضافات (مثل: ثلج إضافي، شوت إسبريسو — مجاني أو بسعر)</span>
                    </label>
                    {prodHasExtras && (
                      <button
                        type="button"
                        className="button button-secondary compact-btn"
                        onClick={() => setProdExtras((prev) => [...prev, { id: `extra_${Date.now()}`, name: '', extraPrice: 0 }])}
                      >
                        + إضافة
                      </button>
                    )}
                  </div>
                  {prodHasExtras && (
                    <div style={{ display: 'grid', gap: 6, marginTop: 8 }}>
                      {prodExtras.map((opt, idx) => (
                        <div key={opt.id || idx} style={{ display: 'grid', gridTemplateColumns: '1.5fr 0.8fr auto', gap: 6, alignItems: 'center' }}>
                          <input
                            className="text-input"
                            placeholder="مثلاً: ثلج إضافي"
                            value={opt.name}
                            onChange={(e) => setProdExtras((prev) => prev.map((item, i) => (i === idx ? { ...item, name: e.target.value } : item)))}
                          />
                          <input
                            className="text-input"
                            type="number"
                            min="0"
                            step="0.01"
                            placeholder="السعر (0 = مجاني)"
                            value={opt.extraPrice}
                            onChange={(e) => setProdExtras((prev) => prev.map((item, i) => (i === idx ? { ...item, extraPrice: e.target.value } : item)))}
                          />
                          <button
                            type="button"
                            className="table-action reject-action"
                            onClick={() => setProdExtras((prev) => prev.filter((_, i) => i !== idx))}
                          >
                            ✕
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>

            <div className="modal-actions full-row space-between">
              {editingProduct && (
                <button
                  type="button"
                  className="table-action reject-action"
                  onClick={() => {
                    if (window.confirm(`هل أنت متأكد من حذف صنف "${editingProduct.name}"؟`)) {
                      onDeleteProduct(editingProduct.name);
                    }
                  }}
                >
                  🗑 حذف هذا الصنف من المنيو
                </button>
              )}
              <div style={{ display: 'flex', gap: '8px', marginRight: 'auto' }}>
                <button className="button button-secondary" onClick={close}>إلغاء</button>
                <button className="button button-primary" onClick={save}>
                  {editingProduct ? 'حفظ التعديلات' : 'إضافة الصنف للمنيو'}
                </button>
              </div>
            </div>
          </div>
        )}

        {/* 7. Comprehensive Customer Profile Modal */}
        {modal.type === 'customer' && (() => {
          const spentNum = Number(customer.totalSpent ?? (typeof customer.spent === 'number' ? customer.spent : parseFloat(String(customer.spent || '0').replace(/[^0-9.]/g, ''))) ?? 0) || 0;
          const favText = lang === 'ar' ? (customer.fav || customer.favoriteItem) : (customer.favoriteItemEn || customer.fav || customer.favoriteItem);
          const lastText = customer.lastVisit || customer.last || '—';
          const hasDisc = customer.discount && customer.discount !== 'لا يوجد' && customer.discount !== 'None';
          return (
          <div className="customer-profile-layout">
            <div className="customer-profile-header">
              <div className={`customer-avatar-xl ${customer.segmentKey || 'regular'}`}>
                <span>{customer.name?.[0] || 'ع'}</span>
                {customer.segmentKey === 'vip' && <span className="profile-vip-crown" title="عميل VIP">👑</span>}
              </div>
              <div className="customer-profile-names">
                <div className="profile-name-row">
                  <h2>{lang === 'ar' ? customer.name : (customer.nameEn || customer.name)}</h2>
                  <span className={`segment-tag-pro ${customer.segmentKey || 'regular'}`}>
                    {lang === 'ar' ? customer.segment : (customer.segmentEn || customer.segment)}
                  </span>
                </div>
                <div className="profile-contact-row">
                  <span dir="ltr">📞 {customer.phone || '—'}</span>
                  {customer.email && <span>✉️ {customer.email}</span>}
                  {customer.memberSince && <span>📅 {lang === 'ar' ? `عضو منذ ${customer.memberSince}` : `Member since ${customer.memberSince}`}</span>}
                </div>
              </div>
            </div>

            {/* 3 Metric Tiles */}
            <div className="profile-kpi-grid">
              <div className="profile-kpi-tile">
                <span className="kpi-label">{lang === 'ar' ? 'إجمالي المشتريات' : 'Total Spent'}</span>
                <strong className="kpi-number">{money(spentNum)}</strong>
                <small className="kpi-note">{lang === 'ar' ? 'قيمة إنفاق تراكمية' : 'Lifetime value'}</small>
              </div>
              <div className="profile-kpi-tile">
                <span className="kpi-label">{lang === 'ar' ? 'عدد الطلبات' : 'Total Orders'}</span>
                <strong className="kpi-number">{Number(customer.orders || 0)}</strong>
                <small className="kpi-note">{lang === 'ar' ? `آخر طلب: ${lastText}` : `Last: ${lastText}`}</small>
              </div>
              <div className="profile-kpi-tile">
                <span className="kpi-label">{lang === 'ar' ? 'نقاط وأختام الولاء' : 'Points & Stamps'}</span>
                <strong className="kpi-number text-gold">⭐ {Number(customer.loyaltyPoints ?? Math.round(spentNum * 0.1))} · 🎟️ {Number(customer.stampsCount || 0)}</strong>
                <div style={{ marginTop: 6 }}>
                  <button
                    type="button"
                    disabled={!customer.phone}
                    onClick={async () => {
                      try {
                        await apiStampLoyaltyCup(cafeId, customer.phone, 1, customer.name);
                        onRefreshCustomers?.();
                        notify(lang === 'ar' ? `تم تسجيل +1 ختم ولاء لـ "${customer.name}" 🎟️` : `Added +1 stamp for "${customer.name}" 🎟️`);
                      } catch (err) {
                        notify(err.message);
                      }
                    }}
                    style={{ border: '1px solid #d6c3b3', background: '#fffaf4', color: '#6d4c41', borderRadius: 6, padding: '3px 8px', cursor: customer.phone ? 'pointer' : 'not-allowed', fontSize: 11.5, fontWeight: 700 }}
                  >
                    +1 {lang === 'ar' ? 'ختم كاونتر' : 'Counter Stamp'}
                  </button>
                </div>
              </div>
            </div>

            {/* Favorite Drink & Active Offer */}
            <div className="profile-pref-grid">
              <div className="profile-pref-box">
                <span className="pref-title">☕ {lang === 'ar' ? 'المشروب المفضل:' : 'Favorite Beverage:'}</span>
                <strong>{favText || (lang === 'ar' ? 'لم يُحدد بعد' : 'Not recorded yet')}</strong>
                <p>{lang === 'ar' ? 'يتم تحديثه تلقائياً مع طلبات العميل في الكافيه.' : 'Automatically updated from customer orders.'}</p>
              </div>

              <div className="profile-pref-box">
                <span className="pref-title">🎁 {lang === 'ar' ? 'الخصم / المكافأة النشطة:' : 'Active Perk / Discount:'}</span>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', marginTop: '4px', flexWrap: 'wrap' }}>
                  <strong className={hasDisc ? 'text-success' : 'text-muted'}>
                    {lang === 'ar' ? (customer.discount || 'لا يوجد خصم نشط') : (customer.discountEn || customer.discount || 'No active discount')}
                  </strong>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <button
                      type="button"
                      className="grant-discount-link"
                      onClick={() => setModal({ type: 'discount', customer })}
                    >
                      ✏️ {lang === 'ar' ? 'تعديل أو منح خصم' : 'Change Discount'}
                    </button>
                    {hasDisc && (
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await apiRemoveCafeCustomerDiscount(cafeId, customer.id);
                            onRefreshCustomers?.();
                            close();
                            notify(lang === 'ar' ? `تمت إزالة الخصم عن "${customer.name}"` : `Removed discount from "${customer.name}"`);
                          } catch (err) {
                            notify(err.message);
                          }
                        }}
                        style={{ border: 'none', background: '#fee2e2', color: '#b91c1c', borderRadius: 6, padding: '4px 8px', cursor: 'pointer', fontSize: 12, fontWeight: 700 }}
                      >
                        ✕ {lang === 'ar' ? 'إزالة' : 'Remove'}
                      </button>
                    )}
                  </div>
                </div>
                <p>{lang === 'ar' ? 'يتم تطبيق الخصم تلقائياً عند طلب العميل عبر تطبيق CupBack.' : 'Automatically applied in customer app checkout.'}</p>
              </div>
            </div>

            {/* Real Recent Orders Timeline from DB */}
            <div className="profile-recent-orders">
              <div className="recent-orders-heading">
                <span>📋 {lang === 'ar' ? `سجل آخر طلبات العميل في ${cafeName}:` : `Recent Orders at ${cafeName}:`}</span>
              </div>
              <div className="recent-orders-list">
                {customerOrdersLoading ? (
                  <div style={{ padding: 12, color: '#8c7b6d', fontSize: 13 }}>
                    {lang === 'ar' ? 'جاري تحميل الطلبات من قاعدة البيانات...' : 'Loading order history...'}
                  </div>
                ) : customerOrders.length === 0 ? (
                  <div style={{ padding: 12, color: '#8c7b6d', fontSize: 13 }}>
                    {lang === 'ar' ? 'لا توجد طلبات مسجلة لهذا العميل في هذا الكافيه حتى الآن.' : 'No recorded orders for this customer at this cafe yet.'}
                  </div>
                ) : (
                  customerOrders.map((ord) => (
                    <div className="recent-order-item" key={ord.id}>
                      <div className="ro-left">
                        <strong>#{ord.id} · {ord.orderType || (lang === 'ar' ? 'طلب' : 'Order')} ({ord.status})</strong>
                        <small dir="ltr">{ord.createdAt}</small>
                      </div>
                      <strong className="ro-amount">{Number(ord.total || 0)} {t('currency')}</strong>
                    </div>
                  ))
                )}
              </div>
            </div>

            {/* Modal Actions */}
            <div className="modal-actions space-between">
              <div style={{ display: 'flex', gap: '8px' }}>
                <button
                  type="button"
                  className="button button-secondary"
                  onClick={() => {
                    navigator.clipboard?.writeText(customer.phone);
                    notify(lang === 'ar' ? `تم نسخ هاتف ${customer.name} للحافظة` : `Copied phone of ${customer.name}`);
                  }}
                >
                  📞 {lang === 'ar' ? 'نسخ الهاتف' : 'Copy Phone'}
                </button>
                <button
                  type="button"
                  className="button button-secondary"
                  onClick={() => notify(lang === 'ar' ? `محاكاة: فتح محادثة WhatsApp مع ${customer.name}` : `Simulated: Opening WhatsApp chat with ${customer.name}`)}
                >
                  💬 {lang === 'ar' ? 'مراسلة واتساب' : 'WhatsApp'}
                </button>
              </div>
              <div style={{ display: 'flex', gap: '8px' }}>
                <button
                  type="button"
                  className="button button-primary"
                  onClick={() => setModal({ type: 'discount', customer })}
                >
                  🎁 {lang === 'ar' ? 'إنشاء خصم للعميل' : 'Grant Discount'}
                </button>
                <button type="button" className="button button-secondary" onClick={close}>
                  {lang === 'ar' ? 'إغلاق' : 'Close'}
                </button>
              </div>
            </div>
          </div>
          );
        })()}

        {/* 8. Comprehensive & Flexible Custom Discount Modal */}
        {modal.type === 'discount' && (
          <div className="discount-form-wrap flex-discount-layout">
            {/* 1. Target Audience Selector */}
            <div className="discount-section">
              <label className="field-label bold-label">
                👥 {lang === 'ar' ? 'لمن تريد إرسال هذا الخصم؟ (الجمهور المستهدف):' : 'Who should receive this discount? (Target Audience):'}
              </label>

              <div className="audience-pills-grid">
                {[
                  ...(hasBulkSelected ? [{ id: 'selected', icon: '☑️', label: lang === 'ar' ? `العملاء المحددون (${modal.selectedCustomerIds.length})` : `Selected (${modal.selectedCustomerIds.length})`, desc: lang === 'ar' ? 'العملاء الذين قمت بتحديدهم من الجدول' : 'Patrons checked in table' }] : []),
                  { id: 'all', icon: '📢', label: lang === 'ar' ? 'جميع عملاء الكافيه' : 'All Cafe Patrons', desc: lang === 'ar' ? 'العملاء المسجلين لدى هذا الكافيه فقط' : 'Registered patrons at this cafe only' },
                  { id: 'single', icon: '👤', label: lang === 'ar' ? 'عميل واحد محدد' : 'Single Specific Customer', desc: lang === 'ar' ? 'ابحث واختر عميلاً بالاسم أو الهاتف' : 'Search and select one patron' },
                  { id: 'new', icon: '✨', label: lang === 'ar' ? 'العملاء الجدد (1 - 2 طلب)' : 'New Patrons (1-2 Orders)', desc: lang === 'ar' ? 'ترحيب وتشجيع لتكرار الزيارة' : 'Encourage next visits' },
                  { id: 'vip', icon: '💎', label: lang === 'ar' ? 'العملاء الدائمون VIP' : 'VIP & Loyal Regulars', desc: lang === 'ar' ? 'أعلى إنفاق وأصحاب الزيارات الدائمة' : 'Highest spenders & regulars' },
                  { id: 'at_risk', icon: '💤', label: lang === 'ar' ? 'العملاء الغائبون (> 30 يوم)' : 'Dormant (> 30 Days)', desc: lang === 'ar' ? 'إعادة تنشيط وجذب الغائبين' : 'Re-engage lost customers' },
                  { id: 'returning', icon: '🔄', label: lang === 'ar' ? 'العملاء المتكررون' : 'Returning Customers', desc: lang === 'ar' ? 'زيارات مستمرة منتظمة' : 'Steady patrons' },
                ].map((aud) => {
                  const isChosen = discountAudience === aud.id;
                  return (
                    <button
                      key={aud.id}
                      type="button"
                      className={`audience-pill-card ${isChosen ? 'chosen' : ''}`}
                      onClick={() => setDiscountAudience(aud.id)}
                    >
                      <div className="aud-top">
                        <span className="aud-icon">{aud.icon}</span>
                        <strong className="aud-label">{aud.label}</strong>
                      </div>
                      <small className="aud-desc">{aud.desc}</small>
                    </button>
                  );
                })}
              </div>

              {/* Single Customer Live Search Selector */}
              {discountAudience === 'single' && (
                <div className="sub-audience-selector" style={{ display: 'grid', gap: 8 }}>
                  <label className="field-label">{lang === 'ar' ? 'ابحث في قاعدة عملاء الكافيه بالاسم أو الهاتف:' : 'Search cafe customers by name or phone:'}</label>
                  <input
                    className="text-input"
                    value={custSearchQuery}
                    onChange={(e) => setCustSearchQuery(e.target.value)}
                    placeholder={lang === 'ar' ? 'اكتب اسم العميل أو رقم هاتفه للبحث...' : 'Type customer name or phone...'}
                  />
                  <select
                    className="select-control full-width"
                    value={targetCustomerId || customer.id || ''}
                    onChange={(e) => {
                      const chosenId = e.target.value;
                      setTargetCustomerId(chosenId);
                      const pool = custSearchResults.length > 0 ? custSearchResults : (modal.customers || customers);
                      const found = pool.find((p) => p.id === chosenId);
                      if (found) setTargetCustomer(found.name);
                    }}
                  >
                    <option value="">{lang === 'ar' ? 'اختر عميلاً من النتائج...' : 'Select a customer...'}</option>
                    {(custSearchResults.length > 0 ? custSearchResults : (modal.customers || customers)).map((person) => (
                      <option value={person.id} key={person.id || person.name}>
                        {person.name} ({person.segment}) · {person.phone || '—'} {person.discount && person.discount !== 'لا يوجد' && person.discount !== 'None' ? `[عنده ${person.discount}]` : ''}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {/* Live Target & Conflict Analyzer Pill */}
              <div className="audience-impact-banner">
                <div className="impact-stats">
                  <span className="impact-pill count-pill">
                    🎯 <b>{targetedSummaryCount}</b> {lang === 'ar' ? 'عميل مستهدف' : 'patrons targeted'}
                  </span>
                  {targetHasDiscountCount > 0 ? (
                    <span className="impact-pill warning-pill">
                      ⚠️ <b>{targetHasDiscountCount}</b> {lang === 'ar' ? 'منهم لديهم خصم نشط حالياً' : 'already have active discounts'}
                    </span>
                  ) : (
                    <span className="impact-pill safe-pill">
                      ✓ {lang === 'ar' ? 'جميعهم لا يملكون خصومات حالية' : 'No existing discount conflicts'}
                    </span>
                  )}
                </div>
                <small className="impact-note">
                  🛡️ {lang === 'ar' ? 'نظام الحماية مفعل: لن تتراكم الخصومات حسابياً معاً أبداً لحماية هامش ربح الكافيه.' : 'Anti-stacking enabled: Discounts never sum up together to protect cafe margins.'}
                </small>
              </div>
            </div>

            {/* 2. Offer Title & Discount Parameters */}
            <div className="discount-section">
              <label className="field-label bold-label">{lang === 'ar' ? 'عنوان أو مناسبة العرض:' : 'Offer Title / Occasion:'}</label>
              <input
                className="text-input"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder={lang === 'ar' ? 'مثال: خصم استعادة العملاء الغائبين، أو ترحيب بالعميل الجديد' : 'e.g. Welcome Back Offer or VIP Loyalty Perk'}
              />

              <div className="field-pair">
                <div>
                  <label className="field-label">{lang === 'ar' ? 'نوع الخصم' : 'Discount Type'}</label>
                  <select className="select-control full-width" value={type} onChange={(e) => setType(e.target.value)}>
                    <option value="نسبة">{lang === 'ar' ? 'نسبة مئوية (%)' : 'Percentage (%)'}</option>
                    <option value="مبلغ ثابت">{lang === 'ar' ? 'مبلغ ثابت (ج.م)' : 'Fixed Cash Voucher (EGP)'}</option>
                    <option value="free">{lang === 'ar' ? '☕ مشروب مجاني ترحيبي' : '☕ Free Welcome Drink'}</option>
                  </select>
                </div>
                {type !== 'free' ? (
                  <div>
                    <label className="field-label">
                      {lang === 'ar' ? `قيمة الخصم (${type === 'نسبة' ? '٪' : 'ج.م'})` : `Discount Value (${type === 'نسبة' ? '%' : 'EGP'})`} <b className="required-mark">*</b>
                    </label>
                    <input
                      className="text-input"
                      inputMode="numeric"
                      value={value}
                      onChange={(e) => setValue(e.target.value)}
                      placeholder={type === 'نسبة' ? '20' : '25'}
                    />
                  </div>
                ) : (
                  <div>
                    <label className="field-label">{lang === 'ar' ? 'المشروب المجاني المسموح به' : 'Eligible Free Drink'}</label>
                    <input className="text-input" disabled value={lang === 'ar' ? 'أي مشروب من اختيار العميل' : 'Any beverage of patron choice'} />
                  </div>
                )}
              </div>

              {/* Min Spend & Max Cap Row */}
              <div className="field-pair">
                <div>
                  <label className="field-label">
                    {lang === 'ar' ? 'الحد الأدنى للطلب (ج.م)' : 'Minimum Order (EGP)'}
                  </label>
                  <input
                    className="text-input"
                    type="number"
                    value={minSpend}
                    onChange={(e) => setMinSpend(e.target.value)}
                    placeholder="0"
                  />
                  <small className="field-hint">{lang === 'ar' ? '0 = بدون حد أدنى لقيمة السلة' : '0 = No minimum order requirement'}</small>
                </div>
                <div>
                  <label className="field-label">
                    {lang === 'ar' ? 'سقف أقصى للخصم (ج.م) [Cap]' : 'Max Discount Cap (EGP)'}
                  </label>
                  <input
                    className="text-input"
                    type="number"
                    value={maxCap}
                    onChange={(e) => setMaxCap(e.target.value)}
                    placeholder="0"
                  />
                  <small className="field-hint">{lang === 'ar' ? 'يحمي الكافيه عند النسب المئوية العالية (0 = مفتوح)' : 'Limits max discount amount on high tickets'}</small>
                </div>
              </div>

              <div className="field-pair" style={{ marginTop: 10 }}>
                <div>
                  <label className="field-label">
                    📅 {lang === 'ar' ? 'يبدأ الخصم من تاريخ' : 'Valid From (Start Date)'}
                  </label>
                  <input
                    className="text-input"
                    type="date"
                    value={discountStartsAt}
                    onChange={(e) => setDiscountStartsAt(e.target.value)}
                  />
                  <small className="field-hint">{lang === 'ar' ? 'لن يظهر للعميل قبل هذا اليوم' : 'Hidden from customer before this date'}</small>
                </div>
                <div>
                  <label className="field-label">
                    ⏳ {lang === 'ar' ? 'ينتهي الخصم في تاريخ' : 'Valid Until (End Date)'}
                  </label>
                  <input
                    className="text-input"
                    type="date"
                    value={discountExpiry}
                    onChange={(e) => setDiscountExpiry(e.target.value)}
                  />
                  <small className="field-hint">{lang === 'ar' ? 'يختفي تلقائياً بعد انتهاء هذا اليوم' : 'Automatically disabled after this date'}</small>
                </div>
              </div>

              <div className="field-pair" style={{ marginTop: 10 }}>
                <div>
                  <label className="field-label">
                    🔁 {lang === 'ar' ? 'عدد مرات الاستخدام المسموح للعميل' : 'Max Uses Per Customer'}
                  </label>
                  <input
                    className="text-input"
                    type="number"
                    min="1"
                    max="50"
                    value={discountMaxUsages}
                    onChange={(e) => setDiscountMaxUsages(e.target.value)}
                  />
                  <small className="field-hint">{lang === 'ar' ? 'الموصى به: 1 (استخدام واحد فقط مثل كوبونات أمازون ونون)' : 'Recommended: 1 (single-use voucher)'}</small>
                </div>
                <div style={{ display: 'flex', alignItems: 'flex-end', paddingBottom: 8 }}>
                  <button
                    type="button"
                    className="button button-secondary"
                    onClick={() => setModal({ type: 'profit_guide' })}
                  >
                    📖 {lang === 'ar' ? 'اقرأ دليل حماية الأرباح قبل النشر' : 'Read Profit Guide'}
                  </button>
                </div>
              </div>

              {((type === 'نسبة' && Number(value) >= 25 && Number(maxCap) === 0) ||
                (discountStartsAt && discountExpiry && (new Date(discountExpiry) - new Date(discountStartsAt)) / 86400000 > 14)) && (
                <div style={{ marginTop: 10, padding: '10px 12px', background: '#fffbeb', border: '1px solid #f59e0b', borderRadius: 10, color: '#92400e', fontSize: 12.5 }}>
                  ⚠️ <strong>{lang === 'ar' ? 'تنبيه حماية الأرباح:' : 'Profit Guardrail Warning:'}</strong>{' '}
                  {type === 'نسبة' && Number(value) >= 25 && Number(maxCap) === 0
                    ? (lang === 'ar' ? 'نسبة الخصم (25% فأكثر) بدون سقف أقصى (Max Cap) قد تسبب خصماً كبيراً على الطلبات الضخمة. ' : 'High % discount without Max Cap can erode margins on large orders. ')
                    : ''}
                  {discountStartsAt && discountExpiry && (new Date(discountExpiry) - new Date(discountStartsAt)) / 86400000 > 14
                    ? (lang === 'ar' ? 'مدة الخصم أطول من 14 يوماً — الأفضل عمل عروض قصيرة (3 إلى 7 أيام) مثل المتاجر الكبرى.' : 'Duration exceeds 14 days — shorter 3-7 day campaigns are safer.')
                    : ''}
                </div>
              )}
            </div>

            {/* 3. Anti-Stacking & Conflict Resolution Policy (The Core Logic!) */}
            <div className="discount-section conflict-policy-section">
              <div className="section-title-wrap">
                <span className="shield-icon">🛡️</span>
                <div>
                  <strong className="section-title">
                    {lang === 'ar' ? 'سياسة حماية الكافيه من تضارب ومضاعفة الخصومات:' : 'Anti-Stacking & Conflict Resolution Policy:'}
                  </strong>
                  <span className="section-subtitle">
                    {lang === 'ar' ? 'كيف يتعامل النظام إذا كان العميل يملك خصماً بالفعل؟ (لن يتم جمع الخصومات معاً إطلاقاً)' : 'How should the platform handle patrons with active offers? (Discounts never stack)'}
                  </span>
                </div>
              </div>

              <div className="conflict-options-list">
                <label className={`conflict-option-card ${conflictPolicy === 'best_offer' ? 'selected' : ''}`}>
                  <input
                    type="radio"
                    name="conflictPolicy"
                    value="best_offer"
                    checked={conflictPolicy === 'best_offer'}
                    onChange={() => setConflictPolicy('best_offer')}
                  />
                  <div className="conflict-text">
                    <strong>
                      {lang === 'ar' ? '🌟 تطبيق الخصم الأقوى فقط (Best Offer Wins) [موصى به]' : '🌟 Apply Highest Value Offer Only (Recommended)'}
                    </strong>
                    <p>
                      {lang === 'ar'
                        ? 'العميل يستفيد من العرض الأقوى دون تجميع! (مثال: لو العميل عنده 20% وجاءه 30%، يحصل على 30% فقط وليس 50%. والمشروب المجاني لا يجمع مع خصم مالي).'
                        : 'Patron gets the best single discount without stacking (e.g. 20% + 30% becomes 30%, never 50%. Free drink is never combined with cash codes).'}
                    </p>
                  </div>
                </label>

                <label className={`conflict-option-card ${conflictPolicy === 'exclude_existing' ? 'selected' : ''}`}>
                  <input
                    type="radio"
                    name="conflictPolicy"
                    value="exclude_existing"
                    checked={conflictPolicy === 'exclude_existing'}
                    onChange={() => setConflictPolicy('exclude_existing')}
                  />
                  <div className="conflict-text">
                    <strong>
                      {lang === 'ar' ? '⛔ استثناء وحماية من لديهم خصم نشط (Exclude Active)' : '⛔ Exclude Customers With Active Offers (Budget Shield)'}
                    </strong>
                    <p>
                      {lang === 'ar'
                        ? 'يُرسل الخصم فقط للعملاء المحرومين من العروض، ولا يمس أي عميل لديه بالفعل خصم سارٍ.'
                        : 'Only grants this perk to customers who currently have no active discounts.'}
                    </p>
                  </div>
                </label>

                <label className={`conflict-option-card ${conflictPolicy === 'override' ? 'selected' : ''}`}>
                  <input
                    type="radio"
                    name="conflictPolicy"
                    value="override"
                    checked={conflictPolicy === 'override'}
                    onChange={() => setConflictPolicy('override')}
                  />
                  <div className="conflict-text">
                    <strong>
                      {lang === 'ar' ? '🔄 استبدال إجباري بالخصم الجديد (Override All)' : '🔄 Force Override With New Discount'}
                    </strong>
                    <p>
                      {lang === 'ar'
                        ? 'الخصم الجديد يلغي فوراً أي خصم قديم للعميل المستهدف ويحل محله.'
                        : 'The new discount replaces and overrides any previous discount for targeted patrons.'}
                    </p>
                  </div>
                </label>
              </div>
            </div>

            {/* 4. Validity & Usage Limits */}
            <div className="discount-section">
              <div className="field-pair">
                <div>
                  <label className="field-label">{lang === 'ar' ? 'صلاحية الخصم حتى' : 'Valid Until'}</label>
                  <input
                    className="date-input"
                    type="date"
                    value={discountExpiry}
                    onChange={(e) => setDiscountExpiry(e.target.value)}
                  />
                </div>
                <div>
                  <label className="field-label">{lang === 'ar' ? 'أقصى عدد مرات استخدام للعميل' : 'Max Uses Per Customer'}</label>
                  <input
                    className="text-input"
                    type="number"
                    min="1"
                    max="10"
                    value={discountMaxUsages}
                    onChange={(e) => setDiscountMaxUsages(e.target.value)}
                  />
                </div>
              </div>
            </div>

            <div className="modal-actions full-row space-between">
              <button className="button button-secondary" onClick={close}>
                {lang === 'ar' ? 'إلغاء' : 'Cancel'}
              </button>
              <button className="button button-primary" onClick={save}>
                {lang === 'ar' ? `حفظ وتفعيل الخصم لـ (${targetedCustomerList.length}) عميل 🚀` : `Activate Discount for (${targetedCustomerList.length}) Patrons 🚀`}
              </button>
            </div>
          </div>
        )}

        {/* 8b. Add New Customer Modal */}
        {modal.type === 'new_customer' && (
          <div className="new-customer-form-wrap">
            <div className="field-pair">
              <div>
                <label className="field-label">{lang === 'ar' ? 'اسم العميل (بالعربية)' : 'Customer Name (Ar)'} <b className="required-mark">*</b></label>
                <input
                  className="text-input"
                  value={newCustName}
                  onChange={(e) => setNewCustName(e.target.value)}
                  placeholder="مثال: حسام الدين حسن"
                />
              </div>
              <div>
                <label className="field-label">{lang === 'ar' ? 'الاسم بالإنجليزية' : 'Name in English'}</label>
                <input
                  className="text-input"
                  value={newCustNameEn}
                  onChange={(e) => setNewCustNameEn(e.target.value)}
                  placeholder="e.g. Hossam Hassan"
                />
              </div>
            </div>

            <div className="field-pair">
              <div>
                <label className="field-label">{lang === 'ar' ? 'رقم الهاتف' : 'Phone Number'}</label>
                <input
                  className="text-input"
                  value={newCustPhone}
                  onChange={(e) => setNewCustPhone(e.target.value)}
                  placeholder="010 •••• 1234"
                />
              </div>
              <div>
                <label className="field-label">{lang === 'ar' ? 'قيمة المشتريات الأولية (ج.م)' : 'Initial Spend (EGP)'}</label>
                <input
                  className="text-input"
                  type="number"
                  value={newCustSpend}
                  onChange={(e) => setNewCustSpend(e.target.value)}
                  placeholder="85"
                />
              </div>
            </div>

            <div className="field-pair">
              <div>
                <label className="field-label">{lang === 'ar' ? 'المشروب المفضل (اختياري)' : 'Favorite Drink (Optional)'}</label>
                <input
                  className="text-input"
                  value={newCustFav}
                  onChange={(e) => setNewCustFav(e.target.value)}
                  placeholder="مثال: فلات وايت أرتيزان"
                />
              </div>
              <div style={{ display: 'flex', alignItems: 'flex-end', paddingBottom: 8 }}>
                <small style={{ color: '#80644e', fontSize: 12 }}>
                  ℹ️ {lang === 'ar' ? 'تُحسب الشريحة (جديد / متكرر / VIP) تلقائياً حسب عدد الطلبات والإنفاق.' : 'Segment (New / Returning / VIP) is calculated automatically from orders & spend.'}
                </small>
              </div>
            </div>

            <div className="modal-actions">
              <button className="button button-secondary" onClick={close}>{lang === 'ar' ? 'إلغاء' : 'Cancel'}</button>
              <button className="button button-primary" onClick={save}>{lang === 'ar' ? 'إضافة العميل للقاعدة' : 'Add Customer'}</button>
            </div>
          </div>
        )}

        {/* 8.5. Reports & Data Export Center Modal */}
        {modal.type === 'export_customers' && (() => {
          const filteredList = modal.filteredList || [];
          const allList = modal.allList || modal.customers || customers || [];
          const activeList = exportScope === 'filtered' ? filteredList : allList;

          const totalSpend = activeList.reduce((acc, c) => acc + (Number(c.totalSpent ?? c.spent ?? 0) || 0), 0);
          const totalOrders = activeList.reduce((acc, c) => acc + (Number(c.orders) || 0), 0);
          const vipPatrons = activeList.filter((c) => c.segmentKey === 'vip').length;
          const avgSpend = activeList.length ? Math.round(totalSpend / activeList.length) : 0;

          return (
            <div className="export-modal-wrap">
              {/* Scope Selector */}
              <div className="export-scope-box">
                <label className="field-label bold-label">
                  🎯 {lang === 'ar' ? 'حدد نطاق العملاء المطلوب تضمينهم في التقرير:' : 'Select customers to include in report:'}
                </label>
                <div className="scope-options-row">
                  <label className={`scope-radio-label ${exportScope === 'filtered' ? 'active' : ''}`}>
                    <input
                      type="radio"
                      name="exportScope"
                      checked={exportScope === 'filtered'}
                      onChange={() => setExportScope('filtered')}
                    />
                    <span>
                      {lang === 'ar'
                        ? `العملاء المعروضون حالياً حسب البحث/الشريحة (${filteredList.length} عميل)`
                        : `Current Filtered Patrons (${filteredList.length})`}
                    </span>
                  </label>

                  <label className={`scope-radio-label ${exportScope === 'all' ? 'active' : ''}`}>
                    <input
                      type="radio"
                      name="exportScope"
                      checked={exportScope === 'all'}
                      onChange={() => setExportScope('all')}
                    />
                    <span>
                      {lang === 'ar'
                        ? `كافة عملاء ${cafeName} المسجلين (${allList.length} عميل)`
                        : `All Registered Cafe Patrons (${allList.length})`}
                    </span>
                  </label>
                </div>
              </div>

              {/* Dynamic KPI Summary */}
              <div className="export-kpi-summary">
                <div className="export-kpi-item">
                  <span>{lang === 'ar' ? 'العملاء في التقرير' : 'Total Patrons'}</span>
                  <strong>{activeList.length}</strong>
                </div>
                <div className="export-kpi-item">
                  <span>{lang === 'ar' ? 'إجمالي المبيعات' : 'Total Revenue'}</span>
                  <strong className="highlight">{totalSpend.toLocaleString('en-US')} ج.م</strong>
                </div>
                <div className="export-kpi-item">
                  <span>{lang === 'ar' ? 'عملاء VIP' : 'VIP Patrons'}</span>
                  <strong>{vipPatrons}</strong>
                </div>
                <div className="export-kpi-item">
                  <span>{lang === 'ar' ? 'متوسط الطلبات' : 'Total Orders'}</span>
                  <strong>{totalOrders}</strong>
                </div>
              </div>

              {/* 2 Export Format Cards */}
              <div className="export-format-grid">
                {/* Format 1: Executive Excel */}
                <div className="export-card excel">
                  <span className="export-card-badge">⭐ {lang === 'ar' ? 'موصى به للإدارة' : 'Executive Choice'}</span>
                  <div>
                    <div className="export-card-head">
                      <span className="export-icon">📊</span>
                      <div>
                        <h4>{lang === 'ar' ? 'تقرير Excel التنفيذي المنسق' : 'Styled Executive Excel'}</h4>
                        <small>{lang === 'ar' ? 'صيغة Microsoft Excel Workbook (.xls)' : 'Native Styled Workbook (.xls)'}</small>
                      </div>
                    </div>
                    <ul className="export-card-features" style={{ marginTop: '12px' }}>
                      <li><span>🎨</span> {lang === 'ar' ? `منسق بألوان وهوية ${cafeName}` : 'Branded with your cafe colors and identity'}</li>
                      <li><span>🔄</span> {lang === 'ar' ? 'اتجاه عربي (RTL) تلقائي في Microsoft Excel' : 'Automatic RTL layout & Arabic typography'}</li>
                      <li><span>🏷️</span> {lang === 'ar' ? 'بادجات ملونة لكل شريحة (VIP، عائد، جديد، غائب)' : 'Color-coded customer segment badges'}</li>
                      <li><span>💰</span> {lang === 'ar' ? 'تنسيق عملة (ج.م) وحفظ أرقام الهواتف كنص' : 'Phone numbers preserved with leading zeros'}</li>
                      <li><span>📈</span> {lang === 'ar' ? 'مؤشرات الأداء (KPIs) وصف الإجمالي العام' : 'Executive KPI summary & total footer row'}</li>
                    </ul>
                  </div>
                  <button
                    type="button"
                    className="export-download-btn excel-action"
                    onClick={() => {
                      exportCustomersToExcel(activeList, {
                        cafeName,
                        branchName,
                        branchName: lang === 'ar' ? 'كفر الشيخ — شارع الجيش' : 'Kafr El-Sheikh — El-Geesh St.',
                        lang,
                        filterLabel: exportScope === 'filtered' ? (lang === 'ar' ? 'تصفية مخصصة' : 'Filtered') : (lang === 'ar' ? 'كافة العملاء' : 'All')
                      });
                      notify(lang === 'ar' ? 'تم تنزيل تقرير Excel التنفيذي بنجاح 📊' : 'Executive Excel downloaded 📊');
                    }}
                  >
                    <span>📊</span> {lang === 'ar' ? 'تحميل تقرير Excel المصمم فوراً' : 'Download Executive Excel'}
                  </button>
                </div>

                {/* Format 2: Universal Clean CSV */}
                <div className="export-card csv">
                  <span className="export-card-badge">⚡ {lang === 'ar' ? 'معالج sep=, بدون تداخل' : 'Universal sep=, Clean'}</span>
                  <div>
                    <div className="export-card-head">
                      <span className="export-icon">📄</span>
                      <div>
                        <h4>{lang === 'ar' ? 'ملف CSV المطور القياسي' : 'Universal Clean CSV'}</h4>
                        <small>{lang === 'ar' ? 'صيغة الجداول القياسية (.csv)' : 'Standard CSV File (.csv)'}</small>
                      </div>
                    </div>
                    <ul className="export-card-features" style={{ marginTop: '12px' }}>
                      <li><span>✅</span> {lang === 'ar' ? 'حل مشكلة دمج وتداخل الأعمدة في عمود A نهائياً' : 'Fixes Column A squashing with sep=, header'}</li>
                      <li><span>🌐</span> {lang === 'ar' ? 'متوافق 100% مع Excel, Google Sheets, Numbers' : '100% compatible with Excel, Sheets & Numbers'}</li>
                      <li><span>🔤</span> {lang === 'ar' ? 'ترميز UTF-8 مع BOM يمنع تشوه الحروف العربية' : 'UTF-8 BOM ensures zero Arabic garbling'}</li>
                      <li><span>📱</span> {lang === 'ar' ? 'حفظ أرقام الهواتف كاملة بدون تحويلها لمعادلات' : 'Phone formatting safely escaped'}</li>
                      <li><span>🔗</span> {lang === 'ar' ? 'جاهز للاستيراد الفوري في أي نظام CRM أو تسويق' : 'Ready for external CRM import & bulk tools'}</li>
                    </ul>
                  </div>
                  <button
                    type="button"
                    className="export-download-btn csv-action"
                    onClick={() => {
                      exportCustomersToCSV(activeList, { lang });
                      notify(lang === 'ar' ? 'تم تنزيل ملف CSV المطور بنجاح 📄' : 'Universal CSV downloaded 📄');
                    }}
                  >
                    <span>📄</span> {lang === 'ar' ? 'تحميل ملف CSV المنظم فوراً' : 'Download Clean CSV'}
                  </button>
                </div>
              </div>

              {/* Trust Note */}
              <div className="export-trust-note">
                <span>🛡️</span>
                <span>
                  {lang === 'ar'
                    ? 'كلا الملفين مصممان وفق أعلى المعايير القياسية لضمان الفتح التلقائي النظيف على أي جهاز كمبيوتر أو هاتف ذكي.'
                    : 'Both files are optimized with standard headers to open cleanly across all platforms.'}
                </span>
              </div>

              <div className="modal-actions">
                <button type="button" className="button button-secondary" onClick={close}>
                  {lang === 'ar' ? 'إغلاق النافذة' : 'Close'}
                </button>
              </div>
            </div>
          );
        })()}

        {/* 8.6. Orders Export Center Modal */}
        {modal.type === 'export_orders' && (() => {
          const filteredList = modal.filteredList || [];
          const allList = modal.allList || [];
          const activeList = exportScope === 'filtered' ? filteredList : allList;

          const totalAmount = activeList.reduce((sum, o) => {
            const num = typeof o.amount === 'number' ? o.amount : (parseInt(String(o.total || '0').replace(/[^0-9]/g, ''), 10) || 0);
            return sum + num;
          }, 0);

          const completedCount = activeList.filter((o) => o.state === 'done' || o.status === 'مكتمل').length;
          const avgOrder = activeList.length ? Math.round(totalAmount / activeList.length) : 0;

          return (
            <div className="export-modal-wrap">
              {/* Scope Selector */}
              <div className="export-scope-box">
                <label className="field-label bold-label">
                  🎯 {lang === 'ar' ? 'حدد نطاق الطلبات المطلوب تصديرها:' : 'Select orders range to export:'}
                </label>
                <div className="scope-options-row">
                  <label className={`scope-radio-label ${exportScope === 'filtered' ? 'active' : ''}`}>
                    <input
                      type="radio"
                      name="exportOrderScope"
                      checked={exportScope === 'filtered'}
                      onChange={() => setExportScope('filtered')}
                    />
                    <span>
                      {lang === 'ar'
                        ? `الطلبات المعروضة حالياً [${modal.periodLabel || 'الفترة المحددة'}] (${filteredList.length} طلب)`
                        : `Current Filtered Orders (${filteredList.length})`}
                    </span>
                  </label>

                  <label className={`scope-radio-label ${exportScope === 'all' ? 'active' : ''}`}>
                    <input
                      type="radio"
                      name="exportOrderScope"
                      checked={exportScope === 'all'}
                      onChange={() => setExportScope('all')}
                    />
                    <span>
                      {lang === 'ar'
                        ? `سجل كافة الطلبات المحفوظة (${allList.length} طلب)`
                        : `All Recorded Orders (${allList.length})`}
                    </span>
                  </label>
                </div>
              </div>

              {/* Dynamic KPI Summary */}
              <div className="export-kpi-summary">
                <div className="export-kpi-item">
                  <span>{lang === 'ar' ? 'الطلبات المشمولة' : 'Total Orders'}</span>
                  <strong>{activeList.length}</strong>
                </div>
                <div className="export-kpi-item">
                  <span>{lang === 'ar' ? 'إجمالي المبيعات' : 'Total Sales'}</span>
                  <strong className="highlight">{totalAmount.toLocaleString('en-US')} ج.م</strong>
                </div>
                <div className="export-kpi-item">
                  <span>{lang === 'ar' ? 'الطلبات المكتملة' : 'Completed'}</span>
                  <strong>{completedCount}</strong>
                </div>
                <div className="export-kpi-item">
                  <span>{lang === 'ar' ? 'متوسط قيمة الطلب' : 'Avg Order'}</span>
                  <strong>{avgOrder.toLocaleString('en-US')} ج.م</strong>
                </div>
              </div>

              {/* 2 Export Format Cards */}
              <div className="export-format-grid">
                {/* Format 1: Executive Excel */}
                <div className="export-card excel">
                  <span className="export-card-badge">⭐ {lang === 'ar' ? 'موصى به للإدارة والمحاسبة' : 'Executive Choice'}</span>
                  <div>
                    <div className="export-card-head">
                      <span className="export-icon">📊</span>
                      <div>
                        <h4>{lang === 'ar' ? 'تقرير طلبات Excel المنسق' : 'Styled Orders Excel Report'}</h4>
                        <small>{lang === 'ar' ? 'صيغة Microsoft Excel Workbook (.xls)' : 'Native Styled Workbook (.xls)'}</small>
                      </div>
                    </div>
                    <ul className="export-card-features" style={{ marginTop: '12px' }}>
                      <li><span>🎨</span> {lang === 'ar' ? `منسق بهوية ${cafeName} وكروت المؤشرات` : 'Branded with your cafe identity and KPI cards'}</li>
                      <li><span>🔄</span> {lang === 'ar' ? 'اتجاه عربي (RTL) تلقائي في Microsoft Excel' : 'Automatic RTL layout & Arabic typography'}</li>
                      <li><span>🏷️</span> {lang === 'ar' ? 'بادجات ملونة لحالات الطلبات (مكتمل، بالبار، جديد)' : 'Color-coded order status badges'}</li>
                      <li><span>💰</span> {lang === 'ar' ? 'تنسيق العملة والأرقام وحساب المجموع تلقائياً' : 'Automated currency formatting & totals row'}</li>
                      <li><span>📋</span> {lang === 'ar' ? 'تفاصيل الأصناف والكميات وأوقات الاستلام' : 'Complete items breakdown and order times'}</li>
                    </ul>
                  </div>
                  <button
                    type="button"
                    className="export-download-btn excel-action"
                    onClick={() => {
                      exportOrdersToExcel(activeList, {
                        cafeName,
                        branchName,
                        branchName: lang === 'ar' ? 'كفر الشيخ — شارع الجيش' : 'Kafr El-Sheikh — El-Geesh St.',
                        periodLabel: exportScope === 'filtered' ? (modal.periodLabel || 'الفترة المحددة') : 'كافة الطلبات',
                        lang,
                      });
                      notify(lang === 'ar' ? 'تم تنزيل تقرير الطلبات التنفيذي (Excel) بنجاح 📊' : 'Orders Excel downloaded 📊');
                    }}
                  >
                    <span>📊</span> {lang === 'ar' ? 'تحميل تقرير Excel للطلبات فوراً' : 'Download Orders Excel'}
                  </button>
                </div>

                {/* Format 2: Universal Clean CSV */}
                <div className="export-card csv">
                  <span className="export-card-badge">⚡ {lang === 'ar' ? 'معالج sep=, بدون تداخل' : 'Universal sep=, Clean'}</span>
                  <div>
                    <div className="export-card-head">
                      <span className="export-icon">📄</span>
                      <div>
                        <h4>{lang === 'ar' ? 'ملف CSV الطلبات القياسي' : 'Universal Clean Orders CSV'}</h4>
                        <small>{lang === 'ar' ? 'صيغة الجداول القياسية (.csv)' : 'Standard CSV File (.csv)'}</small>
                      </div>
                    </div>
                    <ul className="export-card-features" style={{ marginTop: '12px' }}>
                      <li><span>✅</span> {lang === 'ar' ? 'حل مشكلة دمج وتداخل الأعمدة في عمود A نهائياً' : 'Fixes Column A squashing with sep=, header'}</li>
                      <li><span>🌐</span> {lang === 'ar' ? 'متوافق 100% مع Excel, Google Sheets, Numbers' : '100% compatible with Excel, Sheets & Numbers'}</li>
                      <li><span>🔤</span> {lang === 'ar' ? 'ترميز UTF-8 مع BOM يمنع تشوه الحروف العربية' : 'UTF-8 BOM ensures zero Arabic garbling'}</li>
                      <li><span>🧾</span> {lang === 'ar' ? 'رقم الطلب والعميل والقيمة مفصولة بدقة' : 'Clean columns for order ID, customer, amount'}</li>
                      <li><span>🔗</span> {lang === 'ar' ? 'جاهز للاستيراد في برامج المحاسبة الخارجية' : 'Ready for external accounting import'}</li>
                    </ul>
                  </div>
                  <button
                    type="button"
                    className="export-download-btn csv-action"
                    onClick={() => {
                      exportOrdersToCSV(activeList, { lang });
                      notify(lang === 'ar' ? 'تم تنزيل ملف CSV الطلبات المنظم بنجاح 📄' : 'Orders CSV downloaded 📄');
                    }}
                  >
                    <span>📄</span> {lang === 'ar' ? 'تحميل ملف CSV الطلبات فوراً' : 'Download Orders CSV'}
                  </button>
                </div>
              </div>

              {/* Trust Note */}
              <div className="export-trust-note">
                <span>🛡️</span>
                <span>
                  {lang === 'ar'
                    ? 'التقارير متوافقة ومجهزة للطباعة والمحاسبة والمطابقة مع كاشير البار والإدارة المالية.'
                    : 'Reports are verified and ready for cashier matching, printing, and accounting.'}
                </span>
              </div>

              <div className="modal-actions">
                <button type="button" className="button button-secondary" onClick={close}>
                  {lang === 'ar' ? 'إغلاق النافذة' : 'Close'}
                </button>
              </div>
            </div>
          );
        })()}

        {/* 9. Order Reject Modal */}
        {modal.type === 'reject' && (
          <>
            <div className="payment-summary">
              <span>رقم الطلب</span><strong>{modal.order.id}</strong>
              <span>العميل</span><strong>{modal.order.customer}</strong>
              <span>قيمة الطلب</span><strong>{modal.order.total}</strong>
            </div>
            <label className="field-label">سبب الرفض <b className="required-mark">*</b></label>
            <textarea className="text-input textarea" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="اختار أو اكتب سبب واضح للعميل" required />
            <div className="inline-note">لازم تسجل سببًا قبل رفض الطلب. سيتم إظهاره للعميل.</div>
            <div className="modal-actions">
              <button className="button button-secondary" onClick={close}>إلغاء</button>
              <button className="button button-primary" onClick={save}>تأكيد الرفض</button>
            </div>
          </>
        )}

        {/* 10. Staff Payment Modal */}
        {modal.type === 'payment' && (
          <>
            <div className="payment-summary">
              <span>الموظف</span><strong>{modal.employee?.n}</strong>
              <span>الراتب الشهري</span><strong>{money(modal.employee?.salary || 0)}</strong>
              <span>المدفوع حتى الآن</span><strong>{money(modal.employee?.paid || 0)}</strong>
              <span>الشهر المستحق</span><strong>{modal.month}</strong>
            </div>
            <label className="field-label">مبلغ الدفعة النقدية</label>
            <input className="text-input" inputMode="numeric" placeholder="المبلغ بالجنيه المصري" />
            <label className="field-label">تاريخ الاستلام</label>
            <input className="date-input full-width" type="date" defaultValue="2026-11-11" />
            <label className="field-label">ملاحظة (اختياري)</label>
            <input className="text-input" placeholder="مثال: الدفعة الأولى من الشهر" />
            <div className="inline-note">بتسجيل الدفعة، أنت تؤكد استلام المبلغ نقدًا من الموظف.</div>
            <div className="modal-actions">
              <button className="button button-secondary" onClick={close}>إلغاء</button>
              <button className="button button-primary" onClick={save}>تسجيل الدفعة</button>
            </div>
          </>
        )}

        {/* 10.5. Create / Edit Offer Modal */}
        {modal.type === 'offer' && (() => {
          const matchingAudience = (customers || []).filter((c) => {
            if (offerSegmentKey === 'all') return true;
            if (offerSegmentKey === 'no_orders') return (c.orders || 0) === 0 || c.segmentKey === 'no_orders';
            if (offerSegmentKey === 'new') return c.segmentKey === 'new' || ((c.orders || 0) > 0 && (c.orders || 0) <= 3);
            return c.segmentKey === offerSegmentKey;
          }).length;

          const previewDiscountText =
            offerType === 'free_drink'
              ? (lang === 'ar' ? 'مشروب مجاني ☕' : 'Free Drink ☕')
              : offerType === 'fixed'
              ? (lang === 'ar' ? `خصم ${offerValueNum || 0} ج.م` : `${offerValueNum || 0} EGP OFF`)
              : offerType === 'bundle'
              ? (lang === 'ar' ? `باقة توفير ${offerValueNum || 0}٪` : `${offerValueNum || 0}% Bundle`)
              : (lang === 'ar' ? `خصم ${offerValueNum || 0}٪` : `${offerValueNum || 0}% OFF`);

          const generateCode = () => {
            const prefixes = { new: 'WELCOME', vip: 'VIP', at_risk: 'MISSYOU', returning: 'BACK', all: 'ZAYTOUN', no_orders: 'FIRST' };
            const p = prefixes[offerSegmentKey] || 'PROMO';
            const suffix = offerType === 'free_drink' ? 'FREE' : (offerValueNum || '15');
            setOfferCode(`${p}${suffix}`);
          };

          return (
            <div className="offer-form-layout">
              <div className="offer-form-fields">
                <div className="field-pair">
                  <div>
                    <label className="field-label">{lang === 'ar' ? 'عنوان العرض (عربي)' : 'Offer Title (Arabic)'} <b className="required-mark">*</b></label>
                    <input
                      className="text-input"
                      value={offerTitle}
                      onChange={(e) => setOfferTitle(e.target.value)}
                      placeholder={lang === 'ar' ? 'مثال: خصم القهوة الصباحية' : 'e.g. خصم الصباح'}
                    />
                  </div>
                  <div>
                    <label className="field-label">{lang === 'ar' ? 'عنوان العرض (إنجليزي)' : 'Offer Title (English)'}</label>
                    <input
                      className="text-input"
                      value={offerTitleEn}
                      onChange={(e) => setOfferTitleEn(e.target.value)}
                      placeholder="e.g. Morning Coffee Rush"
                    />
                  </div>
                </div>

                <div>
                  <label className="field-label">{lang === 'ar' ? 'وصف العرض للعميل' : 'Offer Description'}</label>
                  <input
                    className="text-input"
                    value={offerDetail}
                    onChange={(e) => setOfferDetail(e.target.value)}
                    placeholder={lang === 'ar' ? 'اشرح شروط الاستفادة ببساطة...' : 'Describe how patrons unlock this offer...'}
                  />
                </div>

                <div className="field-pair">
                  <div>
                    <label className="field-label">{lang === 'ar' ? 'كود الخصم (Promo Code)' : 'Promo Code'} <b className="required-mark">*</b></label>
                    <div className="code-input-group">
                      <input
                        className="text-input mono-code-input"
                        value={offerCode}
                        onChange={(e) => setOfferCode(e.target.value.toUpperCase())}
                        placeholder="WELCOME15"
                      />
                      <button type="button" className="button button-secondary code-gen-btn" onClick={generateCode}>
                        ✨ {lang === 'ar' ? 'توليد' : 'Auto'}
                      </button>
                    </div>
                  </div>

                  <div>
                    <label className="field-label">{lang === 'ar' ? 'قناة التفعيل' : 'Activation Channel'}</label>
                    <select className="select-control full-width" value={offerChannel} onChange={(e) => setOfferChannel(e.target.value)}>
                      <option value="تطبيق + QR">{lang === 'ar' ? 'التطبيق + كود QR في الفرع' : 'Mobile App + In-Cafe QR'}</option>
                      <option value="تطبيق + إشعار">{lang === 'ar' ? 'التطبيق + إشعار تنبيه' : 'Mobile App + Push Alert'}</option>
                      <option value="تطبيق فقط">{lang === 'ar' ? 'التطبيق فقط' : 'Mobile App Only'}</option>
                      <option value="QR في الفرع">{lang === 'ar' ? 'كود QR داخل الفرع فقط' : 'In-Cafe QR Only'}</option>
                    </select>
                  </div>
                </div>

                <div className="field-pair">
                  <div>
                    <label className="field-label">{lang === 'ar' ? 'نوع العرض' : 'Offer Type'}</label>
                    <select className="select-control full-width" value={offerType} onChange={(e) => setOfferType(e.target.value)}>
                      <option value="percent">{lang === 'ar' ? 'نسبة مئوية (%)' : 'Percentage (%)'}</option>
                      <option value="fixed">{lang === 'ar' ? 'مبلغ ثابت (ج.م)' : 'Fixed Cash (EGP)'}</option>
                      <option value="free_drink">{lang === 'ar' ? '☕ مشروب مجاني (ولاء)' : '☕ Free Drink (Loyalty)'}</option>
                      <option value="bundle">{lang === 'ar' ? '🥐 باقة كومبو وتوفير' : '🥐 Bundle / Combo Deal'}</option>
                    </select>
                  </div>
                  <div>
                    <label className="field-label">
                      {offerType === 'free_drink'
                        ? (lang === 'ar' ? 'قيمة الاستبدال' : 'Perk Value')
                        : offerType === 'fixed'
                        ? (lang === 'ar' ? 'قيمة الخصم (ج.م)' : 'Discount Amount (EGP)')
                        : (lang === 'ar' ? 'نسبة الخصم (٪)' : 'Discount Percentage (%)')}
                    </label>
                    <input
                      className="text-input"
                      type="number"
                      min="0"
                      disabled={offerType === 'free_drink'}
                      value={offerType === 'free_drink' ? '0' : offerValueNum}
                      onChange={(e) => setOfferValueNum(e.target.value)}
                    />
                  </div>
                </div>

                <div className="field-pair">
                  <div>
                    <label className="field-label">
                      {lang === 'ar' ? `الشريحة المستهدفة (${matchingAudience} عملاء)` : `Target Segment (${matchingAudience} patrons)`}
                    </label>
                    <select className="select-control full-width" value={offerSegmentKey} onChange={(e) => setOfferSegmentKey(e.target.value)}>
                      <option value="all">{lang === 'ar' ? 'جميع عملاء الكافيه' : 'All Cafe Patrons'}</option>
                      <option value="new">{lang === 'ar' ? '🌱 عملاء جدد (أول زيارة)' : '🌱 New Customers'}</option>
                      <option value="vip">{lang === 'ar' ? '💎 عملاء VIP ودائمون' : '💎 VIP & Loyal Regulars'}</option>
                      <option value="returning">{lang === 'ar' ? '🔄 عملاء عائدون' : '🔄 Returning Patrons'}</option>
                      <option value="at_risk">{lang === 'ar' ? '💤 عملاء غائبون (تنشيط)' : '💤 Dormant (At Risk)'}</option>
                      <option value="no_orders">{lang === 'ar' ? '✨ مسجلون بدون طلبات' : '✨ Registered (0 Orders)'}</option>
                    </select>
                  </div>

                  <div>
                    <label className="field-label">{lang === 'ar' ? 'سياسة منع تضارب الخصومات' : 'Anti-Stacking Policy'}</label>
                    <select className="select-control full-width" value={offerConflictPolicy} onChange={(e) => setOfferConflictPolicy(e.target.value)}>
                      <option value="best_offer">{lang === 'ar' ? '🌟 الأقوى فقط (Best Offer Wins)' : '🌟 Best Offer Wins (Recommended)'}</option>
                      <option value="exclude_existing">{lang === 'ar' ? '⛔ استثناء أصحاب الخصم النشط' : '⛔ Exclude Active Offer Holders'}</option>
                      <option value="override">{lang === 'ar' ? '🔄 استبدال الخصم القديم' : '🔄 Override Existing Offer'}</option>
                    </select>
                  </div>
                </div>

                <div className="field-pair">
                  <div>
                    <label className="field-label">{lang === 'ar' ? 'الحد الأدنى للطلب (ج.م)' : 'Min Order (EGP)'}</label>
                    <input className="text-input" type="number" min="0" value={offerMinOrder} onChange={(e) => setOfferMinOrder(e.target.value)} />
                  </div>
                  <div>
                    <label className="field-label">{lang === 'ar' ? 'سقف الخصم الأقصى (0 = مفتوح)' : 'Max Discount Cap (0 = none)'}</label>
                    <input className="text-input" type="number" min="0" value={offerMaxCap} onChange={(e) => setOfferMaxCap(e.target.value)} />
                  </div>
                </div>

                <div className="field-pair">
                  <div>
                    <label className="field-label">{lang === 'ar' ? 'الحد الأقصى لإجمالي الاستخدامات (فارغ = مفتوح)' : 'Total Redemptions Cap (blank = ∞)'}</label>
                    <input className="text-input" type="number" min="0" placeholder={lang === 'ar' ? 'غير محدود' : 'Unlimited'} value={offerMaxUses} onChange={(e) => setOfferMaxUses(e.target.value)} />
                  </div>
                  <div>
                    <label className="field-label">{lang === 'ar' ? 'مرات الاستخدام لكل عميل' : 'Uses Per Customer'}</label>
                    <input className="text-input" type="number" min="1" max="20" value={offerMaxPerUser} onChange={(e) => setOfferMaxPerUser(e.target.value)} />
                  </div>
                </div>

                <div className="field-pair">
                  <div>
                    <label className="field-label">{lang === 'ar' ? 'تاريخ الانتهاء' : 'Expiry Date'}</label>
                    <input className="date-input full-width" type="date" disabled={offerNoExpiry} value={offerValidUntil} onChange={(e) => setOfferValidUntil(e.target.value)} />
                    <label className="inline-check-label">
                      <input type="checkbox" checked={offerNoExpiry} onChange={(e) => setOfferNoExpiry(e.target.checked)} />
                      <span>{lang === 'ar' ? 'بدون تاريخ انتهاء (مفتوح)' : 'No expiration date'}</span>
                    </label>
                  </div>
                  <div>
                    <label className="field-label">{lang === 'ar' ? 'حالة النشر' : 'Publish Status'}</label>
                    <select className="select-control full-width" value={offerStatus} onChange={(e) => setOfferStatus(e.target.value)}>
                      <option value="active">{lang === 'ar' ? '🟢 نشط فوراً' : '🟢 Active Immediately'}</option>
                      <option value="draft">{lang === 'ar' ? '📝 حفظ كمسودة' : '📝 Save as Draft'}</option>
                      <option value="paused">{lang === 'ar' ? '⏸️ موقوف مؤقتاً' : '⏸️ Paused'}</option>
                    </select>
                  </div>
                </div>

                <label className="inline-check-label crm-sync-check">
                  <input type="checkbox" checked={applyOfferToCrm} onChange={(e) => setApplyOfferToCrm(e.target.checked)} />
                  <span>
                    🛡️ {lang === 'ar'
                      ? `تطبيق العرض فوراً على الشريحة في سجل العملاء (${matchingAudience} عملاء) مع تفعيل محرك منع التضارب`
                      : `Push immediately to ${matchingAudience} CRM patrons with Anti-Stacking protection`}
                  </span>
                </label>
              </div>

              {/* Right Column: Live Mobile Coupon Preview */}
              <div className="offer-live-preview-col">
                <span className="preview-col-label">📱 {lang === 'ar' ? 'معاينة الكوبون في تطبيق العميل' : 'Customer App Coupon Preview'}</span>
                <div className="offer-preview-card">
                  <div className="offer-preview-top">
                    <span className="cafe-mini-badge">☕ {cafeName}</span>
                    <span className="offer-preview-val">{previewDiscountText}</span>
                  </div>
                  <h4>{offerTitle || (lang === 'ar' ? 'عنوان العرض سيظهر هنا' : 'Your offer title appears here')}</h4>
                  <p>{offerDetail || (lang === 'ar' ? 'وصف العرض وشروطه تظهر بوضوح للعميل قبل الطلب.' : 'Offer terms and benefit description appear clearly here.')}</p>
                  <div className="offer-preview-dashed" />
                  <div className="offer-preview-bottom">
                    <div>
                      <small>{lang === 'ar' ? 'كود الخصم' : 'PROMO CODE'}</small>
                      <strong>{offerCode || 'PROMO'}</strong>
                    </div>
                    <span className="preview-apply-pill">{lang === 'ar' ? 'تطبيق تلقائي ✓' : 'Auto-Apply ✓'}</span>
                  </div>
                </div>

                <div className="offer-margin-guard-box">
                  <strong>🛡️ {lang === 'ar' ? 'حماية هامش الربح' : 'Margin Guard Summary'}</strong>
                  <ul>
                    <li>
                      {Number(offerMinOrder) > 0
                        ? (lang === 'ar' ? `الطلب يبدأ من ${offerMinOrder} ج.م لتأمين ربحية السلة` : `Cart minimum ${offerMinOrder} EGP secures basket margin`)
                        : (lang === 'ar' ? 'بدون حد أدنى — مثالي للولاء والجذب السريع' : 'No cart minimum — ideal for instant acquisition')}
                    </li>
                    <li>
                      {Number(offerMaxCap) > 0
                        ? (lang === 'ar' ? `سقف خصم أقصى ${offerMaxCap} ج.م للطلبات الكبيرة` : `Discount capped at ${offerMaxCap} EGP on large tickets`)
                        : (lang === 'ar' ? 'بدون سقف خصم مالي' : 'No upper discount cap')}
                    </li>
                    <li>
                      {lang === 'ar' ? 'لن يجمع العميل هذا العرض مع أي خصم آخر في نفس الطلب' : 'Never stacks with any other promo on the same checkout'}
                    </li>
                  </ul>
                </div>

                <div className="modal-actions">
                  <button className="button button-secondary" onClick={close}>{lang === 'ar' ? 'إلغاء' : 'Cancel'}</button>
                  <button className="button button-primary" onClick={save}>
                    {editingOffer.id ? (lang === 'ar' ? 'حفظ التعديلات ✓' : 'Save Changes ✓') : (lang === 'ar' ? 'اعتماد وحفظ العرض 🚀' : 'Save & Launch Offer 🚀')}
                  </button>
                </div>
              </div>
            </div>
          );
        })()}

        {/* 10.6. Offer Checkout & Anti-Stacking Simulator Modal */}
        {modal.type === 'offer_preview' && (() => {
          const simOffer = editingOffer;
          const subtotal = Math.max(0, Number(simSubtotal) || 0);
          const minOrder = Number(simOffer.minOrder) || 0;
          const maxCap = Number(simOffer.maxCap) || 0;
          const meetsMin = subtotal >= minOrder;

          let thisOfferDiscount = 0;
          if (meetsMin) {
            if (simOffer.offerType === 'free_drink') {
              thisOfferDiscount = Math.min(subtotal, 75);
            } else if (simOffer.offerType === 'fixed') {
              thisOfferDiscount = Math.min(subtotal, Number(simOffer.valueNum) || 0);
            } else {
              const rawPct = Math.round((subtotal * (Number(simOffer.valueNum) || 0)) / 100);
              thisOfferDiscount = maxCap > 0 ? Math.min(rawPct, maxCap) : rawPct;
            }
          }

          const otherPct = Number(simOtherValue) || 0;
          const otherDiscount = simHasOtherOffer ? Math.round((subtotal * otherPct) / 100) : 0;

          let finalDiscount = thisOfferDiscount;
          let decisionMsg = lang === 'ar' ? 'تم تطبيق هذا العرض بنجاح على السلة.' : 'This offer was applied cleanly to the cart.';

          if (simHasOtherOffer && otherDiscount > 0) {
            if (simOffer.conflictPolicy === 'exclude_existing') {
              finalDiscount = otherDiscount;
              decisionMsg = lang === 'ar'
                ? `⛔ سياسة حماية الميزانية: العميل لديه بالفعل خصم (${otherDiscount} ج.م)، لذا تم حجب تفعيل الكوبون الجديد.`
                : `⛔ Budget Shield: Patron already holds a ${otherDiscount} EGP offer, so new promo is excluded.`;
            } else if (simOffer.conflictPolicy === 'override') {
              finalDiscount = thisOfferDiscount;
              decisionMsg = lang === 'ar'
                ? `🔄 سياسة الاستبدال: تم استبدال الخصم القديم وتطبيق العرض الجديد فقط (${thisOfferDiscount} ج.م) دون جمعهما.`
                : `🔄 Override Policy: Replaced old offer and applied only new discount (${thisOfferDiscount} EGP) without stacking.`;
            } else {
              if (thisOfferDiscount >= otherDiscount) {
                finalDiscount = thisOfferDiscount;
                decisionMsg = lang === 'ar'
                  ? `🌟 سياسة الأقوى فقط: عرضك (${thisOfferDiscount} ج.م) أقوى من العرض الآخر (${otherDiscount} ج.م)، فحصل العميل على ${thisOfferDiscount} ج.م فقط (تم منع خصم ${thisOfferDiscount + otherDiscount} ج.م!).`
                  : `🌟 Best Offer Wins: This offer (${thisOfferDiscount} EGP) beats existing (${otherDiscount} EGP). Applied ${thisOfferDiscount} EGP only — blocked ${thisOfferDiscount + otherDiscount} EGP stacking!`;
              } else {
                finalDiscount = otherDiscount;
                decisionMsg = lang === 'ar'
                  ? `🌟 سياسة الأقوى فقط: خصم العميل الحالي (${otherDiscount} ج.م) أعلى من هذا العرض (${thisOfferDiscount} ج.م)، فاحتفظ بالأقوى دون جمع.`
                  : `🌟 Best Offer Wins: Patron's existing discount (${otherDiscount} EGP) is higher than ${thisOfferDiscount} EGP, keeping ${otherDiscount} EGP without stacking.`;
              }
            }
          }

          const finalTotal = Math.max(0, subtotal - finalDiscount);

          return (
            <div className="offer-simulator-wrap">
              <div className="offer-preview-card">
                <div className="offer-preview-top">
                  <span className="cafe-mini-badge">☕ {cafeName}</span>
                  <span className="offer-preview-val">{lang === 'ar' ? simOffer.valueLabel : (simOffer.valueLabelEn || simOffer.valueLabel)}</span>
                </div>
                <h4>{lang === 'ar' ? simOffer.title : (simOffer.titleEn || simOffer.title)}</h4>
                <p>{lang === 'ar' ? simOffer.detail : (simOffer.detailEn || simOffer.detail)}</p>
                <div className="offer-preview-dashed" />
                <div className="offer-preview-bottom">
                  <div>
                    <small>{lang === 'ar' ? 'الكود' : 'CODE'}</small>
                    <strong>{simOffer.code || 'PROMO'}</strong>
                  </div>
                  <span className="preview-apply-pill">
                    {minOrder > 0 ? (lang === 'ar' ? `حد أدنى ${minOrder} ج.م` : `Min ${minOrder} EGP`) : (lang === 'ar' ? 'بدون حد أدنى' : 'No Min')}
                  </span>
                </div>
              </div>

              <div className="offer-simulator-box">
                <strong>🧪 {lang === 'ar' ? 'محاكاة الفاتورة ومحرك منع تضارب الخصومات' : 'Live Checkout & Anti-Stacking Simulator'}</strong>
                <div className="field-pair">
                  <div>
                    <label className="field-label">{lang === 'ar' ? 'قيمة سلة العميل (ج.م)' : 'Sample Cart Subtotal (EGP)'}</label>
                    <input className="text-input" type="number" min="0" value={simSubtotal} onChange={(e) => setSimSubtotal(e.target.value)} />
                  </div>
                  <div>
                    <label className="field-label">{lang === 'ar' ? 'خصم حالي افتراضي عند العميل (٪)' : 'Simulated Existing Patron Discount (%)'}</label>
                    <div className="sim-other-row">
                      <input type="checkbox" checked={simHasOtherOffer} onChange={(e) => setSimHasOtherOffer(e.target.checked)} />
                      <input className="text-input" type="number" min="0" max="50" disabled={!simHasOtherOffer} value={simOtherValue} onChange={(e) => setSimOtherValue(e.target.value)} />
                    </div>
                  </div>
                </div>

                {!meetsMin && (
                  <div className="sim-alert-warn">
                    ⚠️ {lang === 'ar'
                      ? `قيمة الطلب (${subtotal} ج.م) أقل من الحد الأدنى المطلوب (${minOrder} ج.م) لتفعيل العرض.`
                      : `Cart subtotal (${subtotal} EGP) is below minimum spend (${minOrder} EGP).`}
                  </div>
                )}

                <div className="sim-receipt-grid">
                  <div><span>{lang === 'ar' ? 'إجمالي الطلب قبل الخصم' : 'Subtotal'}</span><b>{subtotal} {t('currency')}</b></div>
                  <div><span>{lang === 'ar' ? 'خصم الكوبون المحسوب' : 'Offer Value'}</span><b>{thisOfferDiscount} {t('currency')}</b></div>
                  <div><span>{lang === 'ar' ? 'الخصم المعتمد بعد الحماية' : 'Final Applied Discount'}</span><b className="text-success">− {finalDiscount} {t('currency')}</b></div>
                  <div className="sim-final-row"><span>{lang === 'ar' ? 'صافي الفاتورة للعميل' : 'Customer Pays'}</span><strong>{finalTotal} {t('currency')}</strong></div>
                </div>

                <div className="sim-decision-pill">
                  🛡️ {decisionMsg}
                </div>
              </div>

              <div className="modal-actions">
                <button className="button button-secondary" onClick={() => setModal({ type: 'offer', offer: simOffer })}>
                  ✎ {lang === 'ar' ? 'تعديل قواعد العرض' : 'Edit Offer Rules'}
                </button>
                <button className="button button-primary" onClick={close}>
                  {lang === 'ar' ? 'إغلاق المعاينة' : 'Close Preview'}
                </button>
              </div>
            </div>
          );
        })()}

        {/* 10.7. Create / Edit Loyalty Program Modal */}
        {modal.type === 'loyalty' && (() => {
          const reqN = Math.max(2, Math.min(30, Number(loyRequiredOrders) || 6));
          const previewReward =
            loyRewardType === 'free_item'
              ? (lang === 'ar' ? 'مشروب / صنف مجاني ☕' : 'Free Item ☕')
              : loyRewardType === 'free_order'
              ? (lang === 'ar' ? 'طلب مجاني 100% 🎁' : '100% Free Order 🎁')
              : loyRewardType === 'fixed'
              ? (lang === 'ar' ? `خصم ${loyRewardValue || 0} ج.م` : `${loyRewardValue || 0} EGP OFF`)
              : (lang === 'ar' ? `خصم ${loyRewardValue || 0}٪` : `${loyRewardValue || 0}% OFF`);

          const uniqueCategories = Array.from(new Set(products.map((p) => p.category).filter(Boolean)));

          return (
            <div className="offer-form-layout">
              <div className="offer-form-fields">
                <div className="field-pair">
                  <div>
                    <label className="field-label">{lang === 'ar' ? 'اسم برنامج الولاء (عربي)' : 'Program Title (Arabic)'} <b className="required-mark">*</b></label>
                    <input
                      className="text-input"
                      value={loyTitle}
                      onChange={(e) => setLoyTitle(e.target.value)}
                      placeholder={lang === 'ar' ? 'مثال: كارت الأكواب — كل ٦ طلبات السابع مجاني' : 'e.g. كارت الأكواب'}
                    />
                  </div>
                  <div>
                    <label className="field-label">{lang === 'ar' ? 'اسم البرنامج (إنجليزي)' : 'Program Title (English)'}</label>
                    <input
                      className="text-input"
                      value={loyTitleEn}
                      onChange={(e) => setLoyTitleEn(e.target.value)}
                      placeholder="e.g. Every 6 Orders, 7th Free"
                    />
                  </div>
                </div>

                <div>
                  <label className="field-label">{lang === 'ar' ? 'وصف البرنامج وشروطه للعميل' : 'Customer Description'}</label>
                  <input
                    className="text-input"
                    value={loyDesc}
                    onChange={(e) => setLoyDesc(e.target.value)}
                    placeholder={lang === 'ar' ? 'اشرح كيف يكمل العميل الدورة ويستبدل مكافأته...' : 'Explain cycle progression and reward redemption...'}
                  />
                </div>

                <div>
                  <label className="field-label">{lang === 'ar' ? 'عدد الطلبات المكتملة في الدورة (N)' : 'Completed Orders Required Per Cycle (N)'}</label>
                  <div className="cycle-presets-row">
                    {[4, 5, 6, 8, 10, 12].map((num) => (
                      <button
                        key={num}
                        type="button"
                        className={`cycle-preset-chip ${Number(loyRequiredOrders) === num ? 'active' : ''}`}
                        onClick={() => setLoyRequiredOrders(String(num))}
                      >
                        {num} {lang === 'ar' ? 'طلبات' : 'orders'}
                      </button>
                    ))}
                    <input
                      className="text-input"
                      style={{ width: '84px' }}
                      type="number"
                      min="2"
                      max="30"
                      value={loyRequiredOrders}
                      onChange={(e) => setLoyRequiredOrders(e.target.value)}
                    />
                  </div>
                  <small className="field-hint">
                    {lang === 'ar'
                      ? `تُفتح المكافأة عند إتمام الطلب #${reqN} وتُستبدل في الطلب #${reqN + 1}. الموصى به للربحية: 6 إلى 8 طلبات.`
                      : `Reward unlocks at Order #${reqN}, redeems on Order #${reqN + 1}. Recommended: 6–8 orders.`}
                  </small>
                </div>

                <div className="field-pair">
                  <div>
                    <label className="field-label">{lang === 'ar' ? 'نوع المكافأة (Spec 2.4)' : 'Reward Type'}</label>
                    <select className="select-control full-width" value={loyRewardType} onChange={(e) => setLoyRewardType(e.target.value)}>
                      <option value="free_item">{lang === 'ar' ? '☕ صنف / مشروب مجاني بالكامل' : '☕ Free Menu Item'}</option>
                      <option value="percentage">{lang === 'ar' ? '％ خصم نسبة مئوية' : '％ Percentage Discount'}</option>
                      <option value="fixed">{lang === 'ar' ? '💵 خصم مبلغ ثابت (ج.م)' : '💵 Fixed Amount (EGP)'}</option>
                      <option value="free_order">{lang === 'ar' ? '🎁 طلب مجاني 100%' : '🎁 100% Free Order'}</option>
                    </select>
                    <small className="field-hint">
                      {lang === 'ar'
                        ? 'الأكثر أماناً: صنف مجاني محدد أو نسبة خصم. تجنب "طلب مجاني 100%" لأنه يشمل كامل الفاتورة.'
                        : 'Safest: Free specific item or % discount. Avoid 100% free entire order.'}
                    </small>
                  </div>

                  <div>
                    <label className="field-label">
                      {loyRewardType === 'free_item' || loyRewardType === 'free_order'
                        ? (lang === 'ar' ? 'قيمة المكافأة' : 'Reward Valuation')
                        : loyRewardType === 'fixed'
                        ? (lang === 'ar' ? 'قيمة الخصم (ج.م)' : 'Fixed Value (EGP)')
                        : (lang === 'ar' ? 'نسبة الخصم (٪)' : 'Discount Percentage (%)')}
                    </label>
                    <input
                      className="text-input"
                      type="number"
                      min="1"
                      disabled={loyRewardType === 'free_item' || loyRewardType === 'free_order'}
                      value={loyRewardType === 'free_item' || loyRewardType === 'free_order' ? '' : loyRewardValue}
                      placeholder={loyRewardType === 'free_item' ? (lang === 'ar' ? 'سعر الصنف المؤهل' : 'Eligible item price') : '100%'}
                      onChange={(e) => setLoyRewardValue(e.target.value)}
                    />
                  </div>
                </div>

                <div className="field-pair">
                  <div>
                    <label className="field-label">{lang === 'ar' ? 'نطاق المكافأة' : 'Reward Scope'}</label>
                    <select className="select-control full-width" value={loyScope} onChange={(e) => setLoyScope(e.target.value)}>
                      <option value="entireMenu">{lang === 'ar' ? '📋 كل أصناف المنيو' : '📋 Entire Menu'}</option>
                      <option value="specificCategory">{lang === 'ar' ? '📂 قسم محدد من المنيو' : '📂 Specific Category'}</option>
                      <option value="specificProduct">{lang === 'ar' ? '☕ صنف محدد' : '☕ Specific Product'}</option>
                    </select>
                    <small className="field-hint">
                      {lang === 'ar'
                        ? 'اختر "صنف محدد" أو "قسم محدد" لحماية الأصناف عالية التكلفة من الاستبدال المجاني.'
                        : 'Prefer specific product/category to protect high-cost items.'}
                    </small>
                  </div>

                  {loyScope === 'specificCategory' ? (
                    <div>
                      <label className="field-label">{lang === 'ar' ? 'اختر القسم' : 'Select Category'}</label>
                      <select className="select-control full-width" value={loyTargetCategory} onChange={(e) => setLoyTargetCategory(e.target.value)}>
                        {uniqueCategories.map((cat) => (
                          <option key={cat} value={cat}>{cat}</option>
                        ))}
                      </select>
                    </div>
                  ) : loyScope === 'specificProduct' ? (
                    <div>
                      <label className="field-label">{lang === 'ar' ? 'اختر الصنف' : 'Select Product'}</label>
                      <select className="select-control full-width" value={loyTargetProduct} onChange={(e) => setLoyTargetProduct(e.target.value)}>
                        {products.map((p) => (
                          <option key={p.name} value={p.name}>{lang === 'ar' ? p.name : (p.nameEn || p.name)}</option>
                        ))}
                      </select>
                    </div>
                  ) : (
                    <div>
                      <label className="field-label">{lang === 'ar' ? 'الحد الأدنى للطلب ليُحتسب' : 'Min Eligible Order (EGP)'}</label>
                      <input className="text-input" type="number" min="0" value={loyMinSpend} onChange={(e) => setLoyMinSpend(e.target.value)} />
                    </div>
                  )}
                </div>

                <div className="field-pair">
                  {loyScope !== 'entireMenu' && (
                    <div>
                      <label className="field-label">{lang === 'ar' ? 'الحد الأدنى للطلب ليُحتسب (ج.م)' : 'Min Order Spend (EGP)'}</label>
                      <input className="text-input" type="number" min="0" value={loyMinSpend} onChange={(e) => setLoyMinSpend(e.target.value)} />
                      <small className="field-hint">
                        {lang === 'ar'
                          ? 'يمنع احتساب الطلبات الصغيرة جداً في الدورة (الموصى به: 45–65 ج.م).'
                          : 'Prevents tiny orders from earning stamps (recommended: 45–65 EGP).'}
                      </small>
                    </div>
                  )}
                  <div>
                    <label className="field-label">{lang === 'ar' ? 'سقف قيمة المكافأة (ج.م، 0 = مفتوح)' : 'Max Reward Ceiling (EGP)'}</label>
                    <input className="text-input" type="number" min="0" value={loyMaxCap} onChange={(e) => setLoyMaxCap(e.target.value)} />
                    <small className="field-hint">
                      {lang === 'ar'
                        ? 'أقصى مبلغ تتحمله المكافأة (مثلاً 95 ج.م). لا تتركه 0 مع المشروب المجاني.'
                        : 'Max EGP covered by reward (e.g. 95 EGP). Avoid leaving 0 for free items.'}
                    </small>
                  </div>
                  <div>
                    <label className="field-label">{lang === 'ar' ? 'حالة البرنامج' : 'Program Status'}</label>
                    <select className="select-control full-width" value={loyStatus} onChange={(e) => setLoyStatus(e.target.value)}>
                      <option value="active">{lang === 'ar' ? '🟢 نشط ويحسب الطلبات' : '🟢 Active'}</option>
                      <option value="paused">{lang === 'ar' ? '❄️ مجمد مؤقتاً (حفظ الرصيد المفتوح)' : '❄️ Frozen / Paused'}</option>
                    </select>
                  </div>
                </div>

                {(reqN <= 3 || Number(loyMinSpend || 0) < 30 || ((loyRewardType === 'free_item' || loyRewardType === 'free_order') && Number(loyMaxCap || 0) === 0)) && (
                  <div style={{ padding: '10px 12px', borderRadius: 10, background: '#fffbeb', border: '1px solid #f59e0b', color: '#92400e', fontSize: 12 }}>
                    ⚠️ <strong>{lang === 'ar' ? 'تنبيه حماية أرباح الكافيه:' : 'Profit Guardrail Warning:'}</strong>{' '}
                    {reqN <= 3 ? (lang === 'ar' ? 'دورة قصيرة جداً (3 طلبات أو أقل) قد تسبب خسارة. ' : 'Cycle <= 3 orders is very short. ') : ''}
                    {Number(loyMinSpend || 0) < 30 ? (lang === 'ar' ? 'الحد الأدنى للطلب أقل من 30 ج.م يسمح بكسب أختام بطلبات رخيصة. ' : 'Min spend < 30 EGP risks stamp farming. ') : ''}
                    {(loyRewardType === 'free_item' || loyRewardType === 'free_order') && Number(loyMaxCap || 0) === 0
                      ? (lang === 'ar' ? 'المكافأة المجانية بدون سقف قيمة (0) قد تغطي أغلى صنف أو فاتورة.' : 'Uncapped free reward (0) exposes high-ticket items.')
                      : ''}
                  </div>
                )}

                <label className="inline-check-label crm-sync-check">
                  <input type="checkbox" checked={loyIsPrimary} onChange={(e) => setLoyIsPrimary(e.target.checked)} />
                  <span>
                    ⭐ {lang === 'ar'
                      ? `تعيين ككارت الولاء الأساسي الظاهر في بطاقة ${cafeName} بتطبيق العميل`
                      : `Display as the primary loyalty card on ${cafeName}'s mobile app page`}
                  </span>
                </label>
              </div>

              {/* Right Column: Live Customer App Loyalty Card Preview */}
              <div className="offer-live-preview-col">
                <span className="preview-col-label">📱 {lang === 'ar' ? 'معاينة ما يراه العميل في التطبيق' : 'Customer App Card Preview'}</span>
                <div className="offer-preview-card">
                  <div className="offer-preview-top">
                    <span className="cafe-mini-badge">☕ {cafeName}</span>
                    <span className="offer-preview-val">{previewReward}</span>
                  </div>
                  <h4>{loyTitle || (lang === 'ar' ? `كل ${reqN} طلبات، مكافأة خاصة` : `Every ${reqN} Orders Reward`)}</h4>
                  <p>{loyDesc || (lang === 'ar' ? `أكمل ${reqN} طلبات واحصل على مكافأتك في الطلب #${reqN + 1}` : `Complete ${reqN} orders to unlock your perk on Order #${reqN + 1}`)}</p>

                  <div className="modal-stamp-grid" style={{ gridTemplateColumns: `repeat(${Math.min(6, reqN)}, 1fr)` }}>
                    {Array.from({ length: Math.min(12, reqN) }, (_, i) => (
                      <span key={i} className={i < Math.max(1, reqN - 2) ? 'done' : ''}>
                        {i < Math.max(1, reqN - 2) ? '✓' : i + 1}
                      </span>
                    ))}
                  </div>

                  <div className="offer-preview-dashed" />
                  <div className="offer-preview-bottom">
                    <div>
                      <small>{lang === 'ar' ? 'طول الدورة' : 'CYCLE LENGTH'}</small>
                      <strong>{reqN} {lang === 'ar' ? 'طلبات مكتملة' : 'Completed Orders'}</strong>
                    </div>
                    <span className="preview-apply-pill">
                      {Number(loyMinSpend) > 0 ? (lang === 'ar' ? `حد أدنى ${loyMinSpend} ج.م` : `Min ${loyMinSpend} EGP`) : (lang === 'ar' ? 'أي قيمة طلب' : 'Any spend')}
                    </span>
                  </div>
                </div>

                <div className="offer-margin-guard-box" style={{ background: '#f0fdf4', borderColor: '#86efac' }}>
                  <strong style={{ color: '#166534' }}>📊 {lang === 'ar' ? 'ملخص اقتصاديات الدورة (لحماية ربحك)' : 'Cycle Economics Summary'}</strong>
                  <ul>
                    <li>
                      {lang === 'ar'
                        ? `أقل إنفاق للعميل لإكمال الدورة: ${(reqN * Number(loyMinSpend || 0)).toLocaleString('ar-EG')} ج.م`
                        : `Min cycle spend: ${reqN * Number(loyMinSpend || 0)} EGP`}
                    </li>
                    <li>
                      {lang === 'ar'
                        ? `أقصى تكلفة للمكافأة: ${Number(loyMaxCap) > 0 ? `${loyMaxCap} ج.م` : 'مفتوحة (يفضل تحديد سقف)'}`
                        : `Max reward cap: ${Number(loyMaxCap) > 0 ? `${loyMaxCap} EGP` : 'Uncapped'}`}
                    </li>
                    {Number(loyMinSpend || 0) > 0 && Number(loyMaxCap || 0) > 0 && (
                      <li>
                        {lang === 'ar'
                          ? `نسبة الخصم الفعلية التقريبية على الدورة: ~${Math.round((Number(loyMaxCap) / (reqN * Number(loyMinSpend) + Number(loyMaxCap))) * 100)}%`
                          : `Effective cycle discount: ~${Math.round((Number(loyMaxCap) / (reqN * Number(loyMinSpend) + Number(loyMaxCap))) * 100)}%`}
                      </li>
                    )}
                  </ul>
                </div>

                <div className="offer-margin-guard-box">
                  <strong>⚖️ {lang === 'ar' ? 'ضوابط المحرك' : 'Engine Safeguards'}</strong>
                  <ul>
                    <li>{lang === 'ar' ? `يعمل بشكل مستقل داخل ${cafeName} فقط` : `Strictly isolated to ${cafeName}`}</li>
                    <li>{lang === 'ar' ? `الطلب #${reqN + 1} المستبدَل لا يُحتسب في الدورة التالية` : `Order #${reqN + 1} redemption does not seed Cycle 2`}</li>
                    <li>{lang === 'ar' ? 'لا يمكن دمج المكافأة مع أي كود خصم ترويجي (عرض واحد فقط)' : 'Single offer per order (never stacks with promos)'}</li>
                  </ul>
                </div>

                <div className="modal-actions">
                  <button className="button button-secondary" onClick={close}>{lang === 'ar' ? 'إلغاء' : 'Cancel'}</button>
                  <button className="button button-primary" onClick={save}>
                    {editingProg.id ? (lang === 'ar' ? 'حفظ التعديلات ✓' : 'Save Changes ✓') : (lang === 'ar' ? 'اعتماد برنامج الولاء 🚀' : 'Create Program 🚀')}
                  </button>
                </div>
              </div>
            </div>
          );
        })()}

        {/* 10.8. Loyalty Customer Preview & Cycle + Rule Q11 Simulator Modal */}
        {modal.type === 'loyalty_preview' && (() => {
          const prog = editingProg;
          const n = Math.max(2, Number(prog.requiredOrders) || 6);
          const count = Math.min(n, simLoyOrderCount);
          const unlocked = count >= n;
          const rewardLabel =
            prog.rewardType === 'free_item'
              ? (lang === 'ar' ? 'مشروب / صنف مجاني ☕' : 'Free Item ☕')
              : prog.rewardType === 'free_order'
              ? (lang === 'ar' ? 'طلب مجاني 100% 🎁' : 'Free Order 🎁')
              : prog.rewardType === 'fixed'
              ? (lang === 'ar' ? `خصم ${prog.rewardValue} ج.م` : `${prog.rewardValue} EGP OFF`)
              : (lang === 'ar' ? `خصم ${prog.rewardValue}٪` : `${prog.rewardValue}% OFF`);

          return (
            <div className="offer-simulator-wrap">
              <div className="offer-preview-card">
                <div className="offer-preview-top">
                  <span className="cafe-mini-badge">☕ {cafeName}</span>
                  <span className="offer-preview-val">{rewardLabel}</span>
                </div>
                <h4>{lang === 'ar' ? prog.title : (prog.titleEn || prog.title)}</h4>
                <p>{lang === 'ar' ? prog.description : (prog.descriptionEn || prog.description)}</p>
                <div className="modal-stamp-grid" style={{ gridTemplateColumns: `repeat(${Math.min(6, n)}, 1fr)` }}>
                  {Array.from({ length: n }, (_, i) => (
                    <span key={i} className={i < count ? 'done' : ''}>
                      {i < count ? '✓' : i + 1}
                    </span>
                  ))}
                </div>
                <div className="offer-preview-dashed" />
                <div className="offer-preview-bottom">
                  <div>
                    <small>{lang === 'ar' ? 'تقدم الدورة الحالية' : 'CYCLE PROGRESS'}</small>
                    <strong>{count} / {n} {unlocked ? (lang === 'ar' ? '— مكافأة متاحة!' : '— UNLOCKED!') : ''}</strong>
                  </div>
                  <span className="preview-apply-pill">
                    {unlocked ? (lang === 'ar' ? 'available للاستبدال ✓' : 'Status: available ✓') : (lang === 'ar' ? 'قيد التجميع' : 'Collecting')}
                  </span>
                </div>
              </div>

              <div className="offer-simulator-box">
                <strong>🧪 {lang === 'ar' ? 'محاكاة قواعد الدورة والطلب N+1 ومنع التراكم (Rule Q11)' : 'Cycle Progression & Rule Q11 Checkout Simulator'}</strong>

                <div className="loyalty-sim-controls" style={{ marginTop: 0 }}>
                  <button
                    type="button"
                    className="loy-sim-btn primary"
                    disabled={unlocked}
                    onClick={() => setSimLoyOrderCount((v) => Math.min(n, v + 1))}
                  >
                    ＋ {lang === 'ar' ? 'اكتمال طلب جديد' : 'Complete Order'}
                  </button>
                  <button
                    type="button"
                    className="loy-sim-btn redeem"
                    disabled={!unlocked}
                    onClick={() => {
                      setSimLoyOrderCount(0);
                      notify(lang === 'ar' ? `تم استبدال المكافأة في الطلب #${n + 1} وتصفير الدورة إلى 0/${n}` : `Redeemed on Order #${n + 1} & reset to 0/${n}`);
                    }}
                  >
                    🎁 {lang === 'ar' ? `تطبيق في الطلب #${n + 1} وتصفير` : `Redeem Order #${n + 1} & Reset`}
                  </button>
                </div>

                <label className="inline-check-label">
                  <input type="checkbox" checked={simLoyStackWithPromo} onChange={(e) => setSimLoyStackWithPromo(e.target.checked)} />
                  <span>{lang === 'ar' ? 'محاولة دمج مكافأة الولاء مع كود خصم ترويجي (WELCOME15) في نفس السلة' : 'Attempt to combine this loyalty reward with promo code (WELCOME15)'}</span>
                </label>

                <div className={`geofence-verdict ${simLoyStackWithPromo ? 'hold' : 'pass'}`}>
                  {simLoyStackWithPromo
                    ? (lang === 'ar'
                        ? '⛔ قاعدة Q11 تمنع الدمج: يختار العميل عرضاً واحداً فقط في الطلب (إما مكافأة الولاء أو كود الخصم).'
                        : '⛔ Blocked by Rule Q11: Customer must select max 1 offer per order (either loyalty reward OR promo code).')
                    : (lang === 'ar'
                        ? `✅ صالح للاستبدال عند الطلب #${n + 1}: يتم قفل سجل reward_redemptions وتحويله إلى consumed عند الإتمام.`
                        : `✅ Valid for Order #${n + 1}: Locked transactionally and transitioned to consumed upon completion.`)}
                </div>
              </div>

              <div className="modal-actions">
                <button className="button button-secondary" onClick={() => setModal({ type: 'loyalty', program: prog })}>
                  ✎ {lang === 'ar' ? 'تعديل البرنامج' : 'Edit Program'}
                </button>
                <button className="button button-primary" onClick={close}>
                  {lang === 'ar' ? 'إغلاق المعاينة' : 'Close Preview'}
                </button>
              </div>
            </div>
          );
        })()}

        {/* 11. Staff Create / Edit + Granular RBAC Permissions Modal */}
        {modal.type === 'staff' && (() => {
          const togglePerm = (permKey) => {
            setEmpPerms((curr) =>
              curr.includes(permKey) ? curr.filter((k) => k !== permKey) : [...curr, permKey]
            );
          };

          const handleRoleChange = (nextRole) => {
            setEmpRoleKey(nextRole);
            const preset = ROLE_PRESETS[nextRole] || ROLE_PRESETS.custom;
            setEmpRoleLabel(preset.label.split(' (')[0]);
            if (nextRole !== 'custom') {
              setEmpPerms(preset.perms);
            }
          };

          return (
            <div className="offer-form-layout">
              <div className="offer-form-fields">
                <div className="field-pair">
                  <div>
                    <label className="field-label">{lang === 'ar' ? 'اسم الموظف (عربي)' : 'Employee Name (Arabic)'} <b className="required-mark">*</b></label>
                    <input
                      className="text-input"
                      value={empName}
                      onChange={(e) => setEmpName(e.target.value)}
                      placeholder={lang === 'ar' ? 'مثال: عمر شريف' : 'e.g. عمر شريف'}
                    />
                  </div>
                  <div>
                    <label className="field-label">{lang === 'ar' ? 'الاسم بالإنجليزية' : 'Name (English)'}</label>
                    <input
                      className="text-input"
                      value={empNameEn}
                      onChange={(e) => setEmpNameEn(e.target.value)}
                      placeholder="e.g. Omar Sherif"
                    />
                  </div>
                </div>

                <div className="field-pair">
                  <div>
                    <label className="field-label">{lang === 'ar' ? 'رقم الهاتف' : 'Phone Number'}</label>
                    <input
                      className="text-input"
                      value={empPhone}
                      onChange={(e) => setEmpPhone(e.target.value)}
                      placeholder="010 •••• 1234"
                    />
                  </div>
                  <div>
                    <label className="field-label">{lang === 'ar' ? 'البريد الإلكتروني (للدعوة والدخول)' : 'Email Address'}</label>
                    <input
                      className="text-input"
                      type="email"
                      value={empEmail}
                      onChange={(e) => setEmpEmail(e.target.value)}
                      placeholder="staff@alzaytoun.cafe"
                    />
                  </div>
                </div>

                <div className="field-pair">
                  <div>
                    <label className="field-label">{lang === 'ar' ? 'الدور الوظيفي (قالب الصلاحيات)' : 'Role Preset'}</label>
                    <select className="select-control full-width" value={empRoleKey} onChange={(e) => handleRoleChange(e.target.value)}>
                      <option value="cafe_manager">{lang === 'ar' ? 'مدير فرع (Manager)' : 'Branch Manager'}</option>
                      <option value="barista">{lang === 'ar' ? 'باريستا (Barista)' : 'Barista'}</option>
                      <option value="cashier">{lang === 'ar' ? 'كاشير (Cashier)' : 'Cashier'}</option>
                      <option value="custom">{lang === 'ar' ? 'دور مخصص' : 'Custom Role'}</option>
                    </select>
                  </div>
                  <div>
                    <label className="field-label">{lang === 'ar' ? 'المسمى الوظيفي الظاهر' : 'Display Title'}</label>
                    <input
                      className="text-input"
                      value={empRoleLabel}
                      onChange={(e) => setEmpRoleLabel(e.target.value)}
                      placeholder={lang === 'ar' ? 'مثال: باريستا أول' : 'e.g. Senior Barista'}
                    />
                  </div>
                </div>

                {!editingEmp.id ? (
                  <>
                    <div>
                      <label className="field-label">{lang === 'ar' ? 'طريقة تفعيل حساب الموظف' : 'Activation Method'}</label>
                      <select className="select-control full-width" value={empMode} onChange={(e) => setEmpMode(e.target.value)}>
                        <option value="invite">{lang === 'ar' ? '✉️ إرسال رابط دعوة (الموظف يحدد كلمة مروره)' : '✉️ Invite Link (Staff sets password)'}</option>
                        <option value="direct">{lang === 'ar' ? '🔑 تعيين كلمة مرور مباشرة الآن' : '🔑 Set Password Directly'}</option>
                      </select>
                    </div>
                    {empMode === 'direct' && (
                      <div>
                        <label className="field-label">{lang === 'ar' ? 'كلمة مرور الموظف (12 حرفاً على الأقل)' : 'Staff Password (min 12 chars)'} <b className="required-mark">*</b></label>
                        <input
                          className="text-input"
                          type="password"
                          minLength={12}
                          value={empPassword}
                          onChange={(e) => setEmpPassword(e.target.value)}
                          placeholder={lang === 'ar' ? '12 حرفاً على الأقل...' : 'At least 12 characters...'}
                        />
                      </div>
                    )}
                  </>
                ) : (
                  <div>
                    <label className="field-label">{lang === 'ar' ? 'حالة الحساب' : 'Account Status'}</label>
                    <select className="select-control full-width" value={empStatus} onChange={(e) => setEmpStatus(e.target.value)}>
                      <option value="active">{lang === 'ar' ? '🟢 نشط ومفعل' : '🟢 Active'}</option>
                      <option value="suspended">{lang === 'ar' ? '⏸️ موقوف مؤقتاً' : '⏸️ Suspended'}</option>
                    </select>
                  </div>
                )}
              </div>

              {/* Right Column: 8 Granular RBAC Permissions Matrix */}
              <div className="offer-live-preview-col">
                <div className="perm-matrix-head">
                  <span className="preview-col-label">🔐 {lang === 'ar' ? `الصلاحيات المسندة (${empPerms.length} / ${STAFF_PERMISSIONS.length})` : `Assigned Permissions (${empPerms.length}/${STAFF_PERMISSIONS.length})`}</span>
                  <button
                    type="button"
                    className="grant-discount-link"
                    onClick={() => setEmpPerms((ROLE_PRESETS[empRoleKey] || ROLE_PRESETS.barista).perms)}
                  >
                    ↻ {lang === 'ar' ? 'افتراضي الدور' : 'Reset to Role'}
                  </button>
                </div>

                <div className="staff-perm-matrix">
                  {STAFF_PERMISSIONS.map((perm) => {
                    const checked = empPerms.includes(perm.key);
                    return (
                      <label
                        key={perm.key}
                        className={`perm-toggle-row ${checked ? 'selected' : ''} ${perm.sensitive ? 'sensitive' : ''}`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => togglePerm(perm.key)}
                        />
                        <div>
                          <strong>
                            {perm.sensitive ? '🔒 ' : ''}{lang === 'ar' ? perm.label : perm.labelEn}
                          </strong>
                          <small>{lang === 'ar' ? perm.desc : perm.descEn}</small>
                        </div>
                      </label>
                    );
                  })}
                </div>

                {empPerms.includes('payroll') && (
                  <div className="sim-alert-warn">
                    ⚠️ {lang === 'ar'
                      ? 'تنبيه أمني: منحت هذا الموظف صلاحية الاطلاع على الرواتب (افتراضياً متاحة للمالك فقط).'
                      : 'Security Notice: Payroll visibility is restricted to Owner by default.'}
                  </div>
                )}

                <div className="modal-actions">
                  <button className="button button-secondary" onClick={close}>{lang === 'ar' ? 'إلغاء' : 'Cancel'}</button>
                  <button className="button button-primary" onClick={save}>
                    {editingEmp.id
                      ? (lang === 'ar' ? 'حفظ التعديلات والصلاحيات ✓' : 'Save Changes ✓')
                      : (lang === 'ar' ? 'إضافة الموظف للفرع ✓' : 'Add Employee ✓')}
                  </button>
                </div>
              </div>
            </div>
          );
        })()}

        {/* 11b. Staff Invitation Token Modal */}
        {modal.type === 'staff_invite_created' && modal.invite && (() => {
          const inviteUrl = `${typeof window !== 'undefined' ? window.location.origin : ''}/?invite=${encodeURIComponent(modal.invite.inviteToken)}`;
          return (
            <div style={{ display: 'grid', gap: 14 }}>
              <div style={{ padding: 14, borderRadius: 12, background: '#f0fdf4', border: '1px solid #86efac', color: '#14532d', fontSize: 13 }}>
                <strong>✉️ {lang === 'ar' ? `تم تجهيز دعوة ${modal.invite.name}` : `Invitation ready for ${modal.invite.name}`}</strong>
                <p style={{ margin: '6px 0 0' }}>
                  {lang === 'ar'
                    ? 'شارك رابط التفعيل أو الرمز مع الموظف ليقوم بتعيين كلمة المرور وتسجيل الدخول برقم هاتفه:'
                    : 'Share this activation link or token with your staff member so they can set their password:'}
                </p>
              </div>
              <div>
                <label className="field-label">{lang === 'ar' ? 'رابط التفعيل المباشر' : 'Activation Link'}</label>
                <input className="text-input" dir="ltr" readOnly value={inviteUrl} />
              </div>
              <div>
                <label className="field-label">{lang === 'ar' ? 'رمز الدعوة' : 'Invite Token'}</label>
                <input className="text-input" dir="ltr" readOnly value={modal.invite.inviteToken} />
              </div>
              <div className="modal-actions">
                <button
                  type="button"
                  className="button button-secondary"
                  onClick={() => {
                    navigator.clipboard?.writeText(inviteUrl);
                    notify(lang === 'ar' ? 'تم نسخ رابط الدعوة ✓' : 'Invite link copied ✓');
                  }}
                >
                  📋 {lang === 'ar' ? 'نسخ الرابط' : 'Copy Link'}
                </button>
                <button type="button" className="button button-primary" onClick={close}>
                  {lang === 'ar' ? 'تم' : 'Done'}
                </button>
              </div>
            </div>
          );
        })()}

        {/* 12. Staff Activity Audit Log Modal */}
        {modal.type === 'staff_activity' && (() => {
          const emp = editingEmp;
          const empPerms = emp.permissions || [];
          const logs = staffActivityLogs.length > 0 ? staffActivityLogs : (emp.activityLog || []);

          return (
            <div className="offer-simulator-wrap">
              <div className="customer-profile-header">
                <div className={`customer-avatar-xl ${emp.roleKey === 'cafe_manager' ? 'vip' : 'returning'}`}>
                  <span>{(lang === 'ar' ? emp.name : (emp.nameEn || emp.name))?.[0] || 'م'}</span>
                </div>
                <div className="customer-profile-names">
                  <div className="profile-name-row">
                    <h2>{lang === 'ar' ? emp.name : (emp.nameEn || emp.name)}</h2>
                    <span className={`status-pill ${emp.status === 'active' ? 'completed' : emp.status === 'invited' ? 'preparing' : 'rejected'}`}>
                      <i /> {emp.status === 'active' ? (lang === 'ar' ? 'نشط' : 'Active') : emp.status === 'invited' ? (lang === 'ar' ? 'مدعو' : 'Invited') : (lang === 'ar' ? 'موقوف' : 'Suspended')}
                    </span>
                  </div>
                  <div className="profile-contact-row">
                    <span>💼 {lang === 'ar' ? emp.roleLabel : (emp.roleLabelEn || emp.roleLabel)}</span>
                    <span>📞 {emp.maskedPhone || emp.phone}</span>
                    {emp.email && <span>✉️ {emp.email}</span>}
                  </div>
                </div>
              </div>

              <div className="offer-simulator-box">
                <strong>🔐 {lang === 'ar' ? 'الصلاحيات الفعالة حالياً:' : 'Currently Active Permissions:'}</strong>
                <div className="staff-perm-chips">
                  {empPerms.map((pk) => {
                    const def = STAFF_PERMISSIONS.find((d) => d.key === pk);
                    return (
                      <span key={pk} className={`staff-perm-chip ${def?.sensitive ? 'sensitive' : ''}`}>
                        {def?.sensitive ? '🔒 ' : ''}{lang === 'ar' ? (def?.label || pk) : (def?.labelEn || pk)}
                      </span>
                    );
                  })}
                </div>
              </div>

              <div className="offer-simulator-box">
                <strong>📋 {lang === 'ar' ? 'سجل النشاط والعمليات (بدون حضور/انصراف في V1):' : 'Operational Audit Trail (V1 Scope):'}</strong>
                <div className="staff-activity-timeline">
                  {staffActivityLoading ? (
                    <p style={{ margin: 0, fontSize: '11.5px', color: '#8a7a6c' }}>
                      {lang === 'ar' ? 'جاري تحميل سجل التدقيق من الخادم...' : 'Loading audit trail...'}
                    </p>
                  ) : logs.length > 0 ? logs.map((entry) => (
                    <div className="staff-activity-item" key={entry.id}>
                      <span className="activity-dot" />
                      <div>
                        <strong>{lang === 'ar' ? (entry.action || entry.resourceType) : (entry.actionEn || entry.action)}</strong>
                        <small>
                          {entry.createdAt
                            ? new Date(entry.createdAt).toLocaleString(lang === 'ar' ? 'ar-EG' : 'en-US', { dateStyle: 'short', timeStyle: 'short' })
                            : (lang === 'ar' ? entry.time : (entry.timeEn || entry.time))}
                        </small>
                      </div>
                    </div>
                  )) : (
                    <p style={{ margin: 0, fontSize: '11.5px', color: '#8a7a6c' }}>
                      {lang === 'ar' ? 'لا توجد حركات مسجلة حتى الآن.' : 'No recorded actions yet.'}
                    </p>
                  )}
                </div>
              </div>

              <div className="modal-actions">
                <button className="button button-secondary" onClick={() => setModal({ type: 'staff', employee: emp })}>
                  🔐 {lang === 'ar' ? 'تعديل البيانات والصلاحيات' : 'Edit Profile & Permissions'}
                </button>
                <button className="button button-primary" onClick={close}>
                  {lang === 'ar' ? 'إغلاق' : 'Close'}
                </button>
              </div>
            </div>
          );
        })()}
      </section>
    </div>
  );
}

export default Modal;
