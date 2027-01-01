'use strict';
const { SERVICE_TYPES } = require('./labels');
const { isMoney } = require('../services/core');
const { isDate, tooLong } = require('./form');

/** Khách không đặt tên thì lấy dòng đầu của mô tả */
function titleFrom(title, description) {
  const t = String(title || '').trim() || String(description || '').trim().split('\n')[0].trim();
  return title?.trim() || t.length <= 80 ? t : `${t.slice(0, 79).trimEnd()}…`;
}

/** Kiểm tra form Order của khách: trả về { tên_trường: lỗi }. today dùng để test. */
function validate(data, today = new Date()) {
  const e = tooLong(data, { description: 10000, goals: 5000, deliverables: 5000, contact_info: 1000, invoice_info: 1000 });
  if (!data.title) e.title = 'Cần tên Order';
  else if (data.title.length > 200) e.title = 'Tên Order tối đa 200 ký tự';
  if (!SERVICE_TYPES.includes(data.service_type)) e.service_type = 'Chọn loại dịch vụ';
  if (!data.description) e.description = 'Mô tả yêu cầu để Sales tư vấn chính xác';
  if (data.budget != null && data.budget !== 0 && !isMoney(data.budget)) e.budget = 'Ngân sách ghi đủ số, ví dụ 5.000.000 (tối đa 1.000 tỷ)';
  // Ô nhập trên web tự bỏ chữ, nên "5 triệu" tới đây còn là 5
  else if (data.budget > 0 && data.budget < 10000) e.budget = `Ngân sách ${data.budget} đồng có vẻ thiếu số 0. Hãy ghi đủ số, ví dụ 5.000.000`;
  if (data.deadline) {
    const todayVN = new Date(today.getTime() + 7 * 3600 * 1000).toISOString().slice(0, 10); // máy chủ có thể chạy giờ khác
    if (!isDate(data.deadline)) e.deadline = 'Hạn chót không hợp lệ';
    else if (data.deadline < todayVN) e.deadline = 'Hạn chót không được ở quá khứ';
    else if (Number(data.deadline.slice(0, 4)) > today.getFullYear() + 5) e.deadline = 'Hạn chót quá xa (tối đa 5 năm)';
  }
  return e;
}

module.exports = { validate, titleFrom };
