// ============================================================================
// COMPREHENSIVE & DIVERSE ARABIC & ENGLISH FONT REGISTRY
// ============================================================================

export function getFontFamilyCss(font) {
  if (!font || font === 'default') return 'inherit';
  const clean = String(font).trim().replace(/^['"]|['"]$/g, '');
  if (clean === 'Amiri' || clean === 'Aref Ruqaa' || clean === 'Playfair Display') {
    return `"${clean}", serif`;
  }
  if (clean === 'Lalezar') {
    return `"${clean}", cursive`;
  }
  return `"${clean}", sans-serif`;
}

export const ARABIC_FONTS = [
  {
    font: 'Cairo',
    name: 'Cairo (القاهرة)',
    nameEn: 'Cairo',
    category: 'standard',
    categoryLabel: 'عصري قياسي',
    cssFamily: '"Cairo", sans-serif',
    desc: 'الخط العصري الافتراضي — وضوح فائق وسهولة قراءة ممتازة لكافة المقاهي',
    sample: 'فلات وايت أرتيزان بحليب مبخر ناعم ٧٨ ج.م',
  },
  {
    font: 'Tajawal',
    name: 'Tajawal (تجوال)',
    nameEn: 'Tajawal',
    category: 'soft',
    categoryLabel: 'انسيابي ناعم',
    cssFamily: '"Tajawal", sans-serif',
    desc: 'انسيابي وأنيق ومريح جداً للمقاهي المتخصصة والراقية',
    sample: 'قهوة مقطرة يدوي V60 محصول إثيوبي فواح ٨٥ ج.م',
  },
  {
    font: 'Alexandria',
    name: 'Alexandria (الإسكندرية)',
    nameEn: 'Alexandria',
    category: 'geometric',
    categoryLabel: 'هندسي عريض',
    cssFamily: '"Alexandria", sans-serif',
    desc: 'خط فخم وجريء وذو وزن بصري رائع للأسماء والأسعار واللافتات',
    sample: 'كرواسون زبدة فرنسي محشو شوكولاتة بلجيكية ٦٠ ج.م',
  },
  {
    font: 'Almarai',
    name: 'Almarai (المراعي)',
    nameEn: 'Almarai',
    category: 'geometric',
    categoryLabel: 'هندسي متوازن',
    cssFamily: '"Almarai", sans-serif',
    desc: 'هندسي متقن ومحكم ومناسب جداً للشاشات والمنيو الرقمي',
    sample: 'سبانش لاتيه مثلج بالسيرب والكراميل ٨٢ ج.م',
  },
  {
    font: 'Readex Pro',
    name: 'Readex Pro',
    nameEn: 'Readex Pro',
    category: 'tech',
    categoryLabel: 'رقمي حديث',
    cssFamily: '"Readex Pro", sans-serif',
    desc: 'عصري وحديث ومصمم خصيصاً للتطبيقات والشاشات عالية الدقة',
    sample: 'كولد برو منقوع ٢٤ ساعة بنكهة حمضية منعشة ٧٥ ج.م',
  },
  {
    font: 'Marhey',
    name: 'Marhey (مرحي)',
    nameEn: 'Marhey',
    category: 'playful',
    categoryLabel: 'مرح وجذاب',
    cssFamily: '"Marhey", sans-serif',
    desc: 'خط مرح ومبهج وحيوي جداً — مثالي لمحلات المخبوزات والحلويات والآيس كريم والمشروبات المنعشة',
    sample: 'سموزي توت مثلج مع دونات كراميل طازة ٦٨ ج.م',
  },
  {
    font: 'Amiri',
    name: 'Amiri (أميري كلاسيك)',
    nameEn: 'Amiri',
    category: 'classic',
    categoryLabel: 'كلاسيكي تراثي فخم',
    cssFamily: '"Amiri", serif',
    desc: 'نسخ أندلسي أصيل وفاخر — رائع للمقاهي التراثية ومقاهي القهوة العربية والشرقية والمختصة',
    sample: 'قهوة عربية أصيلة بالهيل والزعفران الفاخر ٩٠ ج.م',
  },
  {
    font: 'Aref Ruqaa',
    name: 'Aref Ruqaa (عارف رقعة)',
    nameEn: 'Aref Ruqaa',
    category: 'calligraphy',
    categoryLabel: 'رقعة أصيل',
    cssFamily: '"Aref Ruqaa", serif',
    desc: 'خط رقعة عربي أصيل ودافئ يمنح كافيهك هوية أرتيزان يدوية وشخصية لا تُنسى',
    sample: 'بن يمني محمص طازج على الرمل الساخن ٨٠ ج.م',
  },
  {
    font: 'Lalezar',
    name: 'Lalezar (لاليزار عريض)',
    nameEn: 'Lalezar',
    category: 'display',
    categoryLabel: 'عريض بارز (Display)',
    cssFamily: '"Lalezar", cursive',
    desc: 'خط لافتات وبوسترات عريض وجريء يلفت الأنظار بقوة للعروض الخاصة والمنتجات البطلة',
    sample: 'عرض الصباح: مشروبك المفضل مع حلوى مجاناً!',
  },
  {
    font: 'Reem Kufi',
    name: 'Reem Kufi (ريم كوفي)',
    nameEn: 'Reem Kufi',
    category: 'kufi',
    categoryLabel: 'كوفي أنيق',
    cssFamily: '"Reem Kufi", sans-serif',
    desc: 'خط كوفي هندسي راقٍ وأنيق يجمع بين الأصالة العربية والحداثة المعمارية',
    sample: 'مقهى الزيتون — رحلة في عالم حبوب البن المختصة',
  },
  {
    font: 'Changa',
    name: 'Changa (تشانجا مربع)',
    nameEn: 'Changa',
    category: 'square',
    categoryLabel: 'هندسي مربع',
    cssFamily: '"Changa", sans-serif',
    desc: 'خط مربع حديث وقوي ومحدد الزوايا يعطي طابعاً شبابياً وعصرياً لمقهى الروسترز',
    sample: 'إسبريسو دبل شوت كولومبي مركز ٥٥ ج.م',
  },
];

export const LATIN_FONTS = [
  {
    font: 'Plus Jakarta Sans',
    name: 'Plus Jakarta Sans',
    category: 'modern',
    cssFamily: '"Plus Jakarta Sans", sans-serif',
    desc: 'Modern, clean, ultra-readable for digital mobile UI',
    sample: 'Artisan Flat White & Espresso Bar (78 EGP)',
  },
  {
    font: 'Outfit',
    name: 'Outfit Geometric',
    category: 'geometric',
    cssFamily: '"Outfit", sans-serif',
    desc: 'Minimalist geometric aesthetic with clean balance',
    sample: 'Specialty Single Origin Ethiopian Pour-Over (85 EGP)',
  },
  {
    font: 'Poppins',
    name: 'Poppins Rounded',
    category: 'friendly',
    cssFamily: '"Poppins", sans-serif',
    desc: 'Friendly, geometric rounded sans-serif with strong charm',
    sample: 'Iced Spanish Latte & French Butter Croissant (82 EGP)',
  },
  {
    font: 'Playfair Display',
    name: 'Playfair Display (Luxury Serif)',
    category: 'luxury',
    cssFamily: '"Playfair Display", serif',
    desc: 'High-end editorial serif for luxury roasteries & boutique cafes',
    sample: 'The Roast Reserve & Artisanal Patisserie (90 EGP)',
  },
  {
    font: 'Alexandria',
    name: 'Alexandria Modern',
    category: 'geometric',
    cssFamily: '"Alexandria", sans-serif',
    desc: 'Identical letterform metrics matching Arabic Alexandria',
    sample: 'Cold Brew Nitro Infusion 24h Steeped (75 EGP)',
  },
];
