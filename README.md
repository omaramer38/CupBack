# ☕ CupBack — منصة إدارة المقاهي المتكاملة والربط اللحظي (Multi-Tenant Café Marketplace & SDUI Platform)

> **توثيق مرجعي شامل لمعمارية CupBack:** تطبيق الموبايل (`cupback_mobile`)، بوابة أصحاب المقاهي وإدارة المنصة (`cafe_owner_web`)، الخادم والـ Workers (`server`)، آلية إرسال الإشعارات لحظياً وحماية السيرفر من الضغط، وكافة الصفحات والمميزات المتاحة للمستخدمين.

---

## 📑 فهرس المحتويات
1. [نظرة عامة على المشروع والمكونات](#-نظرة-عامة-على-المشروع-والمكونات)
2. [التقنيات المستخدمة (Tech Stack)](#-التقنيات-المستخدمة-tech-stack)
3. [المعمارية العامة وحماية السيرفر والأمان](#-المعمارية-العامة-وحماية-السيرفر-والأمان)
4. [نظام الإشعارات الكامل: كيف يُرسل وكيف لا يضغط السيرفر](#-نظام-الإشعارات-الكامل-كيف-يُرسل-وكيف-لا-يضغط-السيرفر)
5. [تطبيق الموبايل (`cupback_mobile`): الصفحات والمميزات وما يفعله المستخدم](#-تطبيق-الموبايل-cupback_mobile-الصفحات-والمميزات-وما-يفعله-المستخدم)
6. [بوابة الويب (`cafe_owner_web`): لوحة المقهى ولوحة مدير المنصة](#-بوابة-الويب-cafe_owner_web-لوحة-المقهى-ولوحة-مدير-المنصة)
7. [قاعدة البيانات (PostgreSQL + Prisma)](#-قاعدة-البيانات-postgresql--prisma)
8. [التشغيل المحلي والاختبار](#-التشغيل-المحلي-والاختبار)
9. [هيكل ملفات المشروع](#-هيكل-ملفات-المشروع)

---

## 🌟 نظرة عامة على المشروع والمكونات

**CupBack** هو نظام SaaS متعدد المستأجرين (Multi-Tenant) يربط عملاء المقاهي بأصحاب المقاهي وإدارة المنصة في وقتٍ واحد:

| المكون | المجلد | الجمهور المستهدف | الدور الأساسي |
|---|---|---|---|
| **تطبيق الموبايل الموحد** | `cupback_mobile/` | العملاء + (وضع سريع لصاحب المقهى) | تصفح المقاهي، تخصيص المشروبات، الطلب Pickup، تتبع الطلب لحظياً، بطاقات الولاء، العروض، والإشعارات. |
| **بوابة الويب** | `cafe_owner_web/` | أصحاب المقاهي + الموظفين + مدير المنصة | إدارة الطلبات الحية (KDS)، المنيو والمخزون (86)، العروض والولاء، البراندينج (SDUI)، وإدارة المنصة والحملات التسويقية والمالية. |
| **الخادم ومحرّك المهام** | `server/` | جميع التطبيقات | REST API، بث أحداث لحظي عبر SSE + Redis Pub/Sub، نظام Transactional Outbox، طوابير BullMQ، وإرسال FCM Push. |

---

## 🛠️ التقنيات المستخدمة (Tech Stack)

| الطبقة | التقنية | التفاصيل من الكود الفعلي |
|---|---|---|
| **تطبيق الموبايل** | **Flutter (Dart SDK ^3.13.5)** | `google_fonts` (تغيير الخطوط ديناميكياً في وقت التشغيل)، `firebase_core` & `firebase_messaging`، `flutter_local_notifications`، `flutter_secure_storage`، `shared_preferences`. |
| **بوابة الويب** | **React + Vite** | واجهة SPA سريعة تدعم تعدد الأدوار (صاحب مقهى، موظف بصلاحيات RBAC، مدير منصة) مع Lazy Loading للمكونات وتقارير PDF/CSV. |
| **الخادم والـ API** | **Node.js (ESM)** | REST API مع دعم Server-Sent Events (`/api/events`)، ضغط وتخزين الصور (S3/CloudFront أو تخزين محلي في التطوير). |
| **قاعدة البيانات** | **PostgreSQL 16 + Prisma ORM (^5.22.0)** | مخطط علائقي متكامل (`server/prisma/schema.prisma`) يضم **71 موديلاً** عبر الكتالوج والطلبات والولاء والتسويق والمالية والحوكمة. |
| **الكاش والطوابير** | **Redis 7 (`ioredis`) + BullMQ (^5.58.5)** | تخزين مؤقت للكتالوج والتقارير وإحداثيات المقاهي، قفل موزع للطلبات، Rate Limiting، و3 طوابير منفصلة في BullMQ. |
| **الإشعارات (Push)** | **Firebase Admin SDK (^14.5.1)** | إرسال مجمّع `sendEachForMulticast` (حتى 500 توكن في الطلب الواحد) مع قنوات Android عالية الأولوية وAPNs لـ iOS. |

---

## 🏗️ المعمارية العامة وحماية السيرفر والأمان

### 1. التصميم اللحظي بدون Polling (Zero-Polling Architecture)
بدلاً من أن يرسل تطبيق الموبايل أو لوحة التحكم طلبات متكررة كل ثانية للسيرفر (`Polling`):
- يفتح العميل أو صاحب المقهى اتصال **SSE** مصادقاً على `/api/events` (بحد أقصى `MAX_SSE_CLIENTS=5000` للعملية، ومعدل اتصال محمي لكل IP ولكل مستخدم).
- يتم فلترة كل حدث قبل إرساله عبر `isSyncEventAuthorizedForContext` (`server/services/live-event-access.service.js`) بحيث لا تصل أحداث مقهى لمقهى آخر، ولا تصل أحداث طلب عميل لعميل آخر، بينما تصل تحديثات الثيم والكتالوج العامة للجميع.
- في الموبايل، يعتمد `CustomerOrderUpdateService` (`cupback_mobile/lib/core/services/customer_order_update_service.dart`) على إشارات SSE وFCM لتحديث شاشة تتبع الطلب دون أي مؤقت دوري لقراءة قاعدة البيانات، مع دمج الطلبات المتزامنة (`_inFlight` / `_refreshPending`) ومنع التكرار.

### 2. الأمان (Security)
- **الجلسات والتوثيق:** توقيع الجلسات بـ `HMAC-SHA256` (`AUTH_TOKEN_SECRET` بطول لا يقل عن 32 بايت) باستخدام `timingSafeEqual` لمنع هجمات التوقيت.
- **كلمات المرور:** تشفير `scrypt` بملح عشوائي (`server/auth/security.js`) مع حد أدنى 12 حرفاً لحسابات الملاك و16 حرفاً لمدير المنصة.
- **توثيق العملاء بـ OTP:** حجز تحدي الـ OTP وتحديث حدود المحاولات داخل معاملة PostgreSQL واحدة مع قفل `pg_advisory_xact_lock` على مفتاح `otp-request:<purpose>:<phoneHash>` (`server/docs/customer-otp.md`)، ومزوّد SMS وهمي محصور ببيئتي `development` و`test` فقط.
- **صلاحيات الموظفين (RBAC):** عزل صلاحيات طاقم المقهى في `server/services/cafe-rbac.service.js` (`orders`, `menu`, `stock`, `customers`, `payroll`, `reports`, أو `ownerOnly`).
- **فحص الصور المرفوعة:** التحقق من **Magic Bytes** الفعلية للملف (`PNG`, `JPG`, `WebP`, `GIF`) وليس الامتداد أو MIME فقط (`server/services/image-upload.service.js`)، مع ضغط الصور من جهة العميل (مثل `compressImageForPush` بعرض أقصى `1024px`) وحد أقصى للحجم (`2MB`).
- **حماية الطلبات والعروض من التزامن (Concurrency):** استخدام `pg_advisory_xact_lock` في `server/services/order-atomicity.service.js` و`acquireDistributedOrderLock` في Redis لضمان:
  - عدم إنشاء طلبين نشطين لنفس العميل في نفس اللحظة.
  - عدم تجاوز الحد الأقصى العام للعرض (`maxUses`) أو حد العميل (`maxPerUser`).
  - دعم `idempotencyKey` في الطلبات لمنع تكرار الطلب عند ضعف الشبكة.

### 3. الكاش والأداء (Zero N+1 & Caching)
- تخزين الكتالوج وإحداثيات المقاهي والتقارير في Redis (`server/storage/catalog-cache.js`، `platform-cache.js`، `reports-cache.js`) مع **In-Flight Request Deduplication** لمنع تدافع الطلبات (Cache Stampede)، وتراجع تلقائي آمن إلى ذاكرة محدودة الحجم (`memoryFallback` بحد 300 عنصر وTTL 30 ثانية) إذا تعطل Redis.
- إرسال رؤوس `Cache-Control` مناسبة (مثل `public, max-age=60, stale-while-revalidate=300` لقائمة المقاهي، و`public, max-age=31536000, immutable` للوسائط على S3/CloudFront).
- جميع الاستعلامات مُعدّة بـ Parameterized SQL (`$1, $2...`) مع تقسيم الصفحات (`LIMIT`/`OFFSET`) وعمليات كتابة مجمّعة عبر `jsonb_to_recordset` و`UNNEST`.

---

## 🔔 نظام الإشعارات الكامل: كيف يُرسل وكيف لا يضغط السيرفر

يعمل نظام الإشعارات في `server/jobs/queue.js` و`server/jobs/worker.js` عبر **3 مسارات منفصلة** مصممة بحيث لا تؤثر أي حملة تسويقية كبيرة على سرعة الطلبات الحية أو استقرار السيرفر.

### مخطط تدفق الإشعارات وحماية السيرفر

```mermaid
flowchart TB
    subgraph API["خادم الـ API (server/index.js)"]
        O1["تحديث حالة طلب / حدث نظام"] -->|"نفس الـ DB Transaction"| OB["جدول outbox_events"]
        L1["اكتمال أو استرداد مكافأة ولاء"] -->|"enqueueLoyaltyNotificationJob"| Q3["BullMQ: cupback-marketing"]
        M1["حملة تسويقية / مناطق مفضلة"] -->|"Cohort Planner + Recipients"| DBM["campaign_recipients (PostgreSQL)"]
    end

    subgraph Worker["عامل الخلفية (server/jobs/worker.js)"]
        OB -->|"FOR UPDATE SKIP LOCKED (حد 50) + Exponential Backoff"| Q1["BullMQ: cupback-events"]
        Q1 -->|"Worker Concurrency = 8"| PUB["Redis Pub/Sub: cupback:committed-events"]
        PUB -->|"SSE Stream /api/events"| CLIENTS["الموبايل ولوحة المقهى"]
        Q1 -->|"state in preparing/ready/done/rejected"| FCM1["FCM Multicast (طلب واحد لأجهزة العميل)"]

        DBM -->|"1-Query Idle Check + Backoff حتى 5 دقائق"| TH["فحص الحمل (CPU / طلبات حية / Outbox / Redis ZSET)"]
        TH -->|"موجات صغيرة 20-30 مستلم"| Q3
        Q3 -->|"Concurrency 1-4: تجميع حتى 500 توكن"| FCM2["FCM sendEachForMulticast"]
    end

    FCM1 -->|"تعطيل التوكنات التالفة دفعة واحدة"| DEV["customer_push_devices"]
    FCM2 -->|"تسجيل مجمّع عبر jsonb_to_recordset"| LOGS["delivery_attempts + marketing_exposures"]
```

### أولاً: أنواع الإشعارات وآلية إرسال كل نوع

#### 1. إشعارات الطلبات اللحظية (`cupback-events` + Transactional Outbox)
- **متى تُرسل؟** عندما تتغير حالة الطلب (`statusChanged === true`) إلى إحدى الحالات:
  - `preparing` ("طلبك جاري التحضير")
  - `ready` ("طلبك جاهز للاستلام")
  - `done` ("تم استلام طلبك")
  - `rejected` ("تم رفض طلبك")
- **كيف تخرج بأمان؟**
  1. يتم حفظ تحديث الطلب + إدراج الحدث في جدول `outbox_events` داخل **نفس المعاملة (Transaction)**؛ فلا يضيع أي إشعار حتى لو تعطل Redis مؤقتاً.
  2. دالة `dispatchOutbox()` تسحب حتى **50 حدثاً** بأمر ذري `FOR UPDATE SKIP LOCKED` وتدفعها مجمّعة عبر `eventsQueue.addBulk()` ثم تحدّث `published_at` في استعلام واحد (Zero N+1).
  3. عامل `cupback-events` (بالتوازي الافتراضي `QUEUE_CONCURRENCY=8`) يقوم بخطوتين:
     - بث الحدث على Redis Pub/Sub (`cupback:committed-events`) ليصل لحظياً عبر SSE.
     - استدعاء `sendOrderPushNotifications()` لإرسال Push إلى أجهزة العميل النشطة (بحد أقصى 20 جهازاً للعميل) على قناة `cupback_order_updates`.

#### 2. إشعارات الولاء (`loyalty-milestone`)
- عند وصول العميل لعدد الأختام المطلوب (`unlocked`) أو استرداد مكافأته (`redeemed`)، يُضاف Job إلى `cupback-marketing` (`enqueueLoyaltyNotificationJob`) لإرسال إشعار فوري للعميل عبر FCM.

#### 3. الإشعارات التسويقية وحملات المناطق المفضلة (`cupback-marketing`)
- **الحملات الموجهة والمجدولة:** يديرها `marketing-dispatch.service.js` و`cohort-planner.js`.
- **حملات المناطق المفضلة التلقائية (`auto_preferred_area`):** يديرها `area-campaign.service.js` وتعمل تلقائياً (فحص كل 15 دقيقة داخل الـ Worker) لتجميع أحدث العروض النشطة في المناطق التي اختارها العميل عبر خوارزمية **Round-Robin عادلة** (`selectFairAreaOffers`: افتراضياً حتى 5 عروض لكل منطقة وبحد أقصى عرضين لكل مقهى حتى لا يحتكر مقهى واحد الإشعار).
- **المحتوى والصور:** يدعم الإشعار عنواناً ونصاً بالعربية والإنجليزية، وصورة بانر أو Thumbnail (`imageDisplayMode`: `banner` | `thumbnail` | `both`)، ويفتح مباشرة الشاشة المستهدفة في التطبيق (`preferred_area_offers`، `cafe_offer`، أو `cafe_details`) مع تتبع `delivered` و`opened` و`offer-viewed`.

---

### ثانياً: كيف نحمي السيرفر من الضغط والتوقف؟ (9 آليات حماية)

| الآلية | أين توجد في الكود؟ | كيف تحمي السيرفر؟ |
|---|---|---|
| **1. عزل الطوابير (Queue Isolation)** | `server/jobs/queue.js` | طابور الطلبات `cupback-events` منفصل تماماً عن طابور التسويق `cupback-marketing` وطابور تحديث أسماء العملاء `cupback-customer-profile`. أي ضغط تسويقي مستحيل أن يؤخر إشعار طلب حي. |
| **2. تدرّج النوم الذكي (Adaptive Backoff)** | `server/jobs/worker.js` | في حالة عدم وجود أحداث، يتضاعف وقت نوم الـ Outbox تدريجياً من **10 ثوانٍ حتى 5 دقائق** (`300,000ms`)، وموزع التسويق من **15 ثانية حتى 5 دقائق**؛ كما يبدأ بفحص خمول من **استعلام واحد خفيف** (`SELECT 1 ... LIMIT 1`) لتجنب إرهاق قاعدة البيانات. |
| **3. تعليق التسويق تلقائياً عند ضغط السيرفر** | `getMarketingThrottleBudget()` في `worker.js` | قبل إرسال أي موجة تسويقية، يفحص السيرفر 3 مؤشرات: **(أ)** حمل المعالج `os.loadavg()[0] / cpuCount` (إذا وصل `≥ 0.75` يتوقف التسويق `20s`)، **(ب)** عدد الطلبات الحية في آخر دقيقة (`≥ 60` طلباً)، **(ج)** أحداث الـ Outbox المنتظرة (`≥ 25`). لو ارتفع أي منها يتوقف التسويق مؤقتاً (`15s`) لصالح الطلبات الحية. |
| **4. موجات إرسال صغيرة (Wave Pacing)** | `server/jobs/marketing-pacing.js` | بدلاً من إطلاق 50 ألف إشعار دفعة واحدة، تقسم الموجات إلى **30 مستلم كل 8 ثوانٍ** في الحمل الطبيعي، وتنخفض تلقائياً إلى **20 مستلم كل 15 ثانية** عند الحمل المتوسط. |
| **5. حد سرعة عالمي بنافذة منزلقة** | `consumeSlidingWindowDeviceBudget` في `catalog-cache.js` | يقيد عدد الأجهزة المُرسَل إليها عبر Redis ZSET إلى حد أقصى **`300` جهاز/دقيقة** (`MARKETING_MAX_PER_MINUTE`) مع إرجاع الحصص غير المستخدمة، وبديل ذري في PostgreSQL (`pg_advisory_xact_lock`) إذا غاب Redis. |
| **6. التوزيع على نوافذ اليوم (Cohort Planning)** | `server/modules/marketing/cohort-planner.js` | توزيع الجمهور مسبقاً على **4 نوافذ زمنية يومياً** بتوقيت القاهرة (`Africa/Cairo`) مع تدرج `planned_send_at` داخل كل نافذة لمنع الذروة المفاجئة (Traffic Spikes). |
| **7. تجميع حتى 500 جهاز في نداء واحد** | `dispatchCampaignBatch` في `marketing-dispatch.service.js` | حجز دفعة المستلمين في معاملة PostgreSQL واحدة (`reserveRecipientBatch`)، ثم تجميع Device Tokens حتى **500 توكن** في نداء `sendEachForMulticast` واحد، وتحديث النتائج في DB دفعة واحدة عبر `jsonb_to_recordset` (تخفيض استدعاءات FCM والكتابة في DB حتى 500 ضعف). |
| **8. حماية العميل من الإزعاج (Policy Caps)** | `server/modules/marketing/marketing-policy.js` | القيم الافتراضية: حد أقصى **4 إشعارات/يوم** للعميل، فاصل زمني أدنى **4 ساعات**، فترة تهدئة **240 ساعة (10 أيام)** لنفس المقهى، وحد يومي **1000 إشعار** للمقهى، مع فحص `marketing_consent` وكتم المقاهي الفردي (`muted`). |
| **9. تنظيف الأجهزة الميتة والموقع المحلي** | `worker.js` + `nearby_discovery_service.dart` | تعطيل التوكنات المرفوضة من FCM فوراً، وتعطيل الأجهزة غير النشطة منذ **120 يوماً** كل 6 ساعات. واكتشاف العروض القريبة (200 متر افتراضياً) يتم حسابه محلياً على هاتف العميل (Haversine) باستخدام إحداثيات مخبأة في Redis (`60s` TTL) بدون أي Background GPS Polling على السيرفر. |

---

## 📱 تطبيق الموبايل (`cupback_mobile`): الصفحات والمميزات وما يفعله المستخدم

يبدأ المستخدم بالتسجيل عبر `OnboardingScreen` (الاسم + رقم الهاتف + رمز التحقق OTP)، ثم يدخل إلى التطبيق عبر شريط تنقل سفلي من **5 تبويبات رئيسية** بالإضافة إلى الشاشات الفرعية وبوابة صاحب المقهى.

### 1. التبويبات الرئيسية الخمسة (`MainNavigationScreen`)
1. **الرئيسية (`home_screen.dart`):**
   - اختيار المدينة/المنطقة، شريط بحث فوري في المقاهي والمنتجات، وفلاتر التصنيفات (الكل، قهوة مختصة، مثلجات، إسبريسو، مخبوزات، أو تصنيفات السيرفر الديناميكية).
   - شريط علوي سريع: زر الإشعارات (`NotificationInboxScreen`)، زر السلة بشارة متحركة (`BouncingCartBadge`)، واختصار البروفايل والطلب النشط.
   - بانر العروض الترويجية الديناميكي من الـ CMS، بطاقة ملخص الولاء السريعة، قائمة المقاهي المختارة، وقسم الأصناف الأكثر طلباً (`Trending`).
2. **العروض (`offers_screen.dart`):**
   - استعراض العرض المميز وجميع عروض المقاهي النشطة (نسبة مئوية / مبلغ ثابت / مشروب مجاني).
   - نسخ كود الخصم بضغطة زر، بطاقة العروض القريبة بالموقع الحالي (`nearby_offer_card.dart`)، والوصول السريع لعروض المناطق المفضلة.
3. **المكافآت (`rewards_screen.dart`):**
   - عرض إجمالي أختام الولاء والمكافآت الجاهزة للاسترداد.
   - فلاتر سريعة: **الكل** / **قريب من المكافأة** / **المقاهي المفضلة**.
   - متابعة شريط التقدم والأكواب المتبقية لكل مقهى، والانتقال مباشرةً لصفحة المقهى أو السلة عند جاهزية المكافأة.
4. **المقاهي (`cafes_screen.dart`):**
   - دليل كامل للمقاهي مع بحث فوري مع Debounce وفلاتر (الكل، المفضلة، المفتوحة الآن، ذات العروض).
   - عرض حالة المقهى (مفتوح/مغلق)، التقييم، العروض المتاحة، عدد الأختام المتبقية للمكافأة، وزر الإضافة/الإزالة من المفضلة.
5. **حسابي (`profile_screen.dart`):**
   - **تعديل الملف الشخصي:** تعديل الاسم، وتغيير رقم الهاتف عبر التحقق بـ OTP.
   - **إدارة الطلبات والمزايا:** فتح سجل طلباتي، متابعة الطلب النشط، الانتقال للمفضلة والمكافآت.
   - **التحكم في الإشعارات والتسويق:**
     - تفعيل/إيقاف إشعارات الجهاز (`PushNotificationService`) وتسجيل/إلغاء تسجيل الجهاز على السيرفر.
     - تفعيل/إيقاف موافقة الرسائل التسويقية (`marketingConsent`).
     - اختيار **المناطق المفضلة** لاستقبال عروضها تلقائياً.
     - فتح صندوق الإشعارات (`NotificationInboxScreen` — يحتفظ بآخر 3 إشعارات وصلت).
   - **التخصيص والدعم والحساب:** تبديل اللغة (العربية / الإنجليزية)، الدعم الفني، قراءة سياسة الخصوصية والشروط (`legal_document_screen.dart`)، تسجيل الخروج (مع فك ربط الجهاز بالإشعارات)، أو حذف الحساب.

### 2. شاشات الشراء والتتبع والتفاصيل
- **صفحة المقهى (`cafe_details_screen.dart`):**
  - **Server-Driven UI (SDUI):** تتلون الأزرار والبطاقات ويتغير الخط لحظياً حسب `brandColorHex` و`brandFont` الخاص بالمقهى عبر `google_fonts` دون تحديث المتجر.
  - معرض صور المقهى، حالة الفتح/الإغلاق والملاحظة التشغيلية، العروض والولاء، قائمة المنيو مقسمة بالتصنيفات مع إظهار شارة **"نفد مؤقتاً (86)"** للأصناف غير المتوفرة، وتقييمات العملاء مع إمكانية إضافة تقييم أو الإبلاغ عن مراجعة.
- **تفاصيل المنتج (`product_details_screen.dart`):**
  - اختيار الحجم، نوع الحليب، درجة السكر، الإضافات المدفوعة/المجانية، الكمية (حتى 20)، وملاحظات التحضير (حتى 300 حرف)، مع حساب السعر اللحظي والخصم قبل الإضافة للسلة.
- **السلة والدفع (`cart_screen.dart`):**
  - استلام من المقهى (**Pickup**)، اختيار الدفع (نقدي `cash` أو فيزا `visa`)، إدخال كود خصم والتحقق منه، أو اختيار الخصم الشخصي من المقهى، أو استرداد مكافأة ولاء مكتملة، وإضافة ملاحظات الطلب.
- **تتبع الطلب وسجل الطلبات (`order_tracking_screen.dart`, `order_history_screen.dart`):**
  - متابعة مراحل الطلب لحظياً عبر SSE وFCM (جديد ← جاري التحضير ← جاهز للاستلام ← مكتمل/مرفوض) مع تقييم المقهى بعد استلام الطلب.
- **عروض المناطق المفضلة (`preferred_area_offers_screen.dart`):**
  - شاشة مخصصة تفتح عند الضغط على إشعار الحملة الجغرافية أو من قسم العروض، وتعرض العروض مجمّعة حسب كل منطقة مفضلة مع قياس التفاعل.

### 3. وضع صاحب المقهى السريع داخل الموبايل (`cafe_portal/cafe_dashboard_screen.dart`)
من شاشة تسجيل الدخول يمكن التبديل لوضع **"صاحب المقهى"** للوصول إلى:
- **لوحة الطلبات الحية (KDS):** استعراض الطلبات وفلترتها وتغيير حالاتها لحظياً.
- **إدارة المنيو والمخزون:** تفعيل/إيقاف توفر أي صنف (86 Toggle) بضغطة واحدة.
- **مسح QR / ختم الولاء السريع:** إضافة كوب ولاء فوري للعميل عند الكاونتر عبر مسح الكود أو رقم الهاتف.

---

## 💻 بوابة الويب (`cafe_owner_web`): لوحة المقهى ولوحة مدير المنصة

### أولاً: لوحة تحكم صاحب المقهى وفريقه (`App.jsx` — 11 قسماً + صلاحيات RBAC)
1. **الرئيسية (`DashboardOverview.jsx`):** مبيعات اليوم/الأسبوع/الشهر، تنبيهات نواقص المخزون مع زر إعادة التوفر الفوري، حالة الفرع، الطلبات الجارية، وأزرار سريعة لإنشاء **طلب كاشير POS** أو إضافة صنف.
2. **الطلبات (`OrdersPage.jsx`):** جدول طلبات مباشر مع تنبيه صوتي للطلبات الجديدة، فلاتر بالحالة والفترة الزمنية، قبول/رفض/تجهيز/تسليم، وعرض الفاتورة.
3. **المنيو والمخزون (`MenuPage.jsx`):** إضافة وتعديل وحذف المنتجات والأحجام والخيارات، زر **نفد مؤقتاً (86)**، وزر **إعادة توفر جميع الأصناف**.
4. **العملاء (`CustomersPage.jsx`):** قائمة العملاء وإحصائياتهم (VIP، عدد الطلبات، الإنفاق)، ومنح خصومات شخصية مخصصة لعملاء محددين.
5. **تقييمات العملاء (`CafeReviewsPage.jsx`):** عرض تقييمات وآراء العملاء وإدارة البلاغات.
6. **العروض وبرامج الولاء (`OffersPage.jsx`):** إنشاء وإدارة أكواد الخصم والعروض الترويجية، وإنشاء وتعديل برامج الولاء وتحديد البرنامج الأساسي.
7. **الموظفون (`StaffPage.jsx`):** إضافة موظفين وتحديد أدوارهم وصلاحياتهم الدقيقة (`RBAC`).
8. **حسابات المنصة والأرباح (`FinanceHub.jsx`):** متابعة الحسابات المالية والعمولات والمستحقات.
9. **صفحة الكافيه والبراندينج (`BrandingStudio.jsx` + `PhoneSimulator.jsx`):** اختيار لون البراند والخط والصور ومعاينة فورية على محاكي الموبايل ونشرها لحظياً على تطبيق العملاء.
10. **تقارير المبيعات (`ReportsPage.jsx` + `ProductDiscountReport.jsx`):** تقارير مفصلة للمبيعات والخصومات مع التصدير.
11. **إعدادات الكافيه (`SettingsPage.jsx`):** فتح وإغلاق الكافيه، كتابة رسالة تنبيه للعملاء، وإعدادات المقهى.

### ثانياً: لوحة مدير المنصة (`PlatformAdminDashboard.jsx` — 8 أقسام رئيسية)
تشمل بحثاً عالمياً سريعاً (`Ctrl+K` عبر `GlobalSearchModal.jsx`) وجرس تنبيهات المنصة (`AlertsBellDrawer.jsx`):
1. **مركز العمليات (`overview`):** لوحة مؤشرات حية لأداء المنصة بالكامل.
2. **الكافيهات (`cafes` — `CafesTab.jsx` & `CafeDetailsView.jsx`):** إدارة جميع المقاهي، الإيقاف/التفعيل، الإظهار/الإخفاء، والحذف، مع صفحة تفاصيل عميقة لكل مقهى تضم 8 تبويبات (ملخص، طلبات، منتجات، عروض، عملاء، فواتير، أرباح شهرية، تقييمات).
3. **التسويق والإشعارات (`marketing` — `MarketingCenter.jsx`, `AutoAreaCampaignPanel.jsx`, `CampaignAnalyticsModal.jsx`):**
   - إنشاء حملات إشعارات مخصصة مع معاينة الجمهور وتقدير العدد.
   - تخطيط النوافذ الزمنية (Cohort Plan)، إطلاق حملات المناطق المفضلة التلقائية أو جدولتها، وإرسال إشعار تجريبي.
   - ضبط سياسة الإرسال العالمية (`marketing_policy`) ومراقبة تحليلات التسليم والفتح والتليميتري.
4. **المناطق وطلبات الانضمام (`areas_onboarding`):** إدارة المناطق والمدن (`AreasManagementPanel.jsx`) ومراجعة وتفعيل طلبات انضمام المقاهي الجديدة (`OnboardingPipelinePanel.jsx`).
5. **العملاء والحظر (`customers_blocks` — `PlatformCustomersTab.jsx`):** إدارة حسابات العملاء وحظر المخالفين على مستوى المنصة.
6. **الخزينة والتحصيلات (`billing` — `TreasuryTab.jsx`):** إدارة العقود، الفواتير، سندات القبض، وتحصيل مستحقات المنصة.
7. **تقارير الأرباح (`reports` — `ReportsTab.jsx`):** تقارير أرباح المنصة، أداء المقاهي، تقارير خصومات SaaS، وتصدير PDF احترافي.
8. **استوديو الثيمات والشاشات (`studio` — `StudioTab.jsx`):** إدارة ثيمات التطبيق العامة، الخطوط، البانرات الترويجية، تصنيفات البحث، وترتيب عناصر شاشات الموبايل عن بُعد (CMS / SDUI).

---

## 🗄️ قاعدة البيانات (PostgreSQL + Prisma)

المخطط في `server/prisma/schema.prisma` يضم **71 موديلاً** منظمة في المجالات التالية:
- **الكتالوج والمظهر:** `CatalogCategory`, `CatalogProduct`, `CatalogVariant`, `CatalogOptionGroup`, `CatalogOption`, `CatalogProductOptionGroup`, `CafeAppearance`, `CafeOwnerSettings`
- **الطلبات والدفع:** `Order`, `OrderItem`, `OrderStatusHistory`, `Payment`, `Refund`, `Cart`, `CartItem`, `CartItemModifier`, `CafeOrderRecord`, `CafeOrderLine`, `CafeOrderLineOption`
- **الولاء والعروض:** `CafeLoyaltyProgram`, `CafeOffer`, `RewardProgram`, `CustomerRewardProgress`, `RewardRedemption`, `Promotion`, `PromotionSchedule`, `PromotionTargetSegment`, `PromotionTargetCustomer`, `PromotionRedemption`
- **الحسابات والعملاء والصلاحيات:** `CustomerAccount`, `CafeCustomer`, `CafeCustomerBlock`, `CafeOwnerAccount`, `PlatformAdminAccount`, `User`
- **التسويق والإشعارات والـ Outbox:** `OutboxEvent`, `CustomerPushDevice`, `CustomerMarketingState`, `CustomerMarketingPreference`, `MarketingCampaign`, `CampaignRecipient`, `DeliveryAttempt`, `MarketingExposure` (والجداول الداعمة للمناطق والتفضيلات والتعرضات)
- **المنصة والهوية والحوكمة:** `Area`, `AuditLog`, `PlatformBanner`, `PlatformCategory`, `RuntimeRecord`

---

## 🚀 التشغيل المحلي والاختبار

### 1. المتطلبات الأساسية
- **Docker Desktop** (لتشغيل PostgreSQL 16 وRedis 7)
- **Node.js 22+**
- **Flutter SDK** وAndroid SDK (لتطبيق الموبايل)
- ملف إعدادات `server/.env` (انسخ `server/.env.example` واملأ `AUTH_TOKEN_SECRET` و`OTP_HASH_SECRET` بقيم عشوائية من 32 بايت على الأقل)

### 2. التثبيت لأول مرة وإعداد الحسابات
```powershell
npm --prefix server ci
npm --prefix cafe_owner_web ci
Set-Location .\cupback_mobile
flutter pub get
Set-Location ..
```

بعد تشغيل قواعد البيانات وتطبيق الـ migrations:
```powershell
npm --prefix server run migrate:deploy
```
لإنشاء حساب صاحب مقهى أو مدير منصة محلياً:
- أضف متغيرات `OWNER_PHONE`, `OWNER_PASSWORD` (≥ 12 حرفاً), `OWNER_NAME`, `OWNER_CAFE_ID` مؤقتاً في `server/.env` ثم نفّذ:
  ```powershell
  npm --prefix server run owner:bootstrap
  ```
- أضف `PLATFORM_ADMIN_EMAIL`, `PLATFORM_ADMIN_PASSWORD` (≥ 16 حرفاً), `PLATFORM_ADMIN_NAME` مؤقتاً ثم نفّذ:
  ```powershell
  npm --prefix server run platform-admin:bootstrap
  ```
> ⚠️ احذف متغيرات `OWNER_*` و`PLATFORM_ADMIN_*` من `server/.env` فور انتهاء الـ bootstrap.

### 3. تشغيل المنصة كاملة
من جذر المشروع:
```powershell
.\start_cupback.bat
```
- يبدأ `postgres` و`redis` عبر `docker-compose.yml`.
- يفتح الـ API (`http://127.0.0.1:3000/api`)، وعامل الخلفية (`npm --prefix server run worker`)، وبوابة الويب (`http://localhost:5173`).
- للتحقق من الجاهزية:
  ```powershell
  Invoke-RestMethod http://127.0.0.1:3000/api/health/ready
  docker compose --profile development ps
  npm --prefix server run migrate:status
  ```

### 4. تشغيل تطبيق Flutter
```powershell
Set-Location .\cupback_mobile
flutter devices
# للمحاكي (يستخدم 10.0.2.2 تلقائياً):
flutter run -d <ANDROID_DEVICE_ID>
# لهاتف حقيقي على نفس شبكة Wi-Fi:
flutter run -d <ANDROID_DEVICE_ID> --dart-define=CUPBACK_API_BASE_URL=http://<LAN_IP>:3000/api
```

### 5. تشغيل اختبارات الباك إند
```powershell
npm --prefix server test
```

---

## 📁 هيكل ملفات المشروع

```text
CupBack/
├── AGENTS.md                        # قواعد الهندسة والأمان والأداء (50k-100k+ مستخدم)
├── README.md                        # هذا التوثيق الشامل
├── docker-compose.yml               # خدمات التطوير: PostgreSQL 16, Redis 7, pgAdmin
├── start_cupback.bat                # سكريبت التشغيل المتكامل (DB + API + Worker + Web)
├── start_backend.bat / start_web.bat
│
├── server/                          # الخادم والـ Workers (Node.js ESM)
│   ├── index.js                     # نقطة الدخول: REST API + SSE (/api/events)
│   ├── auth/                        # التحقق من الجلسات (HMAC-SHA256 + scrypt)
│   ├── config/environment.js        # التحقق من متغيرات البيئة
│   ├── jobs/                        # قلب نظام الإشعارات وحماية السيرفر:
│   │   ├── worker.js                # Outbox Dispatcher + 3 BullMQ Workers + Throttle Guard
│   │   ├── queue.js                 # طوابير BullMQ المعزولة (events, marketing, profile)
│   │   ├── marketing-pacing.js      # حساب حجم موجات الإرسال حسب الحمل
│   │   ├── priority.js              # أولويات المهام حسب الدور
│   │   └── event-subscriber.js      # مستمع Redis Pub/Sub لبث أحداث SSE
│   ├── modules/
│   │   ├── marketing/               # الحملات، Cohort Planner، المناطق المفضلة، التوزيع المجمّع
│   │   └── platform/                # خدمات لوحة المنصة (المالية، المناطق، الاستوديو، الحظر، التقارير)
│   ├── services/                    # خدمات الطلبات، القفل الذري، الكتالوج، الولاء، RBAC، FCM، الصور
│   ├── storage/                     # Prisma Store + Redis Caches + Sliding-Window ZSET
│   ├── prisma/schema.prisma         # مخطط قاعدة البيانات (71 موديلاً)
│   └── test/                        # اختبارات الوحدات والتكامل (node --test)
│
├── cafe_owner_web/                  # بوابة الويب (React + Vite)
│   └── src/
│       ├── App.jsx                  # لوحة صاحب المقهى والموظفين (11 قسماً)
│       ├── components/
│       │   ├── PlatformAdminDashboard.jsx # لوحة مدير المنصة (8 أقسام)
│       │   ├── MarketingCenter.jsx        # مركز الحملات التسويقية والإشعارات
│       │   ├── AutoAreaCampaignPanel.jsx  # حملات المناطق المفضلة التلقائية
│       │   ├── BrandingStudio.jsx         # استوديو البراندينج الحي + محاكي الهاتف
│       │   ├── FinanceHub.jsx             # المالية والتحصيل والعقود
│       │   └── ...                        # شاشات الطلبات، المنيو، العملاء، التقييمات، التقارير
│       └── utils/api.js             # عميل API ومستمع SSE
│
├── cupback_mobile/                  # تطبيق العملاء ووضع المقهى السريع (Flutter)
│   └── lib/
│       ├── core/services/           # BackendService, PushNotificationService, NearbyDiscoveryService, NotificationInboxService
│       ├── core/state/app_state.dart# إدارة الحالة المركزية والمزامنة اللحظية
│       └── screens/                 # 14 شاشة للعملاء + شاشة لوحة المقهى للمالك
│
└── docs/                            # الوثائق المعمارية والـ SQL Blueprints الإضافية
```
