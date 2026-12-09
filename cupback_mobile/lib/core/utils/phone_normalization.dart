String? canonicalizeEgyptianPhone(String? value) {
  if (value == null) return null;
  final trimmed = value.trim();
  if (!RegExp(r'^\+?[0-9 ().-]+$').hasMatch(trimmed)) return null;

  var digits = trimmed.replaceAll(RegExp(r'\D'), '');
  if (digits.startsWith('002')) {
    digits = digits.substring(2);
  } else if (digits.startsWith('00')) {
    digits = digits.substring(2);
  }

  if (RegExp(r'^01[0125][0-9]{8}$').hasMatch(digits)) {
    return '20${digits.substring(1)}';
  }
  if (RegExp(r'^20(?:10|11|12|15)[0-9]{8}$').hasMatch(digits)) {
    return digits;
  }
  return null;
}
