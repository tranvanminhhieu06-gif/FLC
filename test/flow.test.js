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

test('khách mới gửi Order ngay (tối đa 3); báo giá phải chờ M&T duyệt và phải có điều khoản', () => {
  const terms = 'Điều khoản';
  const id = newOrder();
  orders.submitOrder(id, cus);
  assert.equal(status(id), 'PENDING_INTAKE');
  assignment.claimIntake(id, sales.id);
  const quote = (t) => orders.createQuote(id, sales, { amount: 1_000_000, deposit_pct: 50, scope: 'S', terms: t });
  assert.equal(db.get('SELECT status FROM users WHERE id = ?', cus).status, 'ACTIVE', 'khách đăng ký là dùng được ngay');
  // Tài khoản cũ còn chờ duyệt vẫn giữ giới hạn như trước
  db.run("UPDATE users SET status = 'PENDING' WHERE id = ?", cus);
  assert.throws(() => quote(terms), /chưa được M&T duyệt/);
  orders.submitOrder(newOrder(), cus);
  orders.submitOrder(newOrder(), cus);
  const fourth = newOrder();
  assert.throws(() => orders.submitOrder(fourth, cus), /chỉ gửi được 3 Order/);
  assert.equal(status(fourth), 'DRAFT');
  accounts.review(cus, adminId, { decision: 'suspend', note: 'x' });
  assert.throws(() => orders.submitOrder(fourth, cus), /được M&T duyệt/);
  accounts.review(cus, adminId, { decision: 'approve' });
  assert.ok(db.get("SELECT 1 FROM notifications WHERE user_id = ? AND title LIKE '%có thể gửi báo giá'", sales.id));
  orders.submitOrder(fourth, cus);
  assert.throws(() => quote('  '), /điều khoản/);
  const q = quote(terms);
  db.run('UPDATE quotes SET terms = NULL WHERE id = ?', q); // báo giá cũ gửi trước khi bắt buộc điều khoản
  assert.throws(() => orders.acceptQuote(q, cus, true), /chưa ghi điều khoản/);
  orders.acceptQuote(quote(terms), cus, true);
  assert.equal(db.get('SELECT terms FROM contracts WHERE order_id = ?', id).terms, terms);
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
  orders.createQuote(id, sales, { amount: value, deposit_pct: 50, scope: 'S', terms: 'Điều khoản' });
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
  orders.createQuote(id, sales, { amount: 4_000_000, deposit_pct: 50, scope: 'S', terms: 'Điều khoản' });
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
  assert.throws(() => orders.createQuote(id, sales, { amount: 1_000_000, scope: 'S', terms: 'Điều khoản' }), /chỉ M&T mở lại/);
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
  const feed = Object.keys(board.GROUPS).flatMap((group) => board.postedOrders({ group, viewer: { id: sales.id, roles: ['SALES'], crafts: [] }, limit: 1000 }));
  assert.ok(!feed.some((o) => o.id === draft), 'bản nháp không hiện');
  assert.ok(!feed.some((o) => ['CANCELLED', 'REJECTED', 'DRAFT'].includes(o.status)));
  assert.ok(feed.length && !('contact_info' in feed[0]) && !('invoice_info' in feed[0]), 'không trả liên hệ, hóa đơn');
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

test('yêu cầu tư vấn từ trang chủ: kiểm tra đầu vào, giới hạn gửi, Sales nhận rồi mới thấy liên hệ', () => {
  const briefs = require('../src/services/briefs');
  const ok = { service: briefs.SERVICES[0], budget: briefs.BUDGETS[0], contact: '0901 234 567', name: 'An', note: 'Làm web', agree: '1' };
  for (const bad of [{ contact: 'abc' }, { service: 'khác' }, { name: ' ' }, { note: '' }, { note: 'x'.repeat(1001) }, { agree: undefined }]) assert.throws(() => briefs.create({ ...ok, ...bad }, '1.1.1.1'));
  for (let i = 0; i < 5; i++) briefs.create(ok, '1.1.1.1');
  assert.throws(() => briefs.create(ok, '1.1.1.1'));
  assert.ok(db.get("SELECT 1 FROM notifications WHERE user_id = ? AND title LIKE 'Yêu cầu tư vấn mới%'", sales.id));
  const { id } = briefs.open()[0];
  const seen = (u) => briefs.forSales(u.id).find((b) => b.id === id);
  assert.equal(seen(sales).contact, null);
  assert.equal(seen(sales).name, null);
  assert.throws(() => briefs.done(id, sales), /chưa nhận/);
  briefs.take(id, sales.id);
  assert.equal(seen(sales).contact, ok.contact);
  assert.equal(seen(sales2), undefined);
  assert.throws(() => briefs.take(id, sales2.id), /đã có người nhận/);
  assert.throws(() => briefs.done(id, sales2), /chưa nhận/);
  const late = () => db.get("SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND title LIKE 'Quá hạn 2 giờ: yêu cầu%'", adminId).n;
  briefs.warnLate();
  assert.equal(late(), 0);
  briefs.warnLate(Date.now() + 86400e3);
  briefs.warnLate(Date.now() + 86400e3);
  assert.equal(late(), 5, 'mỗi yêu cầu chỉ báo một lần');
  briefs.done(id, sales);
  briefs.done(briefs.open()[0].id, admin);
  assert.equal(briefs.open().length, 3);
});

test('hạn 2 giờ làm việc tính theo 08:30–21:00 giờ Việt Nam', () => {
  const { dueAt } = require('../src/lib/sla');
  const vn = (s) => new Date(`${s}:00+07:00`).toISOString();
  const sent = (s) => vn(s).slice(0, 19).replace('T', ' ');
  for (const [a, b] of [
    ['2026-12-30T10:00', '2026-12-30T12:00'], ['2026-12-30T19:00', '2026-12-30T21:00'],
    ['2026-12-30T20:00', '2026-12-31T09:30'], ['2026-12-30T22:00', '2026-12-31T10:30'],
    ['2026-12-31T03:00', '2026-12-31T10:30'], ['2026-12-31T21:00', '2027-01-01T10:30'],
  ]) assert.equal(dueAt(sent(a)), vn(b), a);
});

test('đổi mật khẩu, quên mật khẩu và M&T cấp lại mật khẩu', () => {
  const r = accounts.registerCustomer({ full_name: 'Quen MK', email: 'quen@t.local', password: PASS, password2: PASS });
  assert.throws(() => accounts.changePassword(r.id, 'sai-mat-khau1', 'Moi@12345', 'Moi@12345'), /hiện tại không đúng/);
  assert.throws(() => accounts.changePassword(r.id, PASS, 'yeu', 'yeu'), /từ 8 tới 200/);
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
    assert.throws(() => orders.createQuote(o, sales, { amount: bad, deposit_pct: 40, scope: 's', terms: 'Điều khoản' }), /số nguyên đồng/, `báo giá ${bad}`);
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

test('ô nhập cùng tên trong một trang có id riêng, nhãn trỏ đúng ô của mình', async () => {
  const ejs = require('ejs');
  const { fieldIds } = require('../src/middleware');
  const fieldId = fieldIds(), view = path.join(__dirname, '../views/partials/field.ejs');
  const draw = (name, errors) => ejs.renderFile(view, { name, label: name, fieldId, errors });
  const html = [await draw('reason'), await draw('amount'), await draw('reason', { reason: 'Thiếu' })];
  assert.deepEqual(html.map((h) => h.match(/<input[^>]* id="([^"]+)"/)[1]), ['f_reason', 'f_amount', 'f_reason_2']);
  for (const h of html) assert.equal(h.match(/label for="([^"]+)"/)[1], h.match(/<input[^>]* id="([^"]+)"/)[1]);
  assert.match(html[2], /aria-describedby="f_reason_2_e"[\s\S]*id="f_reason_2_e"/);
});

test('khách tự sửa yêu cầu tới trước báo giá, Sales được báo; tên Order lấy từ mô tả khi bỏ trống', () => {
  const { titleFrom } = require('../src/lib/orderForm');
  assert.equal(titleFrom(' Tên ', 'mô tả'), 'Tên');
  assert.equal(titleFrom('', '\n Làm web 5 trang \nchi tiết'), 'Làm web 5 trang');
  assert.equal(titleFrom('', 'x'.repeat(300)).length, 80);
  assert.equal(titleFrom('', ' '), '');
  const id = newOrder();
  const edit = (description, who = cus) => orders.update(id, who, { title: 'T', service_type: 'Thiết kế website', description });
  orders.submitOrder(id, cus);
  edit('chờ tiếp nhận');
  assignment.claimIntake(id, sales.id);
  edit('đang tư vấn');
  assert.equal(status(id), 'CONSULTING', 'sửa không đổi trạng thái');
  assert.ok(db.get("SELECT 1 FROM notifications WHERE user_id = ? AND title LIKE '%khách vừa sửa yêu cầu' AND link = ?", sales.id, `/orders/${id}`));
  assert.throws(() => edit('x', sales.id), /Không có quyền/);
  orders.createQuote(id, sales, { amount: 1_000_000, deposit_pct: 50, scope: 'S', terms: 'Điều khoản' });
  assert.throws(() => edit('sau báo giá'), /đã có báo giá/);
  assert.equal(db.get('SELECT description FROM orders WHERE id = ?', id).description, 'đang tư vấn');
});

test('sổ theo dõi: công nợ khớp báo cáo, kỳ theo giờ Việt Nam, tệp Excel giữ số 0 đầu và chặn công thức', () => {
  const reports = require('../src/services/reports');
  assert.equal(reports.periodStart('month', Date.parse('2026-12-31T17:30:00Z')), '2026-12-31 17:00:00', '00:30 ngày 1/1 giờ Việt Nam là tháng mới');
  assert.equal(reports.periodStart('year', Date.parse('2026-12-31T16:30:00Z')), '2025-12-31 17:00:00');
  const t = reports.totals('all'), sum = (rows, k) => rows.reduce((s, r) => s + r[k], 0), list = reports.customers();
  assert.ok(t.collected > 0);
  assert.equal(sum(list, 'outstanding'), t.receivable);
  assert.equal(sum(list, 'signed'), t.signed);
  assert.equal(sum(list, 'paid'), t.collected);
  assert.equal(sum(reports.transactions('all'), 'amount'), t.collected - t.paid_out);
  const { phone } = db.get("SELECT phone FROM users WHERE kind = 'customer' AND phone IS NOT NULL") || {};
  if (phone) assert.ok(reports.customers(`${phone.slice(0, 4)} ${phone.slice(4)}`).length >= 1);
  assert.equal(reports.customers('không-có-ai-như-vậy').length, 0);
  const text = require('../src/lib/sheet').sheet(['Đ'], [['0912345678', '=1+1', '-5', -5, 'a"b\n\tc', null]]).toString('utf16le');
  assert.equal(text, '\ufeff"Đ"\r\n"=""0912345678"""\t"\'=1+1"\t"\'-5"\t-5\t"a""b c"\t""\r\n');
});

test('hủy Order đã thu tiền: bắt buộc chọn hoàn tiền hoặc giữ cọc, chỉ M&T được hủy', () => {
  const mk = () => {
    const c = accounts.registerCustomer({ full_name: 'Huy', email: `huy${Math.random()}@t.local`, password: PASS, password2: PASS });
    accounts.review(c.id, adminId, { decision: 'approve' });
    const o = orders.create(c.id, { title: 't', service_type: 'Khác', description: 'd' }, true);
    assignment.claimIntake(o, sales.id);
    orders.createQuote(o, sales, { amount: 10_000_000, deposit_pct: 40, scope: 's', terms: 'Điều khoản' });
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
  assert.ok(n(adminId, `Có tin nhắn mới%(${code})`) >= 1, 'chưa có nhân viên → báo M&T');
  assignment.claimIntake(o, sales.id); assignment.claimAccount(o, acc.id);
  orders.postMessage(o, c.id, 'xin chào');
  assert.equal(n(sales.id, `Có tin nhắn mới%(${code})`), 1);
  assert.equal(n(acc.id, `Có tin nhắn mới%(${code})`), 1);
  orders.postMessage(o, sales.id, 'dạ chào bạn');
  assert.equal(n(c.id, `Có tin nhắn mới%(${code})`), 1, 'nhân viên nhắn → khách được báo');
  assert.equal(n(sales.id, `Có tin nhắn mới%(${code})`), 1, 'người gửi không tự nhận thông báo');
  orders.raiseDispute(o, c.id, { kind: 'complaint', title: 'Chậm', body: 'b' });
  assert.equal(n(acc.id, `%${code}: khiếu nại%`), 1, 'Account được báo khiếu nại');
  assert.equal(n(sales.id, `%${code}: khiếu nại%`), 0, 'Sales không phải người điều phối');

  orders.createQuote(o, sales, { amount: 10_000_000, deposit_pct: 40, scope: 's', terms: 'Điều khoản' });
  orders.acceptQuote(db.get("SELECT id FROM quotes WHERE order_id = ? AND status = 'SENT'", o).id, c.id, true);
  finance.declarePayment({ orderId: o, actorId: c.id, kind: 'deposit', amount: 4_000_000, ref: 'MGD-1' });
  assert.throws(() => finance.declarePayment({ orderId: o, actorId: c.id, kind: 'deposit', amount: 4_000_000, ref: 'MGD-1' }), /đã được khai báo/);
  finance.declarePayment({ orderId: o, actorId: c.id, kind: 'deposit', amount: 1_000_000, ref: 'MGD-2' });
});

test('tài khoản nhận tiền: thiếu hoặc sai biến thì không hiện số; chuỗi VietQR đúng chuẩn; mã QR không đổi', () => {
  const bank = require('../src/lib/bank');
  const env = { MTGECO_BANK: 'vcb', MTGECO_BANK_ACCOUNT: '0123 456 789', MTGECO_BANK_HOLDER: 'CONG TY A' };
  for (const bad of [{ MTGECO_BANK: 'XYZ' }, { MTGECO_BANK_ACCOUNT: '12' }, { MTGECO_BANK_ACCOUNT: '0123<b>' }, { MTGECO_BANK_HOLDER: '' }]) assert.equal(bank.info({ ...env, ...bad }), null);
  const b = bank.info(env);
  assert.equal(b.account, '0123456789');
  const p = bank.payload(b, 4_000_000, 'ORD12');
  assert.equal(p.slice(0, -4), '00020101021238540010A00000072701240006970436011001234567890208QRIBFTTA5303704540740000005802VN62090805ORD126304');
  // Ma trận này đã được giải ngược đúng bằng OpenCV; đổi qr.js thì phải quét lại trước khi cập nhật giá trị
  const { matrix } = require('../src/lib/qr');
  const bits = matrix(p).map((r) => r.map((x) => (x === null ? '?' : x ? '1' : '0')).join('')).join('');
  assert.ok(!bits.includes('?'));
  assert.equal(require('node:crypto').createHash('sha256').update(bits).digest('hex').slice(0, 16), 'd28dd4113b41380f');
  assert.throws(() => matrix('x'.repeat(153)), /quá dài/);
});

test('trễ hạn: chỉ tính Order đang triển khai, theo ngày Việt Nam, báo một lần', () => {
  const { isOverdue, OVERDUE_SQL } = require('../src/lib/sla');
  const at = Date.parse('2026-12-30T17:30:00Z'); // 00:30 ngày 31/12 giờ Việt Nam
  assert.equal(isOverdue({ status: 'IN_PROGRESS', deadline: '2026-12-30' }, at), true);
  assert.equal(isOverdue({ status: 'IN_PROGRESS', deadline: '2026-12-31' }, at), false);
  assert.equal(isOverdue({ status: 'QUOTED', deadline: '2026-12-01' }, at), false);
  assert.equal(isOverdue({ status: 'DEMO', deadline: null }, at), false);
  const id = newOrder();
  db.run("UPDATE orders SET deadline = '2020-01-01', status = 'IN_PROGRESS' WHERE id = ?", id);
  const js = db.all('SELECT * FROM orders').filter((o) => isOverdue(o)).map((o) => o.id);
  assert.deepEqual(db.all(`SELECT o.id FROM orders o WHERE ${OVERDUE_SQL}`).map((o) => o.id), js);
  const { warnLate } = require('../src/services/briefs');
  warnLate(); warnLate();
  assert.equal(db.get("SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND title = (SELECT 'Trễ hạn: ' || code || ' (hạn 01/01/2020)' FROM orders WHERE id = ?)", adminId, id).n, 1);
});

test('Việc của tôi: mỗi người chỉ thấy việc của mình, đúng từng bước, làm xong thì hết', () => {
  const { forStaff } = require('../src/services/todo');
  const S = fl('tdsales', ['SALES']), A = fl('tdacc', ['ACCOUNT']), P = fl('tdprj', ['PROJECT']);
  const as = (u, role) => ({ ...u, status: 'ACTIVE', roles: [role] });
  const id = newOrder();
  orders.submitOrder(id, cus);
  const code = db.get('SELECT code FROM orders WHERE id = ?', id).code;
  const see = (u, role) => forStaff(as(u, role)).todo.filter((t) => t.code === code).map((t) => t.button);
  const waits = (u, role) => forStaff(as(u, role)).waiting.some((o) => o.id === id);
  assert.deepEqual(see(S, 'SALES'), ['Nhận đơn']);
  assert.deepEqual(see(A, 'ACCOUNT'), []);
  assignment.claimIntake(id, S.id);
  assert.deepEqual(see(S, 'SALES'), ['Lập báo giá']);
  assert.deepEqual(see(sales2, 'SALES'), [], 'Sales khác không còn thấy đơn đã có người nhận');
  assert.deepEqual(see(A, 'ACCOUNT'), ['Nhận đơn']);
  assignment.claimAccount(id, A.id);
  const quote = () => orders.createQuote(id, S, { amount: 1_000_000, deposit_pct: 50, scope: 'S', terms: 'Điều khoản' });
  orders.rejectQuote(quote(), cus, 'đắt');
  assert.deepEqual(see(S, 'SALES'), ['Báo giá lại']);
  const q = quote();
  assert.deepEqual(see(S, 'SALES'), []);
  assert.ok(waits(S, 'SALES'));
  orders.acceptQuote(q, cus, true);
  finance.confirmPayment({ paymentId: finance.declarePayment({ orderId: id, actorId: cus, kind: 'deposit', amount: 500_000 }), adminId });
  assert.deepEqual(see(A, 'ACCOUNT'), ['Ghép đội']);
  assignment.startMatching(id, A);
  assignment.setNeedsPm(id, A, false);
  assignment.invite(id, A, P.id, 'PROJECT');
  assert.deepEqual(see(P, 'PROJECT'), ['Xem và trả lời']);
  assignment.respond(db.get("SELECT id FROM order_assignments WHERE order_id = ? AND user_id = ?", id, P.id).id, P.id, true);
  assignment.submitPlan(id, A);
  assert.deepEqual(see(A, 'ACCOUNT'), []);
  assignment.approvePlan(id, adminId, DEFAULT_RATES);
  assert.deepEqual(see(P, 'PROJECT'), ['Nộp sản phẩm']);
  orders.createTask(id, A, { title: 'Thiết kế', assignee_id: P.id, due_date: '2020-01-01' });
  const task = forStaff(as(P, 'PROJECT')).todo.find((t) => t.code === code);
  assert.equal(task.title, 'Thiết kế');
  assert.equal(task.late, true);
  const demo = orders.submitDeliverable(id, P, { kind: 'demo', task_id: db.get('SELECT id FROM tasks WHERE order_id = ?', id).id }, fake('td-demo'));
  assert.deepEqual(see(P, 'PROJECT'), []);
  assert.deepEqual(see(A, 'ACCOUNT'), ['Kiểm duyệt']);
  orders.reviewDeliverable(demo, A, true);
  assert.deepEqual(see(A, 'ACCOUNT'), []);
  assert.deepEqual(see(P, 'PROJECT'), ['Nộp file gốc'], 'khách chưa nghiệm thu được nếu thiếu file gốc');
  assert.deepEqual(forStaff({ ...as(S, 'SALES'), status: 'PENDING' }), { todo: [], waiting: [] });
});

test('không gian duyệt: ghim góp ý, giấu trao đổi nội bộ, yêu cầu sửa, duyệt; link demo chỉ nhận https', () => {
  const review = require('../src/services/review');
  const access = require('../src/services/access');
  const { forStaff } = require('../src/services/todo');
  const id = toDeposit(1_000_000);
  finance.confirmPayment({ paymentId: finance.declarePayment({ orderId: id, actorId: cus, kind: 'deposit', amount: 500_000 }), adminId });
  assignment.startMatching(id, acc); assignment.setNeedsPm(id, acc, false);
  assignment.respond(assignment.invite(id, acc, prj.id, 'PROJECT'), prj.id, true);
  assignment.submitPlan(id, acc); assignment.approvePlan(id, adminId, DEFAULT_RATES);
  const C = { id: cus, kind: 'customer' }, P = { ...prj, status: 'ACTIVE', roles: ['PROJECT'] }, A = { ...acc, status: 'ACTIVE', roles: ['ACCOUNT'] };
  const as = (u) => access.forOrder(u, id);
  for (const link of ['http://a.vn', 'javascript:alert(1)', 'data:text/html,x', 'abc']) assert.throws(() => orders.submitDeliverable(id, P, { kind: 'demo', link }, null), /https/);
  assert.throws(() => orders.submitDeliverable(id, P, { kind: 'final', link: 'https://a.vn' }, null), /File gốc cần/);
  assert.throws(() => orders.submitDeliverable(id, P, { kind: 'demo' }, null), /tệp hoặc dán link/);
  const d = orders.submitDeliverable(id, P, { kind: 'demo', link: 'https://demo.example/a' }, null);
  assert.equal(review.mediaOf(review.find(as(P), id, d)), null);
  assert.equal(files.resolve(A, 'deliverable', d, 'view'), null, 'chỉ có link thì không có tệp để mở');
  assert.throws(() => review.find(as(C), id, d), /Không tìm thấy/, 'khách chưa thấy bản chưa kiểm duyệt');
  assert.throws(() => review.find(as({ ...pm2, status: 'ACTIVE', roles: ['PM'] }), id, d), /Không tìm thấy/);
  review.add(as(A), A, id, d, { body: 'chuyện nội bộ' });
  orders.reviewDeliverable(d, A, true);
  assert.equal(review.comments(as(C), d).length, 0, 'khách không thấy góp ý nội bộ');
  assert.throws(() => review.add(as(C), C, id, d, { body: ' ' }), /viết nội dung/);
  assert.throws(() => review.add(as(C), C, id, d, { body: 'x', x: '101', y: '5' }), /Vị trí/);
  assert.throws(() => review.add(as(C), C, id, d, { body: 'x', x: 'NaN', y: '5' }), /Vị trí/);
  assert.throws(() => orders.customerDecision(id, cus, { decision: 'REVISE', deliverable_id: d }), /mô tả nội dung/, 'chưa góp ý thì chưa gửi được');
  const c = review.add(as(C), C, id, d, { body: 'Logo to hơn', x: '12.345', y: '60', at: '' });
  assert.deepEqual({ ...db.get('SELECT x, y, at_sec, internal FROM review_comments WHERE id = ?', c) }, { x: 12.35, y: 60, at_sec: null, internal: 0 });
  assert.throws(() => review.remove(as(P), P, id, d, c), /của bạn/);
  orders.customerDecision(id, cus, { decision: 'REVISE', deliverable_id: d });
  assert.equal(status(id), 'IN_PROGRESS');
  assert.ok(forStaff(P).todo.some((t) => t.href === `/orders/${id}/review/${d}`));
  review.resolve(as(P), P, id, d, c, true);
  assert.throws(() => review.remove(as(C), C, id, d, c), /chưa được xử lý/);
  review.resolve(as(C), C, id, d, c, false);
  assert.equal(review.openCounts(as(C), id)[d], 1, 'khách mở lại được khi chưa đạt');
  const other = toDeposit();
  assert.throws(() => review.find(access.forOrder(C, other), other, d), /Không tìm thấy/, 'không xem được qua Order khác');
  const fin = orders.submitDeliverable(id, P, { kind: 'final' }, fake('rv-final.zip'));
  assert.throws(() => review.find(as(P), id, fin), /Không tìm thấy/, 'file gốc không mở trong không gian duyệt');
});

test('chức vụ và bảng thi đua: chỉ nhận chức vụ hợp lệ; hoa hồng chỉ tính tiền đã chi', () => {
  const crafts = require('../src/lib/crafts'), { SERVICE_TYPES } = require('../src/lib/labels'), board = require('../src/services/board');
  assert.deepEqual(Object.keys(crafts.CRAFTS), SERVICE_TYPES.filter((s) => s !== 'Khác'));
  assert.deepEqual(crafts.clean(['Dịch thuật', '<b>', 'Dịch thuật']), ['Dịch thuật']);
  assert.deepEqual(crafts.parse('Dịch thuật, Khác'), ['Dịch thuật']);
  db.run("UPDATE freelancer_profiles SET service_types = 'Dịch thuật' WHERE user_id = ?", prj.id);
  const { top, me } = board.achievements(prj.id);
  const want = db.get("SELECT COALESCE(SUM(amount), 0) AS s FROM commissions WHERE user_id = ? AND status = 'PAID'", prj.id).s;
  assert.equal(me.earned, want);
  assert.deepEqual(me.titles, ['Dịch thuật']);
  assert.ok(me.jobs > 0);
  assert.ok(top.every((m, i) => !i || top[i - 1].earned >= m.earned));
  assert.deepEqual(board.achievements(prj.id, 'Dịch thuật').top.map((m) => m.id), [prj.id]);
});

test('chấm sao và chọn người: chỉ khách của Order đã nghiệm thu được chấm; người được chọn đứng đầu gợi ý', () => {
  const members = require('../src/services/members');
  const M = fl('starA', ['PROJECT']), N = fl('starB', ['PROJECT']);
  const codeOf = (u) => db.get('SELECT code FROM users WHERE id = ?', u.id).code;
  assert.equal(members.shortName('Đinh Quang Vinh'), 'Quang Vinh');
  assert.equal(members.pick(codeOf(M)), M.id);
  assert.equal(members.pick('FL99999'), null);
  assert.equal(members.pick(db.get("SELECT code FROM users WHERE kind = 'admin'").code), null);
  const id = orders.create(cus, { title: 'T', service_type: 'Thiết kế website', description: 'D', preferred_id: N.id }, false);
  assert.equal(assignment.suggest(id, 'PROJECT')[0].id, N.id);
  assert.equal(assignment.suggest(id, 'PROJECT')[0].chosen, true);
  for (const u of [M, N]) db.run("INSERT INTO order_assignments (order_id, user_id, role, status) VALUES (?, ?, 'PROJECT', 'LOCKED')", id, u.id);
  const order = () => db.get('SELECT * FROM orders WHERE id = ?', id), C = { id: cus };
  const vote = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [`m${k}`, v]));
  assert.throws(() => members.rate(order(), C, vote({ [M.id]: '5' })), /ký biên bản/, 'chưa nghiệm thu');
  db.run("UPDATE orders SET status = 'RECONCILIATION' WHERE id = ?", id);
  assert.throws(() => members.rate(order(), { id: M.id }, vote({ [M.id]: '5' })), /ký biên bản/, 'không tự chấm cho mình');
  for (const bad of ['0', '6', '4.5', 'x']) assert.throws(() => members.rate(order(), C, vote({ [M.id]: bad })), /từ 1 đến 5/);
  assert.throws(() => members.rate(order(), C, vote({ [sales.id]: '5' })), /ít nhất một người/, 'người ngoài đội không được tính');
  members.rate(order(), C, vote({ [M.id]: '5', [N.id]: '2' }));
  members.rate(order(), C, vote({ [M.id]: '4' }));
  const of = (u) => members.list().find((m) => m.id === u.id);
  assert.deepEqual([of(M).stars, of(M).votes, of(N).stars], [4, 1, 2], 'chấm lại thay điểm cũ, không cộng thêm lượt');
  assert.ok(members.list().findIndex((m) => m.id === M.id) < members.list().findIndex((m) => m.id === N.id));
  db.run('UPDATE freelancer_profiles SET hidden = 1 WHERE user_id = ?', M.id);
  assert.equal(of(M), undefined);
  assert.equal(members.pick(codeOf(M)), null, 'đã ẩn thì không chọn được');
});

test('đăng ký từ web: phải đồng ý điều khoản, ghi lại bản đã đồng ý, tối đa 10 tài khoản mỗi giờ từ một mạng', async (t) => {
  const server = require('../src/server').listen(0);
  t.after(() => server.close());
  await new Promise((r) => server.once('listening', r));
  const url = `http://127.0.0.1:${server.address().port}`;
  for (const p of ['/dieu-khoan', '/chinh-sach-bao-mat']) assert.equal((await fetch(url + p)).status, 200, p);
  const signup = async (n, extra) => {
    const page = await fetch(`${url}/register/customer`);
    const cookie = page.headers.get('set-cookie').split(';')[0], _csrf = (await page.text()).match(/name="_csrf" value="([^"]+)"/)[1];
    return fetch(`${url}/register/customer`, { method: 'POST', redirect: 'manual', headers: { cookie }, body: new URLSearchParams({ _csrf, email: `web${n}@t.local`, password: PASS, password2: PASS, ...extra }) });
  };
  assert.equal((await signup(0)).status, 422, 'chưa đồng ý');
  assert.equal(db.get("SELECT COUNT(*) AS n FROM users WHERE email LIKE 'web%'").n, 0);
  for (let i = 1; i <= 10; i++) assert.equal((await signup(i, { agree: '1' })).status, 302);
  const over = await signup(11, { agree: '1' });
  assert.equal(over.status, 422);
  assert.match(await over.text(), /quá nhiều tài khoản/);
  assert.equal(db.get("SELECT COUNT(*) AS n FROM audit_logs WHERE action = 'user.consent'").n, 10);
});

test('đăng nhập Google: tạo khách mới, vào lại đúng tài khoản, không chiếm được tài khoản có sẵn, từ chối lượt giả', async (t) => {
  const throttle = require('../src/lib/throttle');
  for (const ip of ['127.0.0.1', '::ffff:127.0.0.1', '::1']) throttle.clear(`signup:${ip}`);
  const server = require('../src/server').listen(0), realFetch = globalThis.fetch;
  t.after(() => { server.close(); globalThis.fetch = realFetch; delete process.env.MTGECO_GOOGLE_ID; delete process.env.MTGECO_GOOGLE_SECRET; });
  await new Promise((r) => server.once('listening', r));
  const url = `http://127.0.0.1:${server.address().port}`;
  const csrfOf = async (res) => (await res.text()).match(/name="_csrf" value="([^"]+)"/)[1];
  assert.doesNotMatch(await (await realFetch(`${url}/login`)).text(), /auth\/google/, 'chưa có khóa thì không hiện nút');
  Object.assign(process.env, { MTGECO_GOOGLE_ID: 'app-id', MTGECO_GOOGLE_SECRET: 'bi-mat' });

  // who = điều Google trả về; tamper = sửa id_token hoặc địa chỉ quay về
  const attempt = async (who, form, tamper = {}) => {
    const page = await realFetch(`${url}/login`), cookie = page.headers.get('set-cookie').split(';')[0];
    const go = await realFetch(`${url}/auth/google`, { method: 'POST', redirect: 'manual', headers: { cookie }, body: new URLSearchParams({ _csrf: await csrfOf(page), ...form }) });
    if (go.status !== 302) return { status: go.status, text: await go.text() };
    const q = new URL(go.headers.get('location')).searchParams;
    globalThis.fetch = async (u, o) => {
      if (!String(u).startsWith('https://oauth2.googleapis.com/')) return realFetch(u, o);
      assert.equal(require('node:crypto').createHash('sha256').update(o.body.get('code_verifier')).digest('base64url'), q.get('code_challenge'));
      const claims = { iss: 'https://accounts.google.com', aud: 'app-id', exp: Date.now() / 1000 + 600, nonce: q.get('nonce'), email_verified: true, ...who, ...tamper.claims };
      return Response.json({ id_token: `x.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.x` });
    };
    const back = await realFetch(`${url}/auth/google/callback?code=c&state=${tamper.state || q.get('state')}`, { redirect: 'manual', headers: { cookie } });
    return { status: back.status, to: back.headers.get('location'), text: await back.text(), cookie: back.headers.get('set-cookie')?.split(';')[0] };
  };
  const row = (email) => db.get('SELECT * FROM users WHERE email = ?', email);
  const lan = { sub: 'g-1', email: 'Lan@gmail.test', name: 'Lan' };

  assert.equal((await attempt(lan, { signup: '1' })).status, 422, 'form đăng ký: phải đồng ý trước');
  assert.match((await attempt(lan, {})).text, /chưa có tài khoản/, 'trang đăng nhập: chưa có tài khoản thì mời đồng ý');
  assert.equal(row('lan@gmail.test'), undefined);
  const made = await attempt(lan, { signup: '1', agree: '1', company: 'Cty Lan', google_sub: 'gia-mao', next: '//xau.test' });
  assert.equal(made.to, '/customer');
  const u = row('lan@gmail.test');
  assert.deepEqual([u.kind, u.status, u.google_sub, u.full_name], ['customer', 'ACTIVE', 'g-1', 'Lan']);
  assert.equal(db.get('SELECT company FROM customer_profiles WHERE user_id = ?', u.id).company, 'Cty Lan');
  assert.equal((await attempt({ ...lan, email: 'lan.moi@gmail.test' }, { next: '/customer/profile' })).to, '/customer/profile', 'nhận ra theo mã Google, kể cả khi đổi email');

  const users = db.get('SELECT COUNT(*) AS n FROM users').n;
  for (const email of ['c@t.local', 'a@t.local']) assert.equal((await attempt({ sub: 'g-2', email }, { signup: '1', agree: '1' })).to, '/login', `${email} có sẵn, không được vào`);
  const eve = { sub: 'g-3', email: 'eve@gmail.test' }, ok = { signup: '1', agree: '1' };
  for (const [name, tamper] of Object.entries({
    'state sai': { state: 'x' }, 'nonce sai': { claims: { nonce: 'x' } }, 'cấp cho ứng dụng khác': { claims: { aud: 'x' } },
    'hết hạn': { claims: { exp: 1 } }, 'nguồn lạ': { claims: { iss: 'https://xau.test' } }, 'email chưa xác minh': { claims: { email_verified: false } },
  })) assert.equal((await attempt(eve, ok, tamper)).to, '/login', name);
  assert.equal(db.get('SELECT COUNT(*) AS n FROM users').n, users);
  // Form thường không gắn được mã Google
  accounts.registerCustomer({ email: 'f@t.local', password: PASS, password2: PASS, google_sub: 'g-9' });
  assert.equal(row('f@t.local').google_sub, null);
});

test('nhân viên sai mật khẩu quá 5 lần bị khóa tới khi M&T mở; khách hàng không bị khóa', async (t) => {
  const s = fl('khoa', ['SALES']), wrong = (who, n) => Array.from({ length: n }, () => accounts.login(who, 'sai-mat-khau1'));
  const row = () => db.get('SELECT failed_logins, locked_at FROM users WHERE id = ?', s.id);
  assert.deepEqual(wrong('khoa@t.local', 5), [null, null, null, null, null]);
  assert.equal(accounts.login('khoa@t.local', PASS).id, s.id, '5 lần sai vẫn vào được, và đếm lại từ đầu');
  assert.equal(row().failed_logins, 0);
  assert.deepEqual(wrong('khoa@t.local', 6).at(-1), { locked: true });
  assert.deepEqual(accounts.login('khoa@t.local', PASS), { locked: true }, 'đúng mật khẩu cũng không vào');
  assert.ok(db.get('SELECT 1 FROM notifications WHERE user_id = ? AND link = ?', adminId, `/admin/accounts/${s.id}`));

  const server = require('../src/server').listen(0);
  t.after(() => server.close());
  await new Promise((r) => server.once('listening', r));
  const url = `http://127.0.0.1:${server.address().port}`;
  const page = await fetch(`${url}/login`), cookie = page.headers.get('set-cookie').split(';')[0];
  const _csrf = (await page.text()).match(/name="_csrf" value="([^"]+)"/)[1];
  const res = await fetch(`${url}/login`, { method: 'POST', redirect: 'manual', headers: { cookie }, body: new URLSearchParams({ _csrf, identifier: 'khoa@t.local', password: PASS }) });
  assert.equal(res.status, 401);
  assert.match(await res.text(), /đã bị khóa/);

  accounts.unlock(s.id, adminId);
  assert.equal(accounts.login('khoa@t.local', PASS).id, s.id);
  assert.throws(() => accounts.unlock(s.id, adminId), /không bị khóa/);
  wrong('khoa@t.local', 6);
  const temp = accounts.resetPassword(s.id, adminId);
  assert.equal(accounts.login('khoa@t.local', temp).id, s.id, 'cấp mật khẩu tạm cũng mở khóa');
  assert.ok(wrong('c@t.local', 8).every((x) => x === null));
  assert.ok(accounts.login('c@t.local', PASS).id);
});

test('Order theo tháng không lưu thời hạn; Order sau được điền sẵn thông tin của chính khách đó', async (t) => {
  const server = require('../src/server').listen(0);
  t.after(() => server.close());
  await new Promise((r) => server.once('listening', r));
  const url = `http://127.0.0.1:${server.address().port}`;
  const login = async (email) => {
    accounts.registerCustomer({ email, password: PASS, password2: PASS, company: `Cty ${email}`, tax_code: '0101' });
    const page = await fetch(`${url}/login`), first = page.headers.get('set-cookie').split(';')[0];
    const _csrf = (await page.text()).match(/name="_csrf" value="([^"]+)"/)[1];
    const res = await fetch(`${url}/login`, { method: 'POST', redirect: 'manual', headers: { cookie: first }, body: new URLSearchParams({ _csrf, identifier: email, password: PASS }) });
    const cookie = res.headers.get('set-cookie').split(';')[0];
    return { cookie, form: async () => (await fetch(`${url}/customer/orders/new`, { headers: { cookie } })).text() };
  };
  const a = await login('thang@t.local'), b = await login('khac@t.local');
  const first = await a.form();
  assert.match(first, /Cty thang@t\.local\nMST 0101/, 'chưa có Order thì lấy từ hồ sơ doanh nghiệp');
  const body = new FormData();
  for (const [k, v] of Object.entries({ service_type: 'Thiết kế website', description: 'Chăm sóc web', billing: 'monthly', deadline: '2000-01-01', contact_info: 'Chị Lan 0900', invoice_info: 'Hóa đơn riêng', intent: 'submit' })) body.set(k, v);
  const sent = await fetch(`${url}/customer/orders?_csrf=${first.match(/name="_csrf" value="([^"]+)"/)[1]}`, { method: 'POST', redirect: 'manual', headers: { cookie: a.cookie }, body });
  assert.equal(sent.status, 302);
  const o = db.get("SELECT * FROM orders WHERE description = 'Chăm sóc web'");
  assert.deepEqual([o.billing, o.deadline, o.status], ['monthly', null, 'PENDING_INTAKE']);
  const next = await a.form();
  assert.ok(next.includes('Chị Lan 0900') && next.includes('Hóa đơn riêng'));
  assert.ok(!(await b.form()).includes('Chị Lan 0900'), 'không lộ thông tin sang khách khác');
});

test('trang Coder web: chỉ người được chọn xem được, tính 4% trên thu thuần, không lộ tên Order', async (t) => {
  const dev = fl('coder', ['PROJECT']);
  const id = orders.create(cus, { title: 'TEN-RIENG-CUA-KHACH', service_type: 'Thiết kế website', description: 'D' }, false);
  db.run("INSERT INTO payments (order_id, kind, amount, tax, deductions, declared_by, confirmed_by, confirmed_at, status) VALUES (?, 'deposit', 11000000, 1000000, 0, ?, ?, datetime('now'), 'CONFIRMED')", id, cus, adminId);
  const row = () => commission.devReport(dev.id).rows.find((r) => r.id === id);
  assert.deepEqual([row().net, row().open, row().lines], [10_000_000, 400_000, []]);

  const server = require('../src/server').listen(0);
  t.after(() => { server.close(); commission.setDevUser({ adminId, userId: null }); });
  await new Promise((r) => server.once('listening', r));
  const url = `http://127.0.0.1:${server.address().port}`;
  const page = await fetch(`${url}/login`), first = page.headers.get('set-cookie').split(';')[0];
  const _csrf = (await page.text()).match(/name="_csrf" value="([^"]+)"/)[1];
  const res = await fetch(`${url}/login`, { method: 'POST', redirect: 'manual', headers: { cookie: first }, body: new URLSearchParams({ _csrf, identifier: 'coder@t.local', password: PASS }) });
  const headers = { cookie: res.headers.get('set-cookie').split(';')[0] };
  assert.equal((await fetch(`${url}/fl/coder`, { headers })).status, 404, 'chưa được chọn');
  commission.setDevUser({ adminId, userId: dev.id });
  const html = await (await fetch(`${url}/fl/coder`, { headers })).text();
  assert.match(html, /href="\/fl\/coder"/);
  assert.ok(html.includes(db.get('SELECT code FROM orders WHERE id = ?', id).code) && !html.includes('TEN-RIENG-CUA-KHACH'));
});

test('gốc tên miền có robots.txt, sitemap.xml, favicon.ico; form liên hệ có ô đồng ý bắt buộc', async (t) => {
  const server = require('../src/server').listen(0);
  t.after(() => server.close());
  await new Promise((r) => server.once('listening', r));
  const url = `http://127.0.0.1:${server.address().port}`;
  for (const p of ['/robots.txt', '/sitemap.xml', '/favicon.ico']) assert.equal((await fetch(url + p)).status, 200, p);
  assert.match(await (await fetch(url)).text(), /name="agree" value="1" required/);
});

/** Giả máy chủ AI: trả lần lượt các câu trả lời, giữ lại nội dung đã gửi đi */
function fakeAI(t, answers) {
  const real = globalThis.fetch, sent = [];
  process.env.MTGECO_AI_KEY = 'khoa-thu';
  globalThis.fetch = async (url, init) => {
    if (!String(url).includes('api.anthropic.com')) return real(url, init);
    sent.push(JSON.parse(init.body));
    const a = answers.shift();
    return a ? Response.json({ stop_reason: 'end_turn', content: [{ type: 'text', text: JSON.stringify(a) }] }) : Response.json({ error: { type: 'overloaded_error' } }, { status: 529 });
  };
  t.after(() => { globalThis.fetch = real; delete process.env.MTGECO_AI_KEY; });
  return sent;
}
const WEB = 'Thiết kế website', ART = 'Thiết kế đồ họa & nhận diện', VIDEO = 'Sản xuất nội dung / video';
const withCraft = (key, roles, craft) => { const u = fl(key, roles); db.run('UPDATE freelancer_profiles SET service_types = ? WHERE user_id = ?', craft, u.id); return { ...u, status: 'ACTIVE', roles, crafts: craft ? [craft] : [] }; };

test('sắp xếp yêu cầu: đúng chức vụ mới thấy, AI bổ sung chức vụ, AI lỗi thì dùng từ khóa, không gửi liên hệ cho AI', async (t) => {
  const board = require('../src/services/board'), routing = require('../src/services/routing');
  const web = withCraft('rweb', ['PROJECT'], WEB), art = withCraft('rart', ['PROJECT'], ART), video = withCraft('rvideo', ['PROJECT'], VIDEO), pm = withCraft('rpm', ['PM'], '');
  const seen = (viewer, id) => board.postedOrders({ viewer, limit: Infinity }).some((o) => o.id === id);
  const make = (description) => orders.create(cus, { title: 'Yêu cầu', service_type: WEB, description }, false);
  const order = (id) => db.get('SELECT * FROM orders WHERE id = ?', id);

  const one = make('Làm trang giới thiệu'), two = make('Website và LOGO mới'); // chưa có khóa AI: theo từ khóa
  for (const id of [one, two]) { db.run("UPDATE orders SET status = 'PENDING_INTAKE', submitted_at = datetime('now') WHERE id = ?", id); await routing.route(id); }
  assert.deepEqual([web, art, video, pm].map((u) => seen(u, one)), [true, false, false, false]);
  assert.deepEqual([web, art, video, pm].map((u) => seen(u, two)), [true, true, false, true]);
  assert.ok(seen({ id: sales.id, roles: ['SALES'], crafts: [] }, one), 'Sales luôn thấy để tiếp nhận');
  assert.ok(db.get("SELECT 1 FROM notifications WHERE user_id = ? AND title LIKE '%' || ?", art.id, order(two).code));
  assert.ok(!db.get("SELECT 1 FROM notifications WHERE user_id = ? AND title LIKE '%' || ?", video.id, order(two).code));
  db.run("UPDATE orders SET status = 'IN_PROGRESS' WHERE id = ?", two);
  assert.equal(board.postedOrders({ group: 'running', viewer: art, limit: Infinity }).some((o) => o.id === two), false, 'đã triển khai thì chỉ người tham gia thấy');

  const sent = fakeAI(t, [{ crafts: [VIDEO, 'bịa'], needs_pm: false, note: 'Cần phim giới thiệu' }]);
  const three = make('Giới thiệu sinh động, gọi 0901 234 567 hoặc a@b.vn');
  db.run("UPDATE orders SET status = 'PENDING_INTAKE', submitted_at = datetime('now') WHERE id = ?", three);
  await routing.route(three);
  assert.equal(order(three).match_crafts, `${WEB}, ${VIDEO}`);
  assert.ok(seen(video, three) && !seen(art, three));
  assert.doesNotMatch(JSON.stringify(sent[0].messages), /0901|a@b/);
  await routing.route(three); // lượt này AI báo lỗi
  assert.equal(order(three).match_crafts, WEB);
});

test('chat: Ti hỏi, tìm đúng người, không có ai thì xin liên hệ; Admin thay người thì người cũ mất quyền xem', async (t) => {
  const chat = require('../src/services/chat');
  const c = { id: accounts.registerCustomer({ email: 'chat@t.local', full_name: 'Khách Chat', password: PASS, password2: PASS }).id, kind: 'customer' };
  const last = (id) => chat.messages(id).at(-1).body, chatOf = (id) => chat.forUser(admin, id);
  db.run("UPDATE freelancer_profiles SET availability = 'AWAY'"); // các bài trước để lại nhiều người
  const a = withCraft('chata', ['PROJECT'], WEB), b = withCraft('chatb', ['PROJECT'], WEB);

  const id = chat.send(c, null, 'Chào bạn');
  await chat.turn(id);
  assert.equal(last(id), chat.ASK_TOPIC);
  assert.equal(chat.send(c, null, WEB), id, 'vẫn là cuộc đang mở');
  await chat.turn(id);
  assert.deepEqual([chatOf(id).status, chatOf(id).staff_id, chatOf(id).topic], ['OPEN', a.id, WEB]);
  assert.ok(chat.forUser(a, id) && !chat.forUser(b, id) && !chat.forUser({ id: cus, kind: 'customer' }, id));
  chat.send(a, id, 'Chào anh/chị');
  assert.throws(() => chat.send(admin, id, 'x'), /chỉ xem/);
  assert.throws(() => chat.replace(adminId, id, b.id, ''), /lý do/);
  assert.throws(() => chat.replace(adminId, id, a.id, 'x'), /đang phụ trách/);
  chat.replace(adminId, id, b.id, 'Giải thích chưa rõ');
  assert.ok(!chat.forUser(a, id) && chat.forUser(b, id));
  assert.throws(() => chat.send(a, id, 'x'), /không còn ở trong/);
  assert.ok(!chat.messages(id).some((m) => m.body.includes('chưa rõ')), 'khách không thấy lý do');
  chat.replace(adminId, id, null, 'Chưa có người hợp');
  assert.equal(chatOf(id).status, 'WAITING');
  assert.throws(() => chat.leaveContact(c, id, 'abc'), /hợp lệ/);
  chat.leaveContact(c, id, '0901 234 567');
  assert.throws(() => chat.leaveContact(c, id, '0901 234 567'), /không cần/);
  const brief = db.get('SELECT * FROM briefs ORDER BY id DESC LIMIT 1');
  assert.deepEqual([brief.service, brief.contact, brief.name], [WEB, '0901 234 567', 'Khách Chat']);
  chat.close(c, id);
  assert.throws(() => chat.send(c, id, 'x'), /đã kết thúc/);

  const sent = fakeAI(t, [{ ready: false, topic: 'Khác', reply: 'Video dài bao lâu?' }, { ready: true, topic: VIDEO, reply: '' }]);
  const two = chat.send(c, null, 'Cần làm clip');
  assert.notEqual(two, id);
  await chat.turn(two);
  assert.equal(last(two), 'Video dài bao lâu?');
  chat.send(c, two, '30 giây');
  const slow = chat.turn(two);
  await slow;
  assert.equal(chatOf(two).status, 'WAITING', 'không có ai làm video');
  assert.match(last(two), /để lại số điện thoại/);
  assert.equal(sent.length, 2);
});

test('trang chat, trang chủ nhân viên và hồ sơ mở được; đổi mật khẩu nằm trong hồ sơ', async (t) => {
  const throttle = require('../src/lib/throttle');
  for (const ip of ['127.0.0.1', '::ffff:127.0.0.1', '::1']) throttle.clear(`ip:${ip}`);
  const server = require('../src/server').listen(0);
  t.after(() => server.close());
  await new Promise((r) => server.once('listening', r));
  const url = `http://127.0.0.1:${server.address().port}`;
  const csrfIn = (html) => html.match(/name="_csrf" value="([^"]+)"/)[1];
  const login = async (identifier) => {
    const page = await fetch(`${url}/login`), cookie = page.headers.get('set-cookie').split(';')[0];
    const res = await fetch(`${url}/login`, { method: 'POST', redirect: 'manual', headers: { cookie }, body: new URLSearchParams({ _csrf: csrfIn(await page.text()), identifier, password: PASS }) });
    const headers = { cookie: res.headers.get('set-cookie').split(';')[0] };
    return {
      get: (p) => fetch(url + p, { headers, redirect: 'manual' }),
      post: async (p, from, body) => fetch(url + p, { method: 'POST', headers, redirect: 'manual', body: new URLSearchParams({ _csrf: csrfIn(await (await fetch(url + from, { headers })).text()), ...body }) }),
    };
  };
  const c = await login('chat@t.local'), staff = await login('chatb@t.local'), boss = await login('a@t.local');
  db.run("UPDATE chats SET status = 'CLOSED'");
  assert.equal((await c.post('/chat', '/chat', { body: '<b>Cần làm website</b>' })).headers.get('location'), '/chat');
  const { id, staff_id } = db.get('SELECT * FROM chats ORDER BY id DESC LIMIT 1');
  const html = await (await c.get('/chat')).text();
  assert.match(html, /&lt;b&gt;Cần làm website/);
  assert.match(html, /data-state="OPEN-/);
  const mine = db.get("SELECT id FROM users WHERE email = 'chatb@t.local'").id;
  const other = staff_id === mine ? db.get("SELECT id FROM users WHERE email = 'chata@t.local'").id : mine;
  assert.equal((await staff.get(`/chat/${id}`)).status, staff_id === mine ? 200 : 404);
  assert.equal((await staff.post(`/chat/${id}/staff`, '/fl/profile', { staff: '', reason: 'x' })).status, 403, 'nhân viên không tự đổi người');
  assert.match(await (await boss.get(`/chat/${id}`)).text(), /Đưa ra và thay người/);
  await boss.post(`/chat/${id}/staff`, `/chat/${id}`, { staff: other, reason: 'Thử' });
  assert.equal((await staff.get(`/chat/${id}`)).status, other === mine ? 200 : 404);
  assert.equal((await staff.get('/fl/home')).status, 200);
  assert.equal((await staff.get('/chat')).status, 200);
  assert.equal((await boss.get('/chat')).status, 200);

  for (const [who, page] of [[c, '/customer/profile'], [staff, '/fl/profile'], [boss, '/admin/security']]) {
    assert.match(await (await who.get(page)).text(), /action="\/account\/password"/);
    assert.equal((await who.get('/account/password')).headers.get('location'), `${page}#mat-khau`);
  }
  const moi = 'Moi@12345';
  assert.equal((await c.post('/account/password', '/customer/profile', { current: PASS, password: moi, password2: moi })).headers.get('location'), '/customer/profile');
});

test('thông báo đẩy: chỉ gọi máy chủ của hãng trình duyệt, chữ ký đúng, không kèm nội dung, máy đã gỡ thì xóa', async (t) => {
  const push = require('../src/services/push'), crypto = require('node:crypto');
  const u = accounts.registerCustomer({ email: 'push@t.local', password: PASS, password2: PASS }).id;
  for (const bad of ['', 'abc', 'http://fcm.googleapis.com/x', 'https://127.0.0.1/x', 'https://fcm.googleapis.com.evil.vn/x', 'https://evilfcm.googleapis.com.vn/', 'https://fcm.googleapis.com:8443/x']) assert.equal(push.add(u, bad), false, bad);
  const url = 'https://fcm.googleapis.com/fcm/send/may-1';
  assert.ok(push.add(u, url));
  const real = globalThis.fetch, calls = [];
  let status = 201;
  globalThis.fetch = async (to, init) => { calls.push([to, init]); return new Response(null, { status }); };
  t.after(() => { globalThis.fetch = real; });
  const { notify } = require('../src/services/core');
  notify(u, 'Nội dung riêng', '/orders/99#messages');
  await push.flush();
  const mine = calls.filter(([to]) => to === url);
  assert.equal(mine.length, 1);
  assert.equal(mine[0][1].body, undefined);
  const [, jwt, k] = mine[0][1].headers.Authorization.match(/^vapid t=(.+), k=(.+)$/), [h, p, s] = jwt.split('.'), raw = Buffer.from(k, 'base64url');
  const key = crypto.createPublicKey({ format: 'jwk', key: { kty: 'EC', crv: 'P-256', x: raw.subarray(1, 33).toString('base64url'), y: raw.subarray(33).toString('base64url') } });
  assert.ok(crypto.verify('sha256', Buffer.from(`${h}.${p}`), { key, dsaEncoding: 'ieee-p1363' }, Buffer.from(s, 'base64url')));
  assert.equal(JSON.parse(Buffer.from(p, 'base64url')).aud, 'https://fcm.googleapis.com');
  assert.equal(push.latest(u).title, 'Nội dung riêng');
  db.run("UPDATE notifications SET read_at = datetime('now') WHERE user_id = ?", u);
  push.wake(u); await push.flush();
  assert.equal(calls.filter(([to]) => to === url).length, 1, 'đã đọc thì không đẩy');
  notify(u, 'x'); status = 410; await push.flush();
  assert.equal(db.get('SELECT COUNT(*) n FROM push_subscriptions WHERE user_id = ?', u).n, 0);
});

test('chat chờ quá 30 phút làm việc: báo nhân viên và Admin một lần; đã trả lời thì thôi; đổi người thì tính lại', () => {
  const chat = require('../src/services/chat'), { warnLate } = require('../src/services/briefs');
  db.run("UPDATE chats SET status = 'CLOSED'");
  const s1 = withCraft('wait1', ['PROJECT'], WEB), s2 = withCraft('wait2', ['PROJECT'], WEB);
  const c = { id: accounts.registerCustomer({ email: 'wait@t.local', full_name: 'Khách Chờ', password: PASS, password2: PASS }).id, kind: 'customer' };
  const id = chat.send(c, null, 'Cần làm web');
  const at = (time) => db.run('UPDATE chat_messages SET created_at = ? WHERE chat_id = ?', time, id);
  const n = (uid) => db.get("SELECT COUNT(*) n FROM notifications WHERE user_id = ? AND title LIKE 'Khách Chờ%30 phút%'", uid).n;
  chat.replace(adminId, id, s1.id, 'Giao');
  at('2026-11-02 03:00:00'); // 10:00 giờ Việt Nam
  const check = (time) => warnLate(Date.parse(time));
  check('2026-11-02T03:29:00Z'); assert.equal(n(s1.id), 0);
  check('2026-11-02T03:31:00Z'); check('2026-11-02T04:31:00Z');
  assert.deepEqual([n(s1.id), n(adminId)], [1, 1]);
  chat.replace(adminId, id, s2.id, 'Chậm');
  db.run("UPDATE chat_messages SET created_at = '2026-11-02 13:50:00' WHERE id = (SELECT MAX(id) FROM chat_messages WHERE chat_id = ?)", id); // 20:50
  check('2026-11-02T15:00:00Z'); assert.equal(n(s2.id), 0, 'ngoài giờ không tính');
  check('2026-11-03T01:51:00Z'); assert.equal(n(s2.id), 1);
  chat.send(s2, id, 'Chào bạn');
  check('2026-11-05T05:00:00Z'); assert.equal(n(adminId), 2);
});

test('mở đúng trang thì thông báo thành đã đọc; bật, tắt thông báo đẩy qua web; đăng xuất thì máy thôi nhận', async (t) => {
  const throttle = require('../src/lib/throttle');
  for (const ip of ['127.0.0.1', '::ffff:127.0.0.1', '::1']) throttle.clear(`ip:${ip}`);
  const server = require('../src/server').listen(0);
  t.after(() => server.close());
  await new Promise((r) => server.once('listening', r));
  const url = `http://127.0.0.1:${server.address().port}`, csrfIn = (html) => html.match(/name="_csrf" value="([^"]+)"/)[1];
  assert.equal((await fetch(`${url}/push/latest`)).status, 401);
  assert.equal((await fetch(`${url}/sw.js`)).status, 200);
  const page = await fetch(`${url}/login`), cookie = page.headers.get('set-cookie').split(';')[0];
  const res = await fetch(`${url}/login`, { method: 'POST', redirect: 'manual', headers: { cookie }, body: new URLSearchParams({ _csrf: csrfIn(await page.text()), identifier: 'push@t.local', password: PASS }) });
  const headers = { cookie: res.headers.get('set-cookie').split(';')[0] };
  const u = db.get("SELECT id FROM users WHERE email = 'push@t.local'").id;
  const { notify } = require('../src/services/core');
  db.run("UPDATE notifications SET read_at = datetime('now') WHERE user_id = ?", u);
  notify(u, 'A', '/customer/staff'); notify(u, 'B', '/customer/staff#x'); notify(u, 'C', '/customer/staffs');
  const html = await (await fetch(`${url}/customer/staff`, { headers })).text();
  assert.deepEqual(db.all('SELECT title FROM notifications WHERE user_id = ? AND read_at IS NULL', u).map((x) => x.title), ['C']);
  assert.match((await (await fetch(`${url}/push/latest`, { headers })).json()).title, /^C$/);
  const post = (p, body) => fetch(url + p, { method: 'POST', headers, redirect: 'manual', body: new URLSearchParams({ _csrf: csrfIn(html), ...body }) });
  const count = () => db.get('SELECT COUNT(*) n FROM push_subscriptions WHERE user_id = ?', u).n, endpoint = 'https://web.push.apple.com/may-2';
  assert.equal((await post('/push', { endpoint: 'https://10.0.0.1/' })).status, 400);
  assert.equal((await post('/push', { endpoint })).status, 204);
  assert.equal(count(), 1);
  await post('/push/off', { endpoint }); assert.equal(count(), 0);
  await post('/push', { endpoint }); await post('/logout', {}); assert.equal(count(), 0);
});

test('dữ liệu lạ không làm web báo sự cố: ô chữ chỉ nhận chuỗi, ô chọn nhiều và số sao giữ nguyên', async (t) => {
  const { plain } = require('../src/lib/form');
  const body = { title: ['a', 'b'], note: { k: 'v' }, name: 'An', ids: ['1', { x: 1 }], stars: { m1: '5', m2: ['4'] } };
  plain(body); plain(undefined);
  assert.deepEqual(body, { name: 'An', ids: ['1'], stars: { m1: '5' } });
  const server = require('../src/server').listen(0);
  t.after(() => server.close());
  await new Promise((r) => server.once('listening', r));
  const url = `http://127.0.0.1:${server.address().port}`, page = await fetch(`${url}/login`), headers = { cookie: page.headers.get('set-cookie').split(';')[0] };
  const _csrf = (await page.text()).match(/name="_csrf" value="([^"]+)"/)[1];
  for (const k of ['identifier[]', 'identifier[x]']) assert.equal((await fetch(`${url}/login`, { method: 'POST', headers, body: new URLSearchParams({ _csrf, [k]: 'x', 'password[]': 'y' }) })).status, 401);
});

test('chat chưa có nhân viên: Admin được báo để giao người, và được báo khi khách nhắn thêm', async () => {
  const chat = require('../src/services/chat');
  const c = { id: accounts.registerCustomer({ email: 'khachhai@t.local', full_name: 'Khách Hai', password: PASS, password2: PASS }).id, kind: 'customer' };
  db.run("UPDATE freelancer_profiles SET availability = 'AWAY'");
  const id = chat.send(c, null, 'Dịch thuật hợp đồng');
  await chat.turn(id);
  const n = (like) => db.get('SELECT COUNT(*) n FROM notifications WHERE user_id = ? AND title LIKE ?', adminId, like).n;
  assert.equal(n('Khách Hai cần tư vấn Dịch thuật%'), 1);
  db.run("UPDATE notifications SET read_at = datetime('now') WHERE user_id = ?", adminId);
  chat.leaveContact(c, id, 'a@b.vn'); chat.send(c, id, 'Còn một ý nữa'); chat.send(c, id, 'và nữa');
  assert.equal(n('Khách Hai nhắn thêm%'), 1);
});

test('nội dung trang chủ: trống thì không hiện; điền rồi thì hiện giá, dự án, pháp lý, hoàn tiền; chữ không chạy thành mã', async (t) => {
  const site = require('../src/services/site');
  const server = require('../src/server').listen(0);
  t.after(() => server.close());
  await new Promise((r) => server.once('listening', r));
  const url = `http://127.0.0.1:${server.address().port}`, page = async (p) => (await fetch(url + p)).text();
  const empty = await page('/');
  assert.doesNotMatch(empty, /service-price|Dự án đã làm|Mã số thuế:/);
  assert.doesNotMatch(await page('/dieu-khoan'), /Hoàn tiền, giữ cọc và khiếu nại/);
  assert.ok(site.missing().length >= 4);
  site.save(adminId, { price0: '5.000.000', price_note: 'Chưa gồm VAT', tax_code: '0101234567', rep: '<b>A</b>', refund: 'Hoàn 100% trước khi làm' });
  const img = `${Date.now()}.png`; fs.writeFileSync(path.join(files.ROOT, img), Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex'));
  site.addWork(adminId, { title: 'Web "Sen Vàng"', summary: '<script>x</script>', link: 'https://a.vn', allowed: '1' }, { path: img, name: 'a.png' });
  const html = await page('/');
  assert.match(html, /Từ 5\.000\.000/); assert.match(html, /Chưa gồm VAT/); assert.match(html, /Mã số thuế: 0101234567/); assert.match(html, /&lt;b&gt;A/); assert.match(html, /Dự án đã làm/);
  assert.doesNotMatch(html, /<script>x/);
  assert.match(await page('/dieu-khoan'), /Hoàn 100% trước khi làm/);
  const { id } = site.works()[0];
  assert.equal((await fetch(`${url}/du-an/${id}`)).headers.get('content-type'), 'image/png');
  site.removeWork(adminId, id);
  assert.equal((await fetch(`${url}/du-an/${id}`)).status, 404);
});
