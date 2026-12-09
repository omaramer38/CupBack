import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  deleteUnusedBrandingMedia,
  detectImageTypeFromBuffer,
  uploadCompressedImage,
} from '../services/image-upload.service.js';
import { isValidMediaUrl, sanitizeBrandingPayload } from '../services/cafe-branding.service.js';

test('detectImageTypeFromBuffer identifies PNG, JPG, GIF, WebP and rejects fake payloads', () => {
  assert.equal(detectImageTypeFromBuffer(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0])), 'png');
  assert.equal(detectImageTypeFromBuffer(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0])), 'jpg');
  assert.equal(detectImageTypeFromBuffer(Buffer.from('GIF89a000000')), 'gif');
  assert.equal(detectImageTypeFromBuffer(Buffer.from('RIFF0000WEBP')), 'webp');
  assert.equal(detectImageTypeFromBuffer(Buffer.from('<svg><script>alert(1)</script></svg>')), null);
  assert.equal(detectImageTypeFromBuffer(Buffer.from('not-an-image')), null);
});

test('uploadCompressedImage rejects fake MIME/magic bytes and oversized images, and stores valid PNG', async () => {
  const fakePng = `data:image/png;base64,${Buffer.from('<script>alert(1)</script>').toString('base64')}`;
  await assert.rejects(
    () => uploadCompressedImage({ dataUrl: fakePng, prefix: 'test_brand', maxBytes: 1024 * 1024 }),
    /ليس صورة صالحة/,
  );

  const tinyValidPng = Buffer.from([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  ]);
  await assert.rejects(
    () => uploadCompressedImage({
      dataUrl: `data:image/png;base64,${tinyValidPng.toString('base64')}`,
      prefix: 'test_brand',
      maxBytes: 8,
    }),
    /حجم الصورة كبير جداً/,
  );

  const uploaded = await uploadCompressedImage({
    dataUrl: `data:image/png;base64,${tinyValidPng.toString('base64')}`,
    prefix: 'test_brand',
    req: { headers: { host: 'localhost:3000' } },
    maxBytes: 1024 * 1024,
  });
  assert.equal(uploaded.ext, 'png');
  assert.match(uploaded.relativeUrl, /^\/uploads\/test_brand_.*\.png$/);
  const savedPath = path.join(process.cwd(), 'storage', 'uploads', uploaded.filename);
  assert.equal(fs.existsSync(savedPath), true);
  fs.unlinkSync(savedPath);
});

test('isValidMediaUrl allows https and /uploads/ only, rejecting data: base64 and javascript:', () => {
  assert.equal(isValidMediaUrl('https://cdn.example.com/cover.webp'), true);
  assert.equal(isValidMediaUrl('/uploads/brand_cafe_1_123.webp'), true);
  assert.equal(isValidMediaUrl('http://localhost:3000/uploads/brand_cafe_1_123.webp'), true);

  assert.equal(isValidMediaUrl('data:image/png;base64,iVBORw0KGgo='), false);
  assert.equal(isValidMediaUrl('javascript:alert(1)'), false);
  assert.equal(isValidMediaUrl('http://insecure-remote.com/img.png'), false);
  assert.equal(isValidMediaUrl('/uploads/../secret.env'), false);
});

test('sanitizeBrandingPayload preserves gallery, logoBg, logoColor, showBadges and strips admin-only fields', () => {
  const { data, error } = sanitizeBrandingPayload({
    name: 'مقهى الاختبار',
    nameEn: 'Test Cafe',
    primaryColor: '#ff0000',
    fontFamily: 'Comic Sans',
    surfaceTheme: 'dark_espresso',
    rating: 5.0,
    logoBg: '#123456',
    logoColor: '#abcdef',
    showBadges: false,
    ambienceGallery: ['/uploads/a.webp', 'https://images.unsplash.com/photo-1?w=600'],
    badges: [{ id: 'b1', text: 'قهوة مختصة', textEn: 'Specialty', icon: '☕', enabled: true }],
    socials: { instagram: '@testcafe', tiktok: '@testtiktok', phone: '01000000000' },
  });

  assert.equal(error, undefined);
  assert.equal(data.name, 'مقهى الاختبار');
  assert.equal(data.logoBg, '#123456');
  assert.equal(data.logoColor, '#abcdef');
  assert.equal(data.showBadges, false);
  assert.deepEqual(data.gallery, ['/uploads/a.webp', 'https://images.unsplash.com/photo-1?w=600']);
  assert.equal(data.primaryColor, undefined);
  assert.equal(data.fontFamily, undefined);
  assert.equal(data.surfaceTheme, undefined);
  assert.equal(data.rating, undefined);
  assert.equal(data.socials.tiktok, '@testtiktok');
});

test('sanitizeBrandingPayload rejects base64 data URIs in coverImage, logoImage, and gallery', () => {
  const res1 = sanitizeBrandingPayload({ coverImage: 'data:image/png;base64,AAAA' });
  assert.match(res1.error, /غير صالح/);

  const res2 = sanitizeBrandingPayload({ logoImage: 'data:image/jpeg;base64,AAAA' });
  assert.match(res2.error, /غير صالح/);

  const res3 = sanitizeBrandingPayload({ gallery: ['data:image/webp;base64,AAAA'] });
  assert.match(res3.error, /Gallery must contain/);

  const res4 = sanitizeBrandingPayload({
    gallery: ['/uploads/1.webp', '/uploads/2.webp', '/uploads/3.webp', '/uploads/4.webp', '/uploads/5.webp'],
  });
  assert.match(res4.error, /at most 4/);
});

test('deleteUnusedBrandingMedia prunes orphaned cafe files safely without touching kept or other-cafe files', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cupback-media-'));
  const orphanFile = 'brand_cafe_1_old_cover.webp';
  const keptFile = 'brand_cafe_1_new_cover.webp';
  const otherCafeFile = 'brand_cafe_2_cover.webp';
  fs.writeFileSync(path.join(tmpDir, orphanFile), 'old');
  fs.writeFileSync(path.join(tmpDir, keptFile), 'new');
  fs.writeFileSync(path.join(tmpDir, otherCafeFile), 'other');

  const result = await deleteUnusedBrandingMedia({
    cafeId: 'cafe_1',
    previousUrls: [
      `https://cdn.example.com/uploads/${orphanFile}`,
      `/uploads/${keptFile}`,
      `/uploads/${otherCafeFile}`,
      'https://external.example.com/unrelated.png',
    ],
    nextUrls: [`/uploads/${keptFile}`],
    uploadDir: tmpDir,
  });

  assert.deepEqual(result.deleted, [orphanFile]);
  assert.equal(fs.existsSync(path.join(tmpDir, orphanFile)), false);
  assert.equal(fs.existsSync(path.join(tmpDir, keptFile)), true);
  assert.equal(fs.existsSync(path.join(tmpDir, otherCafeFile)), true);
  fs.rmSync(tmpDir, { recursive: true, force: true });
});
