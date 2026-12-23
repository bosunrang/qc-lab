import assert from 'node:assert/strict';
import test from 'node:test';
import { bootstrapAndLogin, launchApp, openPage, seedOperationalTest, todayIn } from './helpers.mjs';

async function checkList(table, start = 1) {
  await table.locator('tbody tr').first().waitFor();
  const cells = await table.locator('tr > :first-child').evaluateAll((nodes) => nodes.map((cell) => ({
    text: cell.textContent.trim(),
    width: cell.getBoundingClientRect().width,
    align: getComputedStyle(cell).textAlign,
  })));
  assert.deepEqual(cells.map((cell) => cell.text),
    ['STT', ...Array.from({ length: cells.length - 1 }, (_, i) => String(start + i))], String(table));
  assert.ok(cells.every((cell) => cell.width === 60 && cell.align === 'center'), String(table));

  const layout = await table.evaluate((el) => {
    const height = (node) => Math.round(node.getBoundingClientRect().height);
    const rows = Array.from(el.tBodies[0].rows);
    const style = getComputedStyle(rows[0].cells[1]);
    return {
      name: el.className,
      header: height(el.tHead),
      firstRow: height(rows[0]),
      padding: [style.paddingTop, style.paddingBottom],
      tooShort: rows.filter((row) => height(row) < 58).length,
      selects: Array.from(el.querySelectorAll('select'), height),
    };
  });
  assert.equal(layout.header, 40, layout.name);
  assert.equal(layout.tooShort, 0, layout.name);
  assert.deepEqual(layout.padding, ['8px', '8px'], layout.name);
  assert.ok(layout.selects.every((height) => height === 36), layout.name);
  // Dữ liệu mẫu đủ ngắn để hàng một dòng, hàng có chú thích và ô chọn cao bằng nhau.
  if (['instrument-table', 'panel-qc-table', 'assay-table', 'transition-table'].includes(layout.name)) {
    assert.equal(layout.firstRow, 58, layout.name);
  }
}

test('danh sách Cấu hình chung cao tối thiểu 58 px và đánh số STT khi lọc, chuyển trang', { timeout: 120_000 }, async () => {
  const { app, page, errors } = await launchApp();
  try {
    await page.setViewportSize({ width: 1366, height: 960 });
    await bootstrapAndLogin(page);
    const { testId } = await seedOperationalTest(page);
    await page.evaluate(async ({ testId, date }) => {
      const api = window.qcApi;
      const must = (result) => {
        if (!result.ok) throw new Error(JSON.stringify(result.error));
        return result.data;
      };
      const [panel] = await api.listPanels();
      const from = (await api.listLots()).find((lot) => lot.level === 1);
      // Hai lô có sẵn và 14 lô mới, trang thứ hai còn 6 lô.
      let next;
      for (let i = 1; i <= 14; i++) {
        next = must(await api.saveLot({ data: { lotNo: 'STT-' + i, level: 1 } }));
      }
      must(await api.createLotTransition({ data: {
        panelId: panel.id, fromLotId: from.id, toLotId: next.id, status: 'planned', startDate: date,
        criteria: [{ testId, level: 1, mean: 5, sd: 0.2 }],
      } }));
      must(await api.addPoint({ data: { testId, level: 1, date, runId: '1', val: 5.01 } }));
      must(await api.addTeaAnalyte({ name: 'STT Demo', unit: 'mmol/L', section: 'Demo', clia: '8', cliaRule: 'percent' }));
    }, { testId, date: await todayIn(page) });

    await openPage(page, 'Cấu hình chung');
    for (const tab of ['instruments', 'tests', 'panels', 'transitions', 'tearefs', 'lots', 'history']) {
      await page.locator('#config-label-' + tab).click();
      const table = page.locator('.config-shell-main .rcfg-list > table');
      await checkList(table);
      if (tab === 'tearefs') {
        await page.getByLabel('Tìm trong bảng TEa tham chiếu').fill('STT Demo');
        await table.locator('tbody tr:only-child').waitFor();
        await checkList(table);
      }
      if (tab === 'lots') {
        const footer = page.getByRole('navigation', { name: 'Phân trang lô QC' });
        await footer.getByText('1–10 / 16 lô QC').waitFor();
        await footer.getByRole('button', { name: 'Trang sau' }).click();
        await footer.getByText('11–16 / 16 lô QC').waitFor();
        await checkList(table, 11);
        await page.getByLabel('Tìm lô QC', { exact: true }).fill('E2E-1A');
        await table.getByText('E2E-1A', { exact: true }).waitFor();
        await footer.getByText('1–1 / 1 lô QC').waitFor();
        assert.equal(await footer.locator('button:disabled').count(), 2);
        await checkList(table);
      }
    }
    await page.locator('.history-table tbody tr', { hasText: 'E2E-1A' }).getByRole('button', { name: 'Chi tiết' }).first().click();
    // Đo sau khi trượt xong để phép biến đổi không làm tròn sai chiều rộng cột STT.
    await page.locator('.rcfg-history-detail-modal').evaluate((el) => Promise.all(el.getAnimations().map((animation) => animation.finished)));
    await checkList(page.locator('.hist-meansd-table'));
    await checkList(page.locator('.hist-points-table'));
    assert.deepEqual(errors, []);
  } finally {
    await app.close();
  }
});
