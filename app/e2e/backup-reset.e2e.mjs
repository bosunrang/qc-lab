// Backup, xoá sạch và phục hồi trên app thật, đi qua đúng các nút ở trang Cài
// đặt: hộp thoại lưu/mở tệp của hệ thống được giả lập ở main (`dialog`), còn
// hộp thoại xác nhận, xác thực lại mật khẩu và thông báo kết quả là của app.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { existsSync, statSync, writeFileSync, readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { ADMIN, bootstrapAndLogin, launchApp, openPage, seedOperationalTest, selectSeededTest } from './helpers.mjs';

/** Hộp thoại app có đúng tiêu đề này (lời nhắc của hộp xác thực lại có thể
 * lặp chữ của tiêu đề hộp xác nhận, nên không lọc theo nội dung). */
const dialogTitled = (page, title) => page.locator('.modal[role=dialog]')
  .filter({ has: page.getByRole('heading', { name: title, exact: true }) });

/** Bấm nút xác nhận của hộp thoại app đang mở (theo tiêu đề). */
async function confirmIn(page, title, button) {
  const dialog = dialogTitled(page, title);
  await dialog.getByRole('button', { name: button, exact: true }).click();
  await dialog.waitFor({ state: 'detached' });
}

async function reauth(page) {
  await page.fill('#reauth-password', ADMIN.password);
  await page.getByRole('button', { name: 'Xác thực', exact: true }).click();
}

/** Đọc thông báo kết quả rồi đóng. */
async function closeInfo(page, text) {
  const dialog = page.locator('.info-modal[role=dialog]', { hasText: text });
  const message = await dialog.innerText();
  assert.equal(await dialog.getAttribute('data-icon'), 'success');
  await dialog.getByRole('button', { name: 'Đã hiểu' }).click();
  await dialog.waitFor({ state: 'detached' });
  return message;
}

const testNames = (page) => page.evaluate(async () => (await window.qcApi.listTests()).map((test) => test.name));

async function restoreFrom(app, page, filePath) {
  await app.evaluate((_electron, file) => { globalThis.__nextBackupPath = file; }, filePath);
  await page.getByRole('button', { name: 'Chọn tệp sao lưu' }).click();
  const confirm = dialogTitled(page, 'Phục hồi từ bản sao lưu');
  assert.ok((await confirm.innerText()).includes(`${path.basename(filePath)} hợp lệ`), 'Cài đặt chấp nhận đúng tệp đã chọn');
  await confirmIn(page, 'Phục hồi từ bản sao lưu', 'Giữ tài khoản hiện tại');
  await reauth(page);
  const restored = await closeInfo(page, 'Đã phục hồi thành công');
  const restoreSnapshot = restored.match(/được lưu tại:\s*(.+)$/m)?.[1].trim();
  assert.ok(restoreSnapshot && existsSync(restoreSnapshot), 'main chốt bản an toàn trước khi phục hồi');
  return restoreSnapshot;
}

async function launchProtected() {
  const first = await launchApp();
  const recovery = 'QC-LAB-RECOVERY-V1.' + randomBytes(32).toString('base64url');
  let sealed;
  try {
    await first.page.locator('#bootstrap-username').waitFor();
    sealed = await first.app.evaluate(({ safeStorage }, text) => Array.from(safeStorage.encryptString(text)), recovery);
  } finally { await first.app.close(); }
  return launchApp({ reopenProfile: first.userDataDir, prepareProfile(dir) {
    writeFileSync(path.join(dir, 'qc-protection-v1.bin.pending'), Buffer.from(sealed));
  } });
}

for (const protectedMode of [false, true]) test((protectedMode ? 'Đã mã hoá' : 'Tệp cũ') + ' · xuất bản sao lưu, xoá dữ liệu thử và phục hồi từ bản tự động hoặc bản xuất tay', { timeout: 180_000 }, async () => {
  const { app, page, errors, userDataDir } = await (protectedMode ? launchProtected() : launchApp());
  const backupPath = path.join(userDataDir, 'e2e-backup.sqlite');
  try {
    await bootstrapAndLogin(page);
    const { testName } = await seedOperationalTest(page);
    await app.evaluate(({ dialog }, file) => {
      globalThis.__dialogs = { save: [], open: [] };
      globalThis.__cancelNext = false;
      dialog.showSaveDialog = async (_win, options) => {
        globalThis.__dialogs.save.push(options.defaultPath);
        if (globalThis.__cancelNext) { globalThis.__cancelNext = false; return { canceled: true, filePath: '' }; }
        return { canceled: false, filePath: file };
      };
      dialog.showOpenDialog = async () => {
        const selected = globalThis.__nextBackupPath;
        globalThis.__dialogs.open.push(selected);
        return { canceled: false, filePaths: [selected] };
      };
    }, backupPath);
    await openPage(page, 'Cài đặt & Kết nối');
    // KN15 · Giữ phiên qua nhiều lần thay dữ liệu, kiểm tra chính ô có thể lưu.
    const lab = page.locator('#labName');
    await lab.fill('Đơn vị trong bản sao');
    await page.getByRole('button', { name: 'Lưu thông tin', exact: true }).click();
    await page.getByText('Đã lưu cài đặt.', { exact: true }).waitFor();

    // Huỷ hộp thoại lưu: không có tệp, không có thông báo.
    await app.evaluate(() => { globalThis.__cancelNext = true; });
    await page.getByRole('button', { name: 'Xuất bản sao lưu', exact: true }).click();
    await page.waitForTimeout(300);
    assert.equal(existsSync(backupPath), false, 'huỷ thì không ghi tệp');
    assert.equal(await page.locator('.modal[role=dialog]').count(), 0);

    await page.getByRole('button', { name: 'Xuất bản sao lưu', exact: true }).click();
    const exported = await closeInfo(page, 'Đã xuất bản sao lưu');
    assert.match(exported, new RegExp(backupPath.replace(/[\\.]/g, '\\$&')));
    assert.ok(statSync(backupPath).size > 0, 'tệp sao lưu có nội dung');
    const { save } = await app.evaluate(() => globalThis.__dialogs);
    if (protectedMode) {
      assert.ok(existsSync(path.join(userDataDir, 'qclab.protected.sqlite')));
      assert.ok(readFileSync(backupPath).subarray(0, 16).toString().startsWith('QCLAB-BACKUP-01'));
    }
    assert.match(save.at(-1), /^qclab-backup-\d{4}-\d{2}-\d{2}\.sqlite$/, 'tên gợi ý của hộp thoại lưu');

    await lab.fill('Nháp sắp bỏ');
    await page.getByRole('button', { name: 'Xoá sạch dữ liệu' }).click();
    await page.getByText(/bỏ các thay đổi chưa lưu/).waitFor();
    await confirmIn(page, 'Xoá sạch dữ liệu thử', 'Xoá sạch');
    await reauth(page);
    const reset = await closeInfo(page, 'Đã xoá');
    const resetSnapshot = reset.match(/Bản sao lưu trước khi xoá: (.+)$/m)?.[1].trim();
    assert.ok(resetSnapshot && existsSync(resetSnapshot), 'main chốt bản an toàn trước khi xoá');
    assert.deepEqual(await testNames(page), [], 'xét nghiệm đã bị xoá');
    assert.equal(await lab.inputValue(), '');

    const restoreSnapshot = await restoreFrom(app, page, resetSnapshot);
    assert.equal(await lab.inputValue(), 'Đơn vị trong bản sao');
    assert.deepEqual(await testNames(page), [testName], 'phục hồi bản an toàn trước khi xoá lấy lại đúng dữ liệu gốc');

    await restoreFrom(app, page, restoreSnapshot);
    assert.equal(await lab.inputValue(), '');
    assert.deepEqual(await testNames(page), [], 'bản an toàn trước khi phục hồi giữ đúng trạng thái sau khi xoá');

    await restoreFrom(app, page, backupPath);
    assert.equal(await lab.inputValue(), 'Đơn vị trong bản sao');
    assert.deepEqual(await testNames(page), [testName], 'bản xuất tay vẫn phục hồi được dữ liệu');

    // Phiên vẫn dùng được sau phục hồi: mở trang khác không lỗi.
    await openPage(page, 'Nhập QC & Biểu đồ');
    await selectSeededTest(page);
    await page.locator('.qc-sheet').first().waitFor();
    assert.deepEqual(errors, []);
  } finally {
    await app.close();
  }
});
