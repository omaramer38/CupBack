import test from 'node:test';
import assert from 'node:assert/strict';
import { exportCustomersToExcel } from '../src/utils/exporters.js';

test('exportCustomersToExcel escapes HTML/XSS payloads and revokes blob ObjectURL', async () => {
  let capturedBlobParts = [];
  let createdUrls = 0;
  let revokedUrls = [];
  let clicked = false;

  const origBlob = globalThis.Blob;
  const origDocument = globalThis.document;
  const origCreateObjectURL = globalThis.URL.createObjectURL;
  const origRevokeObjectURL = globalThis.URL.revokeObjectURL;

  globalThis.Blob = class FakeBlob {
    constructor(parts, opts) {
      capturedBlobParts = parts;
      this.type = opts?.type;
    }
  };
  globalThis.URL.createObjectURL = () => {
    createdUrls++;
    return `blob:mock-${createdUrls}`;
  };
  globalThis.URL.revokeObjectURL = (u) => {
    revokedUrls.push(u);
  };
  globalThis.document = {
    createElement() {
      return {
        setAttribute() {},
        click() { clicked = true; },
      };
    },
    body: {
      appendChild() {},
      removeChild() {},
    },
  };

  try {
    exportCustomersToExcel(
      [
        {
          id: 'c1',
          name: '<img src=x onerror=alert(1)>',
          phone: '01012345678',
          segment: 'VIP',
          segmentKey: 'vip',
          orders: 5,
          totalSpent: 500,
        },
      ],
      {
        cafeName: '<script>alert("xss")</script>',
        branchName: '"><svg onload=alert(2)>',
        filterLabel: '<b onmouseover=alert(3)>الكل</b>',
        lang: 'ar',
      },
    );

    const html = capturedBlobParts.join('');
    assert.equal(clicked, true);
    assert.equal(html.includes('<script>'), false);
    assert.equal(html.includes('<svg'), false);
    assert.equal(html.includes('<img src=x'), false);
    assert.equal(html.includes('&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;'), true);
    assert.equal(html.includes('&lt;img src=x onerror=alert(1)&gt;'), true);

    await new Promise((r) => setTimeout(r, 1100));
    assert.deepEqual(revokedUrls, ['blob:mock-1']);
  } finally {
    globalThis.Blob = origBlob;
    globalThis.document = origDocument;
    globalThis.URL.createObjectURL = origCreateObjectURL;
    globalThis.URL.revokeObjectURL = origRevokeObjectURL;
  }
});
