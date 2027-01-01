'use strict';
// Nội dung trang công khai do M&T tự điền: giá, dự án đã làm, pháp lý, hoàn tiền. Mục nào trống thì web không hiện.
const fs = require('node:fs');
const db = require('../db');
const files = require('./files');
const fmt = require('../lib/fmt');
const { tooLong } = require('../lib/form');
const { isMoney, fail, audit } = require('./core');

const LIMITS = { tax_code: 14, reg_no: 30, reg_place: 150, rep: 100, price_note: 150, refund: 5000 };
const PRICES = ['price0', 'price1', 'price2']; // cùng thứ tự ba gói trên trang chủ
const MAX_WORKS = 6, WANT_STAFF = 5, WANT_WORKS = 3;

const get = () => JSON.parse(db.get("SELECT value FROM settings WHERE key = 'site'")?.value || '{}');
const works = () => db.all('SELECT * FROM works ORDER BY id DESC');

function save(adminId, input) {
  const next = Object.fromEntries(Object.keys(LIMITS).map((k) => [k, input[k] || '']));
  const long = Object.keys(tooLong(next, LIMITS))[0];
  if (long) fail(`Có ô dài quá mức cho phép (tối đa ${LIMITS[long].toLocaleString('vi-VN')} ký tự)`);
  if (next.tax_code && !/^\d{10}(-\d{3})?$/.test(next.tax_code)) fail('Mã số thuế gồm 10 số, hoặc 10 số kèm -3 số với chi nhánh');
  for (const k of PRICES) {
    const n = fmt.parseMoney(input[k]);
    if (n !== null && (!isMoney(n) || n < 10000)) fail('Giá phải ghi đủ số, ví dụ 5.000.000');
    next[k] = n;
  }
  const before = get();
  next.refund_at = next.refund === (before.refund || '') ? before.refund_at : new Date().toISOString();
  db.tx(() => {
    db.run("INSERT INTO settings (key, value) VALUES ('site', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", JSON.stringify(next));
    audit(adminId, 'site.update', 'setting', null, { before, after: next });
  });
}

function addWork(adminId, { title, summary, link, allowed }, image) {
  if (works().length >= MAX_WORKS) fail(`Tối đa ${MAX_WORKS} dự án. Hãy xóa bớt dự án cũ.`);
  if (!title || title.length > 100) fail('Cần tên dự án, tối đa 100 ký tự');
  if (!summary || summary.length > 300) fail('Cần mô tả ngắn, tối đa 300 ký tự');
  if (link && (link.length > 500 || !URL.canParse(link) || new URL(link).protocol !== 'https:')) fail('Liên kết phải bắt đầu bằng https://');
  if (!image || !files.isImage(image.path)) fail('Cần một ảnh PNG, JPG hoặc WebP của dự án');
  if (allowed !== '1') fail('Chỉ đăng khi khách của dự án đã đồng ý');
  db.tx(() => {
    const id = Number(db.run('INSERT INTO works (title, summary, link, image_file) VALUES (?, ?, ?, ?)', title, summary, link || null, image.path).lastInsertRowid);
    audit(adminId, 'work.add', 'work', id, { after: { title, link: link || null, customer_agreed: true } });
  });
}

function removeWork(adminId, id) {
  const w = db.get('SELECT * FROM works WHERE id = ?', id);
  if (!w) fail('Không tìm thấy dự án', 404);
  db.run('DELETE FROM works WHERE id = ?', id);
  audit(adminId, 'work.remove', 'work', id, { before: { title: w.title } });
  fs.unlink(files.absolute(w.image_file), () => {});
}

/** Những gì khách còn chưa thấy trên trang công khai */
function missing() {
  const s = get(), n = works().length, staff = require('./members').list().filter((m) => m.crafts.length).length;
  return [
    PRICES.some((k) => !s[k]) && 'Giá "từ" của cả ba gói dịch vụ',
    n < WANT_WORKS && `Dự án đã làm: có ${n}, nên có ít nhất ${WANT_WORKS}`,
    !(s.tax_code && s.reg_no && s.reg_place && s.rep) && 'Thông tin pháp lý của công ty',
    !s.refund && 'Chính sách hoàn tiền và khiếu nại',
    staff < WANT_STAFF && `Nhân viên đã duyệt, đã chọn chức vụ và đồng ý hiện công khai: có ${staff}, nên có ít nhất ${WANT_STAFF}`,
  ].filter(Boolean);
}

module.exports = { get, save, works, addWork, removeWork, missing };
