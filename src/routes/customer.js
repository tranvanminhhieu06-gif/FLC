'use strict';
const express = require('express');
const db = require('../db');
const orders = require('../services/orders');
const files = require('../services/files');
const fmt = require('../lib/fmt');
const members = require('../services/members');
const { validate, titleFrom } = require('../lib/orderForm');
const { requireKind, act, flash } = require('../middleware');
const { FlowError, fail } = require('../services/core');

const router = express.Router();
router.use(requireKind('customer'));

router.get('/', (req, res) => {
  const list = db.all(
    `SELECT o.*, c.value FROM orders o LEFT JOIN contracts c ON c.order_id = o.id
      WHERE o.customer_id = ? ORDER BY o.id DESC`, req.user.id,
  );
  const stats = {
    active: list.filter((o) => !['DRAFT', 'COMPLETED', 'CLOSED', 'CANCELLED'].includes(o.status)).length,
    waiting: list.filter((o) => ['QUOTED', 'AWAITING_DEPOSIT', 'DEMO', 'PREVIEW', 'AWAITING_PAYMENT', 'ACCEPTANCE'].includes(o.status)).length,
    done: list.filter((o) => ['COMPLETED', 'CLOSED'].includes(o.status)).length,
    spent: db.get("SELECT COALESCE(SUM(p.amount),0) AS s FROM payments p JOIN orders o ON o.id = p.order_id WHERE o.customer_id = ? AND p.confirmed_at IS NOT NULL", req.user.id).s,
  };
  res.render('customer/dashboard', { title: 'Tổng quan · Khách hàng', list, stats });
});

function readForm(body) {
  return {
    title: titleFrom(body.title, body.description),
    service_type: body.service_type,
    description: (body.description || '').trim(),
    goals: body.goals,
    deliverables: body.deliverables,
    budget: fmt.parseMoney(body.budget),
    billing: body.billing === 'monthly' ? 'monthly' : 'once',
    deadline: body.billing === 'monthly' ? null : body.deadline || null, // theo tháng thì không có hạn
    contact_info: body.contact_info,
    invoice_info: body.invoice_info,
    preferred_id: members.pick(body.preferred),
  };
}
const refs = files.receive([{ name: 'refs', maxCount: 8 }]);

/** Ai đang phụ trách từng Order của khách. Chỉ lộ tên + mã + vai trò: không email, SĐT, ngân hàng, tỷ lệ chia. */
const WAITING = {
  DRAFT: 'Bản nháp — bạn chưa gửi cho M&T.',
  PENDING_INTAKE: 'Đang chờ một Sales tiếp nhận Order của bạn.',
  CONSULTING: 'Sales đang tư vấn và chuẩn bị báo giá cho bạn.',
  QUOTED: 'Chờ bạn xem và phản hồi báo giá.',
  REJECTED: 'Báo giá bị từ chối hoặc Order chưa được nhận — M&T/Sales sẽ liên hệ.',
  AWAITING_DEPOSIT: 'Chờ bạn đặt cọc, sau đó M&T xác nhận.',
  DEPOSITED: 'Đã nhận cọc — Account đang ghép đội thực hiện.',
  MATCHING: 'Account đang ghép đội thực hiện.',
  PENDING_MATCH_APPROVAL: 'M&T đang duyệt đội thực hiện.',
  IN_PROGRESS: 'Đội đang thực hiện.',
  IN_REVIEW: 'Đội đang kiểm duyệt nội bộ trước khi gửi bạn.',
  DEMO: 'Chờ bạn xem bản demo.',
  PREVIEW: 'Chờ bạn xem bản preview.',
  AWAITING_PAYMENT: 'Chờ bạn thanh toán phần còn lại.',
  ACCEPTANCE: 'Chờ bạn ký biên bản nghiệm thu.',
  RECONCILIATION: 'M&T đang đối soát.',
  COMPLETED: 'Hoàn tất.', CLOSED: 'Đã đóng.', CANCELLED: 'Đã hủy.',
};
router.get('/staff', (req, res) => {
  const list = db.all('SELECT * FROM orders WHERE customer_id = ? ORDER BY id DESC', req.user.id).map((o) => ({
    ...o,
    waiting: WAITING[o.status] || '',
    team: db.all(
      `SELECT a.role, a.is_primary, a.status, COALESCE(a.responded_at, a.created_at) AS since, u.full_name, u.code
         FROM order_assignments a JOIN users u ON u.id = a.user_id
        WHERE a.order_id = ? AND a.role <> 'REFERRER' AND a.status IN ('ACCEPTED','LOCKED')
        ORDER BY CASE a.role WHEN 'SALES' THEN 1 WHEN 'ACCOUNT' THEN 2 WHEN 'PM' THEN 3 ELSE 4 END, a.id`, o.id,
    ),
  }));
  res.render('customer/staff', { title: 'Nhân sự phụ trách', list });
});

router.use('/orders', (req, res, next) => { res.locals.members = members.list(); next(); });
/** Thông tin khách đã nhập ở Order trước (hoặc trong hồ sơ doanh nghiệp) để khỏi gõ lại */
function known(userId) {
  const last = (col) => db.get(`SELECT ${col} AS v FROM orders WHERE customer_id = ? AND ${col} <> '' ORDER BY id DESC LIMIT 1`, userId)?.v;
  const p = db.get('SELECT company, tax_code, address FROM customer_profiles WHERE user_id = ?', userId) || {};
  const company = p.company || p.tax_code ? [p.company, p.tax_code && `MST ${p.tax_code}`, p.address].filter(Boolean).join('\n') : '';
  return { contact_info: last('contact_info'), invoice_info: last('invoice_info') || company };
}

router.get('/orders/new', (req, res) => {
  const filled = known(req.user.id);
  res.render('customer/order-form', { title: 'Đăng Order', v: { preferred: req.query.tv, ...filled }, errors: {}, order: null, prefilled: !!(filled.contact_info || filled.invoice_info) });
});

router.post('/orders', refs, (req, res, next) => {
  const data = readForm(req.body);
  const errors = validate(data);
  if (Object.keys(errors).length) return res.status(422).render('customer/order-form', { title: 'Đăng Order', v: req.body, errors, order: null });
  let id;
  try {
    id = orders.create(req.user.id, data, false);
    for (const f of files.pickAll(req, 'refs')) orders.addAttachment(id, req.user.id, f);
    files.keep(req);
    if (req.body.intent === 'submit') orders.submitOrder(id, req.user.id);
  } catch (e) {
    if (!(e instanceof FlowError)) return next(e);
    flash(req, 'warn', `Đã lưu bản nháp. ${e.message}`);
    return res.redirect(id ? `/orders/${id}` : '/customer');
  }
  flash(req, 'success', req.body.intent === 'submit' ? 'Đã gửi Order — bộ phận Sales sẽ liên hệ bạn sớm.' : 'Đã lưu bản nháp.');
  res.redirect(`/orders/${id}`);
});

router.get('/orders/:id/edit', (req, res) => {
  const order = db.get('SELECT * FROM orders WHERE id = ? AND customer_id = ?', Number(req.params.id), req.user.id);
  if (!order || !orders.EDITABLE.includes(order.status)) return res.redirect('/customer');
  res.render('customer/order-form', { title: `Sửa ${order.code}`, v: { ...order, preferred: res.locals.members.find((m) => m.id === order.preferred_id)?.code }, errors: {}, order });
});

router.post('/orders/:id', refs, (req, res, next) => {
  const id = Number(req.params.id);
  const data = readForm(req.body);
  const errors = validate(data);
  const order = db.get('SELECT * FROM orders WHERE id = ? AND customer_id = ?', id, req.user.id);
  if (!order) return res.redirect('/customer');
  if (Object.keys(errors).length) return res.status(422).render('customer/order-form', { title: `Sửa ${order.code}`, v: req.body, errors, order });
  act(() => {
    orders.update(id, req.user.id, data);
    for (const f of files.pickAll(req, 'refs')) orders.addAttachment(id, req.user.id, f);
    if (req.body.intent === 'submit' && order.status === 'DRAFT') orders.submitOrder(id, req.user.id);
    return `/orders/${id}`;
  }, order.status !== 'DRAFT' ? 'Đã lưu thay đổi' : req.body.intent === 'submit' ? 'Đã gửi Order' : 'Đã lưu bản nháp')(req, res, next);
});

router.get('/profile', (req, res) => {
  const profile = db.get('SELECT * FROM customer_profiles WHERE user_id = ?', req.user.id) || {};
  res.render('customer/profile', { title: 'Hồ sơ khách hàng', profile });
});

const MAX = { full_name: [100, 'Họ tên'], company: [150, 'Doanh nghiệp'], tax_code: [20, 'Mã số thuế'], address: [300, 'Địa chỉ'] };
router.post('/profile', act((req) => {
  for (const [k, [n, label]] of Object.entries(MAX)) if (String(req.body[k] || '').length > n) fail(`${label} tối đa ${n} ký tự`);
  db.run('UPDATE users SET full_name = ? WHERE id = ?', req.body.full_name, req.user.id);
  db.run('UPDATE customer_profiles SET company = ?, tax_code = ?, address = ? WHERE user_id = ?',
    req.body.company, req.body.tax_code, req.body.address, req.user.id);
  return '/customer/profile';
}, 'Đã cập nhật hồ sơ'));

module.exports = router;
