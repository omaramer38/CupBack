import { createHash } from 'node:crypto';

export function marketingBatchJobId(recipientIds = []) {
  const stableIds = [...new Set(recipientIds.map((id) => String(id || '').trim()).filter(Boolean))].sort();
  const digest = createHash('sha256').update(stableIds.join('\n')).digest('hex').slice(0, 32);
  return `marketing-batch:${digest}`;
}
