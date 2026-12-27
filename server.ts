/// <reference types="node" />
import 'dotenv/config';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import type { Request, Response } from 'express';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PRODUCTION = process.env.NODE_ENV === 'production';

const SESSION_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours
const RATE_WINDOW_MS = 15 * 60 * 1000; // 15 minutes
const MAX_FAILED_ATTEMPTS = 10;
const USERNAME_PATTERN = /^[a-zA-Z0-9._-]{3,32}$/;

interface StoredCredential {
  username: string;
  salt: string;
  hashHex: string;
}

interface SessionRecord {
  username: string;
  role: 'super_admin';
  expiresAt: number;
}

interface RateBucket {
  count: number;
  resetAt: number;
}

// In-memory claimed fallback credential hash (used only when process.env.ADMIN_PASSWORD is unset).
// A configured process.env.ADMIN_PASSWORD always overrides this claimed fallback.
let claimedCredential: StoredCredential | null = null;

// Active opaque bearer sessions held in server memory.
const sessions = new Map<string, SessionRecord>();

// Per-IP failed login attempt tracker.
const failedAttempts = new Map<string, RateBucket>();

function hashPassword(password: string, saltHex: string): string {
  return crypto.scryptSync(password, saltHex, 64).toString('hex');
}

function createCredentialRecord(username: string, password: string): StoredCredential {
  const salt = crypto.randomBytes(16).toString('hex');
  return {
    username,
    salt,
    hashHex: hashPassword(password, salt),
  };
}

function timingSafeTextEqual(a: string, b: string): boolean {
  const digestA = crypto.createHash('sha256').update(a, 'utf8').digest();
  const digestB = crypto.createHash('sha256').update(b, 'utf8').digest();
  return crypto.timingSafeEqual(digestA, digestB);
}

function timingSafeHexEqual(aHex: string, bHex: string): boolean {
  if (aHex.length !== bHex.length) return false;
  const bufA = Buffer.from(aHex, 'hex');
  const bufB = Buffer.from(bHex, 'hex');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function getEnvCredential(): { username: string; password: string } | null {
  const envPassword = (process.env.ADMIN_PASSWORD ?? '').trim();
  if (!envPassword) return null;
  const envUsername = (process.env.ADMIN_USERNAME ?? '').trim() || 'admin';
  return { username: envUsername, password: envPassword };
}

function getClientKey(req: Request): string {
  return req.ip || req.socket.remoteAddress || 'unknown';
}

function pruneExpiredSessions(): void {
  const now = Date.now();
  for (const [token, record] of sessions.entries()) {
    if (record.expiresAt <= now) {
      sessions.delete(token);
    }
  }
}

function isRateLimited(clientKey: string): boolean {
  const now = Date.now();
  const bucket = failedAttempts.get(clientKey);
  if (!bucket) return false;
  if (bucket.resetAt <= now) {
    failedAttempts.delete(clientKey);
    return false;
  }
  return bucket.count >= MAX_FAILED_ATTEMPTS;
}

function recordFailedAttempt(clientKey: string): void {
  const now = Date.now();
  const bucket = failedAttempts.get(clientKey);
  if (!bucket || bucket.resetAt <= now) {
    failedAttempts.set(clientKey, { count: 1, resetAt: now + RATE_WINDOW_MS });
    return;
  }
  bucket.count += 1;
}

function issueSession(username: string): { token: string; session: SessionRecord } {
  pruneExpiredSessions();
  const token = crypto.randomBytes(32).toString('base64url');
  const session: SessionRecord = {
    username,
    role: 'super_admin',
    expiresAt: Date.now() + SESSION_TTL_MS,
  };
  sessions.set(token, session);
  return { token, session };
}

function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return null;
  const token = header.slice(7).trim();
  return token.length > 0 ? token : null;
}

async function startServer(): Promise<void> {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '16kb' }));

  // Prevent caching on all authentication API responses
  app.use('/api/auth', (_req: Request, res: Response, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });

  app.get('/api/auth/status', (_req: Request, res: Response) => {
    const envCred = getEnvCredential();
    const envConfigured = Boolean(envCred);
    const needsSetup = !envConfigured && !claimedCredential;
    res.json({
      needsSetup,
      envConfigured,
      suggestedUsername: envCred?.username || claimedCredential?.username || 'admin',
    });
  });

  app.post('/api/auth/setup', (req: Request, res: Response) => {
    const clientKey = getClientKey(req);
    if (isRateLimited(clientKey)) {
      res.status(429).json({
        error: 'Bạn đã thao tác quá nhiều lần. Vui lòng thử lại sau ít phút.',
      });
      return;
    }

    if (getEnvCredential()) {
      res.status(409).json({
        error: 'Tài khoản quản trị đã được cấu hình bằng biến môi trường máy chủ.',
      });
      return;
    }

    if (claimedCredential) {
      res.status(409).json({
        error: 'Tài khoản quản trị tối cao đã được thiết lập trước đó.',
      });
      return;
    }

    const rawUsername = typeof req.body?.username === 'string' ? req.body.username.trim() : '';
    const rawPassword = typeof req.body?.password === 'string' ? req.body.password : '';

    if (!USERNAME_PATTERN.test(rawUsername)) {
      res.status(400).json({
        error: 'Tên đăng nhập gồm 3–32 ký tự (chữ không dấu, số, ., _, -).',
      });
      return;
    }

    if (rawPassword.length < 6 || rawPassword.length > 128) {
      res.status(400).json({
        error: 'Mật khẩu phải có từ 6 đến 128 ký tự.',
      });
      return;
    }

    claimedCredential = createCredentialRecord(rawUsername, rawPassword);
    failedAttempts.delete(clientKey);

    const { token, session } = issueSession(claimedCredential.username);
    res.status(201).json({
      token,
      user: { username: session.username, role: session.role },
      expiresAt: session.expiresAt,
      envConfigured: false,
    });
  });

  app.post('/api/auth/login', (req: Request, res: Response) => {
    const clientKey = getClientKey(req);
    if (isRateLimited(clientKey)) {
      res.status(429).json({
        error: 'Bạn đã đăng nhập sai quá nhiều lần. Vui lòng thử lại sau 15 phút.',
      });
      return;
    }

    const envCred = getEnvCredential();
    if (!envCred && !claimedCredential) {
      res.status(409).json({
        error: 'Chưa thiết lập mật khẩu quản trị. Vui lòng hoàn tất bước khởi tạo lần đầu.',
        needsSetup: true,
      });
      return;
    }

    const rawUsername = typeof req.body?.username === 'string' ? req.body.username.trim() : '';
    const rawPassword = typeof req.body?.password === 'string' ? req.body.password : '';

    if (!rawUsername || !rawPassword || rawUsername.length > 64 || rawPassword.length > 128) {
      recordFailedAttempt(clientKey);
      res.status(401).json({ error: 'Tên đăng nhập hoặc mật khẩu không chính xác.' });
      return;
    }

    let valid = false;
    let resolvedUsername = '';

    if (envCred) {
      const userOk = timingSafeTextEqual(rawUsername, envCred.username);
      const passOk = timingSafeTextEqual(rawPassword, envCred.password);
      valid = userOk && passOk;
      resolvedUsername = envCred.username;
    } else if (claimedCredential) {
      const candidateHash = hashPassword(rawPassword, claimedCredential.salt);
      const userOk = timingSafeTextEqual(rawUsername, claimedCredential.username);
      const passOk = timingSafeHexEqual(candidateHash, claimedCredential.hashHex);
      valid = userOk && passOk;
      resolvedUsername = claimedCredential.username;
    }

    if (!valid) {
      recordFailedAttempt(clientKey);
      res.status(401).json({ error: 'Tên đăng nhập hoặc mật khẩu không chính xác.' });
      return;
    }

    failedAttempts.delete(clientKey);
    const { token, session } = issueSession(resolvedUsername);
    res.json({
      token,
      user: { username: session.username, role: session.role },
      expiresAt: session.expiresAt,
      envConfigured: Boolean(envCred),
    });
  });

  app.get('/api/auth/me', (req: Request, res: Response) => {
    pruneExpiredSessions();
    const token = extractBearerToken(req);
    if (!token) {
      res.status(401).json({ error: 'Chưa đăng nhập.' });
      return;
    }
    const session = sessions.get(token);
    if (!session) {
      res.status(401).json({ error: 'Phiên đăng nhập đã hết hạn hoặc không hợp lệ.' });
      return;
    }
    res.json({
      user: { username: session.username, role: session.role },
      expiresAt: session.expiresAt,
    });
  });

  app.post('/api/auth/logout', (req: Request, res: Response) => {
    const token = extractBearerToken(req);
    if (token) {
      sessions.delete(token);
    }
    res.json({ ok: true });
  });

  if (!IS_PRODUCTION) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    const indexHtml = path.resolve(distDir, 'index.html');
    app.use(express.static(distDir));
    app.get('*', (req: Request, res: Response) => {
      if (req.path.startsWith('/api/')) {
        res.status(404).json({ error: 'Không tìm thấy endpoint.' });
        return;
      }
      if (fs.existsSync(indexHtml)) {
        res.sendFile(indexHtml);
      } else {
        res.status(503).send('Ứng dụng chưa được build.');
      }
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`VR360 Studio server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
