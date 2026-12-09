/**
 * Static bilingual (AR/EN) public HTML pages required for Apple App Store
 * and Google Play Console review (Privacy Policy, Terms, and Account Deletion).
 * Zero database reads, immutable in-memory strings with Cache-Control headers.
 */

function renderShell({ title, titleEn, bodyHtml }) {
  return `<!doctype html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${title} | CupBack — ${titleEn}</title>
  <style>
    :root { --bg: #faf7f2; --card: #ffffff; --text: #22160f; --muted: #6e5c4f; --brand: #0b5d42; --border: #ebe2d6; }
    * { box-sizing: border-box; }
    body { margin: 0; font-family: system-ui, -apple-system, 'Segoe UI', Roboto, Arial, sans-serif; background: var(--bg); color: var(--text); line-height: 1.7; padding: 24px 16px 48px; }
    .container { max-width: 860px; margin: 0 auto; background: var(--card); border: 1px solid var(--border); border-radius: 20px; padding: 28px; box-shadow: 0 8px 24px rgba(34, 22, 15, 0.05); }
    header { border-bottom: 1px solid var(--border); padding-bottom: 16px; margin-bottom: 24px; display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 12px; }
    .brand { font-size: 22px; font-weight: 900; color: var(--brand); text-decoration: none; }
    nav { display: flex; gap: 14px; flex-wrap: wrap; font-size: 14px; font-weight: 700; }
    nav a { color: var(--brand); text-decoration: none; }
    nav a:hover { text-decoration: underline; }
    h1 { margin: 0 0 6px; font-size: 26px; }
    h2 { font-size: 18px; margin-top: 24px; color: var(--brand); }
    p, li { color: var(--text); font-size: 15px; }
    .muted { color: var(--muted); font-size: 13px; }
    .en-block { direction: ltr; text-align: left; margin-top: 32px; padding-top: 24px; border-top: 2px dashed var(--border); }
    .box { background: #f4f9f6; border: 1px solid #cce3d6; border-radius: 12px; padding: 14px 18px; margin: 16px 0; }
  </style>
</head>
<body>
  <main class="container">
    <header>
      <span class="brand">☕ CupBack</span>
      <nav>
        <a href="/privacy-policy">سياسة الخصوصية / Privacy</a>
        <a href="/terms">الشروط / Terms</a>
        <a href="/account-deletion">حذف الحساب / Account Deletion</a>
      </nav>
    </header>
    ${bodyHtml}
    <p class="muted" style="margin-top:32px;">CupBack App &amp; Partner Platform</p>
  </main>
</body>
</html>`;
}

export const PRIVACY_POLICY_HTML = renderShell({
  title: 'سياسة الخصوصية',
  titleEn: 'Privacy Policy',
  bodyHtml: `
    <h1>سياسة الخصوصية — CupBack</h1>
    <p class="muted">آخر تحديث: ديسمبر 2026</p>
    <h2>1. البيانات التي نجمعها</h2>
    <p>نجمع اسمك ورقم هاتفك لتوثيق الحساب وإتمام الطلبات وحساب أختام برنامج الولاء، بالإضافة إلى المناطق المفضلة وتوكن الإشعارات وإعدادات الإشعارات التسويقية التي تختارها.</p>
    <h2>2. استخدام الموقع الجغرافي</h2>
    <p>يُستخدم إذن الموقع الجغرافي فقط أثناء استخدام التطبيق (When In Use) عند الضغط على ميزة العروض القريبة لحساب أقرب المقاهي الشريكة على جهازك. يمكنك دائماً تصفح المقاهي واختيار منطقتك يدوياً بدون تفعيل إذن الموقع.</p>
    <h2>3. الإشعارات وموافقة التسويق</h2>
    <p>نرسل إشعارات حالة الطلبات وتنبيهات مكافآت الولاء الأساسية، أما العروض الترويجية والتسويقية فلا تُرسل إلا بموافقتك الصريحة ويمكنك إيقافها في أي وقت من صفحة «حسابي» داخل التطبيق.</p>
    <h2>4. مشاركة البيانات والأمان</h2>
    <p>تُستخدم بيانات الطلب مع المقهى الشريك المختار فقط لتنفيذ طلبك، ولا نقوم ببيع بياناتك الشخصية لأي طرف ثالث.</p>
    <h2>5. حذف الحساب والبيانات</h2>
    <p>يمكنك حذف حسابك وبياناتك الشخصية نهائياً في أي وقت من داخل التطبيق: <strong>حسابي ← حذف الحساب نهائياً</strong>، أو عبر <a href="/account-deletion">صفحة إرشادات حذف الحساب</a>.</p>

    <section class="en-block">
      <h1>Privacy Policy — CupBack</h1>
      <p class="muted">Last updated: December 2026</p>
      <h2>1. Data We Collect</h2>
      <p>We collect your name and phone number to verify your account, process café pickup orders, and track loyalty stamps, along with your preferred areas, push device token, and notification preferences.</p>
      <h2>2. Location Usage</h2>
      <p>Location permission is requested only while using the app (When In Use) when you tap the nearby offer discovery feature to compute nearest partner cafés. You can always browse cafés and select areas manually without granting location access.</p>
      <h2>3. Notifications &amp; Marketing Consent</h2>
      <p>We send essential order status updates and loyalty reward notifications. Promotional messages are sent only with your explicit opt-in consent and can be disabled anytime in your Profile.</p>
      <h2>4. Data Sharing &amp; Security</h2>
      <p>Order details are shared solely with the partner café fulfilling your order. We never sell your personal data to third parties.</p>
      <h2>5. Account &amp; Data Deletion</h2>
      <p>You can permanently delete your account and personal data anytime directly inside the app under <strong>Profile → Delete Account</strong>, or follow our <a href="/account-deletion">Account Deletion guide</a>.</p>
    </section>
  `,
});

export const TERMS_OF_SERVICE_HTML = renderShell({
  title: 'شروط الاستخدام',
  titleEn: 'Terms of Service',
  bodyHtml: `
    <h1>شروط الاستخدام — CupBack</h1>
    <p class="muted">آخر تحديث: ديسمبر 2026</p>
    <h2>1. قبول الشروط</h2>
    <p>باستخدام تطبيق CupBack، فإنك توافق على هذه الشروط لتصفح المقاهي الشريكة وإرسال الطلبات والاستفادة من نقاط وأختام الولاء.</p>
    <h2>2. الطلبات والأسعار</h2>
    <p>الأسعار والعروض المعروضة تخضع لتحديثات كل مقهى شريك وتوافر الأصناف وقت تأكيد الطلب.</p>
    <h2>3. برنامج الولاء والخصومات</h2>
    <p>تُحتسب أختام الولاء والمكافآت وأكواد الخصم وفق شروط كل عرض وبرنامج معتمد داخل كل مقهى، ولا يمكن استبدالها بمقابل نقدي، وتُصفّر أختام الدورة فور استخدام المكافأة لتبدأ دورة جديدة.</p>
    <h2>4. إنهاء الحساب</h2>
    <p>يحق لك حذف حسابك في أي وقت من داخل التطبيق، كما تحتفظ المنصة بحق تعليق الحسابات المخالفة.</p>

    <section class="en-block">
      <h1>Terms of Service — CupBack</h1>
      <p class="muted">Last updated: December 2026</p>
      <h2>1. Acceptance of Terms</h2>
      <p>By using CupBack, you agree to these terms when browsing partner cafés, placing pickup orders, and redeeming loyalty rewards.</p>
      <h2>2. Orders &amp; Pricing</h2>
      <p>Menu pricing and offers are managed by each partner café and depend on item availability at checkout.</p>
      <h2>3. Loyalty &amp; Promo Codes</h2>
      <p>Loyalty stamps and promo codes follow each café's active program rules, hold no cash value, and reset the redeemed stamp cycle upon reward redemption.</p>
      <h2>4. Account Termination</h2>
      <p>You may delete your account anytime from inside the app. We reserve the right to suspend abusive accounts.</p>
    </section>
  `,
});

export const ACCOUNT_DELETION_HTML = renderShell({
  title: 'حذف الحساب والبيانات',
  titleEn: 'Account & Data Deletion',
  bodyHtml: `
    <h1>حذف الحساب والبيانات — CupBack</h1>
    <div class="box">
      <strong>الحذف الفوري المباشر من داخل التطبيق:</strong>
      <ol>
        <li>افتح تطبيق <strong>CupBack</strong> وسجّل الدخول برقم هاتفك.</li>
        <li>انتقل إلى تبويب <strong>حسابي (Profile)</strong>.</li>
        <li>اختر <strong>حذف الحساب نهائياً</strong> وقم بتأكيد الطلب.</li>
      </ol>
    </div>
    <h2>البيانات التي يتم حذفها فورياً</h2>
    <ul>
      <li>بيانات الحساب الشخصية (الاسم ورقم الهاتف) وجلسات الدخول النشطة.</li>
      <li>توكنات الإشعارات المسجلة (FCM Tokens) والمناطق المفضلة وإعدادات التسويق.</li>
      <li>سجلات بطاقات العملاء والمقاهي المفضلة المرتبطة بالحساب.</li>
    </ul>
    <p>قد نحتفظ فقط بسجلات الفواتير والعمليات المالية المجمعة اللازمة للمراجعة المحاسبية والقانونية بدون ربطها بهويتك الشخصية أو استخدامها للتواصل معك.</p>

    <section class="en-block">
      <h1>Account &amp; Data Deletion — CupBack</h1>
      <div class="box">
        <strong>Instant In-App Account Deletion:</strong>
        <ol>
          <li>Open the <strong>CupBack</strong> mobile app and sign in with your phone number.</li>
          <li>Navigate to the <strong>Profile</strong> tab.</li>
          <li>Tap <strong>Delete Account Permanently</strong> and confirm.</li>
        </ol>
      </div>
      <h2>Data Deleted Immediately</h2>
      <ul>
        <li>Your profile details (name, phone number) and all active authentication sessions.</li>
        <li>Registered push notification tokens (FCM tokens), preferred areas, and marketing preferences.</li>
        <li>Customer profile links and favorite cafés tied to your account.</li>
      </ul>
      <p>Aggregated financial transaction logs required for legal/accounting compliance may be retained without personal identification or further processing.</p>
    </section>
  `,
});

export function getPublicLegalPage(pathname) {
  const clean = String(pathname || '').replace(/\/+$/, '');
  if (clean === '/privacy-policy' || clean === '/api/public/privacy-policy') {
    return PRIVACY_POLICY_HTML;
  }
  if (clean === '/terms' || clean === '/api/public/terms') {
    return TERMS_OF_SERVICE_HTML;
  }
  if (clean === '/account-deletion' || clean === '/api/public/account-deletion') {
    return ACCOUNT_DELETION_HTML;
  }
  return null;
}
