'use strict';
// Yêu cầu tư vấn gửi nhanh từ trang chủ (khách chưa có tài khoản)
const db = require('../db');
const { fail, notifyAdmins } = require('./core');

const SERVICES = ['Landing Page / Website', 'Thiết kế UI/UX & Branding', 'Video Ads & Social Content', 'Phát triển App / Hệ thống'];
const BUDGETS = ['Dưới 5.000.000đ', '5.000.000đ – 15.000.000đ', '15.000.000đ – 50.000.000đ', 'Trên 50.000.000đ'];
const CONTACT = /^(\+?\d[\d .]{7,13}\d|[^\s@]+@[^\s@]+\.[^\s@]+)$/;

// shortcut: giới hạn theo IP giữ trong bộ nhớ, mất khi khởi động lại; chuyển vào CSDL nếu chạy nhiều tiến trình hoặc bị spam
const hits = new Map();
const LIMIT = 5, WINDOW = 3600 * 1000;

function create(input, ip) {
  const contact = String(input?.contact || '').trim().slice(0, 120);
  if (!CONTACT.test(contact)) fail('Vui lòng nhập số điện thoại hoặc Gmail hợp lệ.');
  if (!SERVICES.includes(input.service) || !BUDGETS.includes(input.budget)) fail('Vui lòng chọn hạng mục và ngân sách.');
  const now = Date.now();
  const recent = (hits.get(ip) || []).filter((t) => now - t < WINDOW);
  if (recent.length >= LIMIT) fail('Bạn đã gửi nhiều yêu cầu. Vui lòng thử lại sau hoặc gọi hotline.');
  hits.set(ip, [...recent, now]);
  db.run('INSERT INTO briefs (service, budget, contact) VALUES (?, ?, ?)', input.service, input.budget, contact);
  notifyAdmins(`Yêu cầu tư vấn mới: ${input.service}`, '/admin');
}

const open = () => db.all('SELECT * FROM briefs WHERE done_at IS NULL ORDER BY id DESC LIMIT 50');
const done = (id) => db.run("UPDATE briefs SET done_at = datetime('now') WHERE id = ? AND done_at IS NULL", id);

module.exports = { SERVICES, BUDGETS, create, open, done };
