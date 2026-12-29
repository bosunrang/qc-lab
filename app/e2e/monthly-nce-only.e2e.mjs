import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';
import { downloadReportExcel } from './report-excel-helper.mjs';
import { bootstrapAndLogin, launchApp, openPage, todayIn } from './helpers.mjs';

test('BC05 · Xuất đúng máy chỉ có hồ sơ NCE trước và sau khi ký', { timeout: 90000 }, async t => {
  const { app, page, errors, userDataDir } = await launchApp();
  t.after(() => app.close());
  await bootstrapAndLogin(page);
  const today = await todayIn(page);
  const ids = await page.evaluate(async detectedAt => {
    const api = window.qcApi;
    const must = result => {
      if (!result.ok) throw new Error(result.error.message);
      return result.data;
    };
    const ownerUserId = (await api.currentUser()).id;
    const ids = [];
    for (const name of ['AU1', 'AU2']) {
      const instrumentId = must(await api.saveInstrument({ data: { name } })).id;
      const testId = must(await api.saveTest({ data: { instrumentId, name: 'ALT', unit: 'U/L' } })).id;
      const response = must(await api.createNce({ data: { source: 'instrument', testId, detectedAt, ownerUserId,
        description: 'Sự cố máy trước khi chạy mẫu', correction: 'Ghi nhận sự cố và báo người phụ trách', holdResults: false } }));
      ids.push(response.record.nce_id);
    }
    return ids;
  }, today);
  await openPage(page, 'Báo cáo & Biểu mẫu');
  await page.getByRole('button', { name: 'Xem số liệu', exact: true }).click();
  const machines = page.locator('#review-machine');
  const panel = page.locator('.panel').filter({ has: machines });
  await machines.selectOption({ label: 'AU2' });
  const excel = panel.getByRole('button', { name: 'Xuất Excel biên bản xem xét QC tháng' });
  for (const stage of ['draft', 'signed']) {
    if (stage === 'signed') {
      await panel.locator('.monthly-review-sign summary').click();
      await page.getByRole('button', { name: 'Xem lại trước khi ký' }).click();
      await page.getByRole('button', { name: 'Ký xem xét', exact: true }).click();
      await panel.getByText('Đã ký', { exact: true }).waitFor();
    }
    const copy = await downloadReportExcel(app, excel, path.join(userDataDir, stage + '.xlsx'));
    assert.match(copy.name, /AU2/);
    const text = copy.workbook.worksheets[0].getSheetValues().flat().join(' ');
    assert.match(text, /0 kết quả.*1 hồ sơ NCE/);
    assert.ok(text.includes(ids[1]));
    assert.ok(!text.includes(ids[0]));
    assert.equal(await machines.locator('option:checked').innerText(), 'AU2');
  }
  assert.deepEqual(errors, []);
});
