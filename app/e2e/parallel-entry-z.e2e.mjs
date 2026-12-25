import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { bootstrapAndLogin, launchApp, openPage, seedOperationalTest, selectSeededTest } from './helpers.mjs';

test('Q04 hai lệnh bật hồ sơ đồng thời chỉ mở một cột và giao diện chỉ rõ hồ sơ cũ trùng nhau', { timeout: 60_000 }, async () => {
  const { app, page, errors, userDataDir } = await launchApp();
  try {
    await bootstrapAndLogin(page);
    const { testId } = await seedOperationalTest(page);
    const { results, rows, columns } = await page.evaluate(async id => {
      const api = window.qcApi;
      const must = result => { if (!result.ok) throw new Error(result.error.message); return result.data; };
      const [panel] = await api.listPanels();
      const [level] = await api.listTestLevels(id);
      const requests = [];
      for (const lotNo of ['B1', 'C1']) {
        const lot = must(await api.saveLot({ data: { lotNo, level: 1 } }));
        const data = { panelId: panel.id, fromLotId: level.qc_lot_id, toLotId: lot.id,
          criteria: [{ testId: id, level: 1, mean: 100, sd: 2 }] };
        const planned = must(await api.createLotTransition({ data }));
        requests.push({ id: planned.id, data: { ...data, status: 'active' } });
      }
      const results = await Promise.all(requests.map(req => api.createLotTransition(req)));
      return { results, rows: await api.listLotTransitions(), columns: await api.listParallelEntryColumns(id) };
    }, testId);
    assert.equal(results.filter(r => r.ok).length, 1);
    const conflict = results.find(r => !r.ok);
    assert.equal(conflict.error.code, 'parallel-conflict');
    assert.equal(columns.length, 1);
    assert.ok(conflict.error.message.includes('E2E-1A → ' + columns[0].lot));
    // Mô phỏng dữ liệu trùng có trước phiên bản sửa lỗi, chỉ trên CSDL tạm.
    const db = new DatabaseSync(path.join(userDataDir, 'qclab.sqlite'));
    try {
      db.prepare("UPDATE lot_transitions SET status='active' WHERE id=?").run(rows.find(r => r.status === 'planned').id);
    } finally {
      db.close();
    }
    await openPage(page, 'Cấu hình chung');
    await page.locator('.config-shell-tabs').getByRole('button', { name: /^Chuyển tiếp lô/ }).click();
    const warnings = page.locator('.transition-table').getByRole('alert');
    await warnings.nth(1).waitFor();
    assert.match(await warnings.first().innerText(), /Glucose E2E M1.*E2E-1A → [BC]1/);
    await page.getByRole('button', { name: /Sửa hồ sơ chuyển lô .* sang C1/ }).click();
    const modal = page.locator('.lot-trans-modal');
    await modal.locator('#transition-status').selectOption('planned');
    await modal.locator('button[type=submit]').click();
    await modal.waitFor({ state: 'hidden' });
    await warnings.first().waitFor({ state: 'hidden' });
    assert.deepEqual(errors, []);
  } finally {
    await app.close();
  }
});

test('Q05 đổi ứng viên vẫn giữ điểm 105 ở +2,50 SD trên bảng nhập và biểu đồ song song', { timeout: 60_000 }, async () => {
  const { app, page, errors } = await launchApp();
  try {
    await bootstrapAndLogin(page);
    const { testId } = await seedOperationalTest(page);
    await page.evaluate(async id => {
      const api = window.qcApi;
      const must = result => { if (!result.ok) throw new Error(result.error.message); return result.data; };
      const { today } = await api.getBusinessClock();
      const [panel] = await api.listPanels();
      const [level] = await api.listTestLevels(id);
      const lot = must(await api.saveLot({ data: { lotNo: 'B1', level: 1 } }));
      const draft = mean => ({
        panelId: panel.id, fromLotId: level.qc_lot_id, toLotId: lot.id,
        startDate: today, status: 'active', criteria: [{ testId: id, level: 1, mean, sd: 2 }],
      });
      const active = must(await api.createLotTransition({ data: draft(100) }));
      must(await api.addPoint({ data: { testId: id, level: 1, date: today, runId: '1', lotNo: 'B1', val: 105 } }));
      must(await api.createLotTransition({ id: active.id, data: draft(105) }));
    }, testId);
    await openPage(page, 'Nhập QC & Biểu đồ');
    await selectSeededTest(page);
    await page.locator('.qc-sheet tr.today').getByText('+2.50s · Cảnh báo', { exact: true }).waitFor();
    const chart = page.locator('.lj-mini-parallel canvas');
    await chart.scrollIntoViewIfNeeded();
    const { width, height } = await chart.boundingBox();
    // Một điểm nằm giữa vùng vẽ. Trục Y từ +3,25 đến −3,25 SD.
    await chart.hover({ position: { x: width / 2 - 11, y: 34 + (height - 82) * 0.75 / 6.5 } });
    const tooltip = page.locator('.qc-chart-tooltip');
    await tooltip.getByText('Z: +2.50s', { exact: true }).waitFor();
    assert.match(await tooltip.innerText(), /1-2s/);
    assert.deepEqual(errors, []);
  } finally {
    await app.close();
  }
});
