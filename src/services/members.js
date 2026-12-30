'use strict';
// Thành viên để khách xem sao và chọn riêng cho dự án. Sao chỉ do khách của chính Order đó chấm sau khi ký nghiệm thu.
const db = require('../db');
const { CRAFTS, parse } = require('../lib/crafts');
const { ROLES } = require('../lib/labels');
const { fail, audit } = require('./core');

const RATEABLE = ['RECONCILIATION', 'COMPLETED', 'CLOSED'];

/** Trang công khai chỉ hiện hai chữ cuối của tên, không hiện họ tên đầy đủ hay liên hệ */
const shortName = (full) => String(full || '').trim().split(/\s+/).slice(-2).join(' ').slice(0, 40);

/**
 * Thành viên đang hoạt động, đồng ý hiện công khai và có vai trò làm việc trong dự án (Referrer chỉ giới thiệu khách).
 * shortcut: xếp theo điểm trung bình rồi số lượt chấm; khi có nhiều lượt chấm thì đổi sang điểm có trọng số để 1 lượt 5 sao không đứng trên 50 lượt 4,9.
 */
function list({ craft = null } = {}) {
  return db.all(`
    SELECT u.id, u.code, u.full_name, f.service_types, f.availability, r.roles,
           (SELECT ROUND(AVG(stars), 1) FROM member_ratings m WHERE m.member_id = u.id) AS stars,
           (SELECT COUNT(*) FROM member_ratings m WHERE m.member_id = u.id) AS votes,
           (SELECT COUNT(DISTINCT a.order_id) FROM order_assignments a JOIN orders o ON o.id = a.order_id
             WHERE a.user_id = u.id AND a.status = 'LOCKED' AND o.status IN ('COMPLETED', 'CLOSED')) AS done
      FROM users u JOIN freelancer_profiles f ON f.user_id = u.id
      JOIN (SELECT user_id, group_concat(role) AS roles FROM user_roles WHERE status = 'ACTIVE' AND role <> 'REFERRER' GROUP BY user_id) r ON r.user_id = u.id
     WHERE u.kind = 'freelancer' AND u.status = 'ACTIVE' AND f.hidden = 0
     ORDER BY stars IS NULL, stars DESC, votes DESC, done DESC, u.id`)
    .map((m) => {
      const crafts = parse(m.service_types);
      return { ...m, name: shortName(m.full_name), crafts, titles: crafts.length ? crafts : m.roles.split(',').map((x) => ROLES[x].label) };
    })
    .filter((m) => !craft || m.crafts.includes(craft));
}

/** Mã thành viên từ form → id, hoặc null nếu không có trong danh sách khách được chọn */
const pick = (code) => (code ? list().find((m) => m.code === String(code))?.id || null : null);

/** Người khách được chấm trong một Order (kèm sao đã chấm) */
const team = (orderId) => db.all(`
  SELECT u.id, u.full_name, group_concat(DISTINCT a.role) AS roles,
         (SELECT stars FROM member_ratings m WHERE m.order_id = a.order_id AND m.member_id = u.id) AS stars
    FROM order_assignments a JOIN users u ON u.id = a.user_id
   WHERE a.order_id = ? AND a.role <> 'REFERRER' AND a.status IN ('ACCEPTED', 'LOCKED') GROUP BY u.id ORDER BY u.id`, orderId);

const canRate = (order, user) => order.customer_id === user.id && RATEABLE.includes(order.status);

/** votes: { m<memberId>: '1'..'5' } (có chữ m vì khóa toàn số bị bộ đọc form biến thành mảng, lệch người). Chấm lại thì thay điểm cũ, mỗi khách một lượt cho mỗi người trong mỗi Order. */
function rate(order, user, votes = {}) {
  if (!canRate(order, user)) fail('Chỉ chấm sao được sau khi bạn ký biên bản nghiệm thu', 403);
  db.tx(() => {
    let n = 0;
    for (const m of team(order.id)) {
      const v = votes[`m${m.id}`];
      if (v === undefined || v === '') continue;
      if (!/^[1-5]$/.test(v)) fail('Số sao phải từ 1 đến 5');
      db.run(`INSERT INTO member_ratings (order_id, member_id, customer_id, stars) VALUES (?, ?, ?, ?)
              ON CONFLICT(order_id, member_id) DO UPDATE SET stars = excluded.stars, created_at = datetime('now')`, order.id, m.id, user.id, Number(v));
      audit(user.id, 'member.rate', 'order', order.id, { after: { member: m.id, stars: Number(v) } });
      n++;
    }
    if (!n) fail('Chọn số sao cho ít nhất một người');
  });
}

module.exports = { list, pick, team, canRate, rate, shortName, CRAFTS };
