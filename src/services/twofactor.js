'use strict';
// Xác thực 2 bước (TOTP) cho tài khoản admin
const crypto = require('node:crypto');
const db = require('../db');
const totp = require('../lib/totp');
const password = require('../lib/password');
const { fail, audit } = require('./core');

const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
const normBackup = (c) => String(c || '').toLowerCase().replace(/[^0-9a-f]/g, '');
const user = (id) => db.get('SELECT * FROM users WHERE id = ?', id);

/** Bắt đầu bật 2FA: tạo khóa mới (chưa có hiệu lực cho tới khi nhập đúng một mã) */
function begin(userId) {
  const u = user(userId);
  if (u.totp_enabled) fail('Xác thực 2 bước đã được bật');
  const secret = totp.newSecret();
  db.run('UPDATE users SET totp_secret = ? WHERE id = ?', secret, userId);
  return { secret, uri: totp.uri(secret, u.email || u.code) };
}

/** Nhập đúng mã đầu tiên → bật 2FA, trả về 8 mã dự phòng (chỉ hiện một lần) */
function enable(userId, code) {
  const u = user(userId);
  if (u.totp_enabled) fail('Xác thực 2 bước đã được bật');
  if (!u.totp_secret) fail('Hãy bắt đầu cài đặt trước');
  const s = totp.verify(u.totp_secret, code);
  if (s === null) fail('Mã không đúng. Kiểm tra giờ trên điện thoại và thử lại.');
  const codes = Array.from({ length: 8 }, () => crypto.randomBytes(5).toString('hex'));
  db.run('UPDATE users SET totp_enabled = 1, totp_last_step = ?, totp_backup = ? WHERE id = ?', s, JSON.stringify(codes.map(sha)), userId);
  audit(userId, 'admin.2fa_enable', 'user', userId);
  return codes.map((c) => `${c.slice(0, 5)}-${c.slice(5)}`);
}

/** Kiểm tra mã đăng nhập: mã 6 số (mỗi mã dùng một lần) hoặc mã dự phòng (dùng xong bị xóa) */
function check(userId, input) {
  const u = user(userId);
  if (!u?.totp_enabled) return false;
  const s = totp.verify(u.totp_secret, input);
  if (s !== null && s > u.totp_last_step) { db.run('UPDATE users SET totp_last_step = ? WHERE id = ?', s, userId); return true; }
  const b = normBackup(input);
  const list = JSON.parse(u.totp_backup || '[]');
  if (b.length === 10 && list.includes(sha(b))) {
    db.run('UPDATE users SET totp_backup = ? WHERE id = ?', JSON.stringify(list.filter((h) => h !== sha(b))), userId);
    audit(userId, 'admin.2fa_backup_used', 'user', userId, { after: { left: list.length - 1 } });
    return true;
  }
  return false;
}

/** Tắt 2FA: cần mật khẩu và một mã hợp lệ */
function disable(userId, pass, code) {
  const u = user(userId);
  if (!u.totp_enabled) fail('Xác thực 2 bước chưa bật');
  if (!password.verify(pass || '', u.password_hash)) fail('Mật khẩu không đúng');
  if (!check(userId, code)) fail('Mã xác thực không đúng');
  db.run('UPDATE users SET totp_enabled = 0, totp_secret = NULL, totp_backup = NULL, totp_last_step = 0 WHERE id = ?', userId);
  audit(userId, 'admin.2fa_disable', 'user', userId);
}

const backupLeft = (userId) => JSON.parse(user(userId).totp_backup || '[]').length;

module.exports = { begin, enable, check, disable, backupLeft };
