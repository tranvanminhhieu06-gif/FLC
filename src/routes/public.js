'use strict';
const express = require('express');
const db = require('../db');
const accounts = require('../services/accounts');
const briefs = require('../services/briefs');
const { flash, requireLogin, back, act } = require('../middleware');
const { audit } = require('../services/core');
const throttle = require('../lib/throttle');
const members = require('../services/members');
const { bySlug } = require('../lib/crafts');
const twofactor = require('../services/twofactor');
const { LEGAL_DATE } = require('../lib/labels');

const router = express.Router();

function home(user) {
  if (!user) return '/';
  if (user.must_change_password) return '/account/password';
  if (accounts.needsVerification(user)) return '/fl/profile#verify';
  return { admin: '/admin', freelancer: '/fl', customer: '/customer' }[user.kind];
}
/** Chỉ cho phép redirect nội bộ */
const safeNext = (n) => (typeof n === 'string' && /^\/(?!\/)/.test(n) ? n : null);

router.get('/', (req, res) => {
  res.render('public/home', { title: 'mtgeco — Nền tảng kết nối dịch vụ minh bạch', briefs, members: members.list() });
});

/** Tất cả thành viên kèm số sao, lọc theo chức vụ */
router.get('/thanh-vien', (req, res) => {
  const craft = bySlug(req.query.nghe)?.name || null;
  res.render('public/members', { title: 'Chọn người làm dự án · mtgeco', craft, members: members.list({ craft }) });
});

router.post('/brief', act((req) => {
  briefs.create(req.body, req.ip);
  return '/#quick-order';
}, 'Đã ghi nhận yêu cầu. Đội ngũ Sales mtgeco sẽ liên hệ với bạn.'));

router.get('/login', (req, res) => {
  if (req.user) return res.redirect(home(req.user));
  res.render('public/login', { title: 'Đăng nhập · mtgeco', next: safeNext(req.query.next), identifier: '' });
});

const REMEMBER_MS = 30 * 24 * 3600 * 1000;

const LOGIN_MAX = 10, LOGIN_WINDOW = 15 * 60 * 1000;
router.post('/login', (req, res, next) => {
  const keys = [`ip:${req.ip}`, `id:${String(req.body.identifier || '').trim().toLowerCase()}`];
  if (throttle.blocked(keys[0], LOGIN_MAX * 3, LOGIN_WINDOW) || throttle.blocked(keys[1], LOGIN_MAX, LOGIN_WINDOW)) {
    return res.status(429).render('public/login', {
      title: 'Đăng nhập · mtgeco', next: safeNext(req.body.next), identifier: req.body.identifier || '',
      error: 'Đăng nhập sai quá nhiều lần, vui lòng thử lại sau 15 phút', remember: req.body.remember === '1',
    });
  }
  const user = accounts.login(req.body.identifier, req.body.password);
  if (!user) {
    keys.forEach((k) => throttle.fail(k));
    return res.status(401).render('public/login', {
      title: 'Đăng nhập · mtgeco', next: safeNext(req.body.next), identifier: req.body.identifier || '',
      error: 'Thông tin đăng nhập không đúng', remember: req.body.remember === '1',
    });
  }
  throttle.clear(keys[1]); // chỉ xóa bộ đếm của tài khoản; bộ đếm IP vẫn giữ để không thể tự reset bằng tài khoản của chính mình
  const remember = req.body.remember === '1';
  const next_ = safeNext(req.body.next);
  req.session.regenerate((err) => {
    if (err) return next(err);
    // Admin đã bật 2FA: mật khẩu đúng chưa đủ, chưa cấp phiên đăng nhập
    if (user.kind === 'admin' && user.totp_enabled) {
      req.session.pending2fa = { id: user.id, remember, next: next_, at: Date.now() };
      return res.redirect('/login/2fa');
    }
    finishLogin(req, res, user, remember, next_);
  });
});

function finishLogin(req, res, user, remember, next_) {
  req.session.uid = user.id;
  // Ghi nhớ: cookie sống 30 ngày (gia hạn mỗi lần dùng). Không ghi nhớ: cookie mất khi đóng trình duyệt.
  req.session.cookie.maxAge = remember ? REMEMBER_MS : null;
  audit(user.id, 'user.login', 'user', user.id, { after: { remember, twofa: !!user.totp_enabled } });
  res.redirect(next_ || home(user));
}

const pending = (req) => (req.session.pending2fa && Date.now() - req.session.pending2fa.at < 5 * 60 * 1000 ? req.session.pending2fa : null);

router.get('/login/2fa', (req, res) => {
  if (!pending(req)) return res.redirect('/login');
  res.render('public/login-2fa', { title: 'Xác thực 2 bước · mtgeco' });
});

router.post('/login/2fa', (req, res, next) => {
  const p = pending(req);
  if (!p) return res.redirect('/login');
  const key = `2fa:${p.id}`;
  const again = (error, status = 401) => res.status(status).render('public/login-2fa', { title: 'Xác thực 2 bước · mtgeco', error });
  if (throttle.blocked(key, 5, LOGIN_WINDOW)) return again('Nhập sai quá nhiều lần, vui lòng thử lại sau 15 phút', 429);
  if (!twofactor.check(p.id, req.body.code)) { throttle.fail(key); return again('Mã không đúng hoặc đã dùng rồi'); }
  throttle.clear(key);
  const user = db.get('SELECT * FROM users WHERE id = ?', p.id);
  req.session.regenerate((err) => {
    if (err) return next(err);
    finishLogin(req, res, user, p.remember, p.next);
  });
});

router.get('/forgot', (req, res) => res.render('public/forgot', { title: 'Quên mật khẩu · mtgeco', sent: false }));
router.post('/forgot', (req, res) => {
  accounts.requestPasswordReset(req.body.identifier);
  // Luôn trả lời giống nhau để không lộ tài khoản nào tồn tại
  res.render('public/forgot', { title: 'Quên mật khẩu · mtgeco', sent: true });
});

router.get('/account/password', requireLogin, (req, res) => res.render('account-password', { title: 'Đổi mật khẩu' }));
router.post('/account/password', requireLogin, act((req) => {
  accounts.changePassword(req.user.id, req.body.current, req.body.password, req.body.password2);
  return home(db.get('SELECT * FROM users WHERE id = ?', req.user.id));
}, 'Đã đổi mật khẩu'));

router.post('/logout', (req, res) => req.session.destroy(() => res.redirect('/')));

router.get('/dieu-khoan', (req, res) => res.render('public/terms', { title: 'Điều khoản sử dụng · mtgeco' }));
router.get('/chinh-sach-bao-mat', (req, res) => res.render('public/privacy', { title: 'Chính sách bảo mật · mtgeco' }));

const SIGNUP_MAX = 10, SIGNUP_WINDOW = 3600 * 1000;
/** Đăng ký từ web: chặn tạo tài khoản hàng loạt từ một mạng, bắt buộc đồng ý điều khoản và ghi lại bản đã đồng ý */
function signup(req, register) {
  const key = `signup:${req.ip}`;
  if (throttle.blocked(key, SIGNUP_MAX, SIGNUP_WINDOW)) return { errors: { agree: 'Mạng này vừa tạo quá nhiều tài khoản. Vui lòng thử lại sau 1 giờ hoặc gọi hotline 0338 725 103.' } };
  if (req.body.agree !== '1') return { errors: { agree: 'Cần đồng ý để tạo tài khoản' } };
  const result = register(req.body);
  if (!result.errors) {
    throttle.fail(key);
    audit(result.id, 'user.consent', 'user', result.id, { after: { terms: LEGAL_DATE } });
  }
  return result;
}

router.get('/register', (req, res) => res.render('public/register-choose', { title: 'Đăng ký · mtgeco' }));

router.get('/register/customer', (req, res) => res.render('public/register-customer', {
  title: 'Đăng ký khách hàng · mtgeco', v: { referrer_code: req.query.ref || '', next: safeNext(req.query.next) }, errors: {},
}));

router.post('/register/customer', (req, res, next) => {
  const result = signup(req, accounts.registerCustomer);
  if (result.errors) {
    return res.status(422).render('public/register-customer', { title: 'Đăng ký khách hàng · mtgeco', v: req.body, errors: result.errors });
  }
  req.session.regenerate((err) => {
    if (err) return next(err);
    req.session.uid = result.id;
    flash(req, 'success', `Đăng ký thành công. Mã khách hàng của bạn: ${result.code}. Bạn có thể gửi Order ngay bây giờ.`);
    res.redirect(safeNext(req.body.next) || '/customer');
  });
});

const renderFl = (req, res, errors) => res.status(422).render('public/register-freelancer', {
  title: 'Đăng ký Freelancer · mtgeco', v: { ...req.body, roles: [].concat(req.body?.roles || []) }, errors,
});

router.get('/register/freelancer', (req, res) => res.render('public/register-freelancer', {
  title: 'Đăng ký Freelancer · mtgeco', v: { roles: [] }, errors: {},
}));

router.post('/register/freelancer', (req, res, next) => {
  const result = signup(req, accounts.registerFreelancer);
  if (result.errors) return renderFl(req, res, result.errors);
  req.session.regenerate((e) => {
    if (e) return next(e);
    req.session.uid = result.id;
    flash(req, 'success', `Đăng ký thành công. Mã tài khoản: ${result.code}. Hãy nộp hồ sơ xác minh để M&T duyệt.`);
    res.redirect('/fl/profile#verify');
  });
});

/** Bảng trạng thái: mã cố định, tên hiển thị, ý nghĩa, ai được chuyển sang đâu */
router.get('/statuses', requireLogin, (req, res) => {
  const flow = require('../services/orderFlow');
  res.render('statuses', { title: 'Bảng trạng thái', EDGES: flow.EDGES, ACTORS: flow.ACTORS });
});

router.get('/notifications', requireLogin, (req, res) => {
  const items = db.all('SELECT * FROM notifications WHERE user_id = ? ORDER BY id DESC LIMIT 100', req.user.id);
  res.render('notifications', { title: 'Thông báo', items });
});
router.get('/notifications/:id', requireLogin, (req, res) => {
  const n = db.get('SELECT * FROM notifications WHERE id = ? AND user_id = ?', Number(req.params.id), req.user.id);
  if (!n) return res.redirect('/notifications');
  db.run("UPDATE notifications SET read_at = datetime('now') WHERE id = ? AND read_at IS NULL", n.id);
  res.redirect(safeNext(n.link) || '/notifications');
});
router.post('/notifications/read-all', requireLogin, (req, res) => {
  db.run("UPDATE notifications SET read_at = datetime('now') WHERE user_id = ? AND read_at IS NULL", req.user.id);
  res.redirect(back(req, '/notifications'));
});

module.exports = router;
