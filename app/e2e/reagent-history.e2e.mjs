import assert from 'node:assert/strict';
import test from 'node:test';
import { bootstrapAndLogin, launchApp, openPage, resizeAndWaitForLayout } from './helpers.mjs';
import { checkColors, checkRowColors } from './ui-roles.mjs';

test('Lịch sử cố định phân trang khi cuộn, đổi trang và lọc về 0 hồ sơ', { timeout: 90_000 }, async t => {
  const { app, page, errors } = await launchApp();
  t.after(() => app.close());
  await bootstrapAndLogin(page);
  await page.evaluate(async () => {
    for (let i = 1; i <= 20; i++) {
      const saved = await window.qcApi.createReagentComparison({ data: {
        reagent: 'Glucose', lotOld: 'GLU-' + i, lotNew: 'GLU-' + (i + 1), date: '2025-03-11',
      } });
      if (!saved.ok) throw Error(saved.error.message);
    }
  });
  await openPage(page, 'So sánh hoá chất');
  await page.locator('.rc-navigation').getByRole('button', { name: 'Lịch sử' }).click();
  await resizeAndWaitForLayout(page, 1366, 650);
  const history = page.locator('.rc-history');
  const table = history.locator('.rc-history-table');
  const footer = history.locator('.table-pagination');
  const bottom = () => footer.evaluate(el => el.getBoundingClientRect().bottom);
  const edge = await bottom();
  assert.ok(await history.evaluate(el => {
    const main = el.closest('main');
    return Math.abs(el.getBoundingClientRect().bottom + parseFloat(getComputedStyle(main).paddingBottom) - innerHeight) <= 1;
  }));
  assert.ok(await table.locator('tr').evaluateAll(rows => rows.length === 11 && rows.every(row =>
    [...row.cells].every((cell, i) => getComputedStyle(cell).textAlign === (i ? 'center' : 'left')))));
  assert.ok(await table.evaluate(el => {
    el.scrollTop = el.scrollHeight;
    return el.scrollTop > 0 && el.querySelector('th').getBoundingClientRect().top === el.getBoundingClientRect().top;
  }));
  assert.equal(await bottom(), edge);
  await footer.getByLabel('Trang sau').click();
  assert.equal(await table.evaluate(el => el.scrollTop), 0);
  assert.match(await footer.innerText(), /11–20 \/ 20/);
  await history.getByLabel('Tìm hồ sơ').fill('không trùng');
  assert.match(await footer.innerText(), /0–0 \/ 0/);
  assert.equal(await bottom(), edge);
  await footer.getByRole('button', { name: 'Xoá bộ lọc' }).click();
  assert.match(await footer.innerText(), /1–10 \/ 20/);
  assert.deepEqual(errors, []);
});

test('Hồ sơ gọn phân trang đủ mẫu và bảo vệ hồ sơ đã chốt hoặc huỷ', { timeout: 90_000 }, async t => {
  const { app, page, errors } = await launchApp();
  t.after(() => app.close());
  await bootstrapAndLogin(page);
  const id = await page.evaluate(async () => {
    const api = window.qcApi;
    const check = result => {
      if (!result.ok) throw new Error(result.error.message);
      return result.data;
    };
    const row = check(await api.createReagentComparison({ data: {
      reagent: 'Glucose', lotOld: 'GLU-001', lotNew: 'GLU-002', date: '2025-03-11', operator: 'KTV A',
      sampleType: 'Huyết thanh', unit: 'mmol/L', biasTarget: 6, alpha: 0.05,
    } }));
    const rows = Array.from({ length: 20 }, (_, i) => [String(i + 1), String((i + 1) * 1.01)]);
    const saved = check(await api.saveReagentRows({ id: row.id, expectedVersion: row.edit_version, rows }));
    const confirmed = check(await api.saveReagentMetadata({ id: row.id, expectedVersion: saved.edit_version, data: { coverageConfirmed: true } }));
    check(await api.closeReagentComparison({ id: row.id, expectedVersion: confirmed.edit_version }));
    return row.id;
  });
  await openPage(page, 'So sánh hoá chất');
  const tabs = page.locator('.rc-navigation .config-shell-tabs');
  const history = tabs.getByRole('button', { name: 'Lịch sử' });
  await history.click();
  assert.equal(await page.getByText('Thiết lập so sánh', { exact: true }).count(), 0);
  await page.locator('.rc-filters input').fill('GLU-002');
  await page.getByLabel('Tháng thực hiện').selectOption('2025-03');
  await page.getByLabel('Trạng thái hồ sơ').selectOption('closed');
  await checkRowColors(page, '.rc-history tbody tr');
  await page.locator('.rc-history tbody button').click();
  assert.equal(await page.locator('.rc-entry-grid').getAttribute('data-comparison-id'), id);
  assert.equal(await page.locator('.rc-info-panel h2').innerText(), 'Thông tin so sánh');
  assert.equal(await page.locator('.rc-pair-panel h2').innerText(), 'Dữ liệu đo bắt cặp');
  assert.equal(await page.locator('.rc-pair-row').count(), 5);
  assert.equal(await page.locator('.rc-progress b').innerText(), '20');
  assert.equal(await page.locator('.rc-chart-svg').count(), 2);
  for (let i = 0; i < 3; i++) await page.locator('.rc-pair-actions [aria-label="Trang sau"]').click();
  assert.equal(await page.getByLabel('Mẫu 20 – lô cũ').inputValue(), '20');
  const column = { color: '--table-head-ink', 'background-color': '--table-head-bg', 'border-bottom-color': '--table-head-border' };
  await checkColors(page, '.rc-pair-panel .panel-head', { 'background-color': '--table-title-bg' });
  await checkColors(page, '.rc-info-panel .panel-head', { 'background-color': '--surface-section-header' });
  await checkColors(page, '.rc-pair-head', column);
  await checkRowColors(page, '.rc-pair-row');
  await checkColors(page, '.rc-calc.dif', { color: '--accent-text' });
  assert.equal(await page.locator('.rc-record-state').innerText(), 'Đã chốt');
  assert.match(await page.locator('.rc-change-hint').innerText(), /Chưa thể ghi đổi lô.*chưa liên kết kho/);
  assert.equal(await page.locator('.rc-edit-btn').innerText(), 'Dùng lại');
  assert.equal(await page.locator('.rc-pair-row input:enabled').count(), 0);
  await page.locator('.rc-edit-btn').click();
  assert.equal(await page.locator('.rc-delete-btn').count(), 0);
  assert.equal(await page.locator('#rc-lot-old').inputValue(), 'GLU-002');
  assert.equal(await page.locator('#rc-lot-new').inputValue(), '');
  await page.locator('#rc-reagent').fill('sodium');
  await page.locator('#rc-reagent').press('Enter');
  await page.locator('#rc-lot-new').fill('GLU-003');
  await page.locator('.rc-save-btn').click();
  await page.locator('.rc-name').filter({ hasText: 'Sodium (Na)' }).waitFor();
  const draftId = await page.locator('.rc-entry-grid').getAttribute('data-comparison-id');
  assert.notEqual(draftId, id);
  assert.equal(await page.locator('.rc-progress b').innerText(), '0');
  await page.locator('.rc-edit-btn').click();
  await page.locator('.rc-delete-btn').click();
  await page.locator('textarea:visible').last().fill('Nhầm thông tin lô');
  await page.getByRole('button', { name: 'Xác nhận huỷ', exact: true }).click();
  await history.click();
  assert.equal(await page.locator('.rc-filters input').inputValue(), 'GLU-002');
  await page.locator('.rc-filters input').fill('Sodium (Na)');
  await page.getByLabel('Tháng thực hiện').selectOption('');
  await page.getByLabel('Trạng thái hồ sơ').selectOption('cancelled');
  await page.locator('.rc-history tbody button').click();
  assert.equal(await page.locator('.rc-record-state').innerText(), 'Đã huỷ');
  assert.equal(await page.locator('.rc-change-hint').count(), 0);
  assert.equal(await page.locator('.rc-pair-row input:enabled').count(), 0);
  assert.equal(await page.locator('.rc-edit-btn').innerText(), 'Dùng lại');
  assert.equal(await page.evaluate(async id =>
    (await window.qcApi.listReagentComparisons()).find(r => r.id === id).review.reason, draftId), 'Nhầm thông tin lô');
  assert.deepEqual(errors, []);
});

test('Gõ liên tục khi đang lưu không báo nhầm hồ sơ đã đổi ở phiên khác', { timeout: 90_000 }, async t => {
  const { app, page, errors } = await launchApp();
  t.after(() => app.close());
  await bootstrapAndLogin(page);
  await openPage(page, 'So sánh hoá chất');
  await page.locator('.rc-add-btn').click();
  await page.locator('#rc-reagent').fill('glu');
  await page.locator('#rc-reagent').press('Enter');
  await page.locator('#rc-lot-old').fill('GLU-01');
  await page.locator('#rc-lot-new').fill('GLU-02');
  await page.locator('.rc-save-btn').click();
  await page.locator('.rc-editor').waitFor({ state: 'detached' });
  // Gõ ngay trong trang với nhịp thay đổi dần, để có lần Enter rơi đúng lúc
  // phản hồi lưu vừa về mà React chưa vẽ lại.
  const lost = await page.evaluate(async () => {
    const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    document.querySelector('.rc-pair-row input').focus();
    for (let n = 0; n < 120; n++) {
      const input = document.activeElement;
      if (input.getAttribute('aria-label') !== `Mẫu ${Math.floor(n / 2) + 1} – lô ${n % 2 ? 'mới' : 'cũ'}`) {
        return `ô thứ ${n + 1}: ${document.querySelector('.rc-pair-wrap')?.closest('.panel')?.querySelector('[role=alert]')?.innerText ?? 'mất tiêu điểm'}`;
      }
      setValue.call(input, String(100 + n));
      input.dispatchEvent(new Event('input', { bubbles: true }));
      await wait(n % 13);
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
      await wait(n % 11);
    }
    return '';
  });
  assert.equal(lost, '');
  await page.waitForFunction(async () => {
    const rows = (await window.qcApi.listReagentComparisons())[0].rows.filter(row => row[0] && row[1]);
    return rows.length === 60 && rows.every((row, i) => row[0] === String(100 + i * 2) && row[1] === String(101 + i * 2));
  });
  assert.equal(await page.locator('.rc-pair-row input:disabled').count(), 0);
  assert.deepEqual(errors, []);
});

test('Nhập bằng Enter qua trang, tính đủ cặp và sửa hồ sơ mà không mất mẫu', { timeout: 90_000 }, async t => {
  const { app, page, errors } = await launchApp();
  t.after(() => app.close());
  await bootstrapAndLogin(page);
  await openPage(page, 'So sánh hoá chất');
  await page.locator('.rc-add-btn').click();
  await page.locator('#rc-reagent').fill('glu');
  await page.locator('#rc-reagent').press('Enter');
  assert.equal(await page.locator('#rc-reagent').inputValue(), 'Glucose (GLU)');
  assert.equal(await page.locator('#rc-unit').inputValue(), 'mmol/L');
  await page.locator('.rc-editor summary').first().click();
  const fields = page.locator('.rc-execution .field');
  assert.equal(await fields.count(), 3);
  assert.equal(await fields.evaluateAll(items => new Set(items.map(el => el.offsetTop)).size), 1);
  assert.equal(await page.locator('#rc-operator').inputValue(), 'Quản trị E2E');
  await page.locator('#rc-sample-type').fill('Huyết thanh');
  await page.locator('#rc-lot-old').fill('GLU-01');
  await page.locator('#rc-lot-new').fill('glu-01');
  await page.locator('.rc-save-btn').click();
  await page.locator('.rc-editor [role=alert]').waitFor();
  await page.locator('#rc-lot-new').fill('GLU-02');
  await page.locator('.rc-save-btn').click();
  await page.locator('.rc-editor').waitFor({ state: 'detached' });
  const id = await page.locator('.rc-entry-grid').getAttribute('data-comparison-id');
  const cell = (i, lot) => page.getByLabel(`Mẫu ${i} – lô ${lot}`, { exact: true });
  const hint = page.locator('.rc-progress progress + .rc-pair-hint');
  const assessment = page.locator('.rc-assessment .panel-head .tag');
  const laterSteps = page.locator('.rc-assessment :is(.rc-coverage-cell,.rc-change-hint,.rc-close-hint)');
  const checkMissing = async count => {
    assert.equal(await assessment.innerText(), 'Đang nhập');
    assert.equal(await laterSteps.count(), 0);
    assert.ok(await page.locator('.rc-assessment .rc-main-action').isDisabled());
    assert.equal(await hint.innerText(), `Cần thêm ${count} cặp để hiển thị thống kê và biểu đồ.`);
    assert.equal(await page.locator('.rc-chart-svg').count(), 0);
  };
  await checkMissing(5);
  await cell(1, 'cũ').focus();
  for (let i = 1; i <= 6; i++) {
    for (const lot of ['cũ', 'mới']) {
      const input = cell(i, lot);
      assert.ok(await input.evaluate(el => el === document.activeElement));
      await input.fill(String(lot === 'cũ' ? i : i * 1.02));
      if (i === 5 && lot === 'mới') {
        assert.equal(await hint.count(), 0);
        await input.fill('');
        await checkMissing(1);
        await input.fill('5.1');
      }
      await input.press('Enter');
    }
    if (i === 3) await checkMissing(2);
    if (i === 5) {
      await page.locator('.rc-chart-svg').first().waitFor();
      assert.equal(await hint.count(), 0);
      assert.equal(await assessment.innerText(), 'Đang nhập');
      assert.equal(await laterSteps.count(), 0);
    }
  }
  await page.waitForFunction(() => document.querySelector('.rc-progress b')?.textContent === '6' &&
    document.querySelectorAll('.rc-chart-svg circle').length === 12);
  assert.equal(await page.locator('.rc-metrics b').first().innerText(), '2%');
  await page.locator('.rc-pair-actions [aria-label="Trang trước"]').click();
  assert.equal(await cell(5, 'mới').inputValue(), '5.1');
  await page.locator('.rc-edit-btn').click();
  await page.locator('.rc-editor summary').last().click();
  await page.locator('#rc-bias-target').fill('1.5');
  await page.locator('.rc-save-btn').click();
  await page.locator('.rc-metrics .rc-bias-fail').waitFor();
  const saved = await page.evaluate(async id => (await window.qcApi.listReagentComparisons()).find(r => r.id === id), id);
  assert.equal(saved.result.N, 6);
  assert.equal(saved.sample_type, 'Huyết thanh');
  assert.equal(saved.operator, 'Quản trị E2E');
  assert.equal(saved.rows.length, 7);
  assert.equal(saved.bias_target, 1.5);
  assert.equal(saved.result.passBias, false);
  assert.deepEqual(errors, []);
});
