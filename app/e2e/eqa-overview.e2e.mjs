// Tổng quan theo dữ liệu giống báo cáo RIQAS: tỷ lệ, bộ lọc và điểm đang chọn.
import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';
import { checkColors, checkRoles, checkRowColors } from './ui-roles.mjs';
import { mkdirSync } from 'node:fs';
import { bootstrapAndLogin, launchApp, openPage, resizeAndWaitForLayout } from './helpers.mjs';

async function failNextRead(app, channel) {
  await app.evaluate(({ ipcMain }, channel) => {
    const handlers = ipcMain._invokeHandlers;
    const original = handlers.get(channel);
    if (!original) throw new Error(`Không tìm thấy handler ${channel}`);
    handlers.set(channel, () => {
      handlers.set(channel, original);
      throw new Error('Lỗi đọc ngoại kiểm để kiểm tra khôi phục');
    });
  }, channel);
}

async function openOverview(page, { missing = false } = {}) {
  await bootstrapAndLogin(page);
  await page.evaluate(async missing => {
    const api = window.qcApi;
    const must = (result) => { if (!result.ok) throw new Error(JSON.stringify(result.error)); return result.data; };
    const machine = must(await api.saveInstrument({ data: { name: 'EasyLyte Plus' } }));
    const assays = [
      { code: 'Cl', name: 'Chloride (Cl)', z: [0.56, -0.81, 0.36, 1.21, 2.34, 0.62, -0.38, 0.3, 0.1, 0.4] },
      { code: 'K', name: 'Potassium (K)', z: [-0.64, 0.38, -0.26, 0.92, -0.44, 0.33, 0, 2.42, 0.1, 0.5] },
      { code: 'Na', name: 'Sodium (Na)', z: [0.4, -0.37, 0.71, -0.57, 0.23, -1.14, -0.31, 2.4, -3.12, -3.45] },
    ];
    const mappings = [];
    for (const assay of assays) {
      const saved = must(await api.saveTest({ data: { name: assay.name, instrumentId: machine.id, unit: 'mmol/L' } }));
      mappings.push({ code: assay.code, instrument: machine.name, testId: saved.id });
    }
    for (const [year, count] of [[2025, 6], [2026, 10]]) {
      for (let n = 1; n <= count; n++) {
        const rows = missing && n === 3 ? assays.filter(a => a.code !== 'Na') : assays;
        must(await api.importEqaRound({ data: {
          round: { program: 'MONTHLY CLINICAL CHEMISTRY', provider: 'Trung tâm ngoại kiểm', programCode: 'MC', unitCode: 'E2E', year,
            round: `CYCLE ${year === 2026 ? 23 : 22} SAMPLE ${n}`, reportCode: `${year}-${n}`, reportDate: `${year}-${String(n).padStart(2, '0')}-20`, assignedLevel: '' },
          rows: rows.map((assay) => { const z = year === 2025 ? 0.2 : assay.z[n - 1]; return { ref: assay.code, code: assay.code, instrument: machine.name, sample: '', unit: 'mmol/L',
            result: Number((100 + z * 2).toFixed(4)), assigned: 100, sigmaP: 2, zProvider: z, method: 'Điện cực chọn lọc ion', peerGroup: machine.name, peer: {} }; }),
          mappings, source: 'pdf', sourceName: `RIQAS_${year}_${n}.pdf`,
        } }));
      }
    }
  }, missing);
  await page.setViewportSize({ width: 1630, height: 1000 });
  await openPage(page, 'Phân tích ngoại kiểm');
}

test('ngoại kiểm: ô chưa có kết quả chỉ dùng màu vô hiệu hóa khi bị khóa', async () => {
  const { app, page, errors } = await launchApp();
  try {
    await openOverview(page, { missing: true });
    const empty = '.eqa-zcell.is-empty .eqa-cell-button';
    await page.locator(empty + ':enabled').first().waitFor();
    await checkColors(page, empty + ':enabled', { color: '--text-tertiary' });
    await page.getByRole('button', { name: 'Phân tích chuyên sâu', exact: true }).click();
    await page.locator(empty + ':disabled').first().waitFor();
    await checkColors(page, empty + ':disabled', { color: '--text-disabled' });
    assert.deepEqual(errors, []);
  } finally { await app.close(); }
});

test('ngoại kiểm: tổng quan gọn, lọc đúng xét nghiệm và chi tiết khớp ô đã chọn', { timeout: 120_000 }, async () => {
  const { app, page, errors, userDataDir } = await launchApp();
  const shots = process.env.QCLAB_EQA_SCREENSHOT_DIR || userDataDir;
  mkdirSync(shots, { recursive: true });
  try {
    await openOverview(page);
    const map = page.getByRole('region', { name: 'Bảng tổng hợp z-score', exact: true });
    const summary = page.locator('.eqa-overview-summary');
    await summary.getByText('83.3%', { exact: true }).waitFor();
    await summary.getByText('25/30 kết quả', { exact: true }).waitFor();
    const toolbar = page.locator('.eqa-scope-controls');
    const work = page.getByRole('region', { name: 'Công việc ngoại kiểm' });
    await work.getByRole('button', { name: 'Đợt chưa xem xét 10', exact: true }).waitFor();
    await checkColors(page, '.eqa-work-bar [aria-label^="Hồ sơ đang xử lý"]:disabled', { 'border-left-color': '--surface-border' });
    await checkColors(page, '.eqa-work-bar [aria-label^="Đợt chưa xem xét"]:enabled', { 'border-left-color': '--warning-accent' });
    await work.screenshot({ path: path.join(shots, 'eqa-work-cards.png') });
    const importButton = toolbar.getByRole('button', { name: 'Nhập báo cáo PDF', exact: true });
    assert.deepEqual(await summary.locator('.eqa-summary-count>b').allTextContents(), ['25', '3', '2']);
    async function checkOverviewHead() {
      const left = await summary.boundingBox(), right = await work.boundingBox();
      const head = await page.locator('.eqa-overview-head').boundingBox();
      const bar = await toolbar.boundingBox();
      assert.ok(Math.abs(bar.width - head.width) <= 1 && bar.y + bar.height < left.y, 'bộ lọc chiếm trọn hàng đầu');
      const year = await toolbar.locator('#eqa-scope-year').boundingBox();
      const program = await toolbar.locator('#eqa-scope-program').boundingBox();
      const machine = await toolbar.locator('#eqa-scope-machine').boundingBox();
      const importBox = await importButton.boundingBox();
      const bottomGap = await toolbar.evaluate(el => {
        const style = getComputedStyle(el);
        return parseFloat(style.getPropertyValue('--panel-content-gap')) + parseFloat(style.borderBottomWidth);
      });
      assert.ok(Math.abs(bar.y + bar.height - importBox.y - importBox.height - bottomGap) <= 1, 'nút nhập PDF cách viền dưới theo khoảng cách nội dung của bảng');
      assert.ok(year.x < program.x && program.x < machine.x && machine.x < importBox.x);
      for (const field of [year, program, machine]) {
        assert.ok(Math.abs(field.y + field.height - importBox.y - importBox.height) <= 1, 'năm, chương trình, máy và nút nhập PDF cùng hàng');
      }
      assert.ok(machine.width <= 240, `ô máy không giãn quá rộng (${machine.width}px)`);
      if (head.width > 900) {
        assert.ok(left.x + left.width < right.x && Math.abs(left.y - right.y) <= 1);
        assert.ok(Math.abs(left.height - right.height) <= 1, 'hai khối ngang nhau về chiều cao');
        assert.ok(Math.abs(left.width / (left.width + right.width) - 0.45) < 0.01, 'tỷ lệ hai khối là 45/55');
      } else {
        assert.ok(left.y + left.height < right.y && Math.abs(left.width - right.width) <= 1, 'thiếu chỗ thì xếp dọc');
      }
      const cards = await work.getByRole('button').evaluateAll(nodes => nodes.map(node => node.getBoundingClientRect()));
      assert.equal(cards.length, 4);
      assert.equal(new Set(cards.map(card => card.y)).size, 2);
      assert.equal(new Set(cards.map(card => card.x)).size, 2);
    }
    await checkOverviewHead();
    await page.locator('.eqa-overview-head').screenshot({ path: path.join(shots, 'eqa-overview-head.png') });
    const ok = summary.locator('.eqa-summary-count.is-ok');
    await ok.hover();
    await checkColors(page, '.eqa-summary-count.is-ok:hover', { 'background-color': '--filter-hover-bg' });
    assert.equal(await ok.evaluate(el => getComputedStyle(el).boxShadow), 'none');
    await ok.click();
    assert.equal(await map.getByRole('combobox').inputValue(), 'ok');
    await page.mouse.move(0, 0);
    assert.equal(await ok.getAttribute('aria-pressed'), 'true');
    await checkColors(page, '.eqa-summary-count.is-ok[aria-pressed=true]', { 'background-color': '--filter-selected-bg' });
    const rate = summary.locator('.eqa-accept-summary');
    await checkColors(page, '.eqa-overview-head .eqa-accept-summary', { 'background-color': '--surface' });
    const checkNoRing = async () => {
      assert.equal(await summary.locator('button').evaluateAll(nodes => nodes.every(node => {
        const style = getComputedStyle(node);
        return style.boxShadow === 'none' && style.outlineStyle === 'none';
      })), true, 'bấm chuột chỉ đổi nền ô lọc, không thêm viền');
    };
    await checkNoRing();
    await page.keyboard.press('Shift+Tab');
    assert.ok(await rate.evaluate(el => el.matches(':focus-visible') && getComputedStyle(el).outlineStyle === 'solid'));
    await page.keyboard.press('Tab');
    assert.ok(await ok.evaluate(el => el.matches(':focus-visible') && getComputedStyle(el).outlineStyle === 'solid'));
    await ok.click();
    assert.equal(await map.getByRole('combobox').inputValue(), 'all');
    await rate.click();
    assert.equal(await map.getByRole('combobox').inputValue(), 'ok');
    await checkColors(page, '.eqa-overview-head .eqa-accept-summary:hover', { 'background-color': '--surface' });
    await checkColors(page, '.eqa-summary-count.is-ok', { 'background-color': '--filter-selected-bg' });
    await checkNoRing();
    await ok.click();
    assert.equal(await map.getByRole('combobox').inputValue(), 'all');
    assert.equal(await page.getByRole('region', { name: 'Kết quả đang chọn' }).count(), 0, 'chưa chọn điểm thì dành toàn bộ chiều rộng cho bản đồ');
    assert.equal(await page.getByRole('region', { name: 'Kết quả cần xem xét' }).count(), 0, 'không lặp lại danh sách kết quả phía trên bản đồ');
    assert.equal(await page.locator('.eqa-chain-cue').count(), 0, 'không còn dải vàng phía trên bản đồ');
    assert.equal(await map.locator('tbody tr').count(), 3);
    await map.getByRole('columnheader', { name: '1/2026', exact: true }).waitFor();
    await map.getByRole('columnheader', { name: '10/2026', exact: true }).waitFor();
    const advanced = map.getByRole('button', { name: 'Phân tích chuyên sâu', exact: true });
    const filterBox = await map.getByRole('combobox').boundingBox();
    const advancedBox = await advanced.boundingBox();
    assert.ok(advancedBox.x > filterBox.x + filterBox.width && Math.abs(advancedBox.y - filterBox.y) < 1, 'nút phân tích nằm bên phải bộ lọc');
    assert.equal(await advanced.evaluate(el => getComputedStyle(el).backgroundColor), await importButton.evaluate(el => getComputedStyle(el).backgroundColor));
    await map.locator('.panel-head').screenshot({ path: path.join(shots, 'eqa-zmap-header.png') });
    assert.equal(await map.locator('.eqa-row-trend').count(), 3);
    assert.equal(await map.locator('.eqa-zmap-wrap').evaluate((node) => node.scrollWidth <= node.clientWidth + 1), true, '10 đợt một mẫu không phải cuộn ngang ở cửa sổ rộng');
    await page.screenshot({ path: path.join(shots, 'eqa-overview-wide.png') });

    const originalFrame = await map.boundingBox();
    const beforeAnalysis = await page.locator('main').evaluate(el => el.scrollTop);
    await advanced.click();
    const drawer = page.getByRole('dialog', { name: /Phân tích chuyên sâu/ });
    const checkHeading = role => checkColors(page, '.eqa-analysis-heading h2', {
      'font-size': '--title-' + role, 'font-weight': '--title-' + role + '-weight',
    });
    const analysisBody = drawer.getByRole('region', { name: 'Nội dung phân tích' });
    const assay = drawer.getByRole('combobox', { name: 'Xét nghiệm và máy' });
    await drawer.locator('[data-eqa-chart=pct] canvas').first().waitFor();
    await drawer.getByRole('button', { name: 'Phóng to' }).waitFor();
    await page.waitForFunction(() => Math.abs(document.querySelector('.eqa-analysis-drawer').getBoundingClientRect().right - innerWidth) < 1);
    await checkRoles(page, 'eqaAnalysis');
    await checkRoles(page, 'eqaDetails');
    await checkHeading('panel');
    assert.deepEqual(await map.boundingBox(), originalFrame, 'mở ngăn trượt không dịch chuyển hoặc co bảng z');
    assert.equal(await drawer.locator('.eqa-zmap').count(), 0);
    await map.getByRole('button', { name: 'Potassium (K)', exact: true }).click();
    assert.match(await assay.inputValue(), /Potassium/);
    await checkRowColors(page, '.eqa-zmap tbody .eqa-zmap-test:has([aria-current=true])', '--table-row-selected-bg');
    await map.getByRole('button', { name: /Sodium .*SAMPLE 1: z/ }).click();
    assert.match(await assay.inputValue(), /Sodium/);
    await drawer.locator('.eqa-series-caption').getByText(/SAMPLE 1 ·/).waitFor();
    await map.getByRole('button', { name: 'Sodium (Na)', exact: true }).click();
    await drawer.getByRole('button', { name: 'Mẫu trước' }).click();
    await drawer.locator('.eqa-series-caption').getByText(/SAMPLE 9/).waitFor();
    assert.equal(await drawer.locator('.eqa-chart-legend li').count(), 1);
    assert.equal(await drawer.locator('.eqa-chart-legend li').innerText(), 'Chưa có đối chiếu TEa');
    assert.match(await drawer.locator('.eqa-analysis-point').innerText(), /TEa nội bộ\s*Chưa khai/);
    const frame = await drawer.boundingBox();
    assert.ok(frame.width >= 1630 * 0.6 && frame.width <= 1630 * 0.65 && Math.abs(frame.x + frame.width - 1630) < 1);
    await page.screenshot({ path: path.join(shots, 'eqa-advanced-overlay.png') });
    await assay.click();
    const choices = drawer.getByRole('listbox');
    assert.equal(await choices.getByRole('option').count(), 3);
    await page.screenshot({ path: path.join(shots, 'eqa-advanced-search.png') });
    await assay.fill('xyz999');
    await choices.getByText('Không tìm thấy xét nghiệm phù hợp').waitFor();
    await assay.press('Escape');
    assert.match(await assay.inputValue(), /Sodium/);
    assert.equal(await choices.count(), 0);
    await drawer.getByRole('button', { name: 'Xoá nội dung tìm kiếm xét nghiệm' }).click();
    assert.equal(await assay.inputValue(), '');
    await assay.press('Escape');
    assert.match(await assay.inputValue(), /Sodium/);
    await drawer.getByRole('button', { name: 'Mẫu trước' }).click();
    assert.equal(await map.locator('.eqa-cell-button[aria-pressed=true]').innerText(), '2.40');
    await drawer.getByRole('button', { name: 'Mẫu sau' }).click();
    assert.equal(await map.locator('.eqa-cell-button[aria-pressed=true]').innerText(), '-3.12');
    const top = await assay.boundingBox();
    await drawer.getByRole('button', { name: 'Trước và sau', exact: true }).click();
    assert.ok(await analysisBody.evaluate(el => el.scrollTop > 0));
    assert.equal(await drawer.getByRole('button', { name: 'Trước và sau', exact: true }).getAttribute('aria-current'), 'location');
    assert.equal((await assay.boundingBox()).y, top.y);
    await drawer.getByRole('button', { name: 'Diễn biến', exact: true }).click();
    await drawer.getByRole('button', { name: 'Phóng to' }).click();
    await page.waitForFunction(() => document.querySelector('.eqa-analysis-drawer').offsetWidth === innerWidth);
    await page.screenshot({ path: path.join(shots, 'eqa-advanced-full.png') });
    await checkRoles(page, 'eqaAnalysis');
    await checkHeading('expanded');
    await drawer.getByRole('button', { name: 'Thu nhỏ' }).click();
    await page.setViewportSize({ width: 800, height: 800 });
    await page.waitForFunction(() => document.querySelector('.eqa-analysis-drawer').offsetWidth === innerWidth);
    await checkHeading('panel');
    assert.equal(await analysisBody.evaluate(el => el.scrollWidth <= el.clientWidth + 1), true);
    await page.screenshot({ path: path.join(shots, 'eqa-advanced-small.png') });
    await page.setViewportSize({ width: 1630, height: 1000 });
    await drawer.getByRole('button', { name: 'Phóng to' }).waitFor();
    await page.keyboard.press('Escape');
    await drawer.waitFor({ state: 'detached' });
    assert.equal(await map.getByRole('combobox').inputValue(), 'all');
    assert.equal(await page.locator('main').evaluate(el => el.scrollTop), beforeAnalysis);
    assert.ok(await advanced.evaluate(el => document.activeElement === el));
    await summary.locator('.eqa-summary-count.is-rej').click();
    await checkColors(page, '.eqa-summary-count.is-rej[aria-pressed=true]', { 'background-color': '--danger-surface' });
    await checkNoRing();
    assert.equal(await map.getByRole('combobox').inputValue(), 'rej');
    assert.equal(await map.locator('tbody tr').count(), 1);
    assert.equal(await map.locator('tbody .eqa-cell-button').count(), 10, 'lọc xét nghiệm vẫn giữ các đợt đạt để đối chiếu');
    await advanced.click();
    await drawer.locator('[data-eqa-chart=pct] canvas').first().waitFor();
    assert.match(await assay.inputValue(), /Sodium/);
    await drawer.getByRole('button', { name: 'Đóng', exact: true }).click();
    assert.equal(await map.getByRole('combobox').inputValue(), 'rej');
    assert.equal(await summary.getByText('25/30 kết quả', { exact: true }).count(), 1, 'lọc không làm đổi mẫu số của tổng hợp');
    await summary.locator('.eqa-summary-count.is-warn').click();
    await checkColors(page, '.eqa-summary-count.is-warn[aria-pressed=true]', { 'background-color': '--warning-surface' });
    await checkNoRing();
    assert.equal(await map.locator('tbody tr').count(), 3);
    await map.getByRole('combobox').selectOption('all');
    const lastScore = map.getByRole('button', { name: 'Sodium (Na) · CYCLE 23 SAMPLE 10: z = -3.45 · Không chấp nhận', exact: true });
    const beforeOpen = await lastScore.boundingBox();
    await lastScore.click();
    const inspector = page.getByRole('region', { name: 'Kết quả đang chọn' });
    await inspector.locator('.eqa-result-score>b', { hasText: '-3.45' }).waitFor();
    assert.equal(await map.getByRole('combobox').inputValue(), 'all');
    assert.equal(await map.locator('.eqa-cell-button[aria-pressed=true]').count(), 1);
    assert.equal(await map.locator('.eqa-cell-button[aria-pressed=true]').innerText(), '-3.45');
    await inspector.getByRole('heading', { name: 'Sodium (Na)', exact: true }).waitFor();
    const mapFrame = await map.locator('.eqa-zmap-wrap').boundingBox();
    const assayLabel = await map.getByRole('button', { name: 'Chloride (Cl)', exact: true }).boundingBox();
    const afterOpen = await lastScore.boundingBox();
    assert.ok(Math.abs(beforeOpen.width - afterOpen.width) < 1, 'mở chi tiết không thu hẹp cột điểm');
    assert.ok(assayLabel.x >= mapFrame.x && assayLabel.x + assayLabel.width <= afterOpen.x, 'cột tên xét nghiệm vẫn thấy được khi cuộn đến ô cuối');
    assert.ok(afterOpen.x + afterOpen.width <= mapFrame.x + mapFrame.width + 1, 'điểm cuối không bị ngăn chi tiết che mất');
    await page.screenshot({ path: path.join(shots, 'eqa-overview-selected.png') });
    await inspector.getByRole('button', { name: 'Đóng chi tiết kết quả' }).click();
    await inspector.waitFor({ state: 'detached' });
    assert.equal(await map.locator('[aria-pressed=true]').count(), 0);

    await summary.locator('.eqa-summary-count.is-rej').click();
    await page.locator('#eqa-scope-year').selectOption('2025');
    await summary.getByText('18/18 kết quả', { exact: true }).waitFor();
    assert.equal(await map.getByRole('combobox').inputValue(), 'all', 'đổi sang phạm vi khác đặt lại bộ lọc');
    await page.locator('#eqa-scope-year').selectOption('2026');
    await summary.getByText('25/30 kết quả', { exact: true }).waitFor();
    assert.equal(await map.getByRole('combobox').inputValue(), 'all', 'quay về phạm vi cũ không khôi phục bộ lọc đã bỏ');

    await page.locator('#eqa-scope-year').selectOption('2025');
    await summary.getByText('100.0%', { exact: true }).waitFor();
    await summary.getByText('18/18 kết quả', { exact: true }).waitFor();
    assert.equal(await page.getByRole('heading', { name: /^Ngoài phạm vi đang xem/ }).count(), 0, 'không hiển thị bảng tín hiệu ngoài phạm vi');
    assert.equal(await page.locator('.eqa-action-alert').count(), 0, 'tín hiệu ở năm khác không tạo thông báo phía trên tổng quan');
    assert.equal(await page.getByRole('region', { name: 'Kết quả cần xem xét' }).count(), 0);
    const chainBadge = map.locator('.eqa-zmap-heading').getByRole('button', { name: '3 xét nghiệm cần xem xét chuỗi', exact: true });
    await chainBadge.waitFor();
    const attention = page.getByRole('region', { name: 'Xét nghiệm cần chú ý' });
    assert.equal(await attention.locator('tbody tr').count(), 3);
    assert.doesNotMatch(await attention.innerText(), /2026/, 'xem năm 2025 không lẫn tín hiệu năm 2026');
    await chainBadge.focus();
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => {
      const top = document.querySelector('.eqa-attention-panel').getBoundingClientRect().top;
      return top >= document.querySelector('.head').getBoundingClientRect().bottom && top < innerHeight - 80;
    });
    assert.equal(await summary.locator('.eqa-summary-count.is-rej>b').innerText(), '0', 'tỷ lệ 100% vẫn phải hiện tín hiệu chuỗi, không gộp thành kết quả không chấp nhận');
    const historical = attention.locator('tbody tr').first();
    const roundName = await historical.locator('td').nth(1).innerText();
    await historical.getByRole('button', { name: 'Phân tích' }).click();
    const selectedPoint = page.locator('.eqa-results-scroll tr.is-selected button[aria-pressed="true"]');
    await selectedPoint.waitFor();
    assert.equal(await selectedPoint.innerText(), roundName, 'mở đúng đợt có tín hiệu trong năm 2025, dù đã có kết quả năm 2026');
    await page.getByRole('button', { name: 'Quay lại', exact: true }).click();
    await chainBadge.waitFor();
    await summary.locator('.eqa-summary-count.is-rej').click();
    await map.getByText('Không có xét nghiệm phù hợp bộ lọc', { exact: true }).waitFor();
    assert.ok(await advanced.isDisabled(), 'không mở phân tích cho xét nghiệm ngoài bộ lọc');
    await map.getByRole('button', { name: 'Hiện tất cả' }).click();
    await page.locator('#eqa-scope-year').selectOption('2026');
    await summary.getByText('83.3%', { exact: true }).waitFor();
    assert.equal(await map.getByRole('combobox').inputValue(), 'all', 'đổi phạm vi đặt lại bộ lọc');
    for (const width of [1920, 1366, 1000, 800]) {
      await resizeAndWaitForLayout(page, width, 1000);
      await page.evaluate(() => { document.querySelector('main').scrollTop = 0; });
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `không cuộn ngang trang tại ${width}px`);
      const overflow = await page.locator('.eqa-overview-head, .eqa-overview-head>*, .eqa-overview-summary, .eqa-zmap-panel>.panel-head').evaluateAll((nodes) => nodes.filter((node) => node.scrollWidth > node.clientWidth + 1).map((node) => node.className));
      assert.deepEqual(overflow, [], `khối tổng hợp không tràn tại ${width}px`);
      await checkOverviewHead();
      const cards = await work.getByRole('button').evaluateAll(nodes => nodes.map(node => ({
        fits: node.scrollWidth <= node.clientWidth + 1 && node.querySelector('small').clientHeight > 0
          && node.querySelector('b').getBoundingClientRect().left > node.querySelector('span').getBoundingClientRect().right,
      })));
      assert.ok(cards.every(card => card.fits), `thẻ công việc đủ hai dòng và số nằm bên phải tại ${width}px`);
      await page.screenshot({ path: path.join(shots, `eqa-overview-${width}.png`) });
    }
    await page.setViewportSize({ width: 1630, height: 1000 });
    await failNextRead(app, 'eqa:getInstrumentGrid');
    await page.locator('#eqa-scope-year').selectOption('2025');
    await map.getByText('Không tải được bảng tổng hợp z-score', { exact: true }).waitFor();
    await summary.getByText('Không tải được số liệu', { exact: true }).waitFor();
    assert.equal(await summary.locator('.eqa-accept-bar i').count(), 0, 'lỗi tải không giữ thanh tỷ lệ như số liệu đã xác nhận');
    assert.equal(await inspector.count(), 0);
    await map.getByRole('button', { name: 'Thử lại', exact: true }).click();
    await summary.getByText('18/18 kết quả', { exact: true }).waitFor();

    await failNextRead(app, 'eqa:listAttention');
    await page.locator('#eqa-scope-year').selectOption('2026');
    await attention.getByText('Không tải được tín hiệu chuỗi', { exact: true }).waitFor();
    assert.equal(await attention.getByText('Không có tín hiệu ở đợt mới nhất của phạm vi này', { exact: true }).count(), 0, 'lỗi tải không được coi là không có tín hiệu');
    await attention.getByRole('button', { name: 'Thử lại', exact: true }).click();
    await attention.locator('tbody tr').waitFor({ state: 'visible' });

    await failNextRead(app, 'eqa:listRounds');
    await page.reload();
    await map.getByText('Không tải được ngoại kiểm', { exact: true }).waitFor();
    const reports = page.getByRole('region', { name: 'Danh sách đợt ngoại kiểm' });
    await reports.getByText('Không tải được danh sách đợt', { exact: true }).waitFor();
    assert.equal(await reports.getByText('Chưa có đợt ngoại kiểm nào', { exact: true }).count(), 0, 'không báo rỗng khi danh sách bị lỗi');
    await failNextRead(app, 'eqa:getRoundSummary');
    await reports.getByRole('button', { name: 'Thử lại', exact: true }).click();
    await summary.getByText('25/30 kết quả', { exact: true }).waitFor();
    assert.equal(await reports.locator('tr.eqa-round-summary').count(), 10);
    const firstRound = reports.locator('tr.eqa-round-summary').first();
    await firstRound.getByRole('button', { name: 'Thử lại' }).waitFor();
    assert.match(await firstRound.innerText(), /Chưa tải được/);
    assert.doesNotMatch(await firstRound.innerText(), /Chưa ký/);
    await firstRound.getByRole('button', { name: 'Thử lại' }).click();
    await firstRound.getByRole('button', { name: /Phiếu tổng hợp.*Chưa ký/ }).waitFor();
    const tabs = page.getByRole('group', { name: 'Chế độ xem ngoại kiểm' });
    await work.getByRole('button', { name: 'Đợt chưa xem xét 10', exact: true }).click();
    const newestFirst = Array.from({ length: 10 }, (_, i) => `CYCLE 23 SAMPLE ${10 - i} / 2026`);
    assert.deepEqual(await page.locator('#eqa-report-round option').allTextContents(), ['Xem xét hệ thống cả năm', ...newestFirst]);
    assert.equal(await page.locator('#eqa-report-round option:checked').textContent(), 'CYCLE 23 SAMPLE 1 / 2026',
      'lối tắt Đợt chưa xem xét vẫn mở đợt chờ lâu nhất');
    await tabs.getByRole('button', { name: 'Tổng quan' }).click();
    await work.getByRole('button', { name: /Cần lập hồ sơ/ }).click();
    await page.locator('.eqa-corrective-list').waitFor();
    assert.deepEqual(await page.locator('#eqa-fix-round option').allTextContents(), ['Tất cả đợt', ...newestFirst]);
    assert.equal(await page.getByLabel('Trạng thái khắc phục').inputValue(), 'required');
    await failNextRead(app, 'eqa:listRounds');
    await page.reload();
    await page.getByText('Không tải được danh sách khắc phục', { exact: true }).waitFor();
    assert.equal(await page.locator('.eqa-corrective-list').count(), 0, 'không hiện bảng và số đếm khi chưa đọc được phạm vi');
    await page.getByRole('button', { name: 'Thử lại', exact: true }).click();
    await page.locator('.eqa-corrective-list tbody tr').first().waitFor();
    await page.locator('#eqa-fix-machine').selectOption({ index: 1 });
    await tabs.getByRole('button', { name: 'Báo cáo' }).click();
    await page.locator('#eqa-report-round').selectOption('');
    await tabs.getByRole('button', { name: 'Tổng quan' }).click();
    await map.locator('.eqa-cell-button').first().click();
    await tabs.getByRole('button', { name: 'Báo cáo' }).click();
    assert.equal(await page.locator('#eqa-report-round').inputValue(), '', 'chọn ô z không làm mất phạm vi cả năm');
    await page.locator('#eqa-report-year').selectOption('2025');
    await tabs.getByRole('button', { name: 'Khắc phục' }).click();
    assert.equal(await page.locator('#eqa-fix-machine').inputValue(), '', 'đổi năm từ Báo cáo đặt lại bộ lọc máy của Khắc phục');
    assert.deepEqual(errors, []);
    console.log(`Ảnh tổng quan ngoại kiểm: ${shots}`);
  } finally { await app.close(); }
});

test('ngoại kiểm: tổng quan chưa có dữ liệu hiển thị trống, không kết luận tỷ lệ hoặc tín hiệu', { timeout: 60_000 }, async () => {
  const { app, page, errors } = await launchApp();
  try {
    await bootstrapAndLogin(page);
    await openPage(page, 'Phân tích ngoại kiểm');
    await page.getByText('Chưa có đợt ngoại kiểm nào', { exact: true }).waitFor();
    assert.equal(await page.getByRole('button', { name: 'Nhập báo cáo PDF', exact: true }).count(), 1);
    await page.getByRole('region', { name: 'Bảng tổng hợp z-score', exact: true }).getByText('Chưa có dữ liệu ngoại kiểm', { exact: true }).waitFor();
    const summary = page.locator('.eqa-overview-summary');
    assert.equal(await summary.locator('.eqa-accept-value>b').innerText(), '—');
    assert.equal(await summary.locator('.eqa-accept-bar i').count(), 0);
    assert.equal(await page.getByRole('region', { name: 'Xét nghiệm cần chú ý' }).count(), 0);
    assert.deepEqual(errors, []);
  } finally { await app.close(); }
});
