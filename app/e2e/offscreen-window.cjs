// Nạp vào tiến trình main của Electron trước mã app (`-r`) khi chạy kiểm thử:
// mọi cửa sổ, kể cả cửa sổ trạm thứ hai do bài kiểm thử tự mở, nằm ngoài màn
// hình và không nhận tiêu điểm, để người dùng làm việc khác trong lúc chạy.
// Không dùng `hide()` vì cửa sổ ẩn không chụp ảnh được.
'use strict';
const { app } = require('electron');

app.on('browser-window-created', (_event, win) => {
  win.setFocusable(false);
  win.setSkipTaskbar(true);
  win.setPosition(-20_000, -20_000);
});
