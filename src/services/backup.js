'use strict';
// Sao lưu tự động: bản chụp CSDL theo ngày (giữ 14 bản) + bản sao các tệp đã tải lên.
const fs = require('node:fs');
const path = require('node:path');
const db = require('../db');
const files = require('./files');

const KEEP = 14;
const { db: conn, DB_PATH } = db;
const DIR = process.env.MTGECO_BACKUP || path.join(path.dirname(DB_PATH), 'backups');

/** Trả về tên tệp CSDL đã sao lưu, hoặc null nếu hôm nay đã có rồi. shortcut: bản sao nằm cùng ổ đĩa, vẫn cần tải về máy định kỳ. */
function run(now = new Date()) {
  if (DB_PATH === ':memory:') return null;
  fs.mkdirSync(DIR, { recursive: true });
  const name = `mtgeco-${now.toISOString().slice(0, 10)}.db`;
  const target = path.join(DIR, name);
  if (!fs.existsSync(target)) {
    conn.exec(`VACUUM INTO '${target.replace(/'/g, "''")}'`); // bản chụp nhất quán, không cần dừng ứng dụng
  } else return null;
  // Tệp tải lên không bao giờ bị ghi đè (tên ngẫu nhiên) nên chỉ chép tệp mới. shortcut: không xóa tệp đã bị xóa ở nguồn.
  const dest = path.join(DIR, 'storage');
  fs.mkdirSync(dest, { recursive: true });
  for (const f of fs.readdirSync(files.ROOT)) {
    if (!fs.existsSync(path.join(dest, f))) fs.copyFileSync(path.join(files.ROOT, f), path.join(dest, f));
  }
  const old = fs.readdirSync(DIR).filter((f) => /^mtgeco-\d{4}-\d{2}-\d{2}\.db$/.test(f)).sort().slice(0, -KEEP);
  for (const f of old) fs.rmSync(path.join(DIR, f));
  return name;
}

/** Chạy ngay khi khởi động rồi kiểm tra mỗi 6 giờ (mỗi ngày chỉ tạo một bản) */
function schedule() {
  const tick = () => { try { const n = run(); if (n) console.log(`Đã sao lưu: ${n}`); } catch (e) { console.error('Sao lưu lỗi:', e.message); } };
  tick();
  setInterval(tick, 6 * 3600 * 1000).unref();
}

module.exports = { run, schedule, DIR };
