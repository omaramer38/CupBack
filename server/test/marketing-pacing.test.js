import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateMarketingPacing } from '../jobs/marketing-pacing.js';

test('marketing waves stay small and slow down under active order load', () => {
  assert.deepEqual(calculateMarketingPacing({ liveOrdersPerMinute: 10, pauseThreshold: 60, remainingDevices: 300 }), {
    batchSize: 30, delayMs: 8000, reason: 'paced_normal_load',
  });
  assert.deepEqual(calculateMarketingPacing({ liveOrdersPerMinute: 30, pauseThreshold: 60, remainingDevices: 300 }), {
    batchSize: 20, delayMs: 15000, reason: 'paced_under_moderate_load',
  });
});

test('marketing wave size never exceeds remaining device budget', () => {
  assert.equal(calculateMarketingPacing({ remainingDevices: 7 }).batchSize, 7);
  assert.equal(calculateMarketingPacing({ remainingDevices: 0 }).batchSize, 0);
});
