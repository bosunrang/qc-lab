import assert from 'node:assert/strict';
import test from 'node:test';
import { bootstrapAndLogin, launchApp, openPage } from './helpers.mjs';

test('Hai người sửa bảng đo, giữ nháp cũ và tải lại đúng số liệu mới sau khi đồng ý', { timeout: 90_000 }, async () => {
  const { app, page, errors } = await launchApp();
  try {
    await bootstrapAndLogin(page);
    const id = await page.evaluate(async () => {
      const row = await window.qcApi.createReagentComparison({ data: { name: 'Kiểm tra hai phiên', unit: 'U/L' } });
      if (!row.ok) throw Error(row.error.message);
      return row.data.id;
    });
    await openPage(page, 'So sánh hoá chất');
    await page.locator('#rcSel').selectOption(id);
    const first = page.locator('[aria-label="Mẫu 1 – lô cũ"]');
    const second = page.locator('[aria-label="Mẫu 2 – lô mới"]');
    const coverage = page.locator('.rc-coverage-check input');
    await first.fill('12');
    assert.ok(await coverage.isDisabled());
    await page.evaluate(async id => {
      const api = window.qcApi;
      const other = (await api.listReagentComparisons()).find(item => item.id === id);
      other.rows[1][1] = '25';
      const saved = await api.saveReagentRows({ id, expectedVersion: other.edit_version, rows: other.rows });
      if (!saved.ok) throw Error(saved.error.message);
    }, id);
    await first.blur();
    const discard = page.getByRole('button', { name: 'Bỏ nháp và tải lại' });
    await discard.waitFor();
    assert.equal(await first.inputValue(), '12');
    assert.equal(await page.locator('.rc-report-btn').isDisabled(), true);
    assert.ok(await coverage.isDisabled());
    // Vẫn thử nhấn vào nhãn đã khoá để kiểm tra không có yêu cầu xác nhận.
    await page.locator('.rc-coverage-check span').click({ force: true });
    assert.equal(await page.evaluate(async id =>
      (await window.qcApi.listReagentComparisons()).find(row => row.id === id).coverage_confirmed, id), 0);
    await discard.click();
    await page.getByRole('button', { name: 'Xác nhận', exact: true }).click();
    await discard.waitFor({ state: 'hidden' });
    assert.equal(await second.inputValue(), '25');
    assert.equal(await first.inputValue(), '');
    assert.ok(await coverage.isEnabled());
    // Không nối yêu cầu xác nhận sau lượt đổi lô chưa trả kết quả.
    await app.evaluate(({ ipcMain }) => {
      const handlers = ipcMain._invokeHandlers;
      const save = handlers.get('reagent:saveMetadata');
      const blocked = new Promise(resolve => { globalThis.releaseLotSave = resolve; });
      handlers.set('reagent:saveMetadata', async (...args) => {
        handlers.set('reagent:saveMetadata', save);
        await blocked;
        return save(...args);
      });
    });
    const lot = page.locator('#rc-lot-new');
    await lot.fill('LO-MOI');
    await lot.blur();
    await page.locator('.rc-coverage-check input:disabled').waitFor();
    await app.evaluate(() => globalThis.releaseLotSave());
    await page.locator('.rc-coverage-check input:enabled').waitFor();
    assert.equal(await lot.inputValue(), 'LO-MOI');
    assert.equal(await coverage.isChecked(), false);
    await coverage.click();
    await page.locator('.rc-coverage-check input:checked:enabled').waitFor();
    await first.fill('11');
    await second.fill('26');
    await second.blur();
    await page.waitForFunction(async id => {
      const row = (await window.qcApi.listReagentComparisons()).find(item => item.id === id);
      return row.rows[0][0] === '11' && row.rows[1][1] === '26' && row.coverage_confirmed === 0;
    }, id);
    assert.deepEqual(errors, []);
  } finally {
    await app.close();
  }
});

test('Xoá mẫu cuối khi đang chờ lưu, mất kết nối rồi thử lại không làm mất dòng nhập', { timeout: 90_000 }, async t => {
  const { app, page, errors } = await launchApp();
  t.after(() => app.close());
  await bootstrapAndLogin(page);
  const id = await page.evaluate(async () => {
    const api = window.qcApi;
    const made = await api.createReagentComparison({ data: { name: 'Mẫu cuối' } });
    if (!made.ok) throw Error(made.error.message);
    const { id, edit_version } = made.data;
    const saved = await api.saveReagentRows({ id, expectedVersion: edit_version, rows: [['5.36', '5.42']] });
    if (!saved.ok) throw Error(saved.error.message);
    return id;
  });
  await openPage(page, 'So sánh hoá chất');
  await page.locator('#rcSel').selectOption(id);
  const coverage = page.locator('.rc-coverage-check input');
  const remove = page.getByRole('button', { name: 'Xoá dòng mẫu 1', exact: true });
  const readRows = () => page.evaluate(async id =>
    (await window.qcApi.listReagentComparisons()).find(row => row.id === id).rows, id);
  // Chặn đúng một lượt lưu trong tiến trình chính của phiên thử.
  await app.evaluate(({ ipcMain }) => {
    const handlers = ipcMain._invokeHandlers;
    const save = handlers.get('reagent:saveRows');
    const blocked = new Promise(resolve => {
      globalThis.endReagentSave = () => resolve({ ok: false, error: { code: 'offline', message: 'Mất kết nối thử nghiệm' } });
    });
    handlers.set('reagent:saveRows', () => {
      handlers.set('reagent:saveRows', save);
      return blocked;
    });
  });
  await remove.click();
  assert.ok(await coverage.isDisabled());
  assert.equal(await page.locator('.rc-pair-row').count(), 1);
  assert.deepEqual(await page.locator('.rc-pair-row input').evaluateAll(inputs => inputs.map(input => input.value)), ['', '']);
  await app.evaluate(() => globalThis.endReagentSave());
  const retry = page.getByRole('button', { name: 'Thử lưu lại' });
  await retry.waitFor();
  assert.ok(await coverage.isDisabled());
  assert.deepEqual(await readRows(), [['5.36', '5.42']]);
  await retry.click();
  await page.locator('.rc-coverage-check input:enabled').waitFor();
  assert.deepEqual(await readRows(), [['', '']]);
  assert.equal(await retry.count(), 0);
  assert.ok(await remove.isDisabled());
  await page.getByLabel('Mẫu 1 – lô cũ', { exact: true }).fill('8');
  await page.getByLabel('Mẫu 1 – lô cũ', { exact: true }).blur();
  await page.locator('.rc-coverage-check input:enabled').waitFor();
  assert.deepEqual(await readRows(), [['8', '']]);
  await remove.click();
  await page.locator('.rc-coverage-check input:enabled').waitFor();
  assert.deepEqual(await readRows(), [['', '']]);
  assert.deepEqual(errors, []);
});
