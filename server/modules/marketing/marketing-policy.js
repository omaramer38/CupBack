export const MARKETING_TIME_ZONE = 'Africa/Cairo';

export const DEFAULT_MARKETING_POLICY = Object.freeze({
  timezone: MARKETING_TIME_ZONE,
  pushDailyLimit: 4,
  cafeDailyPushLimit: 1000,
  minGapHours: 4,
  cafeCooldownHours: 24 * 10,
  cohortWindowsPerDay: 4,
  inAppCooldownHours: 24,
  nearbyRadiusMeters: 200,
  enabled: true,
});

const cairoFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: MARKETING_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

function cairoDateParts(date) {
  const parts = Object.fromEntries(
    cairoFormatter.formatToParts(date).map(({ type, value }) => [type, value]),
  );
  return { year: Number(parts.year), month: Number(parts.month), day: Number(parts.day) };
}

function dateKey({ year, month, day }) {
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function offsetAtUtc(utcDate) {
  const parts = Object.fromEntries(
    cairoFormatter.formatToParts(utcDate).map(({ type, value }) => [type, value]),
  );
  const asUtc = Date.UTC(
    Number(parts.year), Number(parts.month) - 1, Number(parts.day),
    Number(parts.hour), Number(parts.minute), Number(parts.second),
  );
  return asUtc - utcDate.getTime();
}

function cairoMidnightUtc(parts) {
  const utcMidnight = new Date(`${dateKey(parts)}T00:00:00.000Z`);
  let result = utcMidnight.getTime() - offsetAtUtc(utcMidnight);
  result = utcMidnight.getTime() - offsetAtUtc(new Date(result));
  return new Date(result);
}

function nextCalendarDate(parts) {
  const next = new Date(Date.UTC(parts.year, parts.month - 1, parts.day + 1));
  return { year: next.getUTCFullYear(), month: next.getUTCMonth() + 1, day: next.getUTCDate() };
}

export function getCairoDayBounds(date = new Date()) {
  const instant = date instanceof Date ? date : new Date(date);
  if (!Number.isFinite(instant.getTime())) throw new TypeError('A valid date is required.');
  const localDate = cairoDateParts(instant);
  return {
    localDate: dateKey(localDate),
    start: cairoMidnightUtc(localDate),
    end: cairoMidnightUtc(nextCalendarDate(localDate)),
  };
}

export function getCohortWindow(date = new Date(), ordinal = 1, windowsPerDay = 4) {
  if (!Number.isInteger(windowsPerDay) || windowsPerDay < 1 || windowsPerDay > 24) {
    throw new RangeError('Cohort windows per day must be between 1 and 24.');
  }
  if (!Number.isInteger(ordinal) || ordinal < 1 || ordinal > windowsPerDay) {
    throw new RangeError('Cohort window ordinal must be within the configured windows per day.');
  }
  const { localDate, start: dayStart, end: dayEnd } = getCairoDayBounds(date);
  const dayDuration = dayEnd.getTime() - dayStart.getTime();
  const start = new Date(dayStart.getTime() + (dayDuration * (ordinal - 1)) / windowsPerDay);
  const end = new Date(dayStart.getTime() + (dayDuration * ordinal) / windowsPerDay);
  return {
    id: `${localDate}:${ordinal}`,
    localDate,
    ordinal,
    windowsPerDay,
    start,
    end,
  };
}

export function normalizeMarketingPolicy(input = {}) {
  const policy = { ...DEFAULT_MARKETING_POLICY, ...input };
  if (policy.timezone !== MARKETING_TIME_ZONE) {
    throw new RangeError(`Marketing timezone must be ${MARKETING_TIME_ZONE}.`);
  }
  if (!Number.isInteger(policy.pushDailyLimit) || policy.pushDailyLimit < 1 || policy.pushDailyLimit > 24) {
    throw new RangeError('Push daily limit must be between 1 and 24.');
  }
  if (!Number.isInteger(policy.cafeDailyPushLimit) || policy.cafeDailyPushLimit < 1 || policy.cafeDailyPushLimit > 10000) {
    throw new RangeError('Cafe daily push limit must be between 1 and 10000.');
  }
  if (!Number.isInteger(policy.minGapHours) || policy.minGapHours < 1 || policy.minGapHours > 24) {
    throw new RangeError('Minimum gap must be between 1 and 24 hours.');
  }
  if (!Number.isInteger(policy.cafeCooldownHours) || policy.cafeCooldownHours < 0 || policy.cafeCooldownHours > 24 * 90) {
    throw new RangeError('Cafe cooldown must be between 0 and 2160 hours.');
  }
  if (!Number.isInteger(policy.cohortWindowsPerDay) || policy.cohortWindowsPerDay < 1 || policy.cohortWindowsPerDay > 24) {
    throw new RangeError('Cohort windows per day must be between 1 and 24.');
  }
  if (!Number.isInteger(policy.inAppCooldownHours) || policy.inAppCooldownHours < 0 || policy.inAppCooldownHours > 24 * 90) {
    throw new RangeError('In-app cooldown must be between 0 and 2160 hours.');
  }
  if (!Number.isInteger(policy.nearbyRadiusMeters) || policy.nearbyRadiusMeters < 50 || policy.nearbyRadiusMeters > 50000) {
    throw new RangeError('Nearby radius must be between 50 and 50000 meters.');
  }
  if (typeof policy.enabled !== 'boolean') throw new TypeError('Marketing enabled must be a boolean.');
  return policy;
}
