# خطة وبنية نظام مالك المنصة (Platform Owner / Super Admin System)
## CupBack Enterprise — المعمارية الشاملة، العلاقات، الحماية، والواجهات

---

## 1. الرؤية العامة وصلاحيات مالك المنصة (Executive Overview & Privileges)

مالك المنصة (**Super Admin / Platform Owner**) هو صاحب النظام بالكامل وله سلطة عليا غير مقيدة تسبق أي مالك كافيه أو عميل.
النظام مصمم ليمنحه:
1. **السيطرة الكاملة والتحكم في الكافيهات**: إضافة، تعديل، إيقاف مؤقت (Freeze/Suspend)، أو حذف أي كافيه، ومتابعة قوائم أسعاره، ومنتجاته، وعروضه.
2. **محرك الاستثمار والتحصيل المالي (Monetization & Billing Engine)**:
   - تحديد الإيجار الشهري الثابت لكل كافيه (Fixed Monthly Rent).
   - تحديد نسبة مئوية متغيرة على كل طلب (Order Commission %).
   - حساب أرباح المنصة من كل كافيه شهرياً وسنوياً.
   - نظام تحصيل مالي مرن (سداد شهر، 3 شهور مقدماً، تسوية نسب الأوردرات، تسجيل إيصالات الدفع والخصم).
3. **مركز تحليلات الأداء والمبيعات اللحظية (Live Analytics Hub)**:
   - عدد المستخدمين المتصلين بالتطبيق حالياً (Real-Time Active App Users).
   - مبيعات كل كافيه وإجمالي أرباحه وأرباح المنصة منه.
   - أكثر المنتجات مبيعاً داخل كل كافيه على حدة.
   - أكثر المنتجات مبيعاً على مستوى المنصة ككل (Global Best Sellers).
   - إجمالي عدد العملاء المسجلين والمشترين لكل كافيه.
4. **استوديو الثيمات والخطوط والتحكم في الواجهات (Dynamic UI/Branding Studio)**:
   - التحكم الديناميكي الكامل في ألوان وخطوط وثيمات التطبيق والموقع.
   - إضافة وحذف وتعديل الثيمات وأنواع الخطوط (Fonts & Themes Manager).
   - التحكم في كل صفحة وسكشن في واجهة الموبايل (Home, Details, Cart, Tracking, Profile).
5. **معايير هندسية متقدمة (Clean Architecture, Performance & High Security)**:
   - معمارية ملفات مجزأة ونظيفة (Modular Architecture: Routes, Controllers, Services, Repositories).
   - قاعدة بيانات مطبعة (Fully Normalized 3NF/BCNF) بدون تكرار أو N+1 Queries.
   - أمان مشدد ضد: **DDoS, DoS, SQL Injection, XSS, API Attacks, IDOR, Parameter Tampering**.

---

## 2. خريطة الصفحات والواجهات (Platform Admin Portal Sitemap)

```
Platform Admin Portal (Web Dashboard)
├── 1. لوحة المراقبة والتحليلات الحية (Live Dashboard & Active Users)
│   ├── شريط المستخدمين النشطين لحظياً (Live Active App Users - Pulse Counter)
│   ├── كروت المؤشرات الكلية (Total Cafes, Total Products, Platform Revenue, Total GMV)
│   ├── الرسم البياني للإيرادات (Platform Commissions vs Monthly Rents)
│   ├── توب المنتجات الأكثر مبيعاً في المنصة (Global Best Sellers)
│   └── تنبيهات الكافيهات المتأخرة عن السداد ومحاولات الأمان المشبوهة
│
├── 2. إدارة الكافيهات المركزية (Cafes Management & Control)
│   ├── جدول الكافيهات الشامل (بحث، فلترة حسب الحالة، المنطقة، حجم المبيعات)
│   ├── إجراءات سريعة: إضافة كافيه جديد، تعديل، إيقاف كافيه مؤقتاً (Suspend)، تنشيط، حذف
│   └── صفحة التفاصيل العميقة للكافيه (Cafe Deep-Dive View):
│       ├── معلومات الكافيه والفروع والمسؤولين
│       ├── كتالوج المنتجات، الأسعار، والأحجام
│       ├── تحليل مبيعات الكافيه وأكثر منتج مبيعاً عنده
│       ├── قاعدة عملاء الكافيه (Customer Base & Retention)
│       └── العروض الحالية النشطة ونسب الخصم
│
├── 3. الإدارة المالية والاشتراكات والتحصيل (Financials & Billing Engine)
│   ├── عقود الكافيهات (تحديد الإيجار الشهري + نسبة الأوردر لكل كافيه)
│   ├── محفظة الفواتير الشهرية (Monthly Invoices & Settlement Ledger)
│   ├── تسجيل وتحصيل الدفعات (Payment Collection Modal):
│       ├── سداد شهر واحد / 3 شهور مقدماً / تسوية أرباح
│       ├── تحديد وسيلة الدفع (تحويل بنكي، كاش، إنستاباي، فودافون كاش)
│       └── إرفاق رقم العملية أو إيصال التحصيل
│   └── فلاتر الأرباح المتقدمة (تصفية بالأشهر، السنوات، الكافيهات، الأرباح المحققة مقابل المستحقة)
│
├── 4. استوديو الهوية البصرية والثيمات (Dynamic UI & Theme Studio)
│   ├── إدارة الخطوط (Font Manager): إضافة وحذف خطوط (Cairo, Tajawal, Almarai, Readex Pro, etc.)
│   ├── إدارة باليتات الألوان (Theme Palette Editor):
│       ├── الألوان الأساسية، الثانوية، الخلفيات، الحواف، البطاقات
│       └── حفظ كـ Preset وتطبيقه كـ Default أو تخصيصه لكافيه معين
│   └── محرر واجهات التطبيق (Screen & Section CMS):
│       ├── التحكم في عناصر الصفحة الرئيسية (Hero, Banners, Categories, Cafe Cards)
│       ├── التحكم في صفحة الكافيه والمنيو
│       └── تخصيص النصوص، أحجام الخطوط، والتباعدات (Typography & Spacing)
│
└── 5. مركز الأمان، الصلاحيات، وسجلات النظام (Security, RBAC & Audit Logs)
    ├── إدارة حسابات أدمن المنصة ومفاتيح الوصول
    ├── إعدادات محددات الطلب والحماية (Rate Limiting Rules & IP Throttling)
    └── سجل المراجعة الشامل (Immutable Audit Log لكل عملية إضافة أو تعديل أو تحصيل مالي)
```

---

## 3. معمارية قاعدة البيانات المطبعة (Normalized Database Schema - 3NF)

العلاقات مطبقة بصرامة لمنع أي تكرار وتوفير سلامة مرجعية كاملة (Foreign Keys & Constraints):

```mermaid
erDiagram
    PlatformAdminAccount ||--o{ PlatformPaymentCollection : collects
    PlatformAdminAccount ||--o{ AuditLog : triggers
    Cafe ||--o{ CafeBillingContract : has
    Cafe ||--o{ PlatformInvoice : bills
    Cafe ||--o{ PlatformPaymentCollection : pays
    Cafe ||--o{ CatalogCategory : organizes
    CatalogCategory ||--o{ CatalogProduct : contains
    CatalogProduct ||--o{ CatalogVariant : has_sizes
    CatalogProduct ||--o{ CatalogProductOptionGroup : links
    CatalogOptionGroup ||--o{ CatalogProductOptionGroup : contains
    CatalogOptionGroup ||--o{ CatalogOption : offers
    Cafe ||--o{ Order : receives
    Order ||--o{ OrderItem : details
    PlatformInvoice ||--o{ PlatformPaymentCollection : settled_by
    PlatformTheme ||--o{ CafeAppearance : applied_to
    PlatformFont ||--o{ PlatformTheme : uses
```

### نماذج Prisma الجديدة المضافة للنظام المالي والثيمات:

```prisma
// ============================================================================
// عقود الاشتراكات ونسب المنصة للكافيهات
// ============================================================================
model CafeBillingContract {
  id                   String        @id @default(uuid())
  cafeId               String        @unique @map("cafe_id")
  monthlyFeePiasters   BigInt        @default(0) @map("monthly_fee_piasters")
  commissionRate       Decimal       @default(0.0000) @map("commission_rate") @db.Decimal(5, 4) // e.g. 0.0500 = 5%
  fixedFeePerOrder     BigInt        @default(0) @map("fixed_fee_per_order")
  billingCycleDay      Int           @default(1) @map("billing_cycle_day") // يوم 1 من كل شهر
  status               BillingStatus @default(ACTIVE)
  startedAt            DateTime      @default(now()) @map("started_at") @db.Timestamptz(6)
  expiresAt            DateTime?     @map("expires_at") @db.Timestamptz(6)
  notes                String?       @db.Text
  createdAt            DateTime      @default(now()) @map("created_at") @db.Timestamptz(6)
  updatedAt            DateTime      @updatedAt @map("updated_at") @db.Timestamptz(6)

  cafe                 Cafe          @relation(fields: [cafeId], references: [id], onDelete: Cascade)
  invoices             PlatformInvoice[]

  @@map("cafe_billing_contracts")
}

enum BillingStatus {
  ACTIVE
  SUSPENDED
  GRACE_PERIOD
  TERMINATED
}

// ============================================================================
// فواتير المطالبات الدورية لكل كافيه
// ============================================================================
model PlatformInvoice {
  id                      String        @id @default(uuid())
  invoiceNumber           String        @unique @map("invoice_number") @db.VarChar(50)
  cafeId                  String        @map("cafe_id")
  contractId              String        @map("contract_id")
  periodStart             DateTime      @map("period_start") @db.Date
  periodEnd               DateTime      @map("period_end") @db.Date
  monthlyRentPiasters     BigInt        @default(0) @map("monthly_rent_piasters")
  ordersCount             Int           @default(0) @map("orders_count")
  grossOrdersPiasters     BigInt        @default(0) @map("gross_orders_piasters")
  commissionEarnedPiasters BigInt       @default(0) @map("commission_earned_piasters")
  totalDuePiasters        BigInt        @map("total_due_piasters")
  paidPiasters            BigInt        @default(0) @map("paid_piasters")
  status                  InvoiceStatus @default(PENDING)
  dueDate                 DateTime      @map("due_date") @db.Date
  createdAt               DateTime      @default(now()) @map("created_at") @db.Timestamptz(6)
  updatedAt               DateTime      @updatedAt @map("updated_at") @db.Timestamptz(6)

  cafe                    Cafe          @relation(fields: [cafeId], references: [id], onDelete: Cascade)
  contract                CafeBillingContract @relation(fields: [contractId], references: [id], onDelete: Restrict)
  payments                PlatformPaymentCollection[]

  @@index([cafeId, periodStart, periodEnd], name: "idx_platform_invoices_cafe_period")
  @@map("platform_invoices")
}

enum InvoiceStatus {
  PENDING
  PARTIALLY_PAID
  PAID
  OVERDUE
  VOID
}

// ============================================================================
// جدول تسجيل التحصيلات والمدفوعات من الكافيهات
// ============================================================================
model PlatformPaymentCollection {
  id                   String        @id @default(uuid())
  receiptNumber        String        @unique @map("receipt_number") @db.VarChar(50)
  cafeId               String        @map("cafe_id")
  invoiceId            String?       @map("invoice_id")
  amountPiasters       BigInt        @map("amount_piasters")
  monthsCovered        Int           @default(1) @map("months_covered")
  collectionType       CollectionType @map("collection_type")
  paymentMethod        PaymentMethod  @map("payment_method")
  transactionReference String?       @map("transaction_reference") @db.VarChar(120)
  collectedByAdminId   String        @map("collected_by_admin_id")
  notes                String?       @db.Text
  collectedAt          DateTime      @default(now()) @map("collected_at") @db.Timestamptz(6)
  createdAt            DateTime      @default(now()) @map("created_at") @db.Timestamptz(6)

  cafe                 Cafe          @relation(fields: [cafeId], references: [id], onDelete: Cascade)
  invoice              PlatformInvoice? @relation(fields: [invoiceId], references: [id], onDelete: SetNull)
  collectedBy          PlatformAdminAccount @relation(fields: [collectedByAdminId], references: [id], onDelete: Restrict)

  @@index([cafeId, collectedAt], name: "idx_payment_collections_cafe_date")
  @@map("platform_payment_collections")
}

enum CollectionType {
  MONTHLY_RENT
  ORDER_COMMISSION
  ADVANCE_RENT_MULTI_MONTH
  ADJUSTMENT
}

enum PaymentMethod {
  CASH
  BANK_TRANSFER
  INSTAPAY
  VODAFONE_CASH
  CREDIT_CARD
}

// ============================================================================
// استوديو الثيمات والخطوط والواجهات المركزية
// ============================================================================
model PlatformTheme {
  id              String        @id @default(uuid())
  name            String        @map("name") @db.VarChar(100)
  slug            String        @unique @map("slug") @db.VarChar(100)
  isDefault       Boolean       @default(false) @map("is_default")
  primaryColor    String        @map("primary_color") @db.VarChar(12)
  secondaryColor  String        @map("secondary_color") @db.VarChar(12)
  accentColor     String        @map("accent_color") @db.VarChar(12)
  backgroundColor String        @map("background_color") @db.VarChar(12)
  surfaceColor    String        @map("surface_color") @db.VarChar(12)
  fontFamilyId    String?       @map("font_family_id")
  typography      Json          @default("{}") @db.JsonB
  isSystem        Boolean       @default(false) @map("is_system")
  createdAt       DateTime      @default(now()) @map("created_at") @db.Timestamptz(6)
  updatedAt       DateTime      @updatedAt @map("updated_at") @db.Timestamptz(6)

  font            PlatformFont? @relation(fields: [fontFamilyId], references: [id], onDelete: SetNull)

  @@map("platform_themes")
}

model PlatformFont {
  id          String         @id @default(uuid())
  displayName String         @map("display_name") @db.VarChar(100)
  fontFamily  String         @unique @map("font_family") @db.VarChar(100)
  fontSource  String         @default("google") @map("font_source") @db.VarChar(50) // google, local, cdn
  cssUrl      String?        @map("css_url") @db.Text
  isDefault   Boolean        @default(false) @map("is_default")
  createdAt   DateTime       @default(now()) @map("created_at") @db.Timestamptz(6)

  themes      PlatformTheme[]

  @@map("platform_fonts")
}

model AppScreenLayout {
  id          String   @id @default(uuid())
  screenKey   String   @unique @map("screen_key") @db.VarChar(80) // e.g. "home", "cafe_details", "cart"
  titleAr     String   @map("title_ar") @db.VarChar(120)
  titleEn     String?  @map("title_en") @db.VarChar(120)
  sections    Json     @default("[]") @db.JsonB // ترتيب وألوان وتفعيل كل سكشن
  updatedBy   String   @map("updated_by")
  updatedAt   DateTime @updatedAt @map("updated_at") @db.Timestamptz(6)

  @@map("app_screen_layouts")
}
```

---

## 4. تنظيم وهيكلة ملفات الكود (Clean Modular Architecture)

سيتم تفكيك كود السيرفر من الملف الفردي الضخم إلى بنية برمجية قياسية واضحة تسهل التعديل والتطوير:

```
server/
├── index.js                           # نقطة انطلاق التطبيق وإعداد الخادم والـ Middlewares
├── auth/
│   └── security.js                   # JWT Signing, Argon2/Scrypt Passwords, Session Verification
├── middleware/
│   ├── auth.middleware.js            # verifyPlatformAdmin, verifyCafeOwner, verifyPublicSession
│   ├── rate-limiter.middleware.js    # Redis Sliding-Window Throttling (Anti-DDoS)
│   ├── security-headers.middleware.js# CSP, HSTS, X-Content-Type, Anti-XSS
│   └── validator.middleware.js       # Zod Schema Validator
├── modules/
│   ├── platform/
│   │   ├── platform.routes.js        # مسارات لوحة مالك المنصة
│   │   ├── platform.controller.js    # معالجة طلبات واستجابات HTTP
│   │   ├── platform-analytics.service.js # استعلامات الإحصائيات، المستخدمين النشطين، المبيعات (No N+1)
│   │   ├── platform-cafes.service.js # إضافة، تعديل، إيقاف، وفحص تفاصيل الكافيهات
│   │   ├── platform-finance.service.js# عقود الاشتراكات، الفواتير، وتحصيل الشهور والنسب
│   │   ├── platform-themes.service.js# إدارة الثيمات، الخطوط، وتخطيطات الشاشات
│   │   └── platform.schemas.js       # Zod Schemas للتحقق من المدخلات ومنع الـ Injections
│   ├── cafe-owner/                   # وحدات بوابة صاحب الكافيه المنفصلة
│   ├── catalog/                      # استعلامات المنتجات وتخزينها
│   └── orders/                       # إنشاء وتتبع وإدارة الأوردرات
├── jobs/
│   ├── queue.js                      # تعريف طوابير BullMQ واتصالات Redis
│   ├── worker.js                     # معالج الـ Outbox والمهام الخلفية
│   └── active-users-tracker.js       # نظام تتبع مستخدمي التطبيق اللحظي في Redis
└── storage/
    ├── runtime-store.js              # Prisma Client & Durable Transactions
    ├── catalog-store.js              # Normalized Catalog Store
    └── catalog-cache.js              # Redis Caching Layer
```

---

## 5. استعلامات الأداء الفائق ومنع N+1 (Zero N+1 Query Engine)

### أ) تتبع المستخدمين النشطين لحظياً (Real-Time Active Users via Redis):
- عند إرسال أي طلب أو نبضة (Heartbeat) من تطبيق الموبايل، يُسجل العميل في Redis Set بمؤقت تلقائي:
```javascript
// O(1) إضافة وحساب
const minuteWindow = Math.floor(Date.now() / 60000);
await redis.sadd(`cupback:active_users:${minuteWindow}`, userId);
await redis.expire(`cupback:active_users:${minuteWindow}`, 300); // 5 دقائق

// الاستعلام الفوري في ثوانٍ معدودة:
export async function getLiveActiveUsersCount() {
  const currentMinute = Math.floor(Date.now() / 60000);
  const keys = [0, 1, 2].map(offset => `cupback:active_users:${currentMinute - offset}`);
  const count = await redis.sunionstore('cupback:active_users:temp', ...keys);
  await redis.del('cupback:active_users:temp');
  return count;
}
```

### ب) أكثر المنتجات مبيعاً وأرباح الكافيهات في استعلام SQL تجميعي واحد (No N+1):
بدل اللف في Loop وقراءة كل كافيه بمفرده، نستخدم **Window Functions & Aggregations**:
```sql
-- أكثر منتج مبيعاً على مستوى كل كافيه + إجمالي مبيعاته وأرباحه
WITH CafeProductSales AS (
  SELECT 
    p.cafe_id,
    p.id AS product_id,
    p.name_ar,
    COUNT(oi.id) AS units_sold,
    COALESCE(SUM(oi.price_piasters * oi.quantity), 0) AS total_sales_piasters,
    ROW_NUMBER() OVER(PARTITION BY p.cafe_id ORDER BY COUNT(oi.id) DESC) as rank
  FROM catalog_products p
  LEFT JOIN order_items oi ON oi.product_id = p.id
  LEFT JOIN orders o ON o.id = oi.order_id AND o.status = 'COMPLETED'
  GROUP BY p.cafe_id, p.id, p.name_ar
)
SELECT * FROM CafeProductSales WHERE rank = 1;
```

---

## 6. استراتيجية الأمان والحماية المشددة (Military-Grade Security Protocol)

| التهديد | آلية الحماية المشددة المطبقة |
| :--- | :--- |
| **DDoS & DoS Attacks** | محدد طلبات مشدد مبني على Redis Sliding Window (Rate Limiter) يحد من الطلبات الزائدة لكل IP ولكل حساب أدمن، مع حظر تلقائي للطلبات المشبوهة. |
| **SQL Injection** | الاعتماد الحصري على Prisma ORM مع Parameterized Queries، واستخدام `$queryRawUnsafe` المضمن بـ Parameters مشفرة فقط بدون أي دمج نصوص يدوي (String Concatenation). |
| **Cross-Site Scripting (XSS)** | تفعيل ترويسات Content Security Policy (CSP) متطرفة، وتنقية كافة المدخلات بواسطة Sanitizers، وتخزين الجلسات في `HttpOnly; SameSite=Strict; Secure` Cookies. |
| **API Parameter Tampering & Attacks** | التحقق من كل JSON Body باستخدام Zod Schemas صارمة مع رفض أي حقول إضافية غير معروفة (`stripUnknown: false / strict`). |
| **Privilege Escalation & IDOR** | فحص مشفر للجلسة على مستوى الخادم (`session.role === 'platform_admin'`) مع تشفير التوكن بمفتاح سري 256-bit، ومنع مالك الكافيه من تعديل أو رؤية كافيهات أخرى. |
| **Double-Spending & Race Conditions** | استخدام المعاملات التوافقية لقاعدة البيانات (`SERIALIZABLE` أو `SELECT ... FOR UPDATE` مع Pessimistic/Optimistic Locking) عند تسجيل التحصيلات المالية وتعديل أرصدة الفواتير. |

---

## 7. تفاصيل شاشات الواجهة (Web Frontend Implementation)

### 1. شاشة المراقبة الرئيسية (Dashboard)
- عداد نابض باللون الأخضر المضيء يعرض عدد مستخدمي التطبيق الحاليين لحظة بلحظة.
- كروت إحصائية: إجمالي مبيعات الكافيهات (GMV)، نسبة المنصة المحصلة، إيجارات الشهور المحصلة، إجمالي الكافيهات النشطة.
- جدول أكثر 5 منتجات مبيعاً على مستوى التطبيق بالكامل مع صورة المنتج، اسم الكافيه، وعدد مرات الطلب.

### 2. شاشة إدارة الكافيهات (Cafes & Branches)
- فلترة متقدمة: (نشط، متوقف مؤقتاً، عليه مستحقات مالية متأخرة).
- زر إيقاف مؤقت (Freeze Cafe): يمنع ظهور الكافيه في تطبيق العميل ويوقف استقبال الطلبات فوراً مع إرسال إشعار لصاحب الكافيه.
- زر الدخول لكواليس الكافيه (Deep Dive View) لعرض منيو الكافيه وتفاصيل عملائه ومبيعات كل صنف.

### 3. شاشة إدارة الفواتير وعقود التحصيل (Financial Billing & Subscriptions)
- إمكانية تعيين عقد مالي خاص بكل كافيه (مثال: 1500 ج.م إيجار شهري + 4% نسبة على كل أوردر).
- نافذة تحصيل مالي (Collection Modal):
  - تحديد عدد الشهور (شهر واحد، 3 شهور مقدماً، أو 6 شهور).
  - تحديد المبلغ وإدخال رقم العملية (مثال: حوالة إنستاباي أو إيصال كاش).
  - إصدار إيصال تحصيل رسمي وطباعة تقرير PDF أو تصدير Excel فوري.
- فلتر تاريخ ذكي: استعراض أرباح المنصة لشهر محدد (مثال: نوفمبر 2026) ومعرفة المبالغ المحصلة والمتبقية كديون.

### 4. استوديو الثيمات والخطوط والتصميم (Theme & UI Studio)
- محاكي مباشر (Live Mobile Preview) يوضح كيف ستظهر الواجهة قبل الحفظ.
- منتقي ألوان (Color Palette Picker): يغير في الوقت الحقيقي اللون الرئيسي، الثانوي، وخلفية البطاقات.
- منتقي الخطوط (Font Selector): تجربة وتبديل الخطوط الفورية (Cairo, Tajawal, Almarai, El Messiri, etc.).
- تبويب أقسام الشاشة الرئيسية (Home Screen Sections Manager): إعادة ترتيب الأقسام بالـ Drag & Drop أو إخفاء/إظهار سكشن العروض أو الكافيهات المقترحة.

---

## 8. خطة التنفيذ المرحلية (Actionable Implementation Phases)

1. **المرحلة 1: تحديث قاعدة البيانات والموديلز (Database Migration)**
   - كتابة وتطبيق الـ Migration لجداول `CafeBillingContract`, `PlatformInvoice`, `PlatformPaymentCollection`, `PlatformTheme`, `PlatformFont`, `AppScreenLayout`.
   - عمل Seed للبيانات الأولية (الثيم الافتراضي والخطوط الرسمية وعقود الكافيهات الأربعة الحالية).
2. **المرحلة 2: بناء الـ Services والـ APIs الخلفية (Modular Backend)**
   - إنشاء مجلد `server/modules/platform/` وتفكيك منطق الكنترولر والخدمات.
   - بناء استعلامات التحليلات بدون N+1، وتفعيل تتبع المستخدمين النشطين في Redis.
   - بناء محرك تحصيل الفواتير والاشتراكات.
3. **المرحلة 3: بناء صفحات الويب للوحة مالك المنصة (Frontend Portal)**
   - بناء الشاشات في React / Vite بأعلى مستوى جودة واحترافية وجمال بصري متناسق.
   - ربط الفلاتر، الرسوم البيانية، ومودال التحصيل المالي.
4. **المرحلة 4: ربط استوديو الثيمات بتطبيق الموبايل (Dynamic Flutter Sync)**
   - إتاحة Endpoint لقراءة الثيم والخطوط والواجهات من التطبيق مع كاش محلي سريع.
5. **المرحلة 5: اختبارات الأمان والضغط (Security & Performance Audit)**
   - اختبار الـ Rate Limiting، فحص أذونات الـ RBAC، واختبار استعلامات الأداء تحت الحمل.
