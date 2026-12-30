'use strict';
// Không gian duyệt: khách và đội xem bản demo/preview ngay trên web, ghim góp ý vào đúng chỗ cần sửa
const path = require('node:path');
const db = require('../db');
const orders = require('./orders');
const { fail } = require('./core');

const EXT = { image: ['.png', '.jpg', '.jpeg', '.webp', '.gif'], video: ['.mp4', '.webm'], pdf: ['.pdf'] };

/** Cách hiển thị tệp của bản nháp: image | video | pdf | other (chỉ tải về được); null khi chỉ có link web */
function mediaOf(d) {
  if (!d.file_path) return null;
  const ext = path.extname(d.file_name).toLowerCase();
  return Object.keys(EXT).find((k) => EXT[k].includes(ext)) || 'other';
}

/** Bản nháp mà người này được xem. Khách chỉ thấy bản đã qua kiểm duyệt; file gốc không bao giờ mở ở đây. */
function find(acc, orderId, id) {
  const d = db.get('SELECT * FROM deliverables WHERE id = ? AND order_id = ?', id, orderId);
  if (!d || !acc.workspace || d.kind === 'final' || (acc.isCustomer && d.review_status !== 'APPROVED')) fail('Không tìm thấy bản cần duyệt', 404);
  return d;
}

const versions = (acc, orderId) => db.all(
  `SELECT id, kind, version, title FROM deliverables WHERE order_id = ? AND kind <> 'final' ${acc.isCustomer ? "AND review_status = 'APPROVED'" : ''} ORDER BY id DESC`, orderId);

/** Góp ý đội trao đổi trước khi gửi khách (internal) không hiện cho khách */
const comments = (acc, deliverableId) => db.all(
  `SELECT c.*, u.full_name, u.code, u.kind AS by_kind FROM review_comments c JOIN users u ON u.id = c.user_id
    WHERE c.deliverable_id = ? ${acc.isCustomer ? 'AND c.internal = 0' : ''} ORDER BY c.id`, deliverableId);

/** Số góp ý chưa sửa theo từng bản, dùng cho trang Order */
const openCounts = (acc, orderId) => Object.fromEntries(db.all(
  `SELECT c.deliverable_id AS id, COUNT(*) AS n FROM review_comments c JOIN deliverables d ON d.id = c.deliverable_id
    WHERE d.order_id = ? AND c.resolved_at IS NULL ${acc.isCustomer ? 'AND c.internal = 0' : ''} GROUP BY c.deliverable_id`, orderId).map((r) => [r.id, r.n]));

const num = (v, max) => {
  if (v === undefined || v === '') return null;
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0 || n > max) fail('Vị trí góp ý không hợp lệ');
  return Math.round(n * 100) / 100;
};

function add(acc, user, orderId, id, { body, x, y, at, place }) {
  const d = find(acc, orderId, id);
  const text = String(body || '').trim();
  if (!text) fail('Hãy viết nội dung cần sửa');
  if (text.length > 1000) fail('Góp ý tối đa 1000 ký tự');
  const px = num(x, 100), py = num(y, 100);
  return db.run(
    'INSERT INTO review_comments (deliverable_id, user_id, body, x, y, at_sec, place, internal) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    d.id, user.id, text, py === null ? null : px, px === null ? null : py, num(at, 86400), String(place || '').trim().slice(0, 200) || null, d.review_status === 'APPROVED' ? 0 : 1,
  ).lastInsertRowid;
}

function comment(acc, orderId, id, commentId) {
  const c = db.get('SELECT * FROM review_comments WHERE id = ? AND deliverable_id = ?', commentId, find(acc, orderId, id).id);
  if (!c || (acc.isCustomer && c.internal)) fail('Không tìm thấy góp ý', 404);
  return c;
}

/** Đội đánh dấu đã sửa / mở lại; khách mở lại được nếu thấy chưa đạt */
function resolve(acc, user, orderId, id, commentId, done) {
  const c = comment(acc, orderId, id, commentId);
  if (done && acc.isCustomer && c.user_id !== user.id) fail('Chỉ đội dự án đánh dấu đã sửa', 403);
  db.run("UPDATE review_comments SET resolved_at = CASE WHEN ? THEN datetime('now') END, resolved_by = ? WHERE id = ?", done ? 1 : 0, done ? user.id : null, c.id);
}

/** Xóa góp ý bấm nhầm: chỉ của chính mình và chưa ai xử lý */
function remove(acc, user, orderId, id, commentId) {
  const c = comment(acc, orderId, id, commentId);
  if (c.user_id !== user.id || c.resolved_at) fail('Chỉ xóa được góp ý của bạn khi chưa được xử lý', 403);
  db.run('DELETE FROM review_comments WHERE id = ?', c.id);
}

module.exports = { mediaOf, find, versions, comments, openCounts, add, resolve, remove, isReviewer: orders.isReviewer };
