'use strict';
/**
 * Đăng nhập bằng Google (OpenID Connect, có PKCE). Bật khi có đủ hai biến môi trường:
 *   MTGECO_GOOGLE_ID=....apps.googleusercontent.com  MTGECO_GOOGLE_SECRET=...
 * Địa chỉ quay về cần khai báo ở Google: https://mtgeco.com/auth/google/callback
 */
const crypto = require('node:crypto');

const id = () => String(process.env.MTGECO_GOOGLE_ID || '').trim();
const secret = () => String(process.env.MTGECO_GOOGLE_SECRET || '').trim();
const enabled = () => !!(id() && secret());
const random = () => crypto.randomBytes(24).toString('base64url');

/** Bắt đầu một lượt: { url, keys }. keys giữ trong phiên để đối chiếu khi Google trả khách về */
function start(redirectUri) {
  const keys = { state: random(), nonce: random(), verifier: crypto.randomBytes(48).toString('base64url') };
  const url = `https://accounts.google.com/o/oauth2/v2/auth?${new URLSearchParams({
    client_id: id(), redirect_uri: redirectUri, response_type: 'code', scope: 'openid email profile', prompt: 'select_account',
    state: keys.state, nonce: keys.nonce, code_challenge_method: 'S256',
    code_challenge: crypto.createHash('sha256').update(keys.verifier).digest('base64url'),
  })}`;
  return { url, keys };
}

/** Đổi mã lấy { sub, email, name }. id_token nhận thẳng từ Google qua HTTPS nên không cần kiểm chữ ký (OpenID Connect Core 3.1.3.7) */
async function profile(code, redirectUri, keys) {
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', signal: AbortSignal.timeout(10000),
    body: new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: redirectUri, client_id: id(), client_secret: secret(), code_verifier: keys.verifier }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(`Google từ chối: ${res.status} ${data.error || ''}`);
  const c = JSON.parse(Buffer.from(String(data.id_token).split('.')[1], 'base64url'));
  if (!['https://accounts.google.com', 'accounts.google.com'].includes(c.iss) || c.aud !== id() || !(c.exp * 1000 > Date.now()) || c.nonce !== keys.nonce || !c.sub) throw new Error('id_token không hợp lệ');
  if (c.email_verified !== true || !c.email) throw new Error('Email Google chưa xác minh');
  return { sub: String(c.sub), email: c.email, name: String(c.name || '').slice(0, 100) };
}

module.exports = { enabled, start, profile };
