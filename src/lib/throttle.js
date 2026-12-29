'use strict';
// Giới hạn số lần thất bại theo khóa (IP hoặc tài khoản) trong một cửa sổ thời gian.
// shortcut: lưu trong bộ nhớ một tiến trình, mất khi khởi động lại; đủ cho một máy chủ, cần Redis nếu chạy nhiều tiến trình.
const fails = new Map();

function blocked(key, max, windowMs, now = Date.now()) {
  const list = (fails.get(key) || []).filter((t) => now - t < windowMs);
  fails.set(key, list);
  return list.length >= max;
}
const fail = (key, now = Date.now()) => fails.set(key, [...(fails.get(key) || []), now]);
const clear = (key) => fails.delete(key);

module.exports = { blocked, fail, clear };
