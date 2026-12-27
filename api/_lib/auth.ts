/// <reference types="node" />
import crypto from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';

const SESSION_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours

export interface ApiRequest extends IncomingMessage {
  body?: unknown;
}

export interface ApiResponse extends ServerResponse {
  status?: (code: number) => ApiResponse;
  json?: (data: unknown) => void;
}

export interface SessionPayload {
  sub: string;
  role: 'super_admin';
  exp: number;
}

export function sendJson(res: ApiResponse, statusCode: number, data: unknown): void {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.statusCode = statusCode;
  res.end(JSON.stringify(data));
}

export async function readJsonBody(req: ApiRequest): Promise<Record<string, unknown>> {
  if (req.body && typeof req.body === 'object' && !Array.isArray(req.body)) {
    return req.body as Record<string, unknown>;
  }
  if (typeof req.body === 'string') {
    try {
      const parsed = JSON.parse(req.body);
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : {};
    } catch {
      return {};
    }
  }

  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    let total = 0;
    const limit = 16 * 1024;
    req.on('data', (chunk: Buffer | string) => {
      const buf = typeof chunk === 'string' ? Buffer.from(chunk) : chunk;
      total += buf.length;
      if (total <= limit) chunks.push(buf);
    });
    req.on('end', () => {
      if (total > limit || chunks.length === 0) {
        resolve({});
        return;
      }
      try {
        const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        resolve(
          parsed && typeof parsed === 'object' && !Array.isArray(parsed)
            ? (parsed as Record<string, unknown>)
            : {},
        );
      } catch {
        resolve({});
      }
    });
    req.on('error', () => resolve({}));
  });
}

export function getEnvCredential(): { username: string; password: string } | null {
  const password = (process.env.ADMIN_PASSWORD ?? '').trim();
  if (!password) return null;
  const username = (process.env.ADMIN_USERNAME ?? '').trim() || 'admin';
  return { username, password };
}

function getSigningKey(passwordFallback: string): Buffer {
  const explicit = (process.env.SESSION_SECRET ?? '').trim();
  if (explicit) {
    return crypto.createHash('sha256').update(explicit, 'utf8').digest();
  }
  return crypto
    .createHmac('sha256', passwordFallback)
    .update('vr360-studio-session-key-v1', 'utf8')
    .digest();
}

export function timingSafeTextEqual(a: string, b: string): boolean {
  const digestA = crypto.createHash('sha256').update(a, 'utf8').digest();
  const digestB = crypto.createHash('sha256').update(b, 'utf8').digest();
  return crypto.timingSafeEqual(digestA, digestB);
}

export function signSessionToken(username: string, envPassword: string): {
  token: string;
  payload: SessionPayload;
} {
  const payload: SessionPayload = {
    sub: username,
    role: 'super_admin',
    exp: Date.now() + SESSION_TTL_MS,
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sigB64 = crypto
    .createHmac('sha256', getSigningKey(envPassword))
    .update(payloadB64, 'utf8')
    .digest('base64url');
  return {
    token: `${payloadB64}.${sigB64}`,
    payload,
  };
}

export function verifySessionToken(token: string, envPassword: string): SessionPayload | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payloadB64, sigB64] = parts;
  if (!payloadB64 || !sigB64) return null;

  const expectedSig = crypto
    .createHmac('sha256', getSigningKey(envPassword))
    .update(payloadB64, 'utf8')
    .digest();
  let actualSig: Buffer;
  try {
    actualSig = Buffer.from(sigB64, 'base64url');
  } catch {
    return null;
  }
  if (actualSig.length !== expectedSig.length) return null;
  if (!crypto.timingSafeEqual(actualSig, expectedSig)) return null;

  try {
    const parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as SessionPayload;
    if (!parsed || typeof parsed.sub !== 'string' || typeof parsed.exp !== 'number') {
      return null;
    }
    if (parsed.exp <= Date.now()) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function extractBearerToken(req: IncomingMessage): string | null {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return null;
  const token = header.slice(7).trim();
  return token.length > 0 ? token : null;
}
