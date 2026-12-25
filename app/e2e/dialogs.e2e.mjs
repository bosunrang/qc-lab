import assert from 'node:assert/strict';
import test from 'node:test';
import { bootstrapAndLogin, enterValue, entryCell, launchApp, openPage, seedOperationalTest, selectSeededTest } from './helpers.mjs';
import { checkDialogWidth } from './ui-roles.mjs';

async function checkLongToast(toast) {
  // Thử mã lô dài liền nhau rồi trả lại nội dung trước khi trình duyệt vẽ.
  const fits = await toast.evaluate(el => {
    const text = el.querySelector('.toast-text');
    const original = text.textContent;
    try {
      text.textContent = 'Mức 1 · lô song song ' + 'W'.repeat(80) + ' vi phạm — 1-3s';
      const rect = el.getBoundingClientRect();
      return rect.left >= 0 && rect.right <= window.innerWidth &&
        el.scrollWidth === el.clientWidth && text.scrollWidth === text.clientWidth;
    } finally { text.textContent = original; }
  });
  assert.ok(fits, 'Thông báo dài phải nằm trong màn hình và không lấn nút đóng');
}

test('hộp xác thực giữ ô tự điền và không cuộn ngang khi nhập mật khẩu', { timeout: 60_000 }, async () => {
  const { app, page, errors } = await launchApp();
  try {
    await bootstrapAndLogin(page);
    await openPage(page, 'Cài đặt & Kết nối');
    await page.getByRole('button', { name: 'Xoá sạch dữ liệu', exact: true }).click();
    const box = page.locator('#dialogRoot .confirm-modal');
    await box.getByRole('button', { name: 'Xoá sạch', exact: true }).click();
    const password = box.getByLabel('Mật khẩu hiện tại');
    await password.waitFor();
    assert.equal(await box.locator('input[autocomplete="username"]').inputValue(), 'admin');
    for (const width of [1366, 480]) {
      await page.setViewportSize({ width, height: 768 });
      for (const value of ['', 'x']) {
        await password.fill(value);
        await checkDialogWidth(box);
      }
    }
    await box.getByRole('button', { name: 'Huỷ', exact: true }).click();
    await box.waitFor({ state: 'detached' });
    assert.deepEqual(errors, []);
  } finally { await app.close(); }
});

test('hộp thoại phân biệt xác nhận, lỗi, thông tin và cảnh báo QC trước khi lưu', { timeout: 90_000 }, async () => {
  const { app, page, errors } = await launchApp();
  try {
    await bootstrapAndLogin(page);
    await seedOperationalTest(page);
    await openPage(page, 'Cấu hình chung');
    const box = page.locator('#dialogRoot .confirm-modal');
    const button = name => box.getByRole('button', { name, exact: true });
    await page.getByRole('button', { name: 'Xoá máy Máy E2E', exact: true }).click();
    assert.equal(await box.getAttribute('data-icon'), 'delete');
    await checkDialogWidth(box);
    assert.equal(await box.getByRole('heading').innerText(), 'Xoá máy Máy E2E?');
    await button('Xoá máy').click();
    const blocked = page.getByRole('alertdialog', { name: 'Không thể xoá máy Máy E2E' });
    assert.equal(await blocked.getAttribute('data-icon'), 'error');
    await checkDialogWidth(blocked);
    assert.match(await blocked.innerText(), /1 xét nghiệm/);
    assert.ok(await button('Đã hiểu').evaluate(el => el === document.activeElement));
    await page.keyboard.press('Enter');
    await blocked.waitFor({ state: 'detached' });
    await page.locator('#config-label-targets').click();
    const save = page.getByRole('button', { name: 'Lưu Mean/SD mức này' });
    await save.click();
    assert.equal(await box.getAttribute('data-icon'), 'info');
    await checkDialogWidth(box);
    await box.locator('#dialog-message').click();
    await page.keyboard.press('Enter');
    await box.waitFor({ state: 'detached' });
    await save.click();
    await button('Đã hiểu').waitFor();
    await page.keyboard.press('Escape');
    await box.waitFor({ state: 'detached' });

    await openPage(page, 'Nhập QC & Biểu đồ');
    await selectSeededTest(page);
    const { today } = await page.evaluate(() => window.qcApi.getBusinessClock());
    await enterValue(page, today, 1, '6.2');
    const warning = page.getByRole('alertdialog', { name: 'Giá trị QC vượt ngưỡng ±5 SD' });
    await warning.waitFor();
    assert.equal(await warning.getAttribute('data-icon'), 'warn');
    await checkDialogWidth(warning);
    const values = await warning.locator('dd').allTextContents();
    assert.equal(values[0], 'Mức 1');
    assert.match(values[1], /^6\.20* mmol\/L$/);
    assert.equal(values[2], '+6.00 SD');
    assert.equal(await button('Kiểm tra lại').evaluate(el => document.activeElement === el), true);
    await page.keyboard.press('Enter');
    await box.waitFor({ state: 'detached' });
    assert.equal(await entryCell(page, today, 1).inputValue(), '6.2');
    const points = page.locator('.qc-sheet tr.today .qc-value-cell');
    assert.equal(await points.count(), 0);
    await enterValue(page, today, 1, '6.2');
    await button('Vẫn lưu').click();
    await points.first().waitFor();
    assert.equal(await points.count(), 1);
    await checkLongToast(page.locator('[data-toast-kind="rej"]').last());
    assert.deepEqual(errors, []);
  } finally { await app.close(); }
});
