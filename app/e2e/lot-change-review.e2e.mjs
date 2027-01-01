// Sau khi huỷ điểm hoặc đổi lô, các màn hình phải cùng một kết luận và không
// làm mất kết luận của những ngày đã chạy.
import assert from 'node:assert/strict';
import test from 'node:test';
import { bootstrapAndLogin, launchApp, openPage, seedOperationalTest, selectSeededTest } from './helpers.mjs';

test('Tổng quan báo cần chạy lại sau khi huỷ điểm do sự cố, khớp cây Nhập QC', { timeout: 120_000 }, async t => {
  const { app, page, errors } = await launchApp();
  t.after(() => app.close());
  await bootstrapAndLogin(page);
  const { testId } = await seedOperationalTest(page);
  await page.evaluate(async id => {
    const api = window.qcApi, must = r => { if (!r.ok) throw new Error(JSON.stringify(r.error)); return r.data; };
    const { today } = await api.getBusinessClock();
    for (const [level, val] of [[1, 5], [2, 15]]) must(await api.addPoint({ data: { testId: id, date: today, level, val } }));
    for (const level of [1, 2]) for (const point of await api.queryPoints(id, level)) {
      must(await api.voidPoint({ data: { pointId: point.id, reason: 'Kết quả QC không hợp lệ do sự cố máy', kind: 'analytical' } }));
    }
  }, testId);
  await openPage(page, 'Tổng quan');
  const work = page.locator('.shift-item.rej', { hasText: 'Glucose E2E' });
  await work.first().waitFor();
  assert.match(await work.first().innerText(), /Đã huỷ điểm QC, cần chạy lại/);
  await page.locator('.dash-device .tag.rej', { hasText: 'Có vi phạm' }).waitFor();
  await openPage(page, 'Nhập QC & Biểu đồ');
  await selectSeededTest(page);
  await page.locator('.tn-config', { hasText: 'Glucose E2E' }).filter({ hasText: 'Loại' }).waitFor();
  assert.deepEqual(errors, []);
});

test('Đổi lô một mức: bảng nhập giữ kết luận ngày cũ, Westgard giữ đủ điểm của mức dùng chung lô', { timeout: 120_000 }, async t => {
  const { app, page, errors } = await launchApp();
  t.after(() => app.close());
  await bootstrapAndLogin(page);
  const { testId } = await seedOperationalTest(page);
  const { oldDay, today } = await page.evaluate(async id => {
    const api = window.qcApi, must = r => { if (!r.ok) throw new Error(JSON.stringify(r.error)); return r.data; };
    const { today } = await api.getBusinessClock();
    const at = new Date(today + 'T12:00:00Z'); at.setUTCDate(at.getUTCDate() - 1);
    const oldDay = at.toISOString().slice(0, 10);
    for (const [level, val] of [[1, 5.1], [2, 15.25]]) must(await api.addPoint({ data: { testId: id, date: oldDay, level, val } }));
    const levels = await api.listTestLevels(id);
    const group = (await api.listLotGroups()).find(item => item.lotIds.includes(levels[0].qc_lot_id));
    const next = must(await api.saveLot({ data: { lotNo: 'E2E-1B', level: 1, opened: today, groupId: group.id } }));
    must(await api.saveTestLevel({ testId: id, expectedVersion: levels[0].target_version, data: { level: 1, mean: 5, sd: 0.2, qcLotId: next.id } }));
    for (const [level, val] of [[1, 5.05], [2, 14.75]]) must(await api.addPoint({ data: { testId: id, date: today, level, val } }));
    return { oldDay, today };
  }, testId);

  await openPage(page, 'Nhập QC & Biểu đồ');
  await selectSeededTest(page);
  await page.getByRole('combobox', { name: 'Năm của bảng nhập' }).selectOption(oldDay.slice(0, 4));
  await page.getByRole('combobox', { name: 'Tháng của bảng nhập' }).selectOption(String(Number(oldDay.slice(5, 7))));
  const row = page.locator('.qc-sheet tbody tr', { has: page.locator('.qc-value-cell.prev', { hasText: '5.10' }) });
  await row.waitFor();
  assert.match(await row.innerText(), /Đạt · Lô E2E-1A/);
  await row.locator('.tag.ok', { hasText: 'A' }).waitFor();
  assert.doesNotMatch(await row.getAttribute('class') ?? '', /missing/);

  // Nhập lô mới vào ngày đã có QC lô cũ phải hỏi lại, chọn kiểm tra lại thì chưa lưu.
  const input = row.locator('.qc-inline-input').first();
  await input.fill('5');
  await input.press('Tab');
  const ask = page.getByRole('dialog', { name: 'Ngày này đã có QC của lô cũ' });
  await ask.waitFor();
  assert.match(await ask.innerText(), /đã có kết quả của lô E2E-1A[\s\S]*ghi cho lô E2E-1B/);
  await ask.getByRole('button', { name: 'Kiểm tra lại' }).click();
  await ask.waitFor({ state: 'detached' });
  assert.equal((await page.evaluate(async id => (await window.qcApi.queryPoints(id, 1)).length, testId)), 1);

  // Mọi bề rộng cửa sổ thường dùng đều thấy đủ các cột của bảng điểm.
  for (const width of [1366, 1600, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    await page.waitForFunction(() => [...document.querySelectorAll('.qc-table-card')].every(card => card.scrollWidth <= card.clientWidth));
  }

  await openPage(page, 'Phân tích Westgard');
  await page.locator('.wg-table tr', { hasText: '5.05' }).waitFor();
  await page.getByRole('button', { name: 'Xem lô cũ', exact: true }).first().click();
  await page.locator('.wg-prev-lot .wg-table tr', { hasText: '5.10' }).waitFor();
  await page.getByRole('table', { name: 'Điểm QC mức 2' }).locator('tr', { hasText: '15.25' }).waitFor();
  assert.ok(today > oldDay);
  assert.deepEqual(errors, []);
});

test('Six Sigma: tải lại ngầm bị lỗi vẫn đổi được kỳ xem, thao tác khác báo rõ lý do', { timeout: 120_000 }, async t => {
  const { app, page, errors } = await launchApp();
  t.after(() => app.close());
  await bootstrapAndLogin(page);
  const { testId } = await seedOperationalTest(page);
  await page.evaluate(async id => {
    const year = (await window.qcApi.getBusinessClock()).today.slice(0, 4) - 1;
    for (const month of ['05', '06']) {
      const saved = await window.qcApi.saveSigmaPeriod({ testId: id, period: `${year}-${month}`, teaSource: 'lab', levels: [1, 2].map(level => ({ level, cv: 1, biasEqa: 0 })) });
      if (!saved.ok) throw new Error(saved.error.message);
    }
  }, testId);
  await openPage(page, 'Six Sigma & Sai số');
  const table = page.getByRole('table', { name: 'Số liệu Sigma theo kỳ' });
  await table.locator('tr.is-selected', { hasText: '06/' }).first().waitFor();
  await app.evaluate(({ ipcMain }) => {
    ipcMain._invokeHandlers.set('sigma:listPeriods', () => { throw new Error('Mất kết nối tạm thời'); });
  });
  await page.evaluate(async id => {
    const { today } = await window.qcApi.getBusinessClock();
    await window.qcApi.addPoint({ data: { testId: id, date: today, level: 1, val: 5 } });
  }, testId);
  await page.getByRole('button', { name: 'Thử lại', exact: true }).waitFor();
  await table.getByRole('button', { name: /05\// }).first().click();
  await table.locator('tr.is-selected', { hasText: '05/' }).first().waitFor();
  await table.locator('.is-selected').getByRole('button', { name: 'Chi tiết' }).first().click();
  await page.getByRole('alertdialog').filter({ hasText: 'Chưa cập nhật được dữ liệu mới nhất' }).waitFor();
  assert.deepEqual(errors, []);
});
