'use strict';
// Yêu cầu tư vấn gửi nhanh từ trang chủ (khách chưa có tài khoản)
const db = require('../db');
const { fail, notify, notifyRole, notifyAdmins, audit } = require('./core');
const { isLate, isOverdue } = require('../lib/sla');
const fmt = require('../lib/fmt');
const { LEGAL_DATE } = require('../lib/labels');

const SERVICES = ['Landing Page / Website', 'Thiết kế UI/UX & Branding', 'Video Ads & Social Content', 'Phát triển App / Hệ thống'];
const BUDGETS = ['Dưới 5.000.000đ', '5.000.000đ – 15.000.000đ', '15.000.000đ – 50.000.000đ', 'Trên 50.000.000đ'];
const CONTACT = /^(\+?\d[\d .]{7,13}\d|[^\s@]+@[^\s@]+\.[^\s@]+)$/;

// shortcut: giới hạn theo IP giữ trong bộ nhớ, mất khi khởi động lại; chuyển vào CSDL nếu chạy nhiều tiến trình hoặc bị spam
const hits = new Map();
const CHAT_SLA = 30; // phút làm việc
const LIMIT = 5, WINDOW = 3600 * 1000;

function create(input, ip) {
  const contact = String(input?.contact || '').trim().slice(0, 120);
  if (!CONTACT.test(contact)) fail('Vui lòng nhập số điện thoại hoặc Gmail hợp lệ.');
  const name = String(input.name || '').trim(), note = String(input.note || '').trim();
  if (!name || name.length > 100) fail('Vui lòng nhập tên của bạn (tối đa 100 ký tự).');
  if (!note || note.length > 1000) fail('Vui lòng mô tả ngắn nhu cầu (tối đa 1000 ký tự).');
  if (!SERVICES.includes(input.service) || !BUDGETS.includes(input.budget)) fail('Vui lòng chọn hạng mục và ngân sách.');
  if (input.agree !== '1') fail('Cần đồng ý với Chính sách bảo mật để gửi yêu cầu.');
  const now = Date.now();
  const recent = (hits.get(ip) || []).filter((t) => now - t < WINDOW);
  if (recent.length >= LIMIT) fail('Bạn đã gửi nhiều yêu cầu. Vui lòng thử lại sau hoặc gọi hotline.');
  hits.set(ip, [...recent, now]);
  const id = add({ service: input.service, budget: input.budget, contact, name, note });
  audit(null, 'brief.consent', 'brief', id, { after: { privacy: LEGAL_DATE } });
}

/** Thêm một khách cần gọi lại vào danh sách của Sales (dữ liệu đã kiểm tra) */
function add({ service, budget, contact, name, note }) {
  const { lastInsertRowid } = db.run('INSERT INTO briefs (service, budget, contact, name, note) VALUES (?, ?, ?, ?, ?)', service, budget, contact, name, note);
  notifyRole('SALES', `Yêu cầu tư vấn mới: ${service}`, '/fl/opportunities');
  notifyAdmins(`Yêu cầu tư vấn mới: ${service}`, '/admin');
  return Number(lastInsertRowid);
}

// Cũ nhất lên đầu: yêu cầu chờ lâu nhất phải được gọi trước
const open = () => db.all('SELECT b.*, u.full_name AS taker FROM briefs b LEFT JOIN users u ON u.id = b.taken_by WHERE b.done_at IS NULL ORDER BY b.id LIMIT 50');

/** Danh sách cho một Sales: việc chưa ai nhận (giấu tên và liên hệ) + việc chính mình đã nhận */
const forSales = (userId) => open().filter((b) => !b.taken_by || b.taken_by === userId)
  .map((b) => (b.taken_by ? b : { ...b, contact: null, name: null }));

function take(id, userId) {
  if (!db.run('UPDATE briefs SET taken_by = ? WHERE id = ? AND taken_by IS NULL AND done_at IS NULL', userId, id).changes) fail('Yêu cầu này đã có người nhận');
  audit(userId, 'brief.take', 'brief', id);
}

/** Đánh dấu đã liên hệ. Sales chỉ đóng được yêu cầu mình đã nhận. */
function done(id, actor) {
  const b = db.get('SELECT * FROM briefs WHERE id = ?', id);
  if (!b || (actor.kind !== 'admin' && b.taken_by !== actor.id)) fail('Bạn chưa nhận yêu cầu này', 403);
  if (b.done_at) return;
  db.run("UPDATE briefs SET done_at = datetime('now') WHERE id = ?", id);
  audit(actor.id, 'brief.done', 'brief', id);
}

/** Báo khách chat chờ lâu, và báo một lần cho mỗi yêu cầu / Order quá 2 giờ làm việc chưa ai liên hệ hoặc tiếp nhận, và mỗi Order trễ hạn khách mong muốn */
function warnLate(now = Date.now()) {
  const warn = (title, adminLink, staffLink, staff) => {
    if (db.get('SELECT 1 FROM notifications WHERE title = ? LIMIT 1', title)) return;
    db.tx(() => {
      notifyAdmins(title, adminLink);
      if (staff) staff.forEach((id) => notify(id, title, staffLink)); else notifyRole('SALES', title, staffLink);
    });
  };
  // Khách chat chờ nhân viên quá 30 phút làm việc, tính từ tin chưa được trả lời đầu tiên hoặc lúc đổi người. Mỗi lần chờ báo một lần.
  for (const c of db.all(`SELECT c.id, c.staff_id, s.full_name AS staff, COALESCE(NULLIF(u.full_name, ''), u.code) AS customer, MIN(m.id) AS mid,
         MAX(MIN(m.created_at), (SELECT MAX(created_at) FROM chat_messages t WHERE t.chat_id = c.id AND t.user_id IS NULL)) AS since
      FROM chats c JOIN users u ON u.id = c.customer_id JOIN users s ON s.id = c.staff_id
      JOIN chat_messages m ON m.chat_id = c.id AND m.user_id = c.customer_id
       AND m.id > COALESCE((SELECT MAX(id) FROM chat_messages r WHERE r.chat_id = c.id AND r.user_id = c.staff_id), 0)
     WHERE c.status = 'OPEN' GROUP BY c.id`)) {
    const link = `/chat/${c.id}#cho-${c.mid}-${c.staff_id}`;
    if (!isLate(c.since, now, CHAT_SLA) || db.get('SELECT 1 FROM notifications WHERE link = ? LIMIT 1', link)) continue;
    db.tx(() => {
      notify(c.staff_id, `${c.customer} đang chờ bạn trả lời hơn 30 phút`, link);
      notifyAdmins(`${c.customer} chờ ${c.staff} trả lời hơn 30 phút, bạn xem có cần thay người không`, link);
    });
  }
  for (const b of open()) if (isLate(b.created_at, now)) warn(`Quá hạn 2 giờ: yêu cầu tư vấn #${b.id} chưa được liên hệ`, '/admin', '/fl/opportunities', b.taken_by && [b.taken_by]);
  for (const o of db.all("SELECT id, code, submitted_at FROM orders WHERE status = 'PENDING_INTAKE'")) {
    if (isLate(o.submitted_at, now)) warn(`Quá hạn 2 giờ: ${o.code} chưa có Sales tiếp nhận`, `/orders/${o.id}`, '/fl/opportunities');
  }
  for (const o of db.all('SELECT id, code, status, deadline FROM orders WHERE deadline IS NOT NULL')) {
    if (!isOverdue(o, now)) continue;
    const team = db.all("SELECT DISTINCT user_id FROM order_assignments WHERE order_id = ? AND role IN ('SALES', 'ACCOUNT', 'PM') AND status IN ('ACCEPTED', 'LOCKED')", o.id).map((a) => a.user_id);
    warn(`Trễ hạn: ${o.code} (hạn ${fmt.date(o.deadline)})`, `/orders/${o.id}`, `/orders/${o.id}`, team);
  }
}

function schedule() {
  const tick = () => { try { warnLate(); } catch (e) { console.error('Cảnh báo quá hạn lỗi:', e.message); } };
  tick();
  setInterval(tick, 5 * 60 * 1000).unref();
}

module.exports = { SERVICES, BUDGETS, CONTACT, create, add, open, forSales, take, done, warnLate, schedule };
