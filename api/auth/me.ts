/// <reference types="node" />
import {
  extractBearerToken,
  getEnvCredential,
  sendJson,
  verifySessionToken,
} from '../_lib/auth.js';
import type { ApiRequest, ApiResponse } from '../_lib/auth.js';

export default function handler(req: ApiRequest, res: ApiResponse): void {
  if (req.method !== 'GET') {
    sendJson(res, 405, { error: 'Phương thức không được hỗ trợ.' });
    return;
  }

  const envCred = getEnvCredential();
  if (!envCred) {
    sendJson(res, 401, { error: 'Chưa cấu hình tài khoản quản trị.' });
    return;
  }

  const token = extractBearerToken(req);
  if (!token) {
    sendJson(res, 401, { error: 'Chưa đăng nhập.' });
    return;
  }

  const payload = verifySessionToken(token, envCred.password);
  if (!payload) {
    sendJson(res, 401, { error: 'Phiên đăng nhập đã hết hạn hoặc không hợp lệ.' });
    return;
  }

  sendJson(res, 200, {
    user: { username: payload.sub, role: payload.role },
    expiresAt: payload.exp,
  });
}
