'use strict';
// "Việc của tôi": gom mọi việc một nhân viên phải làm vào một danh sách, mỗi việc một nút
const db = require('../db');
const briefs = require('./briefs');
const orders = require('./orders');
const { dueAt, isLate, isOverdue } = require('../lib/sla');
const { ROLES } = require('../lib/labels');
const fmt = require('../lib/fmt');

const WORKING = ['IN_PROGRESS', 'IN_REVIEW', 'DEMO', 'PREVIEW'];
const WAITING = {
  QUOTED: 'Chờ khách trả lời báo giá', AWAITING_DEPOSIT: 'Chờ khách đặt cọc', DEPOSITED: 'Chờ Account ghép đội', MATCHING: 'Đang ghép đội',
  PENDING_MATCH_APPROVAL: 'Chờ M&T duyệt đội', IN_PROGRESS: 'Đội đang làm', IN_REVIEW: 'Chờ kiểm duyệt nội bộ', DEMO: 'Chờ khách xem demo',
  PREVIEW: 'Chờ khách xem preview', AWAITING_PAYMENT: 'Chờ khách trả phần còn lại', ACCEPTANCE: 'Chờ khách ký nghiệm thu',
  RECONCILIATION: 'Chờ M&T đối soát', REJECTED: 'Báo giá bị từ chối', CONSULTING: 'Sales đang tư vấn', PENDING_INTAKE: 'Chờ Sales tiếp nhận',
};

/** Việc của người này trong một Order đang tham gia; rỗng nghĩa là đang chờ người khác */
function forOrder(user, o, roles) {
  const has = (...r) => r.some((x) => roles.includes(x));
  const at = (title, button, hash) => ({ title, button, href: `/orders/${o.id}#${hash}` });
  const s = o.status;
  if (has('SALES', 'ACCOUNT')) {
    if (s === 'CONSULTING') return [at('Tư vấn khách và gửi báo giá', 'Lập báo giá', 'quotes')];
    if (s === 'REJECTED' && o.rejected_by !== 'admin') return [at('Khách từ chối báo giá, cần gửi báo giá mới', 'Báo giá lại', 'quotes')];
  }
  if (s === 'DEPOSITED' && has('ACCOUNT')) return [at('Khách đã cọc, bắt đầu ghép đội', 'Ghép đội', 'team')];
  if (s === 'MATCHING' && (has('ACCOUNT') || (o.needs_pm && has('PM')))) return [at('Mời người và gửi phương án cho M&T', 'Ghép đội', 'team')];
  if (!WORKING.includes(s)) return [];
  const list = [];
  const d = db.all('SELECT kind, review_status, submitted_by FROM deliverables WHERE order_id = ?', o.id);
  if (d.some((x) => x.review_status === 'PENDING') && orders.isReviewer(o.id, user)) list.push(at('Có sản phẩm chờ bạn kiểm duyệt', 'Kiểm duyệt', 'deliverables'));
  if (has('PROJECT')) {
    // Khách đã gửi yêu cầu chỉnh sửa: dẫn thẳng tới các chỗ được ghim
    const fix = s === 'IN_PROGRESS' && db.get(`SELECT d.id, COUNT(*) AS n FROM review_comments c JOIN deliverables d ON d.id = c.deliverable_id
      WHERE d.order_id = ? AND c.resolved_at IS NULL GROUP BY d.id ORDER BY d.id DESC LIMIT 1`, o.id);
    if (fix) list.push({ title: `Có ${fix.n} góp ý cần sửa trên bản nháp`, button: 'Xem góp ý', href: `/orders/${o.id}/review/${fix.id}` });
    const tasks = db.all("SELECT title, due_date FROM tasks WHERE order_id = ? AND assignee_id = ? AND status IN ('TODO', 'DOING') ORDER BY due_date IS NULL, due_date", o.id, user.id);
    for (const t of tasks) list.push({ ...at(t.title, 'Làm và nộp', 'tasks'), due: t.due_date });
    if (!tasks.length) {
      // Khách chỉ nghiệm thu được khi đã có file gốc, nên xem demo xong vẫn phải nhắc nộp file gốc
      if (s === 'IN_PROGRESS') list.push(at('Làm và nộp sản phẩm', 'Nộp sản phẩm', 'deliverables'));
      else if (s !== 'IN_REVIEW' && !d.some((x) => x.kind === 'final' && x.review_status !== 'CHANGES')) list.push(at('Khách đang xem bản demo, cần nộp file gốc', 'Nộp file gốc', 'deliverables'));
    }
  }
  return list;
}

/** @returns {{ todo: object[], waiting: object[] }} todo: việc cần làm, quá hạn lên đầu; waiting: Order đang chờ người khác */
function forStaff(user) {
  const todo = [], waiting = [];
  if (user.status !== 'ACTIVE') return { todo, waiting };
  const roles = user.roles;

  if (roles.includes('SALES')) {
    for (const b of briefs.forSales(user.id)) {
      todo.push({
        title: b.taken_by ? `Gọi cho ${b.name || 'khách'}` : `Khách cần tư vấn: ${b.service}`, contact: b.contact,
        sub: `${b.taken_by ? `${b.service} · ` : ''}${b.budget}${b.note ? ` · ${b.note}` : ''}`,
        late: isLate(b.created_at), by: dueAt(b.created_at),
        post: `/fl/briefs/${b.id}/${b.taken_by ? 'done' : 'take'}`, button: b.taken_by ? 'Đã liên hệ xong' : 'Nhận liên hệ',
      });
    }
    for (const o of db.all("SELECT * FROM orders WHERE status = 'PENDING_INTAKE' ORDER BY submitted_at")) {
      todo.push({ title: `Đơn mới: ${o.title}`, code: o.code, view: `/orders/${o.id}`, service: o.service_type, sub: `${o.service_type} · ${o.budget ? fmt.vnd(o.budget) : 'chưa nêu ngân sách'}`, late: isLate(o.submitted_at), by: dueAt(o.submitted_at), post: `/fl/opportunities/${o.id}/claim`, role: 'SALES', button: 'Nhận đơn' });
    }
  }
  if (roles.includes('ACCOUNT')) {
    for (const o of db.all(`SELECT * FROM orders o WHERE status IN ('CONSULTING','QUOTED','REJECTED','CONTRACT_SIGNED','AWAITING_DEPOSIT','DEPOSITED','MATCHING')
        AND NOT EXISTS (SELECT 1 FROM order_assignments a WHERE a.order_id = o.id AND a.role = 'ACCOUNT' AND a.status IN ('ACCEPTED','LOCKED')) ORDER BY updated_at`)) {
      todo.push({ title: `Đơn cần Account: ${o.title}`, code: o.code, view: `/orders/${o.id}`, service: o.service_type, sub: o.service_type, post: `/fl/opportunities/${o.id}/claim`, role: 'ACCOUNT', button: 'Nhận đơn' });
    }
  }
  for (const a of db.all("SELECT a.role, o.code, o.title, o.service_type FROM order_assignments a JOIN orders o ON o.id = a.order_id WHERE a.user_id = ? AND a.status = 'INVITED' AND o.status = 'MATCHING'", user.id)) {
    todo.push({ title: `Lời mời làm ${ROLES[a.role].label}: ${a.title}`, code: a.code, service: a.service_type, sub: 'Ai nhận trước được trước', href: '/fl/invitations', button: 'Xem và trả lời' });
  }
  const mine = db.all(
    `SELECT o.*, group_concat(a.role) AS my_roles,
            (SELECT u.kind FROM status_history h LEFT JOIN users u ON u.id = h.actor_id WHERE h.entity = 'order' AND h.entity_id = o.id AND h.to_status = 'REJECTED' ORDER BY h.id DESC LIMIT 1) AS rejected_by
       FROM order_assignments a JOIN orders o ON o.id = a.order_id
      WHERE a.user_id = ? AND a.status IN ('ACCEPTED','LOCKED') AND o.status NOT IN ('COMPLETED','CLOSED','CANCELLED')
      GROUP BY o.id ORDER BY o.updated_at DESC`, user.id,
  );
  for (const o of mine) {
    const items = forOrder(user, o, o.my_roles.split(','));
    if (!items.length) waiting.push({ ...o, note: WAITING[o.status], late: isOverdue(o) });
    for (const i of items) todo.push({ ...i, code: o.code, service: o.service_type, sub: o.title, late: isOverdue(o) || (!!i.due && isOverdue({ ...o, deadline: i.due })), day: i.due || o.deadline });
  }
  const c = db.get("SELECT COUNT(*) AS n, COALESCE(SUM(amount), 0) AS s FROM commissions WHERE user_id = ? AND status = 'PENDING_APPROVAL' AND user_confirmed_at IS NULL AND objection IS NULL", user.id);
  if (c.n) todo.push({ title: `Xác nhận ${c.n} khoản hoa hồng`, sub: `Tổng ${fmt.vnd(c.s)}. Bạn đồng ý thì M&T mới chi trả`, href: '/fl/earnings', button: 'Xem và xác nhận' });
  todo.sort((x, y) => Number(!!y.late) - Number(!!x.late));
  return { todo, waiting };
}

module.exports = { forStaff };
