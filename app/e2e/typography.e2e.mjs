// Thang chữ dùng chung phải đọc được trên mọi trang và không làm cắt nhãn
// trong control khi cửa sổ hẹp. Dữ liệu chỉ nằm trong phiên Electron tạm.
import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';
import { bootstrapAndLogin, launchApp, openPage, resizeAndWaitForLayout, seedOperationalTest, selectSeededTest } from './helpers.mjs';
import { checkExportIcons } from './export-icons.mjs';
import { panelContentSurfaces, standaloneToolbars } from '../tests/helpers/ui-roles.mjs';
import { checkColors, checkEntrySpacing, checkLongSelect, checkPanelSpacing, checkRoles, checkRowColors, navigationSelectors } from './ui-roles.mjs';

async function checkAddRun(page) {
  const button = page.locator('.qc-sheet tr.today .qc-add-run-btn').first();
  await button.scrollIntoViewIfNeeded();
  await button.focus();
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Tab');
  const visible = await button.evaluate(el => {
    for (const a of el.getAnimations({ subtree: true })) if (a instanceof CSSTransition) a.finish();
    const label = el.querySelector('.qc-add-run-label');
    return el.matches(':focus-visible') && getComputedStyle(el).opacity === '1'
      && getComputedStyle(el).outlineStyle === 'solid' && getComputedStyle(label).opacity === '1'
      && label.clientWidth >= label.scrollWidth;
  });
  assert.ok(visible, 'Tab phải hiện rõ nút, nhãn thêm lần chạy và vòng lấy nét');
  const colors = { color: '--accent-text', 'background-color': '--row-action-hover-bg' };
  await checkColors(page, '.qc-add-run-btn:focus-visible', { ...colors, 'outline-color': '--focus-ring' });
  await button.blur();
  // Nút chỉ nhận chuột khi con trỏ đang ở trong ô. Bảng còn cuộn giữa hai lần
  // rê thì con trỏ lọt ra ngoài, nên rê thẳng vào ô tại chỗ có nút và thử lại.
  const cell = button.locator('..');
  const { width, height } = await cell.boundingBox();
  for (let tries = 0; tries < 10 && !await button.evaluate(el => el.matches(':hover')); tries++) {
    for (const inset of [8, 6]) await cell.hover({ position: { x: width - inset, y: height / 2 } });
  }
  assert.ok(await button.evaluate(el => el.matches(':hover')), 'Rê chuột vào ô phải với tới nút thêm lần chạy');
  await checkColors(page, '.qc-add-run-btn:hover', colors);
  await page.mouse.move(0, 0);
}

async function checkTeaSource(page) {
  const field = page.locator('#sg-tea-source');
  await field.waitFor();
  for (const width of [800, 1024, 1240, 1280, 1320, 1366]) {
    await page.setViewportSize({ width, height: 900 });
    const sizes = await field.evaluate(async el => {
      await document.fonts.ready;
      const style = getComputedStyle(el);
      const ctx = document.createElement('canvas').getContext('2d');
      ctx.font = [style.fontWeight, style.fontSize, style.fontFamily].join(' ');
      const available = el.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight)
        - parseFloat(getComputedStyle(el, '::after').flexBasis);
      return { available, longest: Math.max(...Array.from(el.options, option => ctx.measureText(option.text).width)) };
    });
    assert.ok(sizes.longest > 0 && sizes.available >= sizes.longest, 'Nguồn TEa bị cắt ở ' + width + 'px ' + JSON.stringify(sizes));
  }
}

// Mỗi kích thước có phiên và dữ liệu độc lập để lỗi ở một cửa sổ không chặn các cửa sổ còn lại.
for (const width of [1680, 1366, 1050]) {
  test('Giao diện ' + width + 'px — khoảng cách, token chữ, màu và nhãn ô nhập', { timeout: 180_000 }, async t => {
    const { app, page, errors, userDataDir } = await launchApp();
    t.after(() => app.close());
    // Ca đo có nhiều lượt vẽ liên tiếp, kể cả khi cửa sổ thử nằm sau cửa sổ khác.
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.setBackgroundThrottling(false));
    await page.setViewportSize({ width: 1680, height: 1050 });
    await bootstrapAndLogin(page);
    const seed = await seedOperationalTest(page, 'Panel nội kiểm Sinh hoá thường quy và miễn dịch ca sáng tại phòng xét nghiệm trung tâm của bệnh viện đa khoa');
    await page.setViewportSize({ width: 1366, height: 900 });
    await openPage(page, 'Six Sigma & Sai số');
    await page.getByText('Chưa có kỳ đánh giá', { exact: true }).waitFor();
    const noPeriod = page.locator('.sg-status-panel .sg-status-empty');
    await noPeriod.waitFor();
    assert.match(await noPeriod.innerText(), /Chưa có kỳ Sigma\.?\s+Hãy thêm kỳ để bắt đầu\./);
    assert.equal(await page.locator('#sgStatus .sgbig').count(), 0);
    const emptyLayout = await page.locator('.sg-top-grid').evaluate(grid => {
      const setup = grid.firstElementChild.getBoundingClientRect();
      const status = grid.querySelector('.sg-status-panel').getBoundingClientRect();
      return { top: Math.abs(setup.top - status.top), bottom: Math.abs(setup.bottom - status.bottom) };
    });
    assert.ok(emptyLayout.top <= 1 && emptyLayout.bottom <= 1, 'hai khung thẳng hàng cả khi chưa có kỳ Sigma');
    if (width === 1366) await checkTeaSource(page);
    await page.evaluate(async ({ testId, instrumentId }) => {
      const api = window.qcApi, must = r => { if (!r.ok) throw new Error(JSON.stringify(r.error)); return r.data; };
      must(await api.saveSigmaTeaConfig({ testId, expectedVersion: (await api.listTests()).find(row => row.id === testId).tea_version, source: 'eflm', tea: 10, eflmAnalyte: 'Glucose', eflmLookupDate: '2026-11-01', eflmRef: 'Nguồn kiểm thử giao diện' }));
      for (const period of ['2026-10', '2026-11']) must(await api.saveSigmaPeriod({ testId, period, teaSource: 'eflm', tea: 10,
        levels: [{ level: 1, cv: 1.2, biasEqa: .5 }, { level: 2, cv: 1.5, biasEqa: .8 }] }));
      const machine = (await api.listInstruments()).find(i => i.id === instrumentId);
      for (const month of [9, 10, 11]) must(await api.importEqaRound({ data: { source: 'pdf',
        round: { program: 'Chương trình ngoại kiểm Sinh hoá có tên dài để kiểm tra xuống dòng và dấu tiếng Việt', provider: 'Dữ liệu kiểm thử', year: 2026, round: `ĐỢT ${month}`, reportDate: `2026-${String(month).padStart(2, '0')}-16` },
        rows: [{ code: 'GLU', instrument: machine.name, sample: `Mẫu thử ${month}`, result: 5.05, assigned: 5, sigmaP: .1, zProvider: .5, unit: 'mmol/L', peer: {} }],
        mappings: [{ code: 'GLU', instrument: machine.name, testId }] } }));
    }, seed);
    // Dữ liệu trong hồ sơ Electron tạm. Tạo cả điểm bị loại và điểm đã huỷ
    // để đo các bảng, nhãn và nút chỉ xuất hiện khi có dữ liệu thật.
    await page.evaluate(async ({ testId }) => {
      const api = window.qcApi;
      const must = r => { if (!r.ok) throw new Error(JSON.stringify(r.error)); return r.data; };
      const day = offset => {
        const d = new Date();
        d.setDate(d.getDate() - offset);
        return d.toLocaleDateString('sv-SE');
      };
      // Điểm hôm qua lệch 2,25 SD để có một hàng cảnh báo khi đo màu.
      for (let i = 21; i > 0; i--) {
        must(await api.addPoint({ data: { testId, date: day(i), level: 1, val: i === 1 ? 5.45 : 5 + (i % 5 - 2) * .05, runId: day(i) } }));
      }
      const date = day(0);
      for (const [runId, level, val] of [['old', 1, 5.1], ['new', 1, 5.02], ['fail', 2, 17.1], ['again', 2, 17.2]]) {
        must(await api.addPoint({ data: { testId, date, runId, level, val } }));
      }
      const old = (await api.queryPoints(testId, 1)).find(p => p.run_id === 'old');
      must(await api.voidPoint({ data: { pointId: old.id, reason: 'Nhập sai giá trị kiểm thử', kind: 'data-entry' } }));
      must(await api.createNce({ data: { source: 'iqc', testId, trigger: { date, runId: 'fail' },
        description: 'Theo dõi sự cố QC trong kỳ xem xét', correction: 'Đã dừng trả kết quả để kiểm tra nguyên nhân',
        holdResults: true, detectedAt: date, ownerUserId: (await api.currentUser()).id } }));
      must(await api.setTeaRefValue({ analyteId: 'qclab-albumin', field: 'clia', value: '9.12', name: 'Albumin', unit: 'g/L', section: 'Hoá sinh' }));
    }, seed);
    const navigation = page.getByRole('navigation', { name: 'Điều hướng chính' });
    const labels = (await navigation.getByRole('link').allInnerTexts()).map(s => s.trim());
    const clipped = [], drift = [];
    const checked = new Set();
    async function checkTypography(label, width, expectedIcons) {
      await page.mouse.move(0, 0);
      await page.evaluate(async () => {
        await document.fonts.ready;
        await new Promise(resolve => requestAnimationFrame(resolve));
        // Thanh lọc có thể vừa rời vùng cuộn. Chốt chuyển cảnh đang chờ
        // trước khi đo để không phụ thuộc tốc độ vẽ của cửa sổ nền.
        for (const animation of document.getAnimations()) {
          if (animation instanceof CSSTransition) animation.finish();
        }
      });
      for (const selector of await checkPanelSpacing(page)) checked.add(selector);
      await checkExportIcons(page, expectedIcons);
      const { problems, seen } = await checkRoles(page);
      for (const selector of seen) checked.add(selector);
      drift.push(...problems.map(problem => `${width}px / ${label} / ${problem}`));
      const result = await page.evaluate(() => {
        const flat = token => getComputedStyle(document.body).getPropertyValue(token).trim();
        const problems = [];
        // Đo cả thanh tiêu đề riêng của từng trang để phát hiện khi thiếu đường phân cách.
        const headers = '.panel>.panel-head:first-child, .panel>h2.panel-title:first-child, .sg-setup-heading, .sg-data-head, .rcfg-toolbar, .assay-rule-head, .eqa-paper-section h3, .modal-h';
        for (const header of document.querySelectorAll(headers)) {
          if (!header.offsetWidth || header.matches('.nce-capa-group>:has(+ [hidden]), .eqa-assay-list>.panel-head')) continue;
          const style = getComputedStyle(header);
          if (style.borderBottomWidth !== '1px' || style.borderBottomColor === 'rgba(0, 0, 0, 0)')
            problems.push({ heading: header.textContent.trim().slice(0, 80), border: style.borderBottom });
        }
        // Nút thao tác và trạng thái có thể dùng biểu tượng riêng trên cùng thanh.
        for (const heading of document.querySelectorAll('.panel-title, .panel-head h2, h3.table-title, .rcfg-title, .lot-panel-head h3, .users-toolbar, .modal-h')) {
          // Thanh tài khoản có một biểu tượng người dùng bên cạnh tiêu đề.
          const userIcons = heading.querySelectorAll(':scope.users-toolbar > .users-toolbar-copy > .users-toolbar-icon[aria-hidden="true"] > svg');
          if (heading.matches('.users-toolbar') && userIcons.length !== 1)
            problems.push({ heading: heading.textContent.trim(), userIcons: userIcons.length });
          const decoration = [...heading.querySelectorAll('svg, img')].find(icon =>
            icon !== userIcons[0] && !icon.closest('button, a, [role="button"], [role="status"], .tag'));
          if (decoration) problems.push({ heading: heading.textContent.trim(), icon: decoration.outerHTML.slice(0, 100) });
        }
        for (const strip of document.querySelectorAll('.config-shell-tabs-scroll')) {
          const last = strip.lastElementChild?.getBoundingClientRect();
          if (!last?.width) continue;
          const bounds = strip.getBoundingClientRect();
          const singleRow = Math.abs(last.top - bounds.top) < 1;
          if (strip.scrollWidth > strip.clientWidth + 1 || (singleRow && Math.abs(bounds.right - last.right) > 1))
            problems.push({ selector: strip.className, width: bounds.width, lastRight: last.right, right: bounds.right });
        }
        // Tệp token dùng chung với trang hướng dẫn có thể được Vite tách ra
        // và nạp sau CSS của bảng. Kiểm tra cả kết quả sau khi đóng gói.
        for (const table of document.querySelectorAll('table.tea-ref-table, table.wg-table')) {
          if (getComputedStyle(table).borderCollapse !== 'separate') problems.push({ table: table.className, borderCollapse: getComputedStyle(table).borderCollapse });
        }
        const minHeaderHeight = parseFloat(flat('--table-header-h'));
        for (const row of document.querySelectorAll('thead > tr')) {
          const rect = row.getBoundingClientRect();
          if (rect.width && Math.round(rect.height) < minHeaderHeight) {
            problems.push({ table: row.closest('table').className, height: rect.height, minHeaderHeight });
          }
        }
        const minRowHeight = parseFloat(flat('--table-row-h'));
        for (const row of document.querySelectorAll('tbody > tr, .target-row, .assay-rule-row, .rc-pair-row')) {
          const rect = row.getBoundingClientRect();
          if (rect.width && Math.round(rect.height) < minRowHeight) {
            problems.push({ table: row.closest('table')?.className || row.className, height: rect.height, minRowHeight });
          }
        }
        for (const el of document.querySelectorAll('label, th, button.btn, .hint, .meta, .hint-inline, .sg-level-source, .cell-missing, nav a')) {
          const rect = (el.matches('.cell-missing') ? el.closest('td') : el).getBoundingClientRect(), style = getComputedStyle(el);
          if (!rect.width || !rect.height || rect.bottom < 0 || rect.top > innerHeight || style.visibility === 'hidden') continue;
          if (style.textOverflow === 'ellipsis' || el.closest('.sr-only') || el.querySelector('input,select,textarea')) continue;
          const textNodes = [...el.childNodes].filter(node => node.nodeType === Node.TEXT_NODE && node.textContent.trim());
          for (const node of textNodes) {
            const range = document.createRange(); range.selectNodeContents(node);
            for (const ink of range.getClientRects()) {
              if (ink.left < rect.left - 1 || ink.right > rect.right + 1 || ink.top < rect.top - 1 || ink.bottom > rect.bottom + 1)
                problems.push({ selector: el.className || el.tagName, text: node.textContent.trim(), box: [rect.width, rect.height], textBox: [ink.width, ink.height] });
            }
          }
        }
        return { body: getComputedStyle(document.body).fontSize, table: flat('--table-body-size'), label: flat('--text-sm'), caption: flat('--text-xs'), problems };
      });
      assert.equal(result.body, '14px');
      assert.equal(result.table, '13.5px');
      assert.equal(result.label, '13.5px');
      assert.equal(result.caption, '13px');
      clipped.push(...result.problems.map(problem => ({ width, page: label, ...problem })));
    }

    const exportCounts = {
      'Phân tích Westgard': { spreadsheet: 1, print: 1 },
      'Six Sigma & Sai số': { spreadsheet: 2, print: 2 },
      'Báo cáo & Biểu mẫu': { spreadsheet: 2, print: 2 },
    };
    const eqaViews = [
      ['Tổng quan', page.getByRole('heading', { name: /Bảng tổng hợp z-score/ })],
      ['Lịch', page.getByRole('region', { name: 'Lịch và danh sách đợt' })],
      ['Báo cáo', page.getByRole('heading', { name: /^Xem trước · .+/ })],
      ['Khắc phục', page.getByRole('heading', { name: 'Kết quả & hồ sơ khắc phục' })],
    ];
    async function checkPages() {
      await page.setViewportSize({ width, height: 1050 });
      const icons = await navigation.locator('a .ic svg').evaluateAll(elements => elements.map(el => {
        const bounds = el.getBoundingClientRect();
        return [bounds.width, bounds.height];
      }));
      assert.deepEqual(icons, labels.map(() => [18, 18]), `icon thanh điều hướng giữ cỡ 18 px ở cửa sổ ${width}px`);
      for (const label of labels) {
        await openPage(page, label);
        if (label === 'Nhập QC & Biểu đồ') await selectSeededTest(page);
        await navigation.locator('a.active').filter({ hasText: label }).waitFor();
        await page.locator('main .head').first().waitFor();
        if (label === 'Phân tích ngoại kiểm') {
          const tabs = page.getByRole('group', { name: 'Chế độ xem ngoại kiểm' });
          for (const [tab, content] of eqaViews) {
            await tabs.getByRole('button', { name: tab, exact: true }).click();
            await content.waitFor();
            if (tab !== 'Lịch') await page.locator('.eqa-scope-controls').waitFor();
            await checkTypography(`${label} / ${tab}`, width);
            if (tab === 'Báo cáo' || tab === 'Khắc phục') {
              await checkLongSelect(page.locator('.eqa-scope-program select'), width <= 1366 || tab === 'Báo cáo');
            }
          }
        } else if (label === 'Cấu hình chung') {
          const tabs = page.locator('.config-shell-tabs button');
          await tabs.first().waitFor();
          assert.equal(await tabs.count(), 8);
          if (width >= 1366) assert.equal(await tabs.evaluateAll(items => new Set(items.map(tab => tab.offsetTop)).size), 1,
            'Tám thẻ cấu hình nằm trên cùng một hàng');
          for (const tab of await tabs.all()) {
            const title = await tab.locator('b').innerText();
            const id = await tab.locator('b').getAttribute('id');
            await tab.click();
            await page.locator(`.config-shell-main[aria-labelledby="${id}"] > *`).first().waitFor();
            await checkTypography(`${label} / ${title}`, width);
            const headings = await page.locator('.config-shell-main :is(.rcfg-title,.lot-panel-head h3)').evaluateAll(elements =>
              elements.map(heading => {
                const box = heading.getBoundingClientRect();
                const bar = heading.parentElement.getBoundingClientRect();
                const control = heading.nextElementSibling.getBoundingClientRect();
                const inset = parseFloat(getComputedStyle(heading.parentElement).paddingLeft);
                return heading.textContent.trim() && heading.childElementCount === 0
                  && Math.abs(box.left - bar.left - inset) <= 1 && box.right < control.left;
              }));
            const expectedHeadings = id === 'config-label-targets' ? [] : id === 'config-label-lots' ? [true, true] : [true];
            assert.deepEqual(headings, expectedHeadings, `${title} ở ${width}px cần đúng số tiêu đề, căn trái và chỉ có chữ`);
            if (id === 'config-label-targets') {
              assert.equal(await page.locator('.target-config-selector > .field').count(), 2);
              await page.locator('.target-row').first().waitFor();
              await checkLongSelect(page.locator('#target-panel'));
            } else if (id === 'config-label-tests') {
              if (width === 1366) await checkRowColors(page, '.assay-table tbody tr');
              await page.locator('.assay-table .row-action').first().click();
              const advanced = page.locator('.assay-advanced').first();
              if (!await advanced.evaluate(el => el.open)) await advanced.locator('summary').click();
              await page.locator('.assay-rule-head').waitFor();
              await checkTypography('Cấu hình Westgard nâng cao', width);
              if (width === 1366) await checkRowColors(page, '.assay-rule-row');
              await page.keyboard.press('Escape');
              await advanced.waitFor({ state: 'hidden' });
            } else if (id === 'config-label-history') {
              await page.locator('.history-table tbody button').first().click();
              await page.locator('.history-detail-heading').waitFor();
              assert.equal(await page.locator('.rcfg-history-detail-modal .modal-h > h3:first-child').count(), 1);
              await checkTypography('Chi tiết lịch sử dữ liệu', width);
              await page.keyboard.press('Escape');
              await page.locator('.history-detail-heading').waitFor({ state: 'hidden' });
            }
          }
          await tabs.first().click();
        } else {
          if (label === 'Báo cáo & Biểu mẫu') {
            await page.getByRole('button', { name: 'Xem số liệu', exact: true }).click();
          }
          // Tiêu đề trang có thể xuất hiện trước khi dữ liệu và bộ lọc được tải xong.
          for (const selector of panelContentSurfaces[label] ?? []) {
            await page.locator(selector).first().waitFor();
          }
          if (label === 'Phân tích Westgard') await page.getByRole('button', { name: 'Xuất Excel', exact: true }).waitFor();
          if (label === 'Six Sigma & Sai số') {
            await page.getByRole('button', { name: 'Xuất báo cáo', exact: true }).click();
            await page.getByRole('button', { name: 'Excel tổng hợp các kỳ', exact: true }).waitFor();
          }
          if (label === 'Báo cáo & Biểu mẫu') {
            for (const field of ['.search-select input:enabled', 'select:enabled', '.datebox:has(input:enabled)']) {
              await checkColors(page, '.report-filter-grid ' + field, { 'border-top-color': '--input-border' });
            }
            assert.equal(await page.locator('.monthly-review-controls:visible').count(), 1);
            assert.equal(await page.locator('.report-lock-controls:visible').count(), 1,
              `${width}px cần đo cả biên bản tháng và khoá kỳ báo cáo`);
          }
          if (label === 'Cài đặt & Kết nối') await page.locator('.settings-unit-fields').waitFor();
          if (label === 'Người dùng') await page.locator('.users-toolbar').waitFor();
          if (label === 'Kho vật tư & hoá chất') await page.locator('.stock-page .config-shell-tabs').waitFor();
          if (label === 'Nhật ký hoạt động') await page.locator('.audit-log-head').waitFor();
          if (label === 'So sánh hoá chất') {
            await checkColors(page, '.rc-name', { 'font-weight': '--title-panel-weight' });
            await checkColors(page, '.rc-pair-row input', { 'font-weight': '--weight-normal' });
          }
          await checkTypography(label, width, exportCounts[label]);
          if (width === 1366 && label === 'Tổng quan') {
            const bar = '.dash-device-filters';
            await checkRowColors(page, bar + ' button:not(.on)', '--surface', '--filter-hover-bg');
            await checkRowColors(page, bar + ' button.on', '--filter-selected-bg');
            await checkRowColors(page, '.dash-device-button[aria-current="true"]', '--table-row-selected-bg');
          }
          if (label === 'Khắc phục sự cố') {
            await checkColors(page, '.nce-record-filter', { 'border-top-color': '--input-border' });
            const tabs = page.getByRole('group', { name: 'Danh sách công việc' });
            await tabs.getByRole('button', { name: /Lần chạy QC/ }).click();
            await page.getByRole('region', { name: 'Lần chạy QC cần xử lý' }).waitFor();
            await checkTypography('Lần chạy QC', width);
            await tabs.getByRole('button', { name: /Hồ sơ NCE/ }).click();
            await page.getByRole('button', { name: 'Mở hồ sơ', exact: true }).click();
            const workflow = page.getByRole('navigation', { name: 'Các bước xử lý hồ sơ' });
            await workflow.waitFor();
            await checkTypography('Chi tiết hồ sơ NCE', width);
            const picker = workflow.getByRole('combobox', { name: 'Chọn bước xử lý hồ sơ' });
            if (width <= 1100) await picker.selectOption('capa');
            else await workflow.getByRole('button', { name: /Điều tra & CAPA/ }).click();
            await page.locator('.nce-capa-workflow .panel-head').first().waitFor();
            await checkTypography('Điều tra & CAPA', width);
          }
          if (label === 'Nhập QC & Biểu đồ') {
            await checkEntrySpacing(page);
            if (width === 1366) {
              await checkAddRun(page);
              await checkRowColors(page, '.tn-config.on', '--table-row-selected-bg');
              await checkRowColors(page, '.qc-sheet tbody tr.today', '--qc-today-bg');
              await checkRowColors(page, '.qc-table-card tr.qc-point-rej td', '--danger-surface');
              await checkRowColors(page, '.qc-table-card tr.qc-point-warn td', '--warning-surface');
            }
            await page.locator('.range-band-action').click();
            await page.locator('.range-workflow-table-section').first().waitFor();
            await checkTypography('Thiết lập dải', width);
            await page.keyboard.press('Escape');
            await page.locator('.range-workflow-modal').waitFor({ state: 'hidden' });
          }
          if (label === 'Phân tích Westgard') {
            await page.locator('.wg-rules').getByRole('button', { name: 'Cấu hình xét nghiệm' }).click();
            await page.locator('.wg-config').waitFor();
            await checkTypography('Cấu hình luật Westgard', width);
            await page.keyboard.press('Escape');
            await page.locator('.wg-config').waitFor({ state: 'hidden' });
            await page.getByRole('heading', { name: 'Bảng điểm QC', exact: true }).waitFor();
            const gaps = await page.locator('.wg-table-filter').evaluate(header => {
              const table = header.nextElementSibling.querySelector('.wg-point-grid').getBoundingClientRect();
              const buttons = header.querySelector('.dayseg').getBoundingClientRect();
              return [table.top - header.getBoundingClientRect().bottom, table.right - buttons.right];
            });
            assert.ok(Math.abs(gaps[0] - 16) <= 0.5 && Math.abs(gaps[1]) <= 0.5, JSON.stringify(gaps));
            await page.getByRole('button', { name: 'Hướng dẫn nhanh luật Westgard' }).click();
            await page.locator('.wg-guide').waitFor();
            await checkTypography('Hướng dẫn nhanh luật Westgard', width);
            await page.keyboard.press('Escape');
            await page.locator('.wg-guide').waitFor({ state: 'hidden' });
            const group = page.getByRole('group', { name: 'Lọc lần chạy QC', exact: true });
            await group.getByRole('button', { name: /^Tất cả \([1-9]\d*\)$/ }).waitFor();
            // Bảng gộp mọi mức theo lần chạy. Chỉ xem hôm nay để nhóm Cảnh báo không có lần chạy nào.
            const dates = page.getByRole('group', { name: 'Khoảng ngày Levey-Jennings', exact: true });
            await dates.getByRole('combobox', { name: 'Chọn khoảng ngày' }).selectOption('custom');
            const from = dates.getByRole('textbox', { name: 'Từ ngày', exact: true });
            await from.fill(await dates.getByRole('textbox', { name: 'Đến ngày', exact: true }).inputValue());
            await from.press('Enter');
            await group.getByRole('button', { name: /\(0\)$/ }).first().press('Enter');
            await group.locator('button[aria-pressed=true]').filter({ hasText: /\(0\)$/ }).waitFor();
            await page.locator('.wg-table-filter:has([aria-label="Lọc lần chạy QC"]) + .chart-scroll td.wg-table-empty').first().waitFor();
            await checkTypography('Westgard khi bộ lọc trống', width);
          }
        }
        if (['Nhập QC & Biểu đồ', 'Six Sigma & Sai số', 'Cấu hình chung'].includes(label) && width !== 1050)
          await page.screenshot({ path: path.join(userDataDir, `type-${width}-${label.startsWith('Six') ? 'sigma' : label.startsWith('Cấu') ? 'manage' : 'entry'}.png`) });
      }
      for (const selector of ['.dash-list', '.rc-info-grid', '.rc-pair-panel>.rc-pair-wrap', '.report-panel-body',
        '.settings-unit-fields', '.nce-section-body', '.panel-head+.eqa-section-body', '.head', '.head h1', 'th', 'td', 'td.num', 'td :where(b,strong)', '.table-emphasis', 'td .hint',
        '.row-action', '.lot-panel-head', '.lot-group-card-h b', '.assay-rule-head',
        '.modal-h h3', '.btn.teal', '.tag', '.hint', '.assay-machine-select', '.audit-log-head', ...standaloneToolbars, ...Object.values(panelContentSurfaces).flat()]) {
        assert.ok(checked.has(selector), `${width}px chưa đo được ${selector}`);
      }
    }
    await checkPages();
    if (width === 1366) {
      await checkSigmaDetails(page, seed, userDataDir, checkTypography);
      const missing = navigationSelectors.filter(s => !checked.has(s));
      assert.deepEqual(missing, [], 'Các vai trò chưa đo được trên Electron');
    }
    assert.deepEqual(drift, [], drift.join('\n'));
    assert.deepEqual(clipped, [], JSON.stringify(clipped, null, 2));
    assert.deepEqual(errors, []);
    console.log(`Ảnh rà soát thang chữ: ${userDataDir}`);
  });
}

async function checkSigmaDetails(page, seed, userDataDir, checkTypography) {
  await page.setViewportSize({ width: 1366, height: 900 });
  await openPage(page, 'Six Sigma & Sai số');
  const periodTable = page.getByRole('table', { name: 'Số liệu Sigma theo kỳ' });
  await periodTable.waitFor();
  await checkRowColors(page, '.sg-period-table tbody tr:not(.is-selected)');
  await checkRowColors(page, '.sg-period-table tr.is-selected', '--table-row-selected-bg');
  const guide = page.locator('details.sg-tea-guide');
  const guideSummary = guide.locator('summary');
  const counts = guide.getByText(/≥30 điểm mới dùng để gợi ý QC/);
  const dpmo = guide.getByText('DPMO/Yield chỉ là quy đổi tham khảo với dịch 1,5σ.', { exact: true });
  const statusValues = page.locator('#sgStatus .sgbig .v');
  assert.equal(await page.locator('#sg-tea-source').inputValue(), 'eflm');
  assert.equal(await page.getByText(/^(TEa đang dùng:|Tiêu chí CLIA đang dùng:)/).count(), 0,
    'không lặp thông tin nguồn TEa trên phần hướng dẫn');
  assert.equal(await guideSummary.innerText(), 'Hướng dẫn đọc kết quả Sigma');
  const chevron = guideSummary.locator('[data-icon="chevron-down"]');
  const pointsUp = () => chevron.evaluate(el => {
    const { transform } = getComputedStyle(el);
    return transform !== 'none' && new DOMMatrixReadOnly(transform).d < 0;
  });
  assert.equal(await guideSummary.locator('[data-icon="info"]').isVisible(), true);
  assert.equal(await pointsUp(), false);
  assert.equal(await guide.evaluate(el => el.open), false, 'hướng dẫn thu gọn khi mở trang');
  assert.equal(await counts.isVisible(), false);
  assert.equal(await dpmo.isVisible(), false);
  assert.deepEqual(await statusValues.allInnerTexts(), ['7.92', '6.13']);
  for (const width of [1366, 1680]) {
    await page.setViewportSize({ width, height: 900 });
    await page.evaluate(async () => {
      document.querySelector('main').scrollTop = 0;
      await document.fonts.ready;
    });
    const layout = await page.locator('.sg-top-grid').evaluate(grid => {
      const setup = grid.firstElementChild.getBoundingClientRect();
      const status = grid.querySelector('.sg-status-panel').getBoundingClientRect();
      const heading = document.querySelector('.sg-data-head').getBoundingClientRect();
      const firstLevel = document.querySelector('.sg-period-table tbody tr').getBoundingClientRect();
      const cardHeights = [...grid.querySelectorAll('#sgStatus .sgbig')].map(card => card.getBoundingClientRect().height);
      return { twoColumns: Math.abs(setup.top - status.top) <= 1 && setup.right <= status.left,
        panelBottomDifference: Math.abs(setup.bottom - status.bottom),
        headingTop: heading.top, headingBottom: heading.bottom, firstLevelBottom: firstLevel.bottom,
        topPanelsBottom: Math.max(setup.bottom, status.bottom), cardHeights, viewportHeight: innerHeight };
    });
    assert.equal(layout.twoColumns, true, `hai khung vẫn nằm cạnh nhau ở ${width}px`);
    assert.ok(layout.panelBottomDifference <= 1, `đáy hai khung thẳng hàng ở ${width}px`);
    assert.equal(layout.cardHeights.length, 2);
    assert.ok(layout.cardHeights.every(height => height <= 250), `thẻ Sigma gọn ở ${width}px: ${layout.cardHeights.join(', ')}`);
    assert.ok(layout.headingTop >= layout.topPanelsBottom && layout.headingBottom < layout.firstLevelBottom && layout.firstLevelBottom <= layout.viewportHeight,
      `đọc được cả dòng số liệu đầu mà không cuộn ở ${width} × 900: ${JSON.stringify(layout)}`);
  }
  await guideSummary.click();
  await counts.waitFor();
  await dpmo.waitFor();
  assert.equal(await pointsUp(), true);
  assert.deepEqual(await statusValues.allInnerTexts(), ['7.92', '6.13'], 'mở hướng dẫn không đổi kết quả');
  await guideSummary.press('Enter');
  assert.equal(await guide.evaluate(el => el.open), false);
  assert.equal(await pointsUp(), false);
  const trend = page.getByRole('img', { name: 'Xu hướng Sigma theo kỳ', exact: true });
  const mdc = page.getByRole('img', { name: 'Biểu đồ quyết định phương pháp MDC', exact: true });
  for (const width of [1050, 1680, 1366]) {
    await resizeAndWaitForLayout(page, width, 1050);
    // Đo vùng vẽ bên trong vì hai SVG có thể bằng nhau nhưng khác tỷ lệ và lề.
    const [sigmaPlot, mdcPlot] = await Promise.all([trend, mdc].map(chart => chart.locator('rect').first().boundingBox()));
    assert.ok(sigmaPlot && mdcPlot, 'Cả hai biểu đồ phải hiển thị');
    for (const key of ['x', 'width', 'height']) {
      assert.ok(Math.abs(sigmaPlot[key] - mdcPlot[key]) < 1, `Vùng vẽ Sigma và MDC lệch ${key} ở ${width}px`);
    }
    for (const chart of [trend, mdc]) {
      const clipped = await chart.evaluate(svg => {
        const frame = svg.getBoundingClientRect();
        return [...svg.querySelectorAll('text')].filter(label => {
          const box = label.getBoundingClientRect();
          return box.left < frame.left || box.right > frame.right;
        }).map(label => label.textContent);
      });
      assert.deepEqual(clipped, [], `Nhãn biểu đồ bị cắt ở ${width}px`);
    }
  }
  const numberTick = /^-?\d+(?:\.\d+)?$/;
  const qcLevel = /^Mức \d+$/;
  const chartLabels = [
    ['Sigma / X', trend, 'text[text-anchor="middle"]', /^(10|11)\/2026$/, ['10/2026', '11/2026']],
    ['Sigma / Y', trend, 'text[text-anchor="end"]', numberTick, 5],
    ['Sigma / Chú giải', trend, 'text', qcLevel, ['Mức 1', 'Mức 2']],
    ['MDC / X', mdc, 'text[text-anchor="middle"]', numberTick, 5],
    ['MDC / Y', mdc, 'text[text-anchor="end"]', numberTick, 5],
    ['MDC / Chú giải', mdc, 'text', qcLevel, ['Mức 1', 'Mức 2']],
  ];
  for (const [name, chart, selector, text, expected] of chartLabels) {
    await chart.waitFor();
    const labels = await chart.locator(selector).filter({ hasText: text, visible: true }).evaluateAll(elements => {
      const pixel = document.createElement('canvas');
      pixel.width = 1;
      pixel.height = 1;
      const context = pixel.getContext('2d');
      const luminance = ([red, green, blue]) => {
        const [r, g, b] = [red, green, blue].map(channel => {
          const srgb = channel / 255;
          return srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
        });
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
      };
      return elements.map(el => {
        const { fill, fontSize, fontWeight } = getComputedStyle(el);
        // Nhãn trục và chú giải nằm ngoài vùng vẽ, trên nền của khung.
        const background = getComputedStyle(el.closest('.sg-chart-box')).backgroundColor;
        context.clearRect(0, 0, 1, 1);
        context.fillStyle = background;
        context.fillRect(0, 0, 1, 1);
        const backdrop = context.getImageData(0, 0, 1, 1).data;
        context.fillStyle = fill;
        context.fillRect(0, 0, 1, 1);
        const foreground = context.getImageData(0, 0, 1, 1).data;
        const behind = luminance(backdrop), ink = luminance(foreground);
        return { text: el.textContent, fill, background, fontSize, fontWeight, opaqueBackground: backdrop[3] === 255,
          contrast: (Math.max(behind, ink) + 0.05) / (Math.min(behind, ink) + 0.05) };
      });
    });
    if (Array.isArray(expected)) assert.deepEqual(labels.map(label => label.text), expected, name);
    else assert.ok(labels.length >= expected, `${name}: chỉ có ${labels.length} nhãn đang hiển thị`);
    if (text === qcLevel) assert.ok(labels.every(label => label.fontWeight === '700'), `${name}: chú giải SVG dùng chữ đậm`);
    assert.ok(labels.every(label => label.fontSize === '13px' && label.opaqueBackground && label.contrast >= 4.5),
      `${name}: nhãn 13px cần tương phản tối thiểu 4,5:1 trên nền thực tế — ${JSON.stringify(labels)}`);
  }
  await page.locator('.sg-data-head .more-actions-trigger').click();
  await page.getByRole('button', { name: 'Lọc theo tháng và năm' }).click();
  const filters = await page.locator('.sg-period-history-filter select').evaluateAll(fields => fields.map(field => {
    const style = getComputedStyle(field), spacer = getComputedStyle(field, '::after');
    const ctx = document.createElement('canvas').getContext('2d');
    ctx.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
    return { size: style.fontSize, height: field.getBoundingClientRect().height,
      text: ctx.measureText(field.selectedOptions[0].textContent).width,
      available: field.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight) - parseFloat(spacer.flexBasis) };
  }));
  assert.ok(filters.length === 2 && filters.every(field => field.size === '13.5px' && field.height === 36 && field.text <= field.available), 'đọc đủ nhãn tháng và năm trong ô lọc cao 36px trên thanh công cụ');
  await page.getByTitle('Nhập hoặc rà soát các vòng EQA/EQC cho mức 1', { exact: true }).click();
  const modal = page.getByRole('dialog', { name: 'Bias% cho Six Sigma', exact: true });
  await modal.getByRole('button', { name: 'Lấy từ ngoại kiểm', exact: true }).click();
  await modal.locator('.sg-eqa-selection').waitFor();
  await checkTypography('Bias% cho Six Sigma', 1366);
  const sourceCells = await modal.locator('.sg-eqa-label').evaluateAll(cells => cells.map(cell => ({
    size: getComputedStyle(cell).fontSize, full: cell.scrollHeight, visible: cell.clientHeight,
  })));
  assert.equal(sourceCells.length, 3);
  assert.ok(sourceCells.every(cell => cell.size === '13.5px' && cell.full <= cell.visible + 1), 'nguồn ngoại kiểm dài xuống dòng đủ, không cắt chữ');
  assert.equal(await modal.locator('.sg-eqa-summary span').first().evaluate(el => getComputedStyle(el).fontSize), '13px');
  await modal.screenshot({ path: path.join(userDataDir, 'type-bias-long-source.png') });
  // Chỉ nhóm IQC đã rà soát mới có diễn giải thiết kế QC. Tạo kỳ riêng
  // sau khi đã đo biểu đồ hai kỳ để giữ nguyên mốc kiểm tra trục thời gian.
  await page.keyboard.press('Escape');
  await modal.waitFor({ state: 'hidden' });
  await openPage(page, 'Tổng quan');
  await page.evaluate(async testId => {
    const api = window.qcApi;
    const must = r => { if (!r.ok) throw new Error(JSON.stringify(r.error)); return r.data; };
    const period = '2026-08';
    for (let n = 1; n <= 30; n++) {
      const date = period + '-' + String(n).padStart(2, '0');
      must(await api.addPoint({ data: { testId, date, runId: date, level: 1, val: 5 + (n % 5 - 2) * .06 } }));
    }
    const [group] = await api.listSigmaCohorts(testId, period, [1]);
    must(await api.saveSigmaPeriod({ testId, period, teaSource: 'eflm', tea: 10, levels: [{
      level: 1, tea: 10, biasEqa: .5, cvSource: 'iqc-cohort', sourceLot: group.lot,
      refreshCohort: true, cohortReviewed: true, cohortFingerprint: group.fingerprint,
    }] }));
  }, seed.testId);
  await openPage(page, 'Six Sigma & Sai số');
  await page.locator('.sg-pick-period', { hasText: '08/2026' }).click();
  await page.locator('.sg-collapse-summary', { hasText: 'Thiết kế QC' }).click();
  await page.locator('.sg-cell-meta').first().waitFor();
  await checkTypography('Thiết kế QC đã rà soát', 1366);
  await page.getByTitle('Chọn CV IQC theo lô cho Kỳ 08/2026').first().click();
  await page.locator('.sg-cohort-table').waitFor();
  await checkTypography('Chọn CV theo lô', 1366);
}
