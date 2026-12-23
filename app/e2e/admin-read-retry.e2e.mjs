import assert from 'node:assert/strict';
import test from 'node:test';
import { bootstrapAndLogin, launchApp, openPage } from './helpers.mjs';

test('Quản trị: lỗi đọc có thể thử lại, không báo danh sách trống hay treo trang', { timeout: 90_000 }, async () => {
  const { app, page, errors } = await launchApp();
  try {
    await bootstrapAndLogin(page);
    const cases = [
      ['Cấu hình chung', 'config:listInstruments', '#config-label-tests'],
      ['Người dùng', 'auth:listUsers', '.users-list-panel tbody tr'],
      ['Nhật ký hoạt động', 'audit:query', '.audit-table tbody tr'],
      ['Cài đặt & Kết nối', 'lis:getSettings', '#lisGatewayStatus'],
    ];
    for (const [label, channel, ready] of cases) {
      await app.evaluate(({ ipcMain }, channel) => {
        const handlers = ipcMain._invokeHandlers;
        const read = handlers.get(channel);
        handlers.set(channel, () => {
          handlers.set(channel, read);
          if (channel === 'auth:listUsers' || channel === 'audit:query') {
            return { ok: false, error: { code: 'offline', message: 'Mất kết nối thử nghiệm' } };
          }
          throw new Error('Mất kết nối thử nghiệm');
        });
      }, channel);
      await openPage(page, label);
      const retry = page.locator('main').getByRole('alert').getByRole('button', { name: /Thử lại|Tải lại nhật ký/ });
      await retry.waitFor({ timeout: 8000 });
      assert.equal(await page.locator(ready).count(), 0, label);
      await retry.click();
      await page.locator(ready).first().waitFor({ timeout: 8000 });
      await retry.waitFor({ state: 'detached' });
    }
    assert.deepEqual(errors, []);
  } finally { await app.close(); }
});
