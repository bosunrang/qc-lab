// Kiểm tra vùng thông tin thu/mở và trạng thái ký trên Electron thật, dùng
// dữ liệu tạm để không ảnh hưởng hồ sơ xét nghiệm của người dùng.
import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';
import { readFileSync } from 'node:fs';
import { downloadReportExcel } from './report-excel-helper.mjs';
import { checkColors } from './ui-roles.mjs';
import { bootstrapAndLogin, launchApp, openPage, seedOperationalTest, todayIn } from './helpers.mjs';

test('biên bản tháng: gom việc còn tồn, ký và đổi tháng không giữ thông báo cũ', { timeout: 90_000 }, async () => {
  const { app, page, errors, userDataDir } = await launchApp();
  try {
    await bootstrapAndLogin(page);
    const { testId } = await seedOperationalTest(page);
    const ym = (await todayIn(page)).slice(0, 7);
    const review = await page.evaluate(async ({ testId, ym }) => {
      const api = window.qcApi;
      const must = (result) => { if (!result.ok) throw new Error(JSON.stringify(result.error)); return result.data; };
      const date = `${ym}-01`;
      for (const run of [1, 2, 3, 4]) for (const level of [1, 2]) {
        must(await api.addPoint({ data: { testId, level, date, runId: `${date}-${run}`, val: level === 1 ? 5 : run === 1 ? 15 : 17.1 } }));
      }
      const user = await api.currentUser();
      must(await api.createNce({ data: { source: 'iqc', testId, trigger: { date, runId: `${date}-2` }, description: 'Theo dõi hồ sơ QC trong kỳ xem xét tháng', correction: 'Đã dừng trả kết quả và kiểm soát lần chạy QC bị loại', holdResults: true, detectedAt: date, ownerUserId: user.id } }));
      const first = (await api.queryPoints(testId, 1)).find((point) => point.run_id === `${date}-1`);
      must(await api.voidPoint({ data: { pointId: first.id, reason: 'Nhập nhầm giá trị, giữ lại dấu vết điểm đã huỷ', kind: 'data-entry' } }));
      return api.getQcMonthlyReview(ym);
    }, { testId, ym });
    await openPage(page, 'Báo cáo & Biểu mẫu');
    await page.getByRole('button', { name: 'Xem số liệu', exact: true }).click();
    const panel = page.locator('.panel').filter({ has: page.getByRole('heading', { name: 'Biên bản xem xét QC tháng', exact: true }) });
    const summary = panel.locator('.monthly-review-summary');
    const drawer = page.getByRole('dialog', { name: 'Glucose E2E', exact: true });
    const levels = drawer.locator('.monthly-review-levels tbody tr');
    await summary.waitFor();
    const toggle = summary.getByRole('button');
    assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
    assert.equal(await levels.count(), 0);
    await toggle.click();
    await drawer.waitFor();
    assert.match(await drawer.innerText(), /Máy E2E · Tháng/);
    assert.deepEqual(await panel.locator('.monthly-review-table > thead th').allTextContents(), ['Xét nghiệm', 'Số điểm QC', 'Dùng thống kê', 'Bị loại', 'Huỷ', 'Chi tiết']);
    const detail = await drawer.locator('.monthly-review-levels').evaluate(table => {
      const style = getComputedStyle(table);
      return [style.borderTopWidth, style.borderRadius, table.tHead.offsetHeight];
    });
    assert.deepEqual(detail, ['1px', '8px', 40]);
    assert.match(await panel.locator('.monthly-review-machine-heading').innerText(), /Máy E2E/);
    const { points, accepted, rejected, voided } = review.totals;
    assert.deepEqual(await summary.locator('td.num').allTextContents(), [points, accepted, rejected, voided].map(String));
    assert.equal(await summary.locator('.monthly-review-attention').count(), 2);
    for (const [kind, tone] of [['rejected', 'danger'], ['voided', 'warning']]) {
      const badge = `.monthly-review-attention[data-kind="${kind}"]`;
      assert.equal(await summary.locator(badge).count(), 1);
      assert.equal(await drawer.locator('.monthly-review-detail-summary').locator(badge).count(), 1);
      await checkColors(page, badge, { color: `--${tone}-text`, 'background-color': `--${tone}-surface` });
    }
    assert.equal(await panel.locator('.monthly-review-points').innerText(), `${points} điểm QC`);
    assert.equal(await panel.locator('.monthly-review-rejected').innerText(), `${rejected} bị loại`);
    assert.equal(await levels.count(), review.rows.length);
    const headings = ['Mức · Lô', 'Điểm QC', 'Điểm thống kê', 'Mean', 'Mean đích', 'SD', 'CV %', 'CV đích %', 'Dịch (SD)', 'Bias %', 'Bị loại'];
    assert.deepEqual(await drawer.locator('.monthly-review-levels th').allTextContents(), headings);
    const numberText = (value, digits) => value == null ? '—' : value.toFixed(digits);
    for (const [index, row] of review.rows.entries()) {
      const cells = levels.nth(index).locator('td');
      assert.deepEqual(await cells.evaluateAll(items => items.slice(1).map(cell => cell.dataset.label)), headings.slice(1));
      assert.deepEqual(await cells.evaluateAll(items => items.slice(1, -1).map(cell => cell.firstChild.textContent.trim())), [
        String(row.n), String(row.accepted), numberText(row.mean, row.decimal_places), numberText(row.target_mean, row.decimal_places),
        numberText(row.sd, row.decimal_places + 1), numberText(row.cv, 2), numberText(row.target_cv, 2),
        numberText(row.shift_sd, 2), numberText(row.bias_pct, 2),
      ]);
      assert.match(await cells.first().innerText(), new RegExp(`M${row.level}.*${row.lot}`));
      assert.equal(await cells.first().locator('.monthly-review-attention').count(), Number(row.voided > 0));
      assert.equal(await cells.last().locator('.monthly-review-attention').count(), Number(row.rejected > 0));
      assert.equal(await cells.last().innerText(), String(row.rejected));
    }
    assert.equal(await toggle.getAttribute('aria-expanded'), 'true');
    await page.keyboard.press('Escape');
    await drawer.waitFor({ state: 'detached' });
    assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
    await toggle.press('Space');
    await drawer.waitFor();
    assert.equal(await levels.count(), review.rows.length);
    await drawer.getByRole('button', { name: 'Đóng hộp thoại' }).click();
    await drawer.waitFor({ state: 'detached' });
    const followup = panel.locator('.monthly-review-followup');
    const tableBox = await panel.locator('.monthly-review-table-wrap').boundingBox();
    const followupBox = await followup.boundingBox();
    assert.ok(followupBox.y >= tableBox.y + tableBox.height, 'hồ sơ NCE nằm dưới bảng thống kê');
    assert.equal(await followup.getAttribute('open'), null);
    const followupHeader = followup.locator('summary');
    const headerBackground = () => followupHeader.evaluate(el => getComputedStyle(el).backgroundColor);
    const panelBackground = await panel.evaluate(el => getComputedStyle(el).backgroundColor);
    assert.equal(await headerBackground(), panelBackground);
    await followupHeader.getByText('Cần rà soát', { exact: true }).waitFor();
    assert.equal(await followup.locator('.monthly-review-nce-list').isVisible(), false);
    assert.equal(await panel.locator('.alert').count(), 0, 'không còn các dải thông báo tách rời');
    await followupHeader.focus();
    await page.keyboard.press('Enter');
    await followup.locator('.monthly-review-nce-list').waitFor();
    assert.equal(await headerBackground(), panelBackground);
    assert.equal(await followupHeader.evaluate(el => getComputedStyle(el).borderBottomWidth), '1px');
    const pending = followup.locator('.monthly-review-run-list li');
    assert.equal(await pending.count(), 2);
    assert.deepEqual((await pending.locator('b').allTextContents()).sort(), [ym + '-01-3', ym + '-01-4']);
    assert.equal(await followup.locator('.monthly-review-followup-title').last().innerText(), 'Hồ sơ NCE đã lập');
    await followup.screenshot({ path: path.join(userDataDir, 'monthly-review-nce.png') });
    assert.equal(await followup.locator('li').first().evaluate(el => getComputedStyle(el).borderTopWidth), '0px', 'không lặp đường kẻ ở dòng đầu');
    assert.doesNotMatch(await followup.innerText(), /hồ sơ NCE chưa đóng/, 'không nhắc lại mã hồ sơ đã có trong danh sách');
    assert.equal(await followup.locator('.monthly-review-nce-list li').count(), 1);
    assert.match(await followup.locator('.monthly-review-nce-list').innerText(), /Glucose E2E/);
    await panel.screenshot({ path: path.join(userDataDir, 'monthly-review-expanded.png') });
    await followupHeader.click();
    await panel.locator('.monthly-review-heading').getByText('Chưa ký', { exact: true }).waitFor();
    assert.equal(await panel.locator('#review-year').inputValue(), ym.slice(0, 4));
    assert.equal(await panel.locator('#review-month').inputValue(), String(Number(ym.slice(5))));
    await panel.locator('.monthly-review-sign summary').click();
    await app.evaluate(({ ipcMain }) => {
      const handlers = ipcMain._invokeHandlers;
      const read = handlers.get('report:getMonthlyReview');
      handlers.set('report:getMonthlyReview', () => {
        handlers.set('report:getMonthlyReview', read);
        throw new Error('Lỗi tải thử nghiệm');
      });
    });
    const refresh = panel.getByRole('button', { name: 'Tải lại số liệu' });
    await refresh.click();
    const loadError = panel.getByRole('alert').filter({ hasText: 'Hãy tải lại số liệu' });
    await loadError.waitFor();
    assert.ok(await panel.getByRole('button', { name: 'Xem lại trước khi ký' }).isDisabled());
    assert.ok(await panel.getByRole('button', { name: 'In bản chưa ký' }).isDisabled());
    const excel = panel.getByRole('button', { name: /Xuất Excel/ });
    assert.ok(await excel.isDisabled());
    await refresh.click();
    await loadError.waitFor({ state: 'detached' });
    await refresh.waitFor();
    const draft = await downloadReportExcel(app, excel, path.join(userDataDir, 'nhap.xlsx'));
    assert.equal(draft.name, 'Biên bản xem xét QC tháng - Chưa ký - ' + ym.split('-').reverse().join('-') + '.xlsx');
    assert.equal(draft.workbook.worksheets.length, 1);
    const sheet = draft.workbook.getWorksheet('Biên bản QC tháng');
    assert.equal(sheet.pageSetup.orientation, 'landscape');
    const contents = sheet.getSheetValues().flat().join(' ');
    assert.match(contents, /Bản chưa ký.*Ngày in:.*Việc còn tồn:.*Số liệu theo xét nghiệm, mức và lô/);
    assert.ok(contents.includes(review.nce[0].nce_id));
    assert.match(contents, /Chưa có kết luận xem xét.*NGƯỜI LẬP/);
    const firstRow = sheet.getSheetValues().findIndex(values => values?.[3] === 'M1');
    assert.ok(firstRow > 0);
    assert.equal(sheet.getCell(firstRow + 1, 1).master.address, 'A' + firstRow);
    assert.equal(sheet.getCell(firstRow + 1, 2).master.address, 'B' + firstRow);
    assert.deepEqual(sheet.getRow(firstRow - 1).values.slice(1), ['Máy', 'Xét nghiệm', 'Mức', 'Lô', 'Điểm QC', 'Điểm TK', ...headings.slice(3), 'Huỷ']);
    for (const [i, row] of review.rows.entries()) {
      assert.deepEqual(sheet.getRow(firstRow + i).values.slice(5), [
        row.n, row.accepted, row.mean, row.target_mean, row.sd, row.cv, row.target_cv, row.shift_sd, row.bias_pct, row.rejected, row.voided,
      ].map(value => value ?? '—'));
    }
    assert.equal(sheet.getCell(firstRow, 15).fill.pattern, 'solid');
    await panel.locator('#review-conclusion').selectOption('monitor');
    await panel.locator('#review-note').fill('Theo dõi hồ sơ NCE chưa đóng và hiệu lực hành động.');
    const preview = panel.getByRole('button', { name: 'Xem lại trước khi ký' });
    await preview.click();
    await page.getByRole('button', { name: 'Quay lại', exact: true }).click();
    assert.match(await panel.locator('#review-note').inputValue(), /Theo dõi hồ sơ/);
    await preview.click();
    await page.getByRole('button', { name: 'Ký xem xét', exact: true }).click();
    await panel.getByText('Đã ký', { exact: true }).waitFor();
    assert.match(await panel.locator('.monthly-review-status').innerText(), /Quản trị E2E/);
    assert.match(await panel.locator('.monthly-review-signed-conclusion').innerText(), /Cần theo dõi thêm.*Theo dõi hồ sơ NCE/);
    await panel.screenshot({ path: path.join(userDataDir, 'monthly-review-desktop.png') });
    await page.setViewportSize({ width: 800, height: 900 });
    await followupHeader.click();
    await panel.locator('#review-conclusion').selectOption('monitor');
    await panel.locator('#review-note').fill('Nháp chỉ thuộc kỳ này');
    const month = Number(ym.slice(5));
    if (month === 1) await panel.locator('#review-year').selectOption(String(Number(ym.slice(0, 4)) - 1));
    await panel.locator('#review-month').selectOption(String(month === 1 ? 12 : month - 1));
    await panel.getByText(/Không có kết quả QC trong tháng/).waitFor();
    assert.ok(await panel.locator('#review-machine').isDisabled());
    assert.equal(await panel.locator('#review-machine option').count(), 1);
    assert.equal(await panel.locator('#review-note').inputValue(), '');
    assert.equal(await panel.locator('#review-conclusion').inputValue(), 'ok');
    assert.equal(await panel.locator('.monthly-review-followup li').count(), 0);
    assert.equal(await panel.locator('.monthly-review-signed-conclusion').count(), 0);
    assert.match(await panel.locator('.monthly-review-heading .tag').innerText(), /Chưa ký/);
    await panel.screenshot({ path: path.join(userDataDir, 'monthly-review-narrow-empty.png') });
    console.log(`Ảnh kiểm tra biên bản tháng: ${userDataDir}`);
    assert.deepEqual(errors, []);
  } finally { await app.close(); }
});

test('in PDF theo từng lần ký, giữ đúng số liệu, NCE và biểu mẫu đã chụp', { timeout: 90_000 }, async () => {
  const { app, page, errors, userDataDir } = await launchApp();
  try {
    await bootstrapAndLogin(page);
    const { testId } = await seedOperationalTest(page);
    const date = await todayIn(page);
    const ym = date.slice(0, 7);
    const signed = await page.evaluate(async ({ testId, date, ym }) => {
      const api = window.qcApi;
      const must = (result) => { if (!result.ok) throw new Error(JSON.stringify(result.error)); return result.data; };
      const setForm = async (name, formCode, version) => {
        must(await api.saveLabProfile({ data: { name } }));
        must(await api.saveReportTemplateSettings({ data: { kind: 'review', formCode, version } }));
      };
      const add = async (run) => must(await api.addPoint({ data: { testId, level: 1, date, runId: `${date}-${run}`, val: 5 } }));
      await setForm('Đơn vị trước khi ký', 'BM-CU-01', '1.0');
      await add(1);
      const currentKey = async () => {
        const d = await api.getQcMonthlyReview(ym);
        return JSON.stringify([ym, d.rows, d.totals, d.nce, d.open_items, d.pending_runs, d.machine_summaries, d.signatures.at(-1)?.id]);
      };
      const first = must(await api.signQcMonthlyReview({ data: { ym, expectedReview: await currentKey(), conclusion: 'ok', note: 'Nhận xét của lần ký đầu.' } }));

      await setForm('Đơn vị sau thay đổi', 'BM-MOI-02', '2.0');
      await add(2);
      const user = await api.currentUser();
      const nce = must(await api.createNce({ data: { source: 'instrument', testId, description: 'Sự cố thiết bị ghi nhận sau lần ký đầu', correction: 'Đã ghi lại sự cố và thông báo người phụ trách', holdResults: false, detectedAt: date, ownerUserId: user.id } }));
      const second = must(await api.signQcMonthlyReview({ data: { ym, expectedReview: await currentKey(), conclusion: 'monitor', note: 'Nhận xét của lần ký thứ hai.' } }));
      return { first, second, nceId: nce.record.nce_id };
    }, { testId, date, ym });

    await app.evaluate(({ dialog, ipcMain }, directory) => {
      const join = process.getBuiltinModule('node:path').join;
      const original = ipcMain._invokeHandlers.get('print:htmlToPdf');
      globalThis.monthlyReviewPrints = [];
      ipcMain._invokeHandlers.set('print:htmlToPdf', async (event, input) => {
        const filePath = join(directory, input.defaultFileName);
        dialog.showSaveDialog = async () => ({ canceled: false, filePath });
        const result = await original(event, input);
        globalThis.monthlyReviewPrints.push({ html: input.html, filePath, result });
        return result;
      });
    }, userDataDir);

    await openPage(page, 'Báo cáo & Biểu mẫu');
    await page.getByRole('button', { name: 'Xem số liệu', exact: true }).click();
    const panel = page.locator('.panel').filter({ has: page.getByRole('heading', { name: 'Biên bản xem xét QC tháng', exact: true }) });
    const choices = panel.getByRole('combobox', { name: 'Lần ký để in' });
    const print = async (index) => {
      await panel.getByRole('button', { name: 'In bản đã ký', exact: true }).click();
      const printed = await app.evaluate(async (_, index) => {
        const deadline = Date.now() + 20_000;
        while (!globalThis.monthlyReviewPrints[index] && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 25));
        return globalThis.monthlyReviewPrints[index];
      }, index);
      assert.equal(printed?.result.ok, true, JSON.stringify(printed?.result));
      assert.equal(readFileSync(printed.filePath).subarray(0, 5).toString(), '%PDF-');
      return printed;
    };
    await choices.waitFor();
    assert.equal(await choices.inputValue(), signed.second.id);
    const latest = await print(0);
    assert.match(latest.html, /<th>Điểm QC<\/th><th>Điểm TK<\/th><th>Mean<\/th><th>Mean đích<\/th>/);
    assert.match(latest.html, /Đơn vị sau thay đổi/);
    assert.match(latest.html, /Mã biểu mẫu: BM-MOI-02/);
    assert.match(latest.html, /Nhận xét của lần ký thứ hai/);
    assert.match(latest.html, /2 kết quả · 2 dùng thống kê/);
    assert.ok(latest.html.includes(signed.nceId));
    const excel = panel.getByRole('button', { name: /Xuất Excel/ });
    const latestExcel = await downloadReportExcel(app, excel, path.join(userDataDir, 'moi-nhat.xlsx'));
    assert.equal(latestExcel.name, path.basename(latest.filePath, '.pdf') + '.xlsx');
    const latestText = latestExcel.workbook.worksheets[0].getSheetValues().flat().join(' ');
    assert.match(latestText, /BM-MOI-02.*Bản đã ký.*2 kết quả · 2 dùng thống kê.*Nhận xét của lần ký thứ hai/);
    assert.ok(latestText.includes(signed.nceId));

    await choices.selectOption(signed.first.id);
    const older = await print(1);
    assert.equal(path.basename(older.filePath), 'Biên bản xem xét QC tháng - Lần ký 1 - ' + ym.split('-').reverse().join('-') + '.pdf');
    assert.match(older.html, /Đơn vị trước khi ký/);
    assert.match(older.html, /Mã biểu mẫu: BM-CU-01/);
    assert.match(older.html, /Nhận xét của lần ký đầu/);
    assert.match(older.html, /1 kết quả · 1 dùng thống kê/);
    assert.doesNotMatch(older.html, /Đơn vị sau thay đổi|BM-MOI-02|Nhận xét của lần ký thứ hai|Cần ký lại|Ngày in:/);
    assert.ok(!older.html.includes(signed.nceId));
    const oldExcel = await downloadReportExcel(app, excel, path.join(userDataDir, 'lan-dau.xlsx'));
    assert.equal(oldExcel.name, path.basename(older.filePath, '.pdf') + '.xlsx');
    const oldText = oldExcel.workbook.worksheets[0].getSheetValues().flat().join(' ');
    assert.match(oldText, /ĐƠN VỊ TRƯỚC KHI KÝ.*BM-CU-01.*1 kết quả · 1 dùng thống kê.*Nhận xét của lần ký đầu.*Người xem xét/);
    assert.doesNotMatch(oldText, /BM-MOI-02|Ngày in:|Nhận xét của lần ký thứ hai/);
    assert.ok(!oldText.includes(signed.nceId));
    await panel.locator('#review-machine').selectOption({ label: 'Máy E2E' });
    const extract = await print(2);
    assert.match(path.basename(extract.filePath), /Máy E2E - Lần ký 1/);
    assert.match(extract.html, /Máy E2E · Trích từ biên bản đã ký/);
    assert.match(extract.html, /1 kết quả · 1 dùng thống kê/);
    assert.match(extract.html, /Kết luận xem xét toàn tháng/);
    assert.ok(!extract.html.includes(signed.nceId));
    await choices.selectOption(signed.second.id);
    const current = await print(3);
    assert.ok(current.html.includes(signed.nceId));
    assert.match(current.html, /1 hồ sơ NCE, 1 chưa đóng/);
    assert.deepEqual(errors, []);
  } finally { await app.close(); }
});
