'use strict';
/**
 * Mỗi ô của form và mỗi tham số trên địa chỉ là một chuỗi, trừ ô chọn nhiều (LISTS) và số sao stars[m1].
 * Dạng khác (ten[]=, ten[k]=) chỉ có ở dữ liệu giả: bỏ đi ngay từ đầu để mã phía sau không phải đề phòng.
 */
const LISTS = ['ids', 'roles', 'service_types'];
const isText = (v) => typeof v === 'string';

function plain(src = {}) {
  for (const [k, v] of Object.entries(src)) {
    if (isText(v)) { if (!/password|current/.test(k)) src[k] = v.trim(); continue; } // dấu cách ở mật khẩu có thể là cố ý
    if (LISTS.includes(k) && Array.isArray(v)) src[k] = v.filter(isText);
    else if (k === 'stars' && v && !Array.isArray(v)) src[k] = Object.fromEntries(Object.entries(v).filter(([, x]) => isText(x)));
    else delete src[k];
  }
}

/** Ngày có thật, dạng 2027-02-28 (31 tháng 2 thì không) */
const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s)) && new Date(s).toISOString().startsWith(s);

/** Ô dài quá mức cho phép: { tên_ô: lỗi }. limits: { tên_ô: số ký tự } */
const tooLong = (data, limits) => Object.fromEntries(Object.entries(limits).filter(([k, n]) => String(data[k] ?? '').length > n).map(([k, n]) => [k, `Tối đa ${n.toLocaleString('vi-VN')} ký tự`]));

module.exports = { plain, isDate, tooLong };
