import 'package:flutter/material.dart';
import 'package:flutter/foundation.dart';

import '../../core/theme/app_colors.dart';
import '../../core/theme/app_palette.dart';
import '../../core/state/app_state.dart';
import '../../core/widgets/customer_otp_verification_sheet.dart';
import '../../core/widgets/responsive_layout.dart';
import '../legal_document_screen.dart';

const cupBackDebugCustomerName = 'Local Test Customer';
const cupBackDebugCustomerPhone = '01098765432';

class OnboardingScreen extends StatefulWidget {
  const OnboardingScreen({super.key});

  @override
  State<OnboardingScreen> createState() => _OnboardingScreenState();
}

class _OnboardingScreenState extends State<OnboardingScreen> {
  final _formKey = GlobalKey<FormState>();
  final _nameController = TextEditingController();
  final _phoneController = TextEditingController();
  final _passwordController = TextEditingController();
  bool _ownerMode = false;
  bool _ownerLoginBusy = false;
  bool _customerOtpRequestBusy = false;

  @override
  void initState() {
    super.initState();
    if (kDebugMode) {
      _nameController.text = cupBackDebugCustomerName;
      _phoneController.text = cupBackDebugCustomerPhone;
    }
  }

  @override
  void dispose() {
    _nameController.dispose();
    _phoneController.dispose();
    _passwordController.dispose();
    super.dispose();
  }

  Future<void> _handleSubmit(AppState appState) async {
    if (!_formKey.currentState!.validate()) {
      return;
    }

    final name = _nameController.text.trim();
    final phone = _phoneController.text.trim();
    if (_ownerMode) {
      setState(() => _ownerLoginBusy = true);
      final result = await appState.loginAsCafeOwner(
        phone: phone,
        password: _passwordController.text,
      );
      if (!mounted) return;
      setState(() => _ownerLoginBusy = false);
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(result.infoMessage ?? result.errorMessage ?? ''),
          backgroundColor: result.success
              ? context.appPalette.primary
              : AppColors.error,
        ),
      );
      return;
    }

    setState(() => _customerOtpRequestBusy = true);
    final result = await appState.requestCustomerOtp(name: name, phone: phone);
    if (!mounted) return;
    setState(() => _customerOtpRequestBusy = false);
    if (!result.success || result.challengeId == null) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(result.errorMessage ?? ''),
          backgroundColor: AppColors.error,
        ),
      );
      return;
    }
    await _showVerificationModal(appState, name, phone, result);
  }

  Future<void> _showVerificationModal(
    AppState appState,
    String name,
    String phone,
    AuthResult initialRequest,
  ) async {
    final result = await showCustomerOtpVerificationSheet(
      context: context,
      isArabic: appState.strings.isArabic,
      phone: phone,
      initialRequest: initialRequest,
      onVerify: (challengeId, code) => appState.verifyCustomerOtp(
        name: name,
        phone: phone,
        challengeId: challengeId,
        code: code,
      ),
      onResend: () => appState.requestCustomerOtp(name: name, phone: phone),
    );
    if (result?.infoMessage != null && mounted) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(result!.infoMessage!),
          backgroundColor: context.appPalette.primary,
          duration: const Duration(seconds: 2),
        ),
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    final appState = AppStateScope.of(context);
    final strings = appState.strings;
    final isArabic = strings.isArabic;

    return Scaffold(
      backgroundColor: context.appPalette.background,
      appBar: AppBar(
        backgroundColor: Colors.transparent,
        elevation: 0,
        title: Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            Container(
              padding: const EdgeInsets.all(7),
              decoration: BoxDecoration(
                color: context.appPalette.primary,
                borderRadius: BorderRadius.circular(10),
              ),
              child: Icon(
                Icons.coffee,
                color: context.appPalette.onPrimary,
                size: 20,
              ),
            ),
            const SizedBox(width: 8),
            Text(
              'CupBack',
              style: TextStyle(
                fontWeight: FontWeight.w900,
                fontSize: 20,
                color: context.appPalette.primary,
                letterSpacing: 0.5,
              ),
            ),
          ],
        ),
        actions: [
          Padding(
            padding: const EdgeInsetsDirectional.only(end: 16),
            child: ActionChip(
              avatar: Icon(
                Icons.language,
                size: 16,
                color: context.appPalette.primary,
              ),
              label: Text(
                isArabic ? 'English' : 'عربي',
                style: TextStyle(
                  fontWeight: FontWeight.bold,
                  fontSize: 13,
                  color: context.appPalette.primary,
                ),
              ),
              backgroundColor: context.appPalette.border.withValues(alpha: 0.4),
              shape: RoundedRectangleBorder(
                borderRadius: BorderRadius.circular(20),
                side: BorderSide(
                  color: context.appPalette.border.withValues(alpha: 0.6),
                ),
              ),
              onPressed: () {
                appState.toggleLanguage();
              },
            ),
          ),
        ],
      ),
      body: SafeArea(
        child: ResponsiveLayout.centeredBody(
          maxWidth: 520,
          child: SingleChildScrollView(
            padding: const EdgeInsets.symmetric(horizontal: 24, vertical: 16),
            child: Form(
              key: _formKey,
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  // Brand Logo & Welcome Section
                  Center(
                    child: Column(
                      children: [
                        Container(
                          width: 84,
                          height: 84,
                          decoration: BoxDecoration(
                            color: context.appPalette.surfaceAlt,
                            borderRadius: BorderRadius.circular(24),
                            boxShadow: [
                              BoxShadow(
                                color: context.appPalette.primary.withValues(
                                  alpha: 0.12,
                                ),
                                blurRadius: 18,
                                offset: const Offset(0, 6),
                              ),
                            ],
                          ),
                          child: ClipRRect(
                            borderRadius: BorderRadius.circular(24),
                            child: Image.asset(
                              'assets/images/cupback_logo.png',
                              fit: BoxFit.cover,
                              errorBuilder: (context, error, stackTrace) =>
                                  Icon(
                                    Icons.local_cafe_rounded,
                                    size: 44,
                                    color: context.appPalette.secondary,
                                  ),
                            ),
                          ),
                        ),
                        const SizedBox(height: 16),
                        Text(
                          strings.welcomeTitle,
                          style: TextStyle(
                            fontSize: 24,
                            fontWeight: FontWeight.w900,
                            color: context.appPalette.primary,
                          ),
                          textAlign: TextAlign.center,
                        ),
                        const SizedBox(height: 6),
                        Text(
                          strings.loginSubtitle,
                          style: TextStyle(
                            fontSize: 13,
                            color: context.appPalette.primary.withValues(
                              alpha: 0.75,
                            ),
                          ),
                          textAlign: TextAlign.center,
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(height: 28),

                  // Login Form Card
                  Container(
                    padding: const EdgeInsets.all(22),
                    decoration: BoxDecoration(
                      color: context.appPalette.surfaceAlt,
                      borderRadius: BorderRadius.circular(22),
                      border: Border.all(
                        color: context.appPalette.border.withValues(alpha: 0.5),
                      ),
                      boxShadow: [
                        BoxShadow(
                          color: context.appPalette.primary.withValues(
                            alpha: 0.05,
                          ),
                          blurRadius: 16,
                          offset: const Offset(0, 4),
                        ),
                      ],
                    ),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Row(
                          children: [
                            Icon(
                              Icons.login_rounded,
                              size: 20,
                              color: context.appPalette.secondary,
                            ),
                            const SizedBox(width: 8),
                            Text(
                              strings.loginTitle,
                              style: TextStyle(
                                fontSize: 16,
                                fontWeight: FontWeight.bold,
                                color: context.appPalette.primary,
                              ),
                            ),
                          ],
                        ),
                        Divider(height: 24, color: context.appPalette.border),
                        if (appState.customerAuthRestoreError != null) ...[
                          Text(
                            appState.customerAuthRestoreError!,
                            style: const TextStyle(
                              color: AppColors.error,
                              fontSize: 12,
                              fontWeight: FontWeight.bold,
                            ),
                          ),
                          const SizedBox(height: 12),
                        ],

                        // Name Field
                        if (!_ownerMode)
                          _buildTextField(
                            controller: _nameController,
                            label: strings.nameLabel,
                            hint: strings.nameHint,
                            icon: Icons.person_outline_rounded,
                            validator: (value) {
                              if (value == null || value.trim().isEmpty) {
                                return strings.validationNameRequired;
                              }
                              return null;
                            },
                          ),
                        if (!_ownerMode) const SizedBox(height: 18),

                        // Phone Field
                        _buildTextField(
                          controller: _phoneController,
                          label: strings.phoneLabel,
                          hint: strings.phoneHint,
                          icon: Icons.phone_android_rounded,
                          keyboardType: TextInputType.phone,
                          validator: (value) {
                            if (value == null || value.trim().isEmpty) {
                              return strings.validationPhoneRequired;
                            }
                            final digits = value.replaceAll(RegExp(r'\D'), '');
                            if (digits.length < 9) {
                              return strings.validationPhoneInvalid;
                            }
                            return null;
                          },
                        ),
                        if (_ownerMode) ...[
                          const SizedBox(height: 18),
                          TextFormField(
                            controller: _passwordController,
                            obscureText: true,
                            autofillHints: const [AutofillHints.password],
                            decoration: InputDecoration(
                              labelText: isArabic
                                  ? 'كلمة مرور حساب الكافيه'
                                  : 'Cafe account password',
                              prefixIcon: const Icon(Icons.lock_outline),
                              border: OutlineInputBorder(
                                borderRadius: BorderRadius.circular(14),
                              ),
                            ),
                            validator: (value) =>
                                _ownerMode && (value == null || value.isEmpty)
                                ? (isArabic
                                      ? 'أدخل كلمة المرور.'
                                      : 'Enter your password.')
                                : null,
                          ),
                        ],
                        const SizedBox(height: 26),

                        // Submit Button
                        SizedBox(
                          width: double.infinity,
                          height: 52,
                          child: ElevatedButton(
                            onPressed:
                                _ownerLoginBusy || _customerOtpRequestBusy
                                ? null
                                : () => _handleSubmit(appState),
                            style: ElevatedButton.styleFrom(
                              backgroundColor: context.appPalette.primary,
                              foregroundColor: context.appPalette.onPrimary,
                              elevation: 2,
                              shape: RoundedRectangleBorder(
                                borderRadius: BorderRadius.circular(16),
                              ),
                            ),
                            child: Row(
                              mainAxisAlignment: MainAxisAlignment.center,
                              children: [
                                if (_ownerLoginBusy || _customerOtpRequestBusy)
                                  SizedBox(
                                    width: 17,
                                    height: 17,
                                    child: CircularProgressIndicator(
                                      strokeWidth: 2,
                                      color: context.appPalette.onPrimary,
                                    ),
                                  )
                                else
                                  Text(
                                    _ownerMode
                                        ? (isArabic
                                              ? 'دخول لوحة الكافيه'
                                              : 'Open cafe dashboard')
                                        : strings.loginButton,
                                    style: TextStyle(
                                      fontSize: 15,
                                      fontWeight: FontWeight.bold,
                                      color: context.appPalette.onPrimary,
                                    ),
                                  ),
                                const SizedBox(width: 8),
                                Icon(
                                  Icons.arrow_forward_rounded,
                                  size: 18,
                                  color: context.appPalette.onPrimary,
                                ),
                              ],
                            ),
                          ),
                        ),
                        const SizedBox(height: 12),
                        SizedBox(
                          width: double.infinity,
                          height: 46,
                          child: OutlinedButton.icon(
                            onPressed: () => appState.enterGuestMode(),
                            icon: const Icon(Icons.explore_outlined, size: 18),
                            label: Text(
                              isArabic
                                  ? 'تصفح الكافيهات والعروض كزائر'
                                  : 'Browse cafés & offers as guest',
                              style: const TextStyle(
                                fontSize: 13.5,
                                fontWeight: FontWeight.w700,
                              ),
                            ),
                            style: OutlinedButton.styleFrom(
                              foregroundColor: context.appPalette.primary,
                              side: BorderSide(color: context.appPalette.border),
                              shape: RoundedRectangleBorder(
                                borderRadius: BorderRadius.circular(14),
                              ),
                            ),
                          ),
                        ),
                        const SizedBox(height: 14),
                        Wrap(
                          alignment: WrapAlignment.center,
                          crossAxisAlignment: WrapCrossAlignment.center,
                          spacing: 4,
                          children: [
                            Text(
                              isArabic
                                  ? 'بالمتابعة فإنك توافق على'
                                  : 'By continuing you agree to our',
                              style: TextStyle(
                                fontSize: 11.5,
                                color: context.appPalette.textMuted,
                              ),
                            ),
                            InkWell(
                              onTap: () => Navigator.push(
                                context,
                                MaterialPageRoute(
                                  builder: (_) => LegalDocumentScreen(
                                    type: LegalDocumentType.privacy,
                                    isArabic: isArabic,
                                  ),
                                ),
                              ),
                              child: Text(
                                isArabic ? 'سياسة الخصوصية' : 'Privacy Policy',
                                style: TextStyle(
                                  fontSize: 11.5,
                                  fontWeight: FontWeight.w800,
                                  color: context.appPalette.secondary,
                                  decoration: TextDecoration.underline,
                                ),
                              ),
                            ),
                            Text(
                              isArabic ? 'و' : 'and',
                              style: TextStyle(
                                fontSize: 11.5,
                                color: context.appPalette.textMuted,
                              ),
                            ),
                            InkWell(
                              onTap: () => Navigator.push(
                                context,
                                MaterialPageRoute(
                                  builder: (_) => LegalDocumentScreen(
                                    type: LegalDocumentType.terms,
                                    isArabic: isArabic,
                                  ),
                                ),
                              ),
                              child: Text(
                                isArabic ? 'شروط الاستخدام' : 'Terms of Service',
                                style: TextStyle(
                                  fontSize: 11.5,
                                  fontWeight: FontWeight.w800,
                                  color: context.appPalette.secondary,
                                  decoration: TextDecoration.underline,
                                ),
                              ),
                            ),
                          ],
                        ),
                      ],
                    ),
                  ),
                  const SizedBox(height: 14),
                  Center(
                    child: TextButton.icon(
                      onPressed: () =>
                          setState(() => _ownerMode = !_ownerMode),
                      icon: Icon(
                        _ownerMode
                            ? Icons.person_outline
                            : Icons.storefront_outlined,
                        size: 16,
                      ),
                      label: Text(
                        _ownerMode
                            ? (isArabic
                                  ? 'العودة لتسجيل دخول العميل'
                                  : 'Back to customer login')
                            : (isArabic
                                  ? 'بوابة الشركاء (أصحاب الكافيهات)'
                                  : 'Partner Portal (Cafe Owners)'),
                        style: const TextStyle(fontSize: 12),
                      ),
                    ),
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }

  Widget _buildTextField({
    required TextEditingController controller,
    required String label,
    required String hint,
    required IconData icon,
    TextInputType keyboardType = TextInputType.text,
    String? Function(String?)? validator,
  }) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          label,
          style: TextStyle(
            fontSize: 13,
            fontWeight: FontWeight.bold,
            color: context.appPalette.primary,
          ),
        ),
        const SizedBox(height: 8),
        TextFormField(
          controller: controller,
          keyboardType: keyboardType,
          style: TextStyle(
            fontSize: 14,
            fontWeight: FontWeight.w600,
            color: context.appPalette.primary,
          ),
          decoration: InputDecoration(
            hintText: hint,
            hintStyle: TextStyle(
              fontSize: 13,
              color: context.appPalette.primary.withValues(alpha: 0.4),
            ),
            prefixIcon: Icon(
              icon,
              size: 20,
              color: context.appPalette.secondary,
            ),
            filled: true,
            fillColor: context.appPalette.background,
            contentPadding: const EdgeInsets.symmetric(
              horizontal: 16,
              vertical: 14,
            ),
            border: OutlineInputBorder(
              borderRadius: BorderRadius.circular(14),
              borderSide: BorderSide(
                color: context.appPalette.border.withValues(alpha: 0.8),
              ),
            ),
            enabledBorder: OutlineInputBorder(
              borderRadius: BorderRadius.circular(14),
              borderSide: BorderSide(
                color: context.appPalette.border.withValues(alpha: 0.8),
              ),
            ),
            focusedBorder: OutlineInputBorder(
              borderRadius: BorderRadius.circular(14),
              borderSide: BorderSide(
                color: context.appPalette.secondary,
                width: 1.5,
              ),
            ),
            errorBorder: OutlineInputBorder(
              borderRadius: BorderRadius.circular(14),
              borderSide: const BorderSide(color: AppColors.error),
            ),
            focusedErrorBorder: OutlineInputBorder(
              borderRadius: BorderRadius.circular(14),
              borderSide: const BorderSide(color: AppColors.error, width: 1.5),
            ),
          ),
          validator: validator,
        ),
      ],
    );
  }
}
