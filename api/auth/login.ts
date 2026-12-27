/// <reference types="node" />
import {
  getEnvCredential,
  readJsonBody,
  sendJson,
  signSessionToken,
  timingSafeTextEqual,
} from '../_lib/auth.js';
import type { ApiRequest, ApiResponse } from '../_lib/auth.js';

export default async function handler(req: ApiRequest, res: ApiResponse): Promise<void> {
  if (req.method !== 'POST') {
    sendJson(res, 405, { error: 'Phương thức không được hỗ trợ.' });
    return;
  }

  const envCred = getEnvCredential();
  if (!envCred) {
    sendJson(res, 503, {
      error:
        'Chưa cấu hình ADMIN_USERNAME và ADMIN_PASSWORD trong mục Settings → Environment Variables trên Vercel. Vui lòng thêm biến môi trường rồi Redeploy.',
      missingEnvOnServerless: true,
    });
    return;
  }

  const body = await readJsonBody(req);
  const rawUsername = typeof body.username === 'string' ? body.username.trim() : '';
  const rawPassword = typeof body.password === 'string' ? body.password : '';

  if (!rawUsername || !rawPassword || rawUsername.length > 64 || rawPassword.length > 128) {
    sendJson(res, 401, { error: 'Tên đăng nhập hoặc mật khẩu không chính xác.' });
    return;
  }

  const userOk = timingSafeTextEqual(rawUsername, envCred.username);
  const passOk = timingSafeTextEqual(rawPassword, envCred.password);

  if (!userOk || !passOk) {
    sendJson(res, 401, { error: 'Tên đăng nhập hoặc mật khẩu không chính xác.' });
    return;
  }

  const { token, payload } = signSessionToken(envCred.username, envCred.password);
  sendJson(res, 200, {
    token,
    user: { username: payload.sub, role: payload.role },
    expiresAt: payload.exp,
    envConfigured: true,
  });
}
