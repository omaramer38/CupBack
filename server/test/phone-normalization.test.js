import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canonicalizeEgyptianPhone,
  customerPhoneLookupVariants,
  detectEquivalentPhoneDuplicates,
} from '../services/phone-normalization.service.js';

test('canonical Egyptian local and international formats normalize to one value', () => {
  assert.equal(canonicalizeEgyptianPhone('01012345678'), '201012345678');
  assert.equal(canonicalizeEgyptianPhone('201012345678'), '201012345678');
  assert.equal(canonicalizeEgyptianPhone('+201012345678'), '201012345678');
  assert.equal(canonicalizeEgyptianPhone('00201012345678'), '201012345678');
  assert.equal(canonicalizeEgyptianPhone('+20 (10) 1234-5678'), '201012345678');
});

test('invalid and non-Egyptian phone values are rejected', () => {
  assert.equal(canonicalizeEgyptianPhone(''), null);
  assert.equal(canonicalizeEgyptianPhone('123'), null);
  assert.equal(canonicalizeEgyptianPhone('1234567890'), null);
  assert.equal(canonicalizeEgyptianPhone('441612345678'), null);
  assert.equal(canonicalizeEgyptianPhone('phone-01012345678'), null);
});

test('lookup variants support existing legacy storage formats', () => {
  assert.deepEqual(
    customerPhoneLookupVariants('01012345678'),
    ['01012345678', '+201012345678', '201012345678', '00201012345678'],
  );
});

test('duplicate detection groups equivalent numbers without merging accounts', () => {
  const report = detectEquivalentPhoneDuplicates([
    { id: 'a', phoneNumber: '01012345678' },
    { id: 'b', phoneNumber: '+201012345678' },
    { id: 'c', phoneNumber: '201012345678' },
    { id: 'd', phoneNumber: '01099998888' },
  ]);

  assert.deepEqual(report, [{
    canonicalPhone: '201012345678',
    accountIds: ['a', 'b', 'c'],
  }]);
});
