import { brotliCompress, constants as zlibConstants, gzip } from 'node:zlib';

export function setCorsHeaders(res, origin, allowedOrigins) {
  const isDevelopmentLocalOrigin =
    process.env.NODE_ENV !== 'production' &&
    /^http:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?$/.test(origin || '');
  if (origin && (allowedOrigins.has(origin) || isDevelopmentLocalOrigin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Vary', 'Origin');
  } else if (!origin) {
    res.setHeader('Access-Control-Allow-Origin', '*');
  }
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, PATCH, DELETE, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Requested-With, X-CSRF-Token');
  res.setHeader('Access-Control-Max-Age', '86400');
}

export function negotiateContentEncoding(acceptEncoding = '') {
  const accepted = new Map(String(acceptEncoding).toLowerCase().split(',').map((part) => {
    const [name, ...params] = part.trim().split(';');
    const quality = params.map((value) => /^\s*q\s*=\s*([\d.]+)\s*$/.exec(value)?.[1]).find(Boolean);
    return [name, quality === undefined ? 1 : Number(quality)];
  }));
  if ((accepted.get('br') || 0) > 0) return 'br';
  if ((accepted.get('gzip') || 0) > 0) return 'gzip';
  return null;
}

export function sendJson(res, statusCode, data) {
  const body = Buffer.from(JSON.stringify(data));
  const encoding = body.length >= 1024 ? negotiateContentEncoding(res.req?.headers?.['accept-encoding']) : null;
  const baseHeaders = {
    'Content-Type': 'application/json; charset=utf-8',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Content-Security-Policy': "frame-ancestors 'none'",
    'Referrer-Policy': 'no-referrer',
  };
  const vary = new Set(String(res.getHeader?.('Vary') || '').split(',').map((item) => item.trim()).filter(Boolean));
  vary.add('Accept-Encoding');
  baseHeaders.Vary = [...vary].join(', ');

  if (!encoding) {
    res.writeHead(statusCode, { ...baseHeaders, 'Content-Length': body.length });
    res.end(body);
    return;
  }

  return new Promise((resolve) => {
    const compressor = encoding === 'br'
      ? (callback) => brotliCompress(body, { params: { [zlibConstants.BROTLI_PARAM_QUALITY]: 4 } }, callback)
      : (callback) => gzip(body, { level: 6 }, callback);
    compressor((error, compressed) => {
      if (error) {
        res.writeHead(statusCode, { ...baseHeaders, 'Content-Length': body.length });
        res.end(body);
      } else {
        res.writeHead(statusCode, { ...baseHeaders, 'Content-Encoding': encoding, 'Content-Length': compressed.length });
        res.end(compressed);
      }
      resolve();
    });
  });
}
