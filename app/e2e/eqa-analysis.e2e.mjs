// Kiểm tra luồng phân tích trên Electron với CSDL tạm, không dùng dữ liệu thật.
import { checkPanelSpacing, checkRoles, checkRowColors } from './ui-roles.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';
import { mkdirSync } from 'node:fs';
import { bootstrapAndLogin, launchApp, openPage, showEqaCalendarMonth } from './helpers.mjs';

async function seed(page) {
  return page.evaluate(async () => {
    const api = window.qcApi;
    const must = (r) => { if (!r.ok) throw new Error(JSON.stringify(r.error)); return r.data; };
    const names = ['Glucose', 'Creatinin', 'ALT', 'AST', 'Cholesterol', 'Triglycerid', 'Ure', 'Acid uric',
      'Albumin', 'Chloride', 'Potassium', 'Sodium', 'HDL cholesterol (HDL-C)', 'LDL cholesterol (LDL-C)', 'Total bilirubin (TBIL)', 'Direct bilirubin (DBIL)'];
    const devices = [];
    const tests = {};
    for (const name of ['AU5800', 'DxC700']) {
      const machine = must(await api.saveInstrument({ data: { name } }));
      devices.push(machine);
      for (const assay of names) tests[`${name}:${assay}`] = must(await api.saveTest({ data: { name: assay === 'ALT' ? 'Alanine aminotransferase (ALT)' : assay === 'AST' ? 'Aspartate aminotransferase (AST)' : assay, instrumentId: machine.id, unit: 'mmol/L' } })).id;
    }
    const imports = [];
    for (const [program, year, count] of [['Sinh hóa', 2025, 2], ['Sinh hóa', 2026, 9], ['Đối chiếu', 2026, 1]]) {
      for (let n = 1; n <= count; n++) {
        const rows = [];
        const mappings = [];
        for (const device of devices) {
          if (device.name === 'DxC700' && n === 9) continue;
          for (const [index, assay] of names.entries()) {
            mappings.push({ code: assay, instrument: device.name, testId: tests[`${device.name}:${assay}`] });
            for (const sample of program === 'Đối chiếu' ? ['A'] : ['A', 'B']) {
              if (assay === 'Creatinin' && n === 4 && sample === 'B') continue;
              const z = program === 'Đối chiếu' ? -0.6 : assay === 'Glucose' && n === 9 && sample === 'A' ? 3.4
                : assay === 'ALT' && n >= 7 ? 2.3 : Number((Math.sin(n + index) * 1.4).toFixed(2));
              rows.push({ ref: `${device.id}-${assay}-${sample}`, code: assay, instrument: device.name, sample, unit: 'mmol/L', result: 10 + z, assigned: 10, sigmaP: 1, zProvider: z, method: 'Phương pháp thử', peerGroup: device.name, peer: {} });
            }
          }
        }
        imports.push(must(await api.importEqaRound({ data: {
          round: { program, provider: 'Trung tâm ngoại kiểm', programCode: program === 'Sinh hóa' ? 'BC' : 'DC', unitCode: 'E2E', year, round: year === 2025 ? `CYCLE 22 SAMPLE ${n}` : `ĐỢT ${String(n).padStart(2, '0')}`, reportCode: `${year}-${n}`, reportDate: `${year}-${String(n).padStart(2, '0')}-20`, assignedLevel: '' },
          rows, mappings, source: 'pdf', sourceName: `${program}_${year}_${n}.pdf`,
        } })));
      }
    }
    const latest = imports.find((r) => r.round.year === 2026 && r.round.round === 'ĐỢT 09');
    const other = imports.find((r) => r.round.program_name === 'Đối chiếu');
    must(await api.saveEqaSchedule({ data: { programId: latest.round.program_id, provider: 'Trung tâm ngoại kiểm', year: 2026, round: 'ĐỢT 09', receiveDate: '2026-09-01', runDate: '2026-09-10', dueDate: '2026-09-15', assignee: 'Kỹ thuật viên', note: '', instrumentIds: devices.map((d) => d.id) } }));
    return { devices, tests, programId: latest.round.program_id, otherProgramId: other.round.program_id, latestRound: latest.round.id,
      selected: latest.results.find((r) => r.test_id === tests['AU5800:Glucose'] && r.sample === 'A').id };
  });
}

/** Màn chi tiết nhận năm, chương trình và máy từ Tổng quan qua URL. */
async function setDetailScope(page, next) {
  await page.evaluate((scope) => {
    const raw = location.hash.startsWith('#') ? location.hash.slice(1) : location.hash;
    const mark = raw.indexOf('?');
    const route = mark >= 0 ? raw.slice(0, mark) : raw;
    const params = new URLSearchParams(mark >= 0 ? raw.slice(mark + 1) : '');
    if (scope.year !== undefined) params.set('year', String(scope.year));
    if (scope.programId) params.set('program', scope.programId);
    if (scope.instrumentId) params.set('machine', scope.instrumentId);
    params.delete('point');
    params.delete('round');
    location.hash = `#${route}?${params}`;
  }, next);
}

async function checkResultsLayout(results) {
  const layout = await results.evaluate(panel => {
    const main = panel.closest('main');
    const series = panel.closest('.eqa-analysis-main');
    const table = panel.querySelector('.eqa-results-scroll');
    return {
      outer: main.scrollHeight - main.clientHeight,
      analysis: series ? series.scrollHeight - series.clientHeight : 0,
      bottom: main.getBoundingClientRect().bottom - panel.getBoundingClientRect().bottom,
      gutter: parseFloat(getComputedStyle(main).paddingBottom),
      rows: table && table.clientHeight - table.querySelector('thead').offsetHeight,
    };
  });
  assert.ok(layout.outer <= 1, 'trang không tạo thanh cuộn dọc thứ hai');
  assert.ok(layout.analysis <= 1, 'không cuộn cả cột biểu đồ và bảng');
  assert.ok(Math.abs(layout.bottom - layout.gutter) <= 1, 'khung kết quả vừa tới lề dưới kể cả khi lọc');
  if (layout.rows !== null) assert.ok(layout.rows >= 58, 'vẫn đọc được một hàng dưới tiêu đề khi mở thông tin');
}

test('ngoại kiểm: chọn mẫu, đổi xét nghiệm, giữ phạm vi, đối chiếu báo cáo và cửa sổ hẹp', { timeout: 120_000 }, async () => {
  const { app, page, errors, userDataDir } = await launchApp();
  const shots = process.env.QCLAB_EQA_SCREENSHOT_DIR || userDataDir;
  mkdirSync(shots, { recursive: true });
  try {
    // Cho phép đo theo khung hình cả khi cửa sổ Electron nằm sau ứng dụng khác.
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.setBackgroundThrottling(false));
    await bootstrapAndLogin(page);
    // Ghi lại nhãn canvas thật để đo khoảng cách sau mỗi lần đổi kích thước.
    await page.evaluate(() => {
      const clear = CanvasRenderingContext2D.prototype.clearRect;
      const fill = CanvasRenderingContext2D.prototype.fillText;
      CanvasRenderingContext2D.prototype.clearRect = function (...args) {
        this.canvas.__eqaAxisLabels = [];
        return clear.apply(this, args);
      };
      CanvasRenderingContext2D.prototype.fillText = function (text, x, y, ...rest) {
        const height = this.canvas.height / devicePixelRatio;
        if (this.canvas.closest('[data-eqa-chart]') && y > height - 32 && y < height - 15) {
          (this.canvas.__eqaAxisLabels ??= []).push({ text, x, width: this.measureText(text).width });
        }
        return fill.call(this, text, x, y, ...rest);
      };
    });
    const data = await seed(page);
    await page.setViewportSize({ width: 1630, height: 1000 });
    await openPage(page, 'Phân tích ngoại kiểm');
    // Khi danh sách kỳ còn đang tải, ô trống cũng có nút cùng tên; dùng nút ở đầu trang.
    await page.locator('.eqa-scope-controls').getByRole('button', { name: 'Nhập báo cáo PDF', exact: true }).click();
    const importDialog = page.getByRole('dialog', { name: 'Nhập báo cáo ngoại kiểm' });
    await importDialog.getByRole('button', { name: 'Chọn tệp PDF', exact: true }).waitFor();
    assert.equal(await importDialog.locator('input[type=file]').isVisible(), false, 'control file mặc định được thay bằng bộ chọn theo giao diện hệ thống');
    await page.screenshot({ path: path.join(shots, 'eqa-import.png'), fullPage: true });
    await importDialog.getByRole('button', { name: 'Đóng', exact: true }).click();
    await page.locator('#eqa-scope-year').selectOption('2026');
    await page.locator('#eqa-scope-program').selectOption(data.programId);
    await page.locator('#eqa-scope-machine').selectOption(data.devices[0].id);
    const cell = page.getByRole('button', { name: 'Glucose · ĐỢT 09 · mẫu A: z = 3.40 · Không chấp nhận', exact: true });
    await cell.click();
    const inspector = page.getByRole('region', { name: 'Kết quả đang chọn' });
    await inspector.getByRole('heading', { name: 'Glucose', exact: true }).waitFor();
    assert.equal(await page.getByRole('heading', { name: /Tổng hợp các máy/ }).count(), 0, 'tổng quan không còn khối tổng hợp máy dư thừa');
    assert.equal(await inspector.locator('.eqa-result-score>b').innerText(), '3.40');
    assert.match(await inspector.innerText(), /Mẫu A/);
    await page.screenshot({ path: path.join(shots, 'eqa-overview.png'), fullPage: true });
    await inspector.getByRole('button', { name: 'Phân tích xét nghiệm' }).click();
    const canvas = page.locator('[data-eqa-chart] canvas');
    await canvas.waitFor();
    assert.equal(await page.locator('.eqa-test #eqa-scope-year, .eqa-test #eqa-scope-machine').count(), 0, 'màn chi tiết không lặp bộ chọn Năm và Máy của tổng quan');
    assert.equal(await page.locator('.eqa-series-chart-panel select').count(), 0, 'không lặp bộ chọn chương trình và lịch sử ở chi tiết');
    assert.doesNotMatch(await page.locator('.eqa-series-chart-panel .panel-head').innerText(), /Sinh hóa|Toàn bộ lịch sử/);
    const assayScore = page.locator('.eqa-assay-item[aria-pressed=true] .eqa-assay-z');
    assert.equal(await assayScore.innerText(), '+3.40', 'mẫu cuối đạt không che mẫu A không đạt');
    assert.match(await assayScore.getAttribute('class'), /\bis-rej\b/, 'điểm không chấp nhận giữ kiểu hiển thị tương ứng');
    await page.getByRole('heading', { name: 'Diễn biến Glucose', exact: true }).waitFor();
    await page.locator('.eqa-series-context').getByText('AU5800', { exact: true }).waitFor();
    assert.equal(await page.locator('.eqa-test>.eqa-round-bar').count(), 0);
    await page.locator('.eqa-assay-list .panel-head').getByRole('button', { name: 'Quay lại' }).waitFor();
    assert.match(await page.locator('.eqa-series-results h2').innerText(), /Kết quả từng đợt · mmol\/L/);
    const assayList = page.getByRole('region', { name: 'Danh sách xét nghiệm', exact: true });
    const assaySearch = assayList.getByRole('searchbox', { name: 'Tìm xét nghiệm', exact: true });
    await assaySearch.waitFor();
    await checkPanelSpacing(page, ['.eqa-assay-search']);
    assert.equal(await assayList.locator('label').count(), 0, 'không lặp nhãn phía trên ô tìm');
    const assayCount = await assayList.locator('.eqa-assay-item').count();
    await assaySearch.fill('glucose');
    assert.equal(await assayList.locator('.eqa-assay-item').count(), 1);
    assert.equal(await assayScore.innerText(), '+3.40');
    await assaySearch.clear();
    assert.equal(await assayList.locator('.eqa-assay-item').count(), assayCount);
    await page.screenshot({ path: path.join(shots, 'eqa-analysis.png'), fullPage: true });
    const initialListWidth = (await assayList.boundingBox()).width;
    assert.ok(initialListWidth >= 220 && initialListWidth <= 294, 'danh sách gọn có chỗ cho điểm và đường z');
    assert.equal(await assayList.locator('.eqa-assay-spark').count(), assayCount);
    const currentTrend = assayList.locator('[aria-pressed=true] .eqa-assay-spark');
    assert.equal(await currentTrend.locator('circle').count(), 9, 'mỗi đợt một mẫu đại diện, chỉ trong năm đang xem');
    assert.equal(await currentTrend.locator('circle').last().getAttribute('class'), 'eqa-spark-point is-rej');
    const series = await page.evaluate((id) => window.qcApi.getEqaSeries(id), data.tests['AU5800:Glucose']);
    const shown = series.points.filter(p => p.program_id === data.programId && p.year === 2026);
    assert.ok(series.points.some(p => p.year === 2025), 'dữ liệu gốc có năm trước để đánh giá chuỗi');
    assert.equal(shown.length, 18);
    assert.equal(await page.locator('.eqa-series-results tbody tr').count(), shown.length);
    assert.doesNotMatch(await page.locator('.eqa-series-results').innerText(), /2025/);
    assert.match(await page.locator('.eqa-series-counts').innerText(), /17\/18/);
    const resultsTable = page.getByRole('region', { name: 'Kết quả từng đợt', exact: true });
    const resultsFilter = resultsTable.getByRole('combobox', { name: 'Lọc kết quả từng đợt theo đánh giá' });
    const openRound = resultsTable.getByRole('button', { name: 'Mở đợt báo cáo', exact: true });
    assert.equal(await openRound.count(), 1, 'chỉ có một nút mở đợt ở đầu bảng');
    assert.equal(await resultsFilter.inputValue(), 'all');
    assert.deepEqual((await resultsFilter.locator('option').allTextContents()).map(x => x.replace(/ \(\d+\)$/, '')),
      ['Tất cả kết quả', 'Cần xem', 'Chấp nhận', 'Cảnh báo', 'Không chấp nhận']);
    await resultsFilter.click();
    await resultsFilter.locator('option[value="ok"]').waitFor();
    await page.screenshot({ path: path.join(shots, 'eqa-result-filter.png') });
    await page.keyboard.press('Escape');
    assert.equal(await resultsFilter.inputValue(), 'all', 'đóng danh sách giữ lựa chọn');
    await resultsFilter.selectOption('rej');
    await checkRoles(page, 'eqaFilter');
    await resultsFilter.selectOption('all');
    const selectedBeforeFilter = await page.evaluate(() => new URLSearchParams(location.hash.split('?')[1]).get('point'));
    for (const value of ['attention', 'ok', 'warn', 'rej', 'all']) {
      await resultsFilter.selectOption(value);
      const expected = shown.filter((p) => value === 'all' || (value === 'attention'
        ? p.class !== 'ok' || p.signals.length > 0 || p.unsuccessful || p.within_tea === false
        : p.class === value));
      assert.equal(await resultsFilter.inputValue(), value);
      assert.ok((await resultsFilter.locator('option:checked').textContent()).endsWith(`(${expected.length})`));
      assert.equal(await openRound.isEnabled(), expected.length > 0);
      assert.equal(await resultsTable.locator('tbody>tr.is-selected').count(), Math.min(1, expected.length));
      assert.equal(await resultsTable.locator('tbody>tr').count(), expected.length, `lọc đúng kết quả ${value}`);
      if (!expected.length) await resultsTable.getByText('Không có kết quả phù hợp bộ lọc', { exact: true }).waitFor();
      await checkResultsLayout(resultsTable);
      assert.equal(await page.evaluate(() => new URLSearchParams(location.hash.split('?')[1]).get('point')), selectedBeforeFilter, 'lọc bảng giữ điểm đang chọn');
      await page.getByRole('img', { name: new RegExp(`${shown.length} kết quả`) }).waitFor();
    }
    const seriesScroll = page.getByRole('region', { name: 'Vùng cuộn kết quả từng đợt' });
    const listBefore = await assayList.boundingBox();
    const chartBefore = await canvas.boundingBox();
    const filterBefore = await resultsFilter.boundingBox();
    const panelBefore = await resultsTable.boundingBox();
    assert.ok(Math.abs(listBefore.y + listBefore.height - panelBefore.y - panelBefore.height) <= 1, 'hai cột thẳng hàng ở đáy cửa sổ');
    const seriesHeaderBefore = await seriesScroll.locator('thead th').first().boundingBox();
    await seriesScroll.evaluate((node) => { node.scrollTop = node.scrollHeight; });
    assert.ok(await seriesScroll.evaluate((node) => node.scrollTop > 0), 'chuỗi dài có vùng cuộn riêng');
    assert.deepEqual(await assayList.boundingBox(), listBefore, 'cuộn bảng không kéo danh sách xét nghiệm');
    assert.deepEqual(await canvas.boundingBox(), chartBefore, 'biểu đồ giữ nguyên vị trí khi cuộn bảng');
    assert.deepEqual(await resultsFilter.boundingBox(), filterBefore, 'bộ lọc giữ nguyên vị trí khi cuộn bảng');
    const seriesHeaderAfter = await seriesScroll.locator('thead th').first().boundingBox();
    const seriesScrollBox = await seriesScroll.boundingBox();
    const oldestRow = await seriesScroll.locator('tbody>tr').last().boundingBox();
    assert.ok(Math.abs(seriesHeaderAfter.y - seriesHeaderBefore.y) <= 1, 'tiêu đề từng đợt giữ vị trí khi cuộn đến đợt cũ nhất');
    assert.ok(oldestRow.y >= seriesHeaderAfter.y + seriesHeaderAfter.height - 1, 'đợt cũ nhất nằm dưới tiêu đề cố định');
    assert.ok(oldestRow.y + oldestRow.height <= seriesScrollBox.y + seriesScrollBox.height + 1, 'cuộn đến được đợt cũ nhất');
    await page.screenshot({ path: path.join(shots, 'eqa-series-sticky-header.png') });
    await seriesScroll.evaluate((node) => { node.scrollTop = 0; });
    const box = await canvas.boundingBox();
    const peak = Math.max(...shown.map((p) => Math.abs(p.z)));
    const limit = Math.max(3.25, peak * 1.12, peak + 0.5);
    const firstY = 8 + (limit - shown[0].z) / (2 * limit) * (box.height - 8 - 32);
    // Trục X gom theo đợt nên điểm đầu lệch khỏi mép một đoạn tuỳ số đợt; dò
    // dọc theo hàng của điểm đầu tới khi tooltip của nó hiện.
    let firstX = null;
    for (let dx = 56; dx < 160 && firstX === null; dx += 3) {
      await page.mouse.move(box.x + dx, box.y + firstY);
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(resolve)));
      const tip = page.locator('.qc-chart-tooltip');
      if (await tip.count() && /ĐỢT 01 \/ 2026.*Mẫu A/s.test(await tip.innerText())) firstX = dx;
    }
    assert.ok(firstX !== null, 'tìm thấy điểm đầu của chuỗi');
    assert.doesNotMatch(await page.locator('.qc-chart-tooltip').innerText(), /Lần chạy|Westgard|SD/);
    await page.mouse.click(box.x + firstX, box.y + firstY);
    await page.waitForFunction((id) => new URLSearchParams(location.hash.split('?')[1]).get('point') === id, shown[0].result_id);
    await canvas.focus();
    await page.keyboard.press('End');
    await page.waitForFunction((id) => new URLSearchParams(location.hash.split('?')[1]).get('point') === id, shown.at(-1).result_id);
    await page.keyboard.press('Home');
    await page.waitForFunction((id) => new URLSearchParams(location.hash.split('?')[1]).get('point') === id, shown[0].result_id);
    assert.equal(await page.getByRole('region', { name: 'Chi tiết dòng kết quả' }).count(), 0, 'chọn điểm không mở khối chi tiết trong bảng');
    // Địa chỉ được cập nhật trước khi React tô lại hàng đã chọn bằng phím Home.
    await page.waitForFunction(z => document.querySelector('.eqa-table tr.is-selected>td:nth-child(4)')?.textContent === z,
      (shown[0].z > 0 ? '+' : '') + shown[0].z.toFixed(2));
    assert.ok(await seriesScroll.evaluate(box => box.scrollTop > 0), 'chọn mẫu cũ trên biểu đồ tự cuộn đúng hàng');
    await checkRowColors(page, '.eqa-table tr.is-selected', '--table-row-selected-bg');
    await openRound.click();
    await page.locator(`.eqa-results-table tr[data-eqa-result="${shown[0].result_id}"].is-selected`).waitFor();
    const drawer = page.getByRole('dialog', { name: 'Chi tiết kết quả ngoại kiểm' });
    await drawer.getByText('Báo cáo không có số liệu nhóm.', { exact: true }).waitFor();
    await checkPanelSpacing(page, ['.eqa-detail .panel-head+.eqa-note']);
    await drawer.getByRole('button', { name: 'Đóng', exact: true }).click();
    assert.equal(await page.evaluate(() => new URLSearchParams(location.hash.split('?')[1]).get('id')), shown[0].round_id, 'mở đúng kỳ lịch sử và mẫu đã chọn');
    const multiRound = await page.evaluate(() => window.qcApi.getEqaRound(new URLSearchParams(location.hash.split('?')[1]).get('id')));
    const roundSummary = page.locator('.eqa-overview-summary');
    const initialMachineSummary = multiRound.instruments.find((item) => item.instrument_id === data.devices[0].id);
    await roundSummary.getByText(`${initialMachineSummary.ok}/${initialMachineSummary.total} kết quả`, { exact: true }).waitFor();
    assert.equal(await page.locator('.eqa-stats.is-five').count(), 0, 'kỳ báo cáo dùng cùng dải tổng hợp với Tổng quan');
    assert.equal(await page.locator('#eqaInstrument').count(), 0, 'chi tiết đợt không đổi máy tại chỗ');
    const roundPanel = page.getByRole('region', { name: 'Kết quả ngoại kiểm', exact: true });
    const resultsScroll = page.getByRole('region', { name: 'Vùng cuộn kết quả ngoại kiểm' });
    const roundInfo = page.getByRole('region', { name: 'Thông tin đợt', exact: true });
    for (const [width, height] of [[1280, 720], [1630, 1000]]) {
      await page.setViewportSize({ width, height });
      await checkResultsLayout(roundPanel);
      const fullHeight = (await resultsScroll.boundingBox()).height;
      assert.ok((await roundSummary.boundingBox()).height < 120, 'thống kê đợt gọn hơn khối tổng quan');
      await roundInfo.getByRole('button', { name: 'Thông tin đợt', exact: true }).click();
      await checkResultsLayout(roundPanel);
      assert.ok((await resultsScroll.boundingBox()).height < fullHeight, 'mở thông tin thu gọn vùng dữ liệu');
      await roundInfo.getByRole('button', { name: /^Lịch sử/ }).click();
      await checkResultsLayout(roundPanel);
      await roundInfo.getByRole('button', { name: 'Thu gọn lịch sử', exact: true }).click();
      assert.equal((await resultsScroll.boundingBox()).height, fullHeight, 'thu gọn trả lại chiều cao bảng');
    }
    const roundFilters = roundPanel.getByRole('group', { name: 'Lọc kết quả', exact: true });
    const rejectedResults = roundFilters.getByRole('button', { name: /^Không chấp nhận/ });
    await rejectedResults.click();
    await checkResultsLayout(roundPanel);
    await roundSummary.getByText(`${initialMachineSummary.ok}/${initialMachineSummary.total} kết quả`, { exact: true }).waitFor();
    const allRoundResults = roundFilters.getByRole('button', { name: /^Tất cả/ });
    await allRoundResults.click();
    assert.equal(await page.locator('.eqa-results-table>tbody>tr').count(), initialMachineSummary.total);
    const filterBeforeScroll = await allRoundResults.boundingBox();
    const headerBeforeScroll = await resultsScroll.locator('thead').boundingBox();
    await resultsScroll.evaluate((node) => { node.scrollTop = node.scrollHeight; node.scrollLeft = node.scrollWidth; });
    assert.ok(await resultsScroll.evaluate(node => node.scrollTop > 0), 'chỉ cuộn bên trong bảng nhiều kết quả');
    assert.deepEqual(await allRoundResults.boundingBox(), filterBeforeScroll, 'thanh lọc đứng yên khi cuộn dữ liệu');
    const stickyHeader = await resultsScroll.locator('thead th').first().boundingBox();
    assert.ok(Math.abs(stickyHeader.y - headerBeforeScroll.y) <= 1, 'tiêu đề giữ nguyên vị trí khi cuộn đến cuối bảng');
    const scrollBox = await resultsScroll.boundingBox();
    const finalResult = resultsScroll.locator('tbody>tr').last();
    const finalCell = await finalResult.locator('td').first().boundingBox();
    assert.ok(finalCell.y >= stickyHeader.y + stickyHeader.height - 1, 'dòng cuối nằm dưới tiêu đề cố định');
    assert.ok(finalCell.y + finalCell.height <= scrollBox.y + scrollBox.height + 1, 'cuộn đến được xét nghiệm cuối bảng');
    assert.ok(Math.abs(stickyHeader.x - finalCell.x) <= 1, 'cuộn ngang giữ tiêu đề thẳng cột dữ liệu');
    await page.screenshot({ path: path.join(shots, 'eqa-round-sticky-header.png') });
    await resultsScroll.evaluate((node) => { node.scrollTop = 0; node.scrollLeft = 0; });
    await page.evaluate(() => { document.querySelector('main').scrollTop = 0; });
    await page.screenshot({ path: path.join(shots, 'eqa-round-summary-multi.png') });
    await page.getByRole('button', { name: 'Quay lại', exact: true }).click();
    await canvas.waitFor();
    const separator = page.getByRole('separator', { name: 'Độ rộng danh sách xét nghiệm' });
    await separator.focus();
    await page.keyboard.press('ArrowRight');
    await page.waitForFunction(width => document.querySelector('.eqa-assay-list').getBoundingClientRect().width >= width, initialListWidth + 19);
    const handle = await separator.boundingBox();
    const dragY = Math.max(120, Math.min(page.viewportSize().height - 20, handle.y + 20));
    await page.mouse.move(handle.x + handle.width / 2, dragY);
    await page.mouse.down();
    await page.mouse.move(handle.x + handle.width / 2 + 20, dragY, { steps: 4 });
    await page.mouse.up();
    await page.waitForFunction(width => document.querySelector('.eqa-assay-list').getBoundingClientRect().width >= width, initialListWidth + 38);
    await page.getByRole('button', { name: '% lệch / TEa', exact: true }).click();
    await page.getByRole('group', { name: '% lệch qua các đợt ngoại kiểm' }).waitFor();
    await resultsTable.getByRole('columnheader', { name: 'Lệch (%)' }).waitFor();
    const assayItems = page.locator('.eqa-assay-items');
    const ureAssay = page.locator('.eqa-assay-item', { hasText: 'Ure' });
    await ureAssay.evaluate((node) => node.scrollIntoView({ block: 'center' }));
    const assayScrollBefore = await assayItems.evaluate((node) => node.scrollTop);
    assert.ok(assayScrollBefore > 0, 'danh sách thử nghiệm đã cuộn khỏi đầu');
    await ureAssay.click();
    await page.getByRole('heading', { name: 'Diễn biến Ure', exact: true }).waitFor();
    await canvas.waitFor();
    await page.waitForFunction((top) => document.querySelector('.eqa-assay-items')?.scrollTop === top, assayScrollBefore);
    assert.equal(await assayItems.evaluate((node) => node.scrollTop), assayScrollBefore, 'đổi xét nghiệm không dựng lại và kéo danh sách về đầu');
    assert.ok((await page.locator('.eqa-assay-list').boundingBox()).width >= initialListWidth + 38, 'đổi xét nghiệm giữ độ rộng đã chỉnh');
    await assaySearch.fill('Ure');
    assert.equal(await assayItems.evaluate(node => node.scrollTop), 0);
    await assaySearch.clear();
    await page.waitForFunction(top => document.querySelector('.eqa-assay-items')?.scrollTop === top, assayScrollBefore);
    assert.ok(await ureAssay.evaluate(node => {
      const list = node.parentElement.getBoundingClientRect(), item = node.getBoundingClientRect();
      return item.top >= list.top - 1 && item.bottom <= list.bottom + 1;
    }), 'xóa tìm kiếm vẫn nhìn thấy xét nghiệm đang chọn');
    assert.equal(await page.getByRole('region', { name: 'Kết quả đang chọn' }).count(), 0, 'màn phân tích không lặp lại bảng kết quả đang chọn');
    await openRound.click();
    const highlighted = page.locator('.eqa-results-table tr.is-selected');
    await highlighted.waitFor();
    assert.match(await highlighted.innerText(), /Ure/);
    await drawer.getByRole('heading', { name: /Ure/ }).waitFor();
    await page.keyboard.press('Escape');
    await drawer.waitFor({ state: 'detached' });
    const roundView = await page.evaluate(() => window.qcApi.getEqaRound(new URLSearchParams(location.hash.split('?')[1]).get('id')));
    const denominator = `${roundView.round.ok}/${roundView.round.total} kết quả`;
    await roundSummary.getByText(denominator, { exact: true }).waitFor();
    assert.deepEqual(await roundSummary.locator('.eqa-summary-label').allTextContents(),
      ['Tỷ lệ chấp nhận', 'Cảnh báo', 'Không chấp nhận'], 'thứ tự các ô khớp với thanh tỷ lệ');
    assert.equal(await allRoundResults.getAttribute('aria-pressed'), 'true', 'mặc định hiển thị tất cả xét nghiệm');
    assert.equal((await roundFilters.boundingBox()).height, 32, 'bộ lọc phụ cùng cỡ với Westgard');
    const labels = await roundFilters.getByRole('button').allInnerTexts();
    assert.deepEqual(labels, [
      `Chấp nhận (${roundView.round.ok})`, `Cảnh báo (${roundView.round.warn})`,
      `Không chấp nhận (${roundView.round.rej})`, `Tất cả (${roundView.round.total})`,
    ]);
    const primaryRows = page.locator('.eqa-results-table>tbody>tr');
    for (const [selector, count, label, value] of [
      ['.eqa-summary-count.is-rej', roundView.round.rej, 'Không chấp nhận', 'rej'],
      ['.eqa-summary-count.is-warn', roundView.round.warn, 'Cảnh báo', 'warn'],
      ['.eqa-accept-summary', roundView.round.ok, 'Chấp nhận', 'ok'],
    ]) {
      await roundSummary.locator(selector).click();
      assert.equal(await primaryRows.count(), count, `bấm tổng hợp lọc đúng ${label}`);
      const selected = roundFilters.locator('button[aria-pressed=true]');
      assert.equal(await selected.innerText(), `${label} (${count})`);
      assert.equal(await selected.locator('[data-count-tone]').getAttribute('data-count-tone'), value);
      assert.equal(await allRoundResults.getAttribute('aria-pressed'), 'false');
      assert.deepEqual(await roundFilters.getByRole('button').allInnerTexts(), labels, 'lọc không làm đổi số đếm của các nhóm');
      await roundSummary.getByText(denominator, { exact: true }).waitFor();
    }
    await rejectedResults.click();
    assert.equal(await primaryRows.count(), roundView.round.rej, 'nút Không chấp nhận lọc đúng kết quả');
    assert.equal(await roundSummary.locator('.eqa-summary-count.is-rej').getAttribute('aria-pressed'), 'true');
    await allRoundResults.click();
    assert.equal(await primaryRows.count(), roundView.round.total);
    await page.evaluate(() => { document.querySelector('main').scrollTop = 0; });
    await page.screenshot({ path: path.join(shots, 'eqa-round-summary.png') });
    await roundSummary.screenshot({ path: path.join(shots, 'eqa-round-summary-strip.png') });
    await page.getByRole('button', { name: 'Quay lại', exact: true }).click();
    await page.getByRole('heading', { name: 'Diễn biến Ure', exact: true }).waitFor();
    await page.waitForFunction((top) => document.querySelector('.eqa-assay-items')?.scrollTop === top, assayScrollBefore);
    await page.getByRole('button', { name: 'Quay lại', exact: true }).click();
    await page.locator('.eqa-zmap').waitFor();
    assert.equal(await page.locator('#eqa-scope-program').inputValue(), data.programId);
    assert.equal(await page.locator('#eqa-scope-machine').inputValue(), data.devices[0].id);
    await page.locator('#eqa-scope-machine').selectOption(data.devices[1].id);
    await page.getByRole('button', { name: 'Glucose · ĐỢT 09: chưa có kết quả', exact: true }).click();
    await inspector.getByText('Chưa ghi nhận kết quả ở ô này', { exact: true }).waitFor();
    assert.equal(await inspector.locator('.eqa-result-score').count(), 0);
    await page.locator('#eqa-scope-program').selectOption(data.otherProgramId);
    await page.locator('#eqa-scope-program').selectOption(data.programId);
    await page.locator('#eqa-scope-machine').selectOption(data.devices[0].id);
    await page.getByRole('button', { name: 'Glucose', exact: true }).click();
    await canvas.waitFor();
    // Một lần đọc thất bại phải hiện lỗi và thử lại được ngay trong trang.
    await app.evaluate(({ ipcMain }) => {
      const handlers = ipcMain._invokeHandlers;
      const original = handlers.get('eqa:getInstrumentGrid');
      handlers.set('eqa:getInstrumentGrid', (...args) => {
        handlers.set('eqa:getInstrumentGrid', original);
        throw new Error('Lỗi đọc thử nghiệm ngoại kiểm');
      });
    });
    await setDetailScope(page, { programId: data.otherProgramId });
    await page.getByText('Không tải được danh sách', { exact: true }).waitFor();
    await page.getByRole('button', { name: 'Thử lại', exact: true }).click();
    await page.locator('.eqa-assay-item').first().waitFor();
    await page.waitForFunction(() => document.querySelector('.eqa-table tr.is-selected>td:nth-child(4)')?.textContent === '-0.60');
    await page.getByText('Chưa đủ đợt đánh giá xu hướng · 1/6', { exact: true }).waitFor();
    assert.ok((await canvas.boundingBox()).height <= 221, 'một đợt dùng biểu đồ thấp, không tạo diện tích trống lớn');
    await page.screenshot({ path: path.join(shots, 'eqa-analysis-single-round.png'), fullPage: true });
    await setDetailScope(page, { programId: data.programId });
    await page.waitForFunction(() => document.querySelector('.eqa-assay-item[aria-pressed=true] .eqa-assay-z')?.textContent === '+3.40');
    for (const [width, height] of [[1366, 768], [1280, 720], [1024, 660], [1000, 900], [800, 900]]) {
      await page.setViewportSize({ width, height });
      // Chuyển động của bố cục có thể còn đổi chiều rộng sau hai frame dù
      // bitmap vừa khớp canvas. Đợi khung đứng yên và vẽ đúng trong ba frame
      // liên tiếp, vẫn giữ nguyên các phép kiểm độ phân giải bên dưới.
      const resizeState = await page.evaluateHandle(() => ({ width: null, height: null, frames: 0 }));
      try {
        await page.waitForFunction((state) => {
          const node = document.querySelector('[data-eqa-chart] canvas');
          if (!node) return false;
          const box = node.getBoundingClientRect();
          const drawn = Math.abs(node.width - node.clientWidth * devicePixelRatio) <= 2 &&
            Math.abs(node.height - node.clientHeight * devicePixelRatio) <= 2;
          state.frames = drawn && state.width === box.width && state.height === box.height ? state.frames + 1 : 0;
          state.width = box.width; state.height = box.height;
          return state.frames >= 3;
        }, resizeState, { polling: 'raf' });
      } finally { await resizeState.dispose(); }
      await checkResultsLayout(resultsTable);
      assert.ok(await canvas.evaluate(node => {
        const box = node.getBoundingClientRect();
        const panel = node.closest('.panel').getBoundingClientRect();
        return box.top >= panel.top && box.bottom <= panel.bottom;
      }), 'biểu đồ nằm trọn trong khung khi đổi kích thước cửa sổ');
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, `không cuộn ngang toàn trang ở ${width}px`);
      if (width === 800) {
        await page.getByRole('combobox', { name: 'Chọn xét nghiệm', exact: true }).waitFor();
        assert.equal(await assayList.locator('.eqa-assay-spark').count(), assayCount);
        assert.ok(await assayItems.evaluate(el => el.scrollWidth > el.clientWidth && el.scrollHeight === el.clientHeight),
          'cửa sổ hẹp dùng dải xét nghiệm cuộn ngang');
      } else {
        await checkPanelSpacing(page, ['.eqa-assay-search']);
      }
      assert.equal(await canvas.evaluate((node) => Math.abs(node.width - node.clientWidth * devicePixelRatio) <= 2), true, `canvas vẽ lại đúng độ phân giải ở ${width}px`);
      const labels = await canvas.evaluate((node) => node.__eqaAxisLabels);
      assert.ok(labels.length > 1, 'có nhãn đợt trên trục X');
      assert.ok(labels.every(({ text }) => /^\d+\/202[56]$/.test(text)), `nhãn chỉ giữ số đợt/mẫu và năm tại ${width}px`);
      for (let i = 1; i < labels.length; i++) {
        assert.ok(labels[i].x - labels[i].width / 2 - (labels[i - 1].x + labels[i - 1].width / 2) >= 10, `nhãn không chồng nhau tại ${width}px`);
      }
      await page.screenshot({ path: path.join(shots, `eqa-analysis-${width}.png`), fullPage: true });
    }
    await page.getByRole('img', { name: new RegExp(`${shown.length} kết quả`) }).waitFor();
    await resultsFilter.selectOption('rej');
    await setDetailScope(page, { year: 2025 });
    await page.waitForFunction(() => document.querySelectorAll('.eqa-assay-item[aria-pressed=true] circle').length === 2);
    assert.equal(await resultsFilter.inputValue(), 'all', 'đổi năm theo phạm vi mới đặt lại bộ lọc');
    assert.equal(await resultsTable.locator('tbody>tr').count(), 4, 'chỉ hiển thị 2 đợt của năm 2025');
    assert.doesNotMatch(await resultsTable.innerText(), /2026/);
    await page.getByRole('img', { name: /4 kết quả/ }).waitFor();
    const basis = page.locator('summary', { hasText: 'Căn cứ đánh giá' });
    const right = await page.locator('.eqa-series-caption').evaluate(node => node.getBoundingClientRect().right);
    const basisRight = () => basis.evaluate(node => node.getBoundingClientRect().right);
    assert.ok(Math.abs(await basisRight() - right) <= 1, 'căn cứ ở mép phải của chú giải');
    await basis.click();
    await page.getByText(/Đang xem năm 2025\. Tín hiệu chuỗi tính trên toàn bộ 11 đợt/).waitFor();
    assert.ok(Math.abs(await basisRight() - right) <= 1, 'căn cứ giữ lề phải khi mở');
    await checkResultsLayout(resultsTable);
    // Kiểm tra lại năm hiện tại mà không thay đổi chương trình và máy.
    await setDetailScope(page, { year: 2026 });
    await page.getByText(/Đang xem năm 2026/).waitFor();
    await page.evaluate(() => { location.hash = '#/eqa?year=2026'; });
    await page.getByRole('button', { name: 'Lịch', exact: true }).click();
    await page.locator('.eqa-schedule-view').waitFor();
    const yearToolbarHeights = await page.evaluate(() => ({
      view: document.querySelector('.eqa-schedule-view')?.getBoundingClientRect().height,
      selects: [...document.querySelectorAll('.eqa-schedule-controls .eqa-schedule-select')].map((node) => node.getBoundingClientRect().height),
    }));
    assert.equal(yearToolbarHeights.view, 36, 'bộ chuyển cách xem dùng chiều cao control chuẩn');
    assert.deepEqual(yearToolbarHeights.selects, [36, 36, 36], 'ba ô tháng, năm, loại mẫu cao bằng bộ chuyển cách xem');
    await showEqaCalendarMonth(page, '2026-09-15');
    await page.getByRole('button', { name: new RegExp('^15/09/2026: 1 việc') }).click();
    await page.getByRole('heading', { name: /Công việc ngày 15\/09\/2026/ }).waitFor();
    await page.getByRole('region', { name: 'Công việc ngày được chọn', exact: true }).getByRole('button', { name: 'Mở đợt báo cáo', exact: true }).click();
    await page.getByRole('heading', { name: /Sinh hóa · ĐỢT 09/ }).waitFor();
    assert.deepEqual(errors, []);
    console.log(`Ảnh kiểm tra ngoại kiểm: ${shots}`);
  } finally { await app.close(); }
});
