'use strict';
// Chat tư vấn. Khách: /chat là cuộc đang mở. Nhân viên và Admin: /chat là danh sách.
const express = require('express');
const chat = require('../services/chat');
const throttle = require('../lib/throttle');
const { fail } = require('../services/core');
const { requireLogin, requireKind, requireActive, act } = require('../middleware');

const router = express.Router();
router.use(requireLogin, (req, res, next) => (req.user.kind === 'freelancer' ? requireActive(req, res, next) : next()));

const show = (req, res, c) => res.render('chat/show', {
  title: 'Trò chuyện', c, messages: c ? chat.messages(c.id) : [{ body: chat.HELLO }], askTopic: chat.ASK_TOPIC,
  staffList: c && req.user.kind === 'admin' && c.status !== 'CLOSED' ? chat.candidates(c.topic) : [],
  older: req.user.kind === 'customer' ? chat.list(req.user).filter((x) => x.status === 'CLOSED' && x.id !== c?.id) : [],
});
const open = (req) => (req.user.kind === 'customer' ? '/chat' : `/chat/${req.params.id}`);

router.get('/', (req, res) => {
  if (req.user.kind !== 'customer') return res.render('chat/list', { title: 'Tin nhắn khách hàng', list: chat.list(req.user) });
  const id = chat.current(req.user.id);
  show(req, res, id ? chat.forUser(req.user, id) : null);
});
router.get('/:id', (req, res, next) => {
  const c = chat.forUser(req.user, Number(req.params.id));
  return c ? show(req, res, c) : next();
});

const MAX = 30, WINDOW = 10 * 60 * 1000;
const send = act((req) => {
  const key = `chat:${req.user.id}`;
  if (throttle.blocked(key, MAX, WINDOW)) fail('Bạn nhắn quá nhanh. Vui lòng chờ vài phút.');
  const id = chat.send(req.user, Number(req.params.id) || null, req.body.body);
  throttle.fail(key);
  if (req.user.kind === 'customer') chat.reply(id); // Ti trả lời sau, trang tự cập nhật
  return open(req);
});
router.post('/', send);
router.post('/:id/messages', send);
router.post('/:id/contact', act((req) => { chat.leaveContact(req.user, Number(req.params.id), req.body.contact); return open(req); }));
router.post('/:id/close', act((req) => { chat.close(req.user, Number(req.params.id)); return '/chat'; }, 'Đã kết thúc cuộc trò chuyện'));
router.post('/:id/staff', requireKind('admin'), act((req) => {
  chat.replace(req.user.id, Number(req.params.id), Number(req.body.staff) || null, req.body.reason);
  return open(req);
}, 'Đã đổi người phụ trách cuộc trò chuyện'));

module.exports = router;
