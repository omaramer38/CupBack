import test from 'node:test';
import assert from 'node:assert/strict';
import { marketingBatchJobId } from '../jobs/marketing-job-id.js';

test('marketing batch job IDs are stable across dispatch cycles and recipient ordering', () => {
  assert.equal(marketingBatchJobId(['r1', 'r2']), marketingBatchJobId(['r2', 'r1', 'r1']));
  assert.notEqual(marketingBatchJobId(['r1', 'r2']), marketingBatchJobId(['r1', 'r3']));
});
