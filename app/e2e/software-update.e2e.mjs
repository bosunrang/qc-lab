import assert from 'node:assert/strict';
import test from 'node:test';
import { ADMIN, launchApp, login } from './helpers.mjs';

test('cập nhật: báo phiên bản một lần trước đăng nhập, tự tắt và không lặp khi tải lại', async () => {
  const { app, page, errors } = await launchApp();
  try {
    const notice = page.locator('[data-toast-kind="ok"]', { hasText: 'Đã cập nhật thành công' });
    await page.locator('#bootstrap-username').waitFor();
    assert.equal(await notice.count(), 0);
    const created = await page.evaluate(data => window.qcApi.bootstrapAdmin({ data }), ADMIN);
    assert.ok(created.ok);

    // Mô phỏng tín hiệu của bộ cài trên cửa sổ thật, không tải hoặc chạy EXE.
    const version = await app.evaluate(({ app, BrowserWindow }) => {
      const contents = BrowserWindow.getAllWindows()[0].webContents;
      contents.once('did-finish-load', () => contents.send('software:updated', app.getVersion()));
      return app.getVersion();
    });
    await page.reload();
    await notice.waitFor();
    assert.equal(await notice.locator('.toast-text').innerText(), `Đã cập nhật thành công lên phiên bản ${version}.`);
    const username = page.locator('#login-username');
    await username.fill(ADMIN.username);
    await notice.waitFor({ state: 'detached', timeout: 10_000 });
    assert.equal(await username.inputValue(), ADMIN.username);

    await app.evaluate(({ app, BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.send('software:updated', app.getVersion()));
    await login(page, ADMIN);
    assert.equal(await notice.count(), 0, 'bỏ qua tín hiệu trùng sau khi thông báo đã tắt');
    assert.equal(await page.locator('.toast-stack').count(), 1);
    await page.reload();
    await page.locator('.toast-stack').waitFor({ state: 'attached' });
    assert.equal(await notice.count(), 0);
    assert.deepEqual(errors, []);
  } finally {
    await app.close();
  }
});
