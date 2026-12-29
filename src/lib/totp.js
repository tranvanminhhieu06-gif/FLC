'use strict';
// Mã một lần theo thời gian (TOTP, RFC 6238: HMAC-SHA1, 30 giây, 6 số) — tương thích Google Authenticator, Authy, 1Password…
const crypto = require('node:crypto');

const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

function newSecret() {
  const bytes = crypto.randomBytes(20);
  let bits = '';
  for (const b of bytes) bits += b.toString(2).padStart(8, '0');
  return bits.match(/.{5}/g).map((c) => B32[parseInt(c, 2)]).join('');
}

function decode(secret) {
  let bits = '';
  for (const ch of secret.toUpperCase().replace(/[^A-Z2-7]/g, '')) bits += B32.indexOf(ch).toString(2).padStart(5, '0');
  return Buffer.from(bits.match(/.{8}/g).map((b) => parseInt(b, 2)));
}

const step = (ms = Date.now()) => Math.floor(ms / 30000);

function code(secret, s) {
  const msg = Buffer.alloc(8); msg.writeBigUInt64BE(BigInt(s));
  const h = crypto.createHmac('sha1', decode(secret)).update(msg).digest();
  const o = h[19] & 0xf;
  return String(((h.readUInt32BE(o) & 0x7fffffff) % 1e6)).padStart(6, '0');
}

/** Trả về bước thời gian khớp (để chống dùng lại cùng một mã), hoặc null. Chấp nhận lệch ±1 bước (đồng hồ điện thoại). */
function verify(secret, input, ms = Date.now()) {
  const c = String(input || '').replace(/\s/g, '');
  if (!/^\d{6}$/.test(c)) return null;
  const now = step(ms);
  for (const s of [now, now - 1, now + 1]) {
    const a = Buffer.from(code(secret, s)), b = Buffer.from(c);
    if (crypto.timingSafeEqual(a, b)) return s;
  }
  return null;
}

const uri = (secret, account, issuer = 'mtgeco') =>
  `otpauth://totp/${encodeURIComponent(issuer)}:${encodeURIComponent(account)}?secret=${secret}&issuer=${encodeURIComponent(issuer)}&digits=6&period=30`;

module.exports = { newSecret, verify, code, step, uri };
