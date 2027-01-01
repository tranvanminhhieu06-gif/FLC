'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');

const DB_PATH = process.env.MTGECO_DB || path.join(__dirname, '..', '..', 'data', 'mtgeco.db');
if (DB_PATH !== ':memory:') fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });

const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
db.exec(fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8'));
migrate();
// Không đặt trong schema.sql: tệp đó chạy trước khi CSDL cũ có cột này
db.exec('CREATE UNIQUE INDEX IF NOT EXISTS users_google_sub ON users(google_sub);');

/** Nâng cấp CSDL đã tạo bằng schema cũ (SQLite không sửa được CHECK/NOT NULL → dựng lại bảng) */
function migrate() {
  const schema = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');
  const tableSql = (name) => db.prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = ?").get(name)?.sql;
  const columns = (name) => db.prepare(`PRAGMA table_info(${name})`).all().map((c) => c.name);

  /** Dựng lại bảng theo định nghĩa mới trong schema.sql, chép các cột trùng tên, rồi chạy fixup (bảng cũ tên <name>_old) */
  function rebuild(name, fixup = '') {
    const createSql = schema.match(new RegExp(`CREATE TABLE IF NOT EXISTS ${name} \\([\\s\\S]*?\\n\\);`))[0];
    db.exec(`ALTER TABLE ${name} RENAME TO ${name}_old;`);
    db.exec(createSql);
    const keep = columns(name).filter((c) => columns(`${name}_old`).includes(c)).join(', ');
    db.exec(`INSERT INTO ${name} (${keep}) SELECT ${keep} FROM ${name}_old; ${fixup} DROP TABLE ${name}_old;`);
  }

  const steps = [];
  if (!columns('orders').includes('cancel_money')) {
    for (const c of ['cancel_money TEXT', 'cancel_money_note TEXT']) steps.push(() => db.exec(`ALTER TABLE orders ADD COLUMN ${c};`));
  }
  if (!columns('users').includes('totp_secret')) {
    for (const c of ['totp_secret TEXT', 'totp_enabled INTEGER NOT NULL DEFAULT 0', 'totp_last_step INTEGER NOT NULL DEFAULT 0', 'totp_backup TEXT']) steps.push(() => db.exec(`ALTER TABLE users ADD COLUMN ${c};`));
  }
  if (!columns('orders').includes('billing')) steps.push(() => db.exec("ALTER TABLE orders ADD COLUMN billing TEXT NOT NULL DEFAULT 'once' CHECK (billing IN ('once', 'monthly'));"));
  if (!columns('orders').includes('preferred_id')) steps.push(() => db.exec('ALTER TABLE orders ADD COLUMN preferred_id INTEGER REFERENCES users(id);'));
  if (!columns('orders').includes('match_crafts')) {
    for (const c of ['match_crafts TEXT', 'match_pm INTEGER', 'match_note TEXT']) steps.push(() => db.exec(`ALTER TABLE orders ADD COLUMN ${c};`));
  }
  if (!columns('freelancer_profiles').includes('hidden')) steps.push(() => db.exec('ALTER TABLE freelancer_profiles ADD COLUMN hidden INTEGER NOT NULL DEFAULT 0;'));
  if (!columns('deliverables').includes('link_url')) steps.push(() => db.exec('ALTER TABLE deliverables ADD COLUMN link_url TEXT;'));
  if (!columns('briefs').includes('taken_by')) {
    for (const c of ['name TEXT', 'note TEXT', 'taken_by INTEGER REFERENCES users(id)']) steps.push(() => db.exec(`ALTER TABLE briefs ADD COLUMN ${c};`));
  }
  if (!columns('users').includes('must_change_password')) steps.push(() => db.exec('ALTER TABLE users ADD COLUMN must_change_password INTEGER NOT NULL DEFAULT 0;'));
  if (!columns('users').includes('locked_at')) {
    for (const c of ['failed_logins INTEGER NOT NULL DEFAULT 0', 'locked_at TEXT']) steps.push(() => db.exec(`ALTER TABLE users ADD COLUMN ${c};`));
  }
  if (!columns('users').includes('google_sub')) steps.push(() => db.exec('ALTER TABLE users ADD COLUMN google_sub TEXT;'));
  if (!columns('users').includes('avatar_file')) steps.push(() => db.exec('ALTER TABLE users ADD COLUMN avatar_file TEXT;'));
  if (!tableSql('revenue_allocations').includes("'DEV'")) steps.push(() => rebuild('revenue_allocations'));
  if (columns('payments').includes('rejected')) {
    steps.push(() => rebuild('payments', `UPDATE payments SET status = (SELECT CASE WHEN o.rejected = 1 THEN 'REJECTED' WHEN o.reconciled = 1 THEN 'RECONCILED'
      WHEN o.confirmed_at IS NOT NULL THEN 'CONFIRMED' ELSE 'DECLARED' END FROM payments_old o WHERE o.id = payments.id);`));
  }
  if (!tableSql('payouts').includes("'SCHEDULED'")) {
    steps.push(() => rebuild('payouts', "UPDATE payouts SET status = 'PAID', created_at = paid_at, paid_by = created_by;"));
  }
  if (!tableSql('commissions').includes("'PAYABLE'")) {
    // Dòng đã duyệt trước đây: coi như freelancer đã đồng ý (quy trình cũ chỉ cần M&T duyệt)
    steps.push(() => rebuild('commissions', "UPDATE commissions SET user_confirmed_at = approved_at WHERE status IN ('APPROVED', 'PAID');"));
  }
  if (tableSql('order_status_history')) {
    steps.push(() => db.exec(`INSERT INTO status_history (entity, entity_id, order_id, from_status, to_status, actor_id, reason, created_at)
      SELECT 'order', order_id, order_id, from_status, to_status, actor_id, note, created_at FROM order_status_history ORDER BY id;
      DROP TABLE order_status_history;`));
  }
  if (!steps.length) return;
  // legacy_alter_table: đổi tên bảng không được viết lại khóa ngoại của bảng khác sang <name>_old
  db.exec('PRAGMA foreign_keys = OFF; PRAGMA legacy_alter_table = ON; BEGIN;');
  try {
    for (const step of steps) step();
    // Bảng dựng lại mất trigger/index cũ; trigger cũ có thể mang điều kiện cũ → tạo lại toàn bộ theo schema.sql
    for (const t of schema.matchAll(/CREATE TRIGGER IF NOT EXISTS (\w+)/g)) db.exec(`DROP TRIGGER IF EXISTS ${t[1]};`);
    db.exec(schema);
    db.exec('COMMIT;');
  } catch (err) {
    db.exec('ROLLBACK;');
    throw err;
  } finally {
    db.exec('PRAGMA legacy_alter_table = OFF; PRAGMA foreign_keys = ON;');
  }
  const broken = db.prepare('PRAGMA foreign_key_check').all();
  if (broken.length) throw new Error(`Nâng cấp CSDL lỗi khóa ngoại: ${JSON.stringify(broken.slice(0, 3))}`);
}

const cache = new Map();
function stmt(sql) {
  let s = cache.get(sql);
  if (!s) { s = db.prepare(sql); cache.set(sql, s); }
  return s;
}
// node:sqlite không nhận undefined -> chuyển thành NULL
const clean = (params) => params.map((p) => (p === undefined ? null : p));

const get = (sql, ...p) => stmt(sql).get(...clean(p));
const all = (sql, ...p) => stmt(sql).all(...clean(p));
const run = (sql, ...p) => stmt(sql).run(...clean(p));

let depth = 0;
/** Chạy fn trong một transaction; lồng nhau thì gộp vào transaction ngoài. */
function tx(fn) {
  if (depth > 0) return fn();
  depth++;
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  } finally {
    depth--;
  }
}

module.exports = { db, get, all, run, tx, DB_PATH };
