import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { downloadReportExcel } from './report-excel-helper.mjs';
import { ADMIN, bootstrapAndLogin, countIpcCalls, launchApp, openPage, resizeAndWaitForLayout, seedOperationalTest, todayIn } from './helpers.mjs';

function exportDailyExcel(app, page, file) {
  return downloadReportExcel(app, page.getByRole('button', { name: 'Xuất Excel', exact: true }), file);
}

test('Excel chỉ xuất các xét nghiệm trên máy đã chọn, kể cả khi trùng tên hoặc chưa có điểm', { timeout: 90_000 }, async () => {
  const { app, page, errors, userDataDir } = await launchApp();
  try {
    await bootstrapAndLogin(page);
    const seed = await seedOperationalTest(page);
    await page.evaluate(async ({ testId, testName }) => {
      const api = window.qcApi;
      const must = result => {
        if (!result.ok) throw Error(result.error.message);
        return result.data;
      };
      const { today } = await api.getBusinessClock();
      must(await api.addPoint({ data: { testId, level: 1, date: today, val: 5 } }));
      const machine = must(await api.saveInstrument({ data: { name: 'AU480' } }));
      for (const name of [testName, 'Điện giải']) {
        must(await api.saveTest({ data: { name, instrumentId: machine.id, unit: 'mmol/L' } }));
      }
    }, seed);
    const calls = await countIpcCalls(app, ['report:listIqcReportLotGroupsBatch', 'report:listIqcReportLotGroups', 'report:getMonthlyReview']);
    await openPage(page, 'Báo cáo & Biểu mẫu');
    const input = page.locator('#rTest');
    const pdf = page.getByRole('button', { name: 'In PDF', exact: true });
    assert.equal(await page.inputValue('#rMachineSelect'), seed.instrumentId);
    assert.equal(await input.inputValue(), 'Tất cả xét nghiệm');
    // Chưa chọn xét nghiệm: nút vẫn bấm được và nói rõ việc cần làm.
    await pdf.click();
    const notice = page.getByRole('dialog', { name: 'Chưa chọn xét nghiệm' });
    await notice.getByRole('button', { name: 'Đã hiểu', exact: true }).click();
    await notice.waitFor({ state: 'hidden' });
    const all = await exportDailyExcel(app, page, path.join(userDataDir, 'tat-ca.xlsx'));
    assert.deepEqual(await calls.read(), { 'report:listIqcReportLotGroupsBatch': 1, 'report:listIqcReportLotGroups': 0, 'report:getMonthlyReview': 0 });
    assert.match(all.name, /^Báo cáo nội kiểm - Tất cả xét nghiệm - /);
    assert.deepEqual(all.workbook.worksheets.map(sheet => sheet.name), ['Glucose E2E']);
    const active = all.workbook.getWorksheet('Glucose E2E');
    assert.equal(active.getImages().length, 1);
    assert.match(active.getSheetValues().flat().join(' '), /E2E-1A.*Đang vận hành.*Phụ lục NCE/);

    await page.locator('#rMachineSelect').selectOption({ label: 'AU480' });
    assert.equal(await page.locator('#reportTestCount').innerText(), '(2)');
    await page.locator('#rLotGroup').selectOption('all');
    await page.locator('#reportNceAppendix').uncheck();
    const filtered = await exportDailyExcel(app, page, path.join(userDataDir, 'au480.xlsx'));
    assert.match(filtered.name, /Tất cả xét nghiệm - AU480/);
    assert.deepEqual(filtered.workbook.worksheets.map(sheet => sheet.name).sort(), ['Glucose E2E', 'Điện giải']);
    const empty = filtered.workbook.getWorksheet('Glucose E2E');
    assert.equal(empty.getImages().length, 0);
    assert.match(empty.getSheetValues().flat().join(' '), /Không có dữ liệu QC/);
    for (const sheet of filtered.workbook.worksheets) {
      const text = sheet.getSheetValues().flat().join(' ');
      assert.match(text, /AU480.*Tất cả các lô/);
      assert.doesNotMatch(text, /Phụ lục NCE|Máy E2E/);
    }
    await input.fill('dien giai');
    await page.getByRole('listbox').getByRole('option').click();
    await page.locator('#rLotGroup:enabled').waitFor();
    assert.ok(await pdf.isEnabled());
    assert.deepEqual(errors, []);
  } finally { await app.close(); }
});

test('Tất cả xét nghiệm theo máy chỉ xuất nhóm đã chọn, kể cả khi các mức không giống nhau', { timeout: 90_000 }, async () => {
  const { app, page, errors, userDataDir } = await launchApp();
  try {
    await bootstrapAndLogin(page);
    await seedOperationalTest(page);
    await page.evaluate(async () => {
      const api = window.qcApi;
      const must = result => {
        if (!result.ok) throw Error(result.error.message);
        return result.data;
      };
      const { today } = await api.getBusinessClock();
      const { id: instrumentId } = must(await api.saveInstrument({ data: { name: 'AU480' } }));
      const testIds = [];
      const levels = [1, 2];
      for (const name of ['Sinh hoá', 'Điện giải']) {
        const lots = [];
        for (const level of levels) {
          lots.push(must(await api.saveLot({ data: { level, lotNo: name + '-' + level } })));
        }
        must(await api.saveLotGroup({ data: { name, lotIds: lots.map(lot => lot.id) } }));
        for (const testName of name === 'Sinh hoá' ? ['ALT', 'AST'] : ['Natri']) {
          const { id: testId } = must(await api.saveTest({ data: { name: testName, instrumentId } }));
          testIds.push(testId);
          for (const level of testName === 'AST' ? [1] : levels) {
            must(await api.saveTestLevel({ testId, data: { level, mean: 5, sd: .2, qcLotId: lots[level - 1].id } }));
          }
        }
      }
      const [alt, ast, na] = testIds;
      must(await api.savePanel({ data: { name: 'Men gan', instrumentId, testIds: [ast, alt] } }));
      must(await api.savePanel({ data: { name: 'ALT riêng', instrumentId, testIds: [alt] } }));
      must(await api.savePanel({ data: { name: 'Ion', instrumentId, testIds: [na] } }));
      must(await api.savePanel({ data: { name: 'Đã ngừng', instrumentId, testIds, active: false } }));
      for (const testId of testIds) must(await api.addPoint({ data: { testId, date: today, level: 1, val: 5 } }));
    });
    await openPage(page, 'Báo cáo & Biểu mẫu');
    const machine = page.locator('#rMachineSelect'), group = page.locator('#rLotGroup');
    const panel = page.getByLabel('Panel QC', { exact: true });
    assert.equal(await panel.locator('option:checked').innerText(), 'Panel E2E');
    await machine.selectOption({ label: 'AU480' });
    assert.equal(await panel.inputValue(), '');
    assert.equal(await panel.locator('option').count(), 4);
    assert.doesNotMatch(await panel.textContent(), /Đã ngừng|Panel E2E/);
    assert.equal(await page.inputValue('#rTest'), 'Tất cả xét nghiệm');
    const option = group.locator('option').filter({ hasText: 'Sinh hoá' });
    await option.waitFor({ state: 'attached' });
    assert.match(await option.textContent(), /2\/3 XN/);
    assert.doesNotMatch(await group.textContent(), /E2E-1A/);
    await group.selectOption(await option.getAttribute('value'));
    const { workbook } = await exportDailyExcel(app, page, path.join(userDataDir, 'sinh-hoa.xlsx'));
    assert.deepEqual(workbook.worksheets.map(sheet => sheet.name).sort(), ['ALT', 'AST']);
    for (const sheet of workbook.worksheets) {
      const text = sheet.getSheetValues().flat().join(' ');
      assert.match(text, /AU480.*Sinh hoá-1.*Phụ lục NCE/);
      assert.doesNotMatch(text, /Điện giải|E2E-1A/);
      assert.equal(text.includes('Sinh hoá-2'), sheet.name === 'ALT');
    }
    await panel.selectOption({ label: 'Men gan' });
    await option.waitFor({ state: 'attached' });
    assert.equal(await group.inputValue(), 'default');
    assert.doesNotMatch(await group.textContent(), /Điện giải/);
    assert.equal(await page.locator('#reportTestCount').innerText(), '(2)');
    await page.locator('#rTest').click();
    assert.deepEqual(await page.getByRole('listbox').getByRole('option').allTextContents(),
      ['Tất cả xét nghiệm', 'AST', 'ALT']);
    await page.keyboard.press('Escape');
    const liver = await exportDailyExcel(app, page, path.join(userDataDir, 'men-gan.xlsx'));
    assert.match(liver.name, /AU480 - Men gan - Nhóm mặc định của từng xét nghiệm/);
    await group.selectOption('all');
    const entire = await exportDailyExcel(app, page, path.join(userDataDir, 'men-gan-tat-ca.xlsx'));
    assert.match(entire.name, /AU480 - Men gan - Tất cả các lô/);
    assert.notEqual(liver.name, entire.name);
    assert.deepEqual(liver.workbook.worksheets.map(sheet => sheet.name), ['AST', 'ALT']);
    // Cùng một Panel nhưng nhóm mặc định phải giữ đúng các mức của từng xét nghiệm.
    for (const sheet of liver.workbook.worksheets) {
      const header = sheet.getSheetValues().flat().find(value => typeof value === 'string' && value.includes('Nhóm lô QC:'));
      assert.match(header, /AU480.*Sinh hoá-1.*Đang vận hành/);
      assert.equal(header.includes('Sinh hoá-2'), sheet.name === 'ALT');
    }
    await panel.selectOption({ label: 'ALT riêng' });
    await option.waitFor({ state: 'attached' });
    await group.selectOption(await option.getAttribute('value'));
    const alt = await exportDailyExcel(app, page, path.join(userDataDir, 'alt.xlsx'));
    assert.deepEqual(alt.workbook.worksheets.map(sheet => sheet.name), ['ALT']);
    await panel.selectOption({ label: 'Ion' });
    await group.locator('option').filter({ hasText: 'Điện giải' }).waitFor({ state: 'attached' });
    assert.doesNotMatch(await group.textContent(), /Sinh hoá/);
    assert.equal(await page.inputValue('#rTest'), 'Tất cả xét nghiệm');
    await machine.selectOption({ label: 'Máy E2E' });
    assert.equal(await panel.locator('option:checked').innerText(), 'Panel E2E');
    await group.locator('option').filter({ hasText: 'E2E-1A' }).waitFor({ state: 'attached' });
    assert.equal(await group.inputValue(), 'default');
    assert.doesNotMatch(await group.textContent(), /Sinh hoá/);
    await panel.selectOption('');
    assert.equal(await panel.inputValue(), '');
    await machine.selectOption({ label: 'AU480' });
    await panel.selectOption({ label: 'Ion' });
    await group.locator('option').filter({ hasText: 'Điện giải' }).waitFor({ state: 'attached' });
    assert.equal(await page.locator('#reportTestCount').innerText(), '(1)');
    assert.doesNotMatch(await group.textContent(), /Sinh hoá|E2E-1A/);
    await panel.selectOption('');
    await group.locator('option').filter({ hasText: 'Sinh hoá' }).waitFor({ state: 'attached' });
    assert.equal(await group.inputValue(), 'default');
    assert.equal(await group.locator('option').count(), 4);
    assert.deepEqual(errors, []);
  } finally { await app.close(); }
});

test('Báo cáo: chọn kỳ, giữ nháp, lọc ngày, xuất Excel và khoá mở kỳ', { timeout: 120_000 }, async () => {
  const { app, page, errors, userDataDir } = await launchApp();
  try {
    console.log('Ảnh và tệp thử báo cáo', userDataDir);
    await bootstrapAndLogin(page);
    const { testId } = await seedOperationalTest(page);
    const today = await todayIn(page);
    const ym = today.slice(0, 7);
    await page.evaluate(async ({ testId, today }) => {
      for (const [level, val] of [[1, 5], [2, 17.1]]) {
        const result = await window.qcApi.addPoint({ data: { testId, date: today, runId: '1', level, val } });
        if (!result.ok) throw Error(result.error.message);
      }
    }, { testId, today });
    await openPage(page, 'Báo cáo & Biểu mẫu');
    await page.locator('#rTest').fill('Glucose E2E');
    await page.getByRole('listbox').getByRole('option').click();
    const btn = name => page.getByRole('button', { name, exact: true });
    const fillDate = async (id, text) => {
      await page.locator(id).fill(text);
      await page.locator(id).blur();
    };
    await page.getByRole('button', { name: 'Xem số liệu', exact: true }).click();
    await page.locator('.monthly-review-followup summary').click();
    const pending = page.locator('.monthly-review-pending');
    assert.match(await pending.locator('h3').innerText(), /chưa có hồ sơ NCE/);
    assert.equal(await pending.locator('.monthly-review-attention').innerText(), '1');
    assert.deepEqual(await pending.locator('li > *').allTextContents(), [
      today.split('-').reverse().join('/'), 'Glucose E2E', 'Máy E2E', 'Mã lần chạy 1',
    ]);
    await page.locator('.report-template-summary').click();
    for (const width of [800, 1024, 1100, 1366, 1600, 1920]) {
      await resizeAndWaitForLayout(page, width, 900);
      const overflow = await page.evaluate(() => [...document.querySelectorAll('.report-panel-body,.report-template-fields,.monthly-review-sign-form,.report-lock-controls,.monthly-review-controls,.report-filter-grid')]
        .filter(el => el.scrollWidth > el.clientWidth + 1).map(el => [el.className, el.scrollWidth, el.clientWidth]));
      assert.deepEqual(overflow, [], 'Tràn khung ở ' + width);
      const filters = page.locator('.report-filter-grid');
      const [from, to] = await filters.locator('.datebox').evaluateAll(boxes => boxes.map(box => box.clientWidth));
      assert.ok(Math.abs(from - to) <= 1, 'Hai ô ngày rộng bằng nhau ở ' + width);
      const datesFit = await filters.locator('.date-text').evaluateAll(inputs =>
        inputs.every(input => input.scrollWidth <= input.clientWidth + 1));
      assert.ok(datesFit, 'Hiển thị đủ ngày, tháng và năm ở ' + width);
      if (width === 1920) {
        const lotWidth = await filters.locator('#rLotGroup').evaluate(el => el.clientWidth);
        assert.ok(lotWidth >= 2.5 * from, 'Dành đủ chỗ cho tên nhóm lô dài trên màn hình rộng');
      }
      await page.locator('#rTest').scrollIntoViewIfNeeded();
      await page.screenshot({ path: path.join(userDataDir, 'report-' + width + '.png') });
      await page.locator('.report-template-panel').screenshot({ path: path.join(userDataDir, 'templates-' + width + '.png') });
    }
    await fillDate('#rStartDate', '31/02/2026');
    assert.equal(await page.inputValue('#rStartDate'), '31/02/2026');
    assert.ok(await btn('Xuất Excel').isDisabled() && await btn('In PDF').isDisabled());
    await fillDate('#rStartDate', today);
    const save = page.locator('.report-template-fields').first().locator('button');
    await page.fill('#reportFormCode-review', 'NHAP-THANG');
    await page.fill('#reportFormCode-iqc', '');
    await save.click();
    await page.locator('#reportFormCode-iqc[aria-invalid=true]').waitFor();
    await page.fill('#reportFormCode-iqc', 'BM-NK-TEST');
    await fillDate('#reportFormDate-iqc', '31/02/2026');
    assert.ok(await save.isDisabled());
    await fillDate('#reportFormDate-iqc', '01/01/2026');
    await save.click();
    await page.waitForFunction(async () => (await window.qcApi.getReportTemplateSettings()).iqc.formCode === 'BM-NK-TEST');
    assert.equal(await page.inputValue('#reportFormCode-review'), 'NHAP-THANG');
    const { workbook, name } = await exportDailyExcel(app, page, path.join(userDataDir, 'bao-cao.xlsx'));
    assert.ok(name.startsWith('Báo cáo nội kiểm - Glucose E2E - Máy E2E - '), name);
    assert.ok(name.endsWith(' - ' + today.split('-').reverse().join('-') + '.xlsx'), name);
    assert.equal(workbook.worksheets.length, 1);
    const [form] = workbook.worksheets;
    assert.equal(form.name, 'Báo cáo nội kiểm');
    assert.equal(form.pageSetup.orientation, 'landscape');
    assert.equal(form.getImages().length, 1);
    assert.match(form.getCell('G1').value, /BM-NK-TEST/);
    assert.match(form.getCell('G3').value, /01.01.2026/);
    assert.match(form.getCell('A5').value, /Glucose E2E.*Máy E2E/);
    const text = form.getSheetValues().flat().join(' ');
    assert.match(text, /Mức 1.*Loại bỏ.*Lần chạy bị loại ở Mức 2.*Mức 2.*1-3s/);
    assert.match(text, /Phụ lục NCE.*Không có hồ sơ khắc phục.*NGƯỜI LẬP BÁO CÁO.*PHÊ DUYỆT/);
    const rows = form.getSheetValues().filter(row => typeof row?.[4] === 'number');
    assert.equal(rows.length, 2);
    assert.equal(Number(rows[0][5]), 0);
    await page.locator('.monthly-review-sign summary').click();
    await page.locator('#review-conclusion').selectOption('monitor');
    await btn('Xem lại trước khi ký').click();
    await page.locator('#review-note[aria-invalid=true]').waitFor();
    await page.fill('#review-note', 'Nháp giữ nguyên sau khi chuyển kỳ');
    const previous = String(Number(ym.slice(0, 4)) - 1);
    await page.locator('#review-year').selectOption(previous);
    assert.equal(await page.inputValue('#report-lock-year'), previous);
    await page.locator('#report-lock-year').selectOption(ym.slice(0, 4));
    await page.locator('.monthly-review-followup').waitFor();
    assert.equal(await page.inputValue('#review-note'), 'Nháp giữ nguyên sau khi chuyển kỳ');
    // Một máy khác nhập thêm điểm sau khi đã mở tháng. Không được ký
    // trên số liệu chưa xem. Bản chưa ký phải đọc lại khi in.
    const added = await page.evaluate(({ testId, today }) => window.qcApi.addPoint({
      data: { testId, date: today, level: 1, runId: '2', val: 5 },
    }), { testId, today });
    assert.equal(added.ok, true, JSON.stringify(added.error));
    await page.locator('.monthly-review-sign summary').click();
    await btn('Xem lại trước khi ký').click();
    await btn('Ký xem xét').click();
    await page.getByRole('alertdialog').filter({ hasText: 'Biên bản đã thay đổi' }).waitFor();
    await btn('Đã hiểu').click();
    assert.equal(await page.inputValue('#review-note'), 'Nháp giữ nguyên sau khi chuyển kỳ');
    await app.evaluate(({ dialog, ipcMain }, filePath) => {
      dialog.showSaveDialog = async () => ({ canceled: false, filePath });
      const handlers = ipcMain._invokeHandlers;
      const print = handlers.get('print:htmlToPdf');
      globalThis.unsignedPrint = new Promise(resolve => {
        handlers.set('print:htmlToPdf', async (event, input) => {
          const result = await print(event, input);
          resolve({ html: input.html, result });
          return result;
        });
      });
    }, path.join(userDataDir, 'chua-ky.pdf'));
    await btn('In bản chưa ký').click();
    const printed = await app.evaluate(() => globalThis.unsignedPrint);
    assert.ok(printed.result.ok);
    assert.match(printed.html, /Bản chưa ký/);
    assert.match(printed.html, /3 kết quả/);
    assert.match(printed.html, /<td class="rejected">1<\/td>/);
    assert.doesNotMatch(printed.html, /NHAP-THANG|Nháp giữ nguyên/);
    const authenticate = async () => {
      await page.fill('#reauth-password', ADMIN.password);
      await btn('Xác thực').click();
    };
    await btn('Khoá kỳ này').click();
    await btn('Khoá kỳ').click();
    await authenticate();
    await btn('Vẫn khoá kỳ').click();
    await btn('Mở khoá').click();
    assert.equal(await page.evaluate(async () => (await window.qcApi.listPeriodLocks())[0].ym), ym);
    await btn('Xác nhận mở khoá').click();
    await page.locator('#unlock-reason-error').waitFor();
    await page.fill('#unlockReasonInput', 'Bổ sung biên bản kiểm thử');
    await btn('Xác nhận mở khoá').click();
    await authenticate();
    await page.locator('.report-empty-note').waitFor();
    assert.deepEqual(await page.evaluate(() => window.qcApi.listPeriodLocks()), []);
    assert.deepEqual(errors, []);
  } finally { await app.close(); }
});
