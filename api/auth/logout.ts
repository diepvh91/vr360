/// <reference types="node" />
import { sendJson } from '../_lib/auth.js';
import type { ApiRequest, ApiResponse } from '../_lib/auth.js';

export default function handler(req: ApiRequest, res: ApiResponse): void {
  if (req.method !== 'POST') {
    sendJson(res, 405, { error: 'Phương thức không được hỗ trợ.' });
    return;
  }
  sendJson(res, 200, { ok: true });
}
