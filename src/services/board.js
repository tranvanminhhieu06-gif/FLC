'use strict';
// Trang chủ Freelancer: bảng tin Order khách đã đăng + bảng xếp hạng thành viên theo số dự án hoàn thành
const db = require('../db');
const routing = require('./routing');
const { parse } = require('../lib/crafts');
const { ROLES } = require('../lib/labels');

/*
 * Nhóm trạng thái hiển thị trên bảng tin. Bản nháp, Order bị từ chối hoặc hủy không hiện.
 * Yêu cầu mới: người được sắp xếp (services/routing.js) thấy tên khách và nội dung yêu cầu. Đã triển khai: chỉ người tham gia.
 * Không bao giờ có số điện thoại, email hay hóa đơn.
 */
const GROUPS = {
  open:    { label: 'Mới đăng & chuẩn bị', statuses: ['PENDING_INTAKE', 'CONSULTING', 'QUOTED', 'CONTRACT_SIGNED', 'AWAITING_DEPOSIT', 'DEPOSITED', 'MATCHING', 'PENDING_MATCH_APPROVAL'] },
  running: { label: 'Đang triển khai', statuses: ['IN_PROGRESS', 'IN_REVIEW', 'DEMO', 'PREVIEW', 'AWAITING_PAYMENT', 'ACCEPTANCE', 'RECONCILIATION'] },
  done:    { label: 'Đã hoàn thành', statuses: ['COMPLETED', 'CLOSED'] },
};
const DONE = GROUPS.done.statuses;
const inList = (list) => `(${list.map((s) => `'${s}'`).join(',')})`; // hằng số nội bộ, không phải dữ liệu người dùng

/**
 * Order người xem được thấy trong một nhóm, mới nhất trước. `mine` = đang tham gia / được mời.
 * shortcut: lọc quyền xem trong bộ nhớ, chuyển vào SQL khi có vài nghìn Order đang mở.
 */
function postedOrders({ group = 'open', service = null, viewer, limit = 30 }) {
  const g = GROUPS[group] || GROUPS.open;
  return db.all(
    `SELECT o.id, o.code, o.title, o.service_type, o.budget, o.billing, o.deadline, o.status, o.submitted_at, o.description, o.goals, o.deliverables,
            o.match_crafts, o.match_pm, o.match_note, COALESCE(NULLIF(c.company, ''), NULLIF(u.full_name, ''), u.code) AS customer,
            (SELECT COUNT(DISTINCT a.user_id) FROM order_assignments a
              WHERE a.order_id = o.id AND a.status IN ('ACCEPTED', 'LOCKED'))                         AS members,
            EXISTS (SELECT 1 FROM order_assignments a
                     WHERE a.order_id = o.id AND a.user_id = ? AND a.status IN ('INVITED', 'ACCEPTED', 'LOCKED')) AS mine
       FROM orders o JOIN users u ON u.id = o.customer_id LEFT JOIN customer_profiles c ON c.user_id = u.id
      WHERE o.status IN ${inList(g.statuses)}
      ORDER BY o.submitted_at DESC, o.id DESC`,
    viewer.id,
  )
    .filter((o) => o.mine || (g === GROUPS.open && routing.sees(viewer, o)))
    .map((o) => ({ ...o, crafts: routing.craftsOf(o) }))
    .filter((o) => !service || o.service_type === service || o.crafts.includes(service))
    .slice(0, limit);
}

/** Số Order người xem được thấy trong từng nhóm */
const groupCounts = (viewer) => Object.fromEntries(Object.keys(GROUPS).map((group) => [group, postedOrders({ group, viewer, limit: Infinity }).length]));

/*
 * Xếp hạng: số Order đã hoàn tất/đóng mà thành viên có phân công đã khóa (mọi vai trò, mỗi Order đếm một lần).
 * Bằng điểm thì cùng hạng (RANK); trong cùng hạng, ai hoàn thành dự án gần nhất trước.
 */
const SQL_LEADERBOARD = `
WITH done AS (
  SELECT a.user_id, COUNT(DISTINCT a.order_id) AS completed, MAX(o.updated_at) AS last_done
    FROM order_assignments a
    JOIN orders o ON o.id = a.order_id
   WHERE a.status = 'LOCKED' AND o.status IN ${inList(DONE)}
   GROUP BY a.user_id
),
active AS (
  SELECT a.user_id, COUNT(DISTINCT a.order_id) AS active
    FROM order_assignments a
    JOIN orders o ON o.id = a.order_id
   WHERE a.status IN ('ACCEPTED', 'LOCKED') AND o.status NOT IN ('COMPLETED', 'CLOSED', 'CANCELLED', 'REJECTED')
   GROUP BY a.user_id
),
roles AS (
  SELECT user_id, group_concat(role, ',') AS roles FROM user_roles WHERE status = 'ACTIVE' GROUP BY user_id
)
SELECT u.id, u.code, u.full_name, u.avatar_file, f.member_code, r.roles,
       COALESCE(d.completed, 0) AS completed,
       COALESCE(ac.active, 0)   AS active,
       RANK() OVER (ORDER BY COALESCE(d.completed, 0) DESC) AS rank
  FROM users u
  JOIN freelancer_profiles f ON f.user_id = u.id
  LEFT JOIN done d    ON d.user_id = u.id
  LEFT JOIN active ac ON ac.user_id = u.id
  LEFT JOIN roles r   ON r.user_id = u.id
 WHERE u.kind = 'freelancer' AND u.status = 'ACTIVE'
 ORDER BY rank, d.last_done DESC, u.id`;

/** Top N thành viên có ít nhất một dự án hoàn thành + vị trí của người xem (kể cả khi ngoài top) */
function leaderboard(viewerId, top = 10) {
  const all = db.all(SQL_LEADERBOARD);
  return {
    top: all.filter((m) => m.completed > 0).slice(0, top),
    me: all.find((m) => m.id === viewerId) || null,
    members: all.length,
  };
}

/** Bảng thi đua: chức vụ, số job đã nhận (trừ job đã hủy), hoa hồng M&T đã chi trả. craft: chỉ tính người có chức vụ đó */
function achievements(viewerId, craft = null, top = 10) {
  const all = db.all(`
    WITH jobs AS (
      SELECT a.user_id, COUNT(DISTINCT a.order_id) AS jobs FROM order_assignments a JOIN orders o ON o.id = a.order_id
       WHERE a.status IN ('ACCEPTED', 'LOCKED') AND o.status <> 'CANCELLED' GROUP BY a.user_id
    ),
    paid AS (SELECT user_id, SUM(amount) AS earned FROM commissions WHERE status = 'PAID' AND user_id IS NOT NULL GROUP BY user_id)
    SELECT u.id, u.full_name, f.service_types, COALESCE(j.jobs, 0) AS jobs, COALESCE(p.earned, 0) AS earned,
           (SELECT group_concat(role) FROM user_roles r WHERE r.user_id = u.id AND r.status = 'ACTIVE') AS roles
      FROM users u JOIN freelancer_profiles f ON f.user_id = u.id LEFT JOIN jobs j ON j.user_id = u.id LEFT JOIN paid p ON p.user_id = u.id
     WHERE u.kind = 'freelancer' AND u.status = 'ACTIVE'
     ORDER BY earned DESC, jobs DESC, u.id`)
    .map((m) => ({ ...m, crafts: parse(m.service_types) }))
    .filter((m) => !craft || m.crafts.includes(craft))
    // Sales, Account, PM không làm nghề cụ thể nên hiện vai trò
    .map((m, i) => ({ ...m, rank: i + 1, titles: m.crafts.length ? m.crafts : (m.roles || '').split(',').filter(Boolean).map((r) => ROLES[r].label) }));
  return { top: all.filter((m) => m.jobs > 0).slice(0, top), me: all.find((m) => m.id === viewerId) || null };
}

module.exports = { GROUPS, groupCounts, postedOrders, leaderboard, achievements };
