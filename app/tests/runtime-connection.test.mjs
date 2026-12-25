import assert from 'node:assert/strict';
import test from 'node:test';
import { webConnectionInfo } from '../renderer/lib/runtime.ts';

test('máy trạm và bản xem thử giữ đúng vai trò dù dùng cùng cổng', () => {
  for (const mode of ['station', 'preview']) {
    for (const port of [3200, 5174, 58431]) {
      assert.deepEqual(webConnectionInfo(mode, new URL('https://localhost:' + port)), { mode, port });
    }
  }
});

test('suy ra cổng mặc định theo giao thức khi trình duyệt ẩn số cổng', () => {
  assert.equal(webConnectionInfo('station', new URL('https://localhost:443')).port, 443);
  assert.equal(webConnectionInfo('preview', new URL('http://localhost')).port, 80);
  assert.equal(webConnectionInfo('preview', new URL('file:///index.html')).port, null);
});
