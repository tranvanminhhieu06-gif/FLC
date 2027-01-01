'use strict';
const crypto = require('node:crypto');
const db = require('./db');
const { FlowError } = require('./services/core');
const accounts = require('./services/accounts');
const commission = require('./services/commission');
const fmt = require('./lib/fmt');
const labels = require('./lib/labels');
const { CRAFTS, parse } = require('./lib/crafts');
const sla = require('./lib/sla');
const { icon } = require('./lib/icons');
const google = require('./lib/google');
const push = require('./services/push');

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/** Badge từ một bảng nhãn trong labels.js */
function badge(map, key) {
  const item = map[key] || { label: key, tone: 'neutral' };
  const title = item.desc ? ` title="${esc((item.code ? item.code + ' · ' : '') + item.desc)}"` : '';
  return `<span class="badge ${item.tone}"${title}>${esc(item.label)}</span>`;
}

/** id ô nhập, không trùng trong một trang: ô đầu là f_<name>, các ô cùng tên sau đó là f_<name>_2, _3… */
function fieldIds() {
  const used = {};
  return (name) => { used[name] = (used[name] || 0) + 1; return used[name] === 1 ? `f_${name}` : `f_${name}_${used[name]}`; };
}

function loadUser(req, res, next) {
  if (req.session.uid) {
    const u = db.get('SELECT * FROM users WHERE id = ?', req.session.uid);
    if (!u) delete req.session.uid;
    else {
      const roles = db.all('SELECT role, status FROM user_roles WHERE user_id = ?', u.id);
      u.roles = roles.filter((r) => r.status === 'ACTIVE').map((r) => r.role);
      u.allRoles = roles;
      if (u.kind === 'freelancer') u.crafts = parse(db.get('SELECT service_types FROM freelancer_profiles WHERE user_id = ?', u.id)?.service_types);
      u.needsVerification = accounts.needsVerification(u);
      u.isDev = u.kind === 'freelancer' && commission.devUserId() === u.id;
      // Đã mở đúng trang mà thông báo dẫn tới thì coi như đã đọc
      if (req.method === 'GET') db.run("UPDATE notifications SET read_at = datetime('now') WHERE user_id = ? AND read_at IS NULL AND (link = ? OR substr(link, 1, ?) IN (?, ?))", u.id, req.path, req.path.length + 1, `${req.path}#`, `${req.path}?`);
      u.unread = db.get('SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND read_at IS NULL', u.id).n;
      req.user = u;
      if (u.kind === 'admin') res.set('Cache-Control', 'no-store'); // đăng xuất rồi bấm Quay lại không xem được trang quản trị
    }
  }
  // Token CSRF chỉ được tạo khi trang thật sự có form — khách vãng lai/crawler không sinh phiên mới
  const csrfToken = () => (req.session.csrf ||= crypto.randomBytes(24).toString('hex'));
  Object.assign(res.locals, {
    user: req.user || null, csrf: csrfToken, path: req.path, fmt, sla, L: labels, CRAFTS, icon, esc, badge, fieldId: fieldIds(), googleLogin: google.enabled(), pushKey: push.publicKey,
    flash: req.session.flash || [], title: 'mtgeco',
  });
  delete req.session.flash;
  next();
}

/** CSRF: form thường gửi _csrf trong body; form multipart gửi trong query (?_csrf=) vì body được parse sau */
function csrf(req, res, next) {
  if (req.method !== 'POST') return next();
  const sent = req.body?._csrf ?? req.query._csrf;
  const a = typeof sent === 'string' ? Buffer.from(sent) : null;
  const b = Buffer.from(req.session.csrf || '');
  const ok = a && b.length > 0 && a.length === b.length && crypto.timingSafeEqual(a, b);
  if (!ok) return res.status(403).render('error', { title: 'Phiên hết hạn', message: 'Phiên làm việc đã hết hạn. Vui lòng tải lại trang và thử lại.' });
  next();
}

/** Tài khoản bị tạm dừng/từ chối chỉ được xem, không được thao tác */
function blockInactive(req, res, next) {
  if (req.method === 'POST' && req.user && ['SUSPENDED', 'REJECTED'].includes(req.user.status) && req.path !== '/logout') {
    flash(req, 'danger', `Tài khoản đang ở trạng thái "${labels.ACCOUNT_STATUS[req.user.status].label}" nên không thể thao tác. Vui lòng liên hệ M&T.`);
    return res.redirect(back(req));
  }
  next();
}

/** Sau khi M&T cấp lại mật khẩu: chỉ cho đổi mật khẩu hoặc đăng xuất cho tới khi đổi xong */
function forceNewPassword(req, res, next) {
  if (!req.user?.must_change_password || ['/account/password', '/logout'].includes(req.path) || req.path.startsWith('/static/')) return next();
  res.redirect('/account/password');
}

function flash(req, type, message) {
  (req.session.flash ||= []).push({ type, message });
}

/** Quay về trang trước (chỉ cùng origin) */
function back(req, fallback = '/') {
  const ref = req.get('Referer');
  try {
    if (ref) {
      const u = new URL(ref);
      if (u.host === req.get('host')) return u.pathname + u.search + u.hash;
    }
  } catch { /* bỏ qua */ }
  return fallback;
}

const requireLogin = (req, res, next) => (req.user ? next() : res.redirect('/login?next=' + encodeURIComponent(req.originalUrl)));

const requireKind = (...kinds) => (req, res, next) => {
  if (!req.user) return res.redirect('/login?next=' + encodeURIComponent(req.originalUrl));
  if (!kinds.includes(req.user.kind)) return res.status(403).render('error', { title: 'Không có quyền', message: 'Bạn không có quyền truy cập trang này.' });
  next();
};

const requireActive = (req, res, next) => {
  if (req.user?.status === 'ACTIVE' || req.user?.kind === 'admin') return next();
  flash(req, 'warn', 'Tài khoản của bạn đang chờ M&T duyệt — tính năng này sẽ mở sau khi được duyệt.');
  res.redirect(req.user?.kind === 'freelancer' ? '/fl/profile' : '/customer');
};

/**
 * Bọc handler POST: lỗi nghiệp vụ → flash + quay lại trang trước.
 * fn trả về đường dẫn để redirect (hoặc tự gửi response).
 */
const act = (fn, success) => (req, res, next) => {
  try {
    const to = fn(req, res);
    req.uploadKept = true; // handler thành công → tệp đã được ghi nhận
    if (res.headersSent) return;
    if (success) flash(req, 'success', typeof success === 'function' ? success(req) : success);
    res.redirect(to || back(req));
  } catch (err) {
    if (err instanceof FlowError || err.expose) {
      flash(req, 'danger', err.message);
      return res.redirect(back(req));
    }
    next(err);
  }
};

module.exports = { loadUser, csrf, blockInactive, forceNewPassword, flash, back, requireLogin, requireKind, requireActive, act, esc, badge, fieldIds };
