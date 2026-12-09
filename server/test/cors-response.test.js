import test from 'node:test';
import assert from 'node:assert/strict';

test('JSON responses retain the allowed browser origin when credentials are enabled', async () => {
  const module = await import('../services/http-response.service.js').catch(() => null);
  assert.equal(typeof module?.setCorsHeaders, 'function');
  assert.equal(typeof module?.sendJson, 'function');

  const headers = {};
  const response = {
    setHeader(name, value) {
      headers[name.toLowerCase()] = value;
    },
    writeHead(statusCode) {
      this.statusCode = statusCode;
    },
    end(body) {
      this.body = body;
    },
  };
  const origin = 'http://localhost:5173';

  module.setCorsHeaders(response, origin, new Set([origin]));
  module.sendJson(response, 401, { success: false });

  assert.equal(headers['access-control-allow-origin'], origin);
  assert.equal(headers['access-control-allow-credentials'], 'true');
  assert.equal(response.statusCode, 401);
});

test('production CORS requires configured localhost origins', async () => {
  const module = await import('../services/http-response.service.js');
  const headers = {};
  const response = {
    setHeader(name, value) {
      headers[name.toLowerCase()] = value;
    },
  };
  const originalNodeEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production';

  try {
    module.setCorsHeaders(response, 'http://localhost:5173', new Set());
  } finally {
    if (originalNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = originalNodeEnv;
  }

  assert.equal(headers['access-control-allow-origin'], undefined);
  assert.equal(headers['access-control-allow-credentials'], undefined);
});

test('development CORS matches localhost hostnames exactly', async () => {
  const module = await import('../services/http-response.service.js');
  const headers = {};
  const response = {
    setHeader(name, value) {
      headers[name.toLowerCase()] = value;
    },
  };
  const originalNodeEnv = process.env.NODE_ENV;
  delete process.env.NODE_ENV;

  try {
    module.setCorsHeaders(response, 'http://localhost.evil.example', new Set());
  } finally {
    if (originalNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = originalNodeEnv;
  }

  assert.equal(headers['access-control-allow-origin'], undefined);
});
