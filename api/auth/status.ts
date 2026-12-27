/// <reference types="node" />
import { getEnvCredential, sendJson } from '../_lib/auth.js';
import type { ApiRequest, ApiResponse } from '../_lib/auth.js';

export default function handler(req: ApiRequest, res: ApiResponse): void {
  if (req.method !== 'GET') {
    sendJson(res, 405, { error: 'Phương thức không được hỗ trợ.' });
    return;
  }

  const envCred = getEnvCredential();
  const envConfigured = Boolean(envCred);

  sendJson(res, 200, {
    needsSetup: false,
    envConfigured,
    missingEnvOnServerless: !envConfigured,
    suggestedUsername: envCred?.username || 'admin',
  });
}
