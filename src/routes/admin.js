'use strict';
const express = require('express');
const db = require('../db');
const accounts = require('../services/accounts');
const twofactor = require('../services/twofactor');
const totp = require('../lib/totp');
const assignment = require('../services/assignment');
const finance = require('../services/finance');
const commission = require('../services/commission');
const flow = require('../services/orderFlow');
const orders = require('../services/orders');
const reports = require('../services/reports');
const fmt = require('../lib/fmt');
const { fail, audit } = require('../services/core');
const { ROLES, RATE_KEYS, PAYMENT_KIND, ACCOUNT_STATUS } = require('../lib/labels');
const { sheet } = require('../lib/sheet');
const { requireKind, act } = require('../middleware');

const briefs = require('../services/briefs');
const bank = require('../lib/bank');
const site = require('../services/site');
const files = require('../services/files');
const { OVERDUE_SQL } = require('../lib/sla');
const router = express.Router();
router.use(requireKind('admin'));

/** Thuế, giảm trừ: bỏ trống là 0, ghi sai thì báo chứ không lặng lẽ coi là 0 */
const fee = (v) => { const n = fmt.parseMoney(v) ?? 0; if (Number.isNaN(n)) fail('Thuế và giảm trừ phải ghi đủ số, ví dụ 500.000'); return n; };

/** Form nhập % (có thể thập phân) → basis point */
const readRates = (body) => Object.fromEntries(RATE_KEYS.map((k) => [k, Math.round(Number(String(body[`rate_${k}`] ?? '').replace(',', '.')) * 100)]));

router.get('/', (req, res) => {
  const range = ['30', '90', '365'].includes(req.query.range) ? Number(req.query.range) : 90;
  res.render('admin/dashboard', { title: 'Bảng điều khiển M&T', range, d: reports.dashboard(range), briefs: briefs.open(), bankReady: !!bank.info(),
    overdue: db.get(`SELECT COUNT(*) AS n FROM orders o WHERE ${OVERDUE_SQL}`).n });
});

router.post('/briefs/:id/done', act((req) => {
  briefs.done(Number(req.params.id), req.user);
  return '/admin';
}, 'Đã đánh dấu yêu cầu là đã liên hệ.'));

/* ---------- Tài khoản ---------- */

router.get('/accounts', (req, res) => {
  const status = ['PENDING', 'NEEDS_INFO', 'ACTIVE', 'REJECTED', 'SUSPENDED'].includes(req.query.status) ? req.query.status : 'PENDING';
  const kind = ['customer', 'freelancer'].includes(req.query.kind) ? req.query.kind : null;
  const list = db.all(
    `SELECT u.*, (SELECT group_concat(role || ':' || status) FROM user_roles WHERE user_id = u.id) AS roles,
            f.member_code, c.company
       FROM users u LEFT JOIN freelancer_profiles f ON f.user_id = u.id LEFT JOIN customer_profiles c ON c.user_id = u.id
      WHERE u.kind <> 'admin' AND (u.status = ? OR EXISTS (SELECT 1 FROM user_roles r WHERE r.user_id = u.id AND r.status = 'PENDING' AND ? = 'PENDING') OR (u.locked_at IS NOT NULL AND ? = 'PENDING'))
        AND (? IS NULL OR u.kind = ?)
      ORDER BY u.id DESC`, status, status, status, kind, kind,
  );
  const counts = Object.fromEntries(db.all("SELECT status, COUNT(*) AS n FROM users WHERE kind <> 'admin' GROUP BY status").map((r) => [r.status, r.n]));
  // Tài khoản bị khóa đăng nhập cũng nằm trong tab Chờ duyệt
  counts.PENDING = (counts.PENDING || 0) + db.get("SELECT COUNT(*) AS n FROM users WHERE locked_at IS NOT NULL AND status <> 'PENDING'").n;
  res.render('admin/accounts', { title: 'Duyệt tài khoản', list, status, kind, counts });
});

router.get('/accounts/:id', (req, res) => {
  const u = db.get("SELECT * FROM users WHERE id = ? AND kind <> 'admin'", Number(req.params.id));
  if (!u) return res.redirect('/admin/accounts');
  const roles = db.all('SELECT * FROM user_roles WHERE user_id = ?', u.id);
  const fl = db.get('SELECT * FROM freelancer_profiles WHERE user_id = ?', u.id);
  const cu = db.get('SELECT c.*, r.code AS referrer_user_code FROM customer_profiles c LEFT JOIN users r ON r.id = c.referrer_id WHERE c.user_id = ?', u.id);
  const history = db.all("SELECT a.*, x.code AS actor_code FROM audit_logs a LEFT JOIN users x ON x.id = a.actor_id WHERE a.entity = 'user' AND a.entity_id = ? ORDER BY a.id DESC", u.id);
  const orderRows = u.kind === 'customer'
    ? db.all('SELECT id, code, title, status FROM orders WHERE customer_id = ? ORDER BY id DESC', u.id)
    : db.all("SELECT o.id, o.code, o.title, o.status, a.role, a.status AS a_status FROM order_assignments a JOIN orders o ON o.id = a.order_id WHERE a.user_id = ? ORDER BY a.id DESC", u.id);
  res.render('admin/account-detail', { title: `Hồ sơ ${u.code}`, u, roles, fl, cu, history, orderRows });
});

router.post('/accounts/:id/review', act((req) => {
  accounts.review(Number(req.params.id), req.user.id, { decision: req.body.decision, note: req.body.note, roles: req.body.roles });
  return `/admin/accounts/${req.params.id}`;
}, 'Đã cập nhật trạng thái tài khoản'));

/* ---------- Nội dung trang chủ ---------- */

router.get('/site', (req, res) => res.render('admin/site', { title: 'Nội dung trang chủ', s: site.get(), works: site.works(), missing: site.missing() }));
router.post('/site', act((req) => { site.save(req.user.id, req.body); return '/admin/site'; }, 'Đã lưu. Khách thấy ngay trên trang chủ.'));
router.post('/site/works', files.receive(['image'], { imagesOnly: ['image'], maxMB: 5 }), act((req) => { site.addWork(req.user.id, req.body, files.pick(req, 'image')); return '/admin/site'; }, 'Đã đăng dự án lên trang chủ'));
router.post('/site/works/:id/delete', act((req) => { site.removeWork(req.user.id, Number(req.params.id)); return '/admin/site'; }, 'Đã xóa dự án'));

/* ---------- Bảo mật tài khoản admin: xác thực 2 bước ---------- */

router.get('/security', (req, res) => {
  const u = db.get('SELECT totp_enabled, totp_secret FROM users WHERE id = ?', req.user.id);
  const setup = !u.totp_enabled && u.totp_secret ? { secret: u.totp_secret, uri: totp.uri(u.totp_secret, req.user.email || req.user.code) } : null;
  const codes = req.session.backupCodes; delete req.session.backupCodes; // chỉ hiện một lần
  res.render('admin/security', { title: 'Bảo mật tài khoản', enabled: !!u.totp_enabled, setup, codes, left: u.totp_enabled ? twofactor.backupLeft(req.user.id) : 0 });
});
router.post('/security/begin', act((req) => { twofactor.begin(req.user.id); return '/admin/security'; }));
router.post('/security/enable', act((req) => { req.session.backupCodes = twofactor.enable(req.user.id, req.body.code); return '/admin/security'; }, 'Đã bật xác thực 2 bước. Hãy lưu các mã dự phòng bên dưới.'));
router.post('/security/disable', act((req) => { twofactor.disable(req.user.id, req.body.password, req.body.code); return '/admin/security'; }, 'Đã tắt xác thực 2 bước'));

router.post('/accounts/:id/unlock', act((req) => {
  accounts.unlock(Number(req.params.id), req.user.id);
  return `/admin/accounts/${req.params.id}`;
}, 'Đã mở khóa đăng nhập'));

router.post('/accounts/:id/reset-password', act((req) => {
  req.tempPassword = accounts.resetPassword(Number(req.params.id), req.user.id);
  return `/admin/accounts/${req.params.id}`;
}, (req) => `Mật khẩu tạm: ${req.tempPassword} — hãy gửi cho người dùng qua kênh riêng. Họ sẽ phải đổi mật khẩu ở lần đăng nhập đầu tiên.`));

/* ---------- Order ---------- */

router.get('/orders', (req, res) => {
  const status = req.query.status || '';
  const q = (req.query.q || '').trim();
  const late = req.query.late === '1' ? 1 : 0;
  const list = db.all(
    `SELECT o.*, u.code AS customer_code, c.value,
            (SELECT u2.code FROM order_assignments a JOIN users u2 ON u2.id = a.user_id WHERE a.order_id = o.id AND a.role = 'ACCOUNT' AND a.status IN ('ACCEPTED','LOCKED')) AS account_code,
            (SELECT COALESCE(SUM(amount),0) FROM payments p WHERE p.order_id = o.id AND p.confirmed_at IS NOT NULL) AS collected
       FROM orders o JOIN users u ON u.id = o.customer_id LEFT JOIN contracts c ON c.order_id = o.id
      WHERE (? = '' OR o.status = ?) AND (? = '' OR o.code LIKE ? OR o.title LIKE ? OR u.code LIKE ?) AND (? = 0 OR ${OVERDUE_SQL})
      ORDER BY o.updated_at DESC LIMIT 300`, status, status, q, `%${q}%`, `%${q}%`, `%${q}%`, late,
  );
  const counts = Object.fromEntries(db.all('SELECT status, COUNT(*) AS n FROM orders GROUP BY status').map((r) => [r.status, r.n]));
  res.render('admin/orders', { title: 'Quản lý Order', list, status, q, counts, late });
});

const orderAct = (path, fn, msg) => router.post(`/orders/:id/${path}`, act((req) => {
  const id = Number(req.params.id);
  fn(req, id);
  return `/orders/${id}`;
}, msg));

orderAct('approve-plan', (req, id) => assignment.approvePlan(id, req.user.id, readRates(req.body)), 'Đã duyệt — nhân sự và tỷ lệ đã được khóa, nhóm làm việc đã tạo');
orderAct('return-plan', (req, id) => assignment.returnPlan(id, req.user.id, req.body.note), 'Đã trả phương án về Account');
orderAct('reject-service', (req, id) => orders.rejectService(id, req.user.id, req.body.reason), 'Đã từ chối cung cấp dịch vụ cho Order');
orderAct('deposit-exception', (req, id) => orders.depositException(id, req.user.id, req.body.reason), 'Đã phê duyệt ngoại lệ đặt cọc');
orderAct('reconcile', (req, id) => {
  const n = commission.reconcile({ orderId: id, adminId: req.user.id });
  if (!n) fail('Không có dòng nào được tạo');
}, 'Đã đối soát và tạo các dòng hoa hồng chờ duyệt');
orderAct('complete', (req, id) => flow.transition(id, 'COMPLETED', req.user.id, 'M&T xác nhận hoàn tất đối soát'), 'Order đã hoàn tất');
orderAct('close', (req, id) => flow.transition(id, 'CLOSED', req.user.id, 'Đóng Order — thu hồi quyền truy cập workspace của freelancer'), 'Đã đóng Order');
orderAct('assign', (req, id) => {
  if (!Object.hasOwn(ROLES, req.body.role || '') || ['MT', 'DEV'].includes(req.body.role)) fail('Vai trò không hợp lệ');
  if (!req.body.reason) fail('Cần lý do khi M&T phân công trực tiếp');
  assignment.adminAssign(id, req.user.id, Number(req.body.user_id), req.body.role, Math.round(Number(req.body.share_pct || 100) * 100), req.body.reason);
}, 'Đã phân công');
orderAct('assignments/:aid/revoke', (req, id) => {
  const a = db.get('SELECT order_id FROM order_assignments WHERE id = ?', Number(req.params.aid));
  if (a?.order_id !== id) fail('Phân công không thuộc Order này');
  assignment.revoke(Number(req.params.aid), req.user.id, req.body.reason);
}, 'Đã thu hồi phân công');
orderAct('allocations', (req, id) => commission.adjustAllocations({ orderId: id, adminId: req.user.id, rates: readRates(req.body), reason: req.body.reason }), 'Đã điều chỉnh tỷ lệ (áp dụng cho các đợt chưa đối soát)');
orderAct('refund', (req, id) => finance.recordRefund({ orderId: id, adminId: req.user.id, amount: fmt.parseMoney(req.body.amount), tax: fee(req.body.tax), deductions: fee(req.body.deductions), reason: req.body.reason }), 'Đã ghi nhận hoàn tiền');
orderAct('record-payment', (req, id) => {
  const pid = finance.declarePayment({ orderId: id, actorId: req.user.id, kind: req.body.kind, amount: fmt.parseMoney(req.body.amount), method: req.body.method, ref: req.body.ref, note: 'M&T ghi nhận trực tiếp' });
  finance.confirmPayment({ paymentId: pid, adminId: req.user.id, tax: fee(req.body.tax), deductions: fee(req.body.deductions) });
}, 'Đã ghi nhận và xác nhận khoản thu');

/* ---------- Tài chính ---------- */

router.get('/finance', (req, res) => {
  const pendingPayments = db.all(
    `SELECT p.*, o.code, o.title, c.value, c.deposit_amount, u.code AS customer_code FROM payments p
       JOIN orders o ON o.id = p.order_id JOIN users u ON u.id = o.customer_id LEFT JOIN contracts c ON c.order_id = o.id
      WHERE p.status = 'DECLARED' ORDER BY p.id`,
  );
  const toReconcile = db.all(
    `SELECT o.id, o.code, o.title, o.status, COUNT(p.id) AS n, SUM(p.amount - p.tax - p.deductions) AS net
       FROM payments p JOIN orders o ON o.id = p.order_id
      WHERE p.status = 'CONFIRMED' AND EXISTS (SELECT 1 FROM revenue_allocations r WHERE r.order_id = o.id)
      GROUP BY o.id ORDER BY o.id`,
  );
  const pendingCommissions = db.all(
    `SELECT c.*, o.code, u.code AS user_code, u.full_name FROM commissions c
       JOIN orders o ON o.id = c.order_id JOIN users u ON u.id = c.user_id
      WHERE c.status = 'PENDING_APPROVAL' ORDER BY c.order_id, c.payment_id, c.role`,
  );
  // Đã duyệt, chưa vào kỳ. Dòng thuộc Order còn tranh chấp mở chưa đủ điều kiện đưa vào kỳ thanh toán.
  const approved = db.all(
    `WITH lines AS (
       SELECT c.user_id, c.amount,
              EXISTS (SELECT 1 FROM disputes d WHERE d.order_id = c.order_id AND d.status = 'OPEN') AS blocked
         FROM commissions c WHERE c.status = 'APPROVED' AND c.payout_id IS NULL
     )
     SELECT u.id, u.code, u.full_name,
            SUM(CASE WHEN l.blocked = 0 THEN l.amount ELSE 0 END) AS ready, SUM(CASE WHEN l.blocked = 0 THEN 1 ELSE 0 END) AS n,
            SUM(CASE WHEN l.blocked = 1 THEN l.amount ELSE 0 END) AS blocked
       FROM lines l JOIN users u ON u.id = l.user_id GROUP BY u.id ORDER BY ready DESC`,
  );
  const scheduled = db.all(
    `SELECT p.*, u.code, u.full_name, f.bank_name, f.bank_account, f.bank_holder, (SELECT COUNT(*) FROM commissions c WHERE c.payout_id = p.id) AS n
       FROM payouts p JOIN users u ON u.id = p.user_id LEFT JOIN freelancer_profiles f ON f.user_id = u.id
      WHERE p.status = 'SCHEDULED' ORDER BY p.period, p.id`,
  );
  const payouts = db.all("SELECT p.*, u.code, u.full_name FROM payouts p JOIN users u ON u.id = p.user_id WHERE p.status = 'PAID' ORDER BY p.paid_at DESC LIMIT 30");
  const period = new Date().toISOString().slice(0, 7);
  res.render('admin/finance', { title: 'Tài chính & đối soát', pendingPayments, toReconcile, pendingCommissions, approved, scheduled, payouts, period });
});

router.post('/payments/:id/confirm', act((req) => {
  finance.confirmPayment({
    paymentId: Number(req.params.id), adminId: req.user.id, amount: fmt.parseMoney(req.body.amount),
    tax: fee(req.body.tax), deductions: fee(req.body.deductions),
  });
}, 'Đã xác nhận thực thu'));
router.post('/payments/:id/reject', act((req) => finance.rejectPayment({ paymentId: Number(req.params.id), adminId: req.user.id, reason: req.body.reason }), 'Đã từ chối khoản báo chuyển'));
router.post('/commissions/approve', act((req) => {
  const ids = [].concat(req.body.ids || []).map(Number).filter(Boolean);
  if (!ids.length) fail('Chọn ít nhất một dòng');
  commission.approve({ ids, adminId: req.user.id });
}, 'Đã ghi nhận M&T duyệt — dòng chuyển "Đã duyệt" khi freelancer cũng xác nhận'));
router.post('/commissions/:id/dismiss', act((req) => commission.dismissObjection({ id: Number(req.params.id), adminId: req.user.id, reason: req.body.reason }), 'Đã giữ nguyên số tiền — chờ freelancer xác nhận lại'));
router.post('/commissions/:id/void', act((req) => commission.voidLine({ id: Number(req.params.id), adminId: req.user.id, reason: req.body.reason }), 'Đã hủy dòng hoa hồng'));
router.post('/payouts', act((req) => commission.schedulePayout({ userId: Number(req.body.user_id), adminId: req.user.id, period: req.body.period }), 'Đã đưa vào kỳ thanh toán'));
router.post('/payouts/:id/paid', act((req) => commission.markPaid({ payoutId: Number(req.params.id), adminId: req.user.id, ref: req.body.ref }), 'Đã ghi nhận chi trả'));

/* ---------- Cấu hình tỷ lệ ---------- */

router.get('/rates', (req, res) => {
  const history = db.all('SELECT p.*, u.code AS by_code FROM rate_policies p LEFT JOIN users u ON u.id = p.created_by ORDER BY p.id DESC');
  const candidates = db.all("SELECT id, code, full_name, kind FROM users WHERE status = 'ACTIVE' AND kind <> 'customer' ORDER BY kind, id");
  res.render('admin/rates', { title: 'Cấu hình tỷ lệ doanh thu', policy: commission.activePolicy(), history, candidates, devUserId: commission.devUserId() });
});
router.post('/rates/dev', act((req) => {
  commission.setDevUser({ adminId: req.user.id, userId: Number(req.body.user_id) || null, reason: req.body.reason });
  return '/admin/rates';
}, 'Đã cập nhật người nhận phần Coder web — áp dụng cho các đợt đối soát từ bây giờ'));
router.post('/rates', act((req) => {
  commission.setPolicy({ adminId: req.user.id, name: req.body.name || `Chính sách ${new Date().toLocaleDateString('vi-VN')}`, rates: readRates(req.body), reason: req.body.reason });
  return '/admin/rates';
}, 'Đã áp dụng chính sách mới — các Order đã khóa giữ nguyên tỷ lệ cũ'));

/* ---------- Khiếu nại ---------- */

router.get('/disputes', (req, res) => {
  const list = db.all(
    `SELECT d.*, o.code, o.title AS order_title, u.code AS by_code, u.kind AS by_kind FROM disputes d
       JOIN orders o ON o.id = d.order_id JOIN users u ON u.id = d.raised_by ORDER BY d.status = 'OPEN' DESC, d.id DESC`,
  );
  res.render('admin/disputes', { title: 'Khiếu nại & tranh chấp', list });
});
router.post('/disputes/:id', act((req) => {
  orders.resolveDispute(Number(req.params.id), req.user.id, { status: req.body.status, resolution: req.body.resolution });
  return '/admin/disputes';
}, 'Đã xử lý yêu cầu'));

/* ---------- Báo cáo & nhật ký ---------- */

/* ---------- Sổ theo dõi ---------- */

const TX_KIND = { ...PAYMENT_KIND, payout: 'Chi freelancer' };
router.get('/ledger', (req, res) => {
  const period = Object.hasOwn(reports.PERIODS, req.query.period || '') ? req.query.period : 'all';
  const q = String(req.query.q || '').trim().slice(0, 100);
  res.render('admin/ledger', {
    title: 'Sổ theo dõi', period, q, PERIODS: reports.PERIODS, TX_KIND, t: reports.totals(period),
    customers: reports.customers(q), prospects: reports.prospects(), transactions: reports.transactions(period),
  });
});

/** Tải bảng về máy. Có thông tin cá nhân của khách nên mỗi lần tải đều ghi nhật ký. */
const download = (path, name, build) => router.get(path, (req, res) => {
  audit(req.user.id, 'export', name, null);
  res.type('text/csv; charset=utf-16le').set('Cache-Control', 'no-store')
    .attachment(`mtgeco-${name}-${new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10)}.csv`).send(build(req));
});
download('/ledger/khach-hang.csv', 'khach-hang', () => sheet(
  ['Mã', 'Họ tên', 'Doanh nghiệp', 'Điện thoại', 'Email', 'MST', 'Địa chỉ', 'Trạng thái', 'Số đơn', 'Doanh số đã ký', 'Đã thu', 'Còn nợ', 'Đơn gần nhất'],
  reports.customers().map((c) => [c.code, c.full_name, c.company, c.phone, c.email, c.tax_code, c.address, ACCOUNT_STATUS[c.status].label, c.orders, c.signed, c.paid, c.outstanding, c.last_order ? fmt.date(c.last_order) : '']),
));
download('/ledger/thu-chi.csv', 'thu-chi', (req) => sheet(
  ['Thời gian', 'Loại', 'Đơn', 'Mã người', 'Họ tên', 'Số tiền', 'Mã giao dịch'],
  reports.transactions(Object.hasOwn(reports.PERIODS, req.query.period || '') ? req.query.period : 'all').map((x) => [fmt.dateTime(x.at), TX_KIND[x.kind], x.order_code, x.user_code, x.full_name, x.amount, x.ref]),
));

router.get('/reports', (req, res) => res.render('admin/reports', { title: 'Báo cáo', r: reports.full() }));

router.get('/audit', (req, res) => {
  const entity = String(req.query.entity || ''), before = Number(req.query.before) || 0, SIZE = 50;
  const list = db.all(
    `SELECT a.*, u.code AS actor_code FROM audit_logs a LEFT JOIN users u ON u.id = a.actor_id
      WHERE (? = '' OR a.entity = ?) AND (? = 0 OR a.id < ?) ORDER BY a.id DESC LIMIT ?`, entity, entity, before, before, SIZE + 1,
  );
  const older = list.length > SIZE ? list[SIZE - 1].id : null; // dòng thứ 51 chỉ để biết còn trang sau
  res.render('admin/audit', { title: 'Nhật ký hệ thống', list: list.slice(0, SIZE), entity, before, older });
});

module.exports = router;
