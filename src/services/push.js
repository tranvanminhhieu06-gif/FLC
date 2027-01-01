'use strict';
/**
 * Thông báo đẩy (Web Push, VAPID RFC 8292), gửi không kèm nội dung: máy của người nhận tự hỏi /push/latest bằng phiên đăng nhập,
 * nên Google, Apple không đọc được thông báo. Cặp khóa tự tạo lần đầu và nằm trong bảng settings.
 */
const crypto = require('node:crypto');
const db = require('../db');

// Máy chủ sẽ gọi tới địa chỉ do trình duyệt gửi lên, nên chỉ nhận của các hãng trình duyệt
const HOSTS = /(^|\.)(fcm\.googleapis\.com|push\.apple\.com|push\.services\.mozilla\.com|notify\.windows\.com)$/;
const DELAY = 6000; // dài hơn nhịp 4 giây của trang chat: đang mở chat thì tin đã được đọc, không cần đẩy
const MAX_DEVICES = 10;

let jwk;
function keys() {
  if (!jwk) {
    const made = crypto.generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey.export({ format: 'jwk' });
    db.run("INSERT OR IGNORE INTO settings (key, value) VALUES ('vapid', ?)", JSON.stringify(made));
    jwk = JSON.parse(db.get("SELECT value FROM settings WHERE key = 'vapid'").value);
  }
  return jwk;
}
const publicKey = () => Buffer.concat([Buffer.from([4]), Buffer.from(keys().x, 'base64url'), Buffer.from(keys().y, 'base64url')]).toString('base64url');

function add(userId, endpoint) {
  let url;
  try { url = new URL(String(endpoint)); } catch { return false; }
  if (url.protocol !== 'https:' || url.port || !HOSTS.test(url.hostname) || url.href.length > 1000) return false;
  // Một máy chỉ nhận của người đăng nhập gần nhất
  db.run('INSERT INTO push_subscriptions (endpoint, user_id) VALUES (?, ?) ON CONFLICT(endpoint) DO UPDATE SET user_id = excluded.user_id', url.href, userId);
  db.run('DELETE FROM push_subscriptions WHERE user_id = ? AND rowid NOT IN (SELECT rowid FROM push_subscriptions WHERE user_id = ? ORDER BY rowid DESC LIMIT ?)', userId, userId, MAX_DEVICES);
  return true;
}
const remove = (endpoint, userId) => db.run('DELETE FROM push_subscriptions WHERE endpoint = ? AND user_id = ?', endpoint, userId);

async function send(endpoint) {
  const part = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const body = `${part({ typ: 'JWT', alg: 'ES256' })}.${part({ aud: new URL(endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: 'https://mtgeco.com' })}`;
  const sign = crypto.sign('sha256', Buffer.from(body), { key: crypto.createPrivateKey({ key: keys(), format: 'jwk' }), dsaEncoding: 'ieee-p1363' }).toString('base64url');
  const res = await fetch(endpoint, {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10000),
    headers: { TTL: '86400', Urgency: 'high', Authorization: `vapid t=${body}.${sign}, k=${publicKey()}` },
  });
  if (res.status === 404 || res.status === 410) db.run('DELETE FROM push_subscriptions WHERE endpoint = ?', endpoint); // người dùng đã tắt hoặc gỡ
  else if (!res.ok) throw new Error(`HTTP ${res.status}`);
}

/** Gom mọi thông báo trong vài giây thành một lần đẩy; đã đọc trong lúc chờ thì thôi */
const waiting = new Set();
async function flush() {
  const ids = [...waiting];
  waiting.clear();
  const rows = ids.filter((id) => db.get('SELECT 1 FROM notifications WHERE user_id = ? AND read_at IS NULL', id))
    .flatMap((id) => db.all('SELECT endpoint FROM push_subscriptions WHERE user_id = ?', id));
  await Promise.all(rows.map((r) => send(r.endpoint).catch((e) => console.error('Đẩy thông báo lỗi:', new URL(r.endpoint).hostname, e.message))));
}
function wake(userId) {
  if (!waiting.size) setTimeout(() => flush().catch((e) => console.error('Đẩy thông báo lỗi:', e.message)), DELAY).unref();
  waiting.add(userId);
}

/** Điều máy người nhận hiện ra: thông báo chưa đọc mới nhất */
function latest(userId) {
  const n = db.get('SELECT id, title, (SELECT COUNT(*) FROM notifications WHERE user_id = ? AND read_at IS NULL) AS total FROM notifications WHERE user_id = ? AND read_at IS NULL ORDER BY id DESC LIMIT 1', userId, userId);
  return n ? { title: n.total > 1 ? `${n.title} (và ${n.total - 1} thông báo khác)` : n.title, url: `/notifications/${n.id}` } : null;
}

module.exports = { publicKey, add, remove, wake, flush, latest };
