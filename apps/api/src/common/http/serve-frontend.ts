import fs from 'node:fs';
import path from 'node:path';
import { INestApplication, Logger } from '@nestjs/common';
import express, { Express, NextFunction, Request, Response } from 'express';

export interface ResolveWebDistDirOptions {
  envDir?: string;
  cwd?: string;
  baseDir?: string;
}

export interface RegisterFrontendStaticOptions {
  webDistDir?: string;
  cwd?: string;
  baseDir?: string;
  logger?: Pick<Logger, 'log' | 'warn'>;
}

function isApiPath(requestPath: string): boolean {
  return requestPath === '/api' || requestPath.startsWith('/api/');
}

export function resolveWebDistDir(options?: ResolveWebDistDirOptions): string | null {
  const cwd = options?.cwd ?? process.cwd();
  const baseDir = options?.baseDir ?? __dirname;
  const envDir = (options?.envDir ?? process.env.WEB_DIST_DIR)?.trim();

  const candidates: string[] = [];
  if (envDir) {
    candidates.push(path.resolve(cwd, envDir));
  }

  candidates.push(
    path.resolve(cwd, 'apps/web/dist'),
    path.resolve(cwd, '../web/dist'),
    path.resolve(baseDir, '../../../../web/dist'),
    path.resolve(baseDir, '../../../web/dist'),
  );

  for (const candidate of candidates) {
    if (fs.existsSync(path.join(candidate, 'index.html'))) {
      return candidate;
    }
  }

  return null;
}

export function registerFrontendStatic(
  app: INestApplication,
  options?: RegisterFrontendStaticOptions,
): boolean {
  const logger = options?.logger ?? new Logger('FrontendStatic');
  let distDir: string | null;

  if (options?.webDistDir !== undefined) {
    const trimmedDir = options.webDistDir.trim();
    if (!trimmedDir) {
      distDir = null;
    } else {
      const resolvedDir = path.resolve(options.cwd ?? process.cwd(), trimmedDir);
      distDir = fs.existsSync(path.join(resolvedDir, 'index.html')) ? resolvedDir : null;
    }
  } else {
    distDir = resolveWebDistDir({ cwd: options?.cwd, baseDir: options?.baseDir });
  }

  if (!distDir) {
    logger.warn('Frontend dist directory not found; skipping static SPA hosting');
    return false;
  }

  const expressApp = app.getHttpAdapter().getInstance() as Express;
  const staticMiddleware = express.static(distDir, { index: false });
  const indexHtmlPath = path.join(distDir, 'index.html');

  expressApp.use((req: Request, res: Response, next: NextFunction) => {
    if (isApiPath(req.path)) {
      next();
      return;
    }
    staticMiddleware(req, res, next);
  });

  expressApp.use((req: Request, res: Response, next: NextFunction) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      next();
      return;
    }

    if (isApiPath(req.path) || path.extname(req.path) !== '') {
      next();
      return;
    }

    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(indexHtmlPath);
  });

  logger.log(`Serving frontend static files from ${distDir}`);
  return true;
}
