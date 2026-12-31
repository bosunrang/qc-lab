import { checkRoles } from './ui-roles.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';
import ExcelJS from 'exceljs';
import { writeFileSync } from 'node:fs';
import { bootstrapAndLogin, countIpcCalls, launchApp, openPage, seedOperationalTest } from './helpers.mjs';

test('Westgard phân trang theo từng mức và giữ đầu bảng trong tầm nhìn khi đổi trang', { timeout: 90_000 }, async () => {
  const { app, page, errors } = await launchApp();
  try {
    await bootstrapAndLogin(page);
    const { testId } = await seedOperationalTest(page);
    await page.evaluate(async id => {
      const api = window.qcApi;
      const { today } = await api.getBusinessClock();
      for (let run = 1; run <= 29; run++) {
        const result = await api.addPoint({ data: { testId: id, level: 1, date: today, runId: String(run), val: 5 } });
        if (!result.ok) throw Error(result.error.message);
      }
    }, testId);
    await openPage(page, 'Phân tích Westgard');
    const filter = page.getByRole('group', { name: 'Lọc điểm QC mức 1', exact: true });
    await filter.getByRole('button', { name: /Tất cả/ }).click();
    const footer = page.getByRole('navigation', { name: 'Phân trang điểm QC mức 1', exact: true });
    const before = footer.getByRole('button', { name: 'Trang trước' });
    const after = footer.getByRole('button', { name: 'Trang sau' });
    const range = footer.getByRole('status');
    assert.equal(await range.innerText(), '1–25 / 29 điểm');
    assert.equal(await before.isDisabled(), true);
    assert.equal(await footer.locator('button svg').count(), 2);
    const [left, right] = await Promise.all([range.boundingBox(), after.boundingBox()]);
    assert.ok(Math.abs(left.y + left.height / 2 - right.y - right.height / 2) < 1, 'số điểm và nút phân trang cùng hàng');
    await after.click();
    assert.equal(await range.innerText(), '26–29 / 29 điểm');
    assert.equal(await footer.locator('[aria-current="page"]').innerText(), '2 / 2');
    assert.equal(await after.isDisabled(), true);
    assert.equal(await page.locator('.wg-table tbody tr').count(), 4);
    const header = await page.locator('main .head').boundingBox();
    assert.ok((await filter.boundingBox()).y >= header.y + header.height, 'tiêu đề trang không che bộ lọc');
    await before.click();
    assert.equal(await range.innerText(), '1–25 / 29 điểm');
    await filter.getByRole('button', { name: /Cảnh báo/ }).click();
    assert.equal(await range.innerText(), '0–0 / 0 điểm');
    assert.ok(await before.isDisabled() && await after.isDisabled());
    assert.deepEqual(errors, []);
  } finally {
    await app.close();
  }
});

test('Westgard sáu mức dùng đúng mặc định và chỉ nạp một lượt sau khi đổi luật', { timeout: 90_000 }, async () => {
  const { app, page, errors } = await launchApp();
  try {
    await bootstrapAndLogin(page);
    await openPage(page, 'Cấu hình chung');
    await page.evaluate(async () => {
      const api = window.qcApi;
      const must = result => {
        if (!result.ok) throw Error(result.error.message);
        return result.data;
      };
      const { today } = await api.getBusinessClock();
      const instrument = must(await api.saveInstrument({ data: { name: 'Máy sáu mức' } }));
      const assay = must(await api.saveTest({ data: { name: 'QC sáu mức', instrumentId: instrument.id, cusumOn: true } }));
      const lots = [];
      for (let level = 1; level <= 6; level++) {
        lots.push(must(await api.saveLot({ data: { lotNo: 'QC-WG-' + level, level } })));
      }
      must(await api.saveLotGroup({ data: { name: 'Nhóm sáu mức', lotIds: lots.map(lot => lot.id) } }));
      must(await api.savePanel({ data: { name: 'Panel sáu mức', instrumentId: instrument.id, testIds: [assay.id] } }));
      for (const lot of lots) {
        const level = lot.level;
        must(await api.saveTestLevel({ testId: assay.id, data: { level, mean: 10 * level, sd: 1, qcLotId: lot.id } }));
        must(await api.addPoint({ data: { testId: assay.id, level, date: today, val: 10 * level } }));
      }
    });
    await app.evaluate(({ ipcMain }) => {
      const key = 'westgard:listRuleSettings';
      const read = ipcMain._invokeHandlers.get(key);
      ipcMain._invokeHandlers.set(key, () => {
        ipcMain._invokeHandlers.set(key, read);
        throw Error('Mất kết nối tạm thời');
      });
    });
    await openPage(page, 'Phân tích Westgard');
    await page.locator('.wg-rules').getByRole('button', { name: 'Thử lại' }).click();
    const rule = name => page.locator('.wg-rule-item').filter({ hasText: name }).locator('input');
    assert.equal(await rule('12x').isChecked(), true);
    assert.notEqual(await rule('12x').evaluate(input => getComputedStyle(input).accentColor), 'auto');
    assert.equal(await rule('10x').isChecked(), false);
    await page.locator('.wg-table').nth(5).waitFor();
    const counter = await countIpcCalls(app, [
      'westgard:analyzeLevel', 'westgard:listTestSummaries', 'westgard:listRuleSettings', 'config:listTestLevels',
    ]);
    // Tích nhiều luật chỉ là nháp: huỷ hoặc ở lại khi rời trang đều không ghi.
    const history = () => page.evaluate(async () => (await window.qcApi.queryActivity({ type: 'Sửa cấu hình luật Westgard' })).data.filteredCount);
    const rules = page.locator('.wg-rules');
    await rule('10x').click();
    assert.equal(await rule('10x').isChecked(), true);
    await rules.getByRole('button', { name: 'Huỷ', exact: true }).click();
    assert.equal(await rule('10x').isChecked(), false);
    await rule('10x').click();
    await rule('12x').click();
    await openPage(page, 'Nhập QC');
    await page.getByRole('button', { name: 'Tiếp tục sửa' }).click();
    assert.equal(await rule('10x').isChecked(), true);
    assert.equal(await history(), 0);
    await rules.getByRole('button', { name: 'Lưu', exact: true }).click();
    await rules.getByRole('button', { name: 'Lưu', exact: true }).waitFor({ state: 'detached' });
    await rule('10x').and(page.locator(':checked')).waitFor();
    assert.equal(await rule('12x').isChecked(), false);
    assert.equal(await history(), 1);
    await page.waitForFunction(() => !document.querySelector('.wg-export-actions button').disabled);
    assert.deepEqual(await counter.read(), {
      'westgard:analyzeLevel': 6, 'westgard:listTestSummaries': 1,
      'westgard:listRuleSettings': 1, 'config:listTestLevels': 0,
    });
    await page.getByRole('button', { name: 'Xu hướng CUSUM', exact: true }).click();
    await page.locator('.wgCusumMulti').waitFor();
    await page.getByRole('button', { name: 'Từng mức', exact: true }).click();
    await page.locator('.cusumChart').nth(5).waitFor();
    assert.equal(await page.locator('.wg-level-panel > .chart-scroll:has(.cusumChart) + .wg-cusum-note').count(), 6);
    // Nếu cập nhật danh mục lỗi sau khi ghi, không cho xuất dữ liệu cũ.
    await page.getByRole('button', { name: 'Levey-Jennings', exact: true }).click();
    await app.evaluate(({ ipcMain }) => {
      const key = 'westgard:listTestSummaries';
      const read = ipcMain._invokeHandlers.get(key);
      ipcMain._invokeHandlers.set(key, () => {
        ipcMain._invokeHandlers.set(key, read);
        throw Error('Mất kết nối khi tải danh mục');
      });
    });
    await page.getByRole('button', { name: 'Khôi phục mặc định' }).click();
    assert.equal(await rule('10x').isChecked(), false);
    assert.equal(await history(), 1);
    await rules.getByRole('button', { name: 'Lưu', exact: true }).click();
    await page.locator('main .alert[role=alert]', { hasText: 'Chưa cập nhật được danh mục nội kiểm' }).waitFor();
    assert.equal(await page.locator('.wg-export-actions button:disabled').count(), 2);
    await page.getByRole('button', { name: 'Thử lại' }).click();
    await page.locator('.wg-table').nth(5).waitFor();
    assert.equal(await rule('10x').isChecked(), false);
    assert.equal(await rule('12x').isChecked(), true);
    assert.equal(await history(), 2);
    assert.deepEqual(errors, []);
  } finally {
    await app.close();
  }
});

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
      ipcMain._invokeHandlers.set('print:htmlToPdf', async (_event, input) => {
        globalThis.__wgRangePdf = input;
        return { ok: true, data: { path: folder } };
      });
      const nodePath = process.getBuiltinModule('node:path');
      session.defaultSession.once('will-download', (_event, item) => {
        const file = nodePath.join(folder, item.getFilename());
        item.setSavePath(file);
        item.once('done', (_event, state) => { globalThis.__wgRangeExcel = { file, state }; });
      });
    }, userDataDir);
    const captured = (key) => app.evaluate(async (_electron, name) => {
      for (let attempt = 0; attempt < 100; attempt++) {
        if (globalThis[name] !== null) return globalThis[name];
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      throw Error('Chưa nhận được nội dung xuất: ' + name);
    }, key);
    // Đồng hồ máy trạm vượt một tháng. Khoảng mặc định và nút chọn nhanh phải theo máy chủ.
    await page.clock.setFixedTime(new Date(Date.now() + 32 * 86400000));
    const calls = await countIpcCalls(app, ['westgard:analyzeLevel']);
    await openPage(page, 'Phân tích Westgard');
    const filter = page.getByRole('group', { name: 'Khoảng ngày Levey-Jennings', exact: true });
    const from = filter.getByRole('textbox', { name: 'Từ ngày', exact: true });
    const to = filter.getByRole('textbox', { name: 'Đến ngày', exact: true });
    await filter.waitFor();
    assert.equal(await to.inputValue(), baseline.today.split('-').reverse().join('/'));
    const guideSummary = page.locator('.wg-guide > summary');
    const guideNotice = page.locator('.wg-guide > .alert.info');
    const guideDivider = () => guideSummary.evaluate(el => getComputedStyle(el).borderBottomWidth);
    assert.equal(await guideDivider(), '0px');
    await guideSummary.click();
    await guideNotice.waitFor();
    assert.equal(await guideDivider(), '1px');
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
    const saved = await page.evaluate(data => window.qcApi.saveInstrumentEvent({ data }), { instrumentId: seeded.instrumentId, kind: 'calibration',
      date: baseline.first, afterRun: 1, testIds: [seeded.testId], lotOld: '', lotNew: 'CAL-IN', note: '', performedBy: 'KTV E2E' });
    assert.ok(saved.ok, JSON.stringify(saved.error));
    await page.locator('.qc-legend').getByText('Sự kiện máy').waitFor();
    await page.getByRole('button', { name: 'Xuất Excel', exact: true }).click();
    const excel = await captured('__wgRangeExcel');
    assert.equal(excel.state, 'completed');
    const book = new ExcelJS.Workbook();
    await book.xlsx.readFile(excel.file);
    assert.deepEqual(book.worksheets.map(sheet => sheet.name), ['Westgard']);
    const [sheet] = book.worksheets;
    assert.equal(sheet.pageSetup.orientation, 'landscape');
    assert.equal(sheet.pageSetup.fitToWidth, 1);
    assert.equal(sheet.pageSetup.printArea, 'A1:M' + sheet.rowCount);
    const data = sheet.getSheetValues().filter(Boolean).map(row => row.slice(1));
    const text = data.flat().join(' ');
    assert.ok(text.includes(seeded.testName));
    const eventText = /Vạch đứt là sự kiện máy:\s+Hiệu chuẩn ngày [\d/]+ · Sau lần chạy QC 1 · Glucose E2E · Calibrator lô CAL-IN · Thực hiện: KTV E2E/;
    assert.match(text, eventText);
    assert.match(text, /Mã biểu mẫu:.*Phiên bản:.*Phân tích Westgard.*Khoảng hiển thị:.*Z-score.*Bằng chứng lịch sử.*NGƯỜI LẬP BÁO CÁO.*PHÊ DUYỆT/);
    assert.equal(data.filter(row => row[0] === 'Mức').length, 1);
    const headerRow = sheet.getSheetValues().findIndex(row => row?.[1] === 'Mức');
    assert.equal(sheet.pageSetup.printTitlesRow, `${headerRow}:${headerRow}`);
    const rows = data.filter(row => /^Mức \d+$/.test(row[0]));
    assert.ok(rows.length >= 2);
    assert.ok(rows.every(row => row[2] === baseline.first.split('-').reverse().join('/')));
    assert.ok(rows.some(row => row[4] === 5.46 && typeof row[7] === 'number' && row[8] === 'Loại bỏ' && row[11].includes('2-2s')));
    await page.getByRole('button', { name: 'In PDF', exact: true }).click();
    const pdf = await captured('__wgRangePdf');
    const base = path.basename(excel.file, '.xlsx');
    assert.ok(base.startsWith('Phân tích Westgard - ' + seeded.testName + ' - Máy E2E - '));
    assert.ok(base.includes('E2E-1A') && base.endsWith(' - ' + baseline.first.split('-').reverse().join('-')));
    assert.equal(pdf.defaultFileName, base + '.pdf');
    writeFileSync(path.join(userDataDir, 'westgard-report.html'), pdf.html, 'utf8');
    assert.match(pdf.html, /Khoảng hiển thị:/);
    assert.match(pdf.html, eventText);
    assert.ok(pdf.html.includes(baseline.first.split('-').reverse().join('/')));
    assert.ok(!pdf.html.includes(baseline.previous.split('-').reverse().join('/')));
    assert.match(pdf.html, /data:image\/png;base64/);
    const image = sheet.getImages().find(image => image.range.br.col === 13);
    assert.ok(image, 'Biểu đồ trải hết 13 cột của bảng Westgard');
    assert.ok(pdf.html.includes(book.getImage(image.imageId).buffer.toString('base64')), 'Excel và PDF dùng cùng ảnh biểu đồ');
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
    await checkRoles(page, 'cusum');
    await page.locator('.wgCusumMulti').waitFor();
    const summaryNote = page.locator('.wg-multi-panel > .chart-scroll:has(.wgCusumMulti) + .wg-cusum-note');
    assert.match(await summaryNote.innerText(), /không tự loại điểm QC/);
    const noteGap = note => note.evaluate(el => el.getBoundingClientRect().top
      - el.previousElementSibling.querySelector('canvas').getBoundingClientRect().bottom);
    const gap = await page.evaluate(() => parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--space-3')));
    assert.equal(await noteGap(summaryNote), gap);
    assert.equal(await filter.count(), 0);
    assert.equal(await page.locator('.wg-date-filter').count(), 0);
    await page.getByRole('button', { name: 'Từng mức', exact: true }).click();
    assert.equal(await page.locator('.wg-multi-panel .hint').count(), 0);
    const notes = page.locator('.wg-level-panel > .chart-scroll:has(.cusumChart) + .wg-cusum-note');
    assert.equal(await notes.filter({ hasText: 'CUSUM+ và CUSUM−' }).count(), 2);
    assert.equal(await noteGap(notes.first()), gap);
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
    assert.equal(await notes.count(), 0);
    assert.equal(await summaryNote.count(), 1);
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
      const { today: date } = await api.getBusinessClock();
      must(await api.addPoint({ data: { testId: assay.id, level: 1, date, runId: '1', val: 5.2 } }));
    }, seeded);
    await page.locator('#wgTestSelect').fill('CUSUM một mức');
    await page.getByRole('option', { name: /CUSUM một mức/ }).click();
    await page.getByRole('button', { name: 'Xu hướng CUSUM', exact: true }).click();
    assert.equal(await page.locator('.wg-date-filter').count(), 0);
    await page.locator('canvas.cusumChart').waitFor();
    assert.equal(await notes.count(), 1);
    assert.equal(await page.getByRole('group', { name: 'Cách xem biểu đồ CUSUM', exact: true }).count(), 0);
    assert.deepEqual(errors, []);
    console.log(`Ảnh bộ lọc ngày: ${userDataDir}`);
  } catch (error) {
    await page.screenshot({ path: path.join(userDataDir, 'westgard-date-filter-failed.png') });
    console.log(`Ảnh kiểm tra khi lỗi: ${userDataDir}`);
    throw error;
  } finally { await app.close(); }
});
