// Đi qua giao diện Cài đặt trên Electron; chỉ thay các handler Firebase để
// đếm yêu cầu đồng bộ mà không mở mạng hoặc đụng dữ liệu thật.
import assert from 'node:assert/strict';
import test from 'node:test';
import { bootstrapAndLogin, launchApp, openPage } from './helpers.mjs';

test('Firebase giữ tạm dừng khi để sau hoặc huỷ ghi đè, chỉ đẩy sau xác nhận', { timeout: 120_000 }, async () => {
  const { app, page, errors } = await launchApp();
  try {
    await bootstrapAndLogin(page);
    await app.evaluate(({ ipcMain }) => {
      const state = {
        labCode: 'qclab-e2e', email: 'e2e@example.test', config: '', connected: false,
        conflictPending: false, status: 'Chưa kết nối', dataPath: 'qclab-shared/qclab-e2e',
      };
      const calls = { connect: 0, sync: [] };
      globalThis.__firebaseConflictCalls = calls;
      for (const channel of ['firebase:getSettings', 'firebase:connect', 'firebase:sync']) ipcMain.removeHandler(channel);
      ipcMain.handle('firebase:getSettings', () => state);
      ipcMain.handle('firebase:connect', () => {
        calls.connect++;
        state.connected = true;
        state.conflictPending = true;
        return { ok: true, data: { state: 'conflict', remoteUpdatedAt: '2026-06-01T00:00:00.000Z' } };
      });
      ipcMain.handle('firebase:sync', (_event, { data: { direction } }) => {
        calls.sync.push(direction);
        state.conflictPending = false;
        state.status = 'Đã đồng bộ dữ liệu thử';
        return { ok: true, data: { state: direction === 'push' ? 'pushed' : 'pulled', remoteUpdatedAt: '2026-06-01T00:00:00.000Z' } };
      });
    });

    await openPage(page, 'Cài đặt & Kết nối');
    const panel = page.locator('.firebase-sync-panel');
    const direction = page.getByRole('dialog', { name: 'Chọn hướng đồng bộ Firebase', exact: true });
    const confirm = page.getByRole('dialog', { name: 'Xác nhận đẩy dữ liệu', exact: true });
    const reopen = panel.getByRole('button', { name: 'Chọn hướng đồng bộ', exact: true });
    const paused = panel.getByRole('status').filter({ hasText: 'Đồng bộ tự động đang tạm dừng' });
    const calls = () => app.evaluate(() => globalThis.__firebaseConflictCalls);

    await panel.getByRole('button', { name: 'Lưu & kết nối', exact: true }).click();
    await direction.getByRole('button', { name: 'Để sau', exact: true }).click();
    await direction.waitFor({ state: 'hidden' });
    await paused.waitFor();
    await reopen.waitFor();
    assert.deepEqual(await calls(), { connect: 1, sync: [] });

    await reopen.click();
    await direction.getByRole('button', { name: 'Đẩy dữ liệu máy', exact: true }).click();
    await confirm.getByRole('button', { name: 'Huỷ', exact: true }).click();
    await confirm.waitFor({ state: 'hidden' });
    await paused.waitFor();
    await reopen.waitFor();
    assert.deepEqual(await calls(), { connect: 1, sync: [] });

    await reopen.click();
    await direction.getByRole('button', { name: 'Đẩy dữ liệu máy', exact: true }).click();
    await confirm.getByRole('button', { name: 'Ghi đè Firebase', exact: true }).click();
    await panel.getByRole('status').filter({ hasText: 'Đã đồng bộ dữ liệu thử' }).waitFor();
    await reopen.waitFor({ state: 'hidden' });
    assert.deepEqual(await calls(), { connect: 1, sync: ['push'] });
    assert.deepEqual(errors, []);
  } finally {
    await app.close();
  }
});
