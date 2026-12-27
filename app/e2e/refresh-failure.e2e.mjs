// Tải lại ngầm bị lỗi (máy trạm mất kết nối một nhịp) không được gỡ hộp thoại
// đang nhập dở. Trang chỉ báo bằng một dải và tự bỏ khi tải lại được.
import assert from 'node:assert/strict';
import test from 'node:test';
import { bootstrapAndLogin, launchApp, openPage, resizeAndWaitForLayout, seedOperationalTest } from './helpers.mjs';

async function breakRead(app, channel) {
  await app.evaluate(({ ipcMain }, name) => {
    const handlers = ipcMain._invokeHandlers;
    globalThis.savedRead = handlers.get(name);
    handlers.set(name, () => { throw new Error('Mất kết nối thử nghiệm'); });
  }, channel);
}
async function restoreRead(app, channel) {
  await app.evaluate(({ ipcMain }, name) => { ipcMain._invokeHandlers.set(name, globalThis.savedRead); }, channel);
}

test('tải lại ngầm lỗi vẫn giữ hộp thoại và chữ đang nhập', { timeout: 120_000 }, async () => {
  const { app, page, errors } = await launchApp();
  try {
    await bootstrapAndLogin(page);
    const seeded = await seedOperationalTest(page);
    let expectedVersion = await page.evaluate(async id => (await window.qcApi.listInstruments()).find(i => i.id === id).edit_version, seeded.instrumentId);
    const touch = async (name) => { expectedVersion = await page.evaluate(async ({ id, name, expectedVersion }) => {
      const saved = await window.qcApi.saveInstrument({ id, expectedVersion, data: { name } });
      if (!saved.ok) throw new Error(JSON.stringify(saved.error));
      return saved.data.edit_version;
    }, { id: seeded.instrumentId, name, expectedVersion }); };
    const notice = page.locator('main .alert[role=alert]').filter({ hasText: 'Mất kết nối thử nghiệm' });

    await openPage(page, 'Cấu hình chung');
    await page.getByRole('button', { name: /Thêm máy xét nghiệm/ }).click();
    const field = page.locator('.modal input[type=text], .modal input:not([type])').first();
    await field.fill('Máy đang nhập dở');
    await breakRead(app, 'config:listInstruments');
    await touch('Máy E2E lần 2');
    await notice.waitFor();
    assert.equal(await field.inputValue(), 'Máy đang nhập dở');
    await restoreRead(app, 'config:listInstruments');
    await touch('Máy E2E lần 3');
    await notice.waitFor({ state: 'detached' });
    assert.equal(await field.inputValue(), 'Máy đang nhập dở');
    await page.keyboard.press('Escape');
    const discard = page.getByRole('button', { name: 'Bỏ thay đổi', exact: true });
    await discard.click();

    // Trang phân tích: nội dung còn nguyên, nút Thử lại bỏ được thông báo.
    for (const [label, content] of [['Phân tích Westgard', '#wgTestSelect'], ['Six Sigma & Sai số', '#sgTestSelect']]) {
      await openPage(page, label);
      await page.locator(content).waitFor();
      await breakRead(app, 'config:listInstruments');
      await touch('Máy E2E ' + label);
      await notice.waitFor();
      assert.equal(await page.locator(content).inputValue() !== '', true, label);
      assert.equal(await page.getByRole('button', { name: /Excel/ }).and(page.locator(':enabled')).count(), 0, label + ': không xuất từ dữ liệu có thể đã cũ');
      await restoreRead(app, 'config:listInstruments');
      await notice.getByRole('button', { name: 'Thử lại' }).click();
      await notice.waitFor({ state: 'detached' });
    }

    await openPage(page, 'Người dùng');
    await page.getByRole('button', { name: '+ Thêm người dùng' }).click();
    const username = page.locator('.modal input').first();
    await username.fill('dang-nhap-do');
    await breakRead(app, 'auth:listUsers');
    await page.evaluate(async () => {
      const saved = await window.qcApi.createUser({ data: { username: 'nguoi-khac', name: 'Người khác', password: 'mat-khau-e2e-9', role: 'technician' } });
      if (!saved.ok) throw new Error(JSON.stringify(saved.error));
    });
    await notice.waitFor();
    assert.equal(await username.inputValue(), 'dang-nhap-do');
    await restoreRead(app, 'auth:listUsers');
    assert.deepEqual(errors, []);
  } finally { await app.close(); }
});

test('Cài đặt: chữ và nút trong các thẻ quản trị không bị cắt', { timeout: 60_000 }, async () => {
  const { app, page, errors } = await launchApp();
  try {
    await bootstrapAndLogin(page);
    await openPage(page, 'Cài đặt & Kết nối');
    await page.locator('.admin-tools').waitFor();
    for (const width of [1024, 1280, 1366, 1536, 1920]) {
      await resizeAndWaitForLayout(page, width, 768);
      const cut = await page.locator('.admin-tool').evaluateAll(cards => cards.flatMap(card => {
        const box = card.getBoundingClientRect();
        return [...card.querySelectorAll('*')].filter(el => {
          const inner = el.getBoundingClientRect();
          return inner.right > box.right + 0.5 || inner.left < box.left - 0.5 || (el.matches('.btn') && el.scrollWidth > el.clientWidth + 1);
        }).map(el => el.textContent.trim().slice(0, 40));
      }));
      assert.deepEqual(cut, [], width + 'px');
    }
    assert.deepEqual(errors, []);
  } finally { await app.close(); }
});

test('So sánh hoá chất: tiêu chí để trống hoặc nhập sai không được lưu, mở lại thấy giá trị đang lưu', { timeout: 60_000 }, async () => {
  const { app, page, errors } = await launchApp();
  try {
    await bootstrapAndLogin(page);
    await openPage(page, 'So sánh hoá chất');
    const bias = page.locator('#rc-bias-target'), alpha = page.locator('#rc-alpha');
    const editor = page.locator('.rc-editor'), save = page.locator('.rc-save-btn');
    const stored = () => page.evaluate(async () => {
      const [row] = await window.qcApi.listReagentComparisons();
      return [row.bias_target, row.alpha];
    });
    const openCriteria = async () => {
      await page.locator('.rc-edit-btn').click();
      await editor.locator('summary').last().click();
    };
    await openCriteria();
    await bias.fill('8');
    await save.click();
    await editor.waitFor({ state: 'detached' });
    assert.deepEqual(await stored(), [8, 0.05]);
    for (const [field, value] of [[bias, '8'], [alpha, '0.05']]) {
      await openCriteria();
      assert.equal(await field.inputValue(), value);
      for (const wrong of ['', '-1']) {
        await field.fill(wrong);
        await save.click();
        await editor.getByRole('alert').getByText('Bias phải lớn hơn 0 và α phải nằm giữa 0 và 0,5.').waitFor();
        assert.equal(await field.inputValue(), wrong, 'giữ nguyên ô đang nhập để sửa');
        assert.deepEqual(await stored(), [8, 0.05]);
      }
      await page.getByRole('button', { name: 'Đóng', exact: true }).last().click();
      await page.getByRole('button', { name: 'Bỏ thay đổi' }).click();
      await editor.waitFor({ state: 'detached' });
    }
    assert.deepEqual(errors, []);
  } finally { await app.close(); }
});
