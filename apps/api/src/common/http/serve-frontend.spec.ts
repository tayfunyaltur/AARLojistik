import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it, mock } from 'node:test';
import type { INestApplication } from '@nestjs/common';
import express from 'express';
import { registerFrontendStatic, resolveWebDistDir } from './serve-frontend';

function createTempDir(prefix: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function createAppStub(expressApp: express.Express): INestApplication {
  return {
    getHttpAdapter: () => ({
      getInstance: () => expressApp,
    }),
  } as unknown as INestApplication;
}

describe('resolveWebDistDir', () => {
  const tempDirs: string[] = [];

  after(() => {
    for (const dir of tempDirs) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('returns envDir when it contains index.html', () => {
    const distDir = createTempDir('aar-web-dist-');
    const emptyBase = createTempDir('aar-web-base-');
    tempDirs.push(distDir, emptyBase);

    fs.writeFileSync(path.join(distDir, 'index.html'), '<!doctype html><div id="root"></div>');

    const resolved = resolveWebDistDir({
      envDir: distDir,
      cwd: emptyBase,
      baseDir: emptyBase,
    });

    assert.equal(resolved, distDir);
  });

  it('returns null when no candidate directory contains index.html', () => {
    const emptyDir = createTempDir('aar-web-empty-');
    const emptyBase = createTempDir('aar-web-base-');
    tempDirs.push(emptyDir, emptyBase);

    const resolved = resolveWebDistDir({
      envDir: emptyDir,
      cwd: emptyBase,
      baseDir: emptyBase,
    });

    assert.equal(resolved, null);
  });
});

describe('registerFrontendStatic', () => {
  let distDir: string;
  let server: http.Server;
  let baseUrl: string;

  const indexHtml = '<!doctype html><html><body><div id="root">AAR Lojistik</div></body></html>';
  const appJs = 'console.log("aar-logistics-bundle");';

  before(async () => {
    distDir = createTempDir('aar-frontend-static-');
    fs.mkdirSync(path.join(distDir, 'assets'), { recursive: true });
    fs.writeFileSync(path.join(distDir, 'index.html'), indexHtml);
    fs.writeFileSync(path.join(distDir, 'assets', 'app.js'), appJs);

    const expressApp = express();
    const logger = {
      log: mock.fn(),
      warn: mock.fn(),
    };

    const registered = registerFrontendStatic(createAppStub(expressApp), {
      webDistDir: distDir,
      logger,
    });
    assert.equal(registered, true);
    assert.equal(logger.log.mock.callCount(), 1);
    assert.equal(logger.warn.mock.callCount(), 0);

    expressApp.use((req, res) => {
      res.status(418).json({
        passthrough: true,
        method: req.method,
        path: req.path,
      });
    });

    server = http.createServer(expressApp);
    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => resolve());
    });
    const { port } = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${port}`;
  });

  after(async () => {
    if (server) {
      const closePromise = new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      });
      server.closeAllConnections?.();
      await closePromise;
    }
    if (distDir) {
      fs.rmSync(distDir, { recursive: true, force: true });
    }
  });

  it('logs a warning and returns false when no valid webDistDir exists', () => {
    const missingDir = createTempDir('aar-missing-dist-');
    const expressApp = express();
    const logger = {
      log: mock.fn(),
      warn: mock.fn(),
    };

    try {
      const registered = registerFrontendStatic(createAppStub(expressApp), {
        webDistDir: missingDir,
        cwd: missingDir,
        baseDir: missingDir,
        logger,
      });

      assert.equal(registered, false);
      assert.equal(logger.warn.mock.callCount(), 1);
      assert.equal(logger.log.mock.callCount(), 0);
    } finally {
      fs.rmSync(missingDir, { recursive: true, force: true });
    }
  });

  it('does not fall back to cwd apps/web/dist when an explicit webDistDir is invalid', () => {
    const missingDir = createTempDir('aar-missing-explicit-');
    const fakeWorkspace = createTempDir('aar-workspace-');
    const fallbackDist = path.join(fakeWorkspace, 'apps', 'web', 'dist');
    const expressApp = express();
    const logger = {
      log: mock.fn(),
      warn: mock.fn(),
    };

    try {
      fs.mkdirSync(fallbackDist, { recursive: true });
      fs.writeFileSync(path.join(fallbackDist, 'index.html'), indexHtml);

      const registered = registerFrontendStatic(createAppStub(expressApp), {
        webDistDir: missingDir,
        cwd: fakeWorkspace,
        baseDir: fakeWorkspace,
        logger,
      });

      assert.equal(registered, false);
      assert.equal(logger.warn.mock.callCount(), 1);
      assert.equal(logger.log.mock.callCount(), 0);
    } finally {
      fs.rmSync(missingDir, { recursive: true, force: true });
      fs.rmSync(fakeWorkspace, { recursive: true, force: true });
    }
  });

  it('serves index.html with Cache-Control: no-cache on root and SPA routes', async () => {
    for (const route of ['/', '/trips', '/customers/123']) {
      const response = await fetch(`${baseUrl}${route}`);
      const body = await response.text();

      assert.equal(response.status, 200, `expected 200 for ${route}`);
      assert.equal(response.headers.get('cache-control'), 'no-cache');
      assert.equal(body, indexHtml);
    }
  });

  it('serves static asset files with their contents', async () => {
    const response = await fetch(`${baseUrl}/assets/app.js`);
    const body = await response.text();

    assert.equal(response.status, 200);
    assert.equal(body, appJs);
  });

  it('passes through /api, /api/docs, and /api/trips via next()', async () => {
    for (const apiPath of ['/api', '/api/docs', '/api/trips']) {
      const response = await fetch(`${baseUrl}${apiPath}`);
      const body = (await response.json()) as {
        passthrough: boolean;
        method: string;
        path: string;
      };

      assert.equal(response.status, 418, `expected passthrough for ${apiPath}`);
      assert.deepEqual(body, {
        passthrough: true,
        method: 'GET',
        path: apiPath,
      });
    }
  });

  it('passes through missing static asset files with extensions via next()', async () => {
    const response = await fetch(`${baseUrl}/assets/missing.js`);
    const body = (await response.json()) as {
      passthrough: boolean;
      method: string;
      path: string;
    };

    assert.equal(response.status, 418);
    assert.deepEqual(body, {
      passthrough: true,
      method: 'GET',
      path: '/assets/missing.js',
    });
  });

  it('does not intercept non-GET/HEAD requests like POST /trips', async () => {
    const response = await fetch(`${baseUrl}/trips`, { method: 'POST' });
    const body = (await response.json()) as {
      passthrough: boolean;
      method: string;
      path: string;
    };

    assert.equal(response.status, 418);
    assert.deepEqual(body, {
      passthrough: true,
      method: 'POST',
      path: '/trips',
    });
  });
});
