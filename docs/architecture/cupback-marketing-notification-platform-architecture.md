# CupBack — Smart Marketing Notification Platform

## تدقيق النظام، تصميم قاعدة البيانات، الأداء وخطة التنفيذ

**الحالة:** وثيقة تصميم فقط؛ لا تغييرات في الكود أو قاعدة البيانات.  
**تاريخ مراجعة المصادر الرسمية:** 22 نوفمبر 2026.  
**التصنيفات:** «حقيقة مؤكدة» من الكود/المخطط/قاعدة البيانات المفحوصة؛ «توصية» تصميم مقترح؛ «قرار مطلوب» سياسة لم تعتمد؛ «غير مؤكد» سلوك لم يثبت.

## تعارضات تحتاج قرارًا

1. **قيود التكرار لا تسمح عمليًا بأربع رسائل يوميًا لكل عميل.** السياسة المعتمدة حد أقصى 4 رسائل push تسويقية لكل عميل في يوم Africa/Cairo، وفاصل افتراضي 4 ساعات قابل للتعديل، وتبريد 10 أيام بين أي رسالتين من الكافيه نفسه للعميل. هذه حدود تراكمية وليست بدائل: مع 4 كافيهات يمكن أن يتلقى العميل بحد أقصى 4 رسائل من كافيهاته خلال نافذة 10 أيام (واحدة من كل كافيه)، أي 0.4 يوميًا كمعدل أعلى نظري؛ ومع 20 كافيهًا يصل السقف النظري إلى 20/10 = 2 يوميًا، قبل تطبيق الموافقة أو الجمهور أو الفاصل. لذلك غالبًا لن يبلغ حد 4 في اليوم. يعرض الأدمن هذا الناتج في dry-run ولا يغيّر أي حد تلقائيًا.
2. **`cafe_id` وحده لا يثبت بُعد المستخدم عن الكافيه.** التصميم المطلوب يجعل الهاتف يحسب القرب ولا يرسل إحداثيات المستخدم؛ لذلك يمكن للخادم التحقق من صلاحية الكافيه والعرض، لكنه لا يستطيع إعادة التحقق من المسافة. القرب هنا قيد عرض على التطبيق وليس استحقاق خصم أو حماية سرية. إذا كان المطلوب منع عميل بعيد من طلب العرض، يلزم قرار منفصل حول تحقق يحافظ على الخصوصية.
3. **تفضيل «الكافيهات المفضلة» للموقع بالخلفية مستقبلًا يتعارض مع النطاق الحالي.** لا إذن موقع بالخلفية ولا geofence في هذا الإصدار. أي إعادة إدخال لاحقة ستكون ميزة مستقلة بعد مراجعة المتاجر والخصوصية وموافقة المنتج؛ لا تفعّلها هذه الوثيقة.
4. **معاينة الجمهور حسب الحملة قد تتعارض مع التقسيم الحصري بين الكافيهات.** عند تداخل الشرائح، يفرض `cohort_window_id` إسناد العميل إلى حملة/كافيه واحد فقط في نافذة التخطيط؛ وعند اختلاف شروط الجمهور أو عدم كفاية المرشحين تصبح المجموعات غير متساوية. يعرض dry-run الأعداد الفعلية، ويعيد توزيع العجز فقط على حملات معتمدة لديها جمهور مؤهل.
6. **سياسة Android الحديثة تعتمد على target SDK الدقيق.** `targetSdk` يحال إلى إعداد Flutter، ولم أتحقق من القيمة النهائية المحلولة أو نسخة البناء المنشورة. يجب تطبيق إرشادات Google Play الرسمية النافذة على target SDK عند التنفيذ؛ لا تفترض الوثيقة أن `When In Use` وحده يفي بكل متطلبات الاستخدام الدقيق أحادي المرة.

## 1. الملخص التنفيذي

المشروع لديه إرسال FCM لإشعارات حالة الطلب، وتسجيل أجهزة العميل، ومصادقة OTP، وOutbox مع BullMQ. إشعارات التسويق وقواعدها غير موجودة كـbackend. واجهة «القرب» في بوابة الويب محاكاة ببيانات محلية؛ لا يوجد كشف geofence فعلي في Flutter أو Node.

التوصية هي إضافة مجال تسويق داخل backend الحالي، مع فصل السياسة والحصص عن إشعارات الطلب. PostgreSQL هو المرجع للحملات والمستلمين والتعرضات، وOutbox/BullMQ للتنفيذ غير المتزامن. تُوزع مجموعات العملاء بلا تداخل داخل نافذة التخطيط، بينما يظل الإرسال الفعلي مشروطًا بالأهلية والحجز الذري على صف مستقل لحالة التسويق لكل عميل، كيلا يتعارض القفل مع معاملات الطلبات.

نطاق القياس الأساسي: نحو 20 كافيهًا و30 ألف مستخدم؛ المثال التشغيلي 40 ألف مستخدم و4 كافيهات. هذه أمثلة تخطيط وليست benchmark. يبدأ التنفيذ بعد تثبيت هوية العميل ومصدر الطلب الفعلي ومخرجات مراجعة الامتثال؛ قيمة الفاصل الافتراضية 4 ساعات إعداد runtime قابل للتعديل ولا تحجب البدء.

## 2. تدقيق النظام الحالي

### 2.1 المعمارية والوحدات

| المجال | حقيقة مؤكدة | أثره على التصميم |
|---|---|---|
| تطبيق العميل | Flutter/Dart في `cupback_mobile/`، وخدمات إشعارات للطلبات. | إعادة استخدام استقبال FCM ومعالجة فتح الطلب؛ إضافة تفضيل تسويقي وواجهة عرض قريب منفصلين. |
| بوابة الويب | React/Vite في `cafe_owner_web/`، وبها لوحة المنصة وواجهات محاكاة للحملات. | نقطة بدء لواجهات الأدمن، لكن بيانات الحملات المعنية ليست موصولة بـAPI خادمي. |
| Backend | Node.js في `server/index.js` مع وحدات `modules/platform` و`services` و`jobs`. | إضافة وحدات تسويق داخل التطبيق الحالي دون microservice جديد. |
| قاعدة البيانات | PostgreSQL وPrisma واستعلامات SQL، مع `runtime_records`/JSONB وجداول علائقية. | يجب حسم مصدر الطلب والربط بالعميل قبل محرك الجمهور. |
| Queue | Redis/BullMQ وOutbox قائم. | إعادة الاستخدام مع queue مستقلة للتسويق وconcurrency منخفض. |
| الأدوار | دخول `platform_admin` منفصل عن `cafe_owner`؛ حسابات العميل وOTP موجودة. | أدمن المنصة وحده يدير ويرسل. المالك لا يرسل تسويقًا. |

راوتر المنصة `server/modules/platform/platform.router.js` يتحقق من `session.role === 'platform_admin'`. لا يحتوي حاليًا على واجهات حملات. بوابة المالك لا تمنح صلاحية الإرسال.

### 2.2 إشعارات الطلب والأجهزة

- **حقيقة مؤكدة:** `server/services/push-notification.service.js` ينشئ إشعارات حالات الطلب، و`server/jobs/worker.js` يعالج أحداث `order.updated` المناسبة ويرسل عبر FCM.
- **حقيقة مؤكدة:** `customer_push_devices` يسجل `device_id`, `customer_id`, `push_token`, `platform`, `enabled`, `last_seen_at`. مسارا التسجيل والحذف مصادقان بجلسة العميل.
- **حقيقة مؤكدة:** Flutter يعتمد `firebase_messaging` و`flutter_local_notifications`. Android manifest يصرح بـ`POST_NOTIFICATIONS`. لم أجد إذن موقع في Android Manifest ولم أجد إعداد location في iOS Info.plist.
- **غير مؤكد:** حالة الإذن الفعلية لكل جهاز، وهل تزامن إلى الخادم. لا يعتبر وجود FCM token أو iOS provisional authorization موافقة تسويق.
- **خطر:** الخدمة الحالية ترسل للأجهزة بالتتابع، بلا سجل محاولات تسويقية ولا idempotency تجاري. قبول FCM ليس إثبات عرض الإشعار. تعطل العامل بعد قبول الإرسال قد يجعل نتيجة job ملتبسة.

### 2.3 تدقيق الموقع والعروض القريبة

**حقيقة مؤكدة:** في `cafe_owner_web/src/App.jsx` توجد `initialProximityCampaigns` كبيانات ثابتة. `saveCampaign` يحدث React state، و`simulatePingCampaign` تزيد `sentCount`, `openCount`, و`revenue` محليًا. معاينة المسافة والوقت والـquota ليست حدثًا من هاتف العميل ولا اتصال backend.

**حقيقة مؤكدة:** لم يظهر في Flutter أو Node كود geofence أو location event أو API للموقع. لا توجد إحداثيات فروع مثبتة ضمن مخطط الجداول المفحوص. وثيقة `docs/architecture/location-based-notification-system.md` مقترح سابق وليست تنفيذًا؛ تصميمها المكاني لا يدخل نطاق الميزة الحالية.

الميزة الجديدة هنا هي **عرض قريب داخل التطبيق (in-app offer)**: عند طلب المستخدم «أقرب فرع»، يطلب التطبيق إذن الموقع أثناء الاستخدام فقط، يحمل إحداثيات الكافيهات، يحسب أقرب كافيه محليًا، ثم يطلب من الخادم عرضًا عبر `cafe_id` فقط. لا يتلقى الخادم إحداثيات العميل ولا يخزنها.

### 2.4 قاعدة البيانات ومصادر الحقيقة

تم فحص `information_schema` في قاعدة البيانات المحلية قراءة فقط. نوع PK الفعلي `text` في الجداول المفحوصة `customer_accounts.id`, `users.id`, `cafes.id`, و`orders.id`؛ كما أن `customer_push_devices.customer_id` هو `text`. لذلك تكون جميع مفاتيح FK الجديدة إلى العميل `TEXT` وتطابق `customer_accounts.id`، لا `uuid` SQL. قد تكون قيمة المعرف نصًا بصيغة UUID، لكن ذلك لا يغير نوع العمود.

الجداول التي ظهرت تشمل `runtime_records`, `outbox_events`, `cafes`, `cafe_offers`, `orders`, `order_items`, `users`, `customer_accounts`, `customer_push_devices`, `cafe_owner_accounts`, و`platform_admin_accounts`.

**حقيقة مؤكدة:** نماذج `RewardProgram`, `CustomerRewardProgress`, `CafeCustomer`, و`Promotion` في Prisma لا تقابل جداول ظهرت في قاعدة البيانات الفعلية. لا توجد خدمة ولاء متحققة كمصدر الحقيقة. كما أن مسارات تشغيلية تستخدم `runtime_records` بالتوازي مع جداول علائقية.

**قرار تنفيذي لازم:** تحديد المصدر السلطوي للطلبات المكتملة، ومعرف العميل المرتبط بها، وعلاقة بيانات العروض قبل كتابة audience query أو loyalty query. لا يكرر التسويق order history أو بيانات الولاء.

### 2.5 لوحة الإدارة والتحليلات

وحدات تحليلات المنصة الحالية تركز على الفوترة ومؤشرات المنصة؛ لا يوجد سجل حملات أو تسليم أو فتح/نقر أو attribution تسويقي مثبت. واجهة القرب تجريبية ولا تحفظ حملة عبر API. لا توجد موافقة تسويق خادمية متحققة.

## 3. المتطلبات والقواعد

1. كل رسالة تحمل تصنيفًا صريحًا `transactional` أو `marketing`؛ لا يستنتجه النظام من النص.
2. إشعارات الطلب/الدفع لا تتأثر بموافقة التسويق أو حدوده أو تبريد الكافيه أو queue التسويق.
3. كل push تسويقي يمر بمحرك أهلية مركزي.
4. الأدمن وحده ينشئ ويعتمد ويجدول ويوقف الحملات؛ مالك الكافيه يدير العرض التجاري فقط.
5. العرض مصدر الحقيقة للسعر والشروط؛ الإشعار لا يعدل الخصم.
6. واجهة «العروض القريبة» داخل التطبيق، ولا ترسل push ولا تستعمل location في الخلفية.
7. الحملات تسجل نسخة المحتوى والجمهور والسياسة المعتمدة وأسباب الاستبعاد ونتائج المزود.
8. FCM acceptance لا يعني التسليم أو العرض.

## 4. محرك قواعد التسويق

### 4.1 القيم الافتراضية المعتمدة

| السياسة | القيمة المعتمدة | النطاق |
|---|---|---|
| أقصى push تسويقي لكل مستخدم | 4 في يوم Africa/Cairo | مجمعة عبر كل الكافيهات وكل أنواع push التسويقي. |
| الفاصل بين أي push تسويقيين | 4 ساعات افتراضيًا، قابلة للتعديل من الأدمن ضمن 1–24 ساعة | إعداد runtime؛ وقت UTC محفوظ والتحقق باستخدام timestamp مطلق. |
| تبريد الكافيه نفسه | 10 أيام بين pushين للعميل من الكافيه نفسه | يشمل جميع حملات وأنواع push ذلك الكافيه. |
| يوم السياسة | Africa/Cairo | الحد اليومي يحسب بحدود اليوم في هذه المنطقة، ويخزن timestamp في UTC. |
| إذن القرب | أثناء الاستخدام فقط وعند ضغط المستخدم على ميزة فعلية | ليس عند فتح التطبيق، ولا إذن خلفي. |

كل القيم إعدادات runtime للأدمن محفوظة بإصدارات، وليست ثوابت كود؛ `min_gap_hours` يقبل نطاقًا إداريًا من 1 إلى 24 وقيمته الابتدائية 4. يشترط وجود opt-in تسويقي صريح مسجل على الخادم بالإضافة إلى إذن OS المناسب لعرض push. كتم كافيه معين اختياري؛ إن فُعّل، يمنع push وin-app لهذا الكافيه من غير أن يلغي الموافقة العامة.

### 4.2 شروط الأهلية وأكواد القرار

لـpush: marketing enabled؛ نوع/حملة معتمدة وسارية؛ موافقة تسويقية سارية؛ حساب فعّال؛ جهاز مسجل قادر على push؛ audience مطابق؛ أقل من 4 رسائل في يوم Cairo؛ مضى الفاصل؛ لا push من الكافيه في آخر 10 أيام؛ لا تكرار؛ ثم reservation ذري. الأولوية عند تزاحم push: تذكير الولاء ثم عروض الكافيه المجدولة؛ لا يمنح هذا الأولوية تجاوز أي حد.

للـin-app: **التوصية** أن يخضع لموافقة التسويق ولكتم الكافيه، مع سياسة in-app فعالة، والكافيه/العرض مؤهلين، والمسافة داخل radius كما حسبها التطبيق؛ يطبق تبريد in-app المستقل. لا يدخل في سقف push أو فاصل push أو تعرض push للكافيه. يبقى اعتماد الموافقة العامة كسياسة in-app قرارًا مفتوحًا ويخضع لمراجعة قانونية ضمن قانون 151/2020.

تتضمن decision codes: `ELIGIBLE`, `EXCLUDED_NO_MARKETING_CONSENT`, `EXCLUDED_DAILY_LIMIT`, `EXCLUDED_MINIMUM_GAP`, `EXCLUDED_CAFE_COOLDOWN`, `EXCLUDED_IN_APP_COOLDOWN`, `EXCLUDED_INVALID_DEVICE`, `EXCLUDED_AUDIENCE_CONDITION`, `EXCLUDED_DUPLICATE`, `EXCLUDED_CAMPAIGN_EXPIRED`, `EXCLUDED_CAFE_DISABLED`, `EXCLUDED_CAFE_MUTED`, و`DEFERRED_QUIET_HOURS` إذا اعتمدت ساعات الهدوء.

## 5. أنواع الرسائل

### 5.1 العروض القريبة داخل التطبيق (بديل كامل لقسم الموقع السابق)

التدفق المقترح:

1. يضغط المستخدم زرًا ذا فائدة واضحة مثل «أقرب فرع» أو «عروض قريبة».
2. تعرض الواجهة شرحًا صريحًا للغرض قبل طلب إذن الموقع **When In Use**. لا يطلب الإذن عند فتح التطبيق ولا لأجل الإعلان فقط.
3. عند الإذن، ينزل التطبيق قائمة إحداثيات الفروع/الكافيهات العامة، ويحسِب أقرب كافيه محليًا. لا يرفع إحداثية العميل إلى API ولا يخزنها في backend.
4. يطلب التطبيق `GET /api/offers/nearby?cafe_id={id}`. يتحقق الخادم من الكافيه الفعال، وسياسة العرض، وموافقة/كتم التسويق، وحد `in_app` لذلك العميل والكافيه؛ يرد بالعرض المؤهل أو `data: null`.
5. نصف قطر العرض إعداد عام أو override للكافيه. التطبيق لا يعرض العرض إن كان أقرب كافيه خارج النطاق. لا يوجد geofence ولا إشعار push.
6. إذا رفض المستخدم الإذن، يعمل التطبيق بالكامل: يعرض كل الكافيهات أو آخر كافيه اختاره المستخدم يدويًا.

إحداثيات الكافيه تجارية عامة؛ يجب اعتماد مصدرها والتحقق من الدقة قبل استخدامها. لا توجد حاليًا حقول إحداثيات مثبتة في الجداول التي فُحصت.

**حد تحقق:** لأن الطلب يرسل `cafe_id` فقط، لا يستطيع الخادم إثبات أن المسافة أقل من radius. اعتبر radius قيد عرض على العميل للـin-app discovery. لا تستخدم هذا endpoint لتقرير خصم حصري أو entitlement حساس. إذا تعذر قبول هذا الحد، فهذا قرار معماري جديد يتطلب نقل إشارة موقع أو آلية تحقق أخرى مع مراجعة الخصوصية.

**مؤجل:** geofence أو location access في الخلفية خارج النطاق. يمكن بحثه كتحديث لاحق مستقل، وربما فقط لاختيار كافيهات مفضلة بإفصاح وموافقة ملائمين ومراجعة المتاجر؛ لا تعد هذه الوثيقة بالموافقة أو التوفر.

### 5.2 الحملات المجدولة والعروض

الأدمن يختار كافيهًا وعرضًا فعالًا اختياريًا، محتوى عربي/إنجليزي، صورة ورابطًا، جمهورًا، موعدًا ونافذة إرسال وانتهاء وأولوية. الحملة لا تغير السعر أو شروط العرض. أي تغير جوهري في المحتوى أو الجمهور أو العرض يبطل المعاينة والاعتماد السابقين.

الجمهور الكبير يوزع على queue على دفعات ضمن نافذة الإرسال، لا داخل طلب HTTP ولا في burst واحدة. يعاد فحص الأهلية والحجز قبل كل إرسال. الحملة المنتهية تسقط رسائلها غير المرسلة؛ لا ترسل متأخرة بعد انتهائها.

### 5.3 تذكير الولاء

يبدأ بعد المرحلة 3 فقط وبعد اعتماد مصدر الطلب. عند التخطيط لكل مستخدم، تسبق حملة الولاء العرض المجدول في الاختيار، ولا تتجاوز الأولوية أي حد أو شرط أهلية. التعريف المطلوب: استعلام set-based على الطلبات المكتملة لكل عميل وكافيه، يستخرج العدد وتاريخ آخر طلب مكتمل، ثم يطبق قاعدة قرب الهدية المعتمدة. لا عداد طلبات موازٍ. `milestone_key` يمنع تكرار تذكير العميل/الكافيه في دورة الهدية نفسها. يعاد التحقق قبل الإرسال؛ الطلب المكتمل الجديد قد يغير الأهلية وفق قاعدة الولاء الرسمية.

**غير مؤكد:** قواعد اكتمال الطلب والاستبعاد المالي (استرداد/إلغاء) ودورة الهدية نفسها لم تثبت من النظام. لا تنفذ هذه المرحلة قبل قرار منتج ومراجعة خدمة الولاء الفعلية.

## 6. منشئ الجمهور

حقول أولية مسموحة بعد حسم مصادر الحقيقة: `cafe_id`, `customer_relation`, `completed_order_count`, `last_completed_order_at`, `last_cafe_push_at`, `marketing_consent`, `active_account`, و`push_device_available`. لا يسمح بـSQL حر أو اسم عمود من المستخدم.

يحفظ audience كـJSONB tree versioned لأن الشروط متداخلة؛ يقتصر على `AND`/`OR` وحقول/operators allowlist وأنواع قيم معروفة. تضبط حدود nesting وعدد الشروط، ويترجم server compiler إلى SQL parameterized. المعاينة تعرض أعدادًا وسبب الإقصاء وعينة مقنّعة؛ لا يحمل كل customer history في Node.

الجمهور يتبع أحد الأنواع: existing customer للكافيه، never ordered، سابق الطلب، خامل X يومًا، حد أدنى من completed orders، أو كل المؤهلين. لا يقدم `active app user` حتى توجد إشارة `last_seen_at` موثوقة.

## 7. الجدولة ودورة الحملة

```text
draft → audience_preview → cohort_plan_proposed → pending_approval
     → scheduled → running → completed
scheduled/running → paused → scheduled/running
scheduled/running/paused → cancelled | expired
running → failed → new reviewed run/version
```

الأدمن الواحد هو المعتمد؛ لا جدول موافقة منفصل في النسخة الأولى. يسجل `approved_by`, `approved_at`, وversion في الحملة/التاريخ. لا إرسال قبل approval. أي تعديل في النص/الجمهور/offer/تقسيم المجموعات يلغي الاعتماد السابق. Pause يوقف الدفعات التالية؛ cancel يلغي الحجوزات/jobs التي لم تبدأ، مع إعادة فحص version عند كل job. حالات `completed/cancelled/expired` نهائية.

لكل نافذة توزيع، يعرض النظام خطة cohort ووقت/slot لكل recipient، ثم يوزع `planned_send_at` عبر نافذة الحملة. عدة كافيهات لها أوقات متدرجة ومتداخلة؛ لا تبدأ دفعة لكل المقاهي في اللحظة نفسها. يعتمد معدل التنفيذ على queue lag وDB pool وFCM results، لا على رقم throughput مخترع.

## 8. تقسيم الجمهور ودوران الكافيهات

### 8.1 تعريف نافذة التخطيط `cohort_window_id`

`cohort_window_id` معرف نافذة تخطيط cohorts واحدة، يربط تاريخ سياسة Africa/Cairo ورقم النافذة في ذلك اليوم؛ `plan_version` منفصل عنه حتى لا تسمح إعادة تخطيط النسخة بإسناد العميل مرتين إلى النافذة نفسها. النافذة مشتركة بين الحملات والكافيهات المتنافسة ولا تخص حملة/كافيهًا بعينه. اليوم مقسم افتراضيًا إلى 4 نوافذ تخطيط؛ `cohort_windows_per_day` إعداد runtime قابل للتعديل في `marketing_policy`، وافتراضيه 4 اتساقًا مع daily limit=4. يقسم اليوم المحلي إلى العدد المضبوط من الفترات المتساوية. النوافذ لا تعني إرسالًا مضمونًا ولا تغير حد الفاصل أو الحصص. كل نافذة تخص يوم Africa/Cairo واحدًا، ومعرفها ثابت من التاريخ المحلي ورقم النافذة؛ لا تمتد إلى اليوم التالي.

تُوزع `planned_send_at` داخل حدود النافذة بحسب أولوية الحملة وترتيب الدفعات، staggered لتفادي burst، وتظل timestamps UTC. يجب أن تقع أوقات الإرسال المخططة في يوم Africa/Cairo ونافذة الحملة المحددين. إذا لم تسمح نافذة الحملة أو الفاصل بالموعد، يؤجل recipient إلى نافذة/يوم لاحق ويعاد فحص الأهلية؛ لا يكسر الجدول أي حد. تغيير إعداد عدد النوافذ لا يغير الخطط المعتمدة بأثر رجعي.

### 8.2 اقتراح تقسيم متساوٍ

النظام يستخرج اتحاد المستخدمين المؤهلين الذين وافقوا على التسويق ولديهم وسيلة push. الكافيه الفعال الذي لديه حملة معتمدة فقط يدخل التوزيع. ينشئ أهدافًا متساوية للمقاهي النشطة، ثم يطابق العملاء مع شروط حملة كل كافيه. إذا كان عدد المستخدمين المؤهلين 40,000 وأربعة كافيهات وكل المستخدمين مؤهلين للكل، فالاقتراح 10,000 لكل كافيه.

المجموعات disjoint داخل `cohort_window_id`: لا يكون المستخدم في مجموعة كافيهين/حملتين في نفس نافذة التوزيع. الحملة غير المعتمدة لا تستهلك أي مستخدم. إذا لم يملأ كافيه حصته بسبب شرط جمهور أو عدم وجود حملة فعالة، يعاد توزيع العدد على بقية الحملات المعتمدة ذات المرشحين المؤهلين. التقسيم ليس وعدًا بإرسال كل المرشحين؛ يعرض counts بعد القيود.

الأدمن يراجع الخطة، ويستطيع تغيير وزن أو سقف لكل كافيه أو استبعاده قبل الاعتماد. الأوزان تغيّر الحصة المقترحة في هذه الخطة فقط؛ لا يوجد fairness credit تراكمي ولا حصة عامة محفوظة في جدول. أي زيادة تعرض أثرها على حصص الكافيهات الأخرى وعلى عدد الرسائل المتوقع حقيقيًا بعد تطبيق القيود.

### 8.3 خوارزمية deterministic خفيفة

1. كوّن set-based قائمة مرشحين (`customer_id`, `campaign_id`, `cafe_id`, eligibility facts) من الحملات المعتمدة فقط.
2. احسب هدف كل كافيه: بالتساوي افتراضيًا، ثم حسب الأوزان/caps/exclusions التي اعتمدها الأدمن. عدد الحملة لا يتجاوز مرشحيها.
3. احسب آخر نشاط تخطيطي/إرسال للكافيه من `marketing_exposures` ومن صفوف `campaign_recipients` ذات الحالات `proposed`, `queued`, `reserved`, `sending` داخل الخطة الحالية والخطط المعتمدة الأخرى. هذه الصفوف تعامل كأنها مرسلة لأغراض الدوران والتبريد كيلا يؤدي التخطيط المبكر إلى إعادة الإسناد قبل الإرسال.
4. رتب المرشحين بـ`last_cafe_activity_at` الأقدم أولًا و`last_any_marketing_activity_at` الأقدم، ثم tie-break hash ثابت من `(customer_id, Cairo date, cohort_window_id)`. لا `rank_key bytea` إضافي.
5. مرر المرشحين في set-based assignment على جولات حسب cafe target، مع قيد uniqueness `(cohort_window_id, customer_id)` يمنع التداخل. العجز يعاد جولةً بعد أخرى إلى الكافيهات التي لها مرشحون متبقون.
6. خزن الخطة في صفوف `campaign_recipients` نفسها: `cohort_window_id`, `plan_version`, `planned_send_at`, و`status='proposed'`. بعد الاعتماد تتغير الحالة إلى `queued` حسب الجدولة.

هذه الخوارزمية ليست optimal solver؛ لحد 20 كافيهًا و30–40 ألف مستخدم نبدأ باستعلامات set-based ودفعات، ونقيس الأداء. عدد جولات التخطيط محدود بعدد الكافيهات، لا بعدد استعلامات لكل مستخدم.

### 8.4 دوران كل مستخدم عبر الكافيهات

عند إعداد كل نافذة، ترتب الكافيهات المؤهلة لذلك العميل حسب أقدم نشاط سابق: تعرضات `marketing_exposures` الفعلية وصفوف recipients النشطة التخطيطية/المعتمدة (`proposed/queued/reserved/sending`). الكافيه الذي لم يظهر سابقًا يأتي أولًا. يستبعد كافيه له تعرض أو recipient نشط خلال 10 أيام. يختار النظام أول كافيه له حملة وجمهور مؤهلين، ويكسر التعادل بـhash ثابت `(customer_id, Cairo date, cohort_window_id)`. بعد الإرسال، تاريخ التعرضات الفعلية يستمر في الدوران بين الأيام والنوافذ؛ لا يوجد state/counter موازٍ.

- إذا كان عدد الكافيهات النشطة أقل من حد الرسائل اليومي، فلا يعاد إرسال من الكافيه نفسه قبل 10 أيام. مع 4 كافيهات يكون السقف النظري لكل عميل 4 رسائل كل 10 أيام، مهما كان daily max=4.
- شرط أن يكون إشعار العميل التالي من كافيه مختلف يتحقق تلقائيًا من تبريد 10 أيام، ما دام كل recipient نشط يُحتسب ضمن التبريد. دور الدوران الإضافي هو العدالة وترتيب أولوية الكافيهات الأقل إرسالًا، وليس منع التكرار فقط.
- إذا زاد العدد، فمع 20 كافيهًا السقف النظري 20/10 أيام = متوسط 2 يوميًا قبل الفاصل/الجمهور/الموافقة. الحد اليومي يبقى 4 لكن لا يتجاوز rate الكافيهات الممكنة.
- إن كانت كل الكافيهات المتاحة ضمن cooldown، يترك الإرسال بلا تعويض متأخر من نفس الكافيه. عند انقضاء التبريد، يعود الأقل إرسالًا/الأقدم في الدوران.
- Hash tie-break يغير الترتيب بين النوافذ، بينما last-sent يمنع تكرار ترتيب متتالٍ متى توفرت بدائل.

### 8.5 dry-run إلزامي

قبل approval يعرض الأدمن: المستخدمين المؤهلين لكل حملة؛ التقسيم المقترح والمعدل؛ عدد المجموعات disjoint؛ العدد الذي سيصل فعليًا بعد 4/day وgap الافتراضي 4h و10-day cafe cooldown والموافقة والجهاز والجمهور؛ وعدد/نسبة المتوقع حجبهم بكل سبب. يوضح أن قيمة «المتوقع فعليًا» تقدير مبني على لقطة؛ يعاد فحص eligibility وقت الإرسال.

## 9. الإنفاذ الذري والحجز

الخطة cohort proposal فقط؛ الإرسال لا يثق بالخطة وحدها. PostgreSQL هو مصدر الحقيقة. داخل transaction قصيرة:

1. اقفل صف `customer_marketing_state` لهذا العميل بـ`SELECT ... FOR UPDATE`. يوجد صف واحد لكل عميل عند أول موافقة/حاجة، ومفتاحه `customer_id TEXT` مع FK إلى `customer_accounts`; لا يحتوي counters تسويقية مخزنة ويستخدم كنقطة قفل فقط (مع `updated_at` اختياري).
2. اقرأ السياسة والموافقة والتعرضات وحجوزات العميل الفعالة؛ تحقق من daily cap/frequency/cafe cooldown وعدم التكرار.
3. حدّث `campaign_recipients.status` إلى `reserved`/`sending` بشرط الحالة والنسخة؛ `UNIQUE(campaign_id, customer_id)` و`UNIQUE(cohort_window_id, customer_id)` يمنعان التكرار والتداخل.
4. ثبت المعاملة، ثم أرسل خارج transaction.
5. عند قبول المزود أو نتيجة ملتبسة تحفظ `marketing_exposures(channel='push', sent_at)` مرة لكل رسالة منطقية؛ وعند الفشل المؤكد قبل قبول أي جهاز يحرر recipient وفق الحالة. الأجهزة المتعددة لا تستهلك عدة حصص مستخدم.

لا يوجد قفل على صف quota عام ولا عداد عام. يحسب السقف عبر سجل التعرض + recipient reservations النشطة. قفل صف marketing state وحده يمنع حملتين من تجاوز حدود هذا المستخدم، ولا يتعارض مع مفاتيح FK على `customer_accounts` التي تستخدمها معاملات الطلبات والأجهزة. خيار بديل هو `pg_advisory_xact_lock(hashtext(customer_id))`؛ نوصي بجدول state لوضوح نقطة القفل وإمكانية فحصها وربطها بعميل. جميع timestamps UTC؛ اليوم يحسب بتحويل حدود `Africa/Cairo` إلى UTC.

## 10. قاعدة البيانات وERD

### 10.1 ERD

```mermaid
erDiagram
  CUSTOMER_ACCOUNT ||--o{ CUSTOMER_MARKETING_PREFERENCE : has
  CUSTOMER_ACCOUNT ||--o| CUSTOMER_MARKETING_STATE : lock_row
  CUSTOMER_ACCOUNT ||--o{ CUSTOMER_CAFE_MARKETING_PREFERENCE : mutes
  CUSTOMER_ACCOUNT ||--o{ CUSTOMER_PUSH_DEVICE : owns
  CUSTOMER_ACCOUNT ||--o{ CAMPAIGN_RECIPIENT : selected
  MARKETING_CAMPAIGN ||--o{ CAMPAIGN_STATE_HISTORY : history
  MARKETING_CAMPAIGN ||--o{ CAMPAIGN_RECIPIENT : targets
  CAMPAIGN_RECIPIENT ||--o{ DELIVERY_ATTEMPT : sends_to_devices
  CUSTOMER_ACCOUNT ||--o{ MARKETING_EXPOSURE : quota_history
  MARKETING_CAMPAIGN ||--o{ MARKETING_EXPOSURE : caused_by
  CAFE ||--o{ MARKETING_CAMPAIGN : owns
```

### 10.2 الجداول الموجودة المعاد استخدامها

`customer_accounts` هو PK العميل المقصود في هذه المنظومة (id TEXT)، `cafes` هو مرجع الكافيه (id TEXT)، وجدول العرض الفعلي هو ما يثبت بعد حسم source-of-truth؛ لا تنشئ جداول مكررة للعميل أو الكافيه أو الطلب. `customer_push_devices` الحالي يعاد استخدامه. لا تفترض أن نماذج الولاء/Promotion في Prisma موجودة في القاعدة.

### 10.3 الحد الأدنى للجداول الجديدة أو المعدلة

| الجدول | المبرر والعلاقات والقيود | نمط القراءة/الكتابة والاحتفاظ |
|---|---|---|
| `marketing_policy` | لا يوجد إعداد مركزي خادمي؛ singleton بإصدار، `timezone='Africa/Cairo'`, `push_daily_limit=4`, `min_gap_hours` افتراضي 4 وبـCHECK بين 1 و24، `cohort_windows_per_day` افتراضي 4 وقابل للتعديل، `cafe_cooldown_hours=240`, `in_app_cooldown_hours` قابل للضبط، radius عام اختياري، enabled/pause. | قراءة كثيرة cache بإصدار؛ تغييرات أدمن قليلة؛ حفظ سجل النسخ عبر history أو snapshot. |
| `customer_marketing_preferences` | لا توجد موافقة خادمية متحققة؛ PK/FK `customer_id TEXT -> customer_accounts(id)`، granted/revoked، disclosure version/source/timestamps. سجل تغييرات append-only. | تحقق قبل كل إرسال/عرض؛ لا يحذف تاريخ الموافقة بحسب سياسة retention القانونية. |
| `customer_marketing_state` | صف واحد لكل عميل عند أول موافقة/حاجة؛ `customer_id TEXT` PK/FK إلى `customer_accounts(id)` و`updated_at` اختياري. لا counters تسويقية. نقطة قفل transaction حصرية للتسويق. | يقفل worker هذا الصف أثناء فحص/حجز الحصة؛ لا تقفله معاملات الطلب أو الأجهزة. |
| `customer_cafe_marketing_preferences` (اختياري) | دعم كتم كافيه؛ PK `(customer_id TEXT, cafe_id TEXT)` وFKs؛ muted/update timestamps. | قراءة ضمن batch eligibility، تعديل من العميل. |
| `marketing_campaigns` | لا يوجد API حملة؛ id نص UUID؛ `cafe_id TEXT`, `offer_id` إلى المصدر الفعلي، kind/status/version/content/audience JSONB validated/schedule/expiry/window/priority/max recipients/approved_by/approved_at. FKs RESTRICT للتاريخ. | كتابة أدمن وقراءة worker؛ حفظ snapshot الحملة وتاريخها. |
| `campaign_state_history` | تدقيق انتقال الحالة؛ FK campaign، actor/action/reason/time. | append-only. |
| `campaign_recipients` | تخزين خطة cohort والحجز والحالة؛ `customer_id TEXT`, `campaign_id TEXT`, `cohort_window_id TEXT`, `plan_version`, `planned_send_at`, status/reason. Unique `(campaign_id, customer_id)` و`(cohort_window_id, customer_id)`. | دفعات insert/update؛ سجلات تفصيلية مؤقتة حسب retention. |
| `marketing_exposures` | ledger واحد يحسب سقف push وتبريد cafe، وقيود in-app عبر `channel IN ('push','in_app')`. `customer_id TEXT`, `cafe_id TEXT`, campaign nullable, channel, `sent_at` للـpush أو `served_at` للـin-app, outcome. لا row لكل جهاز. | فهرسة لكل عميل/زمن ولكل عميل+كافيه+زمن؛ يحتفظ بالملخصات بعد حذف التفاصيل إن لزم. |
| `delivery_attempts` | تاريخ حالة لكل جهاز/مزود ومحاولة؛ FK recipient، device_id FK إن أمكن، provider status/attempted_at/error_code/request id. لا يخزن push token نفسه. | batch insert/update، تفصيلي لفترة retention محددة. |

تم دمج reservation في حالة `campaign_recipients`؛ ودمج التعرض/quota ledger في `marketing_exposures`. لا جداول منفصلة `marketing_reservations`, `allocation_run`, `cafe_daily_allocation`, `campaign_allocation`, `marketing_type_policy`, أو `campaign_approval` في التصميم الأولي. لا `engagement_event` أو `order_attribution` ضمن الإصدار الأول.

### 10.4 SQL توضيحي

```sql
-- DDL تصوري فقط؛ ليس migration
CREATE TABLE campaign_recipients (
  id text PRIMARY KEY,
  campaign_id text NOT NULL REFERENCES marketing_campaigns(id) ON DELETE RESTRICT,
  customer_id text NOT NULL REFERENCES customer_accounts(id) ON DELETE RESTRICT,
  cohort_window_id text NOT NULL,
  plan_version integer NOT NULL,
  planned_send_at timestamptz,
  status text NOT NULL CHECK (status IN
    ('proposed','queued','reserved','sending','accepted','unknown',
     'rejected','deferred','skipped','failed')),
  reason_code text,
  reserved_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (campaign_id, customer_id),
  UNIQUE (cohort_window_id, customer_id)
);

-- قيدا UNIQUE داخل الجدول ينشئان الفهرسين تلقائيًا؛ لا حاجة إلى CREATE UNIQUE INDEX مكرر.

CREATE TABLE customer_marketing_state (
  customer_id text PRIMARY KEY REFERENCES customer_accounts(id) ON DELETE RESTRICT,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE marketing_exposures (
  id text PRIMARY KEY,
  customer_id text NOT NULL REFERENCES customer_accounts(id) ON DELETE RESTRICT,
  cafe_id text NOT NULL REFERENCES cafes(id) ON DELETE RESTRICT,
  campaign_id text REFERENCES marketing_campaigns(id) ON DELETE RESTRICT,
  channel text NOT NULL CHECK (channel IN ('push','in_app')),
  sent_at timestamptz,
  served_at timestamptz,
  outcome text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((channel='push' AND sent_at IS NOT NULL) OR
         (channel='in_app' AND served_at IS NOT NULL))
);

CREATE INDEX idx_exposure_customer_sent
  ON marketing_exposures(customer_id, sent_at DESC) WHERE channel='push';
CREATE INDEX idx_exposure_customer_cafe_sent
  ON marketing_exposures(customer_id, cafe_id, sent_at DESC) WHERE channel='push';
CREATE INDEX idx_exposure_customer_cafe_served
  ON marketing_exposures(customer_id, cafe_id, served_at DESC) WHERE channel='in_app';
```

كل `customer_id` وFK يشير إلى PK نصي فعلي؛ لا UUID column مختلط. IDs الجديدة قد تحمل UUID string لكن storage type يكون `text` لضمان الاتساق مع المخطط القائم. SQL أعلاه تصميم للمراجعة فقط.

## 11. مصفوفة القراءة والكتابة

| العملية | القراءة | الكتابة | المزامنة/الفهرس/التخزين المؤقت |
|---|---|---|---|
| سياسة عامة | `marketing_policy` | version/history | API أدمن؛ cache versioned فقط، ليس لموافقة العميل. |
| موافقة/كتم | العميل والسياسة | preference history / cafe mute | طلب عميل؛ يطبق فورًا على الحجوزات الجديدة. |
| إنشاء حملة | cafe/offer/admin | campaign + state history | transaction واحدة، تحقق FK. |
| audience preview | customer, consent, device, order source, exposures | campaign recipients proposed | async set-based؛ keyset/paging؛ يثبت version. |
| اقتراح تقسيم | مرشحو الحملات والحملات المعتمدة | campaign recipients/cohort key | دفعات bulk؛ cohort unique يضمن disjoint. |
| اعتماد/جدولة | campaign version + proposed recipients | campaign status/history | transaction واحدة؛ يثبت الخطة. |
| reservation | `customer_marketing_state` + preferences + exposures + active recipients + campaign | recipient state | transaction قصيرة، تقفل صف marketing state فقط؛ لا تقفل صف `customer_accounts`. |
| FCM result | devices + recipient | exposure + delivery_attempts + recipient status | خارج transaction؛ FCM batch؛ النتائج per token. |
| in-app nearby | cafe coordinates/config + cafe offers + preferences + in-app exposure | exposure served | client computes distance؛ API لا يستقبل coordinates؛ cooldown transaction على customer. |
| تقارير أولية | recipients/exposures/attempts | لا شيء | aggregates set-based؛ لا جدول تحليلي جديد. |
| فتح/طلب من الحملة | — | مؤجل | engagement وorder attribution مؤجلان للمرحلة اللاحقة. |

## 12. الأداء والاستعلامات (بدون N+1)

Audience والـcohort يعملان باستعلامات set-based joins/CTEs ودفعات، لا query لكل مستخدم أو لكل كافيه. لا يحمل backend كل العملاء أو تاريخهم للذاكرة. تخطيط 4 كافيهات مقابل 40k مستخدمًا يجب أن يبقى على شكل set operations وbulk writes.

قالب استعلام تخطيطي، وأسماء order columns تحتاج تأكيد المصدر:

```sql
WITH consented AS (
  SELECT ca.id AS customer_id
  FROM customer_accounts ca
  JOIN customer_marketing_preferences mp ON mp.customer_id=ca.id
  WHERE ca.status='active' AND mp.status='granted'
    AND EXISTS (SELECT 1 FROM customer_push_devices d
      WHERE d.customer_id=ca.id AND d.enabled=true)
), planned_activity AS (
  SELECT r.customer_id, pc.cafe_id, max(r.planned_send_at) AS planned_at
  FROM campaign_recipients r
  JOIN marketing_campaigns pc ON pc.id=r.campaign_id
  WHERE r.status IN ('proposed','queued','reserved','sending')
    AND (r.cohort_window_id=:cohort_window_id OR pc.status='approved')
  GROUP BY r.customer_id, pc.cafe_id
), cafe_candidates AS (
  SELECT c.customer_id, camp.id AS campaign_id, camp.cafe_id,
         greatest(max(e.sent_at), max(pa.planned_at)) AS last_cafe_activity_at
  FROM consented c
  JOIN ... verified customer/order relation ... rel ON rel.customer_id=c.customer_id
  JOIN marketing_campaigns camp ON ... validated audience condition ...
  LEFT JOIN marketing_exposures e ON e.customer_id=c.customer_id
       AND e.cafe_id=camp.cafe_id AND e.channel='push'
  LEFT JOIN planned_activity pa
       ON pa.customer_id=c.customer_id AND pa.cafe_id=camp.cafe_id
  WHERE ...
  GROUP BY c.customer_id, camp.id, camp.cafe_id
)
SELECT ... FROM cafe_candidates
ORDER BY last_cafe_activity_at NULLS FIRST,
         stable_hash(customer_id, :cairo_date, :cohort_window_id)
LIMIT :batch_size;
```

الـhash هنا tie-break pseudocode، وليس اسم دالة موجودة. يجب أن تكون hash function ثابتة على الخادم مع seed غير سري محدد للنافذة. التخطيط الفعلي يجمع تعرضات الإرسال مع كل recipients في الحالات `proposed/queued/reserved/sending` من النافذة الحالية والخطط المعتمدة الأخرى، ويعامل `planned_send_at` كنشاط يمنع تكرار الكافيه أثناء التخطيط. الـSQL الفعلي يترجم audience compiler إلى parameterized predicates ويطبق window/candidate assignment. لا يوضع order placeholder في production حتى توحيد جداول الطلب.

### التقارير وتجنب N+1

أعداد preview وreason-code تستخرج بـ`GROUP BY reason_code`; إرسال المستلمين يتم بـbulk select للأجهزة ثم batching؛ التقرير يجمع بحسب campaign/cafe/day/status. لا query لكل recipient أو cafe. `EXPLAIN (ANALYZE, BUFFERS)` يجرى في staging على بيانات synthetic مماثلة فقط قبل الفهرس النهائي. لم أشغل scans مكلفة ولا يوجد benchmark إنتاجي.

## 13. الفهارس والاحتفاظ

الفهارس المطلوبة حسب الوصول:

- `(customer_id, sent_at DESC)` على push exposures للحد اليومي والفاصل.
- `(customer_id, cafe_id, sent_at DESC)` على push exposures لتبريد 10 أيام.
- `(customer_id, cafe_id, served_at DESC)` على in-app exposure cooldown.
- `UNIQUE(campaign_id, customer_id)` لمنع duplicate campaign recipient.
- `UNIQUE(cohort_window_id, customer_id)` لضمان عدم تداخل cohort.
- `(campaign_id, status, planned_send_at)` للدفعات والحالة.
- `(customer_id, status)` لموافقة التسويق/الحساب حسب التصميم النهائي.
- الاستفادة من فهارس الأجهزة وOutbox القائمة بعد مراجعة plans.

لا counters محفوظة لحصة العميل؛ counts تحسب من exposures والحجوزات النشطة مع index range على timestamps. تحفظ كل timestamps UTC ويحسب نطاق اليوم بتحويل `00:00 Africa/Cairo` التالي إلى UTC بدل مقارنة التاريخ النصي.

**Retention:** تفاصيل `campaign_recipients` و`delivery_attempts` و`marketing_exposures` تحتفظ لمدة يحددها مسؤول العمل/الخصوصية قبل الإطلاق؛ بعدها تلخص metrics غير المعرفة بالعميل وتحذف/تزيل تعريف التفاصيل وفق سياسة معتمدة. تحفظ موافقات العميل وتاريخ نص الحملة/اعتمادها وسجلها وفق جدول الاحتفاظ والمراجعة القانونية. لا أحدد عدد أيام دون اعتماد. لا partitions في النسخة الأولى.

## 14. Outbox وQueue والإرسال

- تبقى إشعارات الطلب على مسارها الحالي ولا تنتظر queue التسويق.
- أحداث إنشاء/جدولة campaign تكتب مع تغييرات PostgreSQL عبر Outbox.
- Dispatcher يرسل jobs ذات `campaign_id`, `plan_version`, وbatch cursor إلى queue تسويق مستقلة.
- worker التسويق concurrency منخفض قابل للضبط، مع idempotent job IDs، دفعات DB محدودة وإعادة فحص version/pause/expiry.
- يحجز recipient داخل transaction بقفل صف `customer_marketing_state` فقط، ثم يرسل خارجه؛ لا قفل `FOR UPDATE` على `customer_accounts`.
- يستخدم FCM batch/multicast لدفعات التوكنات؛ يشار إلى حد توثيق Admin SDK وهو 500 registration tokens لكل invocation، لكن الحد الدقيق غير مؤكد لهذه الوثيقة ويتحقق منه في SDK المستخدم وقت التنفيذ. [Firebase Admin SDK — إرسال إلى عدة أجهزة](https://firebase.google.com/docs/cloud-messaging/send/admin-sdk)
- retry/backoff محدد، invalid token يعطل، والtimeout بعد احتمال القبول يتحول `unknown` ولا يعاد blind retry.
- المصالحة تراجع `reserved/sending/unknown` العالقة. لا يقال exactly-once؛ idempotency وقيد unique يقللان التكرار ولا يلغيان غموض network.
- queue مستقلة وconcurrency منخفض تحمي إشعارات الطلب. queue failure لا يغير DB transactional notifications.

الحالات الأساسية: `proposed`, `queued`, `reserved`, `sending`, `accepted`, `unknown`, `rejected`, `deferred`, `skipped`, `failed`. «Delivered»/«opened» لا تسجلان ما لم توجد إشارة موثوقة. `marketing_exposures` يحسب quota بعد قبول المزود أو عند `unknown` محافظ؛ الحجوزات النشطة تمنع التزامن قبل حسم الطلب. في in-app يسجل `served_at` عند نجاح استجابة endpoint، وهذا يعني أن الخادم خدم العرض لا أن الشاشة عرضته يقينًا.

## 15. التحليلات ونطاق الإصدار الأول

الإصدار الأول يجيب عن: محتوى الحملة المعتمد، الجمهور المقترح، recipients، الحجوزات، accepted/rejected/unknown، توزيع الكافيهات، excluded reasons، واستخدام حدود المستخدم. أعداد acceptance لا تسمى delivery.

**مؤجل لاحقًا:** opens/clicks التفصيلية كـ`engagement_event`، attribution و`order_attribution`، تجارب holdout/causal analysis، warehouse، وsummary tables/materialized views. لا تنسخ order أو order items إلى marketing. عند اعتماد attribution مستقبلًا، يلزم تعريف window وlast-touch/interaction بقرار عمل، ويعرض «طلب بعد الإشعار» كارتباط لا كسبب.

## 16. واجهات الأدمن

1. **السياسات:** 4/day، gap افتراضي 4h (نطاق إعداد 1–24h)، cafe cooldown 10 days، Cairo timezone، عدد نوافذ التخطيط، in-app cooldown/radius، global pause، سجل version. القيم runtime قابلة للتعديل.
2. **Campaign list/editor:** الكافيه والعرض والمحتوى والجمهور/الموعد/الانتهاء والحالة؛ فقط admin actions.
3. **Audience builder:** AND/OR مضبوط، preview وأسباب استبعاد، زمن اللقطة.
4. **Cohort planner:** هدف متساوٍ، weights/caps/exclusions، قائمة الحملات المعتمدة، توزيع disjoint، slots والأوقات المتدرجة، أعداد قبل/بعد caps.
5. **Dry-run:** العدد النظري مقابل المتوقع بعد daily cap، gap، 10-day cooldown، consent، device، audience؛ يبين سبب كل استبعاد وأثر تغيير حصة كافيه على الآخرين.
6. **تشغيل ومتابعة:** campaign version، queued/sent/accepted/unknown، queue lag، pause/resume/cancel، دون ادعاء opened.
7. **Nearby offer settings:** radius عام/لكافيه ونص عرض الإذن/تفضيلات إيقاف in-app. لا صلاحيات/إعدادات خلفية.
8. **سجل/تقارير:** تاريخ محتوى الحملة والموافقة والنتائج المجمعة؛ masking لهوية العملاء.

## 17. API المقترحة (غير موجودة حاليًا)

| المسار | الغرض والصلاحية |
|---|---|
| `GET/PUT /api/platform/marketing/policy` | قراءة/تحديث الإعدادات؛ platform admin. |
| `POST /api/platform/marketing/campaigns` و`PATCH .../{id}` | إنشاء/تعديل draft، versioned. |
| `POST .../{id}/audience-preview` | حساب الأهلية والأعداد دون إرسال. |
| `POST /api/platform/marketing/cohort-preview` | توليد تقسيم disjoint، weights/caps/exclusions، dry-run. |
| `POST .../{id}/approve` و`/schedule` و`/pause` و`/resume` و`/cancel` | انتقالات حالة مع actor وidempotency key. |
| `GET .../{id}/report` و`GET .../{id}/recipients?cursor=` | aggregate وkeyset pagination؛ admin only. |
| `GET/PUT /api/customer/marketing-preferences` | موافقة/إلغاء تسويق؛ customer session. |
| `GET /api/offers/nearby?cafe_id={id}` | عرض مؤهل أو null؛ لا يستقبل الموقع. التطبيق وحده يحجب العرض خارج radius. |
| `PUT /api/customer/marketing-preferences/cafes/{cafeId}` | كتم/إلغاء كتم كافيه اختياري. |

كل الطلبات تستخدم input validation وrate limits وparameterized SQL. معاينة الجمهور لا تعيد هواتف كاملة. Owner role غير مخول لأي platform marketing path.

## 18. الأمان والخصوصية

- جلسة `platform_admin` مطلوبة لكل API حملة/سياسة/تقسيم؛ إخفاء زر الواجهة لا يكفي.
- consent خادمي صريح منفصل عن OS notification permission وFCM token. iOS provisional push حالة من النظام وليست consent تسويقيًا.
- يجب أن يظهر opt-in داخل التطبيق بنص واضح، مع طريقة opt-out داخل التطبيق. إلغاء الموافقة يمنع الحجوزات الجديدة.
- كتم كافيه واحد خيار مستقل عن إيقاف كل التسويق.
- لا يخرج location المستخدم من الجهاز؛ API القرب يأخذ cafe_id فقط. إحداثيات الفروع عامة وتراجع قبل النشر.
- لا تخزن push tokens في logs أو analytics. تسجل محاولة حسب device ID مع error code.
- deep link لا يمنح خصمًا؛ شروط offer تعاد مراجعتها في المصدر التجاري.
- audience compiler allowlist، وحماية من SQL injection، ولا بيانات PII في تقارير غير لازمة.
- مراجعة قانونية مصرية مطلوبة قبل إطلاق التسويق أو معالجة location/preferences بموجب قانون حماية البيانات الشخصية رقم 151 لسنة 2020 ولائحته/التوجيهات السارية. لا تتضمن هذه الوثيقة تفسيرًا قانونيًا؛ مصدر MCIT يؤكد استمرار الاستعداد للتطبيق وفق اللوائح تحت إشراف مركز حماية البيانات. [MCIT — PDPL readiness](https://mcit.gov.eg/en/Media_Center/Latest_News/News/121612)

## 19. امتثال المتاجر ومعايير القبول

هذه مراجعة متطلبات منتج وليست ضمان قبول؛ يعاد التحقق من صفحات السياسات الرسمية وقت التقديم.

### Apple App Store

- Guideline 4.5.4: marketing/promotion push يحتاج opt-in صريحًا بلغة موافقة ظاهرة في UI وطريقة opt-out داخل التطبيق. Push غير مطلوب لوظيفة التطبيق.
- Guideline 5.1.5: يشرح التطبيق غرض location، ويخطر المستخدم ويأخذ موافقته قبل جمع/نقل/استخدام بيانات الموقع. ميزة nearest cafe تظهر عند فعل المستخدم وتعمل دون الموقع.
- system notification permission وmarketing consent حالتان مستقلتان. token أو provisional authorization لا يثبت موافقة التسويق.
- معيار القبول: لا يرسل campaign push قبل opt-in؛ يستطيع المستخدم إلغاءه؛ رفض location لا يمنع الطلب أو تصفح الكافيهات؛ الإفصاح واضح قبل OS prompt.
- راجع النص الحالي رسميًا: [App Review Guidelines](https://developer.apple.com/app-store/review/guidelines/)، خصوصًا 4.5.4 و5.1.5.

### Google Play

- لا يطلب التطبيق location لمجرد الإعلان أو analytics. طلبه هنا مرتبط بفعل حقيقي بدأه المستخدم «أقرب فرع/عروض قريبة»، وبالحد الأدنى من النطاق. الإرشادات الحالية تفضل foreground، ولـone-time precise use قد تطلب Android Location Button بحسب target SDK والسياسة النافذة.
- إذا رفض المستخدم الموقع يستمر التطبيق ويعرض كل الفروع/آخر اختيار يدوي.
- Data safety form يجب أن يطابق جمع/معالجة التطبيق والـSDKs، حتى لو البيانات المرسلة لا تحتفظ بها دائمًا؛ يراجع نص النموذج وسياسة الخصوصية قبل النشر.
- معيار القبول: manifest/target SDK مطابق، disclosure قبل إذن OS، لا background location، Data Safety وprivacy policy متطابقان مع الواقع.
- تحقق رسميًا عند التنفيذ: [Minimum Scope / Foreground Location](https://support.google.com/googleplay/android-developer/answer/17033915)، [Background Location](https://support.google.com/googleplay/android-developer/answer/9799150)، [Data Safety](https://support.google.com/googleplay/android-developer/answer/10787469). الصفحات تتغير؛ target SDK الفعلي لم يتحقق.

### القانون والاحتفاظ

قبل الإنتاج، يراجع مستشار قانوني مصري قانون 151/2020 واللائحة والتنظيمات السارية، بما فيها consent marketing، البيانات الشخصية، الإفصاح، الاحتفاظ، الحقوق، والمتعهدين/النقل. تحدد retention period التفصيلية بموافقة المسؤول القانوني/الخصوصية؛ تظل الموافقات وتاريخ الحملة محفوظة وفق الجدول المعتمد، وتلخص/تحذف تفاصيل recipients/attempts بعد الفترة التي تعتمدها الجهة.

## 20. التكلفة والخدمات

| الخدمة | الحالة/التكلفة |
|---|---|
| PostgreSQL وRedis/BullMQ | موجودة في المشروع؛ الاستضافة الإنتاجية لها تكلفة البنية الحالية، ولا حاجة لإضافة datastore. |
| FCM | موجود؛ لا تكلفة استخدام FCM مباشرة حسب Firebase. قد يصل batch إلى 500 registration tokens وفق توثيق Admin SDK؛ الحد الدقيق غير مؤكد هنا ويجب التحقق منه في SDK المستخدم وقت التنفيذ. [Firebase Pricing](https://firebase.google.com/pricing) [Firebase Admin SDK](https://firebase.google.com/docs/cloud-messaging/send/admin-sdk) |
| APNs | لا sender مباشر متحقق؛ يستخدم FCM لمسار iOS الحالي. لا تكلفة per-push مفترضة هنا؛ يلزم إعداد Apple لإطلاق التطبيق. |
| صور الحملة | لا تضف خدمة مدفوعة جديدة الآن؛ أعد استخدام تخزين الصور/URLs الموثوقة القائمة بعد فحصها. تخزين CDN جديد مؤجل إلى قرار/قياس. |
| analytics/monitoring | لا خدمة جديدة في MVP؛ سجلات ومقاييس Node/Postgres الحالية أولًا. |

## 21. السعة والتوسع

النطاق الأول 20 كافيهًا و30 ألف مستخدم؛ مثال dry-run 40k/4 cafes. هذه ليست قياسات. الحمل المسيطر هو audience scans وسجلات التعرض وDB connections، لا عدد الكافيهات وحده. استخدم set-based queries، keyset paging، batches صغيرة، queue marketing مستقلة concurrency منخفض، وراقب DB pool/queue lag/provider partial failure قبل رفع concurrency.

لا ترسل الآلاف من HTTP request واحد. FCM multicast batches حسب حد SDK الرسمي وحسب نتيجة dry-run/ضغط DB. لا تعتبر FCM batch بمعنى «معاملة واحدة»؛ النتائج جزئية لكل token. التقارير على PostgreSQL aggregate أولًا، ولا materialized view إلا بعد قياس.

**ملحق مؤجل:** 500k–1m users خارج سعة التصميم المرحلي الحالية. عند الاقتراب من ذلك، يعاد benchmark على staging ببيانات synthetic، وتراجع partitions/summary tables/archival/connection pool. لا يُستنتج support capacity من أرقام نظرية.

## 22. الاختبارات ومعايير القبول

### القواعد والحصص

- حد 4 يوميًا عبر كل الكافيهات والحملات، وtimezone Cairo/day boundary.
- gap افتراضي 4 ساعات runtime قابل للتعديل ضمن 1–24 ساعة؛ لا تجاوز مع عمليتين متزامنتين.
- إنشاء طلب وتحديث حالة طلب للعميل لا ينتظران transaction حجز تسويقي للعميل نفسه؛ الحجز يقفل `customer_marketing_state` لا `customer_accounts`.
- cafe cooldown 10 أيام عبر حملتين وأنواع push للكافيه نفسه.
- القراءة/الحذف لا يغير quota.
- consent revoked أو system permission denied: التسويق لا يرسل؛ transactional يستمر.
- in-app تعرض `channel=in_app` ولا تنقص push quota؛ `EXCLUDED_IN_APP_COOLDOWN` عند التبريد.
- كتم كافيه واحد لا يكتم بقية المقاهي.

### Cohorts والدوران والسعة

- المجموعات disjoint: لا يظهر customer مرتين في `cohort_window_id` واحد.
- خطة أربع نوافذ في يوم واحد لمستخدم واحد لا تعيّن له الكافيه نفسه مرتين؛ يحتسب التخطيط recipients النشطة في الحالات `proposed/queued/reserved/sending` من الخطة الحالية والخطط المعتمدة الأخرى.
- إشعار المستخدم الثاني/الثالث من كافيه غير آخر الكافيهات المرسلة إن توفرت بدائل؛ لا تكرار ضمن 10 أيام.
- اقتراح متساوٍ 40,000/4 ينتج 10,000 لكل كافيه فقط عندما يكون الجمهور المؤهل متساويًا وكاملًا.
- كافيه بلا حملة معتمدة لا يستهلك مستخدمين؛ العجز يعاد إلى جمهور متاح.
- dry-run يطابق المتوقع فعليًا مع الحجب بالـdaily/gap/cooldown/consent/audience/device.
- اختبار مثال 4 كافيهات ≤4 رسائل لكل مستخدم في 10 أيام؛ و20 كافيهًا ≤20 خلال 10 أيام نظريًا قبل بقية القيود.
- weights/caps/exclusion تغير الخطة ولا تكسر unique constraints.

### Nearby / compliance

- ضغط «أقرب فرع» فقط يبدأ إذن When In Use؛ لا prompt عند فتح التطبيق.
- رفض الإذن يترك عرض الفروع/الاختيار اليدوي فعالًا.
- API لا يستقبل أو يخزن إحداثيات مستخدم؛ `cafe_id` غير صالح يرفض.
- عرض خارج radius لا يظهر في التطبيق؛ اختبار لا يدعي أن الخادم تحقق من المسافة.
- Data Safety/privacy disclosures تتطابق مع سلوك app وSDKs قبل الإطلاق.

### Queue وعزل transactional

- queue تسويق منفصلة، pause/cancel/expiry وworker crash/retry/unknown/invalid token.
- لا N+1: bulk read للأجهزة والاستبعادات والتقارير؛ query count لا يتناسب خطيًا مع العملاء.
- concurrent reservations للمستخدم نفسه لا تكسر daily/gap/cafe limits.
- regressions إلزامية: limit reached لا يمنع order-ready؛ opt-out لا يمنع إشعارات الطلب؛ marketing gap/cooldown صفر لا يؤثر في الطلب؛ queue marketing failure لا يؤثر في transactional؛ pause campaign لا يوقف order jobs.

## 23. خطة التنفيذ المرحلية

| المرحلة | المدة/الهدف | المخرجات والاختبارات والقبول |
|---|---|---|
| 0 — تثبيت مصدر الحقيقة | **أسبوع واحد**. تدقيق محدود بزمن، لا يتحول إلى مرحلة مفتوحة. | قائمة مرجعية معتمدة لمعرف العميل والطلبات المكتملة والعروض وPK types؛ استعلامات قراءة موثقة؛ تثبيت إعدادات policy. إن لم تحسم مصادر الحقيقة، يسجل blocker صريح بدل توسيع التدقيق. |
| 1 — موافقة وpolicy push | backend preferences/history/settings، Flutter opt-in/opt-out، admin policy. | daily=4, gap افتراضي=4h وقابل للتعديل 1–24h، cafe cooldown 10d Cairo؛ اختبارات تزامن وعزل transactional. قبول Apple 4.5.4 و5.1.5: نص صريح/opt-out ورفض location لا يمنع التطبيق. |
| 2A — عروض قريبة داخل التطبيق (بعد 1، بالتوازي مع 2) | nearest cafe client-side، إعداد الإحداثيات/radius، endpoint in-app وchannel cooldown. مستقلة عن محرك الحملات وqueue. | Flutter إذن When In Use فقط بعد فعل المستخدم؛ يعمل التطبيق عند رفض الإذن؛ API لا يستقبل إحداثيات المستخدم؛ قبول Google Play current minimum-scope/Data Safety وإرشادات Apple 5.1.5؛ لا خلفية. |
| 2 — Campaign audience/cohort dry-run | إدارة الحملة/الجمهور وتقسيم disjoint وخطة recipients مع الأوزان والسقوف. | واجهات Admin وAPI وbulk SQL؛ لا إرسال فعلي قبل dry-run/approval؛ قبول group uniqueness والحسابات والـreason codes. |
| 3 — Queue والإرسال والتقارير الأساسية | Outbox route إلى marketing queue، reservation/status وFCM batch. | pause/retry/recovery، per-device attempts، اختبار FCM partial failure، transactional regression. معايير قبول queue isolation/quotas. |
| 4 — الولاء | تذكير milestone بعد توحيد completed orders. | SQL على الطلبات المكتملة count + last order؛ milestone key per customer+cafe+cycle؛ لا counter موازي. لا تبدأ قبل قرار eligibility. |
| 5 — تقارير موسعة مؤجلة | تفاصيل فتح/نقر وإسناد فقط إذا اعتمدها المنتج والخصوصية. | Event model وattribution window قرار منفصل؛ لا warehouse/service جديد قبل القياس. |

تبدأ المرحلة 2 بعد قبول المرحلة 1. المرحلة 2A تبدأ بعد المرحلة 1 وتعمل بالتوازي مع المرحلة 2، ولا تعتمد على محرك الحملات أو queue؛ يمكن تنفيذها مستقلة. تبدأ المراحل 3 وما بعدها بعد قبول تبعياتها ومراجعة migrations. هذه الخطة لا تنفذ أي مرحلة.

## 24. القرارات المتبقية

1. ما المصدر السلطوي للطلبات وعلاقة `customer_accounts` به؟ وما تعريف «مكتمل» للولاء؟
2. ما مصدر إحداثيات الكافيهات/الفروع ومن يراجعها؟ هل radius عام أم يمكن override لكل كافيه؟
3. ما قيمة cooldown in-app؟ **التوصية:** يخضع in-app لموافقة التسويق العامة ولكتم الكافيه، وتراجع هذه السياسة قانونيًا ضمن قانون 151/2020 قبل الإطلاق؛ يظل القرار النهائي مفتوحًا.
4. هل يُفعّل كتم كافيه محدد من العميل في أول إصدار؟
5. ما آلية التعامل مع حملة متغيرة بعد اعتماد cohort، ومدة صلاحية preview/plan؟
6. ما retention period التفصيلية للـrecipients وattempts/exposures، ومن يعتمدها قانونيًا؟
7. هل يعرض الأدمن عينة recipients بأسماء مقنّعة أم counts فقط؟
8. هل يحتاج الموقع الدقيق أم coarse يكفي؟ يحدد ذلك بعد فحص UX وtarget SDK وإرشادات Play السارية.
9. معايير ترتيب priority بين أكثر من حملة ولاء مستحقة في الوقت نفسه؟ الأولوية العامة المعتمدة هي الولاء ثم العروض المجدولة، لكن التعادل داخل النوع يحتاج تحديدًا.

## 25. المخاطر والجاهزية

| الخطر | التخفيف |
|---|---|
| تعارض daily cap مع 10-day cafe cooldown | dry-run يوضح المتوقع الحقيقي؛ لا يرفع limits تلقائيًا. |
| تداخل جماهير الكافيهات/خطط نوافذ اليوم | cohort unique per window؛ احتساب recipients النشطة والتعرضات الفعلية معًا لمنع تكرار الكافيه بين النوافذ؛ disjoint plan وجولات إعادة توزيع set-based. |
| تعارض حجز التسويق مع معاملات الطلب بسبب قفل صف العميل الأب | قفل `customer_marketing_state` المنفصل فقط؛ اختبار يثبت أن إنشاء الطلب وتحديثه لا ينتظران الحجز التسويقي. |
| عدم تطابق `runtime_records`/`orders`/customer IDs | Phase 0 بمدة أسبوع ومخرجات محددة. |
| app يحسب القرب والخادم لا يتحقق من المسافة | اعتباره discovery UI فقط؛ لا entitlement. قرار منفصل إن تطلب المنتج إثباتًا. |
| رفض إذن الموقع | مسارات app كاملة بدون location. |
| consent مقابل permission/token | موافقتان مستقلتان، وopt-out خادمي؛ token ليس موافقة. |
| FCM timeout/partial result | attempts per token، unknown state، reconciliation وعدم blind retry. |
| ضغط إرسال/DB | queue منفصلة low concurrency، batch/set-based، dry-run وstaging measurement. |
| بيانات شخصية/قانون محلي | retention مصادق عليه ومراجعة قانونية قبل الإطلاق. |

**الجاهزية:** التصميم جاهز لمراجعة هندسية وسياسات، والتنفيذ المرحلي يبدأ بعد مخرجات Phase 0 واعتماد opt-in/retention. الفاصل الافتراضي 4 ساعات إعداد runtime قابل للتعديل ولا يوقف البدء.  
**أول مرحلة:** أسبوع واحد لحسم مصادر الحقيقة ونطاق الPKs والسياسة، مع قائمة مخرجات محددة. لا تبدأ ميزات loyalty أو send قبلها. بعد Phase 1 تبدأ عروض القرب بالتوازي مع Phase 2 وباستقلال عن محرك الحملات والـqueue.

## مؤجل لاحقًا

- Geofence/location في الخلفية أو أي push location-triggered. لا إذن خلفي في النطاق الحالي؛ يمكن اقتراح ميزة اختيار كافيهات مفضلة مستقبلًا بعد مراجعة منفصلة وإفصاح/موافقة وسياسات المتاجر.
- جداول `allocation_run`, `cafe_daily_allocation`, `campaign_allocation`, وfairness credit أو hybrid debt.
- `marketing_type_policy` و`campaign_approval` كجداول مستقلة؛ إعدادات النسخة الأولى داخل policy وسجل campaign history لأن الأدمن وحده يعتمد.
- جداول منفصلة reservation/exposure؛ reservation حالة recipient، و`marketing_exposures` ledger وحيد بقناة.
- `engagement_event`, `order_attribution`, partitions، materialized views، analytics warehouse، وتصميم benchmark لمليون مستخدم.
- Loyalty قبل المرحلة 3؛ يبدأ كمرحلة 4 بعد إثبات مصدر الطلبات المكتملة.

## ملخص تعديل الوثيقة

### تغييرات هذه المراجعة

- **الأقسام 9 و10 و11 و12 و13 و14 و22 و25:** نقلت قفل الحجز إلى صف منفصل `customer_marketing_state` (TEXT FK، صف عند الحاجة، دون counters)، أضفت DDL وERD ومصفوفة استعماله ومخاطره. ذكرت `pg_advisory_xact_lock(hashtext(customer_id))` بديلًا، وفسرت اختيار الجدول لسهولة الفحص والوضوح. أضفت قبولًا يثبت أن إنشاء الطلب وتحديثه لا ينتظران الحجز التسويقي.
- **القسمان 8 و10 و12 و22:** عرّفت `cohort_window_id` نافذةً ثابتة لكل تاريخ Cairo ورقم نافذة، مستقلة عن `plan_version` ومشتركة بين الحملات؛ العدد runtime افتراضيًا 4 مع تقسيم اليوم إلى فترات متساوية و`planned_send_at` متدرج داخل حدود النافذة. أدخلت recipients النشطة من الخطة الحالية والخطط المعتمدة في حساب الدوران والتبريد، وأضفت اختبار عدم تكرار الكافيه عبر أربع نوافذ اليوم.
- **القسمان 10.4 و13:** أزلت فهرسي UNIQUE المكررين من SQL، وأوضحت أن قيود UNIQUE تنشئ الفهارس تلقائيًا؛ لم أضف فهارس مكررة أخرى.
- **الأقسام 5 و19 و22 و23 و25:** قدمت العروض القريبة إلى مرحلة 2A مباشرة بعد المرحلة 1 وبالتوازي مع المرحلة 2؛ أوضحت استقلالها عن محرك الحملات والـqueue، وأضفت شروط الإذن foreground، ومسار رفض الإذن، وعدم إرسال الإحداثيات للـAPI.
- **الأقسام 1 و4 و8 و12 و17 و22 و23 و24 و25:** جعلت gap الافتراضي 4 ساعات وقابلًا للتعديل عبر runtime ضمن 1–24؛ أزلت جعله blocker أو سؤال قرار إطلاق، وحدّثت الـCHECK المقترح إلى 1–24.
- **الأقسام 8 و10 و20 و22 و23:** أزلت صياغة FIDs بجانب حد FCM، ووضحت أن التحقق الدقيق من حد SDK المستخدم وقت التنفيذ غير مؤكد.
- **الأقسام 4 و5 و8 و24:** أبقيت قرار موافقة in-app مفتوحًا، وأضفت توصية صريحة بموافقة التسويق وكتم الكافيه ومراجعة قانون 151/2020؛ وثبتت أولوية الولاء عند التخطيط دون تجاوز القيود.

- استُبدل قسم 5.1 بالكامل من geofence/event خادمي إلى nearby in-app offer بإذن foreground عند فعل المستخدم وAPI لا يستقبل إلا `cafe_id`.
- استُبدل قسم 8 (التخصيص الهجين المعقد) بتقسيم متساوٍ disjoint ودوران deterministic عبر سجل التعرض، وأضيف dry-run السعة.
- دُمجت حالة الحجز في `campaign_recipients` والتعرض في `marketing_exposures(channel)`؛ حذفت جداول allocation الثلاثة وmarketing reservation المستقل.
- حذفت `rank_key bytea`، جداول `marketing_type_policy`, `campaign_approval`, `engagement_event`, و`order_attribution` من schema MVP؛ الأدمن الوحيد يسجل اعتماده في campaign history، والتحليلات التفاعلية مؤجلة.
- حذفت سيناريوهات 500k/1m من خطة الأساس إلى ملحق موجز، وحذفت partitions من MVP لتبسيط التكلفة.
- استبدلت قيم السياسات الافتراضية بحد 4/day، gap افتراضي 4h بنطاق runtime من 1–24h، cafe cooldown 10d، وAfrica/Cairo، مع إبقائها قابلة لتعديل الأدمن.
- نقلت Loyalty إلى المرحلة 4 (بعد الحملات/المرحلة 3) وربطته باستعلام completed orders وmilestone key، مشروطًا بإثبات source of truth.
- أضيفت معايير Apple/Google Data Safety، فصل OS permission عن marketing consent، كتم الكافيه، retention، ومراجعة قانونية لقانون 151/2020.
- وحّدت customer FK على `text` بعد فحص PKs الفعلية؛ أبقيت campaign IDs نصية بصيغة UUID string عند الحاجة للاتساق، ولم أضف UUID SQL مختلفًا.
- جعلت المرحلة 0 أسبوعًا بمخرجات محددة دون حسم قيمة gap، وقدمت عروض القرب إلى مرحلة 2A بعد المرحلة 1 وبالتوازي مع المرحلة 2.

## المصادر الرسمية التي تمت مراجعتها في 22 نوفمبر 2026

- [Apple App Review Guidelines](https://developer.apple.com/app-store/review/guidelines/) — 4.5.4 و5.1.5.
- [Google Play Minimum Scope: Foreground Location](https://support.google.com/googleplay/android-developer/answer/17033915).
- [Google Play Background Location](https://support.google.com/googleplay/android-developer/answer/9799150).
- [Google Play Data Safety](https://support.google.com/googleplay/android-developer/answer/10787469).
- [وزارة الاتصالات المصرية: الاستعداد لتطبيق قانون حماية البيانات الشخصية](https://mcit.gov.eg/en/Media_Center/Latest_News/News/121612).
- [Firebase Pricing](https://firebase.google.com/pricing).
- [Firebase Admin SDK: Send to multiple devices](https://firebase.google.com/docs/cloud-messaging/send/admin-sdk).
