import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveOwnerHeader } from '../src/utils/owner-header.js';

test('builds the header from the authenticated owner and active cafe', () => {
  assert.deepEqual(
    resolveOwnerHeader({
      language: 'ar',
      ownerName: 'طارق عبد الله',
      cafe: {
        name: 'روسترز هب',
        nameEn: 'Roasters Coffee Hub',
        ownerName: 'شريف كمال',
      },
    }),
    {
      cafeName: 'روسترز هب',
      ownerName: 'شريف كمال',
      dashboardTitle: 'صباح الخير يا شريف كمال ☕',
      shiftActive: 'شيفت الصباح نشط · روسترز هب',
    },
  );
});

test('uses the English cafe and owner names when English is selected', () => {
  assert.deepEqual(
    resolveOwnerHeader({
      language: 'en',
      ownerName: 'Sherif Kamal',
      cafe: { name: 'روسترز هب', nameEn: 'Roasters Coffee Hub' },
    }),
    {
      cafeName: 'Roasters Coffee Hub',
      ownerName: 'Sherif Kamal',
      dashboardTitle: 'Good morning, Sherif Kamal ☕',
      shiftActive: 'Morning Shift Active · Roasters Coffee Hub',
    },
  );
});
