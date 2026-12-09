import 'package:flutter/material.dart';

import '../core/theme/app_palette.dart';
import '../core/theme/app_theme.dart';

enum LegalDocumentType { privacy, terms }

class LegalDocumentScreen extends StatelessWidget {
  final LegalDocumentType type;
  final bool isArabic;

  const LegalDocumentScreen({
    super.key,
    required this.type,
    required this.isArabic,
  });

  @override
  Widget build(BuildContext context) {
    final isPrivacy = type == LegalDocumentType.privacy;
    final title = isPrivacy
        ? (isArabic ? 'سياسة الخصوصية' : 'Privacy Policy')
        : (isArabic ? 'شروط الاستخدام' : 'Terms of Service');

    final sections = isPrivacy
        ? (isArabic
            ? const [
                (
                  '1. البيانات التي نجمعها',
                  'نجمع اسمك ورقم هاتفك لتوثيق الحساب وإتمام الطلبات، بالإضافة إلى المناطق التي تختارها وإعدادات الإشعارات التسويقية.'
                ),
                (
                  '2. استخدام الموقع الجغرافي',
                  'يُستخدم إذن الموقع فقط أثناء فتح شاشة العروض القريبة لعرض الكافيهات المتاحة في منطقتك، ويمكنك دائماً التصفح واختيار منطقتك يدوياً بدون تفعيل الموقع.'
                ),
                (
                  '3. الإشعارات وموافقة التسويق',
                  'نرسل إشعارات حالة الطلبات الضرورية، أما العروض الترويجية فلا تُرسل إلا بموافقتك ويمكنك إيقافها في أي وقت من صفحة حسابي.'
                ),
                (
                  '4. حذف الحساب والبيانات',
                  'يمكنك حذف حسابك وبياناتك الشخصية نهائياً في أي وقت من صفحة «الملف الشخصي ← حذف الحساب نهائياً» وسيتم مسح بياناتك الشخصية وجلساتك فوراً.'
                ),
              ]
            : const [
                (
                  '1. Data We Collect',
                  'We collect your name and phone number to verify your account and fulfill orders, along with your preferred areas and marketing preferences.'
                ),
                (
                  '2. Location Usage',
                  'Location permission is used only when checking nearby café offers. You can browse cafés and pick your region manually without granting location permission.'
                ),
                (
                  '3. Notifications & Marketing Consent',
                  'Essential order status updates are sent for active orders. Promotional messages require explicit opt-in and can be disabled anytime in your Profile.'
                ),
                (
                  '4. Account & Data Deletion',
                  'You can permanently delete your account and personal information anytime from Profile → Delete Account.'
                ),
              ])
        : (isArabic
            ? const [
                (
                  '1. قبول الشروط',
                  'باستخدام تطبيق CupBack، فإنك توافق على هذه الشروط لتصفح المقاهي الشريكة وإرسال الطلبات والاستفادة من نقاط الولاء.'
                ),
                (
                  '2. الطلبات والأسعار',
                  'الأسعار والعروض المعروضة تخضع لتحديثات كل مقهى شريك وتوافر الأصناف وقت الطلب.'
                ),
                (
                  '3. برنامج الولاء والخصومات',
                  'تُحتسب أختام الولاء وأكواد الخصم وفق شروط كل عرض وكل مقهى ولا يمكن تحويلها لنقد.'
                ),
                (
                  '4. إنهاء الحساب',
                  'يحق لك حذف حسابك في أي وقت من داخل التطبيق، كما نحتفظ بحق تعليق الحسابات المسيئة.'
                ),
              ]
            : const [
                (
                  '1. Acceptance of Terms',
                  'By using CupBack, you agree to these terms when browsing partner cafés, placing orders, and redeeming loyalty rewards.'
                ),
                (
                  '2. Orders & Pricing',
                  'Menu prices and promotional offers are subject to each partner café’s availability at the time of order.'
                ),
                (
                  '3. Loyalty & Promo Codes',
                  'Loyalty stamps and promo codes follow each café’s active rules and carry no cash value.'
                ),
                (
                  '4. Account Termination',
                  'You may delete your account anytime inside the app. CupBack reserves the right to suspend abusive accounts.'
                ),
              ]);

    return Scaffold(
      backgroundColor: context.appPalette.background,
      appBar: AppBar(
        backgroundColor: Colors.transparent,
        elevation: 0,
        title: Text(
          title,
          style: TextStyle(
            fontWeight: FontWeight.w900,
            color: context.appPalette.textMain,
          ),
        ),
      ),
      body: ListView.separated(
        padding: const EdgeInsets.all(20),
        itemCount: sections.length,
        separatorBuilder: (_, __) => const SizedBox(height: 12),
        itemBuilder: (context, index) {
          final (heading, body) = sections[index];
          return Container(
            padding: const EdgeInsets.all(16),
            decoration: BoxDecoration(
              color: context.appPalette.surface,
              borderRadius: BorderRadius.circular(16),
              border: Border.all(color: context.appPalette.border),
            ),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  heading,
                  style: TextStyle(
                    fontSize: 14,
                    fontWeight: FontWeight.w900,
                    color: context.appPalette.textMain,
                  ),
                ),
                const SizedBox(height: 6),
                Text(
                  body,
                  style: TextStyle(
                    fontSize: 13,
                    height: 1.6,
                    color: context.appPalette.textMuted,
                  ),
                ),
              ],
            ),
          );
        },
      ),
    );
  }
}
