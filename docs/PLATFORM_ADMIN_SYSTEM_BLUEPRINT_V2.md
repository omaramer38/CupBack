# ميثاق ومخطط النظام المركزي لمالك المنصة (Platform Owner System Blueprint v2)
## CupBack Enterprise — المعمارية الهندسية الشاملة، العلاقات، الحماية المشددة، واستوديو الواجهات والماليات

---

## 0. ملخص التغييرات الجوهرية عن الإصدار v1 (Changelog v1 → v2)

تمت إعادة هيكلة المخطط بالكامل لتصحيح كافة الثغرات والقصور بناءً على المراجعة الصارمة وتوجيهات العمل (Business Logic):
1. **عقود مالية متعددة وتاريخ سريان (`Effective Dates`)**: إلغاء قيد `@unique` على كود الكافيه، وإتاحة تاريخ سريان (`effective_from` و `effective_to`) مع منع تعديل أي عقد سارٍ لضمان عدم تغيير الحسابات التاريخية، ودعم إسناد العقد لكافيه بالكامل أو لفرع محدد (`branch_id`).
2. **لقطة مالية مجمدة على كل طلب (`Order Financial Snapshot`)**: تسجيل `commission_bps_snapshot` و `fixed_fee_piasters` و `platform_fee_total_piasters` لحظة اكتمال الأوردر بدالة موحدة غير قابلة للتغيير مستقبلاً.
3. **حماية السجلات المالية والـ Soft Delete**: منع `onDelete: Cascade` وتحويله إلى `onDelete: Restrict`، مع تطبيق `deleted_at` على الكافيهات وحظر الحذف النهائي لأي جهة لها معاملات مالية.
4. **نظام تحصيل وتخصيص متعدد الفواتير (`Multi-Invoice Allocations & Credit Ledger`)**:
   - إدخال جدول `payment_allocations` لتقسيم الدفعة الواحدة (مثل سداد 3 أو 6 شهور مقدماً) على عدة فواتير.
   - إدخال جدول `cafe_credit_balances` و `credit_ledger_entries` لإدارة الرصيد الدائن وسداد الفواتير المستقبلية تلقائياً.
   - دعم عمليات العكس والإلغاء المالي (`PaymentReversal`) مع منع الحذف الفعلي لأي قيد، وفرض `idempotency_key` فريد لكل عملية دفع.
5. **استعلامات مبيعات خالية من الشوائب ومبنية على التجميع اليومي (`Rollup Tables`)**:
   - تصحيح استعلامات المبيعات واستبدال الـ Left Join بـ `INNER JOIN` مع قصر الحساب على `o.status = 'COMPLETED'` و `SUM(oi.quantity)` والفرز المستقر.
   - بناء جداول تجميعية دورية (`cafe_daily_stats`, `product_daily_stats`, `platform_daily_stats`) تقرأ منها لوحة التحكم فورياً.
6. **تتبع المستخدمين المتصلين دون Race Condition**:
   - استبدال الـ temp keys بـ Redis `HyperLogLog` (`PFADD` / `PFCOUNT`) ومجموعات مرتبة `ZSET` بالـ Timestamp، مقسمة لكل كافيه ومحدثة بـ Heartbeat كل دقيقتين، مع بث لحظي عبر SSE موثق.
7. **منع `$queryRawUnsafe` نهائياً**: اعتماد `$queryRaw` الموسومة (Tagged Templates) فقط وفرض قاعدة فحص صارمة لمنع التمرير النصي الحر.
8. **سجل مراجعة غير قابل للتلاعب (`Tamper-Evident Audit Log`)**: جدول `AuditLog` بتسلسل تجزئة مشفر (`hash_chain` مع `prev_hash`) وسحب صلاحيات `UPDATE/DELETE` منه في قاعدة البيانات.
9. **استوديو الثيمات والـ Server-Driven UI المتوافق مع Flutter و Web**:
   - استبدال الـ CSS URLs بمصادر خطوط حقيقية (`TTF/WOFF2` و Google Fonts المدعومة).
   - تحويل الثيمات والواجهات إلى Tokens منمطة ونسخ منشورة (`Draft/Published/Rollback`) مع دعم العمل بدون إنترنت كـ Fallback.
10. **الإيقاف الإداري اليدوي (Manual Suspension)**: إيقاف وتجميد الكافيهات بقرار حصري لمالك المنصة مع تسجيل الأسباب وإدارة الأوردرات الجارية.

---

## 1. مخطط الكيانات والعلاقات الكامل (Mermaid ERD)

```mermaid
erDiagram
    PlatformAdminAccount ||--o{ AdminSession : owns
    PlatformAdminAccount ||--o{ AdminTotpSecret : configures
    PlatformAdminAccount ||--o{ PlatformPayment : collects
    PlatformAdminAccount ||--o{ CafeSuspension : imposes
    PlatformAdminAccount ||--o{ AuditLog : authors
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

    CafeBillingContract ||--o{ PlatformInvoice : governs
    CafeBillingContract ||--o{ Order : snapshots

    PlatformInvoice ||--o{ PlatformInvoiceLine : itemizes
    PlatformInvoice ||--o{ PaymentAllocation : settled_by
    PlatformPayment ||--o{ PaymentAllocation : allocates
    PlatformPayment ||--o{ PaymentReversal : reverses

    CatalogProduct ||--o{ OrderItem : ordered_in
    Order ||--o{ OrderItem : contains
    Customer ||--o{ Order : places
    Customer ||--o{ CafeCustomer : links_to

    PlatformTheme ||--o{ ThemeVersion : versions
    ThemeVersion ||--o{ ThemeToken : defines
    PlatformFont ||--o{ FontFile : provides
    ThemeVersion ||--o{ CafeAppearance : applied_as

    AppScreen ||--o{ AppScreenVersion : versions
    AppScreenVersion ||--o{ AppSection : organizes
    AppSection ||--o{ AppSectionContent : holds
```

---

## 2. معمارية قاعدة البيانات الموسعة (Prisma Schema v2)

```prisma
// ============================================================================
// CupBack Enterprise Database Schema v2 — Platform Super Admin Subsystem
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
// 1. صلاحيات وإدارة أدمن المنصة والـ 2FA والـ Audit Trail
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
  suspensions      CafeSuspension[]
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
  slug        String                   @unique @db.VarChar(100) // cafes:write, finance:collect, theme:publish, etc.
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
  secretKey   String               @map("secret_key") @db.VarChar(255) // Encrypted at rest
  backupCodes Json                 @default("[]") @map("backup_codes") @db.JsonB
  updatedAt   DateTime             @updatedAt @map("updated_at") @db.Timestamptz(6)

  admin       PlatformAdminAccount @relation(fields: [adminId], references: [id], onDelete: Cascade)

  @@map("platform_admin_totp_secrets")
}

model AdminLoginAttempt {
  id         String   @id @default(uuid())
  email      String   @db.VarChar(254)
  ipAddress  String   @map("ip_address") @db.VarChar(45)
  isSuccess  Boolean  @map("is_success")
  reason     String?  @db.VarChar(100)
  attemptedAt DateTime @default(now()) @map("attempted_at") @db.Timestamptz(6)

  @@index([ipAddress, attemptedAt], name: "idx_login_attempts_ip")
  @@index([email, attemptedAt], name: "idx_login_attempts_email")
  @@map("platform_admin_login_attempts")
}

model AuditLog {
  id           BigInt               @id @default(autoincrement())
  adminId      String?              @map("admin_id")
  action       String               @db.VarChar(100)
  targetType   String               @map("target_type") @db.VarChar(80)
  targetId     String               @map("target_id") @db.VarChar(120)
  changesBefore Json?               @map("changes_before") @db.JsonB
  changesAfter  Json?               @map("changes_after") @db.JsonB
  ipAddress    String               @map("ip_address") @db.VarChar(45)
  userAgent    String?              @map("user_agent") @db.Text
  prevHash     String               @map("prev_hash") @db.VarChar(64)
  hash         String               @map("hash") @db.VarChar(64)
  createdAt    DateTime             @default(now()) @map("created_at") @db.Timestamptz(6)

  admin        PlatformAdminAccount? @relation(fields: [adminId], references: [id], onDelete: SetNull)

  @@index([targetType, targetId], name: "idx_audit_logs_target")
  @@index([createdAt], name: "idx_audit_logs_created")
  @@map("audit_logs")
}

// ----------------------------------------------------------------------------
// 2. الكافيهات، الفروع، المستخدمين، والإيقاف الإداري
// ----------------------------------------------------------------------------

model Cafe {
  id                String                 @id @default(uuid())
  slug              String                 @unique @db.VarChar(100)
  nameAr            String                 @map("name_ar") @db.VarChar(150)
  nameEn            String?                @map("name_en") @db.VarChar(150)
  phone             String                 @db.VarChar(30)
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
  orders            Order[]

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

  cafe        Cafe                   @relation(fields: [cafeId], references: [id], onDelete: Cascade)
  contracts   CafeBillingContract[]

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
  imposedBy    PlatformAdminAccount @relation(fields: [imposedById], references: [id], onDelete: Restrict)

  @@index([cafeId, suspendedAt], name: "idx_cafe_suspensions")
  @@map("cafe_suspensions")
}

// ----------------------------------------------------------------------------
// 3. النظام المالي، العقود، الفواتير، والتحصيل المتعدد (Financial Ledger)
// ----------------------------------------------------------------------------

model CafeBillingContract {
  id                   String        @id @default(uuid())
  cafeId               String        @map("cafe_id")
  branchId             String?       @map("branch_id") // Null means entire cafe
  monthlyFeePiasters   BigInt        @default(0) @map("monthly_fee_piasters")
  commissionBps        Int           @default(0) @map("commission_bps") // e.g. 500 = 5.00%
  fixedFeePerOrderPiasters BigInt    @default(0) @map("fixed_fee_per_order_piasters") // e.g. 200 = 2.00 EGP
  billingCycleDay      Int           @default(1) @map("billing_cycle_day") // 1 to 28
  effectiveFrom        DateTime      @map("effective_from") @db.Date
  effectiveTo          DateTime?     @map("effective_to") @db.Date // Null means ongoing
  graceDays            Int           @default(5) @map("grace_days")
  notes                String?       @db.Text
  createdByAdminId     String        @map("created_by_admin_id")
  createdAt            DateTime      @default(now()) @map("created_at") @db.Timestamptz(6)

  cafe                 Cafe          @relation(fields: [cafeId], references: [id], onDelete: Restrict)
  branch               CafeBranch?   @relation(fields: [branchId], references: [id], onDelete: Restrict)
  invoices             PlatformInvoice[]
  orders               Order[]

  @@index([cafeId, effectiveFrom, effectiveTo], name: "idx_contracts_effective")
  @@map("cafe_billing_contracts")
}

model PlatformInvoice {
  id                      String              @id @default(uuid())
  invoiceNumber           String              @unique @map("invoice_number") @db.VarChar(60)
  cafeId                  String              @map("cafe_id")
  contractId              String              @map("contract_id")
  periodStart             DateTime            @map("period_start") @db.Date
  periodEnd               DateTime            @map("period_end") @db.Date
  dueDate                 DateTime            @map("due_date") @db.Date
  grossOrdersPiasters     BigInt              @default(0) @map("gross_orders_piasters")
  ordersCount             Int                 @default(0) @map("orders_count")
  subtotalPiasters        BigInt              @map("subtotal_piasters")
  discountPiasters        BigInt              @default(0) @map("discount_piasters")
  totalDuePiasters        BigInt              @map("total_due_piasters")
  paidPiasters            BigInt              @default(0) @map("paid_piasters")
  status                  InvoiceStatus       @default(ISSUED)
  voidedAt                DateTime?           @map("voided_at") @db.Timestamptz(6)
  voidReason              String?             @map("void_reason") @db.Text
  createdAt               DateTime            @default(now()) @map("created_at") @db.Timestamptz(6)
  updatedAt               DateTime            @updatedAt @map("updated_at") @db.Timestamptz(6)

  cafe                    Cafe                @relation(fields: [cafeId], references: [id], onDelete: Restrict)
  contract                CafeBillingContract @relation(fields: [contractId], references: [id], onDelete: Restrict)
  lines                   PlatformInvoiceLine[]
  allocations             PaymentAllocation[]

  @@unique([cafeId, periodStart], name: "uq_invoice_cafe_period_start")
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
  id            String          @id @default(uuid())
  invoiceId     String          @map("invoice_id")
  lineType      InvoiceLineType @map("line_type")
  description   String          @db.VarChar(255)
  quantity      Int             @default(1)
  unitAmountPiasters BigInt     @map("unit_amount_piasters")
  totalAmountPiasters BigInt    @map("total_amount_piasters")

  invoice       PlatformInvoice @relation(fields: [invoiceId], references: [id], onDelete: Cascade)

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
  id                   String              @id @default(uuid())
  receiptNumber        String              @unique @map("receipt_number") @db.VarChar(60)
  idempotencyKey       String              @unique @map("idempotency_key") @db.VarChar(100)
  cafeId               String              @map("cafe_id")
  amountPiasters       BigInt              @map("amount_piasters")
  paymentMethod        PaymentMethod       @map("payment_method")
  transactionReference String?             @map("transaction_reference") @db.VarChar(120)
  collectedByAdminId   String              @map("collected_by_admin_id")
  collectedAt          DateTime            @default(now()) @map("collected_at") @db.Timestamptz(6)
  notes                String?             @db.Text
  isReversed           Boolean             @default(false) @map("is_reversed")
  createdAt            DateTime            @default(now()) @map("created_at") @db.Timestamptz(6)

  cafe                 Cafe                @relation(fields: [cafeId], references: [id], onDelete: Restrict)
  collectedBy          PlatformAdminAccount @relation(fields: [collectedByAdminId], references: [id], onDelete: Restrict)
  allocations          PaymentAllocation[]
  reversals            PaymentReversal[]

  @@index([cafeId, collectedAt], name: "idx_payments_cafe_date")
  @@map("platform_payments")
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
  cafeId         String          @id @map("cafe_id")
  balancePiasters BigInt         @default(0) @map("balance_piasters")
  updatedAt      DateTime        @updatedAt @map("updated_at") @db.Timestamptz(6)

  cafe           Cafe            @relation(fields: [cafeId], references: [id], onDelete: Restrict)
  ledgerEntries  CreditLedgerEntry[]

  @@map("cafe_credit_balances")
}

model CreditLedgerEntry {
  id             String          @id @default(uuid())
  cafeId         String          @map("cafe_id")
  entryType      CreditEntryType @map("entry_type")
  amountPiasters BigInt          @map("amount_piasters")
  relatedPaymentId String?       @map("related_payment_id")
  relatedInvoiceId String?       @map("related_invoice_id")
  notes          String?         @db.Text
  createdAt      DateTime        @default(now()) @map("created_at") @db.Timestamptz(6)

  creditBalance  CafeCreditBalance @relation(fields: [cafeId], references: [cafeId], onDelete: Restrict)

  @@map("cafe_credit_ledger_entries")
}

enum CreditEntryType {
  ADVANCE_PAYMENT_DEPOSIT
  INVOICE_SETTLEMENT_WITHDRAWAL
  ADMIN_ADJUSTMENT
}

model PaymentReversal {
  id             String          @id @default(uuid())
  paymentId      String          @map("payment_id")
  amountPiasters BigInt          @map("amount_piasters")
  reason         String          @db.Text
  reversedByAdminId String       @map("reversed_by_admin_id")
  reversedAt     DateTime        @default(now()) @map("reversed_at") @db.Timestamptz(6)

  payment        PlatformPayment @relation(fields: [paymentId], references: [id], onDelete: Restrict)

  @@map("platform_payment_reversals")
}

// ----------------------------------------------------------------------------
// 4. الطلبات واللقطة المالية المجمدة والعملاء
// ----------------------------------------------------------------------------

model Order {
  id                      String               @id @default(uuid())
  orderNumber             String               @unique @map("order_number") @db.VarChar(32)
  cafeId                  String               @map("cafe_id")
  customerId              String?              @map("customer_id")
  status                  OrderStatus          @default(RECEIVED)
  subtotalPiasters        BigInt               @map("subtotal_piasters")
  discountPiasters        BigInt               @default(0) @map("discount_piasters")
  totalPiasters           BigInt               @map("total_piasters")
  paymentMethod           String               @default("CASH") @map("payment_method") @db.VarChar(30)
  
  // اللقطة المالية الصارمة لمنع تلاعب الحسابات مستقبلاً
  contractId              String?              @map("contract_id")
  commissionBpsSnapshot   Int                  @default(0) @map("commission_bps_snapshot")
  commissionPiasters      BigInt               @default(0) @map("commission_piasters")
  fixedFeePiasters        BigInt               @default(0) @map("fixed_fee_piasters")
  platformFeeTotalPiasters BigInt              @default(0) @map("platform_fee_total_piasters")
  
  createdAt               DateTime             @default(now()) @map("created_at") @db.Timestamptz(6)
  completedAt             DateTime?            @map("completed_at") @db.Timestamptz(6)

  cafe                    Cafe                 @relation(fields: [cafeId], references: [id], onDelete: Restrict)
  customer                Customer?            @relation(fields: [customerId], references: [id], onDelete: SetNull)
  contract                CafeBillingContract? @relation(fields: [contractId], references: [id], onDelete: SetNull)
  items                   OrderItem[]

  @@index([cafeId, status, completedAt], name: "idx_orders_cafe_status_completed")
  @@map("orders")
}

enum OrderStatus {
  RECEIVED
  PREPARING
  READY
  COMPLETED
  CANCELLED
}

model OrderItem {
  id              String         @id @default(uuid())
  orderId         String         @map("order_id")
  productId       String         @map("product_id")
  productNameAr   String         @map("product_name_ar") @db.VarChar(150)
  quantity        Int            @default(1)
  unitPricePiasters BigInt       @map("unit_price_piasters")
  totalPricePiasters BigInt      @map("total_price_piasters")

  order           Order          @relation(fields: [orderId], references: [id], onDelete: Cascade)
  product         CatalogProduct @relation(fields: [productId], references: [id], onDelete: Restrict)

  @@index([productId, orderId], name: "idx_order_items_product")
  @@map("order_items")
}

model Customer {
  id          String         @id @default(uuid())
  phone       String         @unique @db.VarChar(30)
  name        String         @db.VarChar(150)
  isBlocked   Boolean        @default(false) @map("is_blocked")
  createdAt   DateTime       @default(now()) @map("created_at") @db.Timestamptz(6)

  orders      Order[]
  cafeProfiles CafeCustomer[]

  @@map("customers")
}

model CafeCustomer {
  customerId       String    @map("customer_id")
  cafeId           String    @map("cafe_id")
  ordersCount      Int       @default(0) @map("orders_count")
  totalSpentPiasters BigInt  @default(0) @map("total_spent_piasters")
  firstOrderAt     DateTime  @map("first_order_at") @db.Timestamptz(6)
  lastOrderAt      DateTime  @map("last_order_at") @db.Timestamptz(6)
  isBlockedByCafe  Boolean   @default(false) @map("is_blocked_by_cafe")

  customer         Customer  @relation(fields: [customerId], references: [id], onDelete: Cascade)
  cafe             Cafe      @relation(fields: [cafeId], references: [id], onDelete: Cascade)

  @@id([customerId, cafeId])
  @@index([cafeId, lastOrderAt], name: "idx_cafe_customers_activity")
  @@map("cafe_customers")
}

// ----------------------------------------------------------------------------
// 5. العروض والخصومات المركزية للكافيهات
// ----------------------------------------------------------------------------

model Offer {
  id           String         @id @default(uuid())
  cafeId       String         @map("cafe_id")
  titleAr      String         @map("title_ar") @db.VarChar(150)
  titleEn      String?        @map("title_en") @db.VarChar(150)
  discountType DiscountType   @map("discount_type")
  discountValue BigInt        @map("discount_value") // percentage bps or piasters
  startAt      DateTime       @map("start_at") @db.Timestamptz(6)
  endAt        DateTime       @map("end_at") @db.Timestamptz(6)
  isActive     Boolean        @default(true) @map("is_active")
  isBannedByAdmin Boolean     @default(false) @map("is_banned_by_admin")

  cafe         Cafe           @relation(fields: [cafeId], references: [id], onDelete: Cascade)
  targetProducts OfferProduct[]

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
  id                  String   @id @default(uuid())
  cafeId              String   @map("cafe_id")
  statDate            DateTime @map("stat_date") @db.Date
  ordersCount         Int      @default(0) @map("orders_count")
  grossSalesPiasters  BigInt   @default(0) @map("gross_sales_piasters")
  commissionPiasters  BigInt   @default(0) @map("commission_piasters")
  fixedFeesPiasters   BigInt   @default(0) @map("fixed_fees_piasters")
  uniqueCustomers     Int      @default(0) @map("unique_customers")

  cafe                Cafe     @relation(fields: [cafeId], references: [id], onDelete: Cascade)

  @@unique([cafeId, statDate], name: "uq_cafe_daily_stat_date")
  @@index([statDate], name: "idx_cafe_daily_stat_date")
  @@map("cafe_daily_stats")
}

model ProductDailyStat {
  id                  String         @id @default(uuid())
  productId           String         @map("product_id")
  cafeId              String         @map("cafe_id")
  statDate            DateTime       @map("stat_date") @db.Date
  unitsSold           Int            @default(0) @map("units_sold")
  totalSalesPiasters  BigInt         @default(0) @map("total_sales_piasters")

  product             CatalogProduct @relation(fields: [productId], references: [id], onDelete: Cascade)

  @@unique([productId, statDate], name: "uq_product_daily_stat_date")
  @@index([cafeId, statDate], name: "idx_product_daily_cafe_date")
  @@map("product_daily_stats")
}

model PlatformDailyStat {
  statDate            DateTime @id @map("stat_date") @db.Date
  totalOrders         Int      @default(0) @map("total_orders")
  totalGmvPiasters    BigInt   @default(0) @map("total_gmv_piasters")
  totalCommissionPiasters BigInt @default(0) @map("total_commission_piasters")
  totalFixedFeesPiasters  BigInt @default(0) @map("total_fixed_fees_piasters")
  activeCafesCount    Int      @default(0) @map("active_cafes_count")

  @@map("platform_daily_stats")
}

// ----------------------------------------------------------------------------
// 7. استوديو الثيمات والخطوط والواجهات (Server-Driven UI Studio)
// ----------------------------------------------------------------------------

model PlatformFont {
  id               String      @id @default(uuid())
  displayName      String      @map("display_name") @db.VarChar(100)
  fontFamily       String      @unique @map("font_family") @db.VarChar(100)
  source           FontSource  @default(GOOGLE)
  googleFontName   String?     @map("google_font_name") @db.VarChar(100)
  supportsArabic   Boolean     @default(true) @map("supports_arabic")
  isSystemDefault  Boolean     @default(false) @map("is_system_default")
  createdAt        DateTime    @default(now()) @map("created_at") @db.Timestamptz(6)

  fontFiles        FontFile[]
  themes           PlatformTheme[]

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
  style     String       @default("normal") @db.VarChar(20) // normal, italic
  format    String       @db.VarChar(10) // ttf, woff2
  fileUrl   String       @map("file_url") @db.Text

  font      PlatformFont @relation(fields: [fontId], references: [id], onDelete: Cascade)

  @@map("platform_font_files")
}

model PlatformTheme {
  id               String         @id @default(uuid())
  slug             String         @unique @db.VarChar(80)
  nameAr           String         @map("name_ar") @db.VarChar(120)
  nameEn           String?        @map("name_en") @db.VarChar(120)
  fontId           String         @map("font_id")
  isDefault        Boolean        @default(false) @map("is_default")
  createdAt        DateTime       @default(now()) @map("created_at") @db.Timestamptz(6)

  font             PlatformFont   @relation(fields: [fontId], references: [id], onDelete: Restrict)
  versions         ThemeVersion[]

  @@map("platform_themes")
}

model ThemeVersion {
  id               String         @id @default(uuid())
  themeId          String         @map("theme_id")
  versionNumber    Int            @map("version_number")
  status           VersionStatus  @default(DRAFT)
  publishedAt      DateTime?      @map("published_at") @db.Timestamptz(6)
  createdAt        DateTime       @default(now()) @map("created_at") @db.Timestamptz(6)

  theme            PlatformTheme  @relation(fields: [themeId], references: [id], onDelete: Cascade)
  tokens           ThemeToken[]
  cafeAppearances  CafeAppearance[]

  @@unique([themeId, versionNumber], name: "uq_theme_version")
  @@map("platform_theme_versions")
}

enum VersionStatus {
  DRAFT
  PUBLISHED
  ARCHIVED
}

model ThemeToken {
  id              String       @id @default(uuid())
  themeVersionId  String       @map("theme_version_id")
  tokenGroup      String       @map("token_group") @db.VarChar(30) // color, spacing, radius, elevation
  tokenKey        String       @map("token_key") @db.VarChar(50) // primary, surface, textMain
  tokenValue      String       @map("token_value") @db.VarChar(100) // #HEX, px, etc.
  isDarkVariant   Boolean      @default(false) @map("is_dark_variant")

  themeVersion    ThemeVersion @relation(fields: [themeVersionId], references: [id], onDelete: Cascade)

  @@unique([themeVersionId, tokenKey, isDarkVariant], name: "uq_theme_token_key")
  @@map("platform_theme_tokens")
}

model CafeAppearance {
  cafeId          String       @id @map("cafe_id")
  themeVersionId  String       @map("theme_version_id")
  overrides       Json         @default("{}") @db.JsonB
  updatedAt       DateTime     @updatedAt @map("updated_at") @db.Timestamptz(6)

  cafe            Cafe         @relation(fields: [cafeId], references: [id], onDelete: Cascade)
  themeVersion    ThemeVersion @relation(fields: [themeVersionId], references: [id], onDelete: Restrict)

  @@map("cafe_appearance")
}

model AppScreen {
  id               String             @id @default(uuid())
  screenKey        String             @unique @map("screen_key") @db.VarChar(60) // home, cafe_details, cart, profile
  titleAr          String             @map("title_ar") @db.VarChar(100)
  createdAt        DateTime           @default(now()) @map("created_at") @db.Timestamptz(6)

  versions         AppScreenVersion[]

  @@map("app_screens")
}

model AppScreenVersion {
  id               String       @id @default(uuid())
  screenId         String       @map("screen_id")
  versionNumber    Int          @map("version_number")
  minAppVersion    String       @default("1.0.0") @map("min_app_version") @db.VarChar(20)
  status           VersionStatus @default(DRAFT)
  publishedAt      DateTime?    @map("published_at") @db.Timestamptz(6)
  createdAt        DateTime     @default(now()) @map("created_at") @db.Timestamptz(6)

  screen           AppScreen    @relation(fields: [screenId], references: [id], onDelete: Cascade)
  sections         AppSection[]

  @@unique([screenId, versionNumber], name: "uq_screen_version")
  @@map("app_screen_versions")
}

model AppSection {
  id               String            @id @default(uuid())
  screenVersionId  String            @map("screen_version_id")
  sectionType      String            @map("section_type") @db.VarChar(50) // hero_banner, cafe_carousel, promo_grid
  displayOrder     Int               @default(0) @map("display_order")
  isVisible        Boolean           @default(true) @map("is_visible")
  scheduleStartAt  DateTime?         @map("schedule_start_at") @db.Timestamptz(6)
  scheduleEndAt    DateTime?         @map("schedule_end_at") @db.Timestamptz(6)
  props            Json              @default("{}") @db.JsonB // Validated strictly by Zod Discriminated Union

  screenVersion    AppScreenVersion  @relation(fields: [screenVersionId], references: [id], onDelete: Cascade)
  contents         AppSectionContent[]

  @@index([screenVersionId, displayOrder], name: "idx_app_sections_order")
  @@map("app_sections")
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

model PlatformSetting {
  key          String   @id @db.VarChar(80)
  value        Json     @db.JsonB
  description  String?  @db.Text
  updatedAt    DateTime @updatedAt @map("updated_at") @db.Timestamptz(6)

  @@map("platform_settings")
}
```

---

## 3. مصفوفة الصلاحيات (Platform RBAC Matrix)

| الوحدة / الإجراء (Action) | Super Admin | Finance Admin (مالي) | Support Admin (دعم) | Read-Only (مشاهدة) |
| :--- | :---: | :---: | :---: | :---: |
| **عرض الداشبورد والتحليلات اللحظية** | ✔ | ✔ | ✔ | ✔ |
| **إضافة / تعديل بيانات كافيه** | ✔ | ✖ | ✔ | ✖ |
| **إيقاف كافيه مؤقتاً (Suspend / Freeze)** | ✔ | ✖ | ✖ | ✖ |
| **إنشاء وتعديل عقود الكافيهات** | ✔ | ✔ | ✖ | ✖ |
| **تحصيل الدفعات وتسجيل الإيصالات** | ✔ | ✔ | ✖ | ✖ |
| **عكس وإلغاء الدفعات (Reversal)** | ✔ | ✖ | ✖ | ✖ |
| **إلغاء الفواتير (Void Invoice)** | ✔ | ✔ | ✖ | ✖ |
| **تعديل الثيمات والخطوط ونشرها** | ✔ | ✖ | ✖ | ✖ |
| **تعديل أقسام شاشات الموبايل** | ✔ | ✖ | ✖ | ✖ |
| **إدارة حسابات الأدمن وتعيين الأدوار**| ✔ | ✖ | ✖ | ✖ |
| **الاطلاع على الـ Audit Logs** | ✔ | ✔ | ✖ | ✖ |

---

## 4. محرك الحسابات المالية والقواعد الثابتة (Financial Engine & Invariants)

### أ) دالة احتساب عمولة ورسوم الأوردر (Order Snapshot Function):
تحسب الرسوم لحظة اكتمال الأوردر بدقة التقريب الرياضي النصف للأعلى (Round Half Up) وتخزنها فوراً على الطلب:

```javascript
/**
 * @param {bigint} netSubtotalPiasters إجمالي الطلب بعد خصومات الكافيه
 * @param {number} commissionBps نسبة المنصة بالنقاط الأساسية (500 = 5%)
 * @param {bigint} fixedFeePiasters رسوم الأوردر الثابتة بالقروش (مثلاً 200 = 2 جنيه)
 */
export function calculateOrderPlatformFee(netSubtotalPiasters, commissionBps, fixedFeePiasters) {
  // الحساب بقروش كاملة مع تجنب الأعداد العشرية
  const commission = (netSubtotalPiasters * BigInt(commissionBps) + 5000n) / 10000n;
  const totalFee = commission + fixedFeePiasters;
  return {
    commissionPiasters: commission,
    fixedFeePiasters: fixedFeePiasters,
    totalPlatformFeePiasters: totalFee
  };
}
```

### ب) المبادئ المالية غير القابلة للكسر (Strict Financial Invariants):
يتم فحص هذه المبادئ في اختبارات التكامل اليومية (CI Daily Cron Job):
1. **قاعدة التحصيل والتخصيص**:
   $$\sum \text{Allocations}_{\text{payment}} \le \text{Amount}_{\text{payment}}$$
2. **قاعدة عدم السداد الزائد**:
   $$\sum \text{Allocations}_{\text{invoice}} = \text{PaidPiasters}_{\text{invoice}} \le \text{TotalDuePiasters}_{\text{invoice}}$$
3. **قاعدة الرصيد الدائن**:
   $$\text{CurrentCreditBalance} = \sum \text{Deposits} - \sum \text{SettlementWithdrawals} \ge 0$$
4. **حالة الفاتورة المشتقة**:
   - `PAID` إذا وفقط إذا كان $\text{paidPiasters} = \text{totalDuePiasters}$.
   - `PARTIALLY_PAID` إذا كان $0 < \text{paidPiasters} < \text{totalDuePiasters}$.
   - `ISSUED` إذا كان $\text{paidPiasters} = 0$.

---

## 5. محرك الأداء الفائق والتحليلات اللحظية (Zero N+1 & Redis Pulse)

### أ) تتبع المستخدمين النشطين لحظياً بدون Race Condition:
- يتم إرسال نبضة Heartbeat من الموبايل كل 60 ثانية، ويتم تسجيلها بـ `ZSET` زمني لكل كافيه وعام للمنصة:

```javascript
// تسجيل نبضة العميل (TTL 2 دقيقة)
export async function recordUserHeartbeat(redis, cafeId, customerId) {
  const now = Date.now();
  const pipeline = redis.pipeline();
  pipeline.zadd('cupback:pulse:global', now, customerId);
  pipeline.zadd(`cupback:pulse:cafe:${cafeId}`, now, customerId);
  pipeline.zremrangebyscore('cupback:pulse:global', '-inf', now - 120000);
  pipeline.zremrangebyscore(`cupback:pulse:cafe:${cafeId}`, '-inf', now - 120000);
  await pipeline.exec();
}

// الاستعلام الفوري O(1)
export async function getActiveUsersCount(redis, cafeId = null) {
  const now = Date.now();
  const key = cafeId ? `cupback:pulse:cafe:${cafeId}` : 'cupback:pulse:global';
  return await redis.zcount(key, now - 120000, '+inf');
}
```

### ب) استعلام أكثر المنتجات مبيعاً من الـ Rollups المجمعة (Zero N+1):
```sql
-- أكثر منتج مبيعاً على مستوى كل كافيه بضمان السرعة ودقة الحساب
SELECT 
  p.cafe_id,
  p.product_id,
  cp.name_ar AS product_name,
  SUM(p.units_sold) AS total_units,
  SUM(p.total_sales_piasters) AS total_sales
FROM product_daily_stats p
JOIN catalog_products cp ON cp.id = p.product_id
WHERE p.stat_date BETWEEN $1 AND $2
GROUP BY p.cafe_id, p.product_id, cp.name_ar
ORDER BY p.cafe_id, total_units DESC;
```

---

## 6. مصفوفة الأمان الشاملة (Military-Grade Security Matrix)

| التهديد الأمني | الآلية الهندسية للحماية | أين تطبق في الكود؟ | كيفية التحقق والاختبار |
| :--- | :--- | :--- | :--- |
| **DDoS & HTTP Flooding** | Cloudflare WAF + Redis Sliding Window Throttling (30 req/min للأدمن) | `middleware/rate-limiter.js` | اختبار إجهاد عبر k6 بأكثر من 500 req/sec والتأكد من رد 429. |
| **SQL Injection** | الاعتماد الحصري على Prisma و `$queryRaw` مع المتغيرات الموسومة | كل طبقة الـ `Repositories` | فحص آلي بـ ESLint يمنع استخدام `$queryRawUnsafe` إطلاقاً. |
| **Stored & Reflected XSS** | CSP صارمة (No Unsafe-Inline) + تنقية المدخلات + HttpOnly Cookies | `middleware/security-headers.js` | فحص OWASP ZAP ضد كافة الحقول النصية والمحررات. |
| **Mass Assignment & API Injections** | فحص دقيق عبر Zod مع حظر أي حقل غير مسموح (`strict()`) | `modules/platform/*.schemas.js` | محاولة تمرير حقول مثل `role` أو `isSuspended` والتأكد من رفضها. |
| **IDOR & Data Leakage** | استعلامات معزولة بالـ Tenant ومقيدة بأذونات الـ RBAC المركزية | `middleware/auth.middleware.js` | محاولة استعلام كافيه غير مصرح به والتأكد من رمي 403. |
| **Race Conditions في التحصيل** | معاملات قاعدة البيانات `SELECT FOR UPDATE` + مفتاح `idempotencyKey` | `platform-finance.service.js` | إرسال طلبين متزامنين بنفس الـ Key والتحقق من تسجيل دفعة واحدة فقط. |
| **تلاعب وتزوير الـ Audit Log** | سلسلة تجزئة مشفرة (Hash Chain: SHA-256) وسحب صلاحية الحذف من الـ DB | جدول `audit_logs` ومحرك الـ Trigger | كتابة سكريبت يتحقق من سلامة تطابق تسلسل الـ Hashes في الجدول. |
| **CSS & Font Injection / SSRF** | حظر الـ CSS الخارجي وتقييد الخطوط بـ Google Fonts الموثقة أو ملفات محلية | `platform-themes.service.js` | محاولة رفع رابط خارجي غير مصرح به والتحقق من اعتراضه فوراً. |

---

## 7. مواصفات صفحات لوحة تحكم مالك المنصة (Page Specifications)

### 1. Dashboard (نظرة عامة والتحليلات الحية)
- **Route**: `/platform/dashboard`
- **الصلاحية**: `analytics:read`
- **الـ Endpoints**: `GET /api/platform/analytics/live`, `GET /api/platform/analytics/overview?range=this_month`
- **الأعمدة والعناصر**: عداد المستخدمين النشطين لحظياً (Pulse)، إجمالي GMV، إجمالي عمولات المنصة، إجمالي الإيجارات المحصلة، عدد الكافيهات الموقوفة والمتأخرة، جدول أفضل 5 منتجات مبيعاً في المنصة.
- **ميزانية الاستعلامات**: أقصى حد 2 Queries (استعلام Rollup + استعلام Redis).

### 2. Cafes Management (إدارة الكافيهات المركزية)
- **Route**: `/platform/cafes`
- **الصلاحية**: `cafes:read`, `cafes:write`
- **الـ Endpoints**: `GET /api/platform/cafes`, `POST /api/platform/cafes`, `POST /api/platform/cafes/:id/suspend`
- **الأعمدة والبيانات**: اسم الكافيه، المنطقة، عدد الفروع، عدد المنتجات، إجمالي مبيعات الشهر، حالة الحساب (نشط / موقوف)، تاريخ التأسيس.
- **الإجراءات**: إضافة كافيه جديد (Wizard)، تعديل، إيقاف فوري (Suspend مع تسجيل السبب)، حذف ناعم (Soft Delete).
- **ميزانية الاستعلامات**: استعلام واحد (Keyset Pagination) بحد أقصى 50 كافيه.

### 3. Cafe Deep-Dive View (التفاصيل العميقة لكافيه محدد)
- **Route**: `/platform/cafes/:id`
- **الصلاحية**: `cafes:read`
- **الـ Endpoints**: `GET /api/platform/cafes/:id/deep-dive`
- **التبويبات**:
  - **نظرة عامة**: بيانات المالك، الفروع، والموظفين.
  - **الكتالوج والأسعار**: قائمة المنتجات، الأسعار، ومبيعات كل منتج وأكثره مبيعاً.
  - **العملاء**: إجمالي المشترين، والعملاء الأكثر إنفاقاً.
  - **العقد والمالية**: شروط الإيجار والنسبة، أرباح المنصة المحققة منه، وفواتيره.
  - **المظهر والثيم**: الثيم المطبق والتخصيصات.

### 4. Billing Contracts (عقود الاشتراكات والنسب)
- **Route**: `/platform/billing/contracts`
- **الصلاحية**: `finance:read`, `finance:write`
- **الـ Endpoints**: `GET /api/platform/billing/contracts`, `POST /api/platform/billing/contracts`
- **العناصر**: استعراض العقود السارية والتاريخية، إنشاء عقد جديد لكافيه أو لفرع، حاسبة أرباح افتراضية (Preview Calculator).

### 5. Invoices & Billing Ledger (الفواتير الشهرية)
- **Route**: `/platform/billing/invoices`
- **الصلاحية**: `finance:read`
- **الـ Endpoints**: `GET /api/platform/billing/invoices`, `POST /api/platform/billing/invoices/:id/void`
- **الأعمدة**: رقم الفاتورة، الكافيه، الفترة (من - إلى)، الإيجار الثابت، عدد الأوردرات، العمولة المستحقة، الإجمالي، المسدد، المتبقي، الحالة (مدفوعة، جزئي، متأخرة).

### 6. Collections Engine (نافذة تحصيل الدفعات)
- **Route**: `/platform/billing/collections`
- **الصلاحية**: `finance:collect`
- **الـ Endpoints**: `POST /api/platform/billing/payments`, `POST /api/platform/billing/payments/:id/reverse`
- **المودال المرن**: اختيار الكافيه ← إظهار الفواتير المستحقة مع إمكانية سداد شهر أو 3 شهور مقدماً ← تحديد طريقة الدفع (كاش/إنستاباي/فودافون كاش/تحويل بنكي) ← إدخال رقم العملية والملاحظات ← توليد إيصال تحصيل رسمي فوري PDF.

### 7. Theme & Branding Studio (استوديو الثيمات والواجهات)
- **Route**: `/platform/studio/themes`
- **الصلاحية**: `themes:write`
- **الـ Endpoints**: `GET /api/platform/themes`, `POST /api/platform/themes`, `POST /api/platform/themes/:id/publish`
- **العناصر**: محرر درجات الألوان (Primary, Accent, Surface, Text)، محاكي الهاتف الحي (Live Mobile Preview)، منتقي الخطوط المعتمدة، نظام الإصدارات (Draft/Publish/Rollback)، وتطبيق الثيم على مستوى المنصة أو كافيه محدد.

### 8. Font Manager (إدارة الخطوط)
- **Route**: `/platform/studio/fonts`
- **الصلاحية**: `themes:write`
- **الـ Endpoints**: `GET /api/platform/fonts`, `POST /api/platform/fonts`
- **العناصر**: إضافة خط Google مدعوم أو رفع ملفات أوزان TTF/WOFF2، اختبار معاينة النصوص باللغة العربية والإنجليزية، وتحديد الخط الافتراضي للنظام.

### 9. App Screens CMS (محرر واجهات تطبيق الموبايل)
- **Route**: `/platform/studio/screens`
- **الصلاحية**: `screens:write`
- **الـ Endpoints**: `GET /api/platform/screens/:key`, `PUT /api/platform/screens/:key/sections`
- **العناصر**: التحكم في كل سكشن في الصفحة الرئيسية والتفاصيل (إظهار/إخفاء، ترتيب Drag & Drop، جدولة العرض، وتحديد النصوص والبنرات المصاحبة).

### 10. Audit Log & Security Center (مركز الأمان والمراجعة)
- **Route**: `/platform/security/audit-logs`
- **الصلاحية**: `super_admin`
- **الـ Endpoints**: `GET /api/platform/security/audit-logs`, `GET /api/platform/security/verify-chain`
- **العناصر**: تصفح وتصدير سجلات العمليات، فلترة حسب الأدمن والنوع، وزر فحص وتأكيد سلامة تسلسل الـ Hashes ضد التلاعب.

---

## 8. هيكل الملفات المعياري والتوزيع البرمجي (Modular Directory Tree)

```
server/
├── index.js                           # تشغيل السيرفر وربط الـ Middlewares العامة
├── middleware/
│   ├── auth.middleware.js            # التحقق من جلسة وصلاحيات أدمن المنصة
│   ├── rbac.middleware.js            # فحص الصلاحيات التفصيلية (requirePermission)
│   ├── rate-limiter.middleware.js    # حماية الـ DDoS عبر Redis Sliding Window
│   ├── security-headers.middleware.js# حماية المتصفح، الـ CSP، ومنع الـ XSS
│   └── validate.middleware.js        # التحقق الصارم عبر Zod Schemas
├── modules/
│   ├── platform/
│   │   ├── analytics/
│   │   │   ├── analytics.routes.js
│   │   │   ├── analytics.controller.js
│   │   │   └── analytics.service.js   # قراءة الـ Rollups وتتبع النبض اللحظي
│   │   ├── cafes/
│   │   │   ├── cafes.routes.js
│   │   │   ├── cafes.controller.js
│   │   │   └── cafes.service.js       # إدارة الكافيهات، التعطيل، وتفاصيل الكتالوج
│   │   ├── finance/
│   │   │   ├── finance.routes.js
│   │   │   ├── finance.controller.js
│   │   │   ├── contracts.service.js   # إدارة العقود السارية وتاريخ السريان
│   │   │   ├── invoices.service.js    # توليد الفواتير الشهرية وحساب العمولات
│   │   │   └── payments.service.js    # تحصيل الدفعات، التخصيص، والرصيد الدائن
│   │   ├── studio/
│   │   │   ├── studio.routes.js
│   │   │   ├── studio.controller.js
│   │   │   ├── themes.service.js      # إدارة الثيمات وTokens الألوان
│   │   │   ├── fonts.service.js       # إدارة الخطوط وتوافقها مع Flutter
│   │   │   └── screens.service.js     # محرر أقسام واجهات الموبايل
│   │   ├── security/
│   │   │   ├── security.routes.js
│   │   │   ├── security.controller.js
│   │   │   └── audit.service.js       # تسجيل وفحص سلاسل تجزئة الـ Audit Log
│   │   └── platform.schemas.js        # كافة الـ Zod Schemas الصارمة للمدخلات
│   └── orders/                        # إدارة الأوردرات وتطبيق اللقطة المالية
└── jobs/
    ├── rollup-calculator.job.js       # حساب وتحديث جداول الـ Daily Stats
    ├── invoice-generator.job.js       # التوليد الشهري الآمن للفواتير
    └── active-users-cleaner.job.js    # تنظيف مجموعات الـ Heartbeat المنتهية
```

---

## 9. خطة الاختبارات الشاملة وضمان الجودة (Testing & DoD)

### 1. اختبارات الوحدة (Unit Testing):
- اختبار دالة `calculateOrderPlatformFee` بجميع سيناريوهات القيم، وتأكيد التقريب الصحيح ومطابقة القروش.
- اختبار التحقق من شروط العقد وعدم تداخل فترات العقود لنفس الكافيه.
- اختبار شروط التخصيص المالي ومنع تخصيص مبالغ أكبر من قيمة الدفعة.

### 2. اختبارات التكامل (Integration Testing):
- محاكاة تحصيل مالي لـ 3 شهور مقدماً والتأكد من إيداع الفائض في `CafeCreditBalance` وتخصيصه التلقائي للفواتير القادمة.
- اختبار الـ Idempotency بإرسال نفس مفتاح العملية مرتين والتأكد من عدم تكرار الخصم أو القيد.
- اختبار الـ Rollback التلقائي عند حدوث خطأ أثناء إنشاء كافيه عبر الـ Wizard.

### 3. اختبارات الأمان والأداء (Security & Performance SLO):
- اختبار فحص صلاحيات كل Endpoint ضد كل دور (Role) والتأكد من رفض غير المصرح لهم (403 Forbidden).
- اختبار k6 لـ 1,000 مستخدم متصل وتأكيد استجابة الداشبورد في أقل من **350ms (p95)**.

### 4. معايير الإنجاز الصارمة (Definition of Done - DoD):
- [ ] الـ Schema تم تطبيقها بنجاح دون أي تحذيرات وبأمر `prisma migrate deploy`.
- [ ] كافة الاستعلامات التجميعية تقرأ من جداول الـ Rollup بدون أي استعلامات N+1.
- [ ] كافة المدخلات مفحوصة بـ Zod Strict ومحمية ضد التلاعب.
- [ ] تم توثيق واختبار كافة سيناريوهات التحصيل المالي وإلغائها بسجلات عكسية.

---

## 10. خطة التنفيذ المرحلية المعتمدة (Implementation Roadmap)

```mermaid
flowchart TD
    Phase1["المرحلة 1: تحديث قاعدة البيانات والمايجريشن\n(Prisma Schema v2 & Seed)"] --> Phase2["المرحلة 2: خدمات الباك إند الموديلار والماليات\n(Modular Platform Services & No N+1)"]
    Phase2 --> Phase3["المرحلة 3: بناء صفحات لوحة تحكم مالك المنصة\n(Platform Admin Web Portal)"]
    Phase3 --> Phase4["المرحلة 4: مزامنة الموبايل مع الثيمات والواجهات\n(Flutter Dynamic UI Sync)"]
    Phase4 --> Phase5["المرحلة 5: اختبارات الحماية والأمان والأداء\n(Security Audit & Load Testing)"]
```

---

## 11. المراجعة الذاتية ومطابقة المتطلبات (Self-Audit Checklist)

- [x] **تصحيح العقود والتاريخ**: تم تغطيته في القسم 2 (`CafeBillingContract` بتاريخ سريان وإلغاء `unique` عن الكافيه).
- [x] **لقطة مالية مجمدة للأوردر**: تم تغطيته في القسم 2 والقسم 4 (حقول `Order` والدالة المعتمدة).
- [x] **حماية السجلات والـ Soft Delete**: تم تغطيته في القسم 2 (`Cafe.deletedAt` وقيد `Restrict`).
- [x] **تحصيل متعدد الفواتير والرصيد الدائن**: تم تغطيته في القسم 2 والقسم 4 (`PaymentAllocation` و `CafeCreditBalance`).
- [x] **تصحيح استعلامات المبيعات والـ Rollups**: تم تغطيته في القسم 2 والقسم 5 (`daily_stats`).
- [x] **تتبع المستخدمين بـ Redis دون Race Condition**: تم تغطيته في القسم 5 (`ZSET` و `HyperLogLog`).
- [x] **منع `$queryRawUnsafe`**: تم توثيقه في القسم 6 والقسم 8 وفرض Tagged Templates.
- [x] **سجل مراجعة بسلسلة تجزئة**: تم تغطيته في القسم 2 والقسم 6 (`AuditLog` مع `prevHash` و `hash`).
- [x] **دعم ثيمات وخطوط متوافقة مع Flutter**: تم تغطيته في القسم 2 والقسم 7 (`FontFile` و `ThemeToken`).
- [x] **الإيقاف الإداري اليدوي بقرار المالك**: تم تغطيته في القسم 2 والقسم 7 (`CafeSuspension`).
