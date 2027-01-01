// Chỉ để nhận thông báo đẩy. Không lưu đệm trang nào, nên luôn thấy dữ liệu mới.
self.addEventListener('push', (e) => e.waitUntil((async () => {
  // Hết phiên đăng nhập thì chỉ báo chung chung, không lộ nội dung
  const n = await fetch('/push/latest').then((r) => (r.ok && !r.redirected ? r.json() : null)).catch(() => null);
  await self.registration.showNotification('mtgeco', {
    body: n?.title || 'Bạn có thông báo mới. Mở để xem.', data: n?.url || '/notifications',
    icon: '/static/img/icon-192.png', tag: 'mtgeco', renotify: true, lang: 'vi',
  });
})()));
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  e.waitUntil(self.clients.openWindow(e.notification.data));
});
