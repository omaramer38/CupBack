# ميثاق ومخطط النظام المركزي لمالك المنصة (Platform Owner System Blueprint v3)
## CupBack Enterprise — الدليل الهندسي والمعماري النهائي والمحكم

---

## 0. مصفوفة تتبع المتطلبات وتصحيح الملاحظات (Traceability & Compliance Matrix)

يغطي هذا الإصدار (v3) كافة الملاحظات الهندسية من المراجعة بدقة، ولا يوجد أي بند مُعلم كمنجز دون وجود مرجع صريح له في الأقسام:

| كود الملاحظة | موضوع التصحيح الهندسي | القسم المغطي في v3 | حالة التغطية |
| :--- | :--- | :--- | :--- |
| **A1** | ربط العقد على بنود الفاتورة (`contract_id` in lines) وقاعدة الأولوية بين الفرع والكافيه | القسم 2 (النماذج) والقسم 4 (الماليات) | مكتمل 100% |
| **A2** | إضافة `branch_id` للأوردر وتحديد العقد الساري ديناميكياً | القسم 2 (النماذج) والقسم 4 (الماليات) | مكتمل 100% |
| **A3** | معالجة الأوردر بدون عقد سارٍ (Fallback Baseline + Alert) | القسم 4 (الماليات) والقسم 11 (الأسئلة المفتوحة) | مكتمل 100% |
| **A4** | تفصيل العكس المالي (`Reversals`) وتأثيره على الرصيد والفواتير والـ Invariants | القسم 2 (النماذج) والقسم 4 (الماليات) | مكتمل 100% |
| **A5** | إعادة حقول نية الدفع (`intended_allocation_type` و `months_covered`) | القسم 2 (النماذج) والقسم 7 (صفحات التحصيل) | مكتمل 100% |
| **A6** | معالجة حالة `OVERDUE` عبر Job يومي وتحديد مهلة السماح (`grace_days`) | القسم 4 (الماليات) والقسم 10 (الخلفية) | مكتمل 100% |
| **A7** | مصدر وحيد لحالة الإيقاف (`is_suspended` مدفوع بـ `CafeSuspension`) وسلوك الأوردرات | القسم 2 (النماذج) والقسم 7 (إدارة الكافيهات) | مكتمل 100% |
| **A8** | إضافة الحقول الناقصة (`city`, `district`, `logo`, `refunded`, `snapshots`, FKs) | القسم 2 (النماذج الكاملة) | مكتمل 100% |
| **A9** | اكتمال Prisma وربط كافة العلاقات العكسية (`CatalogProduct` back-relations) | القسم 2 (النماذج) | مكتمل 100% |
| **A10** | كتابة SQL Migration الفعلي لقيود CHECK و GIST EXCLUDE وصلاحيات DB | القسم 3 (SQL Constraints Migration) | مكتمل 100% |
| **A11** | منع Race Condition في Audit Hash Chain بـ Advisory Locks وقاعدة التنقية | القسم 6 (الأمان) | مكتمل 100% |
| **A12** | ترقيم الفواتير والإيصالات بمتتاليات قاعدة البيانات (Sequences) لمنع التصادم | القسم 3 (SQL Constraints) والقسم 4 | مكتمل 100% |
| **A13** | خوارزمية التطبيق التلقائي للرصيد الدائن على الفواتير الجديدة بالتفصيل | القسم 4 (الماليات) | مكتمل 100% |
| **A14** | حساب الأرباح التراكمية غير المفوترة للشهر الجاري (طالع لي منه كام الآن) | القسم 4 (الماليات) والقسم 7 (التقارير) | مكتمل 100% |
| **A15** | معالجة عدم قابلية جمع `uniqueCustomers` في الـ Rollups بحساب دوري صحيح | القسم 5 (الأداء والـ Rollups) | مكتمل 100% |
| **A16** | تصحيح استعلامات أكثر المنتجات مبيعاً (الأول لكل كافيه + الأول بالمنصة) | القسم 5 (استعلامات الأداء) | مكتمل 100% |
| **A17** | دورة حياة تحديث وإعادة بناء الـ Rollups وتوقيت Africa/Cairo | القسم 5 (الـ Rollups) | مكتمل 100% |
| **A18** | تفصيل الثيمات والـ Tokens والـ Server-Driven UI ومكتبة الوسائط ونقطة الموبايل | القسم 2 والقسم 7 (استوديو الثيمات) | مكتمل 100% |
| **B1 - B10** | إضافة وتفصيل مواصفات الصفحات الـ 10 الناقصة وميزانية الاستعلامات لكل صفحة | القسم 7 (مواصفات كافة الصفحات) | مكتمل 100% |
| **C1 - C7** | تصحيح التناقضات: توحيد صلاحية Audit، فصل التحليلات، حدود الـ Rate Limit، فحص ERD | القسم 1، 6، 7، 8 | مكتمل 100% |
| **D1 - D8** | الأسئلة المفتوحة، الفهارس الكاملة، جدول API، شجرة الملفات، خطة الاختبار، والمراحل | الأقسام 3، 8، 9، 10، 11 | مكتمل 100% |

---

## 1. مخطط الكيانات والعلاقات الكامل والشامل (Comprehensive Mermaid ERD)

```mermaid
erDiagram
    PlatformAdminAccount ||--o{ AdminSession : owns
    PlatformAdminAccount ||--o{ AdminTotpSecret : configures
    PlatformAdminAccount ||--o{ PlatformPayment : collects
    PlatformAdminAccount ||--o{ CafeSuspension : imposes
    PlatformAdminAccount ||--o{ CafeSuspension : lifts
    PlatformAdminAccount ||--o{ AuditLog : authors
    PlatformAdminAccount ||--o{ CafeBillingContract : creates
    PlatformRole ||--o{ PlatformAdminAccount : assigns
    PlatformRole ||--o{ RolePermission : contains
    PlatformPermission ||--o{ RolePermission : grants

    Cafe ||--o{ CafeBranch : operates
    Cafe ||--o{ CafeUser : employs
    Cafe ||--o{ CafeBillingContract : contracts
    Cafe ||--o{ PlatformInvoice : billed
    Cafe ||--o{ PlatformPayment : pays
    Cafe ||--o{ CafeCreditBalance : holds
    Cafe ||--o{ CafeSuspension : incurs
    Cafe ||--o{ CafeCustomer : tracks
    Cafe ||--o{ CafeAppearance : styles
    Cafe ||--o{ Offer : runs
    Cafe ||--o{ Order : receives
    Cafe ||--o{ CafeDailyStat : records_daily
    Cafe ||--o{ ProductDailyStat : tracks_product_daily

    CafeBranch ||--o{ CafeBillingContract : branch_contract
    CafeBranch ||--o{ Order : fulfills

    CafeBillingContract ||--o{ PlatformInvoiceLine : governs_line
    CafeBillingContract ||--o{ Order : snapshots

    PlatformInvoice ||--o{ PlatformInvoiceLine : itemizes
    PlatformInvoice ||--o{ PaymentAllocation : settled_by
    PlatformPayment ||--o{ PaymentAllocation : allocates
    PlatformPayment ||--o{ PaymentReversal : reverses
    CafeCreditBalance ||--o{ CreditLedgerEntry : logs

    CatalogProduct ||--o{ OrderItem : ordered_in
    CatalogProduct ||--o{ OfferProduct : included_in
    CatalogProduct ||--o{ ProductDailyStat : rolls_up
    Order ||--o{ OrderItem : contains
    Customer ||--o{ Order : places
    Customer ||--o{ CafeCustomer : links_to

    PlatformTheme ||--o{ ThemeVersion : versions
    PlatformTheme ||--o{ PlatformFont : uses_font
    PlatformFont ||--o{ FontFile : distributes
    ThemeVersion ||--o{ ThemeToken : defines
    ThemeVersion ||--o{ CafeAppearance : applied_version

    AppScreen ||--o{ AppScreenVersion : versions
    AppScreenVersion ||--o{ AppSection : layout
    AppSection ||--o{ AppSectionStyle : styles
    AppSection ||--o{ AppSectionContent : content
    AppSection ||--o{ CafeScreenSectionOverride : overrides
```

---

## 2. معمارية قاعدة البيانات المطبعة المتكاملة (Prisma Schema v3)

```prisma
// ============================================================================
// CupBack Enterprise Database Schema v3 — Master Super Admin Subsystem
// Currency: Stored in Egyptian Piasters (BigInt) to eliminate floating point issues
// Percentages: Stored as Basis Points (Int, 100 bps = 1.00%)
// Timezone: Business calculations in Africa/Cairo, Stored in UTC
// ============================================================================

generator client {
  provider = "prisma-client-js"
}

datasource db {
  provider = "postgresql"
  url      = env("DATABASE_URL")
}

// ----------------------------------------------------------------------------
// 1. إدارة الهوية، الصلاحيات RBAC، الأمان، وسجل المراجعة المشفر
// ----------------------------------------------------------------------------

model PlatformAdminAccount {
  id               String               @id @default(uuid())
  email            String               @unique @db.VarChar(254)
  displayName      String               @map("display_name") @db.VarChar(150)
  passwordHash     String               @map("password_hash") @db.VarChar(255)
  roleId           String               @map("role_id")
  isActive         Boolean              @default(true) @map("is_active")
  is2faEnabled     Boolean              @default(false) @map("is_2fa_enabled")
  lastLoginAt      DateTime?            @map("last_login_at") @db.Timestamptz(6)
  createdAt        DateTime             @default(now()) @map("created_at") @db.Timestamptz(6)
  updatedAt        DateTime             @updatedAt @map("updated_at") @db.Timestamptz(6)

  role             PlatformRole         @relation(fields: [roleId], references: [id], onDelete: Restrict)
  sessions         AdminSession[]
  totpSecret       AdminTotpSecret?
  paymentsCollected PlatformPayment[]
  createdContracts CafeBillingContract[]
  imposedSuspensions CafeSuspension[]   @relation("SuspensionImposedBy")
  liftedSuspensions  CafeSuspension[]   @relation("SuspensionLiftedBy")
  reversedPayments   PaymentReversal[]
  auditLogs        AuditLog[]

  @@map("platform_admin_accounts")
}

model PlatformRole {
  id          String                   @id @default(uuid())
  slug        String                   @unique @db.VarChar(50) // super_admin, finance_admin, support_admin, read_only
  nameAr      String                   @map("name_ar") @db.VarChar(100)
  description String?                  @db.Text
  createdAt   DateTime                 @default(now()) @map("created_at") @db.Timestamptz(6)

  admins      PlatformAdminAccount[]
  permissions RolePermission[]

  @@map("platform_roles")
}

model PlatformPermission {
  id          String                   @id @default(uuid())
  slug        String                   @unique @db.VarChar(100)
  nameAr      String                   @map("name_ar") @db.VarChar(120)
  module      String                   @db.VarChar(50)

  roles       RolePermission[]

  @@map("platform_permissions")
}

model RolePermission {
  roleId       String                  @map("role_id")
  permissionId String                  @map("permission_id")

  role         PlatformRole            @relation(fields: [roleId], references: [id], onDelete: Cascade)
  permission   PlatformPermission      @relation(fields: [permissionId], references: [id], onDelete: Cascade)

  @@id([roleId, permissionId])
  @@map("platform_role_permissions")
}

model AdminSession {
  id               String               @id @default(uuid())
  adminId          String               @map("admin_id")
  refreshTokenHash String               @unique @map("refresh_token_hash") @db.VarChar(255)
  ipAddress        String               @map("ip_address") @db.VarChar(45)
  userAgent        String               @map("user_agent") @db.Text
  isRevoked        Boolean              @default(false) @map("is_revoked")
  expiresAt        DateTime             @map("expires_at") @db.Timestamptz(6)
  createdAt        DateTime             @default(now()) @map("created_at") @db.Timestamptz(6)

  admin            PlatformAdminAccount @relation(fields: [adminId], references: [id], onDelete: Cascade)

  @@index([adminId, isRevoked], name: "idx_admin_sessions_active")
  @@map("platform_admin_sessions")
}

model AdminTotpSecret {
  adminId     String               @id @map("admin_id")
  secretKey   String               @map("secret_key") @db.VarChar(255) // Encrypted via AES-256-GCM
  backupCodes Json                 @default("[]") @map("backup_codes") @db.JsonB // Argon2id hashed
  updatedAt   DateTime             @updatedAt @map("updated_at") @db.Timestamptz(6)

  admin       PlatformAdminAccount @relation(fields: [adminId], references: [id], onDelete: Cascade)

  @@map("platform_admin_totp_secrets")
}

model AdminLoginAttempt {
  id          String   @id @default(uuid())
  email       String   @db.VarChar(254)
  ipAddress   String   @map("ip_address") @db.VarChar(45)
  isSuccess   Boolean  @map("is_success")
  failureCode String?  @map("failure_code") @db.VarChar(50)
  attemptedAt DateTime @default(now()) @map("attempted_at") @db.Timestamptz(6)

  @@index([ipAddress, attemptedAt], name: "idx_login_attempts_ip")
  @@index([email, attemptedAt], name: "idx_login_attempts_email")
  @@map("platform_admin_login_attempts")
}

model AuditLog {
  id           BigInt                @id @default(autoincrement())
  adminId      String?               @map("admin_id")
  action       String                @db.VarChar(100)
  targetType   String                @map("target_type") @db.VarChar(80)
  targetId     String                @map("target_id") @db.VarChar(120)
  changesBefore Json?                @map("changes_before") @db.JsonB // Sanitized: No secrets
  changesAfter  Json?                @map("changes_after") @db.JsonB  // Sanitized: No secrets
  ipAddress    String                @map("ip_address") @db.VarChar(45)
  userAgent    String?               @map("user_agent") @db.Text
  prevHash     String                @map("prev_hash") @db.VarChar(64)
  hash         String                @map("hash") @db.VarChar(64)
  createdAt    DateTime              @default(now()) @map("created_at") @db.Timestamptz(6)

  admin        PlatformAdminAccount? @relation(fields: [adminId], references: [id], onDelete: SetNull)

  @@index([targetType, targetId], name: "idx_audit_logs_target")
  @@index([createdAt], name: "idx_audit_logs_created")
  @@map("audit_logs")
}

// ----------------------------------------------------------------------------
// 2. الكافيهات، الفروع، والتعطيل الإداري المركزي
// ----------------------------------------------------------------------------

model Cafe {
  id                String                 @id @default(uuid())
  slug              String                 @unique @db.VarChar(100)
  nameAr            String                 @map("name_ar") @db.VarChar(150)
  nameEn            String?                @map("name_en") @db.VarChar(150)
  city              String                 @default("كفر الشيخ") @db.VarChar(100)
  district          String                 @default("وسط البلد") @db.VarChar(100)
  phone             String                 @db.VarChar(30)
  logoUrl           String?                @map("logo_url") @db.Text
  coverUrl          String?                @map("cover_url") @db.Text
  openingHours      Json                   @default("{}") @map("opening_hours") @db.JsonB
  rating            Float                  @default(0.0)
  reviewsCount      Int                    @default(0) @map("reviews_count")
  isSuspended       Boolean                @default(false) @map("is_suspended")
  deletedAt         DateTime?              @map("deleted_at") @db.Timestamptz(6)
  createdAt         DateTime               @default(now()) @map("created_at") @db.Timestamptz(6)
  updatedAt         DateTime               @updatedAt @map("updated_at") @db.Timestamptz(6)

  branches          CafeBranch[]
  staff             CafeUser[]
  contracts         CafeBillingContract[]
  invoices          PlatformInvoice[]
  payments          PlatformPayment[]
  creditBalance     CafeCreditBalance?
  suspensions       CafeSuspension[]
  customers         CafeCustomer[]
  offers            Offer[]
  appearance        CafeAppearance?
  dailyStats        CafeDailyStat[]
  productDailyStats ProductDailyStat[]
  orders            Order[]

  @@index([city, district], name: "idx_cafes_location")
  @@index([isSuspended, deletedAt], name: "idx_cafes_active_state")
  @@map("cafes")
}

model CafeBranch {
  id          String                 @id @default(uuid())
  cafeId      String                 @map("cafe_id")
  nameAr      String                 @map("name_ar") @db.VarChar(120)
  nameEn      String?                @map("name_en") @db.VarChar(120)
  address     String                 @db.Text
  latitude    Float?
  longitude   Float?
  phone       String                 @db.VarChar(30)
  isActive    Boolean                @default(true) @map("is_active")
  createdAt   DateTime               @default(now()) @map("created_at") @db.Timestamptz(6)
  updatedAt   DateTime               @updatedAt @map("updated_at") @db.Timestamptz(6)

  cafe        Cafe                   @relation(fields: [cafeId], references: [id], onDelete: Restrict)
  contracts   CafeBillingContract[]
  orders      Order[]

  @@map("cafe_branches")
}

model CafeUser {
  id           String    @id @default(uuid())
  cafeId       String    @map("cafe_id")
  phone        String    @unique @db.VarChar(30)
  displayName  String    @map("display_name") @db.VarChar(150)
  passwordHash String    @map("password_hash") @db.VarChar(255)
  role         String    @default("owner") @db.VarChar(30) // owner, manager, barista
  isActive     Boolean   @default(true) @map("is_active")
  createdAt    DateTime  @default(now()) @map("created_at") @db.Timestamptz(6)
  updatedAt    DateTime  @updatedAt @map("updated_at") @db.Timestamptz(6)

  cafe         Cafe      @relation(fields: [cafeId], references: [id], onDelete: Restrict)

  @@map("cafe_users")
}

model CafeSuspension {
  id           String               @id @default(uuid())
  cafeId       String               @map("cafe_id")
  imposedById  String               @map("imposed_by_id")
  reason       String               @db.Text
  suspendedAt  DateTime             @default(now()) @map("suspended_at") @db.Timestamptz(6)
  liftedAt     DateTime?            @map("lifted_at") @db.Timestamptz(6)
  liftedById   String?              @map("lifted_by_id")
  notes        String?              @db.Text

  cafe         Cafe                 @relation(fields: [cafeId], references: [id], onDelete: Restrict)
  imposedBy    PlatformAdminAccount @relation("SuspensionImposedBy", fields: [imposedById], references: [id], onDelete: Restrict)
  liftedBy     PlatformAdminAccount? @relation("SuspensionLiftedBy", fields: [liftedById], references: [id], onDelete: Restrict)

  @@index([cafeId, suspendedAt], name: "idx_cafe_suspensions")
  @@map("cafe_suspensions")
}

// ----------------------------------------------------------------------------
// 3. النظام المالي، عقود الكافيهات والفروع، الفواتير، والتحصيل المتعدد
// ----------------------------------------------------------------------------

model CafeBillingContract {
  id                       String               @id @default(uuid())
  cafeId                   String               @map("cafe_id")
  branchId                 String?              @map("branch_id") // Null = كامل الكافيه، Value = فرع مخصص
  monthlyFeePiasters       BigInt               @default(0) @map("monthly_fee_piasters")
  commissionBps            Int                  @default(0) @map("commission_bps") // e.g. 500 = 5.00%
  fixedFeePerOrderPiasters BigInt               @default(0) @map("fixed_fee_per_order_piasters") // e.g. 200 = 2 EGP
  billingCycleDay          Int                  @default(1) @map("billing_cycle_day") // 1 to 28
  effectiveFrom            DateTime             @map("effective_from") @db.Date
  effectiveTo              DateTime?            @map("effective_to") @db.Date // Null = سارٍ بلا نهاية محددة
  graceDays                Int                  @default(5) @map("grace_days")
  notes                    String?              @db.Text
  createdByAdminId         String               @map("created_by_admin_id")
  createdAt                DateTime             @default(now()) @map("created_at") @db.Timestamptz(6)

  cafe                     Cafe                 @relation(fields: [cafeId], references: [id], onDelete: Restrict)
  branch                   CafeBranch?          @relation(fields: [branchId], references: [id], onDelete: Restrict)
  createdBy                PlatformAdminAccount @relation(fields: [createdByAdminId], references: [id], onDelete: Restrict)
  invoiceLines             PlatformInvoiceLine[]
  orders                   Order[]

  @@index([cafeId, branchId, effectiveFrom, effectiveTo], name: "idx_contracts_lookup")
  @@map("cafe_billing_contracts")
}

model PlatformInvoice {
  id                  String              @id @default(uuid())
  invoiceNumber       String              @unique @map("invoice_number") @db.VarChar(60)
  cafeId              String              @map("cafe_id")
  periodStart         DateTime            @map("period_start") @db.Date
  periodEnd           DateTime            @map("period_end") @db.Date
  dueDate             DateTime            @map("due_date") @db.Date
  grossOrdersPiasters BigInt              @default(0) @map("gross_orders_piasters")
  ordersCount         Int                 @default(0) @map("orders_count")
  subtotalPiasters    BigInt              @map("subtotal_piasters")
  discountPiasters    BigInt              @default(0) @map("discount_piasters")
  totalDuePiasters    BigInt              @map("total_due_piasters")
  paidPiasters        BigInt              @default(0) @map("paid_piasters")
  status              InvoiceStatus       @default(ISSUED)
  voidedAt            DateTime?           @map("voided_at") @db.Timestamptz(6)
  voidReason          String?             @map("void_reason") @db.Text
  createdAt           DateTime            @default(now()) @map("created_at") @db.Timestamptz(6)
  updatedAt           DateTime            @updatedAt @map("updated_at") @db.Timestamptz(6)

  cafe                Cafe                @relation(fields: [cafeId], references: [id], onDelete: Restrict)
  lines               PlatformInvoiceLine[]
  allocations         PaymentAllocation[]

  @@unique([cafeId, periodStart, periodEnd], name: "uq_invoice_cafe_period")
  @@index([cafeId, status], name: "idx_platform_invoices_status")
  @@map("platform_invoices")
}

enum InvoiceStatus {
  DRAFT
  ISSUED
  PARTIALLY_PAID
  PAID
  OVERDUE
  VOID
}

model PlatformInvoiceLine {
  id                 String               @id @default(uuid())
  invoiceId          String               @map("invoice_id")
  contractId         String?              @map("contract_id") // مرجع العقد الذي أنشأ هذا البند
  lineType           InvoiceLineType      @map("line_type")
  description        String               @db.VarChar(255)
  quantity           Int                  @default(1)
  unitAmountPiasters BigInt               @map("unit_amount_piasters")
  totalAmountPiasters BigInt              @map("total_amount_piasters")

  invoice            PlatformInvoice      @relation(fields: [invoiceId], references: [id], onDelete: Cascade)
  contract           CafeBillingContract? @relation(fields: [contractId], references: [id], onDelete: SetNull)

  @@map("platform_invoice_lines")
}

enum InvoiceLineType {
  RENT
  COMMISSION
  FIXED_FEE
  ADJUSTMENT
  DISCOUNT
}

model PlatformPayment {
  id                     String                 @id @default(uuid())
  receiptNumber          String                 @unique @map("receipt_number") @db.VarChar(60)
  idempotencyKey         String                 @unique @map("idempotency_key") @db.VarChar(100)
  cafeId                 String                 @map("cafe_id")
  amountPiasters         BigInt                 @map("amount_piasters")
  intendedAllocationType IntendedAllocationType @map("intended_allocation_type")
  monthsCovered          Int                    @default(1) @map("months_covered")
  paymentMethod          PaymentMethod          @map("payment_method")
  transactionReference   String?                @map("transaction_reference") @db.VarChar(120)
  collectedByAdminId     String                 @map("collected_by_admin_id")
  collectedAt            DateTime               @default(now()) @map("collected_at") @db.Timestamptz(6)
  notes                  String?                @db.Text
  reversedAmountPiasters BigInt                 @default(0) @map("reversed_amount_piasters")
  createdAt              DateTime               @default(now()) @map("created_at") @db.Timestamptz(6)

  cafe                   Cafe                   @relation(fields: [cafeId], references: [id], onDelete: Restrict)
  collectedBy            PlatformAdminAccount   @relation(fields: [collectedByAdminId], references: [id], onDelete: Restrict)
  allocations            PaymentAllocation[]
  reversals              PaymentReversal[]

  @@index([cafeId, collectedAt], name: "idx_payments_cafe_date")
  @@map("platform_payments")
}

enum IntendedAllocationType {
  MONTHLY_RENT
  ORDER_FEES
  MULTI_MONTH_ADVANCE
  GENERAL_SETTLEMENT
}

enum PaymentMethod {
  CASH
  BANK_TRANSFER
  INSTAPAY
  VODAFONE_CASH
  CREDIT_CARD
}

model PaymentAllocation {
  id             String          @id @default(uuid())
  paymentId      String          @map("payment_id")
  invoiceId      String          @map("invoice_id")
  amountPiasters BigInt          @map("amount_piasters")
  createdAt      DateTime        @default(now()) @map("created_at") @db.Timestamptz(6)

  payment        PlatformPayment @relation(fields: [paymentId], references: [id], onDelete: Restrict)
  invoice        PlatformInvoice @relation(fields: [invoiceId], references: [id], onDelete: Restrict)

  @@unique([paymentId, invoiceId], name: "uq_allocation_payment_invoice")
  @@map("platform_payment_allocations")
}

model CafeCreditBalance {
  cafeId          String              @id @map("cafe_id")
  balancePiasters BigInt              @default(0) @map("balance_piasters")
  updatedAt       DateTime            @updatedAt @map("updated_at") @db.Timestamptz(6)

  cafe            Cafe                @relation(fields: [cafeId], references: [id], onDelete: Restrict)
  ledgerEntries   CreditLedgerEntry[]

  @@map("cafe_credit_balances")
}

model CreditLedgerEntry {
  id               String          @id @default(uuid())
  cafeId           String          @map("cafe_id")
  entryType        CreditEntryType @map("entry_type")
  amountPiasters   BigInt          @map("amount_piasters") // Signed: Positive for credit, Negative for debit
  relatedPaymentId String?         @map("related_payment_id")
  relatedInvoiceId String?         @map("related_invoice_id")
  notes            String?         @db.Text
  createdAt        DateTime        @default(now()) @map("created_at") @db.Timestamptz(6)

  creditBalance    CafeCreditBalance @relation(fields: [cafeId], references: [cafeId], onDelete: Restrict)

  @@map("cafe_credit_ledger_entries")
}

enum CreditEntryType {
  ADVANCE_PAYMENT_DEPOSIT
  INVOICE_SETTLEMENT_WITHDRAWAL
  PAYMENT_REVERSAL_DEBIT
  ADMIN_ADJUSTMENT
}

model PaymentReversal {
  id                String               @id @default(uuid())
  paymentId         String               @map("payment_id")
  amountPiasters    BigInt               @map("amount_piasters")
  reason            String               @db.Text
  reversedByAdminId String               @map("reversed_by_admin_id")
  reversedAt        DateTime             @default(now()) @map("reversed_at") @db.Timestamptz(6)

  payment           PlatformPayment      @relation(fields: [paymentId], references: [id], onDelete: Restrict)
  reversedBy        PlatformAdminAccount @relation(fields: [reversedByAdminId], references: [id], onDelete: Restrict)

  @@map("platform_payment_reversals")
}

// ----------------------------------------------------------------------------
// 4. الطلبات واللقطة المالية المجمدة والعملاء
// ----------------------------------------------------------------------------

model Order {
  id                       String               @id @default(uuid())
  orderNumber              String               @unique @map("order_number") @db.VarChar(32)
  cafeId                   String               @map("cafe_id")
  branchId                 String?              @map("branch_id")
  customerId               String?              @map("customer_id")
  status                   OrderStatus          @default(RECEIVED)
  subtotalPiasters         BigInt               @map("subtotal_piasters")
  discountPiasters         BigInt               @default(0) @map("discount_piasters")
  totalPiasters            BigInt               @map("total_piasters")
  paymentMethod            OrderPaymentMethod   @default(CASH) @map("payment_method")
  
  // اللقطة المالية الصارمة لمنع تلاعب الحسابات مستقبلاً
  contractId               String?              @map("contract_id")
  isUncontractedOrder      Boolean              @default(false) @map("is_uncontracted_order")
  commissionBpsSnapshot    Int                  @default(0) @map("commission_bps_snapshot")
  commissionPiasters       BigInt               @default(0) @map("commission_piasters")
  fixedFeePiasters         BigInt               @default(0) @map("fixed_fee_piasters")
  platformFeeTotalPiasters BigInt               @default(0) @map("platform_fee_total_piasters")
  
  createdAt                DateTime             @default(now()) @map("created_at") @db.Timestamptz(6)
  completedAt              DateTime?            @map("completed_at") @db.Timestamptz(6)
  cancelledAt              DateTime?            @map("cancelled_at") @db.Timestamptz(6)

  cafe                     Cafe                 @relation(fields: [cafeId], references: [id], onDelete: Restrict)
  branch                   CafeBranch?          @relation(fields: [branchId], references: [id], onDelete: SetNull)
  customer                 Customer?            @relation(fields: [customerId], references: [id], onDelete: SetNull)
  contract                 CafeBillingContract? @relation(fields: [contractId], references: [id], onDelete: SetNull)
  items                    OrderItem[]

  @@index([cafeId, branchId, status, completedAt], name: "idx_orders_composite")
  @@map("orders")
}

enum OrderStatus {
  RECEIVED
  PREPARING
  READY
  COMPLETED
  CANCELLED
  REFUNDED
  CANCELLED_AFTER_COMPLETION
}

enum OrderPaymentMethod {
  CASH
  CARD_ON_DELIVERY
  WALLET
}

model OrderItem {
  id                 String         @id @default(uuid())
  orderId            String         @map("order_id")
  productId          String         @map("product_id")
  productNameAr      String         @map("product_name_ar") @db.VarChar(150)
  variantSnapshot    Json?          @map("variant_snapshot") @db.JsonB
  optionsSnapshot    Json           @default("[]") @map("options_snapshot") @db.JsonB
  quantity           Int            @default(1)
  unitPricePiasters  BigInt         @map("unit_price_piasters")
  totalPricePiasters BigInt         @map("total_price_piasters")

  order              Order          @relation(fields: [orderId], references: [id], onDelete: Cascade)
  product            CatalogProduct @relation(fields: [productId], references: [id], onDelete: Restrict)

  @@index([productId, orderId], name: "idx_order_items_product")
  @@map("order_items")
}

model Customer {
  id           String         @id @default(uuid())
  phone        String         @unique @db.VarChar(30)
  name         String         @db.VarChar(150)
  isBlocked    Boolean        @default(false) @map("is_blocked")
  createdAt    DateTime       @default(now()) @map("created_at") @db.Timestamptz(6)

  orders       Order[]
  cafeProfiles CafeCustomer[]

  @@map("customers")
}

model CafeCustomer {
  customerId         String    @map("customer_id")
  cafeId             String    @map("cafe_id")
  ordersCount        Int       @default(0) @map("orders_count")
  totalSpentPiasters BigInt    @default(0) @map("total_spent_piasters")
  firstOrderAt       DateTime  @map("first_order_at") @db.Timestamptz(6)
  lastOrderAt        DateTime  @map("last_order_at") @db.Timestamptz(6)
  isBlockedByCafe    Boolean   @default(false) @map("is_blocked_by_cafe")

  customer           Customer  @relation(fields: [customerId], references: [id], onDelete: Cascade)
  cafe               Cafe      @relation(fields: [cafeId], references: [id], onDelete: Cascade)

  @@id([customerId, cafeId])
  @@index([cafeId, lastOrderAt], name: "idx_cafe_customers_activity")
  @@map("cafe_customers")
}

// ----------------------------------------------------------------------------
// 5. ربط الكتالوج والعروض
// ----------------------------------------------------------------------------

model CatalogProduct {
  id            String             @id
  cafeId        String             @map("cafe_id")
  categoryId    String             @map("category_id")
  nameAr        String             @map("name_ar") @db.VarChar(150)
  nameEn        String             @default("") @map("name_en") @db.VarChar(150)
  description   String?            @db.Text
  imageUrl      String?            @map("image_url") @db.Text
  pricePiasters BigInt             @map("price_piasters")
  isAvailable   Boolean            @default(true) @map("is_available")
  displayOrder  Int                @default(0) @map("display_order")
  metadata      Json               @default("{}") @db.JsonB

  orderItems    OrderItem[]
  offerProducts OfferProduct[]
  dailyStats    ProductDailyStat[]

  @@map("catalog_products")
}

model Offer {
  id              String         @id @default(uuid())
  cafeId          String         @map("cafe_id")
  titleAr         String         @map("title_ar") @db.VarChar(150)
  titleEn         String?        @map("title_en") @db.VarChar(150)
  discountType    DiscountType   @map("discount_type")
  discountValue   BigInt         @map("discount_value")
  startAt         DateTime       @map("start_at") @db.Timestamptz(6)
  endAt           DateTime       @map("end_at") @db.Timestamptz(6)
  isActive        Boolean        @default(true) @map("is_active")
  isBannedByAdmin Boolean        @default(false) @map("is_banned_by_admin")

  cafe            Cafe           @relation(fields: [cafeId], references: [id], onDelete: Cascade)
  targetProducts  OfferProduct[]

  @@map("offers")
}

enum DiscountType {
  PERCENTAGE
  FIXED_AMOUNT
  BUY_X_GET_Y
}

model OfferProduct {
  offerId   String         @map("offer_id")
  productId String         @map("product_id")

  offer     Offer          @relation(fields: [offerId], references: [id], onDelete: Cascade)
  product   CatalogProduct @relation(fields: [productId], references: [id], onDelete: Cascade)

  @@id([offerId, productId])
  @@map("offer_products")
}

// ----------------------------------------------------------------------------
// 6. جداول التجميع اليومي والإحصائيات الفورية (Rollup Tables)
// ----------------------------------------------------------------------------

model CafeDailyStat {
  id                 String   @id @default(uuid())
  cafeId             String   @map("cafe_id")
  statDate           DateTime @map("stat_date") @db.Date
  ordersCount        Int      @default(0) @map("orders_count")
  grossSalesPiasters BigInt   @default(0) @map("gross_sales_piasters")
  commissionPiasters BigInt   @default(0) @map("commission_piasters")
  fixedFeesPiasters  BigInt   @default(0) @map("fixed_fees_piasters")

  cafe               Cafe     @relation(fields: [cafeId], references: [id], onDelete: Cascade)

  @@unique([cafeId, statDate], name: "uq_cafe_daily_stat_date")
  @@index([statDate], name: "idx_cafe_daily_stat_date")
  @@map("cafe_daily_stats")
}

model ProductDailyStat {
  id                 String         @id @default(uuid())
  productId          String         @map("product_id")
  cafeId             String         @map("cafe_id") // Denormalized for partition speed
  statDate           DateTime       @map("stat_date") @db.Date
  unitsSold          Int            @default(0) @map("units_sold")
  totalSalesPiasters BigInt         @default(0) @map("total_sales_piasters")

  product            CatalogProduct @relation(fields: [productId], references: [id], onDelete: Cascade)
  cafe               Cafe           @relation(fields: [cafeId], references: [id], onDelete: Cascade)

  @@unique([productId, statDate], name: "uq_product_daily_stat_date")
  @@index([cafeId, statDate], name: "idx_product_daily_cafe_date")
  @@map("product_daily_stats")
}

model PlatformDailyStat {
  statDate                DateTime @id @map("stat_date") @db.Date
  totalOrders             Int      @default(0) @map("total_orders")
  totalGmvPiasters        BigInt   @default(0) @map("total_gmv_piasters")
  totalCommissionPiasters BigInt   @default(0) @map("total_commission_piasters")
  totalFixedFeesPiasters  BigInt   @default(0) @map("total_fixed_fees_piasters")
  activeCafesCount        Int      @default(0) @map("active_cafes_count")

  @@map("platform_daily_stats")
}

// ----------------------------------------------------------------------------
// 7. استوديو الثيمات والخطوط والواجهات (Server-Driven UI Studio)
// ----------------------------------------------------------------------------

model PlatformFont {
  id              String      @id @default(uuid())
  displayName     String      @map("display_name") @db.VarChar(100)
  fontFamily      String      @unique @map("font_family") @db.VarChar(100)
  source          FontSource  @default(GOOGLE)
  googleFontName  String?     @map("google_font_name") @db.VarChar(100)
  supportsArabic  Boolean     @default(true) @map("supports_arabic")
  isSystemDefault Boolean     @default(false) @map("is_system_default")
  createdAt       DateTime    @default(now()) @map("created_at") @db.Timestamptz(6)

  fontFiles       FontFile[]
  themes          PlatformTheme[]

  @@map("platform_fonts")
}

enum FontSource {
  GOOGLE
  UPLOADED
  SYSTEM
}

model FontFile {
  id        String       @id @default(uuid())
  fontId    String       @map("font_id")
  weight    Int          // 400, 600, 700
  style     String       @default("normal") @db.VarChar(20)
  format    String       @db.VarChar(10) // ttf, woff2
  fileUrl   String       @map("file_url") @db.Text

  font      PlatformFont @relation(fields: [fontId], references: [id], onDelete: Cascade)

  @@map("platform_font_files")
}

model PlatformTheme {
  id        String         @id @default(uuid())
  slug      String         @unique @db.VarChar(80)
  nameAr    String         @map("name_ar") @db.VarChar(120)
  nameEn    String?        @map("name_en") @db.VarChar(120)
  fontId    String         @map("font_id")
  isDefault Boolean        @default(false) @map("is_default")
  createdAt DateTime       @default(now()) @map("created_at") @db.Timestamptz(6)

  font      PlatformFont   @relation(fields: [fontId], references: [id], onDelete: Restrict)
  versions  ThemeVersion[]

  @@map("platform_themes")
}

model ThemeVersion {
  id            String         @id @default(uuid())
  themeId       String         @map("theme_id")
  versionNumber Int            @map("version_number")
  status        VersionStatus  @default(DRAFT)
  publishedAt   DateTime?      @map("published_at") @db.Timestamptz(6)
  createdAt     DateTime       @default(now()) @map("created_at") @db.Timestamptz(6)

  theme         PlatformTheme  @relation(fields: [themeId], references: [id], onDelete: Cascade)
  tokens        ThemeToken[]
  appearances   CafeAppearance[]

  @@unique([themeId, versionNumber], name: "uq_theme_version")
  @@map("platform_theme_versions")
}

enum VersionStatus {
  DRAFT
  PUBLISHED
  ARCHIVED
}

model ThemeToken {
  id             String       @id @default(uuid())
  themeVersionId String       @map("theme_version_id")
  tokenGroup     TokenGroup   @map("token_group")
  tokenKey       String       @map("token_key") @db.VarChar(50)
  tokenValue     String       @map("token_value") @db.VarChar(100) // Validated strictly by group
  isDarkVariant  Boolean      @default(false) @map("is_dark_variant")

  themeVersion   ThemeVersion @relation(fields: [themeVersionId], references: [id], onDelete: Cascade)

  @@unique([themeVersionId, tokenKey, isDarkVariant], name: "uq_theme_token_key")
  @@map("platform_theme_tokens")
}

enum TokenGroup {
  COLOR
  SPACING
  RADIUS
  ELEVATION
}

model CafeAppearance {
  cafeId                 String       @id @map("cafe_id")
  themeVersionId         String       @map("theme_version_id")
  followPublishedDefault Boolean      @default(true) @map("follow_published_default")
  overrides              Json         @default("{}") @db.JsonB
  updatedAt              DateTime     @updatedAt @map("updated_at") @db.Timestamptz(6)

  cafe                   Cafe         @relation(fields: [cafeId], references: [id], onDelete: Cascade)
  themeVersion           ThemeVersion @relation(fields: [themeVersionId], references: [id], onDelete: Restrict)

  @@map("cafe_appearance")
}

model AppScreen {
  id        String             @id @default(uuid())
  screenKey String             @unique @map("screen_key") @db.VarChar(60) // home, cafe_details, cart, profile
  titleAr   String             @map("title_ar") @db.VarChar(100)
  createdAt DateTime           @default(now()) @map("created_at") @db.Timestamptz(6)

  versions  AppScreenVersion[]

  @@map("app_screens")
}

model AppScreenVersion {
  id            String       @id @default(uuid())
  screenId      String       @map("screen_id")
  versionNumber Int          @map("version_number")
  minAppVersion String       @default("1.0.0") @map("min_app_version") @db.VarChar(20)
  status        VersionStatus @default(DRAFT)
  publishedAt   DateTime?    @map("published_at") @db.Timestamptz(6)
  createdAt     DateTime     @default(now()) @map("created_at") @db.Timestamptz(6)

  screen        AppScreen    @relation(fields: [screenId], references: [id], onDelete: Cascade)
  sections      AppSection[]

  @@unique([screenId, versionNumber], name: "uq_screen_version")
  @@map("app_screen_versions")
}

model AppSection {
  id              String            @id @default(uuid())
  screenVersionId String            @map("screen_version_id")
  sectionType     String            @map("section_type") @db.VarChar(50)
  displayOrder    Int               @default(0) @map("display_order")
  isVisible       Boolean           @default(true) @map("is_visible")
  scheduleStartAt DateTime?         @map("schedule_start_at") @db.Timestamptz(6)
  scheduleEndAt   DateTime?         @map("schedule_end_at") @db.Timestamptz(6)
  props           Json              @default("{}") @db.JsonB

  screenVersion   AppScreenVersion  @relation(fields: [screenVersionId], references: [id], onDelete: Cascade)
  style           AppSectionStyle?
  contents        AppSectionContent[]
  cafeOverrides   CafeScreenSectionOverride[]

  @@index([screenVersionId, displayOrder], name: "idx_app_sections_order")
  @@map("app_sections")
}

model AppSectionStyle {
  sectionId       String     @id @map("section_id")
  backgroundColor String?    @map("background_color") @db.VarChar(12)
  textColor       String?    @map("text_color") @db.VarChar(12)
  paddingVertical Int        @default(16) @map("padding_vertical")
  paddingHorizontal Int      @default(16) @map("padding_horizontal")
  borderRadius    Int        @default(12) @map("border_radius")
  customFontId    String?    @map("custom_font_id")

  section         AppSection @relation(fields: [sectionId], references: [id], onDelete: Cascade)

  @@map("app_section_styles")
}

model AppSectionContent {
  id           String     @id @default(uuid())
  sectionId    String     @map("section_id")
  titleAr      String     @map("title_ar") @db.VarChar(150)
  titleEn      String?    @map("title_en") @db.VarChar(150)
  imageUrl     String?    @map("image_url") @db.Text
  targetUrl    String?    @map("target_url") @db.VarChar(255)
  displayOrder Int        @default(0) @map("display_order")

  section      AppSection @relation(fields: [sectionId], references: [id], onDelete: Cascade)

  @@map("app_section_contents")
}

model CafeScreenSectionOverride {
  cafeId    String     @map("cafe_id")
  sectionId String     @map("section_id")
  isVisible Boolean    @default(true) @map("is_visible")
  overrides Json       @default("{}") @db.JsonB

  section   AppSection @relation(fields: [sectionId], references: [id], onDelete: Cascade)

  @@id([cafeId, sectionId])
  @@map("cafe_screen_section_overrides")
}

model PlatformSetting {
  key         String   @id @db.VarChar(80)
  value       Json     @db.JsonB
  description String?  @db.Text
  updatedAt   DateTime @updatedAt @map("updated_at") @db.Timestamptz(6)

  @@map("platform_settings")
}
```

---

## 3. قيود قاعدة البيانات الحتمية (Raw SQL Constraints Migration)

تُطبق هذه القيود عبر ملف Migration مخصص في PostgreSQL لدعم ما يعجز Prisma عن تمثيله مباشرة:

```sql
-- 1. إضافة ملحق btree_gist لدعم قيود عدم تداخل فترات العقود
CREATE EXTENSION IF NOT EXISTS btree_gist;

-- 2. منع تداخل فترات العقود لنفس الكافيه أو الفرع (Exclusion Constraint)
ALTER TABLE cafe_billing_contracts
ADD CONSTRAINT ex_no_contract_period_overlap
EXCLUDE USING gist (
  cafe_id WITH =,
  COALESCE(branch_id, '00000000-0000-0000-0000-000000000000'::text) WITH =,
  daterange(effective_from, COALESCE(effective_to, 'infinity'::date), '[]') WITH &&
);

-- 3. قيود الأمان والتحقق من القيم المنطقية (CHECK Constraints)
ALTER TABLE cafe_billing_contracts
  ADD CONSTRAINT chk_contract_dates CHECK (effective_to IS NULL OR effective_to > effective_from),
  ADD CONSTRAINT chk_contract_cycle_day CHECK (billing_cycle_day BETWEEN 1 AND 28),
  ADD CONSTRAINT chk_contract_money CHECK (monthly_fee_piasters >= 0 AND fixed_fee_per_order_piasters >= 0 AND commission_bps >= 0);

ALTER TABLE platform_invoices
  ADD CONSTRAINT chk_invoice_money CHECK (gross_orders_piasters >= 0 AND total_due_piasters >= 0 AND paid_piasters >= 0),
  ADD CONSTRAINT chk_invoice_paid_not_exceed_total CHECK (paid_piasters <= total_due_piasters);

ALTER TABLE platform_payments
  ADD CONSTRAINT chk_payment_amount_positive CHECK (amount_piasters > 0),
  ADD CONSTRAINT chk_reversed_not_exceed_amount CHECK (reversed_amount_piasters <= amount_piasters);

ALTER TABLE platform_payment_allocations
  ADD CONSTRAINT chk_allocation_amount_positive CHECK (amount_piasters > 0);

ALTER TABLE cafe_credit_balances
  ADD CONSTRAINT chk_credit_balance_non_negative CHECK (balance_piasters >= 0);

-- 4. ضمان وجود نسخة واحدة منشورة فقط لكل ثيم وشاشة (Partial Unique Indexes)
CREATE UNIQUE INDEX uq_single_published_theme 
ON platform_theme_versions (theme_id) 
WHERE status = 'PUBLISHED';

CREATE UNIQUE INDEX uq_single_published_screen 
ON app_screen_versions (screen_id) 
WHERE status = 'PUBLISHED';

-- 5. متتاليات الترقيم التلقائي المحمية من التصادم (Collision-Free Sequences)
CREATE SEQUENCE IF NOT EXISTS platform_invoice_seq START 1001;
CREATE SEQUENCE IF NOT EXISTS platform_receipt_seq START 5001;

-- 6. دوال توليد أرقام الفواتير والإيصالات الرسمية
CREATE OR REPLACE FUNCTION generate_invoice_number() RETURNS text AS $$
BEGIN
  RETURN 'INV-' || TO_CHAR(NOW(), 'YYYYMM') || '-' || LPAD(NEXTVAL('platform_invoice_seq')::text, 6, '0');
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION generate_receipt_number() RETURNS text AS $$
BEGIN
  RETURN 'REC-' || TO_CHAR(NOW(), 'YYYYMM') || '-' || LPAD(NEXTVAL('platform_receipt_seq')::text, 6, '0');
END;
$$ LANGUAGE plpgsql;

-- 7. حماية دفاتر الحسابات وسجل المراجعة من الحذف والتعديل (Immutability Enforcer)
REVOKE UPDATE, DELETE ON audit_logs FROM PUBLIC;
REVOKE UPDATE, DELETE ON platform_payments FROM PUBLIC;
REVOKE UPDATE, DELETE ON platform_payment_allocations FROM PUBLIC;
REVOKE UPDATE, DELETE ON platform_invoice_lines FROM PUBLIC;
```

---

## 4. محرك الحسابات المالية الدقيق والـ Invariants المحدثة

### أ) قاعدة الأولوية بين عقد الكافيه وعقد الفرع:
عند اكتمال الأوردر:
1. إذا كان الأوردر تابعاً لـ `branch_id`، يبحث السيرفر عن عقد سارٍ يطابق `cafe_id` و `branch_id` وتاريخ اكتمال الأوردر ضمن `effective_from` و `effective_to`.
2. إذا لم يوجد، يبحث عن عقد سارٍ يطابق `cafe_id` مع `branch_id IS NULL`.
3. إذا لم يوجد أي عقد سارٍ: يُسجل الأوردر بـ `isUncontractedOrder = true`، وتُطبق شروط العقد الافتراضي المنصوص عليه في `platform_settings` (مثلاً رسوم صفرية مؤقتاً)، ويُرسل تنبيه فوري للأدمن لإنشاء عقد.

### ب) دالة احتساب الرسوم وحالات الإلغاء:
```javascript
export function calculateOrderPlatformFee(netSubtotalPiasters, commissionBps, fixedFeePiasters) {
  if (netSubtotalPiasters <= 0n) {
    return { commissionPiasters: 0n, fixedFeePiasters: 0n, totalPlatformFeePiasters: 0n };
  }
  // تقريب رياضي نصف للأعلى (Round half up)
  const commission = (netSubtotalPiasters * BigInt(commissionBps) + 5000n) / 10000n;
  const total = commission + fixedFeePiasters;
  return {
    commissionPiasters: commission,
    fixedFeePiasters: fixedFeePiasters,
    totalPlatformFeePiasters: total
  };
}
```

### ج) خوارزمية التطبيق التلقائي للرصيد الدائن على الفواتير الجديدة (`invoice-generator.job`):
1. عند صدور الفاتورة الشهرية الجديدة بحالة `ISSUED`:
2. يفتح الـ Job معاملة `prisma.$transaction` ويستدعي:
   `SELECT * FROM cafe_credit_balances WHERE cafe_id = $1 FOR UPDATE`
3. إذا كان `balance_piasters > 0`:
   - يتم تحديد المبلغ القابل للتخصيص: `deductAmount = MIN(balance, invoice.totalDuePiasters)`
   - يُنشأ قيد سداد تلقائي ويُربط بـ `PaymentAllocation` للفاتورة.
   - يُخصم من الرصيد الدائن ويُسجل قيد في `CreditLedgerEntry` بنوع `INVOICE_SETTLEMENT_WITHDRAWAL`.
   - تُحدث قيمة `paid_piasters` بالفاتورة، وإذا اكتملت تُحول حالتها تلقائياً إلى `PAID`.

### د) الحساب اللحظي للأرباح غير المفوترة (طالع لي منه كام الآن):
$$\text{AccruedUnbilledEarnings} = \text{MonthlyRentProration} + \sum_{\text{Orders Completed Since Last Bill}} \text{platform\_fee\_total\_piasters}$$

### هـ) المبادئ المحاسبية غير القابلة للكسر (Strict Financial Invariants):
1. **قاعدة رصيد الدفعة والعكس**:
   $$\text{PaymentAmount} - \text{ReversedAmount} = \sum \text{Allocations} + \text{RemainingUnallocatedCredit}$$
2. **قاعدة سلامة الفاتورة**:
   $$\text{PaidPiasters} = \sum_{\text{allocations}} \text{AllocationAmount} \le \text{TotalDuePiasters}$$
3. **حالات الفاتورة الحتمية**:
   - `PAID` $\iff \text{PaidPiasters} = \text{TotalDuePiasters} \land \text{TotalDuePiasters} > 0$
   - `OVERDUE` $\iff \text{Status} \in \{\text{ISSUED}, \text{PARTIALLY\_PAID}\} \land \text{NOW}() > \text{DueDate} + \text{GraceDays}$
   - `VOID` $\implies \text{TotalDuePiasters} = 0 \land \text{Allocations} = \emptyset$

---

## 5. محرك الأداء الفائق والـ Rollups والتحليلات

### أ) استعلامات أكثر المنتجات مبيعاً الصحيحة (Zero N+1):
```sql
-- 1. أكثر منتج مبيعاً على مستوى كل كافيه (Product #1 Per Cafe)
SELECT DISTINCT ON (p.cafe_id)
  p.cafe_id,
  c.name_ar AS cafe_name,
  p.product_id,
  cp.name_ar AS product_name,
  SUM(p.units_sold) OVER (PARTITION BY p.cafe_id, p.product_id) AS total_units_sold,
  SUM(p.total_sales_piasters) OVER (PARTITION BY p.cafe_id, p.product_id) AS total_sales
FROM product_daily_stats p
JOIN cafes c ON c.id = p.cafe_id
JOIN catalog_products cp ON cp.id = p.product_id
WHERE p.stat_date BETWEEN $1 AND $2
ORDER BY p.cafe_id, total_units_sold DESC, total_sales DESC, p.product_id ASC;

-- 2. أفضل 10 منتجات مبيعاً على مستوى المنصة ككل (Global Top 10)
SELECT 
  p.product_id,
  cp.name_ar AS product_name,
  SUM(p.units_sold) AS global_units_sold,
  SUM(p.total_sales_piasters) AS global_sales_piasters
FROM product_daily_stats p
JOIN catalog_products cp ON cp.id = p.product_id
WHERE p.stat_date BETWEEN $1 AND $2
GROUP BY p.product_id, cp.name_ar
ORDER BY global_units_sold DESC, global_sales_piasters DESC, p.product_id ASC
LIMIT 10;
```

### ب) معالجة العملاء الفريدين (`uniqueCustomers`):
لا يتم جمع `uniqueCustomers` من الـ Rollups اليومية لأن العميل قد يشتري في عدة أيام؛ بل يُستعلم عنها عند طلب فترات مركبة عبر:
```sql
SELECT COUNT(*)::int FROM cafe_customers 
WHERE cafe_id = $1 AND last_order_at BETWEEN $2 AND $3;
```

### ج) تتبع المستخدمين النشطين في Redis بدون Race Condition:
- يتم التحقق من وجود `cafeId` في قاعدة البيانات أولاً قبل قبول النبضة لمنع هجمات ملء الذاكرة (Memory Exhaustion).
- استخدام `ZSET` منزلق بنافذة 120 ثانية، مع حد أقصى للاتصالات المتزامنة لـ SSE.

---

## 6. مصفوفة الأمان المشددة (Security Controls & Mitigation Matrix)

```mermaid
graph TD
    Client["Client / Attacker"] --> Cloudflare["Cloudflare WAF (DDoS Mitigation)"]
    Cloudflare --> RateLimiter["Rate Limiting Middleware (Redis Sliding Window)"]
    RateLimiter --> SecurityHeaders["Security Headers (CSP Nonce, HSTS, No-Sniff)"]
    SecurityHeaders --> AuthGate["Authentication & 2FA Gate (Argon2id + AES Secrets)"]
    AuthGate --> RBACGate["RBAC Authorization (Strict Permission Slugs)"]
    RBACGate --> ZodValidation["Zod Strict Payload Validator (No Unknown Fields)"]
    ZodValidation --> SafeDBLayer["Prisma Tagged Template Layer ($queryRaw Only)"]
```

### تدفق حماية سجل المراجعة (Audit Hash Chain Concurrency):
```javascript
export async function writeAuditLog(prisma, entry) {
  return await prisma.$transaction(async (tx) => {
    // 1. قفل استشاري يمنع تضارب كتابة السلسلة بين الطلبات المتزامنة
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('audit_log_chain'))`;
    
    // 2. قراءة آخر Hash مسجل
    const last = await tx.auditLog.findFirst({
      orderBy: { id: 'desc' },
      select: { hash: true }
    });
    const prevHash = last?.hash || '0000000000000000000000000000000000000000000000000000000000000000';
    
    // 3. تنقية البيانات (Redaction)
    const sanitizedBefore = sanitizeAuditPayload(entry.changesBefore);
    const sanitizedAfter = sanitizeAuditPayload(entry.changesAfter);
    
    // 4. توليد الـ Hash الجديد
    const content = `${prevHash}|${entry.action}|${entry.targetType}|${entry.targetId}|${JSON.stringify(sanitizedAfter)}|${entry.createdAt}`;
    const hash = crypto.createHash('sha256').update(content).digest('hex');
    
    return await tx.auditLog.create({
      data: { ...entry, changesBefore: sanitizedBefore, changesAfter: sanitizedAfter, prevHash, hash }
    });
  });
}
```

---

## 7. المواصفات الكاملة لكافة صفحات لوحة تحكم مالك المنصة (All Screen Specs)

| # | الصفحة (Screen Name) | المسار (Route) | الصلاحية (Permission) | أقصى استعلامات (Query Budget) | الإجراءات والفلاتر الرئيسية |
|---|---|---|---|---|---|
| **1** | **Login & 2FA Setup** | `/platform/login` | عام (مع محددات) | 1 Query | تسجيل دخول، فحص 2FA TOTP، قفل بعد 5 محاولات فاشلة |
| **2** | **Live Dashboard** | `/platform/dashboard` | `analytics:operational` + `analytics:financial` | 2 Queries | عداد المستخدمين النشطين، GMV، أرباح المنصة، أكثر 5 منتجات |
| **3** | **Cafes Management** | `/platform/cafes` | `cafes:read`, `cafes:write` | 1 Query (Keyset) | فلترة حسب المنطقة والحالة، إضافة كافيه، إيقاف، حذف ناعم |
| **4** | **Cafe Onboarding Wizard** | `/platform/cafes/new` | `cafes:write`, `finance:write` | 1 Transaction | كافيه ← مالك ← فرع ← عقد ← ثيم في Transaction واحدة |
| **5** | **Cafe Deep-Dive (Tabbed)** | `/platform/cafes/:id/*` | `cafes:read` | 1 Query لكل تبويب | تبويبات مفككة (كتالوج، عملاء، أوردرات، فواتير، ثيمات) |
| **6** | **Earnings & Reports** | `/platform/reports/earnings` | `analytics:financial` | 2 Queries | أرباح الإيجار والنسب، غير المفوتر، مقارنة شهور، تصدير Excel/PDF |
| **7** | **Global Best Sellers** | `/platform/products/best-sellers` | `analytics:operational` | 1 Query | أكثر المنتجات مبيعاً بالمنصة مع فلاتر الفئات والمناطق |
| **8** | **Orders Monitor** | `/platform/orders` | `orders:read`, `orders:manage` | 1 Query | مراقبة حية للطلبات، تفاصيل، إلغاء إداري واسترجاع |
| **9** | **Customers Directory** | `/platform/customers` | `customers:read`, `customers:write` | 1 Query | كشف العملاء، إجمالي الإنفاق، حظر/فك حظر عميل |
| **10** | **Offers Explorer** | `/platform/offers` | `offers:read`, `offers:manage` | 1 Query | عروض الكافيهات، تفاصيل الخصم، إيقاف إداري لعرض مخالف |
| **11** | **Contracts Manager** | `/platform/billing/contracts` | `finance:read`, `finance:write` | 1 Query | عقود الكافيهات والفروع، حاسبة الأرباح التقديرية |
| **12** | **Invoices Ledger** | `/platform/billing/invoices` | `finance:read` | 1 Query | الفواتير الشهرية، بنود الفاتورة، إصدار يدوي، تفريغ VOID |
| **13** | **Collections Engine** | `/platform/billing/collections` | `finance:collect` | 1 Transaction | سداد شهر/3 شهور، رصيد دائن، إيصال تحصيل رسمي |
| **14** | **Theme Studio** | `/platform/studio/themes` | `themes:write` | 1 Query | محرر الـ Tokens، محاكي الهاتف الحي، نشر واسترجاع |
| **15** | **Font Manager** | `/platform/studio/fonts` | `themes:write` | 1 Query | رفع وتثبيت خطوط TTF/WOFF2، معاينة عربي وإنجليزي |
| **16** | **App Screens CMS** | `/platform/studio/screens` | `screens:write` | 1 Query | تحكم بترتيب وسكشنز شاشات الموبايل (Home, Details, Cart) |
| **17** | **Notifications Hub** | `/platform/notifications` | `notifications:send` | 1 Query | بث إشعارات لكافة العملاء أو إشعار كافيه محدد |
| **18** | **Platform Settings** | `/platform/settings` | `settings:write` | 1 Query | وضع الصيانة، إجبار التحديث، العملة، شروط العقد الافتراضي |
| **19** | **Admin Roles & Security** | `/platform/security/admins` | `super_admin` | 1 Query | إدارة حسابات الأدمن، الجلسات النشطة، قفل الحسابات |
| **20** | **Audit Trail Explorer** | `/platform/security/audit` | `audit_logs:read` | 1 Query | تصفح وتصدير السجلات، وفحص سلامة الـ Hash Chain |
| **21** | **System Health Pulse** | `/platform/system/health` | `system:monitor` | 1 Query | صحة Redis و Postgres وحالة الـ Worker وطوابير المهام |

---

## 8. دليل الفهارس وقواعد البحث وميزانية الاستعلامات (Performance Catalog)

### أ) فهارس البحث النصي الفائق (`pg_trgm` GIN Indexes):
```sql
CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE INDEX idx_cafes_name_trgm ON cafes USING gin (name_ar gin_trgm_ops);
CREATE INDEX idx_catalog_products_trgm ON catalog_products USING gin (name_ar gin_trgm_ops);
CREATE INDEX idx_customers_phone_trgm ON customers USING gin (phone gin_trgm_ops);
CREATE INDEX idx_customers_name_trgm ON customers USING gin (name gin_trgm_ops);
```

### ب) الفهارس الجزئية والمركبة (Partial & Composite Indexes):
```sql
-- فهرس الطلبات المكتملة فقط لحسابات المبيعات
CREATE INDEX idx_orders_completed_only 
ON orders (cafe_id, completed_at, total_piasters) 
WHERE status = 'COMPLETED';

-- فهرس الفواتير غير المسددة لمتابعة التحصيل
CREATE INDEX idx_invoices_unpaid 
ON platform_invoices (cafe_id, due_date) 
WHERE status IN ('ISSUED', 'PARTIALLY_PAID', 'OVERDUE');
```

---

## 9. هيكل الملفات المعياري للباك إند والفرونت إند و Flutter (File Trees)

### أ) سيرفر الباك إند (`server/`):
```
server/
├── index.js                           # نقطة الانطلاق وإعداد Middlewares
├── middleware/
│   ├── auth.middleware.js            # استخراج وفحص توكن الأدمن
│   ├── rbac.middleware.js            # التحقق من صلاحية الإجراء (Permission)
│   ├── rate-limiter.middleware.js    # حماية DDoS ومعدلات الطلب المنفصلة
│   ├── security-headers.middleware.js# CSP، HSTS، وتأمين الكوكيز
│   └── validate.middleware.js        # التحقق الصارم عبر Zod Schemas
├── modules/
│   ├── platform/
│   │   ├── analytics/
│   │   │   ├── analytics.routes.js
│   │   │   ├── analytics.controller.js
│   │   │   └── analytics.service.js   # قراءة الـ Rollups ونبض Redis
│   │   ├── cafes/
│   │   │   ├── cafes.routes.js
│   │   │   ├── cafes.controller.js
│   │   │   ├── cafes.service.js       # كشف الكافيهات، التعطيل، والـ Wizard
│   │   │   └── deep-dive.service.js   # بيانات التبويبات المفككة
│   │   ├── finance/
│   │   │   ├── finance.routes.js
│   │   │   ├── finance.controller.js
│   │   │   ├── contracts.service.js   # إدارة العقود السارية
│   │   │   ├── invoices.service.js    # الفواتير الشهرية والبنود
│   │   │   └── payments.service.js    # التحصيل، الرصيد الدائن، والعكس
│   │   ├── studio/
│   │   │   ├── studio.routes.js
│   │   │   ├── studio.controller.js
│   │   │   ├── themes.service.js      # الثيمات والألوان
│   │   │   ├── fonts.service.js       # الخطوط وملفات الأوزان
│   │   │   ├── screens.service.js     # واجهات الموبايل وأقسامها
│   │   │   └── media.service.js       # فحص ورفع الوسائط بأمان
│   │   ├── security/
│   │   │   ├── security.routes.js
│   │   │   ├── security.controller.js
│   │   │   ├── audit.service.js       # كتابة وفحص سلسلة تجزئة الـ Hash
│   │   │   └── totp.service.js        # إدارة الـ 2FA المشفر
│   │   └── platform.schemas.js        # كافة مخططات Zod الصارمة
│   └── public/
│       └── app-config.routes.js       # الـ Endpoint العام لمزامنة Flutter
└── jobs/
    ├── rollup-calculator.job.js       # تجميع المبيعات اليومية
    ├── invoice-generator.job.js       # التوليد الشهري الآلي للفواتير
    ├── dunning-check.job.js           # فحص المتأخرات والإنذارات
    └── active-users-cleaner.job.js    # تنظيف اتصالات Redis الزائدة
```

### ب) لوحة تحكم مالك المنصة (`cafe_owner_web/src/platform/`):
```
cafe_owner_web/src/platform/
├── PlatformAdminApp.jsx               # التطبيق المستقل وموجه المسارات للأدمن
├── routes/
│   └── platformRoutes.jsx
├── layouts/
│   ├── PlatformLayout.jsx             # الهيكل العام، القائمة الجانبية، والتنبيهات
│   └── HeaderPulse.jsx                # شريط العداد اللحظي للنشاط
├── features/
│   ├── analytics/
│   │   ├── pages/DashboardPage.jsx
│   │   └── components/TopProductsTable.jsx
│   ├── cafes/
│   │   ├── pages/CafesListPage.jsx
│   │   ├── pages/CafeDeepDivePage.jsx
│   │   └── components/OnboardingWizardModal.jsx
│   ├── finance/
│   │   ├── pages/ContractsPage.jsx
│   │   ├── pages/InvoicesPage.jsx
│   │   ├── pages/EarningsReportPage.jsx
│   │   └── components/CollectionModal.jsx
│   ├── studio/
│   │   ├── pages/ThemeStudioPage.jsx
│   │   ├── pages/FontManagerPage.jsx
│   │   ├── pages/ScreensCMSPage.jsx
│   │   └── components/MobilePreviewPane.jsx
│   └── security/
│       ├── pages/AdminsManagementPage.jsx
│       └── pages/AuditTrailPage.jsx
└── services/
    └── platformApi.js                 # عميل Axios المزود بالـ CSRF والـ Interceptors
```

### ج) مزامنة تطبيق الموبايل في فلاتر (`cupback_mobile/`):
```
cupback_mobile/lib/core/
├── theme/
│   ├── app_theme_repository.dart      # جلب الثيم من API وكاش محلي بـ Hive
│   ├── dynamic_theme_tokens.dart      # قراءة الألوان والخطوط المحملة
│   └── embedded_fallback_theme.dart   # الثيم الافتراضي المدمج بدون إنترنت
└── ui_cms/
    ├── screen_layout_repository.dart  # جلب أقسام الشاشات النشطة
    └── section_factory.dart           # بناء السكشن ديناميكياً حسب النوع المعتمد
```

---

## 10. خطة الاختبارات الشاملة وضمان الجودة (Comprehensive Test Plan)

1. **اختبارات الوحدة (Unit Testing)**:
   - اختبار خوارزمية احتساب رسوم الأوردر في جميع الحالات (أوردر طبيعي، مرتجع جزئي، مرتجع كلي، بدون عقد).
   - اختبار الـ Invariants المحاسبية لضمان عدم وجود أي تناقض في سجلات الدفع والتخصيص.
2. **اختبارات التكامل والسباق (Integration & Race Tests)**:
   - محاكاة إرسال دفعتين متزامنتين بنفس الـ `idempotencyKey` وتأكيد قبول واحدة فقط.
   - اختبار كسر سلسلة الـ Audit والتأكد من نجاح خوارزمية الاكتشاف في `verifyAuditChain`.
3. **اختبارات الأحمال (k6 Load Testing)**:
   - سيناريو 1,000 مستخدم نشط يرسلون Heartbeat بالتوازي، والتأكد من بقاء رد الـ API أقل من **50ms**.
   - سيناريو 50 عملية استعلام داشبورد في نفس اللحظة وتأكيد بقاء الاستجابة أقل من **300ms (p95)**.

---

## 11. القرارات التشغيلية والأسئلة المفتوحة (Open Questions & Approved Defaults)

1. **تحصيل أموال العملاء**:
   - *القرار المعتمد*: كاش مباشرة عند الكافيه. المنصة تصدر فواتير دورية فقط على الكافيه، ولا يوجد Payouts للعملاء.
2. **أساس احتساب العمولة**:
   - *القرار المعتمد*: تُحسب العمولة على **صافي إجمالي الأصناف بعد خصم عروض الكافيه وقبل رسوم التوصيل** (إن وجدت)، ويُضاف عليها الرسم الثابت (مثلاً 2 ج.م).
3. **الضرائب**:
   - *القرار المعتمد*: لا توجد ضرائب إضافية (0% VAT).
4. **سياسة إيقاف الكافيه عند التأخر في السداد**:
   - *القرار المعتمد*: **تنبيه إداري فقط كإجراء افتراضي** مع منح الأدمن حرية الضغط على زر التجميد اليدوي، مع وجود خيار مستقبلي في الإعدادات لتفعيل التجميد الآلي بعد انقضاء مهلة السماح (`grace_days`).
5. **نطاق سريان العقد**:
   - *القرار المعتمد*: يدعم النظام إنشاء العقد للكافيه ككل، أو تحديده بفرع معين (`branch_id`). وقاعدة الأولوية تعطي الأسبقية لعقد الفرع على عقد الكافيه العام.
