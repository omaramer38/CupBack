const TEST_CODE_PATTERN = /(?:^|\D)(\d{6})(?:\D|$)/;

export class MockSmsProvider {
  constructor({ now = () => Date.now(), codeTtlMs = 5 * 60_000 } = {}) {
    this.name = 'mock';
    this.now = now;
    this.codeTtlMs = codeTtlMs;
    this.codes = new Map();
  }

  async sendSms({ to, message, reference }) {
    if (!to || !reference || typeof message !== 'string') {
      return { accepted: false, errorCode: 'invalid_message' };
    }

    const code = TEST_CODE_PATTERN.exec(message)?.[1];
    if (!code) return { accepted: false, errorCode: 'invalid_message' };

    this.codes.set(reference, { code, expiresAt: this.now() + this.codeTtlMs });
    return { accepted: true, messageId: `mock-${reference}` };
  }

  getDevelopmentCode(reference) {
    const entry = this.codes.get(reference);
    if (!entry || entry.expiresAt <= this.now()) {
      this.codes.delete(reference);
      return null;
    }
    return entry.code;
  }
}
