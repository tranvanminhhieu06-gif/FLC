'use strict';
const { SERVICE_TYPES } = require('./labels');
const { isMoney } = require('../services/core');

/** Khách không đặt tên thì lấy dòng đầu của mô tả */
function titleFrom(title, description) {
  const t = String(title || '').trim() || String(description || '').trim().split('\n')[0].trim();
  return title?.trim() || t.length <= 80 ? t : `${t.slice(0, 79).trimEnd()}…`;
}

/** Kiểm tra form Order của khách: trả về { tên_trường: lỗi }. today dùng để test. */
function validate(data, today = new Date()) {
  const e = {};
  if (!data.title) e.title = 'Cần tên Order';
  else if (data.title.length > 200) e.title = 'Tên Order tối đa 200 ký tự';
  if (!SERVICE_TYPES.includes(data.service_type)) e.service_type = 'Chọn loại dịch vụ';
  if (!data.description) e.description = 'Mô tả yêu cầu để Sales tư vấn chính xác';
  if (data.budget != null && data.budget !== 0 && !isMoney(data.budget)) e.budget = 'Ngân sách không hợp lệ (số nguyên đồng, tối đa 1.000 tỷ)';
  if (data.deadline) {
    const d = new Date(`${data.deadline}T00:00:00Z`);
    const day = (x) => new Date(Date.UTC(x.getFullYear(), x.getMonth(), x.getDate()));
    if (!/^\d{4}-\d{2}-\d{2}$/.test(data.deadline) || Number.isNaN(d.getTime())) e.deadline = 'Hạn chót không hợp lệ';
    else if (d < day(today)) e.deadline = 'Hạn chót không được ở quá khứ';
    else if (d.getUTCFullYear() > today.getFullYear() + 5) e.deadline = 'Hạn chót quá xa (tối đa 5 năm)';
  }
  return e;
}

module.exports = { validate, titleFrom };
