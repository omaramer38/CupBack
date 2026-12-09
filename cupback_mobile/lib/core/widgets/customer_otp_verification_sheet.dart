import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../state/app_state.dart';
import '../theme/app_colors.dart';
import '../theme/app_palette.dart';
import 'pressable_scale.dart';

Future<AuthResult?> showCustomerOtpVerificationSheet({
  required BuildContext context,
  required bool isArabic,
  required String phone,
  required AuthResult initialRequest,
  required Future<AuthResult> Function(String challengeId, String code)
  onVerify,
  required Future<AuthResult> Function() onResend,
}) {
  return showModalBottomSheet<AuthResult>(
    context: context,
    isScrollControlled: true,
    backgroundColor: Colors.transparent,
    builder: (_) => CustomerOtpVerificationSheet(
      isArabic: isArabic,
      phone: phone,
      initialRequest: initialRequest,
      onVerify: onVerify,
      onResend: onResend,
    ),
  );
}

class CustomerOtpVerificationSheet extends StatefulWidget {
  const CustomerOtpVerificationSheet({
    super.key,
    required this.isArabic,
    required this.phone,
    required this.initialRequest,
    required this.onVerify,
    required this.onResend,
  });

  final bool isArabic;
  final String phone;
  final AuthResult initialRequest;
  final Future<AuthResult> Function(String challengeId, String code) onVerify;
  final Future<AuthResult> Function() onResend;

  @override
  State<CustomerOtpVerificationSheet> createState() =>
      _CustomerOtpVerificationSheetState();
}

class _CustomerOtpVerificationSheetState
    extends State<CustomerOtpVerificationSheet> {
  final _codeController = TextEditingController();
  Timer? _countdown;
  late String _challengeId;
  String? _developmentCode;
  String? _errorText;
  late int _secondsRemaining;
  late int _resendRemaining;
  bool _busy = false;

  @override
  void initState() {
    super.initState();
    _challengeId = widget.initialRequest.challengeId ?? '';
    _developmentCode = widget.initialRequest.developmentCode;
    _secondsRemaining = widget.initialRequest.expiresInSeconds ?? 300;
    _resendRemaining = widget.initialRequest.resendAfterSeconds ?? 60;
    _countdown = Timer.periodic(const Duration(seconds: 1), (_) {
      if (!mounted) return;
      setState(() {
        if (_secondsRemaining > 0) _secondsRemaining -= 1;
        if (_resendRemaining > 0) _resendRemaining -= 1;
      });
    });
  }

  @override
  void dispose() {
    _countdown?.cancel();
    _codeController.dispose();
    super.dispose();
  }

  String _formatCountdown(int seconds) {
    final minutes = (seconds ~/ 60).toString().padLeft(2, '0');
    final remainder = (seconds % 60).toString().padLeft(2, '0');
    return '$minutes:$remainder';
  }

  Future<void> _resend() async {
    setState(() {
      _busy = true;
      _errorText = null;
    });
    final result = await widget.onResend();
    if (!mounted) return;
    setState(() {
      _busy = false;
      if (result.success && result.challengeId != null) {
        _challengeId = result.challengeId!;
        _developmentCode = result.developmentCode;
        _secondsRemaining = result.expiresInSeconds ?? 300;
        _resendRemaining = result.resendAfterSeconds ?? 60;
        _codeController.clear();
      } else {
        _errorText = result.errorMessage;
      }
    });
  }

  Future<void> _verify() async {
    final code = _codeController.text.trim();
    if (!RegExp(r'^\d{6}$').hasMatch(code)) {
      setState(() {
        _errorText = widget.isArabic
            ? 'أدخل رمز التحقق المكوّن من 6 أرقام.'
            : 'Enter the six-digit verification code.';
      });
      return;
    }

    setState(() {
      _busy = true;
      _errorText = null;
    });
    final result = await widget.onVerify(_challengeId, code);
    if (!mounted) return;
    if (!result.success) {
      setState(() {
        _busy = false;
        _errorText = result.errorMessage;
      });
      return;
    }
    Navigator.of(context).pop(result);
  }

  @override
  Widget build(BuildContext context) {
    final isArabic = widget.isArabic;
    return Padding(
      padding: EdgeInsets.only(
        bottom: MediaQuery.of(context).viewInsets.bottom,
      ),
      child: Container(
        decoration: BoxDecoration(
          color: context.appPalette.surface,
          borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
        ),
        padding: const EdgeInsets.fromLTRB(22, 16, 22, 28),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Center(
              child: Container(
                width: 40,
                height: 4,
                decoration: BoxDecoration(
                  color: context.appPalette.border,
                  borderRadius: BorderRadius.circular(4),
                ),
              ),
            ),
            const SizedBox(height: 18),
            Row(
              children: [
                Container(
                  padding: const EdgeInsets.all(10),
                  decoration: BoxDecoration(
                    color: context.appPalette.secondary.withValues(alpha: 0.15),
                    shape: BoxShape.circle,
                  ),
                  child: Icon(
                    Icons.mark_email_read_outlined,
                    color: context.appPalette.secondary,
                    size: 22,
                  ),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        isArabic
                            ? 'رمز التحقق عبر SMS'
                            : 'SMS verification code',
                        style: TextStyle(
                          fontSize: 16.5,
                          fontWeight: FontWeight.w900,
                          color: context.appPalette.textMain,
                        ),
                      ),
                      const SizedBox(height: 2),
                      Text(
                        isArabic
                            ? 'أدخل الرمز الذي أُرسل إلى ${widget.phone}'
                            : 'Enter the code sent to ${widget.phone}',
                        style: TextStyle(
                          fontSize: 11.5,
                          color: context.appPalette.textMuted,
                        ),
                      ),
                    ],
                  ),
                ),
              ],
            ),
            const SizedBox(height: 20),
            TextField(
              controller: _codeController,
              keyboardType: TextInputType.number,
              inputFormatters: [FilteringTextInputFormatter.digitsOnly],
              textAlign: TextAlign.center,
              maxLength: 6,
              style: TextStyle(
                fontSize: 24,
                fontWeight: FontWeight.w900,
                letterSpacing: 10,
                color: context.appPalette.textMain,
              ),
              decoration: InputDecoration(
                counterText: '',
                hintText: '• • • • • •',
                hintStyle: TextStyle(
                  letterSpacing: 10,
                  color: context.appPalette.textMuted,
                ),
                filled: true,
                fillColor: context.appPalette.surfaceAlt,
                border: OutlineInputBorder(
                  borderRadius: BorderRadius.circular(16),
                  borderSide: BorderSide(color: context.appPalette.border),
                ),
                enabledBorder: OutlineInputBorder(
                  borderRadius: BorderRadius.circular(16),
                  borderSide: BorderSide(
                    color: _errorText == null
                        ? context.appPalette.border
                        : AppColors.error,
                  ),
                ),
              ),
            ),
            if (_errorText != null) ...[
              const SizedBox(height: 6),
              Text(
                _errorText!,
                style: const TextStyle(
                  color: AppColors.error,
                  fontSize: 11.5,
                  fontWeight: FontWeight.bold,
                ),
              ),
            ],
            if (_developmentCode != null) ...[
              const SizedBox(height: 8),
              Text(
                isArabic
                    ? 'رمز التطوير المحلي: $_developmentCode'
                    : 'Local development code: $_developmentCode',
                style: TextStyle(
                  color: context.appPalette.textMuted,
                  fontSize: 12,
                  fontWeight: FontWeight.bold,
                ),
              ),
            ],
            const SizedBox(height: 8),
            Text(
              _secondsRemaining > 0
                  ? (isArabic
                        ? 'صلاحية الرمز: ${_formatCountdown(_secondsRemaining)}'
                        : 'Code expires in ${_formatCountdown(_secondsRemaining)}')
                  : (isArabic
                        ? 'انتهت صلاحية الرمز.'
                        : 'The code has expired.'),
              style: TextStyle(
                color: context.appPalette.textMuted,
                fontSize: 12,
              ),
            ),
            Align(
              alignment: AlignmentDirectional.centerEnd,
              child: TextButton(
                onPressed: _busy || _resendRemaining > 0 ? null : _resend,
                child: Text(
                  _resendRemaining > 0
                      ? (isArabic
                            ? 'إعادة الإرسال بعد $_resendRemaining ث'
                            : 'Resend in $_resendRemaining s')
                      : (isArabic ? 'إعادة إرسال الرمز' : 'Resend code'),
                ),
              ),
            ),
            SizedBox(
              width: double.infinity,
              child: PressableScale(
                scaleFactor: 0.96,
                onTap: _busy ? null : _verify,
                child: Container(
                  padding: const EdgeInsets.symmetric(vertical: 14),
                  decoration: BoxDecoration(
                    color: context.appPalette.primary,
                    borderRadius: BorderRadius.circular(16),
                  ),
                  alignment: Alignment.center,
                  child: Text(
                    _busy
                        ? (isArabic ? 'جارٍ التحقق...' : 'Verifying...')
                        : (isArabic ? 'تأكيد ومتابعة' : 'Verify & Continue'),
                    style: TextStyle(
                      color: context.appPalette.onPrimary,
                      fontSize: 14.5,
                      fontWeight: FontWeight.bold,
                    ),
                  ),
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}
