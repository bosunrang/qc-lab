import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';
import { bootstrapAndLogin, launchApp, openPage, resizeAndWaitForLayout, todayIn } from './helpers.mjs';

// Mỗi máy có lô riêng. Dùng cùng tên xét nghiệm giữa các máy để kiểm tra phạm vi lọc.
test('Biên bản QC nhiều máy: hiện đủ các mức trong một bảng và ký cả tháng', { timeout: 120_000 }, async () => {
  const { app, page, errors, userDataDir } = await launchApp();
  console.log('Ảnh biên bản nhiều máy', userDataDir);
  try {
    await bootstrapAndLogin(page);
    const today = await todayIn(page);
    const ym = today.slice(0, 7);
    await page.evaluate(async date => {
      const api = window.qcApi;
      const must = result => {
        if (!result.ok) throw Error(result.error.message);
        return result.data;
      };
      const machines = [
        ['AU480', ['Alanine aminotransferase (ALT)', 'Aspartate aminotransferase (AST)', 'Direct bilirubin (DBIL)', 'Glucose', 'Creatinine', 'Cholesterol', 'Triglyceride', 'Urea', 'Albumin', 'Uric acid']],
        ['EasyBlood Gas 1', ['pH', 'pCO2', 'pO2']],
        ['EasyBlood Gas 2', ['pH', 'pCO2', 'pO2']],
        ['EasyLyte Expand', ['Natri', 'Kali', 'Clorid']],
      ];
      for (const [machine, [name, tests]] of machines.entries()) {
        const instrumentId = must(await api.saveInstrument({ data: { name } })).id;
        const lotIds = [], testIds = [];
        for (const level of [1, 2, 3]) {
          lotIds.push(must(await api.saveLot({ data: { lotNo: `DEMO-${machine + 1}-${level}`, level } })).id);
        }
        must(await api.saveLotGroup({ data: { name: 'Nhóm ' + name, lotIds } }));
        for (const assay of tests) {
          const testId = must(await api.saveTest({ data: { instrumentId, name: assay, unit: 'U/L' } })).id;
          testIds.push(testId);
          for (const level of [1, 2, 3]) {
            must(await api.saveTestLevel({ testId, data: { level, mean: [24, 62, 128][level - 1], sd: 2, qcLotId: lotIds[level - 1] } }));
          }
        }
        must(await api.savePanel({ data: { instrumentId, name: 'QC · ' + name, testIds } }));
        for (const [index, testId] of testIds.entries()) {
          for (const run of [1, 2, 3, 4]) for (const level of [1, 2, 3]) {
            const rejected = !machine && index < 2 && run === 4 && level === 2;
            const val = [24, 62, 128][level - 1] + (rejected ? 7 : [0.2, -0.8, 1.2, -0.3][run - 1]);
            must(await api.addPoint({ data: { testId, level, date, runId: String(run), val } }));
          }
          if (machine === 2 && index === 0) {
            const [first] = await api.queryPoints(testId, 1);
            must(await api.voidPoint({ data: { pointId: first.id, reason: 'Nhập nhầm kết quả trên dữ liệu thử', kind: 'data-entry' } }));
          }
        }
      }
    }, today);
    await resizeAndWaitForLayout(page, 1617, 1220);
    await openPage(page, 'Báo cáo & Biểu mẫu');
    const wrap = page.locator('.monthly-review-table-wrap');
    const panel = page.locator('.panel').filter({ has: wrap });
    const button = name => page.getByRole('button', { name, exact: true });
    await wrap.locator('tbody tr').first().waitFor();
    assert.equal(await wrap.locator('table').count(), 1);
    assert.equal(await wrap.locator('thead th').count(), 15);
    assert.equal(await wrap.locator('tbody tr').count(), 57);
    assert.equal(await wrap.locator('td[data-column="1"]').count(), 19);
    assert.deepEqual(await wrap.locator('td[data-column="0"]').evaluateAll(cells => cells.map(cell => cell.rowSpan)), [30, 9, 9, 9]);
    for (const width of [800, 1050, 1366, 1617]) {
      await resizeAndWaitForLayout(page, width, 950);
      await panel.evaluate(el => el.scrollIntoView({ block: 'start' }));
      await page.mouse.move(2, 2);
      const layout = await wrap.evaluate(el => ({
        hiddenRows: el.scrollHeight - el.clientHeight,
        hiddenColumns: el.scrollWidth - el.clientWidth,
        pageOverflow: el.closest('.panel').scrollWidth - el.closest('.panel').clientWidth,
      }));
      assert.ok(layout.hiddenRows <= 1 && layout.pageOverflow <= 1, JSON.stringify({ width, layout }));
      if (width >= 1366) assert.ok(layout.hiddenColumns <= 1, JSON.stringify({ width, layout }));
      await page.screenshot({ path: path.join(userDataDir, 'bien-ban-' + width + '.png') });
    }
    await button('Ký xem xét').click();
    await button('Ký lại').waitFor();
    const signed = await page.evaluate(async ym => {
      const review = await window.qcApi.getQcMonthlyReview(ym);
      return window.qcApi.getQcMonthlyReviewSignedCopy(ym, review.signatures.at(-1).id);
    }, ym);
    assert.equal(signed.data.data.rows.length, 57);
    assert.deepEqual(errors, []);
  } finally { await app.close(); }
});
