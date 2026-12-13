export function canonicalizeEgyptianPhone(value) {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!/^\+?[\d\s().-]+$/.test(trimmed)) return null;

  let digits = trimmed.replace(/\D/g, '');
  if (digits.startsWith('002')) digits = digits.slice(2);
  else if (digits.startsWith('00')) digits = digits.slice(2);

  if (/^01[0125]\d{8}$/.test(digits)) {
    return `20${digits.slice(1)}`;
  }
  if (/^20(?:10|11|12|15)\d{8}$/.test(digits)) {
    return digits;
  }
  return null;
}

export function normalizePhone(value) {
  if (typeof value !== 'string') return '';
  const trimmed = value.trim();
  return canonicalizeEgyptianPhone(trimmed) || trimmed;
}

export function customerPhoneLookupVariants(value) {
  const canonical = canonicalizeEgyptianPhone(value);
  if (!canonical) return [];
  const local = `0${canonical.slice(2)}`;
  return [
    local,
    `+${canonical}`,
    canonical,
    `00${canonical}`,
  ];
}

export function detectEquivalentPhoneDuplicates(accounts) {
  const groups = new Map();
  for (const account of accounts || []) {
    const canonical = canonicalizeEgyptianPhone(account.phoneNumber);
    if (!canonical) continue;
    const ids = groups.get(canonical) || [];
    ids.push(account.id);
    groups.set(canonical, ids);
  }

  return [...groups.entries()]
    .filter(([, ids]) => ids.length > 1)
    .map(([canonicalPhone, accountIds]) => ({
      canonicalPhone,
      accountIds: [...new Set(accountIds)],
    }));
}
