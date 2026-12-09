# تقرير مراجعة تنفيذ التسويق والعروض القريبة

**تاريخ المراجعة:** 2026-11-22 (Africa/Cairo)  
**النطاق:** مراجعة للقراءة فقط للكود والـmigration والفحوص المسجلة. لم أعدّل كودًا، ولم أطبق migrations، ولم أنفذ commit أو push أثناء إعداد هذا التقرير.

## ملخص الحالة — 10 أسطر

1. التنفيذ يضيف موافقة العميل، سياسة التسويق، تخطيط cohort، شاشة إدارة أولية، وعروضًا قريبة داخل التطبيق.
2. أضيفت migration واحدة تخص التسويق والعروض، لكنها **لم تُطبّق** على قاعدة بيانات.
3. قفل التسويق يستخدم `customer_marketing_state`؛ لا يظهر قفل `customer_accounts` في مسار الحجز.
4. تخطيط اليوم الافتراضي أربع نوافذ Cairo؛ التوزيع يكتب صفوف `proposed` في قاعدة البيانات.
5. واجهة الخطة تسمي العملية `dry-run`، لكن التنفيذ يحفظ الخطة بالفعل؛ هذا ليس dry-run بلا آثار.
6. recipient statuses لا تحتوي `superseded`، وإعادة التخطيط لا تبطل جميع الصفوف القديمة؛ توجد مخاطرة تعارض قيود UNIQUE.
7. أضيفت queue اسمها `cupback-marketing` وعامل تسويق منفصل منطقيًا عن `cupback-events`.
8. FCM وقيود الإرسال لم تُختبر على PostgreSQL/Redis/Firebase حقيقية؛ لا يوجد اختبار تنافسي على DB فعلية.
9. اختبارات Node وPrisma validation وVite build نجحت؛ Flutter analyzer لم يعطِ نتيجة ضمن 20 ثانية، وformat check وجد ملفات تحتاج تنسيقًا.
10. Git يحتوي تغييرات كثيرة سابقة/غير مرتبطة، و`server/` وملفات كثيرة أخرى غير متتبعة؛ لا يمكن نسبة كل محتوى هذه المجلدات إلى هذا التنفيذ من Git وحده.

### حالة التحقق بحسب البنود 2–7

| البند | الحالة | الدليل المختصر |
|---|---|---|
| 2. Migration | **تحققت من الملف؛ لم أطبّقه** | SQL قُرئ كاملًا؛ `prisma validate` نجح، لكن Docker pipe رفض الاتصال. |
| 3. الحجز والتخطيط | **تحققت من النص والاختبارات، لا من DB** | قرأت الدوال؛ الاختبارات تستخدم mocks ولا تثبت سلوك أقفال PostgreSQL فعليًا. |
| 4. Queue والإرسال | **قرأت الكود وشغّلت اختبارات الوحدة المحدودة** | لا تشغيل worker/Redis/FCM واقعي، ولا test لنتائج multicast الفعلية. |
| 5. عزل الطلب | **قرأت الكود فقط جزئيًا** | handler الحالي لإشعار الطلب بقي؛ لا توجد اختبارات regression صريحة لكل السيناريوهات المطلوبة. |
| 6. API والصلاحيات | **تحققت من router واختبارات mocks** | admin router يرفض الدور غير `platform_admin`؛ لم أختبر HTTP حيًا. |
| 7. الموافقة والموقع | **قرأت الكود؛ لم أختبر الجهاز أو manifest المدمج** | permission declarations وmethod channel واضحة؛ لم يكتمل Flutter analyze/build أو جهاز فعلي. |

## 1) حالة Git قبل التقرير

الأوامر المنفذة: `git status --short`، `git branch --show-current`، `git log -5 --oneline`، `git diff --stat`.

- الفرع الحالي: `main`.
- نتيجة `git log -5 --oneline` (المتاح 3 commits فقط):

  ```text
  35490ac feat(web): add complete cafe owner web portal with CRM, geofencing notifications, live orders, anti-stacking discount engine and executive excel/csv exporters
  925f313 fix: hide active order tracker banner once order is received/completed
  91f2012 feat: complete CupBack customer app & barista portal with technical report
  ```

- `git status --short` يُظهر تغييرات واسعة لا تخص التسويق، منها تعديلات/حذف صور وREADME وملفات التطبيق والبوابة، ووجود مجلدات جديدة كاملة. من أمثلتها: تعديلات `cafe_owner_web/src/App.jsx` و`styles.css` و`cupback_mobile/lib/core/state/app_state.dart` و`lib/screens/cafe_details_screen.dart` وملفات docs وملفات التشغيل.
- `git diff --stat` للملفات المتتبعة فقط: **54 files changed, 20887 insertions(+), 4404 deletions(-)**. لا يدخل فيه محتوى المسارات غير المتتبعة، ومنها `server/` و`cafe_owner_web/src/components/` و`cupback_mobile/lib/core/services/`.
- طريقة التمييز: اعتمدت على سجل تنفيذ هذه الجلسة لتحديد الملفات التي أضفت فيها تغييرات التسويق، وعلى Git لتحديد وجود تغييرات سابقة واسعة. Git لا يوفر baseline مرحليًا قبل بدء المهمة، كما أن `server/` كله ظاهر `?? server/`؛ لذلك لا أستطيع إثبات نسبة كل ملف أو كل سطر غير متتبع إلى شخص بعينه.

### الملفات التي أضفت إليها تغييرات تخص هذه الميزة

**Backend وDB:**

```text
server/index.js
server/jobs/queue.js
server/jobs/worker.js
server/modules/marketing/campaign.service.js
server/modules/marketing/cohort-planner.js
server/modules/marketing/customer-marketing.router.js
server/modules/marketing/marketing-dispatch.service.js
server/modules/marketing/marketing-policy.js
server/modules/marketing/platform-marketing.router.js
server/modules/marketing/platform-marketing.service.js
server/services/customer-marketing.service.js
server/services/push-notification.service.js  (تصدير getFirebaseAdmin فقط لمسار التسويق)
server/prisma/schema.prisma
server/prisma/migrations/20261122150000_marketing_platform_foundation/migration.sql
server/test/customer-marketing-router.test.js
server/test/customer-marketing.test.js
server/test/marketing-campaign.service.test.js
server/test/marketing-cohort-planner.test.js
server/test/marketing-dispatch.service.test.js
server/test/marketing-policy.test.js
server/test/platform-marketing-router.test.js
server/test/platform-marketing.service.test.js
```

**الويب والموبايل:**

```text
cafe_owner_web/src/components/MarketingCenter.jsx
cafe_owner_web/src/components/PlatformAdminDashboard.jsx
cafe_owner_web/src/utils/api.js
cupback_mobile/android/app/src/main/AndroidManifest.xml
cupback_mobile/android/app/src/main/kotlin/com/cupback/cupback_mobile/MainActivity.kt
cupback_mobile/ios/Runner/AppDelegate.swift
cupback_mobile/ios/Runner/Info.plist
cupback_mobile/lib/core/services/backend_service.dart
cupback_mobile/lib/core/services/nearby_discovery_service.dart
cupback_mobile/lib/screens/nearby_offer_card.dart
cupback_mobile/lib/screens/offers_screen.dart
cupback_mobile/lib/screens/profile_screen.dart
cupback_mobile/test/core/services/nearby_discovery_service_test.dart
```

**ملف التخطيط السابق:** `docs/superpowers/plans/2026-11-22-cupback-marketing-platform.md`.

### التداخل مع تغييرات أخرى

أبرز تداخلات الملفات التي تحمل تغييرات أقدم أو أوسع من الميزة: `cupback_mobile/android/app/src/main/AndroidManifest.xml`، `MainActivity.kt`، `ios/Runner/AppDelegate.swift`، `ios/Runner/Info.plist`، `lib/screens/profile_screen.dart`، و`lib/screens/offers_screen.dart`. هذه الملفات فيها تغييرات تطبيق أخرى ظاهرة في diff؛ لا أنسب تلك التغييرات كلها لميزة التسويق. كذلك `cafe_owner_web/src/components/` و`cupback_mobile/lib/core/services/` و`server/` مسارات غير متتبعة على مستوى Git، لذلك لا يميز status ملفات الميزة من أي ملفات كانت موجودة محليًا قبلها. لم أعدّل `cafe_owner_web/src/App.jsx` في هذه المراجعة.

### الملفات الحساسة ونتيجة البحث

تحققت من المسارات التالية باستخدام `git check-ignore -v` و`git ls-files`:

| الملف | النتيجة المحلية | Git |
|---|---|---|
| `server/.env` | موجود محليًا | مستثنى بواسطة `.gitignore:32:.env`، غير متتبع |
| `cupback_mobile/android/app/google-services.json` | موجود محليًا | مستثنى بواسطة `.gitignore:41:**/google-services.json`، غير متتبع |
| `cupback_mobile/ios/Runner/GoogleService-Info.plist` | موجود محليًا | مستثنى بواسطة `.gitignore:42:**/GoogleService-Info.plist`، غير متتبع |
| `*.pem` ضمن المسارات المفحوصة | لم يظهر ملف | لا ملف متتبع ظهر في `git ls-files` |

لم أقرأ أو أطبع محتوى هذه الملفات. بحثت في الملفات الجديدة/المتأثرة بقواعد مباشرة عن `BEGIN PRIVATE KEY` و`AIza...` و`private_key = "..."` وعن قيمة literal طويلة مسندة إلى `secret/password/token`: **لا نتائج**. بحث الكلمات العامة `secret` و`password` وحده يعثر على أسماء حقول/معاملات تسجيل الدخول؛ لا يثبت وجود سر. هذه مراجعة regex للمسارات المعنية وليست فحصًا كاملًا لكل تاريخ Git أو artifacts المولدة.

## 2) Migration

- migration الخاصة بهذه الميزة: `server/prisma/migrations/20261122150000_marketing_platform_foundation/migration.sql`، وهي واحدة.
- مجلد migrations كله غير متتبع في Git في الحالة الحالية؛ يحتوي ملفات أقدم أيضًا. لا أخلطها مع migration التسويق.
- **لم أطبقها على أي قاعدة بيانات أو بيئة.** محاولة `docker compose --profile development ps` انتهت بـ`permission denied while trying to connect to the docker API at npipe:////./pipe/dockerDesktopLinuxEngine`. لم أشغّل `migrate deploy`، امتثالًا لطلب القراءة فقط.

### SQL كامل للـmigration

```sql
ALTER TABLE cafes
  ADD COLUMN latitude DECIMAL(9, 6),
  ADD COLUMN longitude DECIMAL(9, 6),
  ADD COLUMN nearby_radius_meters INTEGER;

ALTER TABLE cafes
  ADD CONSTRAINT cafes_latitude_range CHECK (latitude IS NULL OR latitude BETWEEN -90 AND 90),
  ADD CONSTRAINT cafes_longitude_range CHECK (longitude IS NULL OR longitude BETWEEN -180 AND 180),
  ADD CONSTRAINT cafes_nearby_radius_range CHECK (nearby_radius_meters IS NULL OR nearby_radius_meters BETWEEN 50 AND 50000);

CREATE TABLE customer_marketing_state (
  customer_id TEXT PRIMARY KEY REFERENCES customer_accounts(id) ON DELETE CASCADE,
  updated_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE customer_marketing_preferences (
  customer_id TEXT PRIMARY KEY REFERENCES customer_accounts(id) ON DELETE CASCADE,
  marketing_consent BOOLEAN NOT NULL DEFAULT FALSE,
  disclosure_version VARCHAR(80),
  consent_source VARCHAR(40),
  consented_at TIMESTAMPTZ(6),
  revoked_at TIMESTAMPTZ(6),
  updated_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE customer_marketing_preference_history (
  id TEXT PRIMARY KEY,
  customer_id TEXT NOT NULL REFERENCES customer_accounts(id) ON DELETE RESTRICT,
  marketing_consent BOOLEAN NOT NULL,
  disclosure_version VARCHAR(80),
  consent_source VARCHAR(40),
  changed_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX idx_marketing_consent_history_customer
  ON customer_marketing_preference_history(customer_id, changed_at DESC);

CREATE TABLE customer_cafe_marketing_preferences (
  customer_id TEXT NOT NULL REFERENCES customer_accounts(id) ON DELETE CASCADE,
  cafe_id TEXT NOT NULL REFERENCES cafes(id) ON DELETE CASCADE,
  muted BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (customer_id, cafe_id)
);
CREATE INDEX idx_marketing_cafe_mute ON customer_cafe_marketing_preferences(cafe_id, muted);

CREATE TABLE marketing_policy (
  id VARCHAR(20) PRIMARY KEY DEFAULT 'global',
  timezone VARCHAR(50) NOT NULL DEFAULT 'Africa/Cairo',
  push_daily_limit INTEGER NOT NULL DEFAULT 4,
  min_gap_hours INTEGER NOT NULL DEFAULT 4,
  cafe_cooldown_hours INTEGER NOT NULL DEFAULT 240,
  cohort_windows_per_day INTEGER NOT NULL DEFAULT 4,
  in_app_cooldown_hours INTEGER NOT NULL DEFAULT 24,
  nearby_radius_meters INTEGER NOT NULL DEFAULT 200,
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  version INTEGER NOT NULL DEFAULT 1,
  updated_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT marketing_policy_timezone_check CHECK (timezone = 'Africa/Cairo'),
  CONSTRAINT marketing_policy_daily_limit_check CHECK (push_daily_limit BETWEEN 1 AND 24),
  CONSTRAINT marketing_policy_min_gap_check CHECK (min_gap_hours BETWEEN 1 AND 24),
  CONSTRAINT marketing_policy_cafe_cooldown_check CHECK (cafe_cooldown_hours BETWEEN 0 AND 2160),
  CONSTRAINT marketing_policy_windows_check CHECK (cohort_windows_per_day BETWEEN 1 AND 24),
  CONSTRAINT marketing_policy_in_app_cooldown_check CHECK (in_app_cooldown_hours BETWEEN 0 AND 2160),
  CONSTRAINT marketing_policy_radius_check CHECK (nearby_radius_meters BETWEEN 50 AND 50000)
);
INSERT INTO marketing_policy(id) VALUES ('global') ON CONFLICT (id) DO NOTHING;

CREATE TABLE marketing_campaigns (
  id TEXT PRIMARY KEY,
  cafe_id TEXT NOT NULL REFERENCES cafes(id) ON DELETE RESTRICT,
  offer_id TEXT,
  kind VARCHAR(30) NOT NULL DEFAULT 'scheduled_offer',
  status VARCHAR(30) NOT NULL DEFAULT 'draft',
  version INTEGER NOT NULL DEFAULT 1,
  title VARCHAR(160) NOT NULL,
  body VARCHAR(1000) NOT NULL,
  title_en VARCHAR(160),
  body_en VARCHAR(1000),
  audience JSONB NOT NULL DEFAULT '{}'::jsonb,
  scheduled_at TIMESTAMPTZ(6),
  window_start TIMESTAMPTZ(6),
  expires_at TIMESTAMPTZ(6),
  priority INTEGER NOT NULL DEFAULT 100,
  approved_by TEXT,
  approved_at TIMESTAMPTZ(6),
  created_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT marketing_campaigns_status_check CHECK (status IN ('draft','audience_preview','cohort_plan_proposed','pending_approval','scheduled','running','paused','completed','cancelled','expired','failed')),
  CONSTRAINT marketing_campaigns_kind_check CHECK (kind IN ('scheduled_offer','loyalty_reminder')),
  CONSTRAINT marketing_campaigns_window_check CHECK (expires_at IS NULL OR window_start IS NULL OR expires_at > window_start)
);
CREATE INDEX idx_marketing_campaign_schedule ON marketing_campaigns(status, scheduled_at);
CREATE INDEX idx_marketing_campaign_cafe_status ON marketing_campaigns(cafe_id, status);

CREATE TABLE campaign_state_history (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL REFERENCES marketing_campaigns(id) ON DELETE RESTRICT,
  actor_id TEXT,
  action VARCHAR(40) NOT NULL,
  reason TEXT,
  campaign_version INTEGER NOT NULL,
  created_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX idx_campaign_history_campaign ON campaign_state_history(campaign_id, created_at DESC);

CREATE TABLE campaign_recipients (
  id TEXT PRIMARY KEY,
  campaign_id TEXT NOT NULL REFERENCES marketing_campaigns(id) ON DELETE RESTRICT,
  customer_id TEXT NOT NULL REFERENCES customer_accounts(id) ON DELETE RESTRICT,
  cohort_window_id TEXT NOT NULL,
  plan_version INTEGER NOT NULL,
  planned_send_at TIMESTAMPTZ(6),
  status VARCHAR(20) NOT NULL DEFAULT 'proposed',
  reason_code VARCHAR(64),
  reserved_at TIMESTAMPTZ(6),
  created_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT campaign_recipients_status_check CHECK (status IN ('proposed','queued','reserved','sending','accepted','unknown','rejected','deferred','skipped','failed')),
  CONSTRAINT uq_recipient_campaign_customer UNIQUE(campaign_id, customer_id),
  CONSTRAINT uq_recipient_cohort_customer UNIQUE(cohort_window_id, customer_id)
);
CREATE INDEX idx_recipient_campaign_status_schedule ON campaign_recipients(campaign_id, status, planned_send_at);
CREATE INDEX idx_recipient_customer_status ON campaign_recipients(customer_id, status);

CREATE TABLE marketing_exposures (
  id TEXT PRIMARY KEY,
  customer_id TEXT NOT NULL REFERENCES customer_accounts(id) ON DELETE RESTRICT,
  cafe_id TEXT NOT NULL REFERENCES cafes(id) ON DELETE RESTRICT,
  campaign_id TEXT REFERENCES marketing_campaigns(id) ON DELETE RESTRICT,
  channel VARCHAR(12) NOT NULL,
  sent_at TIMESTAMPTZ(6),
  served_at TIMESTAMPTZ(6),
  outcome VARCHAR(24) NOT NULL,
  created_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT marketing_exposures_channel_check CHECK (channel IN ('push','in_app')),
  CONSTRAINT marketing_exposures_channel_time_check CHECK
    ((channel = 'push' AND sent_at IS NOT NULL) OR (channel = 'in_app' AND served_at IS NOT NULL))
);
CREATE INDEX idx_exposure_customer_sent ON marketing_exposures(customer_id, sent_at DESC) WHERE channel='push';
CREATE INDEX idx_exposure_customer_cafe_sent ON marketing_exposures(customer_id, cafe_id, sent_at DESC) WHERE channel='push';
CREATE INDEX idx_exposure_customer_cafe_served ON marketing_exposures(customer_id, cafe_id, served_at DESC) WHERE channel='in_app';

CREATE TABLE delivery_attempts (
  id TEXT PRIMARY KEY,
  recipient_id TEXT NOT NULL REFERENCES campaign_recipients(id) ON DELETE RESTRICT,
  device_id VARCHAR(128) NOT NULL,
  provider_status VARCHAR(24) NOT NULL,
  error_code VARCHAR(120),
  provider_message_id VARCHAR(160),
  attempted_at TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX idx_delivery_attempt_recipient ON delivery_attempts(recipient_id, attempted_at DESC);
```

### ملخص الجداول والقيود

| الجدول | الغرض والأعمدة الأساسية | PK/FK | القيود والفهارس |
|---|---|---|---|
| `cafes` (معدل) | أضيف `latitude DECIMAL(9,6)` و`longitude DECIMAL(9,6)` و`nearby_radius_meters INTEGER`، كلها nullable | PK الموجود لم يتغير | CHECK حدود latitude/longitude/radius؛ لا فهرس جديد. |
| `customer_marketing_state` | `customer_id TEXT`, `updated_at TIMESTAMPTZ(6)`؛ صف قفل فقط بلا counters | PK=`customer_id`; FK إلى `customer_accounts(id)`، CASCADE | PK ينشئ فهرسه. الصف ينشأ lazy بـ`INSERT ... ON CONFLICT DO NOTHING` عند consent أو حجز/خدمة in-app. |
| `customer_marketing_preferences` | customer id، consent، disclosure/source، consented/revoked/updated timestamps | PK/FK customer TEXT، CASCADE | لا UNIQUE/index إضافي. |
| `customer_marketing_preference_history` | سجل تغييرات الموافقة ومعرّف disclosure/source | PK `id TEXT`; FK customer TEXT، RESTRICT | index `(customer_id, changed_at DESC)`. |
| `customer_cafe_marketing_preferences` | customer/cafe، muted، updated | مركب PK `(customer_id,cafe_id)`؛ كلا FK من نوع TEXT، CASCADE | index `(cafe_id,muted)`؛ PK ينشئ فهرسًا تلقائيًا. |
| `marketing_policy` | إعدادات runtime ومنها limit=4، gap=4، cooldown=240، windows=4، radius=200 | PK `id VARCHAR(20)` | CHECKs للنطاقات وtimezone؛ seed global. |
| `marketing_campaigns` | نصوص الحملة، kind/status/version، audience JSONB، جداول وموافقة | PK id TEXT؛ FK cafe TEXT؛ `offer_id` و`approved_by` لا FK | CHECK status/kind/window؛ فهرسا `(status,scheduled_at)` و`(cafe_id,status)`. |
| `campaign_state_history` | سجل الحالة، actor/action/reason/version/time | PK id TEXT؛ FK campaign TEXT RESTRICT | index `(campaign_id,created_at DESC)`. |
| `campaign_recipients` | recipient، window/version/send time/status/reason/reservation | PK id TEXT؛ FK campaign/customer TEXT RESTRICT | status CHECK؛ UNIQUE `(campaign_id,customer_id)` و`(cohort_window_id,customer_id)`؛ فهرسا campaign/status/time وcustomer/status. **لا توجد `superseded`.** |
| `marketing_exposures` | push/in-app exposure وtimestamps/outcome | PK id TEXT؛ FK customer/cafe TEXT RESTRICT، campaign nullable FK TEXT | channel/time CHECK؛ 3 فهارس جزئية حسب channel/customer/cafe. |
| `delivery_attempts` | محاولة لكل token: device id/status/error/message/time | PK id TEXT؛ FK recipient TEXT RESTRICT؛ device id VARCHAR(128) بلا FK إلى device table | index `(recipient_id,attempted_at DESC)`. |

إجابات القيود المطلوبة:

1. `customer_marketing_state` موجود، وينشأ عند الحاجة بـ`INSERT ... ON CONFLICT(customer_id) DO NOTHING` قبل `SELECT ... FOR UPDATE`.
2. `superseded` **غير موجود** في status CHECK أو التنفيذ.
3. `cohort_window_id TEXT` و`plan_version INTEGER` وUNIQUE `(cohort_window_id,customer_id)` موجودة.
4. لا يوجد في migration `CREATE UNIQUE INDEX` مكرر لقيدي UNIQUE داخل `campaign_recipients`. قيود UNIQUE تنشئ فهارسها بذاتها. بقية الفهارس الظاهرة لا تكرر نفس القيد الفريد.
5. `min_gap_hours` له `CHECK BETWEEN 1 AND 24`، والافتراضي `4`.

### أثر migration، إعادة التشغيل، وrollback

- الجداول الجديدة تشير بـFK إلى `customer_accounts` و`cafes` و`marketing_campaigns`، ولا تغيّر `orders` أو `customer_accounts` أو `customer_push_devices` أو `outbox_events`. التغيير الوحيد على جدول قائم هو الأعمدة الثلاثة وقيود CHECK في `cafes`.
- الأعمدة المضافة nullable بلا default؛ لا يوجد backfill ولا طلب إعادة كتابة بيانات ظاهر في SQL. `ALTER TABLE` يحتاج قفل schema على `cafes`، وإضافة CHECK قد تفحص الصفوف القائمة؛ مدة/أثر القفل على حجم production **لم يُقاس**.
- الملف ليس idempotent لإعادة تشغيل SQL يدويًا: `ALTER TABLE ADD COLUMN` و`CREATE TABLE` بلا `IF NOT EXISTS`. Prisma migration runner يسجل migration كمنفذة، لكن إعادة تشغيل الملف نفسه مباشرة ستفشل بعد أول تطبيق.
- لا يوجد rollback script. rollback يدوي مقترح بعد إيقاف worker والتحقق من الحاجة إلى بيانات الجداول الجديدة: إسقاط الجداول بالترتيب العكسي `delivery_attempts`, `marketing_exposures`, `campaign_recipients`, `campaign_state_history`, `marketing_campaigns`, `marketing_policy`, `customer_cafe_marketing_preferences`, `customer_marketing_preference_history`, `customer_marketing_preferences`, `customer_marketing_state`، ثم حذف قيود `cafes_*_range` وأعمدة `nearby_radius_meters`, `longitude`, `latitude`. هذا يفقد كل سجل تسويق/موافقة أُنشئ بعد التطبيق، لذا لا ينفذ دون نسخة احتياطية وقرار مالك البيانات.

### Prisma مقابل SQL

الأمر المتحقق: `npx prisma validate --schema prisma/schema.prisma` من `server/`؛ النتيجة: `The schema at prisma\schema.prisma is valid 🚀`.

هذا يثبت صحة صياغة Prisma فقط، وليس تطابقها مع قاعدة فعلية أو مع كل SQL. فروق/حدود معروفة: Prisma لا يعبّر عن CHECK constraints المضافة هنا، و`marketing_exposures` في SQL يستخدم partial indexes مشروطة بـchannel بينما تعريف Prisma يعرض indexes مركبة عامة؛ لذلك DDL الفهرسة ليس مطابقًا حرفيًا. لم أشغّل `migrate diff` على DB. كذلك migrations الأساسية كلها غير متتبعة في Git في هذه الحالة؛ لا أعرف حالة schema الحية.

## 3) منطق الحجز والتزامن

### حجز recipient — مقتطف حرج كما في التنفيذ

```js
const found = await tx.$queryRawUnsafe(`
  SELECT r.id,r.customer_id AS "customerId",r.campaign_id AS "campaignId",r.status,
    c.cafe_id AS "cafeId",c.title,c.body,c.status AS "campaignStatus",
    c.expires_at AS "expiresAt",p.push_daily_limit AS "dailyLimit",
    p.min_gap_hours AS "minGapHours",p.cafe_cooldown_hours AS "cafeCooldownHours",p.enabled
  FROM campaign_recipients r JOIN marketing_campaigns c ON c.id=r.campaign_id
  CROSS JOIN marketing_policy p WHERE r.id=$1 AND p.id='global' FOR UPDATE OF r,c
`, recipientId);

await tx.$executeRawUnsafe(
  'INSERT INTO customer_marketing_state(customer_id) VALUES($1) ON CONFLICT(customer_id) DO NOTHING',
  item.customerId,
);
await tx.$queryRawUnsafe(
  'SELECT customer_id FROM customer_marketing_state WHERE customer_id=$1 FOR UPDATE',
  item.customerId,
);
```

القفل هنا على recipient/campaign أولًا ثم صف `customer_marketing_state`؛ **ليس** على `customer_accounts`. صف الحالة يُنشأ قبل قفله. بعدها يعاد فحص consent وحالة العميل وmute قبل تحويل recipient من `queued` إلى `reserved`. `customer_marketing_state` نفسه ينسق معاملات التسويق، ولا ينسق order writes.

### حساب limit والفاصل والتبريد

مقتطف الاستعلام المحوري:

```sql
SELECT
  (SELECT COUNT(*)::int FROM marketing_exposures e
   WHERE e.customer_id=$1 AND e.channel='push' AND e.sent_at >= $2 AND e.sent_at < $3) AS sent_today,
  (SELECT COUNT(*)::int FROM campaign_recipients r
   WHERE r.customer_id=$1 AND r.id<>$4 AND r.status IN ('queued','reserved','sending')
     AND COALESCE(r.planned_send_at,r.created_at) >= $2
     AND COALESCE(r.planned_send_at,r.created_at) < $3) AS reserved_today,
  (SELECT MAX(e.sent_at) FROM marketing_exposures e
   WHERE e.customer_id=$1 AND e.channel='push') AS last_sent,
  (SELECT MAX(COALESCE(r.planned_send_at,r.created_at)) FROM campaign_recipients r
   WHERE r.customer_id=$1 AND r.id<>$4 AND r.status IN ('queued','reserved','sending')
     AND COALESCE(r.planned_send_at,r.created_at)<=$5) AS last_planned,
  (SELECT MAX(e.sent_at) FROM marketing_exposures e
   WHERE e.customer_id=$1 AND e.cafe_id=$6 AND e.channel='push') AS cafe_sent,
  (SELECT MAX(COALESCE(r.planned_send_at,r.created_at))
   FROM campaign_recipients r JOIN marketing_campaigns c ON c.id=r.campaign_id
   WHERE r.customer_id=$1 AND c.cafe_id=$6 AND r.id<>$4
     AND r.status IN ('queued','reserved','sending')
     AND COALESCE(r.planned_send_at,r.created_at)<=$5) AS cafe_planned
```

القيم `$2/$3` هي بداية ونهاية يوم `Africa/Cairo` محولتين إلى UTC بواسطة `getCairoDayBounds`. عند الإرسال يحسب daily cap من exposures الفعلية لليوم **مع** recipients المخططة/المحجوزة في حالات `queued/reserved/sending` ضمن اليوم. ويحسب gap/cafe cooldown من آخر exposure، ومعه planned recipient نشط غير مستقبلي. حالات `proposed` لا تدخل استعلام الحجز هذا؛ تدخل التخطيط فقط. هذه الحسابات قرأتها من SQL، ولم تختبرها على Postgres متزامن.

### cohort planner وإعادة التخطيط

- `cohort_window_id` يأخذ شكل `YYYY-MM-DD:ordinal` حيث التاريخ يوم Cairo والـordinal يبدأ من 1. عدد النوافذ من `marketing_policy.cohort_windows_per_day`، افتراضيًا 4. كل نافذة قسم زمني متساوٍ من يوم القاهرة إلى UTC.
- `planned_send_at` يبدأ عند `window.start` ويتدرج بخطوات بحسب رقم assignment مقسومًا على عدد المستخدمين المرشحين في النافذة؛ لا توجد قياسات capacity مستخدمة في هذه المعادلة.
- الترتيب يعطي `loyalty_reminder` أولوية قبل `scheduled_offer`، ثم يوازن عدد التعيينات حسب `weights`، ثم أقدم نشاط للكافيه، ثم priority/hash. النشاط يجمع `marketing_exposures` وrecipients في `proposed/queued/reserved/sending` من النوافذ الحالية أو الخطط المعتمدة. هذا يمنع تكرار cafe في خطة الأربع نوافذ إذا كانت candidate data والخطة كاملة.
- لا يوجد تحديث يعلّم الصفوف القديمة `superseded` أو يبطل كل مقترحات النافذة قبل إعادة التخطيط. upsert يستهدف `ON CONFLICT(cohort_window_id,customer_id)`؛ فإذا اختلف `campaign_id` قد يصطدم بـUNIQUE `(campaign_id,customer_id)` لصف قديم في نافذة أخرى. إعادة التخطيط لتاريخ سابق/حملة سابقة **غير آمنة ومختبرة جزئيًا فقط**. كما أن `planVersion` هو أكبر campaign version المحدد وليس عداد plan مستقل.
- endpoint المسماة `cohort-preview` تنفذ `generateCohortPlan` الذي يكتب recipients ويغير campaign status إلى `cohort_plan_proposed`. إذًا لا يوجد dry-run بلا كتابة. يوجد `recipientCount` و`excludedCount` و`countsByCafe` في الاستجابة وتعرضها الشاشة، لكنها تعداد الخطة المكتوبة، وليست عددًا متوقعًا موثوقًا بعد محاكاة dispatch والحدود اللحظية.
- `previewAudience` يعرض أسباب eligibility الأساسية من consent/device/exposures، لكنه لا يحسب الحجوزات النشطة في الخطة ولا يعمل snapshot transaction واحدًا مع التخطيط. لذلك الرقم قد يتغير قبل الاعتماد.

## 4) Queue والإرسال

- الاسم: `cupback-marketing`؛ إعدادات BullMQ: 3 attempts، exponential backoff يبدأ 5 ثوانٍ، وإزالة المكتمل بعد يوم. العامل concurrency الافتراضي 2، محدود بين 1 و4 عبر `MARKETING_QUEUE_CONCURRENCY`.
- queue الطلبات `cupback-events` وqueue التسويق منفصلتان بالاسم والـWorker والـconcurrency، لكن تستخدمان **نفس Redis connection/process** ونفس ملف worker. العزل يمنع استهلاك queue الطلبات، لكنه ليس عزلًا لخدمة Redis أو موارد process.

### مقتطف التهيئة من `server/jobs/worker.js`

```js
marketingQueue = getMarketingQueue();
await withTimeout(() => marketingQueue.waitUntilReady(), DEPENDENCY_STARTUP_TIMEOUT_MS, 'Marketing queue startup');

const marketingAdmin = await getFirebaseAdmin();
const marketingService = createMarketingDispatchService({ prisma, firebaseAdmin: marketingAdmin });
marketingWorker = new Worker('cupback-marketing', async (job) =>
  marketingService.dispatchRecipient(job.data.recipientId),
{ connection, concurrency: Math.max(1, Math.min(4, Number(process.env.MARKETING_QUEUE_CONCURRENCY || 2))) });
marketingWorker.on('failed', (job, error) => console.error('Marketing job failed', job?.id, error.message));
marketingWorker.on('error', (error) => console.error('Marketing queue worker error', error.message));
await withTimeout(() => marketingWorker.waitUntilReady(), DEPENDENCY_STARTUP_TIMEOUT_MS, 'Marketing worker startup');

loop = dispatchOutbox();
marketingLoop = dispatchMarketingQueue();
```

dispatcher يقرأ حتى 100 recipient due من PostgreSQL كل ثانية ويضيف jobs بمعرّف زمني، ثم العامل يحجز ويعيد الفحص. لا يوجد اختبار يثبت jobs على Redis فعلية.

مقتطف dispatch/recovery من `worker.js` كما هو:

```js
async function dispatchMarketingQueue() {
  while (!stopping) {
    try {
      // A stale reservation is safe to retry because provider sending had not started.
      await prisma.$executeRawUnsafe(`
        UPDATE campaign_recipients SET status='queued',reserved_at=NULL,reason_code='STALE_RESERVATION_RECOVERED'
        WHERE status='reserved' AND reserved_at<NOW()-INTERVAL '5 minutes'
      `);
      // A stale sending state is conservatively counted as unknown; never send it twice automatically.
      const uncertain = await prisma.$queryRawUnsafe(`
        UPDATE campaign_recipients SET status='unknown',reason_code='WORKER_LOST_DURING_SEND'
        WHERE status='sending' AND reserved_at<NOW()-INTERVAL '5 minutes'
        RETURNING id,customer_id AS "customerId",campaign_id AS "campaignId"
      `);
      for (const recipient of uncertain) {
        const cafes = await prisma.$queryRawUnsafe('SELECT cafe_id AS "cafeId" FROM marketing_campaigns WHERE id=$1', recipient.campaignId);
        if (cafes.length) await prisma.$executeRawUnsafe(`
          INSERT INTO marketing_exposures(id,customer_id,cafe_id,campaign_id,channel,sent_at,outcome)
          VALUES($1,$2,$3,$4,'push',NOW(),'unknown')
        `, `uncertain:${recipient.id}`, recipient.customerId, cafes[0].cafeId, recipient.campaignId);
      }
      await prisma.$executeRawUnsafe(`
        UPDATE campaign_recipients r SET status='skipped',reason_code='CAMPAIGN_EXPIRED'
        FROM marketing_campaigns c WHERE c.id=r.campaign_id AND r.status IN ('queued','deferred')
          AND c.expires_at IS NOT NULL AND c.expires_at<=NOW()
      `);
      const due = await prisma.$queryRawUnsafe(`
        SELECT r.id FROM campaign_recipients r
        JOIN marketing_campaigns c ON c.id=r.campaign_id
        CROSS JOIN marketing_policy p
        WHERE p.id='global' AND p.enabled=TRUE AND r.status IN ('queued','deferred')
          AND COALESCE(r.planned_send_at,NOW())<=NOW()
          AND c.status IN ('scheduled','running')
          AND (c.expires_at IS NULL OR c.expires_at>NOW())
        ORDER BY COALESCE(r.planned_send_at,r.created_at),r.id LIMIT 100
      `);
      for (const recipient of due) {
        await marketingQueue.add('dispatch-recipient', { recipientId: recipient.id }, {
          jobId: `marketing:${recipient.id}:${Math.floor(Date.now() / 60000)}`,
        });
      }
    } catch (error) {
      console.error('Marketing queue dispatch failed; recipients remain in PostgreSQL for retry:', error.message);
    }
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
}
```

### إعادة الفحص وFCM والـunknown

- consent وcustomer active وmute والحدود يعاد فحصها قبل الحجز؛ `SELECT ... FOR UPDATE` على `customer_marketing_state` يحمي reservation من reservation تسويقي متزامن لنفس العميل. FCM خارج transaction الحجز.
- يستخدم `sendEachForMulticast` دفعة حتى 500 registration tokens حسب تعليق التنفيذ؛ دقة الحد الفعلية يجب مراجعتها على نسخة Firebase Admin SDK المستخدمة، ولم أشغلها.
- لكل response في نتيجة multicast يكتب `delivery_attempts` بحالة `accepted/rejected/failed`. invalid registration token يعطّل device. إذا فشل استدعاء المزود أو لم يمكن تحديد النتيجة، تكتب exposure `unknown` وrecipient `unknown` ولا يعاد إرسال recipient تلقائيًا.
- exposure الفعلية تسجل بعد رجوع FCM: `accepted` عند نجاح token واحد أو أكثر، `rejected` عند فشل جميع الردود، و`unknown` عند exception/فقد worker. في in-app يسجل `served` وقت خدمة response داخل transaction.
- إذا ضاع worker وrecipient في `reserved` أقدم من 5 دقائق، يعاد إلى `queued` لأن FCM لم يبدأ وفق انتقال الحالات. إذا ظل `sending` أكثر من 5 دقائق، يتحول إلى `unknown` ويضاف exposure `unknown` لتجنب إعادة إرسال محتملة.
- الحماية من إعادة إرسال push مقبول تعتمد على تمييز `sending` كـunknown وعدم إعادة إدراجه. لا توجد idempotency key لدى FCM تثبت استحالة duplicate على مستوى المزود. إن حدث crash بعد استجابة FCM وقبل commit سجل النتائج، سيصنفه recovery كـunknown ولن يحاول الإرسال مرة أخرى تلقائيًا؛ قد لا يسجل نجاحًا حقيقيًا لكل token، لكنه يتجنب retry المكرر.
- recipient بلا active devices يصبح `skipped`; إذا Firebase غير مهيأ يرجع إلى queued ويُعاد فحصه في دورات لاحقة، ويعتمد الإرسال الفعلي على secret محلي غير متحقق منه هنا.

## 5) عزل إشعارات الطلب

- `server/services/push-notification.service.js` تغير فقط بإظهار `getFirebaseAdmin` كـexport ليستخدمه worker التسويق. لم أغيّر `buildOrderPushPayload` أو `sendOrderPushNotifications` أو شروط `order.updated`.
- `server/jobs/worker.js` تغير بإضافة marketing worker/loop وإغلاقهما ضمن shutdown؛ handler الموجود لـ`cupback-events` و`shouldSendOrderStatusNotification` بقي منفصلًا. لا توجد queue منفصلة Redis instance.
- **لا توجد اختبارات صريحة** تثبت هذه السيناريوهات الثلاثة: daily limit لا يمنع «طلبك جاهز»، opt-out لا يمنع transactional order push، أو تعطل marketing worker لا يؤثر على jobs الطلبات. توجد اختبارات عامة قديمة لإشعارات الطلب، لكنها لا تثبت هذه التفاعلات الجديدة. لم أختبر regression حيًا.

## 6) API والصلاحيات

كل المسارات التالية يمر عليها router خاص؛ لا يوجد rate limit تسويقي مخصص معروف في هذه المسارات. مصادقة API العامة/session موجودة؛ التحقق الدقيق لبعض القيم manual داخل services، وليس JSON schema موحدًا.

| المسار | الطريقة | الدور | Validation / ملاحظات |
|---|---|---|---|
| `/api/customer/marketing-preferences` | GET | customer session | يعيد preference وmutes. |
| `/api/customer/marketing-preferences` | PUT | customer session | `enabled` boolean وdisclosure عند opt-in؛ هوية العميل من session. |
| `/api/customer/marketing-preferences/cafes/:cafeId` | PUT | customer session | `muted` boolean وid محدود؛ لا UI كتم موثق في Flutter. |
| `/api/customer/offers/nearby/coordinates` | GET | customer session | يعيد إحداثيات الكافيهات المكوّنة؛ الخدمة نفسها تقبل `configuredOnly`, وroute يطلبها. |
| `/api/offers/nearby` | GET | customer session | يلزم `cafe_id` فقط؛ حد طول/فراغ داخل الخدمة. query `latitude/longitude` يتم تجاهلهما في تمرير الخدمة. |
| `/api/platform/marketing/policy` | GET/PUT | `platform_admin` | حدود السياسة تُراجع بواسطة `normalizeMarketingPolicy`. |
| `/api/platform/marketing/cafes` | GET | `platform_admin` | قائمة الفروع/إحداثياتها. |
| `/api/platform/marketing/cafes/:id/location` | PUT | `platform_admin` | latitude [-90,90]، longitude [-180,180]، radius [50,50000]. |
| `/api/platform/marketing/campaigns` | GET/POST | `platform_admin` | إنشاء مسودة: نص حتى 160/1000، نوع audience واحد، priority 1–1000. |
| `/api/platform/marketing/campaigns/:id` | PATCH | `platform_admin` | يسمح بتعديل draft/proposed؛ service يتحقق من المحتوى. |
| `/api/platform/marketing/campaigns/:id/audience-preview` | POST | `platform_admin` | لا body مهم؛ returns aggregate eligibility. |
| `/api/platform/marketing/cohort-preview` | POST | `platform_admin` | campaignIds من 1–50 في service؛ ينشئ plan فعليًا رغم الاسم. |
| `/api/platform/marketing/campaigns/:id/approve` | POST | `platform_admin` | لا يعتمد قبل وجود proposed recipients. |
| `/api/platform/marketing/campaigns/:id/{pause,resume,cancel}` | POST | `platform_admin` | انتقالات حالة مسموح بها في service. |

مقتطف الحماية الإداري:

```js
if (!session || session.role !== 'platform_admin') {
  return sendJson(res, 403, { success: false, error: 'غير مصرح: يتطلب إدارة المنصة.' });
}
```

اختبار mock يؤكد أن `cafe_owner` يحصل على 403 في policy route. لم أختبر session/cookie حقيقيًا ولا جميع المسارات ضد كل role.

### handler كامل لمسار العرض القريب

```js
if (nearbyOfferPath && method === 'GET') {
  const url = new URL(req.url, 'http://localhost');
  const cafeId = url.searchParams.get('cafe_id');
  if (!cafeId) return sendJson(res, 400, { success: false, error: 'cafe_id is required.' });
  const data = await marketingService.serveNearbyOffer(customer.id, cafeId);
  return sendJson(res, 200, { success: true, data: data || null });
}
```

الـhandler لا يقرأ latitude/longitude ولا يمررهما. اختبار router يرسل query فيها latitude/longitude ويتحقق أن arguments للخدمة هي customerId وcafeId فقط. بحثت عن تسجيل `req.url`/query في index والخدمات ذات الصلة؛ وجدت parsing للـURL ورسالة خطأ عامة، ولم أجد app-level request logger يحفظ الإحداثيات في analytics. لا أعرف إعدادات reverse proxy/APM خارج هذه الملفات، ولا أستطيع نفي تسجيل query string هناك.

## 7) الموافقة والامتثال (Flutter وBackend)

### opt-in/opt-out

النص الظاهر حرفيًا في profile:

> اسمح بإرسال عروض CupBack التسويقية. يمكنك إيقافها من هنا في أي وقت. هذه الموافقة منفصلة عن إذن إشعارات النظام.

يوجد `SwitchListTile` في صفحة الحساب لتشغيل/إيقاف الموافقة. Flutter يستدعي GET/PUT لتفضيل العميل. backend يأخذ customer id من session، يقفل صف `customer_marketing_state`، يحدث `customer_marketing_preferences`، ويضيف سجلًا إلى `customer_marketing_preference_history` مع وقت ومصدر ونسخة disclosure. marketing worker يعيد فحص consent قبل الحجز. التسجيل/الاختبار على جهاز لم يتم.

الموافقة منفصلة في الكود عن OS permission وعن device token؛ إلا أن audience push يحتاج consent وdevice enabled معًا. إيقاف التسويق لا يغيّر قواعد إشعارات الطلب في الكود الحالي.

### إذن الموقع والإحداثيات

- زر «اعثر على الأقرب» فقط يبدأ التدفق. يظهر الشرح:

  > بعد موافقتك، يستخدم CupBack موقعك أثناء هذه الشاشة لاختيار أقرب فرع فقط. لا نرسل موقعك إلى الخادم. يمكنك رفض الإذن ومتابعة تصفح الكافيهات يدويًا.

- بعد الشرح، التطبيق يفحص marketing consent، ثم يطلب الموقع foreground. الرفض يرجع برسالة تسمح بالتصفح اليدوي في الكود؛ لم أتحقق عمليًا من تجربة رفض الإذن.
- موقع الكافيه يأتي من إعداد منصة admin. التطبيق ينزل coordinates عامة ويحسب haversine وأقرب فرع ضمن radius على الجهاز، ثم يرسل `cafe_id` فقط.
- النص أعلاه يوحي أن «موافقتك» هي إذن الموقع، لكن التطبيق يفحص consent التسويقية منفصلًا قبل system location prompt. لم أتحقق من جودة صياغة UX/المراجعة القانونية.

إضافات Android كما هي:

```xml
<uses-permission android:name="android.permission.ACCESS_COARSE_LOCATION"/>
<uses-permission android:name="android.permission.ACCESS_FINE_LOCATION"/>
```

لا يوجد `ACCESS_BACKGROUND_LOCATION` في الملف المفحوص.

إضافة iOS كما هي:

```xml
<key>NSLocationWhenInUseUsageDescription</key>
<string>نستخدم موقعك أثناء فتح شاشة العروض القريبة لاختيار أقرب فرع لك. يمكنك متابعة تصفح الكافيهات يدويًا إذا رفضت الإذن. لا نرسل موقعك إلى الخادم.</string>
```

لا يوجد `UIBackgroundModes` للموقع ولا `NSLocationAlways...` في `Info.plist` المفحوص. لم أضف location plugin؛ التنفيذ native MethodChannel، لذلك لا يوجد plugin جديد يضيف background permission ضمنيًا بحسب `pubspec.yaml`. لم أبنِ Android merged manifest، ولم أشغّل Android build، ولم أختبر Apple app build أو جهازًا فعليًا؛ لذلك لا أؤكد manifest الناتج بعد الدمج.

رفض الإذن لا يمنع فتح التطبيق أو التصفح اليدوي حسب فروع الكود؛ **هذا استنتاج من القراءة لا اختبار قبول فعلي**. لم أعدل Privacy Policy أو Google Play Data Safety. يحتاج المطور مراجعة الإفصاح وسياسة الخصوصية ونماذج Data Safety وملاحظات Apple بما يطابق استخدام foreground location وmarketing consent، ومراجعة القانون 151/2020.

## 8) لوحة الأدمن

المتاح في component: عرض/تعديل سياسة runtime، إدخال إحداثيات/radius للكافيه، إنشاء مسودة Push، اختيار الحملات، عرض audience aggregate، إنشاء cohort plan، اعتماد/جدولة، وأزرار pause/resume/cancel. التحقق كان `npm run build` للويب فقط؛ لا API integration حي.

غير مكتمل مقارنة بتصميم المنصة:

- لا تقارير delivery/queue lag/accepted/unknown/open/click أو شاشة delivery attempts.
- audience builder الحالي type واحد `consented_push_users`، وليس builder segments/capabilities كاملًا.
- لا توجد محاكاة dry-run خالية من DB writes ولا قياس سعة حقيقي؛ مسار cohort-preview يحفظ الصفوف.
- لا يوجد مصدر ولاء متصل لتوليد `loyalty_reminder`؛ الأولوية النوعية موجودة في planner فقط.
- pause/resume/cancel موجودة كـroutes/UI، لكن لم أتحقق من سباق العامل معها أو تجربة end-to-end.
- لا يوجد تنفيذ معلن لموافقة كافيه على حملة قبل platform admin، ولا schedule editor متكامل للوقت/نافذة لكل حملة.

## 9) الاختبارات والفحوص

### ملفات اختبار الميزة وتغطيتها

| الملف | التغطية |
|---|---|
| `server/test/marketing-policy.test.js` | defaults، نطاق gap، Cairo bounds، cohort ids/windows. |
| `server/test/customer-marketing.test.js` | state lock/history، رفض قيم consent، customer/cafe mute. Mocks. |
| `server/test/customer-marketing-router.test.js` | session، منع body من اختيار customer، nearby يمرر cafe id فقط، غياب cafe_id. Mocks. |
| `server/test/platform-marketing.service.test.js` | تحديث policy/range، coordinate query. Mocks. |
| `server/test/platform-marketing-router.test.js` | دور admin مقابل cafe_owner، توجيه preview. Mocks. |
| `server/test/marketing-cohort-planner.test.js` | أربعة windows لا تعيد الكافيه للمستخدم، تعيينات disjoint/weights، loyalty priority. Pure unit tests. |
| `server/test/marketing-campaign.service.test.js` | validation للجمهور والمحتوى والحدود. |
| `server/test/marketing-dispatch.service.test.js` | recipient غير queued يتخطى دون كتابة. لا يختبر reservation ناجحًا أو FCM. |
| `cupback_mobile/test/core/services/nearby_discovery_service_test.dart` | أقرب فرع/radius، لا تطابق خارج radius، default radius. لم يكتمل تشغيله. |

**لا يوجد اختبار concurrency حقيقي بحجزين متوازيين على PostgreSQL**؛ الاختبارات backend تستخدم mocks، وplanner اختبار pure function. لا يوجد اختبار قبول يثبت عدم انتظار order create/status update، ولا FCM partial failure، ولا manifest merged.

### أوامر ونتائج فعلية

| الأمر | النتيجة |
|---|---|
| `npm test` من `server/` | 137 tests؛ 136 pass، 0 fail، 1 skipped. |
| `node --test --test-reporter=spec test/marketing*.test.js test/customer-marketing*.test.js test/platform-marketing*.test.js` | 26 tests، كلها pass. |
| `node --check modules/marketing/marketing-dispatch.service.js` و`node --check jobs/worker.js` | لا syntax errors (exit 0). |
| `npx prisma validate --schema prisma/schema.prisma` من `server/` | schema valid. لا يثبت DB drift. |
| `npm run build` من `cafe_owner_web/` | Vite build نجح؛ حذّر أن JS chunk أكبر من 500 kB. |
| `flutter test test/core/services/nearby_discovery_service_test.dart` | ظل بلا output؛ أوقفته. لم ينتج pass/fail. |
| `flutter analyze --no-pub` بمهلة 20 ثانية | انتهت المهلة بلا analyzer result. |
| `dart format --output=none --set-exit-if-changed lib test` | أمر قراءة بلا كتابة؛ قال `Formatted 53 files (19 changed)`، أي توجد ملفات تحتاج format. شمل ملفات غير مرتبطة قديمة؛ لم أصلحها امتثالًا لطلب القراءة فقط. |
| `docker compose --profile development ps` | فشل اتصال Docker API: `permission denied ... DockerDesktopLinuxEngine`. |

لم أترك أمرًا معلقًا في هذه الجولة؛ Flutter analyzer أوقف بعد 20 ثانية، وFlutter test السابق أوقف بعد استمرار الصمت. لا أستنتج من ذلك أن Flutter code صحيح أو خاطئ.

## 10) فجوات ومخاطر وخطوات ما قبل push

### نقاط تستحق تدقيق المراجع

1. **إعادة التخطيط وقيد uniqueness:** لا `superseded` ولا تنظيف شامل للخطة القديمة؛ تعارض UNIQUE محتمل كما سبق، وتغيير campaign لنفس customer/window قد يعيد استخدام صف قائم. يلزم قرار واضح عن plan version وإبطال recipients القديمة قبل أي تفعيل حقيقي.
2. **dry-run غير حقيقي:** `cohort-preview` يكتب إلى DB ويغير status؛ التسمية وواجهة dry-run قد توهم المشغل أن العملية بلا أثر.
3. **consent في nearby race:** `serveNearbyOffer` يفحص consent وmute قبل transaction، ثم يقفل state ويطبق cooldown من دون إعادة فحص consent داخل transaction. opt-out متزامن بين الفحص والخدمة قد يسمح بعرض in-app بعد الإلغاء. لم أشغّل هذا السباق.
4. **ترشيح الجمهور غير مكتمل:** preview لا يحتسب active reservations/plans، ولا يضمن أن العدد المعروض هو عدد الإرسال الفعلي بعد إعادة الفحص.
5. **تغطية concurrency وorder isolation مفقودة:** كل اختبارات الحجز mocks؛ لم تثبت سلوك PostgreSQL FK locks أو transactional order regressions.
6. **Recovery/FCM:** لا test crash window، ولا FCM integration، ولا DB failure بعد قبول المزود. حالة unknown محافظة لكنها قد تصنف notification لم تصل على أنها exposure. لا ضمان exactly-once من FCM.
7. **Android old-version timeout:** في `MainActivity`، مسار `getCurrentLocation` الحديث يعالج timeout على مستوى callback؟ لا يوجد timeout Android عام في كود `MainActivity`، ومسار `requestSingleUpdate` للأجهزة الأقدم قد يظل منتظرًا إذا لم يصل callback. يلزم اختبار/timeout قبل اعتماد UX.
8. **Mobile validation:** Flutter analyzer انتهت مهلته؛ format report وجد 19 ملفًا تحتاج تنسيقًا، وFlutter test لم ينتج نتيجة.
9. **Database/manifest:** migration غير مطبقة، لا `migrate deploy` ولا schema diff على DB، ولا merged manifest/Android build.
10. **Git hygiene:** توجد تعديلات محلية كثيرة وحذف صور غير مرتبطة، و`server/` وcomponent directories غير متتبعة بالكامل. `git diff --stat` لا يصف كامل الملفات التي قد تدخل commit.
11. **خصوصية وتشغيل:** مراجعة reverse proxy/APM غير ممكنة من الملفات؛ Data Safety/Privacy Policy لم تتحدث؛ secrets local ignored لم تُقرأ.
12. **قرارات تنفيذية افترضتها:** default أربع windows equal-duration؛ خطة planning تخزن proposals فورًا؛ FCM batch لكل recipient لا batch عبر عدة recipients؛ قصر audience على consented push؛ map `unknown` عند stale send لتجنب retry. هذه تحتاج اعتماد design/product قبل rollout.

### خطوات ما قبل push المقترحة، بالترتيب

1. اعزل/وثق كل التغييرات الموجودة مسبقًا، وافحص `git status --short --untracked-files=all` يدويًا. لا تضف مجلدات untracked كاملة دون مراجعة؛ تأكد أن `.env` وFirebase files تبقى ignored.
2. أصلح semantics إعادة التخطيط: plan version مستقل، supersede/cancel آمن، وتغطية تعارض UNIQUE؛ أعد تسمية endpoint أو افصل preview بلا كتابة عن persist plan.
3. أعد فحص consent/mute داخل transaction لمسار in-app قبل تسجيل `served`.
4. أضف اختبارات PostgreSQL فعلية للتزامن، وإشعار order-ready تحت cap/opt-out/marketing worker outage، واختبارات dispatcher للـeligibility وdaily/gap/cooldown وFCM partial/unknown/recovery.
5. شغّل migrations على قاعدة development نظيفة ونسخة ممثلة، ثم `migrate diff/status` وراجِع locks/constraints والـschema drift قبل أي production.
6. شغّل `flutter analyze` وDart format check بعد معالجة/تحديد ملفات التنسيق، و`flutter test`، وابنِ Android merged manifest وتحقق من foreground-only permissions؛ اختبر iOS على macOS وجهاز.
7. اختبر end-to-end باستخدام Firebase project تجريبي وregistration tokens تجريبية، وتحقق من pause/cancel/retry وعدم أثرها على order notifications.
8. أضف تحديث Privacy Policy/Data Safety/متطلبات القانون 151/2020، وافحص access logs/APM للتأكد أنها لا تحتفظ بموقع العميل أو query غير مقصود.
9. راجع تقارير التشغيل والقياسات، ثم جهز diff/commit منفصلًا للميزة فقط بعد اعتماد النقاط السابقة.

---

**خلاصة المراجعة:** يوجد أساس تنفيذي واسع، لكن لا أوصي بـpush أو إرسال حقيقي قبل حسم إعادة التخطيط وdry-run وconsent race وتشغيل migration واختبارات DB/FCM/Flutter. هذه خلاصة مراجعة للكود المقروء؛ ليست شهادة تشغيل production.
