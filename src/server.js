'use strict';
const path = require('node:path');
const express = require('express');
const session = require('express-session');
const SqliteStore = require('./lib/session-store');
const google = require('./lib/google');
const { plain } = require('./lib/form');
const { loadUser, csrf, blockInactive, forceNewPassword } = require('./middleware');

const app = express();
app.locals.assetV = Date.now().toString(36); // đổi mỗi lần khởi động: tệp tĩnh được cache 7 ngày
const PROD = process.env.NODE_ENV === 'production';
if (PROD && !process.env.SESSION_SECRET) throw new Error('Cần đặt biến môi trường SESSION_SECRET khi chạy production');

app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, '..', 'views'));
app.disable('x-powered-by');
if (PROD) app.set('trust proxy', 1);
// cPanel không bật được Force HTTPS cho ứng dụng Node, nên tự chuyển http và www về một địa chỉ https (để nguyên đường dẫn xác minh AutoSSL)
if (PROD) app.use((req, res, next) => {
  const host = req.headers.host || '', bare = host.replace(/^www\./i, '');
  return (req.secure && bare === host) || req.path.startsWith('/.well-known/') ? next() : res.redirect(301, `https://${bare}${req.originalUrl}`);
});

app.use((req, res, next) => {
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'same-origin',
    'Content-Security-Policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data:; script-src 'self'; frame-src https://www.google.com; frame-ancestors 'none'; form-action 'self'" + (google.enabled() ? ' https://accounts.google.com' : ''), // form đăng nhập Google chuyển hướng sang đó
    // không kèm includeSubDomains: các tên miền phụ do cPanel quản lý chưa chắc có HTTPS
    ...(PROD && { 'Strict-Transport-Security': 'max-age=31536000' }),
  });
  next();
});
// các tệp bắt buộc nằm ở gốc tên miền
app.get(['/robots.txt', '/sitemap.xml', '/favicon.ico', '/sw.js'], (req, res) => res.sendFile(path.join(__dirname, '..', 'public', req.path.slice(1).toLowerCase()), { maxAge: '1d' }));
app.use('/static', express.static(path.join(__dirname, '..', 'public'), { maxAge: PROD ? '7d' : 0 }));
app.use(express.urlencoded({ extended: true, limit: '100kb' }));
app.use((req, res, next) => { plain(req.query); plain(req.body); next(); });
app.use(session({
  store: new SqliteStore(),
  name: 'mtgeco.sid',
  secret: process.env.SESSION_SECRET || 'mtgeco-dev-secret-change-me',
  resave: false,
  saveUninitialized: false,
  rolling: true, // gia hạn cookie "ghi nhớ" sau mỗi lần dùng (30 ngày tính từ lần truy cập cuối)
  // Mặc định là cookie phiên: đóng trình duyệt là đăng xuất. Chọn "Ghi nhớ đăng nhập" thì đặt maxAge (routes/public.js)
  cookie: { httpOnly: true, sameSite: 'lax', secure: PROD },
}));
app.use(loadUser);
app.use(csrf);
app.use(blockInactive);
app.use(forceNewPassword);

app.use(require('./routes/public'));
app.use(require('./routes/files'));
app.use('/customer', require('./routes/customer'));
app.use('/fl', require('./routes/freelancer'));
app.use('/orders', require('./routes/orders'));
app.use('/chat', require('./routes/chat'));
app.use('/admin', require('./routes/admin'));

app.use((req, res) => res.status(404).render('error', { title: 'Không tìm thấy', message: 'Trang bạn tìm không tồn tại hoặc bạn không có quyền xem.' }));
// eslint-disable-next-line no-unused-vars
app.use((err, req, res, next) => {
  const status = err.status || 500;
  if (status >= 500) console.error(err); // lỗi của người dùng không phải sự cố, không làm đầy nhật ký
  res.status(status).render('error', {
    title: 'Có lỗi xảy ra',
    message: err.expose || err.name === 'FlowError' || err.code === 'LIMIT_FILE_SIZE'
      ? (err.code === 'LIMIT_FILE_SIZE' ? 'Tệp vượt quá 25MB' : err.message)
      : 'Hệ thống gặp sự cố. Vui lòng thử lại sau.',
  });
});

if (require.main === module) {
  const port = Number(process.env.PORT) || 3000;
  require('./services/backup').schedule();
  require('./services/briefs').schedule();
  app.listen(port, () => console.log(`mtgeco đang chạy: http://localhost:${port}`));
}

module.exports = app;
