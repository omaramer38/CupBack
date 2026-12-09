// ============================================================================
// PRODUCT SIZES, SHOTS, SUGAR & ADD-ONS DEFAULTS
// ============================================================================

export const DEFAULT_SIZES = [
  { id: 'single', name: 'سنجل (Single)', nameEn: 'Single Shot', price: 0, isDefault: true },
  { id: 'double', name: 'دابل (Double)', nameEn: 'Double Shot', price: 15, isDefault: false },
  { id: 'triple', name: 'تريبل (Triple)', nameEn: 'Triple Shot', price: 28, isDefault: false },
];

export const DEFAULT_SUGAR_OPTIONS = [
  { id: 's0', label: 'بدون سكر (0%)', labelEn: 'No Sugar (0%)', price: 0, isDefault: true },
  { id: 's1', label: 'سكر خفيف (1 ملعقة)', labelEn: 'Light Sweet (1 Spoon)', price: 0 },
  { id: 's2', label: 'سكر مظبوط (2 ملعقة)', labelEn: 'Medium Sweet (2 Spoons)', price: 0 },
  { id: 's3', label: 'زيادة (3 ملاعق)', labelEn: 'Extra Sweet (3 Spoons)', price: 0 },
  { id: 's_diet', label: 'سكر دايت ستيفيا', labelEn: 'Stevia Diet Sugar', price: 5 },
];

export const DEFAULT_MILK_OPTIONS = [
  { id: 'm_full', label: 'حليب كامل الدسم', labelEn: 'Full Cream Milk', price: 0, isDefault: true },
  { id: 'm_skim', label: 'حليب خالي الدسم', labelEn: 'Skimmed Milk', price: 0 },
  { id: 'm_oat', label: 'حليب شوفان نباتي (+15 ج.م)', labelEn: 'Oat Milk (+15 EGP)', price: 15 },
  { id: 'm_almond', label: 'حليب لوز عضوي (+20 ج.م)', labelEn: 'Almond Milk (+20 EGP)', price: 20 },
];

export const DEFAULT_EXTRAS_OPTIONS = [
  { id: 'ex_shot', label: 'شوت إسبريسو إضافي', labelEn: 'Extra Espresso Shot', price: 15 },
  { id: 'ex_vanilla', label: 'سيرب فانيليا فرنسي', labelEn: 'French Vanilla Syrup', price: 10 },
  { id: 'ex_caramel', label: 'صوص كراميل مملح', labelEn: 'Salted Caramel Drizzle', price: 10 },
  { id: 'ex_whipped', label: 'كريمة مخفوقة فاخرة', labelEn: 'Whipped Cream', price: 10 },
];

/**
 * Ensures a product object has valid variants and customization options
 */
export function normalizeProductOptions(product) {
  const basePriceVal = product.priceVal || parseInt(String(product.price).replace(/\D/g, ''), 10) || 75;

  return {
    ...product,
    priceVal: basePriceVal,
    // Sizes / Shots config
    hasSizes: product.hasSizes !== undefined ? product.hasSizes : true,
    sizes: product.sizes && product.sizes.length > 0 ? product.sizes : [
      { id: 'single', name: 'سنجل (Single)', nameEn: 'Single', price: basePriceVal, isDefault: true },
      { id: 'double', name: 'دابل (Double)', nameEn: 'Double', price: basePriceVal + 15, isDefault: false },
      { id: 'triple', name: 'تريبل (Triple)', nameEn: 'Triple', price: basePriceVal + 28, isDefault: false },
    ],
    // Sugar config
    hasSugarOptions: product.hasSugarOptions !== undefined ? product.hasSugarOptions : true,
    sugarOptions: product.sugarOptions || DEFAULT_SUGAR_OPTIONS,
    // Milk config
    hasMilkOptions: product.hasMilkOptions !== undefined ? product.hasMilkOptions : (product.category === 'قهوة ساخنة' || product.category === 'قهوة باردة'),
    milkOptions: product.milkOptions || DEFAULT_MILK_OPTIONS,
    // Extras config
    hasExtras: product.hasExtras !== undefined ? product.hasExtras : true,
    extras: product.extras || DEFAULT_EXTRAS_OPTIONS,
  };
}

/**
 * Calculates final total for a customized item
 */
export function calculateCustomItemPrice(product, selectedSizeId, selectedSugarId, selectedMilkId, selectedExtraIds = []) {
  const norm = normalizeProductOptions(product);

  let price = norm.priceVal;

  if (norm.hasSizes && norm.sizes && norm.sizes.length > 0) {
    const sizeObj = norm.sizes.find((s) => s.id === selectedSizeId) || norm.sizes[0];
    if (sizeObj && sizeObj.price !== undefined) {
      price = sizeObj.price;
    }
  }

  if (norm.hasSugarOptions && norm.sugarOptions) {
    const sugarObj = norm.sugarOptions.find((s) => s.id === selectedSugarId);
    if (sugarObj && sugarObj.price) price += sugarObj.price;
  }

  if (norm.hasMilkOptions && norm.milkOptions) {
    const milkObj = norm.milkOptions.find((m) => m.id === selectedMilkId);
    if (milkObj && milkObj.price) price += milkObj.price;
  }

  if (norm.hasExtras && norm.extras && selectedExtraIds.length > 0) {
    selectedExtraIds.forEach((exId) => {
      const extraObj = norm.extras.find((e) => e.id === exId);
      if (extraObj && extraObj.price) price += extraObj.price;
    });
  }

  return price;
}
