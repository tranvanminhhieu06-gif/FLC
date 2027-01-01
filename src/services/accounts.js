'use strict';
const db = require('../db');
const { clean: cleanCrafts } = require('../lib/crafts');
const { fail, audit, notify, notifyAdmins, nextCode } = require('./core');
const password = require('../lib/password');
const { FREELANCER_ROLES } = require('../lib/labels');
const { isDate, tooLong } = require('../lib/form');

const EMAIL_RE = /^(?=.{5,254}$)[a-z0-9._%+-]+@([a-z0-9-]+\.)+[a-z]{2,}$/;
const PHONE_RE = /^(0|\+84)\d{9,10}$/;
const MEMBER_RE = /^[A-Za-z0-9_.-]{3,32}$/;

function normPhone(p) { return p ? String(p).trim().replace(/(?!^)[\s.-]/g, '') : null; }
function normEmail(e) { return e ? String(e).trim().toLowerCase() : null; }

function checkCredentials({ email, phone, pass }) {
  const errors = {};
  if (!email && !phone) errors.email = 'Cần Gmail hoặc số điện thoại';
  if (email && !EMAIL_RE.test(email)) errors.email = 'Email không hợp lệ';
  if (phone && !PHONE_RE.test(phone)) errors.phone = 'Số điện thoại không hợp lệ (VD: 0912345678)';
  if (!password.isStrong(pass)) errors.password = 'Mật khẩu từ 8 tới 200 ký tự, gồm chữ và số';
  if (email && db.get('SELECT 1 FROM users WHERE email = ?', email)) errors.email = 'Email đã được đăng ký';
  if (phone && db.get('SELECT 1 FROM users WHERE phone = ?', phone)) errors.phone = 'Số điện thoại đã được đăng ký';
  return errors;
}

/** Bước 1 — Customer: SĐT/Gmail + mật khẩu (+ mã người giới thiệu nếu có). googleSub chỉ nhận từ Google, không bao giờ từ form */
function registerCustomer(input, googleSub = null) {
  const email = normEmail(input.email);
  const phone = normPhone(input.phone);
  const errors = { ...tooLong(input, { company: 150, tax_code: 20, address: 300 }), ...checkCredentials({ email, phone, pass: input.password }) };
  if (input.password !== input.password2) errors.password2 = 'Mật khẩu nhập lại không khớp';
  if (String(input.full_name || '').length > 100) errors.full_name = 'Họ tên tối đa 100 ký tự';
  let referrer = null;
  if (input.referrer_code) {
    referrer = db.get(
      "SELECT u.id FROM freelancer_profiles f JOIN users u ON u.id = f.user_id JOIN user_roles r ON r.user_id = u.id AND r.role = 'REFERRER' AND r.status = 'ACTIVE' WHERE lower(f.member_code) = lower(?) OR u.code = upper(?)",
      input.referrer_code.trim(), input.referrer_code.trim(),
    );
    if (!referrer) errors.referrer_code = 'Mã người giới thiệu không tồn tại hoặc chưa được kích hoạt';
  }
  if (Object.keys(errors).length) return { errors };
  return db.tx(() => {
    const code = nextCode('CUS');
    const r = db.run(
      'INSERT INTO users (code, kind, email, phone, password_hash, full_name, google_sub, status) VALUES (?, \'customer\', ?, ?, ?, ?, ?, \'ACTIVE\')',
      code, email, phone, password.hash(input.password), input.full_name || null, googleSub,
    );
    const id = r.lastInsertRowid;
    db.run('INSERT INTO customer_profiles (user_id, company, tax_code, address, referrer_code, referrer_id) VALUES (?, ?, ?, ?, ?, ?)',
      id, input.company, input.tax_code, input.address, input.referrer_code || null, referrer?.id);
    if (referrer) {
      const contact = email || phone;
      const lead = db.get("SELECT id FROM leads WHERE referrer_id = ? AND customer_id IS NULL AND (contact = ? OR contact = ?) LIMIT 1", referrer.id, email, phone);
      if (lead) db.run("UPDATE leads SET status = 'CONVERTED', customer_id = ? WHERE id = ?", id, lead.id);
      else db.run("INSERT INTO leads (referrer_id, name, contact, status, customer_id) VALUES (?, ?, ?, 'CONVERTED', ?)", referrer.id, input.full_name || code, contact, id);
      notify(referrer.id, `Khách hàng mới đăng ký bằng mã của bạn: ${code}`, '/fl/referrals');
    }
    audit(id, 'user.register', 'user', id, { after: { code, kind: 'customer' } });
    notifyAdmins(`Khách hàng mới đăng ký: ${code}`, `/admin/accounts/${id}`);
    return { id, code };
  });
}

/** Bước 1 — Freelancer: thông tin cá nhân + chọn một hoặc nhiều vai trò. CV, CCCD, ngân hàng nộp sau khi đăng nhập (submitVerification) */
function registerFreelancer(input) {
  const email = normEmail(input.email);
  const phone = normPhone(input.phone);
  const errors = { ...tooLong(input, { skills: 5000, experience: 5000, portfolio: 5000 }), ...checkCredentials({ email, phone, pass: input.password }) };
  if (!email) errors.email = 'Freelancer cần Gmail';
  if (!phone) errors.phone = 'Freelancer cần số điện thoại';
  if (input.password !== input.password2) errors.password2 = 'Mật khẩu nhập lại không khớp';
  if (!input.full_name) errors.full_name = 'Cần họ và tên';
  else if (String(input.full_name).length > 100) errors.full_name = 'Họ tên tối đa 100 ký tự';
  const dob = new Date(input.dob);
  if (!input.dob) errors.dob = 'Cần ngày sinh';
  else if (!isDate(input.dob) || input.dob < '1920') errors.dob = 'Ngày sinh không hợp lệ';
  else if (dob > new Date(Date.now() - 18 * 365.25 * 864e5)) errors.dob = 'Cần đủ 18 tuổi để làm freelancer';
  if (!MEMBER_RE.test(input.member_code || '')) errors.member_code = '3–32 ký tự: chữ, số, dấu . _ -';
  else if (db.get('SELECT 1 FROM freelancer_profiles WHERE lower(member_code) = lower(?)', input.member_code)) errors.member_code = 'Mã thành viên đã có người dùng';
  const roles = [].concat(input.roles || []).filter((r) => FREELANCER_ROLES.includes(r));
  if (!roles.length) errors.roles = 'Chọn ít nhất một vai trò';
  if (Object.keys(errors).length) return { errors };
  return db.tx(() => {
    const code = nextCode('FL');
    const r = db.run(
      "INSERT INTO users (code, kind, email, phone, password_hash, full_name) VALUES (?, 'freelancer', ?, ?, ?, ?)",
      code, email, phone, password.hash(input.password), input.full_name,
    );
    const id = r.lastInsertRowid;
    db.run(
      `INSERT INTO freelancer_profiles (user_id, dob, member_code, skills, experience, portfolio, service_types)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      id, input.dob, input.member_code, input.skills, input.experience, input.portfolio,
      cleanCrafts(input.service_types).join(', '),
    );
    for (const role of roles) db.run('INSERT INTO user_roles (user_id, role) VALUES (?, ?)', id, role);
    audit(id, 'user.register', 'user', id, { after: { code, kind: 'freelancer', roles } });
    notifyAdmins(`Freelancer mới đăng ký: ${code} (${roles.join(', ')}), chưa nộp hồ sơ xác minh`, `/admin/accounts/${id}`);
    return { id, code };
  });
}

/** Freelancer đã nộp CV và tài khoản ngân hàng chưa. CCCD không bắt buộc ở giai đoạn đầu (nộp thì phải đủ hai mặt) */
function isVerified(userId) {
  const p = db.get('SELECT * FROM freelancer_profiles WHERE user_id = ?', userId);
  return Boolean(p && p.cv_file && p.bank_name && p.bank_account);
}

/**
 * Freelancer nộp hồ sơ xác minh sau khi đăng nhập: lần đầu cần CV và ngân hàng, CCCD tùy chọn.
 * Khi M&T yêu cầu bổ sung: nộp lại CV/CCCD, tệp không chọn thì giữ bản cũ; ngân hàng không đổi được ở đây.
 */
function submitVerification(userId, input, files) {
  const u = db.get('SELECT * FROM users WHERE id = ?', userId);
  const old = db.get('SELECT * FROM freelancer_profiles WHERE user_id = ?', userId);
  const again = isVerified(userId);
  if (again && u.status !== 'NEEDS_INFO') fail('Hồ sơ xác minh đã nộp. Cần thay đổi, vui lòng liên hệ M&T.');
  let bank = [old.bank_name, old.bank_account, old.bank_holder];
  if (again) {
    if (!files.cv && !files.id_front && !files.id_back) fail('Chọn ít nhất một tệp để nộp lại');
  } else {
    bank = [input.bank_name, input.bank_account, input.bank_holder].map((v) => String(v || '').trim());
    if (!files.cv) fail('Cần tải lên CV');
    if (!files.id_front !== !files.id_back) fail('Ảnh CCCD cần đủ mặt trước và mặt sau, hoặc bỏ trống cả hai');
    if (!bank[0] || !bank[1]) fail('Cần ngân hàng và số tài khoản');
    bank[2] ||= u.full_name;
  }
  db.tx(() => {
    db.run('UPDATE freelancer_profiles SET cv_file = ?, id_front_file = ?, id_back_file = ?, bank_name = ?, bank_account = ?, bank_holder = ? WHERE user_id = ?',
      files.cv?.path ?? old.cv_file, files.id_front?.path ?? old.id_front_file, files.id_back?.path ?? old.id_back_file, ...bank, userId);
    if (u.status === 'NEEDS_INFO') db.run("UPDATE users SET status = 'PENDING' WHERE id = ?", userId);
    const sent = Object.keys(files).filter((k) => files[k]);
    audit(userId, again ? 'user.verification_resubmit' : 'user.verification_submit', 'user', userId, { after: { files: sent } });
    notifyAdmins(again ? `${u.code} đã nộp lại CV/CCCD` : `Hồ sơ freelancer chờ duyệt: ${u.code}`, `/admin/accounts/${userId}`);
  });
  // Tệp bị thay thế: xóa khỏi kho sau khi ghi CSDL, không để lại CCCD mồ côi
  const { absolute } = require('./files');
  for (const [key, col] of [['cv', 'cv_file'], ['id_front', 'id_front_file'], ['id_back', 'id_back_file']]) {
    if (files[key] && old[col]) require('node:fs').unlink(absolute(old[col]), () => {});
  }
}

/** Chỉ ép xác minh với tài khoản chưa được duyệt; tài khoản ACTIVE (kể cả do script tạo) không bị đẩy về form */
function needsVerification(u) {
  return u.kind === 'freelancer' && u.status !== 'ACTIVE' && !isVerified(u.id);
}

/** Bổ sung CCCD sau khi đã được duyệt: chỉ khi chưa có CCCD; muốn sửa bản đã nộp thì liên hệ M&T */
function addIdCard(userId, files) {
  const old = db.get('SELECT * FROM freelancer_profiles WHERE user_id = ?', userId);
  if (old.id_front_file || old.id_back_file) fail('Bạn đã nộp CCCD. Cần thay đổi, vui lòng liên hệ M&T.');
  if (!files.id_front || !files.id_back) fail('Cần đủ ảnh CCCD mặt trước và mặt sau');
  db.tx(() => {
    db.run('UPDATE freelancer_profiles SET id_front_file = ?, id_back_file = ? WHERE user_id = ?', files.id_front.path, files.id_back.path, userId);
    audit(userId, 'user.id_card_add', 'user', userId, { after: { files: ['id_front', 'id_back'] } });
    notifyAdmins(`${db.get('SELECT code FROM users WHERE id = ?', userId).code} đã bổ sung CCCD`, `/admin/accounts/${userId}`);
  });
}

/** Mật khẩu đã đổi: mọi máy khác đang đăng nhập phải đăng nhập lại */
const endSessions = (userId, keep = '') => db.run("DELETE FROM sessions WHERE json_extract(sess, '$.uid') = ? AND sid <> ?", userId, keep);

/** Người dùng tự đổi mật khẩu (cần mật khẩu hiện tại). sid: phiên đang dùng, được giữ lại */
function changePassword(userId, current, next, next2, sid) {
  const u = db.get('SELECT * FROM users WHERE id = ?', userId);
  if (!password.verify(current || '', u.password_hash)) fail('Mật khẩu hiện tại không đúng');
  if (!password.isStrong(next)) fail('Mật khẩu mới từ 8 tới 200 ký tự, gồm chữ và số');
  if (next !== next2) fail('Mật khẩu nhập lại không khớp');
  if (next === current) fail('Mật khẩu mới phải khác mật khẩu hiện tại');
  db.run('UPDATE users SET password_hash = ?, must_change_password = 0 WHERE id = ?', password.hash(next), userId);
  endSessions(userId, sid);
  audit(userId, 'user.password_change', 'user', userId);
}

/** Quên mật khẩu: chỉ báo cho M&T (không tiết lộ tài khoản có tồn tại hay không). Admin tự khôi phục bằng scripts/create-user.js */
function requestPasswordReset(identifier) {
  const id = String(identifier || '').trim();
  const u = id && db.get("SELECT * FROM users WHERE kind <> 'admin' AND (email = ? OR phone = ?)", normEmail(id), normPhone(id));
  if (!u) return;
  const title = `${u.code} quên mật khẩu, cần cấp lại`;
  const link = `/admin/accounts/${u.id}`;
  // Tránh spam: đã có thông báo chưa đọc giống hệt thì không tạo thêm
  if (db.get("SELECT 1 FROM notifications n JOIN users a ON a.id = n.user_id WHERE a.kind = 'admin' AND n.title = ? AND n.read_at IS NULL", title)) return;
  notifyAdmins(title, link);
}

/** M&T cấp mật khẩu tạm (trả về để đọc cho người dùng); người dùng bị buộc đổi ở lần đăng nhập kế tiếp */
function resetPassword(userId, adminId) {
  const u = db.get("SELECT * FROM users WHERE id = ? AND kind <> 'admin'", userId);
  if (!u) fail('Không tìm thấy tài khoản');
  const alpha = 'abcdefghjkmnpqrstuvwxyz', digits = '23456789';
  const rnd = (set, n) => Array.from({ length: n }, () => set[require('node:crypto').randomInt(set.length)]).join('');
  const temp = `${rnd(alpha, 6)}${rnd(digits, 3)}${rnd(alpha.toUpperCase(), 2)}`;
  db.run('UPDATE users SET password_hash = ?, must_change_password = 1, failed_logins = 0, locked_at = NULL WHERE id = ?', password.hash(temp), userId);
  endSessions(userId);
  audit(adminId, 'user.password_reset', 'user', userId);
  return temp;
}

// Nhân viên sai quá số lần này thì khóa, chờ M&T mở. Khách và admin không bị khóa (khóa admin là không ai mở được)
const MAX_WRONG = 5;

/** Trả về user, null nếu sai, hoặc { locked: true } nếu tài khoản đang bị khóa (không cho biết mật khẩu đúng hay sai) */
function login(identifier, pass) {
  const id = String(identifier || '').trim();
  const user = db.get('SELECT * FROM users WHERE email = ? OR phone = ?', normEmail(id), normPhone(id));
  if (!user) return null;
  if (user.locked_at) return { locked: true };
  if (!password.verify(pass || '', user.password_hash)) return user.kind === 'freelancer' ? countWrong(user) : null;
  if (user.failed_logins) db.run('UPDATE users SET failed_logins = 0 WHERE id = ?', user.id);
  return user;
}

function countWrong(user) {
  return db.tx(() => {
    db.run('UPDATE users SET failed_logins = failed_logins + 1 WHERE id = ?', user.id);
    if (user.failed_logins + 1 <= MAX_WRONG) return null;
    db.run("UPDATE users SET locked_at = datetime('now') WHERE id = ?", user.id);
    audit(null, 'user.locked', 'user', user.id, { reason: `Sai mật khẩu quá ${MAX_WRONG} lần` });
    notifyAdmins(`${user.code} bị khóa đăng nhập do sai mật khẩu quá ${MAX_WRONG} lần`, `/admin/accounts/${user.id}`);
    return { locked: true };
  });
}

/** M&T mở khóa đăng nhập */
function unlock(userId, adminId) {
  const r = db.run('UPDATE users SET failed_logins = 0, locked_at = NULL WHERE id = ? AND locked_at IS NOT NULL', userId);
  if (!r.changes) fail('Tài khoản này không bị khóa');
  audit(adminId, 'user.unlock', 'user', userId);
}

/** Bước 2 — M&T duyệt / yêu cầu bổ sung / từ chối / tạm dừng; gán vai trò */
function review(userId, adminId, { decision, note, roles }) {
  const map = { approve: 'ACTIVE', info: 'NEEDS_INFO', reject: 'REJECTED', suspend: 'SUSPENDED' };
  const status = map[decision];
  if (!status) fail('Quyết định không hợp lệ');
  if (decision !== 'approve' && !note) fail('Cần ghi lý do để người dùng biết');
  db.tx(() => {
    const u = db.get('SELECT * FROM users WHERE id = ?', userId);
    if (!u || u.kind === 'admin') fail('Không tìm thấy tài khoản', 404);
    if (decision === 'approve' && u.kind === 'freelancer' && !isVerified(userId)) fail('Freelancer chưa nộp đủ CV và tài khoản ngân hàng nên chưa thể duyệt');
    db.run("UPDATE users SET status = ?, status_note = ?, approved_by = ?, approved_at = datetime('now') WHERE id = ?", status, note || null, adminId, userId);
    if (u.kind === 'freelancer') {
      const granted = new Set([].concat(roles || []));
      if (decision === 'approve' && !granted.size) fail('Cần gán ít nhất một vai trò khi duyệt freelancer');
      for (const r of db.all('SELECT role, status FROM user_roles WHERE user_id = ?', userId)) {
        const next = decision === 'approve' ? (granted.has(r.role) ? 'ACTIVE' : 'REJECTED') : r.status;
        if (next !== r.status) db.run("UPDATE user_roles SET status = ?, approved_by = ?, approved_at = datetime('now') WHERE user_id = ? AND role = ?", next, adminId, userId, r.role);
      }
    }
    audit(adminId, `user.${decision}`, 'user', userId, { before: { status: u.status }, after: { status, roles }, reason: note });
    const text = { approve: 'Tài khoản đã được duyệt', info: `Cần bổ sung hồ sơ: ${note}`, reject: `Tài khoản bị từ chối: ${note}`, suspend: `Tài khoản tạm dừng: ${note}` }[decision];
    notify(userId, text, u.kind === 'freelancer' ? '/fl/profile' : '/customer/profile');
    // Sales đang tư vấn khách mới cần biết để gửi báo giá
    if (decision === 'approve' && u.kind === 'customer') {
      for (const a of db.all("SELECT DISTINCT a.user_id, o.id, o.code FROM order_assignments a JOIN orders o ON o.id = a.order_id WHERE o.customer_id = ? AND o.status = 'CONSULTING' AND a.role IN ('SALES', 'ACCOUNT') AND a.status = 'ACCEPTED'", userId)) {
        notify(a.user_id, `${a.code}: khách đã được duyệt, có thể gửi báo giá`, `/orders/${a.id}`);
      }
    }
  });
}

/** Freelancer xin thêm vai trò (M&T duyệt lại) */
function requestRole(userId, role) {
  if (!FREELANCER_ROLES.includes(role)) fail('Vai trò không hợp lệ');
  const r = db.get('SELECT status FROM user_roles WHERE user_id = ? AND role = ?', userId, role);
  if (r?.status === 'ACTIVE' || r?.status === 'PENDING') fail('Vai trò này đã có hoặc đang chờ duyệt');
  if (r) db.run("UPDATE user_roles SET status = 'PENDING' WHERE user_id = ? AND role = ?", userId, role);
  else db.run('INSERT INTO user_roles (user_id, role) VALUES (?, ?)', userId, role);
  notifyAdmins(`Freelancer xin thêm vai trò ${role}`, `/admin/accounts/${userId}`);
}

/** Đặt (stored = tên tệp đã lưu) hoặc xóa (null) ảnh đại diện. Tệp cũ bị xóa khỏi kho sau khi ghi CSDL. */
function setAvatar(userId, stored) {
  const files = require('./files');
  if (stored && !files.isImage(stored)) fail('Ảnh không hợp lệ — chỉ nhận PNG, JPG hoặc WebP');
  const before = db.get('SELECT avatar_file FROM users WHERE id = ?', userId)?.avatar_file;
  db.run('UPDATE users SET avatar_file = ? WHERE id = ?', stored, userId);
  audit(userId, stored ? 'user.avatar_set' : 'user.avatar_remove', 'user', userId);
  if (before && before !== stored) require('node:fs').unlink(files.absolute(before), () => {});
}

module.exports = { needsVerification, addIdCard, changePassword, requestPasswordReset, resetPassword, unlock, registerCustomer, registerFreelancer, isVerified, submitVerification, login, review, requestRole, setAvatar, normEmail, normPhone };
