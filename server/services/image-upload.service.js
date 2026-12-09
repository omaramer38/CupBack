import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

const ALLOWED_IMAGE_EXTS = new Set(['png', 'jpg', 'jpeg', 'webp', 'gif']);

/**
 * Detect image format strictly from binary magic bytes (never trust file extensions or MIME headers).
 */
export function detectImageTypeFromBuffer(buf) {
  if (!buf || buf.length < 12) return null;
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return 'png';
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
  if (buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x38) return 'gif';
  if (buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP') return 'webp';
  return null;
}

async function tryUploadToS3({ buffer, key, ext }) {
  const bucket = process.env.AWS_S3_BUCKET;
  if (!bucket) return null;
  try {
    const { S3Client, PutObjectCommand } = await import('@aws-sdk/client-s3');
    const region = process.env.AWS_REGION || 'eu-west-1';
    const contentType = ext === 'jpg' ? 'image/jpeg' : `image/${ext}`;
    const s3 = new S3Client({ region });
    await s3.send(new PutObjectCommand({
      Bucket: bucket,
      Key: key,
      Body: buffer,
      ContentType: contentType,
      CacheControl: 'public, max-age=31536000, immutable',
    }));
    const cdnBase = (process.env.AWS_CLOUDFRONT_URL || `https://${bucket}.s3.${region}.amazonaws.com`).replace(/\/+$/, '');
    return { url: `${cdnBase}/${key}`, relativeUrl: `/${key}`, storage: 's3' };
  } catch (err) {
    console.warn('[Image Upload] S3 upload unavailable, falling back to local disk:', err.message);
    return null;
  }
}

/**
 * Validate, decode, magic-byte-check, and store an uploaded image on S3/CloudFront or local disk.
 */
export async function uploadCompressedImage({
  dataUrl,
  prefix = 'img',
  s3Folder = 'uploads',
  req,
  maxBytes = 2 * 1024 * 1024,
}) {
  if (!dataUrl || typeof dataUrl !== 'string') {
    const err = new Error('صورة غير صالحة أو غير مرسلة.');
    err.statusCode = 400;
    throw err;
  }

  const match = dataUrl.match(/^data:image\/([a-zA-Z0-9+.-]+);base64,(.+)$/);
  if (!match) {
    const err = new Error('يجب إرسال الصورة بصيغة Data URL من نوع PNG أو JPG أو WebP أو GIF.');
    err.statusCode = 400;
    throw err;
  }
  const declaredType = match[1].toLowerCase();
  if (!ALLOWED_IMAGE_EXTS.has(declaredType) || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(match[2])) {
    const err = new Error('صيغة الصورة أو ترميز Base64 غير صالح.');
    err.statusCode = 400;
    throw err;
  }
  const buffer = Buffer.from(match[2], 'base64');

  if (!buffer || buffer.length === 0) {
    const err = new Error('تعذر معالجة بيانات الصورة.');
    err.statusCode = 400;
    throw err;
  }
  if (buffer.length > maxBytes) {
    const maxMb = (maxBytes / (1024 * 1024)).toFixed(1).replace(/\.0$/, '');
    const err = new Error(`حجم الصورة كبير جداً (الحد الأقصى ${maxMb} ميجابايت بعد الضغط).`);
    err.statusCode = 400;
    throw err;
  }

  const detectedType = detectImageTypeFromBuffer(buffer);
  if (!detectedType || (declaredType === 'jpeg' ? 'jpg' : declaredType) !== detectedType) {
    const err = new Error('محتوى الملف ليس صورة صالحة (PNG, JPG, WebP, GIF).');
    err.statusCode = 400;
    throw err;
  }

  const safePrefix = String(prefix).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32) || 'img';
  const filename = `${safePrefix}_${Date.now()}_${randomUUID().slice(0, 8)}.${detectedType}`;
  const cleanFolder = String(s3Folder).replace(/^\/+|\/+$/g, '') || 'uploads';
  if (process.env.NODE_ENV === 'production' && !process.env.AWS_S3_BUCKET) {
    const err = new Error('رفع الصور غير متاح: إعداد AWS_S3_BUCKET مطلوب في بيئة الإنتاج.');
    err.statusCode = 503;
    throw err;
  }
  const s3Result = await tryUploadToS3({ buffer, key: `${cleanFolder}/${filename}`, ext: detectedType });
  if (s3Result) {
    return {
      ...s3Result,
      filename,
      ext: detectedType,
      sizeBytes: buffer.length,
    };
  }

  if (process.env.NODE_ENV === 'production') {
    const err = new Error('تعذر حفظ الصورة في S3. أعد المحاولة بعد استعادة خدمة التخزين.');
    err.statusCode = 503;
    throw err;
  }

  const uploadDir = path.join(process.cwd(), 'storage', 'uploads');
  await fs.promises.mkdir(uploadDir, { recursive: true });
  await fs.promises.writeFile(path.join(uploadDir, filename), buffer);

  const host = req?.headers?.host || 'localhost:3000';
  const protocol = req?.headers?.['x-forwarded-proto'] || 'http';
  const relativeUrl = `/uploads/${filename}`;
  const publicBase = process.env.API_PUBLIC_URL
    ? process.env.API_PUBLIC_URL.replace(/\/+$/, '')
    : `${protocol}://${host}`;

  return {
    url: `${publicBase}${relativeUrl}`,
    relativeUrl,
    storage: 'local',
    filename,
    ext: detectedType,
    sizeBytes: buffer.length,
  };
}

function extractScopedFilename(rawUrl, requiredPrefix) {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) return null;
  let pathname = rawUrl.trim();
  try {
    if (pathname.startsWith('http://') || pathname.startsWith('https://')) {
      pathname = new URL(pathname).pathname;
    }
  } catch {
    return null;
  }
  const cleanName = path.basename(pathname.split('?')[0]);
  if (!cleanName || cleanName.includes('..')) return null;
  if (requiredPrefix && !cleanName.startsWith(requiredPrefix)) return null;
  const ext = path.extname(cleanName).slice(1).toLowerCase();
  if (!ALLOWED_IMAGE_EXTS.has(ext)) return null;
  return cleanName;
}

async function deleteUnusedScopedMedia({
  requiredPrefix,
  s3Prefix,
  previousUrls = [],
  nextUrls = [],
  uploadDir = path.join(process.cwd(), 'storage', 'uploads'),
  s3ClientFactory,
}) {
  const keptNames = new Set(
    (Array.isArray(nextUrls) ? nextUrls : [])
      .map((u) => extractScopedFilename(u, requiredPrefix))
      .filter(Boolean),
  );
  const candidates = [
    ...new Set(
      (Array.isArray(previousUrls) ? previousUrls : [])
        .map((u) => extractScopedFilename(u, requiredPrefix))
        .filter((name) => name && !keptNames.has(name)),
    ),
  ];

  const deleted = [];
  const bucket = process.env.AWS_S3_BUCKET;
  for (const filename of candidates) {
    if (bucket) {
      try {
        let client;
        let DeleteObjectCommand;
        if (typeof s3ClientFactory === 'function') {
          ({ client, DeleteObjectCommand } = await s3ClientFactory());
        } else {
          const sdk = await import('@aws-sdk/client-s3');
          client = new sdk.S3Client({ region: process.env.AWS_REGION || 'eu-west-1' });
          DeleteObjectCommand = sdk.DeleteObjectCommand;
        }
        await client.send(new DeleteObjectCommand({
          Bucket: bucket,
          Key: `${s3Prefix}/${filename}`,
        }));
        deleted.push(filename);
      } catch (err) {
        console.warn('[Image Cleanup] Failed to delete S3 object:', err.message);
      }
    }
    const localPath = path.join(uploadDir, filename);
    try {
      await fs.promises.unlink(localPath);
      if (!deleted.includes(filename)) deleted.push(filename);
    } catch {
      // File may already be deleted or stored exclusively in S3
    }
  }
  return { deleted };
}

/**
 * Remove orphaned cafe branding images (from S3 or local disk) when replaced or removed,
 * preventing unbounded storage growth and unnecessary cloud storage costs.
 */
export async function deleteUnusedBrandingMedia({
  cafeId,
  previousUrls = [],
  nextUrls = [],
  uploadDir = path.join(process.cwd(), 'storage', 'uploads'),
  s3ClientFactory,
} = {}) {
  const safeCafeId = String(cafeId || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 32);
  if (!safeCafeId) return { deleted: [] };
  return deleteUnusedScopedMedia({
    requiredPrefix: `brand_${safeCafeId}_`,
    s3Prefix: `cafes/${safeCafeId}/branding`,
    previousUrls,
    nextUrls,
    uploadDir,
    s3ClientFactory,
  });
}

/**
 * Remove orphaned marketing/banner images (from S3 or local disk) when replaced or removed.
 */
export async function deleteUnusedMarketingMedia({
  previousUrls = [],
  nextUrls = [],
  uploadDir = path.join(process.cwd(), 'storage', 'uploads'),
  s3ClientFactory,
} = {}) {
  return deleteUnusedScopedMedia({
    requiredPrefix: 'mkt_',
    s3Prefix: 'marketing',
    previousUrls,
    nextUrls,
    uploadDir,
    s3ClientFactory,
  });
}
