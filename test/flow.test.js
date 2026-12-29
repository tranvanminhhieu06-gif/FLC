'use strict';
// Kiểm thử quy tắc hệ thống trên CSDL trong bộ nhớ
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
process.env.MTGECO_DB = ':memory:';
process.env.MTGECO_STORAGE = fs.mkdtempSync(path.join(os.tmpdir(), 'mtgeco-test-'));

const test = require('node:test');
const assert = require('node:assert/strict');
const db = require('../src/db');
const accounts = require('../src/services/accounts');
const orders = require('../src/services/orders');
const assignment = require('../src/services/assignment');
const finance = require('../src/services/finance');
const commission = require('../src/services/commission');
const flow = require('../src/services/orderFlow');
const files = require('../src/services/files');
const password = require('../src/lib/password');
const { DEFAULT_RATES } = require('../src/lib/labels');

const PASS = 'Test@1234';
const fake = (n) => { fs.writeFileSync(path.join(files.ROOT, n), 'x'); return { path: n, name: n }; };
const adminId = db.run("INSERT INTO users (code, kind, email, password_hash, status) VALUES ('MT1', 'admin', 'a@t.local', ?, 'ACTIVE')", password.hash(PASS)).lastInsertRowid;
const admin = { id: adminId, kind: 'admin' };

function fl(key, roles) {
  const r = accounts.registerFreelancer({
    full_name: key, dob: '1995-01-01', email: `${key}@t.local`, phone: `09${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`,
    password: PASS, password2: PASS, member_code: `${key}.code`, roles,
  });
  accounts.submitVerification(r.id, { bank_name: 'B', bank_account: '1' },
    { cv: fake(`${key}-cv`), id_front: fake(`${key}-f`), id_back: fake(`${key}-b`) });
  accounts.review(r.id, adminId, { decision: 'approve', roles });
  return { id: r.id, kind: 'freelancer' };
}
const sales = fl('sales', ['SALES']);
const sales2 = fl('sales2', ['SALES']);
const acc = fl('acc', ['ACCOUNT']);
const pm1 = fl('pm1', ['PM']);
const pm2 = fl('pm2', ['PM']);
const prj = fl('prj', ['PROJECT']);
const cus = accounts.registerCustomer({ email: 'c@t.local', password: PASS, password2: PASS }).id;

const status = (id) => db.get('SELECT status FROM orders WHERE id = ?', id).status;
const newOrder = () => orders.create(cus, { title: 'T', service_type: 'Thiết kế website', description: 'D' }, false);

test('khách chưa được duyệt không gửi được Order', () => {
  const id = newOrder();
  assert.throws(() => orders.submitOrder(id, cus), /được M&T duyệt/);
  assert.equal(status(id), 'DRAFT');
  accounts.review(cus, adminId, { decision: 'approve' });
  orders.submitOrder(id, cus);
  assert.equal(status(id), 'PENDING_INTAKE');
});

test('freelancer: đăng ký chưa cần CV/ngân hàng, nhưng phải nộp đủ mới được duyệt', () => {
  const { id } = accounts.registerFreelancer({
    full_name: 'Mới', dob: '1995-01-01', email: 'moi@t.local', phone: '0988000111', password: PASS, password2: PASS, member_code: 'moi.code', roles: ['PM'],
  });
  const docs = { cv: fake('m-cv'), id_front: fake('m-f'), id_back: fake('m-b') };
  const bank = { bank_name: 'B', bank_account: '1' };
  const approve = () => accounts.review(id, adminId, { decision: 'approve', roles: ['PM'] });
  assert.throws(approve, /chưa nộp đủ/);
  assert.throws(() => accounts.submitVerification(id, bank, { ...docs, id_back: null }), /CCCD/);
  assert.throws(() => accounts.submitVerification(id, { bank_name: 'B' }, docs), /số tài khoản/);
  assert.equal(accounts.isVerified(id), false);
  accounts.review(id, adminId, { decision: 'info', note: 'Thiếu hồ sơ' });
  accounts.submitVerification(id, bank, docs);
  assert.equal(db.get('SELECT status FROM users WHERE id = ?', id).status, 'PENDING');
  assert.throws(() => accounts.submitVerification(id, { bank_name: 'X', bank_account: '9' }, docs), /đã nộp/);
  approve();
  assert.equal(db.get('SELECT status FROM users WHERE id = ?', id).status, 'ACTIVE');
});

test('freelancer không nộp CCCD vẫn được xác minh và duyệt; nộp CCCD thì phải đủ hai mặt', () => {
  const { id } = accounts.registerFreelancer({
    full_name: 'Không CCCD', dob: '1995-01-01', email: 'kc@t.local', phone: '0988000222', password: PASS, password2: PASS, member_code: 'kc.code', roles: ['PM'],
  });
  const bank = { bank_name: 'B', bank_account: '1' };
  assert.throws(() => accounts.submitVerification(id, bank, { cv: fake('kc-cv'), id_front: fake('kc-f') }), /đủ mặt trước và mặt sau/);
  accounts.submitVerification(id, bank, { cv: fake('kc-cv') });
  assert.equal(accounts.isVerified(id), true);
  accounts.review(id, adminId, { decision: 'approve', roles: ['PM'] });
  assert.equal(db.get('SELECT status FROM users WHERE id = ?', id).status, 'ACTIVE');
});

test('gửi Order báo cho Admin', () => {
  const before = db.get("SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND title LIKE 'Order mới:%'", adminId).n;
  orders.submitOrder(newOrder(), cus);
  assert.equal(db.get("SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND title LIKE 'Order mới:%'", adminId).n, before + 1);
});

test('M&T yêu cầu bổ sung: nộp lại CV/CCCD được, tệp không chọn và ngân hàng giữ nguyên', async () => {
  const { id } = fl('nop.lai', ['PM']);
  const profile = () => db.get('SELECT * FROM freelancer_profiles WHERE user_id = ?', id);
  const before = profile();
  const input = { bank_name: 'Khác', bank_account: '999' };
  const none = { cv: null, id_front: null, id_back: null };
  assert.throws(() => accounts.submitVerification(id, input, { ...none, id_front: fake('nl-f2') }), /đã nộp/);
  accounts.review(id, adminId, { decision: 'info', note: 'Ảnh CCCD bị mờ' });
  assert.throws(() => accounts.submitVerification(id, input, none), /ít nhất một tệp/);
  accounts.submitVerification(id, input, { ...none, id_front: fake('nl-f2') });
  assert.deepEqual({ ...profile() }, { ...before, id_front_file: 'nl-f2' });
  assert.equal(db.get('SELECT status FROM users WHERE id = ?', id).status, 'PENDING');
  await new Promise((r) => setTimeout(r, 50));
  assert.equal(fs.existsSync(path.join(files.ROOT, before.id_front_file)), false);
  assert.equal(fs.existsSync(path.join(files.ROOT, before.cv_file)), true);
  assert.throws(() => accounts.submitVerification(id, input, { ...none, cv: fake('nl-cv2') }), /đã nộp/);
});

/** Đưa một Order tới AWAITING_DEPOSIT */
function toDeposit(value = 10_000_000) {
  const id = newOrder();
  orders.submitOrder(id, cus);
  assignment.claimIntake(id, sales.id);
  assignment.claimAccount(id, acc.id);
  orders.createQuote(id, sales, { amount: value, deposit_pct: 50, scope: 'S' });
  orders.acceptQuote(db.get("SELECT id FROM quotes WHERE order_id = ? AND status = 'SENT'", id).id, cus, true);
  return id;
}

test('Sales: ai nhận trước được trước', () => {
  const id = newOrder();
  orders.submitOrder(id, cus);
  assignment.claimIntake(id, sales.id);
  assert.throws(() => assignment.claimIntake(id, sales2.id), /đã được tiếp nhận|đã có Sales/);
});

test('không cho triển khai khi chưa đủ cọc; ngoại lệ phải có lý do', () => {
  const id = toDeposit();
  assert.equal(status(id), 'AWAITING_DEPOSIT');
  assert.throws(() => assignment.startMatching(id, acc), /Không thể chuyển/);
  const p = finance.declarePayment({ orderId: id, actorId: cus, kind: 'deposit', amount: 3_000_000, ref: 'x' });
  finance.confirmPayment({ paymentId: p, adminId });
  assert.equal(status(id), 'AWAITING_DEPOSIT', 'cọc thiếu thì giữ nguyên');
  assert.throws(() => orders.depositException(id, adminId, ''), /lý do/);
  orders.depositException(id, adminId, 'Khách thân thiết');
  assert.equal(status(id), 'DEPOSITED');
});

test('PM là vị trí độc quyền: người chấp nhận sau mất lượt', () => {
  const id = toDeposit();
  finance.confirmPayment({ paymentId: finance.declarePayment({ orderId: id, actorId: cus, kind: 'deposit', amount: 5_000_000, ref: 'y' }), adminId });
  assignment.startMatching(id, acc);
  assignment.setNeedsPm(id, acc, true);
  const a1 = assignment.invite(id, acc, pm1.id, 'PM');
  const a2 = assignment.invite(id, acc, pm2.id, 'PM');
  assignment.respond(a1, pm1.id, true);
  assert.throws(() => assignment.respond(a2, pm2.id, true), /không còn hiệu lực/);
});

test('trọn quy trình: file gốc khóa tới khi trả đủ; hoa hồng chỉ sinh khi đối soát; không đối soát trùng', () => {
  const id = toDeposit(20_000_000);
  finance.confirmPayment({ paymentId: finance.declarePayment({ orderId: id, actorId: cus, kind: 'deposit', amount: 10_000_000, ref: 'd' }), adminId });
  assignment.startMatching(id, acc);
  assignment.setNeedsPm(id, acc, false);
  assignment.respond(assignment.invite(id, acc, prj.id, 'PROJECT'), prj.id, true);
  assert.throws(() => assignment.approvePlan(id, adminId, DEFAULT_RATES), /chờ duyệt ghép/);
  assignment.submitPlan(id, acc);
  assignment.approvePlan(id, adminId, DEFAULT_RATES);
  assert.equal(status(id), 'IN_PROGRESS');

  const demo = orders.submitDeliverable(id, prj, { kind: 'demo' }, fake('demo1'));
  orders.reviewDeliverable(demo, acc, true);   // không có PM → Account kiểm duyệt
  const fin = orders.submitDeliverable(id, prj, { kind: 'final' }, fake('final1'));
  orders.reviewDeliverable(fin, acc, true);
  const customer = db.get('SELECT * FROM users WHERE id = ?', cus);
  assert.ok(files.resolve(customer, 'deliverable', demo), 'demo xem được');
  assert.equal(files.resolve(customer, 'deliverable', fin), null, 'file gốc bị khóa khi chưa trả đủ');

  orders.customerDecision(id, cus, { decision: 'ACCEPT' });
  assert.equal(status(id), 'AWAITING_PAYMENT');
  assert.equal(db.get('SELECT COUNT(*) AS n FROM commissions WHERE order_id = ?', id).n, 0, 'không tự chia doanh thu');
  finance.confirmPayment({ paymentId: finance.declarePayment({ orderId: id, actorId: cus, kind: 'installment', amount: 10_000_000, ref: 'f' }), adminId });
  assert.equal(status(id), 'ACCEPTANCE');
  assert.ok(files.resolve(customer, 'deliverable', fin), 'trả đủ → mở file gốc');

  orders.signOff(id, cus);
  commission.reconcile({ orderId: id, adminId });
  assert.throws(() => commission.reconcile({ orderId: id, adminId }), /Không có khoản thu mới/);
  assert.throws(() => flow.transition(id, 'COMPLETED', adminId), /chờ freelancer và M&T duyệt/);
  const pending = db.all("SELECT id, user_id FROM commissions WHERE order_id = ? AND status = 'PENDING_APPROVAL'", id);
  commission.approve({ ids: pending.map((r) => r.id), adminId });
  assert.equal(db.get("SELECT COUNT(*) AS n FROM commissions WHERE order_id = ? AND status = 'APPROVED'", id).n, 0, 'M&T duyệt một mình chưa đủ');
  for (const uid of new Set(pending.map((r) => r.user_id))) {
    commission.confirmByUser({ ids: pending.filter((r) => r.user_id === uid).map((r) => r.id), userId: uid });
  }
  assert.equal(db.get("SELECT COUNT(*) AS n FROM commissions WHERE order_id = ? AND status = 'PENDING_APPROVAL'", id).n, 0);
  flow.transition(id, 'COMPLETED', adminId);
  const total = db.get('SELECT SUM(amount) AS s FROM commissions WHERE order_id = ?', id).s;
  assert.equal(total, 20_000_000);
});

test('chỉ nộp file gốc (không demo) → khách vẫn duyệt được ở Preview; không thu vượt hợp đồng', () => {
  const id = toDeposit(8_000_000);
  assert.throws(() => finance.declarePayment({ orderId: id, actorId: cus, kind: 'deposit', amount: 80_000_000, ref: 'gõ nhầm' }), /vượt quá/);
  finance.confirmPayment({ paymentId: finance.declarePayment({ orderId: id, actorId: cus, kind: 'deposit', amount: 4_000_000, ref: 'c' }), adminId });
  assignment.startMatching(id, acc);
  assignment.setNeedsPm(id, acc, false);
  assignment.respond(assignment.invite(id, acc, prj.id, 'PROJECT'), prj.id, true);
  assignment.submitPlan(id, acc);
  assignment.approvePlan(id, adminId, DEFAULT_RATES);
  const fin = orders.submitDeliverable(id, prj, { kind: 'final' }, fake('final-only'));
  orders.reviewDeliverable(fin, acc, true);
  assert.equal(status(id), 'PREVIEW');
  orders.customerDecision(id, cus, { decision: 'ACCEPT' });
  assert.equal(status(id), 'AWAITING_PAYMENT');
});

test('demo đạt nhưng file gốc bị yêu cầu sửa → khách vẫn thấy demo của vòng này', () => {
  const id = toDeposit(6_000_000);
  finance.confirmPayment({ paymentId: finance.declarePayment({ orderId: id, actorId: cus, kind: 'deposit', amount: 3_000_000, ref: 'e' }), adminId });
  assignment.startMatching(id, acc);
  assignment.setNeedsPm(id, acc, false);
  assignment.respond(assignment.invite(id, acc, prj.id, 'PROJECT'), prj.id, true);
  assignment.submitPlan(id, acc);
  assignment.approvePlan(id, adminId, DEFAULT_RATES);
  const demo = orders.submitDeliverable(id, prj, { kind: 'demo' }, fake('d2'));
  const fin = orders.submitDeliverable(id, prj, { kind: 'final' }, fake('f2'));
  orders.reviewDeliverable(demo, acc, true);
  assert.equal(status(id), 'IN_REVIEW', 'còn file gốc chờ kiểm duyệt');
  orders.reviewDeliverable(fin, acc, false, 'Thiếu font');
  assert.equal(status(id), 'DEMO');
});

test('dữ liệu tài chính đã chốt không sửa được; nhật ký không xóa được', () => {
  const p = db.get('SELECT id FROM payments WHERE confirmed_at IS NOT NULL LIMIT 1');
  assert.throws(() => db.run('UPDATE payments SET amount = 1 WHERE id = ?', p.id), /đã xác nhận/);
  const c = db.get("SELECT id FROM commissions WHERE status = 'APPROVED' LIMIT 1");
  assert.throws(() => db.run('UPDATE commissions SET amount = 1 WHERE id = ?', c.id), /đã chốt/);
  assert.throws(() => db.run('DELETE FROM audit_logs'), /chỉ cho phép thêm/);
});

test('freelancer không xem được Order không liên quan', () => {
  const access = require('../src/services/access');
  const other = db.get('SELECT * FROM users WHERE id = ?', pm2.id);
  other.roles = ['PM'];
  const id = db.get("SELECT id FROM orders WHERE status = 'COMPLETED' LIMIT 1").id;
  assert.equal(access.forOrder(other, id).any, false);
});

test('quyền chuyển trạng thái theo từng bên', () => {
  const id = newOrder();
  orders.submitOrder(id, cus);
  assert.throws(() => flow.transition(id, 'CONSULTING', cus), /không có quyền/, 'khách không tự chuyển sang Tư vấn');
  assert.throws(() => flow.transition(id, 'CONSULTING', prj.id), /không có quyền/, 'người không giữ vai trò Sales trong Order');
  assignment.claimIntake(id, sales.id);
  orders.createQuote(id, sales, { amount: 4_000_000, deposit_pct: 50, scope: 'S' });
  assert.throws(() => flow.transition(id, 'CONTRACT_SIGNED', sales.id), /không có quyền/, 'Sales không ký thay khách');
  orders.acceptQuote(db.get("SELECT id FROM quotes WHERE order_id = ? AND status = 'SENT'", id).id, cus, true);
  assert.equal(status(id), 'AWAITING_DEPOSIT');
  assert.throws(() => flow.transition(id, 'DEPOSITED', cus), /không có quyền/, 'khách không tự đánh dấu đã cọc');
  assert.throws(() => flow.transition(id, 'CANCELLED', sales.id), /không có quyền/);
});

test('M&T từ chối cung cấp dịch vụ: cần lý do, chỉ M&T mở lại', () => {
  const id = newOrder();
  orders.submitOrder(id, cus);
  assignment.claimIntake(id, sales.id);
  assert.throws(() => orders.rejectService(id, sales.id, 'x'), /không có quyền/);
  assert.throws(() => orders.rejectService(id, adminId, ''), /lý do/);
  orders.rejectService(id, adminId, 'Ngoài năng lực đội ngũ');
  assert.equal(status(id), 'REJECTED');
  assert.throws(() => orders.createQuote(id, sales, { amount: 1_000_000, scope: 'S' }), /chỉ M&T mở lại/);
  assert.equal(status(id), 'REJECTED');
  assert.equal(db.get('SELECT COUNT(*) AS n FROM quotes WHERE order_id = ?', id).n, 0, 'báo giá bị hủy theo transaction');
  flow.transition(id, 'CONSULTING', adminId, 'M&T mở lại sau khi bổ sung nhân sự');
  assert.equal(status(id), 'CONSULTING');
});

test('hoa hồng: hai bên đồng ý mới duyệt; phản đối chặn duyệt; tranh chấp mở chặn đưa vào kỳ', () => {
  const id = toDeposit(10_000_000);
  const dep = finance.declarePayment({ orderId: id, actorId: cus, kind: 'deposit', amount: 5_000_000, ref: 'hh' });
  finance.confirmPayment({ paymentId: dep, adminId });
  assignment.startMatching(id, acc);
  assignment.setNeedsPm(id, acc, false);
  assignment.respond(assignment.invite(id, acc, prj.id, 'PROJECT'), prj.id, true);
  assignment.submitPlan(id, acc);
  assignment.approvePlan(id, adminId, DEFAULT_RATES);
  commission.reconcile({ orderId: id, adminId });
  assert.equal(db.get('SELECT status FROM payments WHERE id = ?', dep).status, 'RECONCILED');

  const line = db.get('SELECT * FROM commissions WHERE order_id = ? AND user_id = ?', id, prj.id);
  const st = () => db.get('SELECT status FROM commissions WHERE id = ?', line.id).status;
  assert.throws(() => commission.objectByUser({ id: line.id, userId: acc.id, reason: 'x' }), /Không tìm thấy/, 'không phản đối dòng của người khác');
  commission.objectByUser({ id: line.id, userId: prj.id, reason: 'Sai tỷ lệ phân công' });
  assert.equal(commission.approve({ ids: [line.id], adminId }), 0, 'dòng đang bị phản đối chưa duyệt được');
  commission.dismissObjection({ id: line.id, adminId, reason: 'Đúng theo phương án đã khóa' });
  commission.approve({ ids: [line.id], adminId });
  assert.equal(st(), 'PENDING_APPROVAL', 'còn chờ freelancer xác nhận lại');
  commission.confirmByUser({ ids: [line.id], userId: prj.id });
  assert.equal(st(), 'APPROVED');

  orders.raiseDispute(id, cus, { kind: 'complaint', title: 'Chậm tiến độ', body: 'Chưa thấy cập nhật' });
  assert.throws(() => commission.schedulePayout({ userId: prj.id, adminId, period: '2026-13' }), /YYYY-MM/);
  // prj còn dòng đã duyệt của Order ở bài kiểm thử trọn quy trình → kỳ này chỉ gom các dòng đó
  const other = commission.schedulePayout({ userId: prj.id, adminId, period: '2026-10' });
  assert.equal(db.get('SELECT COUNT(*) AS n FROM commissions WHERE payout_id = ? AND order_id = ?', other, id).n, 0);
  assert.equal(st(), 'APPROVED', 'Order còn tranh chấp mở → chưa vào kỳ');
  orders.resolveDispute(db.get("SELECT id FROM disputes WHERE order_id = ? AND status = 'OPEN'", id).id, adminId, { resolution: 'Đã cập nhật tiến độ' });
  const payoutId = commission.schedulePayout({ userId: prj.id, adminId, period: '2026-10' });
  assert.equal(st(), 'PAYABLE');
  assert.throws(() => commission.markPaid({ payoutId, adminId, ref: '' }), /mã giao dịch/);
  commission.markPaid({ payoutId, adminId, ref: 'CHI-T1' });
  assert.equal(st(), 'PAID');
  assert.throws(() => db.run('UPDATE commissions SET amount = 1 WHERE id = ?', line.id), /đã chốt/);
  const trail = db.all("SELECT to_status FROM status_history WHERE entity = 'commission' AND entity_id = ? ORDER BY id", line.id).map((h) => h.to_status);
  assert.deepEqual([...new Set(trail)], ['PENDING_APPROVAL', 'APPROVED', 'PAYABLE', 'PAID']);

  // Nhiệm vụ cũng có lịch sử riêng
  const t = orders.createTask(id, acc, { title: 'Thiết kế', assignee_id: prj.id });
  orders.setTaskStatus(t, prj, 'DOING');
  const th = db.all("SELECT from_status, to_status, actor_id FROM status_history WHERE entity = 'task' AND entity_id = ? ORDER BY id", t);
  assert.deepEqual(th.map((h) => [h.from_status, h.to_status]), [[null, 'TODO'], ['TODO', 'DOING']]);
  assert.equal(th[1].actor_id, prj.id);
});

test('lịch sử trạng thái: đánh dấu bước tự động, chỉ thêm không sửa', () => {
  const auto = db.get("SELECT data_json FROM status_history WHERE entity = 'order' AND to_status = 'AWAITING_DEPOSIT' LIMIT 1");
  assert.equal(JSON.parse(auto.data_json).auto, true);
  const entities = db.all('SELECT DISTINCT entity FROM status_history').map((r) => r.entity).sort();
  assert.deepEqual(entities, ['commission', 'order', 'payment', 'payout', 'task']);
  assert.throws(() => db.run("UPDATE status_history SET reason = 'sửa'"), /chỉ cho phép thêm/);
  assert.throws(() => db.run('DELETE FROM status_history'), /chỉ cho phép thêm/);
});

test('trang chủ: bảng tin không lộ Order nháp/hủy; xếp hạng đếm mỗi Order hoàn tất một lần', () => {
  const board = require('../src/services/board');
  const draft = newOrder();
  const feed = Object.keys(board.GROUPS).flatMap((group) => board.postedOrders({ group, viewerId: prj.id, limit: 1000 }));
  assert.ok(!feed.some((o) => o.id === draft), 'bản nháp không hiện');
  assert.ok(!feed.some((o) => ['CANCELLED', 'REJECTED', 'DRAFT'].includes(o.status)));
  assert.ok(!feed.length || !('customer_id' in feed[0]) && !('description' in feed[0]), 'không trả thông tin khách / mô tả');
  const done = db.get(
    "SELECT COUNT(DISTINCT a.order_id) AS n FROM order_assignments a JOIN orders o ON o.id = a.order_id WHERE a.user_id = ? AND a.status = 'LOCKED' AND o.status IN ('COMPLETED','CLOSED')", prj.id,
  ).n;
  const { top, me } = board.leaderboard(prj.id);
  assert.ok(done > 0);
  assert.equal(me.completed, done);
  assert.ok(top.every((m, i) => i === 0 || top[i - 1].completed >= m.completed), 'sắp xếp giảm dần');
  assert.ok(top.every((m) => m.completed > 0));
});

test('ảnh đại diện: chỉ nhận ảnh thật, thay ảnh thì xóa tệp cũ, ai đăng nhập cũng xem được', () => {
  const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8cfc0f01f0005000201a3a1c7a80000000049454e44ae426082', 'hex');
  const put = (name, buf) => { fs.writeFileSync(path.join(files.ROOT, name), buf); return name; };
  assert.throws(() => accounts.setAvatar(prj.id, put('fake.png', '<svg onload=alert(1)>')), /không hợp lệ/, 'đuôi .png nhưng nội dung không phải ảnh');
  const first = put('a1.png', PNG);
  accounts.setAvatar(prj.id, first);
  const viewer = db.get('SELECT * FROM users WHERE id = ?', cus);
  assert.equal(files.resolve(viewer, 'avatar', prj.id).file, first);
  accounts.setAvatar(prj.id, put('a2.png', PNG));
  return new Promise((done) => setTimeout(() => {
    assert.equal(fs.existsSync(files.absolute(first)), false, 'tệp cũ đã bị xóa');
    accounts.setAvatar(prj.id, null);
    assert.equal(files.resolve(viewer, 'avatar', prj.id), null);
    done();
  }, 50));
});

test('yêu cầu tư vấn từ trang chủ: kiểm tra đầu vào, lưu, giới hạn gửi', () => {
  const briefs = require('../src/services/briefs');
  const ok = { service: briefs.SERVICES[0], budget: briefs.BUDGETS[0], contact: '0901 234 567' };
  assert.throws(() => briefs.create({ ...ok, contact: 'abc' }, '1.1.1.1'));
  assert.throws(() => briefs.create({ ...ok, service: 'khác' }, '1.1.1.1'));
  for (let i = 0; i < 5; i++) briefs.create(ok, '1.1.1.1');
  assert.throws(() => briefs.create(ok, '1.1.1.1'));
  assert.equal(briefs.open().length, 5);
  briefs.done(briefs.open()[0].id);
  assert.equal(briefs.open().length, 4);
});

test('đổi mật khẩu, quên mật khẩu và M&T cấp lại mật khẩu', () => {
  const r = accounts.registerCustomer({ full_name: 'Quen MK', email: 'quen@t.local', password: PASS, password2: PASS });
  assert.throws(() => accounts.changePassword(r.id, 'sai-mat-khau1', 'Moi@12345', 'Moi@12345'), /hiện tại không đúng/);
  assert.throws(() => accounts.changePassword(r.id, PASS, 'yeu', 'yeu'), /tối thiểu 8/);
  assert.throws(() => accounts.changePassword(r.id, PASS, 'Moi@12345', 'Khac@12345'), /không khớp/);
  accounts.changePassword(r.id, PASS, 'Moi@12345', 'Moi@12345');
  assert.ok(accounts.login('quen@t.local', 'Moi@12345') && !accounts.login('quen@t.local', PASS));

  accounts.requestPasswordReset('quen@t.local');
  accounts.requestPasswordReset('quen@t.local'); // trùng: không tạo thêm thông báo
  accounts.requestPasswordReset('khong-ton-tai@t.local');
  const title = `${r.code} quên mật khẩu, cần cấp lại`;
  assert.equal(db.get('SELECT COUNT(*) n FROM notifications WHERE title = ?', title).n, 1);

  const temp = accounts.resetPassword(r.id, adminId);
  assert.ok(!accounts.login('quen@t.local', 'Moi@12345'));
  const u = accounts.login('quen@t.local', temp);
  assert.ok(u && u.must_change_password === 1);
  accounts.changePassword(r.id, temp, 'Cuoi@12345', 'Cuoi@12345');
  assert.equal(db.get('SELECT must_change_password m FROM users WHERE id = ?', r.id).m, 0);
  assert.throws(() => accounts.resetPassword(adminId, adminId), /Không tìm thấy/);
});

test('freelancer đã duyệt tự bổ sung CCCD một lần; tài khoản ACTIVE không bị ép xác minh', () => {
  const r = accounts.registerFreelancer({
    full_name: 'Sau CCCD', dob: '1995-01-01', email: 'saucccd@t.local', phone: '0911222333', password: PASS, password2: PASS, member_code: 'sau.cccd', roles: ['PROJECT'],
  });
  accounts.submitVerification(r.id, { bank_name: 'B', bank_account: '9' }, { cv: fake('sc-cv') });
  accounts.review(r.id, adminId, { decision: 'approve', roles: ['PROJECT'] });
  assert.throws(() => accounts.addIdCard(r.id, { id_front: fake('sc-f') }), /đủ ảnh CCCD/);
  accounts.addIdCard(r.id, { id_front: fake('sc-f'), id_back: fake('sc-b') });
  assert.equal(db.get('SELECT id_front_file f FROM freelancer_profiles WHERE user_id = ?', r.id).f, 'sc-f');
  assert.throws(() => accounts.addIdCard(r.id, { id_front: fake('sc-f2'), id_back: fake('sc-b2') }), /đã nộp CCCD/);

  // Tài khoản do script tạo (ACTIVE, chưa có CV/ngân hàng) không bị đẩy về form xác minh
  const id = db.run("INSERT INTO users (code, kind, email, password_hash, status) VALUES ('FLX', 'freelancer', 'script@t.local', ?, 'ACTIVE')", password.hash(PASS)).lastInsertRowid;
  db.run("INSERT INTO freelancer_profiles (user_id, member_code) VALUES (?, 'script.x')", id);
  assert.equal(accounts.needsVerification(db.get('SELECT * FROM users WHERE id = ?', id)), false);
  const pend = accounts.registerFreelancer({ full_name: 'Moi', dob: '1995-01-01', email: 'chuaduyet@t.local', phone: '0911222444', password: PASS, password2: PASS, member_code: 'moi.x', roles: ['PM'] });
  assert.ok(pend.id, JSON.stringify(pend.errors));
  assert.equal(accounts.needsVerification(db.get('SELECT * FROM users WHERE id = ?', pend.id)), true);
});

test('sao lưu: chụp CSDL theo ngày, chép tệp tải lên, giữ 14 bản', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mtgeco-bk-'));
  const dbFile = path.join(dir, 'src.db');
  const { DatabaseSync } = require('node:sqlite');
  const src = new DatabaseSync(dbFile); src.exec('CREATE TABLE t(x); INSERT INTO t VALUES (42)'); src.close();
  // chạy trong tiến trình riêng để dùng đường dẫn CSDL/kho riêng
  const out = require('node:child_process').execFileSync(process.execPath, ['-e', `
    const b = require('./src/services/backup'); const fs = require('fs'), path = require('path');
    fs.writeFileSync(path.join(require('./src/services/files').ROOT, 'a.txt'), 'x');
    const n1 = b.run(new Date('2027-01-01')), n2 = b.run(new Date('2027-01-01'));
    for (let d = 2; d <= 20; d++) b.run(new Date('2027-01-' + String(d).padStart(2, '0')));
    const list = fs.readdirSync(b.DIR).filter(f => f.endsWith('.db'));
    console.log(JSON.stringify({ n1, n2, count: list.length, first: list.sort()[0], file: fs.existsSync(path.join(b.DIR, 'storage', 'a.txt')) }));
  `], { cwd: path.join(__dirname, '..'), encoding: 'utf8', env: { ...process.env, MTGECO_DB: dbFile, MTGECO_STORAGE: path.join(dir, 'st'), MTGECO_BACKUP: path.join(dir, 'bk') } });
  const r = JSON.parse(out.trim().split('\n').pop());
  assert.equal(r.n1, 'mtgeco-2027-01-01.db'); assert.equal(r.n2, null);
  assert.equal(r.count, 14); assert.equal(r.first, 'mtgeco-2027-01-07.db'); assert.equal(r.file, true);
  const copy = new DatabaseSync(path.join(dir, 'bk', 'mtgeco-2027-01-20.db'));
  assert.equal(copy.prepare('SELECT x FROM t').get().x, 42); copy.close();
});

test('dữ liệu xấu: tiền không hợp lệ, ngày sinh, độ dài, id không tồn tại', () => {
  const c = accounts.registerCustomer({ full_name: 'Xau', email: 'xau@t.local', password: PASS, password2: PASS });
  accounts.review(c.id, adminId, { decision: 'approve' });
  const o = orders.create(c.id, { title: 't', service_type: 'Khác', description: 'd' }, true);
  assignment.claimIntake(o, sales.id);
  for (const bad of [-1, 0, NaN, 'abc', 1000.5, 1e23, Infinity]) {
    assert.throws(() => orders.createQuote(o, sales, { amount: bad, deposit_pct: 40, scope: 's' }), /số nguyên đồng/, `báo giá ${bad}`);
  }
  assert.throws(() => orders.acceptQuote(99999, c.id, true), /Không tìm thấy báo giá/);
  assert.throws(() => finance.declarePayment({ orderId: 99999, actorId: c.id, kind: 'deposit', amount: 1000 }), /Không tìm thấy Order/);
  for (const bad of ['abc', 0.01, 1e23, -5]) assert.throws(() => finance.declarePayment({ orderId: o, actorId: c.id, kind: 'deposit', amount: bad }), /số nguyên đồng|lớn hơn 0/);

  const f = (extra) => accounts.registerFreelancer({ full_name: 'F', dob: '1990-01-01', email: `x${Math.random()}@t.local`, phone: `09${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`, password: PASS, password2: PASS, member_code: `m${Math.random().toString(36).slice(2, 9)}`, roles: ['PM'], ...extra });
  assert.ok(f({ dob: '2999-01-01' }).errors?.dob);
  assert.ok(f({ dob: '2015-06-01' }).errors?.dob);
  assert.ok(f({ dob: 'không phải ngày' }).errors?.dob);
  assert.ok(f({ full_name: 'A'.repeat(101) }).errors?.full_name);
  assert.ok(accounts.registerCustomer({ full_name: 'A'.repeat(101), email: 'dai@t.local', password: PASS, password2: PASS }).errors?.full_name);
  assert.ok(!f({}).errors);
});

test('giới hạn đăng nhập sai theo khóa', () => {
  const t = require('../src/lib/throttle');
  const now = 1_000_000;
  for (let i = 0; i < 10; i++) { assert.equal(t.blocked('k', 10, 60_000, now + i), false); t.fail('k', now + i); }
  assert.equal(t.blocked('k', 10, 60_000, now + 20), true);
  assert.equal(t.blocked('k', 10, 60_000, now + 70_000), false); // hết cửa sổ
  t.fail('z'); t.clear('z'); assert.equal(t.blocked('z', 1, 60_000), false);
});

test('khoản thu đã xác nhận không xóa được, kể cả bằng SQL trực tiếp', () => {
  const id = db.get("SELECT id FROM payments WHERE confirmed_at IS NOT NULL LIMIT 1").id;
  assert.throws(() => db.run('DELETE FROM payments WHERE id = ?', id), /không được xóa/);
});

test('xác thực 2 bước cho admin: bật, mã một lần, mã dự phòng, tắt', () => {
  const twofactor = require('../src/services/twofactor');
  const totp = require('../src/lib/totp');
  // vector chuẩn RFC 6238 (SHA-1) để chắc tương thích Google Authenticator
  assert.equal(totp.code('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ', Math.floor(59 / 30)), '287082');
  assert.equal(totp.code('GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ', Math.floor(1111111109 / 30)), '081804');

  const id = db.run("INSERT INTO users (code, kind, email, password_hash, status) VALUES ('MT9', 'admin', 'tfa@t.local', ?, 'ACTIVE')", password.hash(PASS)).lastInsertRowid;
  assert.equal(twofactor.check(id, '123456'), false, 'chưa bật thì không có mã nào đúng');
  const { secret } = twofactor.begin(id);
  assert.throws(() => twofactor.enable(id, '000000'), /Mã không đúng/);
  const codes = twofactor.enable(id, totp.code(secret, totp.step()));
  assert.equal(codes.length, 8);
  assert.throws(() => twofactor.begin(id), /đã được bật/);

  // mã hiện tại đã dùng khi bật → không dùng lại được; mã của bước kế tiếp thì được, và cũng chỉ một lần
  assert.equal(twofactor.check(id, totp.code(secret, totp.step())), false, 'chống dùng lại mã');
  const next = totp.code(secret, totp.step() + 1);
  assert.equal(twofactor.check(id, next), true);
  assert.equal(twofactor.check(id, next), false);
  assert.equal(twofactor.check(id, 'abcdef'), false);

  // mã dự phòng: dùng được một lần, không phân biệt dấu gạch và hoa thường
  assert.equal(twofactor.check(id, codes[0].toUpperCase()), true);
  assert.equal(twofactor.check(id, codes[0]), false);
  assert.equal(twofactor.backupLeft(id), 7);

  assert.throws(() => twofactor.disable(id, 'sai-mat-khau1', codes[1]), /Mật khẩu không đúng/);
  assert.throws(() => twofactor.disable(id, PASS, '00000000'), /Mã xác thực không đúng/);
  twofactor.disable(id, PASS, codes[1]);
  assert.equal(db.get('SELECT totp_enabled e, totp_secret s FROM users WHERE id = ?', id).e, 0);
});

test('form Order của khách: ngân sách và hạn chót vô lý bị từ chối', () => {
  const { validate } = require('../src/lib/orderForm');
  const ok = { title: 'T', service_type: 'Khác', description: 'd', budget: 5e6, deadline: '2027-06-01' };
  const today = new Date('2027-01-10');
  assert.deepEqual(validate(ok, today), {});
  assert.deepEqual(validate({ ...ok, budget: null, deadline: null }, today), {}, 'ngân sách và hạn chót tùy chọn');
  for (const budget of [-5, 5e15, 1e23, 1000.5, NaN]) assert.ok(validate({ ...ok, budget }, today).budget, `ngân sách ${budget}`);
  for (const deadline of ['2000-01-01', '2027-01-09', 'hôm qua', '2027-13-45', '2999-01-01', '06/01/2027']) assert.ok(validate({ ...ok, deadline }, today).deadline, `hạn ${deadline}`);
  assert.deepEqual(validate({ ...ok, deadline: '2027-01-10' }, today), {}, 'hạn chót là hôm nay vẫn được');
  assert.ok(validate({ ...ok, title: 'x'.repeat(201) }, today).title);
});

test('hủy Order đã thu tiền: bắt buộc chọn hoàn tiền hoặc giữ cọc, chỉ M&T được hủy', () => {
  const mk = () => {
    const c = accounts.registerCustomer({ full_name: 'Huy', email: `huy${Math.random()}@t.local`, password: PASS, password2: PASS });
    accounts.review(c.id, adminId, { decision: 'approve' });
    const o = orders.create(c.id, { title: 't', service_type: 'Khác', description: 'd' }, true);
    assignment.claimIntake(o, sales.id);
    orders.createQuote(o, sales, { amount: 10_000_000, deposit_pct: 40, scope: 's' });
    orders.acceptQuote(db.get("SELECT id FROM quotes WHERE order_id = ? AND status = 'SENT'", o).id, c.id, true);
    finance.confirmPayment({ paymentId: finance.declarePayment({ orderId: o, actorId: c.id, kind: 'deposit', amount: 4_000_000 }), adminId });
    return { c, o };
  };
  const { c, o } = mk();
  assert.throws(() => orders.cancel(o, { id: c.id, kind: 'customer' }, { reason: 'đổi ý' }), /chỉ M&T/);
  assert.throws(() => flow.transition(o, 'CANCELLED', adminId, 'đường vòng'), /chọn hoàn tiền hoặc giữ cọc/, 'không có đường vòng qua máy trạng thái');
  assert.throws(() => orders.cancel(o, admin, { reason: 'x' }), /chọn hoàn tiền hoặc giữ cọc/);
  assert.throws(() => orders.cancel(o, admin, { reason: 'x', money: 'tùy' }), /chọn hoàn tiền hoặc giữ cọc/);
  assert.throws(() => orders.cancel(o, admin, { money: 'keep' }), /lý do/);
  assert.notEqual(db.get('SELECT status FROM orders WHERE id = ?', o).status, 'CANCELLED');
  assert.equal(finance.summary(o).collected, 4_000_000, 'các lần thất bại không hoàn tiền nửa chừng');

  orders.cancel(o, admin, { reason: 'Khách đổi ý, hoàn lại', money: 'refund' });
  const done = db.get('SELECT status, cancel_money FROM orders WHERE id = ?', o);
  assert.deepEqual([done.status, done.cancel_money], ['CANCELLED', 'REFUNDED']);
  assert.equal(finance.summary(o).collected, 0, 'đã hoàn toàn bộ');

  const k = mk();
  orders.cancel(k.o, admin, { reason: 'Khách vi phạm hợp đồng, giữ cọc', money: 'keep' });
  const kept = db.get('SELECT status, cancel_money, cancel_money_note FROM orders WHERE id = ?', k.o);
  assert.deepEqual([kept.status, kept.cancel_money], ['CANCELLED', 'RETAINED']);
  assert.equal(finance.summary(k.o).collected, 4_000_000, 'giữ cọc: không có dòng hoàn tiền');
  assert.ok(db.get("SELECT 1 FROM audit_logs WHERE action = 'order.retain_deposit' AND entity_id = ?", k.o), 'có nhật ký giữ cọc');

  // chưa thu đồng nào: khách vẫn tự hủy được như cũ
  const c2 = accounts.registerCustomer({ full_name: 'Huy2', email: `huy2${Math.random()}@t.local`, password: PASS, password2: PASS });
  accounts.review(c2.id, adminId, { decision: 'approve' });
  const o2 = orders.create(c2.id, { title: 't', service_type: 'Khác', description: 'd' }, true);
  orders.cancel(o2, { id: c2.id, kind: 'customer' }, { reason: 'không cần nữa' });
  assert.equal(db.get('SELECT status FROM orders WHERE id = ?', o2).status, 'CANCELLED');
});

test('thông báo: khách nhắn tin/khiếu nại tới nhân viên, nhân viên nhắn tới khách; không khai trùng mã chuyển khoản', () => {
  const c = accounts.registerCustomer({ full_name: 'Nhan tin', email: `nt${Math.random()}@t.local`, password: PASS, password2: PASS });
  accounts.review(c.id, adminId, { decision: 'approve' });
  const o = orders.create(c.id, { title: 't', service_type: 'Khác', description: 'd' }, true);
  const code = db.get('SELECT code c FROM orders WHERE id = ?', o).c;
  const n = (uid, like) => db.get('SELECT COUNT(*) n FROM notifications WHERE user_id = ? AND title LIKE ?', uid, like).n;
  orders.postMessage(o, c.id, 'chưa ai nhận');
  assert.ok(n(adminId, `%${code}: có tin nhắn mới%`) >= 1, 'chưa có nhân viên → báo M&T');
  assignment.claimIntake(o, sales.id); assignment.claimAccount(o, acc.id);
  orders.postMessage(o, c.id, 'xin chào');
  assert.equal(n(sales.id, `%${code}: có tin nhắn mới%`), 1);
  assert.equal(n(acc.id, `%${code}: có tin nhắn mới%`), 1);
  orders.postMessage(o, sales.id, 'dạ chào bạn');
  assert.equal(n(c.id, `%${code}: có tin nhắn mới%`), 1, 'nhân viên nhắn → khách được báo');
  assert.equal(n(sales.id, `%${code}: có tin nhắn mới%`), 1, 'người gửi không tự nhận thông báo');
  orders.raiseDispute(o, c.id, { kind: 'complaint', title: 'Chậm', body: 'b' });
  assert.equal(n(acc.id, `%${code}: khiếu nại%`), 1, 'Account được báo khiếu nại');
  assert.equal(n(sales.id, `%${code}: khiếu nại%`), 0, 'Sales không phải người điều phối');

  orders.createQuote(o, sales, { amount: 10_000_000, deposit_pct: 40, scope: 's' });
  orders.acceptQuote(db.get("SELECT id FROM quotes WHERE order_id = ? AND status = 'SENT'", o).id, c.id, true);
  finance.declarePayment({ orderId: o, actorId: c.id, kind: 'deposit', amount: 4_000_000, ref: 'MGD-1' });
  assert.throws(() => finance.declarePayment({ orderId: o, actorId: c.id, kind: 'deposit', amount: 4_000_000, ref: 'MGD-1' }), /đã được khai báo/);
  finance.declarePayment({ orderId: o, actorId: c.id, kind: 'deposit', amount: 1_000_000, ref: 'MGD-2' });
});
