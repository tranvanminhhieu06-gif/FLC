'use strict';
/**
 * Tắt xác thực 2 bước của một admin khi mất cả điện thoại lẫn mã dự phòng.
 *   node scripts/reset-2fa.js --email admin@x.com
 * Cần quyền chạy lệnh trên máy chủ (cPanel Terminal) — người ngoài không thể tự làm việc này qua web.
 */
const db = require('../src/db');
const i = process.argv.indexOf('--email');
const email = String(process.argv[i + 1] || '').trim().toLowerCase();
if (i < 0 || !email) { console.error('Lỗi: cần --email'); process.exit(1); }
const r = db.run("UPDATE users SET totp_enabled = 0, totp_secret = NULL, totp_backup = NULL, totp_last_step = 0 WHERE kind = 'admin' AND lower(email) = ?", email);
console.log(r.changes ? `Đã tắt 2FA cho ${email}. Hãy đăng nhập và bật lại.` : `Không tìm thấy admin ${email}`);
