import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';
import { writeFileSync } from 'node:fs';
import { bootstrapAndLogin, countIpcCalls, launchApp, openPage, seedOperationalTest } from './helpers.mjs';

test('Westgard: lọc ngày LJ, giữ CUSUM toàn bộ chuỗi và không gọi lại engine', { timeout: 90_000 }, async () => {
  const { app, page, errors, userDataDir } = await launchApp();
  try {
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await bootstrapAndLogin(page);
    const seeded = await seedOperationalTest(page);
    const baseline = await page.evaluate(async (seeded) => {
      const api = window.qcApi;
      const must = (result) => { if (!result.ok) throw Error(result.error.message); return result.data; };
      const now = new Date();
      const iso = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
      const first = iso(new Date(now.getFullYear(), now.getMonth(), 1));
      const previous = iso(new Date(now.getFullYear(), now.getMonth(), 0));
      const today = iso(now);
      must(await api.saveTest({ id: seeded.testId, data: { name: seeded.testName, instrumentId: seeded.instrumentId, unit: 'mmol/L', cusumOn: true } }));
      for (const [date, runId, val] of [[previous, '1', 5.44], [first, '1', 5.46], [today, '2', 5]]) {
        must(await api.addPoint({ data: { testId: seeded.testId, level: 1, date, runId, val } }));
        must(await api.addPoint({ data: { testId: seeded.testId, level: 2, date, runId, val: 15 } }));
      }
      const ranges = Object.fromEntries([7, 14, 30, 60, 90].map((days) => [days, iso(new Date(now.getFullYear(), now.getMonth(), now.getDate() - days + 1))]));
      return { first, previous, today, ranges, analysis: await Promise.all([1, 2].map((level) => api.analyzeLevel(seeded.testId, level))) };
    }, seeded);
    await app.evaluate(({ ipcMain, session }, folder) => {
      globalThis.__wgRangeExcel = null;
      globalThis.__wgRangePdf = null;
      const excel = ipcMain._invokeHandlers.get('export:tableXlsx');
      ipcMain._invokeHandlers.set('export:tableXlsx', async (event, input) => {
        globalThis.__wgRangeExcel = input;
        return excel(event, input);
      });
      ipcMain._invokeHandlers.set('print:htmlToPdf', async (_event, input) => {
        globalThis.__wgRangePdf = input;
        return { ok: true, data: { path: folder } };
      });
      const nodePath = process.getBuiltinModule('node:path');
      session.defaultSession.on('will-download', (_event, item) => item.setSavePath(nodePath.join(folder, item.getFilename())));
    }, userDataDir);
    const captured = (key) => app.evaluate(async (_electron, name) => {
      for (let attempt = 0; attempt < 100; attempt++) {
        if (globalThis[name] !== null) return globalThis[name];
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      throw Error('Chưa nhận được nội dung xuất: ' + name);
    }, key);
    const calls = await countIpcCalls(app, ['westgard:analyzeLevel']);
    await openPage(page, 'Phân tích Westgard');
    const filter = page.getByRole('group', { name: 'Khoảng ngày Levey-Jennings', exact: true });
    const from = filter.getByRole('textbox', { name: 'Từ ngày', exact: true });
    const to = filter.getByRole('textbox', { name: 'Đến ngày', exact: true });
    await filter.waitFor();
    const guideSummary = page.locator('.wg-guide > summary');
    const guideNotice = page.locator('.wg-guide > .alert.info');
    await guideSummary.click();
    await guideNotice.waitFor();
    const noticeLayout = await guideNotice.evaluate((notice) => {
      const style = getComputedStyle(notice);
      const summary = notice.previousElementSibling;
      const token = (name) => style.getPropertyValue(name).trim();
      return {
        inlineStyle: notice.getAttribute('style'),
        afterSummary: summary?.tagName === 'SUMMARY' && notice.getBoundingClientRect().top >= summary.getBoundingClientRect().bottom,
        margin: [style.marginTop, style.marginRight, style.marginBottom, style.marginLeft],
        expected: ['--space-2-5', '--space-3', '--space-4', '--space-3'].map(token),
      };
    });
    assert.equal(noticeLayout.inlineStyle, null, 'hướng dẫn dùng CSS thay cho style inline');
    assert.equal(noticeLayout.afterSummary, true, 'ghi chú giải thích vẫn nằm ngay dưới tiêu đề mở hướng dẫn');
    assert.deepEqual(noticeLayout.margin, noticeLayout.expected, 'lề hướng dẫn lấy theo token khoảng cách');
    await guideSummary.click();
    await guideNotice.waitFor({ state: 'hidden' });
    assert.ok((await page.locator('.wg-lj-heading').boundingBox()).height <= 60, 'header trên desktop chỉ cao một hàng điều khiển');
    assert.equal(await from.inputValue(), baseline.ranges[30].split('-').reverse().join('/'));
    assert.equal(await filter.getByRole('button', { name: '30 ngày', exact: true }).getAttribute('aria-pressed'), 'true');
    await filter.getByRole('button', { name: '90 ngày', exact: true }).click();
    await page.locator('.wg-table tr', { hasText: '5.46' }).getByText('Loại bỏ', { exact: true }).waitFor();
    await calls.reset();
    // Chỉ giữ ngày có điểm chốt vi phạm; điểm trước đó góp vào 2-2s nằm ngoài khoảng xem.
    await from.fill(baseline.first.split('-').reverse().join('/'));
    await from.press('Enter');
    await to.fill(baseline.first.split('-').reverse().join('/'));
    await to.press('Enter');
    const rejected = page.locator('.wg-table tr', { hasText: '5.46' });
    await rejected.getByText('Loại bỏ', { exact: true }).waitFor();
    assert.match(await rejected.innerText(), /2-2s/);
    assert.equal(await page.locator('.wg-table tr', { hasText: '5.44' }).count(), 0);
    await page.getByRole('button', { name: 'Xuất Excel', exact: true }).click();
    const excel = await captured('__wgRangeExcel');
    assert.ok(excel.rows.length >= 2);
    assert.ok(excel.rows.every((row) => row[2] === baseline.first.split('-').reverse().join('/')));
    assert.ok(excel.rows.some((row) => row[8] === 'Loại bỏ' && row[11].includes('2-2s')));
    await page.getByRole('button', { name: 'In PDF', exact: true }).click();
    const pdf = await captured('__wgRangePdf');
    writeFileSync(path.join(userDataDir, 'westgard-report.html'), pdf.html, 'utf8');
    assert.match(pdf.html, /Khoảng hiển thị:/);
    assert.ok(pdf.html.includes(baseline.first.split('-').reverse().join('/')));
    assert.ok(!pdf.html.includes(baseline.previous.split('-').reverse().join('/')));
    assert.match(pdf.html, /data:image\/png;base64/);
    for (const days of [7, 14, 30, 60, 90]) {
      const preset = filter.getByRole('button', { name: `${days} ngày`, exact: true });
      await preset.click();
      assert.equal(await from.inputValue(), baseline.ranges[days].split('-').reverse().join('/'));
      assert.equal(await to.inputValue(), baseline.today.split('-').reverse().join('/'));
      assert.equal(await preset.getAttribute('aria-pressed'), 'true');
    }
    await page.locator('.wg-table tr', { hasText: '5.44' }).waitFor();
    // Lỗi khoảng ngày gắn vào ô, không cho xuất một phạm vi ngược.
    await from.fill(baseline.first.split('-').reverse().join('/'));
    await from.press('Enter');
    await to.fill(baseline.previous.split('-').reverse().join('/'));
    await to.press('Enter');
    await to.locator('xpath=..').locator('input[aria-invalid="true"]').waitFor();
    assert.equal(await page.getByRole('button', { name: 'Xuất Excel', exact: true }).isDisabled(), true);
    await filter.getByRole('button', { name: '30 ngày', exact: true }).click();
    await from.fill('01/01/1901');
    await from.press('Enter');
    await to.fill('02/01/1901');
    await to.press('Enter');
    await page.getByText('Không có điểm QC trong khoảng ngày đã chọn', { exact: true }).first().waitFor();
    await filter.getByRole('button', { name: '90 ngày', exact: true }).click();
    await from.fill(baseline.today.split('-').reverse().join('/'));
    await from.press('Enter');
    await page.getByRole('button', { name: 'Xu hướng CUSUM', exact: true }).click();
    await page.locator('.wgCusumMulti').waitFor();
    assert.equal(await filter.count(), 0);
    assert.equal(await page.locator('.wg-date-filter').count(), 0);
    await page.getByRole('button', { name: 'Từng mức', exact: true }).click();
    const cusumChart = page.locator('canvas.cusumChart').first();
    await cusumChart.hover({ position: { x: 60, y: 60 } });
    const expectedCusum = baseline.analysis[0].cusum;
    const tooltip = await cusumChart.getAttribute('title');
    assert.ok(tooltip.includes(baseline.previous.split('-').reverse().join('/')), 'CUSUM vẫn có điểm trước khoảng LJ');
    assert.ok(tooltip.includes('CUSUM+: ' + expectedCusum.cPos[0].toFixed(2)));
    assert.ok(tooltip.includes('CUSUM−: ' + expectedCusum.cNeg[0].toFixed(2)));
    const expectedMa = expectedCusum.ma[0];
    assert.ok(tooltip.includes('MA(5): ' + (Number.isFinite(expectedMa) ? expectedMa.toFixed(2) : '—')));
    assert.equal(await page.locator('.wg-date-filter').count(), 0);
    await page.getByRole('button', { name: 'Tổng hợp', exact: true }).click();
    await page.locator('.wgCusumMulti').waitFor();
    await page.locator('.wg-multi-panel').first().screenshot({ path: path.join(userDataDir, 'cusum-full-series.png') });
    await page.getByRole('button', { name: 'Levey-Jennings', exact: true }).click();
    await filter.waitFor();
    assert.equal(await from.inputValue(), baseline.today.split('-').reverse().join('/'));
    await filter.getByRole('button', { name: '90 ngày', exact: true }).click();
    for (const width of [1440, 1050, 720]) {
      await page.setViewportSize({ width, height: 1000 });
      await page.waitForFunction(() => document.querySelector('.wg-date-filter').getBoundingClientRect().right <= innerWidth);
    }
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.locator('.wg-multi-panel').first().screenshot({ path: path.join(userDataDir, 'westgard-date-filter.png') });
    assert.equal((await calls.read())['westgard:analyzeLevel'], 0, 'lọc ngày và đổi chế độ chỉ dùng kết quả đã tải');
    const after = await page.evaluate((id) => Promise.all([1, 2].map((level) => window.qcApi.analyzeLevel(id, level))), seeded.testId);
    assert.deepEqual(after, baseline.analysis);
    // Một mức cũng hiển thị toàn bộ CUSUM và không có bộ lọc ngày.
    await page.evaluate(async (seeded) => {
      const api = window.qcApi;
      const must = (result) => { if (!result.ok) throw Error(result.error.message); return result.data; };
      const assay = must(await api.saveTest({ data: { name: 'CUSUM một mức', instrumentId: seeded.instrumentId, unit: 'mmol/L', cusumOn: true } }));
      const lotId = (await api.listTestLevels(seeded.testId))[0].qc_lot_id;
      must(await api.saveTestLevel({ testId: assay.id, data: { level: 1, mean: 5, sd: 0.2, qcLotId: lotId } }));
      must(await api.savePanel({ data: { name: 'Panel CUSUM một mức', instrumentId: seeded.instrumentId, testIds: [assay.id] } }));
      const now = new Date();
      const date = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
      must(await api.addPoint({ data: { testId: assay.id, level: 1, date, runId: '1', val: 5.2 } }));
    }, seeded);
    await page.locator('#wgTestSelect').fill('CUSUM một mức');
    await page.getByRole('option', { name: /CUSUM một mức/ }).click();
    await page.getByRole('button', { name: 'Xu hướng CUSUM', exact: true }).click();
    assert.equal(await page.locator('.wg-date-filter').count(), 0);
    await page.locator('canvas.cusumChart').waitFor();
    assert.equal(await page.getByRole('group', { name: 'Cách xem biểu đồ CUSUM', exact: true }).count(), 0);
    assert.deepEqual(errors, []);
    console.log(`Ảnh bộ lọc ngày: ${userDataDir}`);
  } catch (error) {
    await page.screenshot({ path: path.join(userDataDir, 'westgard-date-filter-failed.png') });
    console.log(`Ảnh kiểm tra khi lỗi: ${userDataDir}`);
    throw error;
  } finally { await app.close(); }
});
