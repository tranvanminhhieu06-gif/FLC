'use strict';
// Cam kết phản hồi trong 2 giờ làm việc, 08:30–21:00 hàng ngày giờ Việt Nam (đúng như trang chủ hứa)
const MIN = 60 * 1000, DAY = 24 * 60, VN = 7 * 60;
const OPEN = 8 * 60 + 30, CLOSE = 21 * 60, SLA = 2 * 60;

/** Hạn phản hồi (ISO, UTC) tính từ thời điểm gửi dạng SQLite 'YYYY-MM-DD HH:MM:SS' (UTC) */
function dueAt(createdAt) {
  const t = Date.parse(`${createdAt.replace(' ', 'T')}Z`) / MIN + VN; // phút theo giờ Việt Nam
  const day = Math.floor(t / DAY) * DAY;
  const start = Math.max(t - day, OPEN);
  const due = start + SLA <= CLOSE ? day + start + SLA : day + DAY + OPEN + SLA - Math.max(CLOSE - start, 0);
  return new Date((due - VN) * MIN).toISOString();
}

const isLate = (createdAt, now = Date.now()) => Date.parse(dueAt(createdAt)) < now;

/** Order đã nhận cọc, đang trong tay đội thực hiện, mà quá "thời hạn mong muốn" của khách */
const RUNNING = ['DEPOSITED', 'MATCHING', 'PENDING_MATCH_APPROVAL', 'IN_PROGRESS', 'IN_REVIEW', 'DEMO', 'PREVIEW'];
const today = (now) => new Date(now + VN * MIN).toISOString().slice(0, 10);
const isOverdue = (o, now = Date.now()) => !!o.deadline && RUNNING.includes(o.status) && o.deadline < today(now);
/** Cùng điều kiện, dạng SQL cho bảng orders o */
const OVERDUE_SQL = `(o.deadline < date('now', '+7 hours') AND o.status IN ('${RUNNING.join("','")}'))`;

module.exports = { dueAt, isLate, isOverdue, OVERDUE_SQL };
