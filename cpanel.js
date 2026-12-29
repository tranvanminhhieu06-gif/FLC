'use strict';
// Tệp khởi động cho cPanel "Setup Node.js App": Passenger nạp tệp bằng require nên src/server.js không tự listen.
require('./scripts/bootstrap-admin');
require('./src/server').listen(process.env.PORT || 3000);
