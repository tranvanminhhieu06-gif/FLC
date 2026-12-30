'use strict';
/**
 * Bảng mở thẳng được bằng Excel: UTF-16 + tab, nên tiếng Việt và cột luôn đúng dù máy đặt dấu phân cách nào.
 * Số giữ là số. Chuỗi toàn chữ số (SĐT, MST) ghi dạng ="0912…" để không mất số 0 đầu.
 * Chuỗi bắt đầu bằng = + - @ được chặn để nội dung do khách nhập không chạy như công thức.
 */
function cell(v) {
  if (typeof v === 'number') return String(v);
  const s = String(v ?? '').replace(/\s+/g, ' ').trim();
  if (/^\d+$/.test(s)) return `"=""${s}"""`;
  return `"${(/^[=+\-@]/.test(s) ? `'${s}` : s).replace(/"/g, '""')}"`;
}

const sheet = (head, rows) => Buffer.from(`\ufeff${[head, ...rows].map((r) => r.map(cell).join('\t')).join('\r\n')}\r\n`, 'utf16le');

module.exports = { sheet };
