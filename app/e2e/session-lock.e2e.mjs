// Tự khoá phiên trên app thật: hết giờ thì màn khoá phủ lên trang đang mở, giữ
// nguyên phần đang gõ và hộp thoại đang mở; main chặn dữ liệu tới khi nhập đúng
// mật khẩu. Kèm sao lưu tự động chạy qua tiến trình phụ thật.
import assert from 'node:assert/strict';
import { mkdirSync, readdirSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { ADMIN, bootstrapAndLogin, launchApp, openPage } from './helpers.mjs';

/** Đẩy đồng hồ của main tới trước rồi báo cửa sổ vừa được mở lại. */
async function idle(app, page, minutes) {
  await app.evaluate((_electron, ms) => { const real = performance.now.bind(performance); performance.now = () => real() + ms; }, minutes * 60_000);
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
}

test('tự khoá giữ nguyên trang, mở lại bằng mật khẩu', { timeout: 120_000 }, async () => {
  const { app, page, errors } = await launchApp();
  try {
    await bootstrapAndLogin(page);
    await openPage(page, 'Cài đặt & Kết nối');
    assert.equal(await page.locator('#lockMinutes').inputValue(), '15');
    await page.fill('#labName', 'Đơn vị đang gõ dở');
    // Hộp thoại đang mở lúc hết giờ phải còn nguyên sau khi mở khoá.
    await page.getByRole('button', { name: 'Bỏ ảnh logo' }).click();
    const dialog = page.getByRole('dialog', { name: 'Xoá logo hiện tại?' });
    await dialog.waitFor();

    await idle(app, page, 10);
    assert.equal(await page.locator('.session-lock').count(), 0, 'chưa hết 15 phút');
    await idle(app, page, 6);
    const lock = page.locator('.session-lock');
    await lock.waitFor();
    assert.equal(await page.evaluate(() => document.activeElement?.id), 'unlock-password');
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    assert.equal(await lock.isVisible(), true, 'Esc không đóng màn khoá');
    assert.equal(await page.locator('.confirm-modal').count(), 1, 'Esc không đóng hộp thoại bên dưới');
    assert.match(await page.evaluate(() => window.qcApi.listTests().catch((error) => error.message)), /Phiên đang khoá/);

    await page.fill('#unlock-password', 'sai-mat-khau');
    await page.keyboard.press('Enter');
    await page.locator('#unlock-error').waitFor();
    await page.fill('#unlock-password', ADMIN.password);
    await page.keyboard.press('Enter');
    await lock.waitFor({ state: 'detached' });
    await dialog.getByRole('button', { name: 'Huỷ' }).click();
    assert.equal(await page.locator('#labName').inputValue(), 'Đơn vị đang gõ dở');

    // Tải lại cửa sổ khi đang khoá vẫn khoá và chưa dựng trang.
    await idle(app, page, 16);
    await lock.waitFor();
    await page.reload();
    await lock.waitFor();
    assert.equal(await page.getByRole('navigation', { name: 'Điều hướng chính' }).count(), 0);
    await page.fill('#unlock-password', ADMIN.password);
    await page.getByRole('button', { name: 'Mở khoá' }).click();
    await page.locator('#labName').waitFor();

    // Đăng xuất từ màn khoá để người khác đăng nhập.
    await idle(app, page, 16);
    await lock.getByRole('button', { name: 'Đăng xuất' }).click();
    await page.locator('#login-username').waitFor();
    assert.deepEqual(errors, []);
  } finally {
    await app.close();
  }
});

test('đổi thư mục, lịch và sao lưu ngay qua trang Cài đặt', { timeout: 120_000 }, async () => {
  const { app, page, errors, userDataDir } = await launchApp();
  try {
    await bootstrapAndLogin(page);
    await openPage(page, 'Cài đặt & Kết nối');
    const folder = path.join(userDataDir, 'o-ngoai');
    mkdirSync(folder);
    await app.evaluate(({ dialog }, picked) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [picked] });
    }, folder);
    await page.selectOption('#autoBackupHour', '6');
    await page.getByRole('button', { name: 'Chọn thư mục' }).click();
    await page.waitForFunction((value) => document.querySelector('#autoBackupFolder')?.value === value, folder);
    assert.equal(await page.locator('#autoBackupHour').inputValue(), '6', 'đổi thư mục không bỏ phần đang sửa');
    await page.getByRole('button', { name: 'Lưu lịch sao lưu' }).click();
    await page.locator('.toast', { hasText: 'Đã lưu lịch sao lưu.' }).waitFor();
    await page.getByRole('button', { name: 'Sao lưu ngay' }).click();
    await page.locator('.toast', { hasText: 'Đã sao lưu xong.' }).waitFor();
    assert.deepEqual(readdirSync(folder).map((name) => /^qclab-tu-dong-.+-\d{8}-\d{6}\.sqlite$/.test(name)), [true]);

    await page.selectOption('#lockMinutes', '30');
    await page.getByRole('button', { name: 'Lưu thời gian khoá' }).click();
    await page.locator('.toast', { hasText: 'Đã lưu thời gian tự khoá.' }).waitFor();
    assert.equal((await page.evaluate(() => window.qcApi.getSessionLock())).minutes, 30);
    assert.deepEqual(errors, []);
  } finally {
    await app.close();
  }
});
