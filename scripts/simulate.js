'use strict';
/**
 * Mô phỏng ngẫu nhiên: nhiều khách (dễ tính, khó tính, vô lý, quỵt tiền, trả thiếu, đòi hoàn tiền, spam khiếu nại…)
 * và nhân viên làm việc; sau mỗi bước kiểm tra các bất biến về tiền, hoa hồng và trạng thái.
 *   node scripts/simulate.js [seed] [số_Order]      (CANCEL=0.1 để ít hủy ngẫu nhiên hơn, DIAG=1 để xem Order kẹt)
 * Chạy trên CSDL trong bộ nhớ, không đụng dữ liệu thật. BUGS = vi phạm bất biến hoặc lỗi không phải lỗi nghiệp vụ; OBSERVE = điểm thiết kế cần cân nhắc.
 */
process.env.MTGECO_DB = ':memory:';
const fs = require('node:fs'), path = require('node:path'), os = require('node:os');
process.env.MTGECO_STORAGE = fs.mkdtempSync(path.join(os.tmpdir(), 'sim-'));
const root = path.join(__dirname, '..');
const db = require(root + '/src/db');
const accounts = require(root + '/src/services/accounts');
const orders = require(root + '/src/services/orders');
const assignment = require(root + '/src/services/assignment');
const finance = require(root + '/src/services/finance');
const commission = require(root + '/src/services/commission');
const flow = require(root + '/src/services/orderFlow');
const files = require(root + '/src/services/files');
const password = require(root + '/src/lib/password');
const { DEFAULT_RATES, SERVICE_TYPES } = require(root + '/src/lib/labels');

const CF = Number(process.env.CANCEL ?? 1);
const SEED = Number(process.argv[2] || 1), ROUNDS = Number(process.argv[3] || 200), MAXSTEPS = 90;
let s = SEED >>> 0;
const rnd = () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const pick = (a) => a[Math.floor(rnd() * a.length)];
const chance = (p) => rnd() < p;
const int = (a, b) => a + Math.floor(rnd() * (b - a + 1));

const P = 'Sim@12345';
const fake = (n) => { const f = `${n}-${Math.random().toString(36).slice(2)}`; fs.writeFileSync(path.join(files.ROOT, f), 'x'); return { path: f, name: n }; };
const adminId = db.run("INSERT INTO users (code, kind, email, password_hash, status) VALUES ('MT1','admin','a@s.local',?,'ACTIVE')", password.hash(P)).lastInsertRowid;
let uk = 0;
const fl = (role) => { uk++; const r = accounts.registerFreelancer({ full_name: role + uk, dob: '1990-01-01', email: `${role}${uk}@s.local`, phone: `09${String(10000000 + uk)}`, password: P, password2: P, member_code: `${role}${uk}.s`, roles: [role] }); accounts.submitVerification(r.id, { bank_name: 'B', bank_account: '1' }, { cv: fake('cv') }); accounts.review(r.id, adminId, { decision: 'approve', roles: [role] }); return r.id; };
const staff = { SALES: [fl('SALES'), fl('SALES'), fl('SALES')], ACCOUNT: [fl('ACCOUNT'), fl('ACCOUNT')], PM: [fl('PM'), fl('PM')], PROJECT: [fl('PROJECT'), fl('PROJECT'), fl('PROJECT'), fl('PROJECT'), fl('PROJECT'), fl('PROJECT')], REFERRER: [fl('REFERRER')] };
const slow = fl('PROJECT'); staff.PROJECT.push(slow);
const U = (id) => ({ id, kind: 'freelancer' });
const ADM = { id: adminId, kind: 'admin' };

// Khách nhiều tính cách
const PERSONAS = ['dễ tính', 'khó tính', 'vô lý', 'quỵt tiền', 'đổi ý liên tục', 'khiếu nại liên tục', 'đòi hoàn tiền', 'trả thiếu', 'spam'];
const customers = [];
for (let i = 0; i < 12; i++) {
  const r = accounts.registerCustomer({ full_name: `Khach ${i}`, email: `k${i}@s.local`, password: P, password2: P, referrer_code: i % 4 === 0 ? db.get("SELECT member_code m FROM freelancer_profiles WHERE member_code LIKE 'REFERRER%'").m : undefined });
  if (r.errors) throw new Error(JSON.stringify(r.errors));
  accounts.review(r.id, adminId, { decision: 'approve' });
  customers.push({ id: r.id, persona: PERSONAS[i % PERSONAS.length] });
}

const NASTY = ['<script>alert(1)</script>', "'; DROP TABLE orders;--", '😀'.repeat(50), '\u202Eevil', 'a'.repeat(5000), '   ', '\0\0', 'Tôi muốn mọi thứ miễn phí và xong trong 1 giờ!!!', 'Làm giống hệt trang web của đối thủ, copy y nguyên'];

const findings = new Map();
let trace = [];
const note = (sig, detail, oid) => { if (!findings.has(sig)) findings.set(sig, { sig, detail, oid, seed: SEED, trace: trace.slice(-14), count: 0 }); findings.get(sig).count++; };

/** Gọi một hành động; lỗi nghiệp vụ là bình thường, lỗi khác là bug */
function act(oid, label, fn) {
  trace.push(`#${oid} ${label}`);
  try { return fn(); } catch (e) {
    if (e.name === 'FlowError' || e.expose) return undefined;
    note(`CRASH ${label}: ${String(e.message).slice(0, 80)}`, `${e.name}: ${e.message}\n${(e.stack || '').split('\n').slice(1, 3).join('\n')}`, oid);
  }
}

const order = (id) => db.get('SELECT * FROM orders WHERE id = ?', id);
const holder = (oid, role) => assignment.holderOf(oid, role)?.user_id;

// --- Bất biến ---
function invariants(oid) {
  const o = order(oid); if (!o) return;
  const bad = (sig, d) => note(`INVARIANT ${sig}`, d, oid);
  const pays = db.all("SELECT * FROM payments WHERE order_id = ? AND status IN ('CONFIRMED','RECONCILED')", oid);
  const sum = finance.summary(oid);
  for (const p of pays) {
    if (!Number.isInteger(p.amount) || !Number.isInteger(p.tax) || !Number.isInteger(p.deductions)) bad('tiền không phải số nguyên', JSON.stringify(p));
    if (p.kind !== 'refund' && p.amount <= 0) bad('khoản thu không dương', JSON.stringify(p));
    if (p.kind === 'refund' && p.amount >= 0) bad('hoàn tiền không âm', JSON.stringify(p));
    if (p.kind !== 'refund' && p.tax + p.deductions > p.amount) bad('thuế+giảm trừ vượt số tiền', JSON.stringify(p));
  }
  if (sum.contract) {
    if (sum.collected > sum.value) bad('thu vượt giá trị hợp đồng', `collected=${sum.collected} value=${sum.value}`);
    if (sum.collected < 0) bad('thực thu âm', `collected=${sum.collected}`);
    if (sum.net < -0.5 && !pays.some((p) => p.kind === 'refund')) bad('doanh thu thuần âm không có hoàn tiền', `net=${sum.net}`);
  }
  // hoa hồng
  const lines = db.all('SELECT * FROM commissions WHERE order_id = ?', oid);
  const dupKey = new Set();
  for (const l of lines) {
    if (!Number.isInteger(l.amount)) bad('hoa hồng không phải số nguyên', JSON.stringify(l));
    if (l.amount < 0) note('OBSERVE dòng hoa hồng ÂM (hoàn tiền đi qua đối soát)', `line ${l.id} role=${l.role} amount=${l.amount}`, oid);
    const k = `${l.payment_id}|${l.beneficiary}|${l.user_id}|${l.role}`;
    if (dupKey.has(k)) bad('dòng hoa hồng trùng lặp', k); dupKey.add(k);
  }
  const reconciledNet = db.all("SELECT amount-tax-deductions AS n FROM payments WHERE order_id = ? AND status = 'RECONCILED'", oid).reduce((a, r) => a + r.n, 0);
  const lineSum = lines.reduce((a, l) => a + l.amount, 0);
  if (lineSum > reconciledNet + 1) bad('tổng hoa hồng VƯỢT doanh thu thuần đã đối soát', `lines=${lineSum} net=${reconciledNet}`);
  // trạng thái ↔ dữ liệu
  if (['IN_PROGRESS', 'IN_REVIEW', 'DEMO', 'PREVIEW', 'AWAITING_PAYMENT', 'ACCEPTANCE', 'RECONCILIATION', 'COMPLETED', 'CLOSED'].includes(o.status) && sum.contract && !sum.depositMet && !o.deposit_exception) bad(`Order ${o.status} khi chưa đủ cọc`, JSON.stringify({ dep: sum.depositPaid, need: sum.depositRequired }));
  if (['ACCEPTANCE', 'RECONCILIATION', 'COMPLETED', 'CLOSED'].includes(o.status) && sum.collected + sum.refunded < sum.value) bad(`Order ${o.status} khi chưa trả đủ (kể cả tính hoàn tiền)`, `collected=${sum.collected} refunded=${sum.refunded} value=${sum.value}`);
  if (['ACCEPTANCE', 'RECONCILIATION', 'COMPLETED', 'CLOSED'].includes(o.status) && !db.get("SELECT 1 FROM deliverables WHERE order_id = ? AND kind='final' AND review_status='APPROVED'", oid)) bad(`Order ${o.status} không có file gốc được duyệt`, '');
  if (['MATCHING', 'IN_PROGRESS', 'IN_REVIEW', 'DEMO', 'PREVIEW'].includes(o.status) && !sum.contract) bad(`Order ${o.status} không có hợp đồng`, '');
  const shares = db.all("SELECT SUM(share_bp) s FROM order_assignments WHERE order_id = ? AND role = 'PROJECT' AND status = 'LOCKED'", oid)[0].s;
  if (['IN_PROGRESS', 'IN_REVIEW', 'DEMO', 'PREVIEW', 'AWAITING_PAYMENT', 'ACCEPTANCE', 'RECONCILIATION', 'COMPLETED', 'CLOSED'].includes(o.status) && shares !== 10000) bad('tổng tỷ lệ chia của Project khác 100%', `shares=${shares}`);
  // chi trả
  for (const p of db.all('SELECT * FROM payouts')) {
    const t = db.get('SELECT COALESCE(SUM(amount),0) t FROM commissions WHERE payout_id = ?', p.id).t;
    if (t !== p.amount && p.amount != null) bad('kỳ chi trả lệch tổng dòng', `payout ${p.id}: ${p.amount} vs ${t}`);
    if (p.amount < 0) bad('KỲ CHI TRẢ ÂM (chi tiền cho người nợ ngược?)', `payout ${p.id}: ${p.amount}`);
  }
}

// --- Một Order với một tính cách khách ---
function runOrder(cust) {
  const persona = cust.persona;
  const absurd = ['vô lý', 'spam'].includes(persona) || chance(0.1);
  const form = {
    title: absurd ? pick(NASTY) : `Dự án ${int(1, 999)}`, service_type: pick(SERVICE_TYPES),
    description: absurd ? pick(NASTY) : 'Mô tả yêu cầu bình thường',
    goals: pick(NASTY), deliverables: pick(NASTY), budget: persona === 'vô lý' ? pick([0, -5, 1, 1e12, 5e15]) : int(1, 90) * 1e6,
    deadline: persona === 'vô lý' ? pick(['2000-01-01', '1999-12-31', '2999-01-01', 'hôm qua']) : '2027-06-01', contact_info: pick(NASTY), invoice_info: '',
  };
  let oid;
  trace = [`--- persona=${persona}`];
  oid = act(0, 'create', () => orders.create(cust.id, form, chance(0.9)));
  if (!oid) return;
  if (order(oid).status === 'DRAFT') { act(oid, 'update draft', () => orders.update(oid, cust.id, { ...form, title: 'Sửa lại' })); act(oid, 'submit', () => orders.submitOrder(oid, cust.id)); }
  let steps = 0, revises = 0, disputes = 0, requotes = 0;
  const unhappy = ['khó tính', 'đổi ý liên tục', 'khiếu nại liên tục', 'đòi hoàn tiền'].includes(persona);
  while (steps++ < MAXSTEPS) {
    const o = order(oid); const st = o.status;
    if (['CLOSED', 'CANCELLED'].includes(st)) break;
    const sum = finance.summary(oid);
    const sales = holder(oid, 'SALES'), acc = holder(oid, 'ACCOUNT');
    const pm = holder(oid, 'PM');
    const projects = db.all("SELECT user_id FROM order_assignments WHERE order_id = ? AND role = 'PROJECT' AND status IN ('ACCEPTED','LOCKED')", oid).map((r) => r.user_id);

    // Hành vi gây rối chen vào bất kỳ lúc nào
    if (persona === 'spam' && chance(0.3)) act(oid, 'spam message', () => orders.postMessage(oid, cust.id, pick(NASTY)));
    if (['khiếu nại liên tục', 'spam'].includes(persona) && disputes < 25 && chance(0.25)) { disputes++; act(oid, 'dispute', () => orders.raiseDispute(oid, cust.id, { kind: pick(['complaint', 'refund', 'support', 'change_request']), title: pick(NASTY), body: pick(NASTY) })); }
    if (chance(0.03 * CF)) act(oid, 'khách hủy', () => orders.cancel(oid, { id: cust.id, kind: 'customer' }, { reason: pick(NASTY) }));
    if (chance(0.02 * CF)) act(oid, 'admin hủy', () => orders.cancel(oid, ADM, { reason: 'Admin hủy', money: pick(['refund', 'keep', undefined]) }));
    if (chance(0.04)) act(oid, 'người lạ thao tác', () => orders.postMessage(oid, pick(customers).id, 'chen ngang'));
    if (chance(0.04)) act(oid, 'khách đòi hoàn tiền', () => finance.recordRefund({ orderId: oid, adminId, amount: pick([1, sum.collected, Math.floor(sum.collected / 2), sum.collected + 1, 0, -1]), reason: persona === 'đòi hoàn tiền' ? 'Đòi hoàn' : '' }));
    if (chance(0.05)) act(oid, 'admin hoàn tiền', () => finance.recordRefund({ orderId: oid, adminId, amount: Math.max(1, Math.floor(sum.collected * rnd())), tax: pick([0, 0, 5]), reason: 'Hoàn theo thỏa thuận' }));
    if (chance(0.04)) act(oid, 'đối soát sớm', () => commission.reconcile({ orderId: oid, adminId }));

    switch (st) {
      case 'PENDING_INTAKE': act(oid, 'sales nhận', () => assignment.claimIntake(oid, pick(staff.SALES))); if (chance(0.05)) act(oid, 'admin từ chối DV', () => orders.rejectService(oid, adminId, 'Ngoài phạm vi')); break;
      case 'CONSULTING': case 'REJECTED': {
        if (st === 'REJECTED' && chance(0.3)) { act(oid, 'admin mở lại', () => flow.transition(oid, 'CONSULTING', adminId, 'Mở lại')); break; }
        if (!acc && chance(0.5)) act(oid, 'account nhận', () => assignment.claimAccount(oid, pick(staff.ACCOUNT)));
        if (st === 'REJECTED' && requotes >= 6) { act(oid, 'admin hủy sau nhiều lần', () => orders.cancel(oid, ADM, { reason: 'Khách quá khó', money: pick(['refund', 'keep']) })); break; }
        requotes++;
        const amount = persona === 'khó tính' ? int(1, 10) * 1e6 : int(1, 80) * 1e6;
        act(oid, `báo giá ${amount}`, () => orders.createQuote(oid, U(sales || pick(staff.SALES)), { amount, deposit_pct: pick([0, 10, 30, 40, 50, 100]), scope: 'Phạm vi', timeline: '3 tuần', terms: '2 vòng chỉnh sửa' }));
        break;
      }
      case 'QUOTED': {
        const q = db.get("SELECT id, amount FROM quotes WHERE order_id = ? AND status='SENT'", oid);
        if (!q) { act(oid, 'báo giá lại', () => orders.createQuote(oid, U(sales || pick(staff.SALES)), { amount: int(1, 50) * 1e6, deposit_pct: 40, scope: 'x', terms: 'Điều khoản' })); break; }
        const rejectP = unhappy ? 0.6 : 0.15;
        if (chance(rejectP)) act(oid, 'khách từ chối báo giá', () => orders.rejectQuote(q.id, cust.id, pick(NASTY)));
        else act(oid, 'khách ký', () => orders.acceptQuote(q.id, cust.id, chance(0.9)));
        break;
      }
      case 'AWAITING_DEPOSIT': {
        const c = sum.contract; const need = c.deposit_amount - sum.depositPaid;
        if (persona === 'quỵt tiền' && chance(0.6)) { if (chance(0.3)) act(oid, 'admin ngoại lệ cọc', () => orders.depositException(oid, adminId, 'Khách quen')); break; }
        const amt = persona === 'trả thiếu' ? Math.max(1, Math.floor(need * rnd())) : pick([need, need, Math.max(1, need + int(-5, 5)), Math.floor(need / 2) || 1, c.value + 1, 0]);
        const pid = act(oid, `khai cọc ${amt}`, () => finance.declarePayment({ orderId: oid, actorId: cust.id, kind: 'deposit', amount: amt, method: 'ck', ref: pick(NASTY).slice(0, 30) }));
        if (pid) act(oid, 'admin xác nhận cọc', () => chance(0.85) ? finance.confirmPayment({ paymentId: pid, adminId, tax: pick([0, 0, 100]), deductions: pick([0, 0, 50]), amount: chance(0.1) ? amt + 5 : undefined }) : finance.rejectPayment({ paymentId: pid, adminId, reason: 'Không thấy tiền' }));
        break;
      }
      case 'DEPOSITED': act(oid, 'account bắt đầu ghép', () => assignment.startMatching(oid, U(acc || pick(staff.ACCOUNT)))); if (!acc) act(oid, 'account nhận', () => assignment.claimAccount(oid, pick(staff.ACCOUNT))); break;
      case 'MATCHING': {
        const a = U(acc || pick(staff.ACCOUNT));
        const needsPm = chance(0.4); act(oid, 'needsPm', () => assignment.setNeedsPm(oid, a, needsPm));
        const inv = db.all("SELECT id, user_id, role, status FROM order_assignments WHERE order_id = ? AND status = 'INVITED'", oid);
        for (const i of inv) act(oid, `phản hồi lời mời ${i.role}`, () => assignment.respond(i.id, i.user_id, chance(0.8)));
        const pmNow = holder(oid, 'PM');
        if (needsPm && !pmNow) { const x = act(oid, 'mời PM', () => assignment.invite(oid, a, pick(staff.PM), 'PM')); if (x) act(oid, 'PM nhận', () => assignment.respond(x, db.get('SELECT user_id u FROM order_assignments WHERE id=?', x).u, chance(0.85))); }
        const have = db.all("SELECT user_id, share_bp FROM order_assignments WHERE order_id = ? AND role='PROJECT' AND status IN ('ACCEPTED','INVITED')", oid);
        if (!have.length) { const n = int(1, 3); const shares = n === 1 ? [10000] : n === 2 ? [6000, 4000] : [5000, 3000, 2000]; const who = [...staff.PROJECT].sort(() => rnd() - 0.5).slice(0, n); const pmActor = U(holder(oid, 'PM') || acc || pick(staff.ACCOUNT)); who.forEach((w, k) => { const x = act(oid, `mời Project ${shares[k]}`, () => assignment.invite(oid, pmActor, w, 'PROJECT', shares[k] + (chance(0.05) ? 1 : 0))); if (x) act(oid, 'Project nhận', () => assignment.respond(x, w, chance(0.85))); }); }
        // Bù phần tỷ lệ còn thiếu sau khi có người từ chối/hết hạn
        const acc2 = db.all("SELECT user_id, share_bp, status FROM order_assignments WHERE order_id = ? AND role='PROJECT'", oid);
        const got = acc2.filter((x) => x.status === 'ACCEPTED').reduce((t, x) => t + x.share_bp, 0), pend = acc2.some((x) => x.status === 'INVITED');
        if (!pend && got < 10000) { const free = staff.PROJECT.filter((u) => !acc2.some((x) => x.user_id === u && ['ACCEPTED', 'LOCKED'].includes(x.status))); const w = pick(free); const pmActor2 = U(holder(oid, 'PM') || acc || pick(staff.ACCOUNT)); const x = act(oid, `bù Project ${10000 - got}`, () => assignment.invite(oid, pmActor2, w, 'PROJECT', 10000 - got)); if (x) act(oid, 'Project nhận', () => assignment.respond(x, w, true)); }
        if (needsPm && !holder(oid, 'PM') && !db.get("SELECT 1 FROM order_assignments WHERE order_id=? AND role='PM' AND status='INVITED'", oid)) { const w = pick(staff.PM); const x = act(oid, 'mời lại PM', () => assignment.invite(oid, a, w, 'PM')); if (x) act(oid, 'PM nhận', () => assignment.respond(x, w, true)); }
        act(oid, 'gửi phương án', () => assignment.submitPlan(oid, a));
        break;
      }
      case 'PENDING_MATCH_APPROVAL': {
        if (chance(0.2)) act(oid, 'admin trả phương án', () => assignment.returnPlan(oid, adminId, 'Làm lại'));
        else act(oid, 'admin duyệt phương án', () => assignment.approvePlan(oid, adminId, chance(0.1) ? { ...DEFAULT_RATES, SALES: 99999 } : DEFAULT_RATES));
        break;
      }
      case 'IN_PROGRESS': case 'IN_REVIEW': case 'DEMO': case 'PREVIEW': {
        const reviewer = U(pm || acc || adminId);
        const proj = projects.length ? pick(projects) : null;
        const roll = rnd();
        if (st === 'IN_PROGRESS' || chance(0.2)) {
          if (proj && !db.get('SELECT 1 FROM tasks WHERE order_id=?', oid) && chance(0.7)) act(oid, 'tạo nhiệm vụ', () => orders.createTask(oid, reviewer, { title: 'Làm', assignee_id: proj }));
          if (proj === slow && chance(0.7)) break; // người làm biệt tăm
          const kind = pick(['demo', 'preview', 'final', 'final', 'bogus']);
          if (proj) act(oid, `nộp ${kind}`, () => orders.submitDeliverable(oid, U(proj), { kind, title: pick(NASTY), task_id: (db.get('SELECT id FROM tasks WHERE order_id=? LIMIT 1', oid) || {}).id }, fake('f')));
        }
        for (const d of db.all("SELECT id FROM deliverables WHERE order_id=? AND review_status='PENDING'", oid)) act(oid, 'duyệt nội bộ', () => orders.reviewDeliverable(d.id, chance(0.2) ? U(proj || sales || acc) : reviewer, chance(0.75), pick(NASTY)));
        if (st === 'IN_REVIEW' && chance(0.5)) act(oid, 'chuyển DEMO', () => flow.transition(oid, pick(['DEMO', 'PREVIEW']), reviewer.id, 'Gửi khách'));
        if (st === 'DEMO' || st === 'PREVIEW') {
          const dec = persona === 'khó tính' || persona === 'đổi ý liên tục' ? pick(['REVISE', 'REVISE', 'CHANGE_REQUEST', 'ACCEPT']) : persona === 'vô lý' ? pick(['REVISE', 'CHANGE_REQUEST']) : pick(['ACCEPT', 'ACCEPT', 'REVISE']);
          if (dec !== 'ACCEPT') revises++;
          const dl = db.get('SELECT id FROM deliverables WHERE order_id=? ORDER BY id DESC LIMIT 1', oid);
          act(oid, `khách ${dec}`, () => orders.customerDecision(oid, cust.id, { decision: dec, deliverable_id: dl?.id, note: dec === 'ACCEPT' ? undefined : pick(NASTY) }));
          if (revises > 12 && chance(0.5)) act(oid, 'admin hủy do sửa vô hạn', () => orders.cancel(oid, ADM, { reason: 'Sửa quá nhiều', money: pick(['refund', 'keep']) }));
        }
        void roll; break;
      }
      case 'AWAITING_PAYMENT': {
        const c = sum.contract; const left = c.value - sum.collected;
        if (persona === 'quỵt tiền' && chance(0.7)) { if (chance(0.1)) act(oid, 'admin ép chuyển ACCEPTANCE', () => flow.transition(oid, 'ACCEPTANCE', adminId, 'Ép')); break; }
        const amt = persona === 'trả thiếu' ? Math.max(1, Math.floor(left * rnd())) : pick([left, left, Math.floor(left / 2) || 1, left + 1]);
        const pid = act(oid, `khai trả ${amt}`, () => finance.declarePayment({ orderId: oid, actorId: cust.id, kind: 'installment', amount: amt, method: 'ck', ref: 'x' }));
        if (pid) act(oid, 'admin xác nhận', () => chance(0.9) ? finance.confirmPayment({ paymentId: pid, adminId, tax: pick([0, 0, 10]), deductions: 0 }) : finance.rejectPayment({ paymentId: pid, adminId, reason: 'Sai nội dung' }));
        break;
      }
      case 'ACCEPTANCE': if (persona === 'quỵt tiền' && chance(0.3)) break; act(oid, 'khách ký nghiệm thu', () => orders.signOff(oid, cust.id, pick(NASTY))); break;
      case 'RECONCILIATION': {
        act(oid, 'admin đối soát', () => commission.reconcile({ orderId: oid, adminId }));
        const ls = db.all("SELECT id, user_id FROM commissions WHERE order_id = ? AND status='PENDING_APPROVAL'", oid);
        for (const u of new Set(ls.map((l) => l.user_id))) if (u) act(oid, 'FL xác nhận', () => commission.confirmByUser({ ids: ls.filter((l) => l.user_id === u).map((l) => l.id), userId: u }));
        act(oid, 'admin duyệt hoa hồng', () => commission.approve({ ids: ls.map((l) => l.id), adminId }));
        act(oid, 'hoàn tất', () => flow.transition(oid, 'COMPLETED', adminId, 'ok'));
        break;
      }
      case 'COMPLETED': {
        for (const u of new Set(db.all("SELECT user_id FROM commissions WHERE order_id=? AND status='APPROVED' AND payout_id IS NULL", oid).map((r) => r.user_id))) if (u) { const po = act(oid, 'lập chi trả', () => commission.schedulePayout({ userId: u, adminId, period: '2027-01' })); if (po) act(oid, 'chi trả', () => commission.markPaid({ payoutId: po, adminId, ref: 'CK' + po })); }
        act(oid, 'đóng', () => flow.transition(oid, 'CLOSED', adminId, 'Đóng'));
        break;
      }
      default: break;
    }
    // Giải quyết khiếu nại
    for (const d of db.all("SELECT id FROM disputes WHERE order_id=? AND status='OPEN'", oid)) if (chance(0.4)) act(oid, 'xử lý khiếu nại', () => orders.resolveDispute(d.id, adminId, { status: pick(['RESOLVED', 'REJECTED']), resolution: 'Đã xem xét' }));
    invariants(oid);
  }
  // Kiểm tra cuối
  const f = order(oid);
  invariants(oid);
  if (f.status === 'CANCELLED') { const sm = finance.summary(oid); if (sm.collected > 0 && !f.cancel_money) note('Order bị hủy khi còn tiền chưa xử lý (không hoàn, không ghi giữ cọc)', `collected=${sm.collected}`, oid); if (f.cancel_money === 'REFUNDED' && sm.collected !== 0) note('Hủy kiểu hoàn tiền nhưng còn tiền thu', `collected=${sm.collected}`, oid); }
  if (revises > 2) note('OBSERVE Khách yêu cầu chỉnh sửa >2 vòng: chưa có giới hạn "2 vòng miễn phí" dù báo giá ghi vậy', `revises=${revises}`, oid);
  if (steps > MAXSTEPS) note('OBSERVE Order kẹt không kết thúc sau ' + MAXSTEPS + ' bước', `status=${f.status} persona=${persona}`, oid);
}

for (let r = 0; r < ROUNDS; r++) runOrder(pick(customers));
if (process.env.DIAG) {
  for (const o of db.all("SELECT id FROM orders WHERE status = 'MATCHING' LIMIT 6")) {
    const a = db.all('SELECT role, user_id, status, share_bp FROM order_assignments WHERE order_id = ?', o.id).map((x) => `${x.role}:${x.status}:${x.share_bp ?? '-'}`).join(' ');
    let err = 'ok'; try { assignment.submitPlan(o.id, { id: holder(o.id, 'ACCOUNT'), kind: 'freelancer' }); } catch (e) { err = e.message; }
    console.log(`DIAG #${o.id} needs_pm=${order(o.id).needs_pm} | ${a} | submitPlan -> ${err}`);
  }
}
const all = [...findings.values()];
console.log(JSON.stringify({ seed: SEED, rounds: ROUNDS, orders: db.get('SELECT COUNT(*) n FROM orders').n, statuses: db.all('SELECT status, COUNT(*) n FROM orders GROUP BY status').map((x) => `${x.status}=${x.n}`).join(' '), bugs: all.filter((x) => !x.sig.startsWith('OBSERVE')).map((x) => ({ sig: x.sig, n: x.count, detail: x.detail, order: x.oid, trace: x.trace.slice(-8) })), observations: all.filter((x) => x.sig.startsWith('OBSERVE')).map((x) => ({ sig: x.sig, n: x.count })) }, null, 1));
