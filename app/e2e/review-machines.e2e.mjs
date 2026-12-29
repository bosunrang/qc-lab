import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';
import { downloadReportExcel } from './report-excel-helper.mjs';
import { bootstrapAndLogin, launchApp, openPage, resizeAndWaitForLayout, todayIn } from './helpers.mjs';

// Mỗi máy có lô riêng. Dùng cùng tên xét nghiệm giữa các máy để kiểm tra phạm vi lọc.
test('Biên bản QC nhiều máy: thu mở từng xét nghiệm theo máy và ký cả tháng', { timeout: 120_000 }, async () => {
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
    await page.getByRole('button', { name: 'Xem số liệu', exact: true }).click();
    const wrap = page.locator('.monthly-review-table-wrap');
    const panel = page.locator('.panel').filter({ has: wrap });
    const button = name => page.getByRole('button', { name, exact: true });
    const machines = wrap.locator('.monthly-review-machine');
    const toggles = wrap.locator('.monthly-review-summary button.row-action.is-detail');
    const drawer = page.locator('.modal-bg[data-placement="right"] .modal').filter({ has: page.locator('.monthly-review-detail') });
    async function closeDrawer() {
      await page.keyboard.press('Escape');
      await drawer.waitFor({ state: 'detached' });
    }
    await toggles.first().waitFor();
    assert.equal(await machines.count(), 4);
    assert.equal(await toggles.count(), 19);
    assert.equal(await drawer.count(), 0);
    assert.deepEqual(await machines.evaluateAll(items => items.map(item => item.querySelectorAll('.monthly-review-summary').length)), [10, 3, 3, 3]);
    const filter = panel.locator('#review-machine');
    assert.deepEqual(await filter.locator('option').allTextContents(), ['Tất cả máy', 'AU480', 'EasyBlood Gas 1', 'EasyBlood Gas 2', 'EasyLyte Expand']);
    await filter.selectOption({ label: 'EasyBlood Gas 2' });
    assert.equal(await machines.count(), 1);
    assert.equal(await toggles.count(), 3);
    assert.equal(await drawer.count(), 0);
    await toggles.first().click();
    await drawer.waitFor();
    assert.equal(await toggles.first().getAttribute('aria-expanded'), 'true');
    assert.match(await drawer.innerText(), /EasyBlood Gas 2 · Tháng/);
    await closeDrawer();
    assert.doesNotMatch(await wrap.innerText(), /Tổng tháng/);
    assert.equal(await wrap.locator('.monthly-review-points').innerText(), '35 điểm QC');
    assert.equal(await wrap.locator('.monthly-review-summary td:nth-child(5) .monthly-review-attention').innerText(), '1');
    const excel = panel.getByRole('button', { name: /Xuất Excel/ });
    const draft = await downloadReportExcel(app, excel, path.join(userDataDir, 'may-2.xlsx'));
    assert.match(draft.name, /EasyBlood Gas 2 - Chưa ký/);
    const draftText = draft.workbook.worksheets[0].getSheetValues().flat().join(' ');
    assert.match(draftText, /35 kết quả · 35 dùng thống kê · 0 lần chạy bị loại · 1 điểm huỷ/);
    assert.match(draftText, /DEMO-3-1/);
    assert.doesNotMatch(draftText, /EasyBlood Gas 1|AU480|EasyLyte|DEMO-2-|Việc còn tồn/);
    await button('Tải lại số liệu').click();
    await panel.locator('#review-machine:enabled').waitFor();
    assert.equal(await filter.locator('option:checked').innerText(), 'EasyBlood Gas 2');
    await filter.selectOption({ label: 'EasyBlood Gas 1' });
    assert.equal(await drawer.count(), 0);
    assert.equal(await wrap.locator('.monthly-review-points').innerText(), '36 điểm QC');
    assert.equal(await wrap.locator('.monthly-review-attention').count(), 0);
    await filter.selectOption({ label: 'Tất cả máy' });
    assert.equal(await machines.count(), 4);
    assert.doesNotMatch(await wrap.innerText(), /Tổng tháng/);
    assert.ok(await machines.evaluateAll(items => items.every(item => {
      const style = getComputedStyle(item);
      return style.borderBottomWidth === '1px' && style.borderBottomLeftRadius === '8px';
    })));
    assert.equal(await drawer.count(), 0);
    for (const toggle of await toggles.all()) {
      await toggle.click();
      await drawer.waitFor();
      assert.equal(await drawer.locator('.monthly-review-levels tbody tr').count(), 3);
      assert.equal(await toggle.getAttribute('aria-expanded'), 'true');
      await closeDrawer();
    }
    for (const width of [800, 1050, 1366, 1617]) {
      await resizeAndWaitForLayout(page, width, 950);
      await panel.evaluate(el => {
        el.style.scrollMarginTop = document.querySelector('.head').offsetHeight + 8 + 'px';
        el.scrollIntoView({ block: 'start' });
      });
      await page.mouse.move(2, 2);
      const layout = await wrap.evaluate(el => ({
        hiddenRows: el.scrollHeight - el.clientHeight,
        hiddenColumns: el.scrollWidth - el.clientWidth,
        clipped: [...el.querySelectorAll('th, td')].some(cell =>
          cell.scrollHeight > cell.clientHeight + 1 || cell.scrollWidth > cell.clientWidth + 1),
        pageOverflow: el.closest('.panel').scrollWidth - el.closest('.panel').clientWidth,
      }));
      assert.ok(layout.hiddenRows <= 1 && layout.pageOverflow <= 1, JSON.stringify({ width, layout }));
      assert.ok(!layout.clipped && layout.hiddenColumns <= 1, JSON.stringify({ width, layout }));
      await page.screenshot({ path: path.join(userDataDir, 'bien-ban-' + width + '.png') });
      const before = await toggles.first().boundingBox();
      await toggles.first().click();
      await drawer.waitFor();
      await drawer.evaluate(el => Promise.all(el.getAnimations().map(a => a.finished)));
      assert.ok(await drawer.evaluate(el => el.scrollWidth <= el.clientWidth + 1 && el.getBoundingClientRect().right === innerWidth));
      assert.ok(await drawer.locator('.monthly-review-levels').evaluate(table =>
        table.closest('.modal-b').scrollWidth <= table.closest('.modal-b').clientWidth + 1 &&
        [...table.tBodies[0].rows].every(row => row.cells.length === 11 &&
          [...row.cells].every(cell => cell.scrollWidth <= cell.clientWidth + 1) &&
          [...row.querySelectorAll('td.num')].every(cell => {
            const value = document.createRange();
            value.selectNodeContents(cell.firstElementChild ?? cell);
            return value.getClientRects().length === 1;
          }))));
      assert.equal(await drawer.locator('.monthly-review-levels tbody tr').count(), 3);
      await page.screenshot({ path: path.join(userDataDir, 'chi-tiet-' + width + '.png') });
      await closeDrawer();
      assert.deepEqual(await toggles.first().boundingBox(), before);
    }
    await filter.selectOption({ label: 'AU480' });
    assert.equal(await wrap.locator('.monthly-review-points').innerText(), '120 điểm QC');
    assert.equal(await wrap.locator('.monthly-review-rejected').innerText(), '6 bị loại');
    await panel.locator('.monthly-review-sign summary').click();
    await button('Xem lại trước khi ký').click();
    await page.getByText(/Ký cho tất cả máy trong tháng/).waitFor();
    await button('Ký xem xét').click();
    await panel.getByText('Đã ký', { exact: true }).waitFor();
    const signed = await page.evaluate(async ym => {
      const review = await window.qcApi.getQcMonthlyReview(ym);
      return window.qcApi.getQcMonthlyReviewSignedCopy(ym, review.signatures.at(-1).id);
    }, ym);
    assert.equal(signed.data.data.rows.length, 57);
    const copy = await downloadReportExcel(app, excel, path.join(userDataDir, 'au480.xlsx'));
    assert.match(copy.name, /AU480 - Lần ký 1/);
    const copyText = copy.workbook.worksheets[0].getSheetValues().flat().join(' ');
    assert.match(copyText, /Trích từ biên bản đã ký.*120 kết quả · 114 dùng thống kê · 2 lần chạy bị loại · 0 điểm huỷ/);
    assert.match(copyText, /Việc còn tồn.*Kết luận xem xét toàn tháng/);
    assert.doesNotMatch(copyText, /EasyBlood|EasyLyte/);
    const rename = await page.evaluate(async () => {
      const api = window.qcApi;
      const instrument = (await api.listInstruments()).find(i => i.name === 'AU480');
      return api.saveInstrument({ id: instrument.id, expectedVersion: instrument.edit_version,
        data: { name: 'AU480 đổi tên', section: instrument.section, serial: instrument.serial } });
    });
    assert.ok(rename.ok, JSON.stringify(rename));
    await button('Tải lại số liệu').click();
    await filter.locator('option:checked').filter({ hasText: 'AU480 đổi tên · Khi ký: AU480' }).waitFor({ state: 'attached' });
    const renamedCopy = await downloadReportExcel(app, excel, path.join(userDataDir, 'doi-ten.xlsx'));
    assert.equal(renamedCopy.name, copy.name);
    assert.equal(renamedCopy.workbook.worksheets[0].getSheetValues().flat().join(' '), copyText);
    assert.deepEqual(errors, []);
  } finally { await app.close(); }
});
