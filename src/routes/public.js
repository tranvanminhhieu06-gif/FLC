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
const google = require('../lib/google');
const push = require('../services/push');
const site = require('../services/site');
const files = require('../services/files');
const crypto = require('node:crypto');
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
  res.render('public/home', { title: 'mtgeco — Nền tảng kết nối dịch vụ minh bạch', briefs, members: members.list(), site: site.get(), works: site.works() });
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
  if (!user || user.locked) {
    // Tài khoản đã khóa không tính vào bộ đếm theo tài khoản, để mở khóa xong là vào được ngay
    (user ? keys.slice(0, 1) : keys).forEach((k) => throttle.fail(k));
    return res.status(401).render('public/login', {
      title: 'Đăng nhập · mtgeco', next: safeNext(req.body.next), identifier: req.body.identifier || '', locked: !!user,
      error: user ? 'Tài khoản đã bị khóa vì nhập sai mật khẩu quá 5 lần. Vui lòng chờ M&T mở khóa hoặc gọi 0338 725 103' : 'Thông tin đăng nhập không đúng', remember: req.body.remember === '1',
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

const PASSWORD_AT = { admin: '/admin/security', freelancer: '/fl/profile', customer: '/customer/profile' };
router.get('/account/password', requireLogin, (req, res) => (req.user.must_change_password
  ? res.render('account-password', { title: 'Đặt mật khẩu mới' }) : res.redirect(`${PASSWORD_AT[req.user.kind]}#mat-khau`)));
router.post('/account/password', requireLogin, act((req) => {
  accounts.changePassword(req.user.id, req.body.current, req.body.password, req.body.password2, req.sessionID);
  return req.user.must_change_password ? home(db.get('SELECT * FROM users WHERE id = ?', req.user.id)) : PASSWORD_AT[req.user.kind];
}, 'Đã đổi mật khẩu'));

router.post('/logout', (req, res) => {
  if (req.user && req.session.push) push.remove(req.session.push, req.user.id); // máy này không nhận thông báo của người đã thoát
  req.session.destroy(() => res.redirect('/'));
});

/** Ảnh dự án trên trang chủ: ai cũng xem được. Mỗi ảnh một mã, không bao giờ đổi nội dung */
router.get('/du-an/:id', (req, res, next) => {
  const w = db.get('SELECT image_file FROM works WHERE id = ?', Number(req.params.id));
  if (!w) return next();
  res.sendFile(files.absolute(w.image_file), { maxAge: '7d' });
});

router.get('/dieu-khoan', (req, res) => res.render('public/terms', { title: 'Điều khoản sử dụng · mtgeco', site: site.get() }));
router.get('/chinh-sach-bao-mat', (req, res) => res.render('public/privacy', { title: 'Chính sách bảo mật · mtgeco', site: site.get() }));

const SIGNUP_MAX = 10, SIGNUP_WINDOW = 3600 * 1000;
/** Đăng ký từ web: chặn tạo tài khoản hàng loạt từ một mạng, bắt buộc đồng ý điều khoản và ghi lại bản đã đồng ý */
function signup(req, input, register) {
  const key = `signup:${req.ip}`;
  if (throttle.blocked(key, SIGNUP_MAX, SIGNUP_WINDOW)) return { errors: { agree: 'Mạng này vừa tạo quá nhiều tài khoản. Vui lòng thử lại sau 1 giờ hoặc gọi hotline 0338 725 103.' } };
  if (input.agree !== '1') return { errors: { agree: 'Cần đồng ý để tạo tài khoản' } };
  const result = register(input);
  if (!result.errors) {
    throttle.fail(key);
    audit(result.id, 'user.consent', 'user', result.id, { after: { terms: LEGAL_DATE } });
  }
  return result;
}

router.get('/register', (req, res) => res.render('public/register-choose', { title: 'Đăng ký · mtgeco' }));

const customerForm = (res, v, errors = {}) => res.status(Object.keys(errors).length ? 422 : 200).render('public/register-customer', { title: 'Đăng ký khách hàng · mtgeco', v, errors });
router.get('/register/customer', (req, res) => customerForm(res, { referrer_code: req.query.ref || '', next: safeNext(req.query.next) }));

router.post('/register/customer', (req, res, next) => {
  const result = signup(req, req.body, (input) => accounts.registerCustomer(input));
  if (result.errors) return customerForm(res, req.body, result.errors);
  welcome(req, res, next, result, req.body.next);
});

function welcome(req, res, next, { id, code }, next_) {
  req.session.regenerate((err) => {
    if (err) return next(err);
    req.session.uid = id;
    flash(req, 'success', `Đăng ký thành công. Mã khách hàng của bạn: ${code}. Bạn có thể gửi Order ngay bây giờ.`);
    res.redirect(safeNext(next_) || '/customer');
  });
}

/* ---------- Khách hàng đăng nhập / đăng ký bằng Google ---------- */
const googleReturn = (req) => `${req.protocol}://${req.get('host')}/auth/google/callback`;
const googleOnly = (req, res, next) => (google.enabled() ? next() : next('router'));

router.post('/auth/google', googleOnly, (req, res) => {
  const b = req.body;
  if (b.signup === '1' && b.agree !== '1') return customerForm(res, b, { agree: 'Cần đồng ý để tạo tài khoản' });
  const { url, keys } = google.start(googleReturn(req));
  // Phần khách đã điền ở form đăng ký đi theo sang tài khoản mới
  const form = Object.fromEntries(['agree', 'next', 'full_name', 'phone', 'company', 'tax_code', 'address', 'referrer_code'].map((k) => [k, typeof b[k] === 'string' ? b[k] : '']));
  req.session.google = { ...keys, form, at: Date.now() };
  res.redirect(url);
});

router.get('/auth/google/callback', googleOnly, async (req, res, next) => {
  const p = req.session.google;
  delete req.session.google; // mỗi lượt chỉ dùng một lần
  const again = (message) => { flash(req, 'danger', message); res.redirect('/login'); };
  if (!p || p.state !== req.query.state || Date.now() - p.at > 10 * 60 * 1000) return again('Lượt đăng nhập Google đã hết hạn. Vui lòng bấm lại nút Google.');
  if (typeof req.query.code !== 'string') return again('Bạn chưa hoàn tất đăng nhập với Google.');
  try {
    const g = await google.profile(req.query.code, googleReturn(req), p);
    const user = db.get('SELECT * FROM users WHERE google_sub = ?', g.sub);
    if (user) return req.session.regenerate((err) => (err ? next(err) : finishLogin(req, res, user, false, safeNext(p.form.next))));
    // Không tự nối vào tài khoản có sẵn: email lúc đăng ký thường chưa được xác minh, người khác có thể đã tạo trước và giữ mật khẩu
    if (db.get('SELECT 1 FROM users WHERE email = ?', g.email.toLowerCase())) return again(`${g.email} đã có tài khoản. Vui lòng đăng nhập bằng mật khẩu.`);
    if (p.form.agree !== '1') return customerForm(res, p.form, { agree: 'Email Google này chưa có tài khoản. Hãy đồng ý điều khoản rồi bấm lại nút Google để tạo.' });
    const pass = `${crypto.randomBytes(24).toString('base64url')}a1`; // không ai biết: tài khoản này chỉ vào bằng Google
    const result = signup(req, { ...p.form, full_name: p.form.full_name || g.name, email: g.email, password: pass, password2: pass }, (input) => accounts.registerCustomer(input, g.sub));
    if (result.errors) return customerForm(res, p.form, result.errors);
    welcome(req, res, next, result, p.form.next);
  } catch (e) {
    console.error('Đăng nhập Google lỗi:', e.message);
    again('Chưa kết nối được với Google. Vui lòng thử lại hoặc dùng mật khẩu.');
  }
});

const renderFl = (req, res, errors) => res.status(422).render('public/register-freelancer', {
  title: 'Đăng ký Freelancer · mtgeco', v: { ...req.body, roles: [].concat(req.body?.roles || []) }, errors,
});

router.get('/register/freelancer', (req, res) => res.render('public/register-freelancer', {
  title: 'Đăng ký Freelancer · mtgeco', v: { roles: [] }, errors: {},
}));

router.post('/register/freelancer', (req, res, next) => {
  const result = signup(req, req.body, accounts.registerFreelancer);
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

/* Thông báo đẩy: trình duyệt gọi bằng fetch, trả mã trạng thái chứ không chuyển trang */
router.get('/push/latest', (req, res) => (req.user ? res.json(push.latest(req.user.id)) : res.sendStatus(401)));
router.post('/push', (req, res) => {
  if (!req.user) return res.sendStatus(401);
  if (!push.add(req.user.id, req.body.endpoint)) return res.sendStatus(400);
  req.session.push = req.body.endpoint;
  res.sendStatus(204);
});
router.post('/push/off', (req, res) => {
  if (!req.user) return res.sendStatus(401);
  push.remove(String(req.body.endpoint), req.user.id);
  res.sendStatus(204);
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
