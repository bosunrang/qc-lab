// In báo cáo thật qua Electron; chỉ thay hộp thoại chọn nơi lưu trong profile
// tạm để tự kiểm PDF và bố cục, không chạm dữ liệu hay đường lưu của người dùng.
import assert from 'node:assert/strict';
import ExcelJS from 'exceljs';
import { getDocument, OPS } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { contrastRatio } from '../tests/helpers/design-tokens.mjs';
import test from 'node:test';
import path from 'node:path';
import { readFileSync, statSync } from 'node:fs';
import { bootstrapAndLogin, launchApp, openPage, seedOperationalTest } from './helpers.mjs';

test('báo cáo nội kiểm: biểu đồ đúng khoảng ngày và bảng riêng từng mức trong PDF', { timeout: 120_000 }, async () => {
  const { app, page, errors, userDataDir } = await launchApp();
  try {
    await bootstrapAndLogin(page);
    const { testId } = await seedOperationalTest(page);
    await page.evaluate(async (testId) => {
      const api = window.qcApi;
      const must = (r) => { if (!r.ok) throw new Error(JSON.stringify(r.error)); return r.data; };
      for (let day = 1; day <= 24; day++) for (const run of [1, 2]) for (const level of [1, 2]) {
        const date = `2026-10-${String(day).padStart(2, '0')}`;
        const val = level === 1 ? 5 + (day % 3) * 0.03 : day === 15 && run === 1 ? 17.1 : 15 + (day % 4) * 0.05;
        must(await api.addPoint({ data: { testId, level, date, runId: `${date}-${run}`, val } }));
      }
      const old = (await api.queryPoints(testId, 1)).find((point) => point.date === '2026-10-10' && point.run_id.endsWith('-2'));
      must(await api.voidPoint({ data: { pointId: old.id, reason: 'Nhập nhầm, lưu dấu vết và nhập lại đúng giá trị', kind: 'data-entry' } }));
      must(await api.addPoint({ data: { testId, level: 1, date: old.date, runId: old.run_id, val: 5.03 } }));
    }, testId);
    const pdfPath = path.join(userDataDir, 'iqc-report.pdf');
    const htmlPath = path.join(userDataDir, 'iqc-report.html');
    await app.evaluate(({ dialog, ipcMain }, paths) => {
      const fs = process.getBuiltinModule('node:fs');
      dialog.showSaveDialog = async (_, options) => {
        globalThis.__iqcName = options.defaultPath;
        return { canceled: false, filePath: paths.pdfPath };
      };
      const original = ipcMain._invokeHandlers.get('print:htmlToPdf');
      ipcMain.removeHandler('print:htmlToPdf');
      ipcMain.handle('print:htmlToPdf', async (event, input) => {
        fs.writeFileSync(paths.htmlPath, input.html, 'utf8');
        globalThis.__iqcReportResult = await original(event, input);
        return globalThis.__iqcReportResult;
      });
    }, { pdfPath, htmlPath });
    // Đổi nhóm giữa kỳ, giữ cả hai nhóm trong khoảng ngày để phát hiện lọc sai.
    await page.evaluate(async testId => {
      const api = window.qcApi;
      const must = r => { if (!r.ok) throw new Error(JSON.stringify(r.error)); return r.data; };
      const [old] = await api.listLotGroups();
      const user = await api.currentUser();
      must(await api.createNce({ data: { source: 'iqc', testId, trigger: { date: '2026-10-15', runId: '2026-10-15-1' },
        description: 'Lần chạy bị loại ở mức 2 trước khi đổi lô', correction: 'Đã dừng trả kết quả và kiểm tra lại',
        holdResults: true, detectedAt: '2026-10-15', ownerUserId: user.id } }));
      must(await api.stopLotGroup({ id: old.id }));
      const lots = [];
      for (const level of [1, 2]) lots.push(must(await api.saveLot({ data: { level, lotNo: 'NEW-' + level } })));
      must(await api.saveLotGroup({ data: { name: 'Nhóm mới', lotIds: lots.map(l => l.id) } }));
      for (const [i, lot] of lots.entries()) {
        must(await api.saveTestLevel({ testId, data: { level: i + 1, mean: 5, sd: .2, qcLotId: lot.id } }));
      }
      must(await api.addPoint({ data: { testId, date: '2026-10-20', runId: '2026-10-20-3', level: 1, val: 5 } }));
    }, testId);
    await openPage(page, 'Báo cáo & Biểu mẫu');
    await page.locator('#rTest').fill('Glucose');
    await page.getByRole('listbox').getByRole('option').click();
    const group = page.getByLabel('Nhóm lô QC', { exact: true });
    await group.locator('option[value="all"]').waitFor({ state: 'attached' });
    assert.match(await group.locator('option:checked').textContent(), /NEW-1.*NEW-2.*Đang vận hành/);
    assert.doesNotMatch(await page.inputValue('#rTest'), /NEW-|LOT/);
    const oldGroup = group.locator('option').filter({ hasText: 'Đã dừng' });
    await group.selectOption(await oldGroup.getAttribute('value'));
    await page.locator('#rStartDate').fill('21/10/2026');
    await page.locator('#rStartDate').blur();
    await page.locator('#rEndDate').fill('20/10/2026');
    await page.locator('#rEndDate').blur();
    const pdfButton = page.getByRole('button', { name: 'In PDF', exact: true });
    const excelButton = page.getByRole('button', { name: 'Xuất Excel', exact: true });
    await page.locator('#report-range-error').waitFor();
    assert.ok(await pdfButton.isDisabled() && await excelButton.isDisabled());
    await page.locator('#rStartDate').fill('05/10/2026');
    await page.locator('#rStartDate').blur();
    await page.locator('#report-range-error').waitFor({ state: 'detached' });
    assert.ok(await pdfButton.isEnabled() && await excelButton.isEnabled());
    await page.locator('#reportNceAppendix').uncheck();
    await page.getByRole('button', { name: 'In PDF', exact: true }).click();
    const result = await app.evaluate(async () => {
      const deadline = Date.now() + 30_000;
      while (!globalThis.__iqcReportResult && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 25));
      return globalThis.__iqcReportResult;
    });
    assert.equal(result?.ok, true, JSON.stringify(result));
    assert.equal(readFileSync(pdfPath).subarray(0, 5).toString(), '%PDF-');
    assert.ok(statSync(pdfPath).size > 20_000);
    const html = readFileSync(htmlPath, 'utf8');
    assert.match(html, /Nhóm lô QC: .*E2E-1A.*E2E-2A.*Đã dừng/);
    assert.doesNotMatch(html, /NEW-1/);
    const [preview] = await Promise.all([
      app.waitForEvent('window'),
      app.evaluate(async ({ BrowserWindow }, html) => {
        const preview = new BrowserWindow({ show: false, width: 1240, height: 900, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false } });
        await preview.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html));
      }, html),
    ]);
    await preview.waitForLoadState('load');
    await preview.locator('figure.lj img').waitFor();
    assert.equal(await preview.locator('figure.lj img').count(), 1);
    assert.deepEqual(await preview.locator('figure.lj figcaption span').allTextContents(), ['Đạt', 'Cảnh báo', 'Loại bỏ', 'Không tính thống kê']);
    assert.equal(await preview.locator('figure.lj img').evaluate((image) => image.naturalWidth), 3300);
    const m1 = preview.locator('[data-qc-level="1"]'), m2 = preview.locator('[data-qc-level="2"]');
    assert.equal(await m1.locator('tbody tr').count(), 33);
    assert.equal(await m2.locator('tbody tr').count(), 32);
    assert.equal(await m1.locator('tr.voided').count(), 1);
    const muted = await preview.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--report-muted-text').trim());
    assert.ok(contrastRatio(muted, '#ffffff') >= 4.5);
    const decorations = await m1.locator('tr.voided td').evaluateAll(cells => {
      const probe = document.createElement('span');
      probe.style.color = 'var(--report-muted-text)';
      document.body.append(probe);
      const ink = getComputedStyle(probe).color;
      probe.remove();
      return cells.map(cell => {
        const style = getComputedStyle(cell);
        if (style.color !== ink || style.opacity !== '1') throw Error('Sai màu điểm huỷ hoặc lý do huỷ');
        return style.textDecorationLine;
      });
    });
    assert.equal(decorations.pop(), 'none');
    assert.ok(decorations.every(line => line === 'line-through'));
    // Đọc màu chữ đã nhúng trên đúng trang có lý do huỷ.
    const task = getDocument({ data: new Uint8Array(readFileSync(pdfPath)), useSystemFonts: true });
    try {
      const pdf = await task.promise;
      let found = false;
      for (let i = 1; i <= pdf.numPages; i++) {
        const sheet = await pdf.getPage(i);
        if (!(await sheet.getTextContent()).items.some(item => item.str?.includes('Đã huỷ'))) continue;
        const ops = await sheet.getOperatorList();
        found = ops.fnArray.some((op, j) => op === OPS.setFillRGBColor && ops.argsArray[j][0] === muted);
        if (found) break;
      }
      assert.ok(found, 'màu chữ phụ có mặt trên trang chứa lý do huỷ');
    } finally { await task.destroy(); }
    assert.equal(await m2.locator('tr.voided').count(), 0);
    for (const [table, level] of [[m1, 1], [m2, 2]]) {
      const rows = await table.locator('tbody tr').evaluateAll((rows) => rows.map((row) => [...row.cells].map((cell) => cell.textContent)));
      assert.ok(rows.every((row) => row.length === 8));
      assert.ok(rows.every((row) => level === 1 ? Number(row[3]) < 8 : Number(row[3]) > 14), 'không gộp giá trị hai mức trong cùng bảng');
      assert.ok(rows.every((row) => { const day = Number(row[0].split('/')[0]); return day >= 5 && day <= 20; }), 'không có dòng ngoài khoảng đã chọn');
      await table.locator('thead .level-heading').getByText(`Mức ${level}`, { exact: true }).waitFor();
    }
    assert.match(await m2.innerText(), /Loại bỏ.*1-3s/s);
    assert.match(await m1.innerText(), /Lần chạy bị loại ở Mức 2/);
    assert.equal(await preview.getByText('Phụ lục NCE', { exact: true }).count(), 0);
    const xlsxPath = path.join(userDataDir, 'iqc-report.xlsx');
    await app.evaluate(({ session }, filePath) => {
      globalThis.savedReport = new Promise(resolve => {
        session.defaultSession.once('will-download', (_event, item) => {
          globalThis.__iqcExcelName = item.getFilename();
          item.setSavePath(filePath);
          item.once('done', (_event, state) => resolve(state));
        });
      });
    }, xlsxPath);
    await excelButton.click();
    assert.equal(await app.evaluate(() => globalThis.savedReport), 'completed');
    const names = await app.evaluate(() => [globalThis.__iqcName, globalThis.__iqcExcelName]);
    assert.match(names[0], /^Báo cáo nội kiểm - .+ - \d{2}-\d{2}-\d{4}.*\.pdf$/);
    assert.equal(names[1], names[0].replace(/\.pdf$/, '.xlsx'));
    const book = new ExcelJS.Workbook();
    await book.xlsx.readFile(xlsxPath);
    assert.equal(book.worksheets.length, 1);
    const [form] = book.worksheets;
    assert.match(form.getSheetValues().flat().join(' '), /Nhóm lô QC: .*Đã dừng/);
    assert.match(form.getSheetValues().flat().join(' '), /● Đạt\s+▲ Cảnh báo\s+■ Loại bỏ\s+○ Không tính thống kê/);
    assert.match(form.getSheetValues().flat().join(' '), /Điểm đã huỷ chỉ hiển thị trong bảng chi tiết/);
    assert.doesNotMatch(form.getSheetValues().flat().join(' '), /NEW-1/);
    const firstColumn = form.getColumn(1).values;
    assert.deepEqual(firstColumn.filter(value => /^Mức \d+\s/.test(value)).map(value => value.split(/\s+/)[1]), ['1', '2']);
    assert.equal(firstColumn.filter(value => value === 'Ngày').length, 2, 'Excel chỉ ghi tên cột một lần cho mỗi mức QC');
    const [chart] = form.getImages();
    const png = await preview.locator('figure.lj img').getAttribute('src');
    assert.equal(book.getImage(chart.imageId).buffer.toString('base64'), png.split(',')[1]);
    const details = form.getSheetValues().filter(row => /^\d{2}\//.test(row?.[1]));
    const printed = await preview.locator('.iqc-level tbody tr').evaluateAll(rows => rows.map(row => [...row.cells].map(cell => cell.textContent)));
    assert.deepEqual(details.map(row => row.slice(1).map(String)), printed);
    const cancelled = form.getColumn(8).values.findIndex(value => String(value).includes('Đã huỷ'));
    assert.equal(form.getCell('D' + cancelled).font.strike, true);
    assert.ok(!form.getCell('H' + cancelled).font.strike);
    assert.equal(details.length, printed.length);
    for (const sheet of book.worksheets) assert.doesNotMatch(sheet.getSheetValues().flat().join(' '), /Phụ lục NCE/);
    await preview.screenshot({ path: path.join(userDataDir, 'iqc-report-preview.png'), fullPage: true });
    console.log(`PDF báo cáo nội kiểm: ${pdfPath}`);
    console.log(`HTML và ảnh kiểm tra: ${userDataDir}`);
    assert.deepEqual(errors, []);
  } finally { await app.close(); }
});

test('Sáu mức Z trùng nhau mở đủ thông tin và chú giải lô dài xuống hàng trên PDF IQC', { timeout: 120_000 }, async () => {
  const { app, page, userDataDir, errors } = await launchApp();
  try {
    await bootstrapAndLogin(page);
    const prefix = 'BIOCHEM-GLUCOSE-CONTROL-2026-BATCH-A10-L';
    await page.evaluate(async prefix => {
      const api = window.qcApi;
      const must = r => { if (!r.ok) throw new Error(JSON.stringify(r.error)); return r.data; };
      const instrument = must(await api.saveInstrument({ data: { name: 'Máy kiểm thử' } }));
      const test = must(await api.saveTest({ data: { name: 'Glucose', instrumentId: instrument.id, unit: 'mmol/L' } }));
      const testId = test.id, levels = [1, 2, 3, 4, 5, 6], lotIds = [];
      for (const level of levels) {
        const lot = must(await api.saveLot({ data: { lotNo: prefix + level, level } }));
        lotIds.push(lot.id);
        must(await api.saveTestLevel({ testId, data: { level, mean: 10 * level, sd: .5, qcLotId: lot.id } }));
      }
      must(await api.saveLotGroup({ data: { name: 'Nhóm kiểm thử', lotIds } }));
      must(await api.savePanel({ data: { name: 'Panel kiểm thử', instrumentId: instrument.id, testIds: [testId] } }));
      const date = new Date().toLocaleDateString('sv-SE');
      for (const [i, z] of [0, 1, -.5].entries()) for (const level of levels) {
        must(await api.addPoint({ data: { testId, level, date, runId: String(i + 1), val: level * 10 + z * .5 } }));
      }
    }, prefix);
    await openPage(page, 'Phân tích Westgard');
    const chart = page.locator('.wgLJMulti');
    await chart.waitFor();
    await chart.scrollIntoViewIfNeeded();
    const { width, height } = await chart.boundingBox();
    assert.doesNotMatch(await page.locator('.wg-multi-panel').innerText(), /Khoảng xem áp dụng|Vòng nhiều màu/);
    // Không hiện ghi chú dưới biểu đồ, vẫn xem được từng điểm trùng khi rê chuột.
    await chart.hover({ position: { x: width / 2 - 11, y: 34 + (height - 34 - 26) * 2.25 / 6.5 } });
    const tip = page.locator('.qc-chart-readings');
    const text = await tip.innerText();
    assert.equal(text.match(/Z \+1\.00s/g)?.length, 6);
    for (let level = 1; level <= 6; level++) {
      assert.ok(text.includes('Mức ' + level));
      assert.ok(text.includes(prefix + level));
    }
    await openPage(page, 'Báo cáo & Biểu mẫu');
    await page.locator('#rTest').fill('Glucose');
    await page.getByRole('listbox').getByRole('option').click();
    await page.locator('#reportNceAppendix').uncheck();
    const file = path.join(userDataDir, 'iqc-legend.pdf');
    await app.evaluate(({ dialog }, filePath) => {
      dialog.showSaveDialog = async () => ({ canceled: false, filePath });
    }, file);
    const printed = app.waitForEvent('window').then(win => win.waitForEvent('close'));
    await page.getByRole('button', { name: 'In PDF', exact: true }).first().click();
    await printed;
    const task = getDocument({ data: new Uint8Array(readFileSync(file)), useSystemFonts: true });
    try {
      const pdf = await task.promise;
      const sheet = await pdf.getPage(1);
      const ops = await sheet.getOperatorList();
      const image = ops.argsArray[ops.fnArray.indexOf(OPS.paintImageXObject)];
      assert.ok(image && image[1] === 3300 && image[2] >= (304 + 2 * 20) * 3, 'ảnh đủ chỗ cho tiêu đề và ít nhất hai hàng tên lô');
      const words = (await sheet.getTextContent()).items.map(item => item.str).join(' ');
      assert.match(words, /Đạt\s+Cảnh báo\s+Loại bỏ\s+Không tính thống kê/);
      assert.doesNotMatch(words, /Tròn: đạt|Vòng nhiều màu|Điểm đã huỷ/);
    } finally { await task.destroy(); }
    assert.deepEqual(errors, []);
  } finally { await app.close(); }
});
