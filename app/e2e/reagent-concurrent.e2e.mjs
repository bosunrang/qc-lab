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
    await first.fill('12');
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
    await discard.click();
    await page.getByRole('button', { name: 'Xác nhận', exact: true }).click();
    await discard.waitFor({ state: 'hidden' });
    assert.equal(await second.inputValue(), '25');
    assert.equal(await first.inputValue(), '');
    await first.fill('11');
    await second.fill('26');
    await second.blur();
    await page.waitForFunction(async id => {
      const row = (await window.qcApi.listReagentComparisons()).find(item => item.id === id);
      return row.rows[0][0] === '11' && row.rows[1][1] === '26';
    }, id);
    assert.deepEqual(errors, []);
  } finally {
    await app.close();
  }
});
