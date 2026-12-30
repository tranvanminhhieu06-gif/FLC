'use strict';
// Tệp khởi động cho cPanel "Setup Node.js App": Passenger nạp tệp bằng require nên src/server.js không tự listen.
require('./scripts/bootstrap-admin');
require('./src/services/backup').schedule();
require('./src/services/briefs').schedule();
require('./src/server').listen(process.env.PORT || 3000);
