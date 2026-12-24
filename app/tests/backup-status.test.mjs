import test from 'node:test';
import assert from 'node:assert/strict';
import { backupStatusText } from '../renderer/lib/backup-status.ts';

test('Ngày sao lưu qua nửa đêm theo múi giờ Việt Nam, độc lập với múi giờ máy trạm', () => {
  assert.match(backupStatusText('2026-12-23T16:55:00Z'), /23:55.*23\/12\/2026/);
  assert.match(backupStatusText('2026-12-23T17:05:00Z'), /00:05.*24\/12\/2026/);
  assert.match(backupStatusText(null), /Chưa sao lưu/);
  assert.match(backupStatusText('lỗi'), /Chưa xác định/);
});
