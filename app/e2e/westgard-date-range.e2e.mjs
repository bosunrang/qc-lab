import { checkPanelSpacing, checkRoles } from './ui-roles.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';
import ExcelJS from 'exceljs';
import { writeFileSync } from 'node:fs';
import { bootstrapAndLogin, countIpcCalls, launchApp, openPage, resizeAndWaitForLayout, seedOperationalTest } from './helpers.mjs';

test('Westgard căn theo lần chạy, đồng bộ bộ lọc và phân trang khi hai mức lệch số điểm', { timeout: 90_000 }, async () => {
  const { app, page, errors } = await launchApp();
  try {
    await bootstrapAndLogin(page);
    const { testId } = await seedOperationalTest(page);
    const dateText = await page.evaluate(async id => {
      const api = window.qcApi;
      const { today } = await api.getBusinessClock();
      for (let run = 1; run <= 28; run++) {
        if (run === 26) continue;
        const result = await api.addPoint({ data: { testId: id, level: 1, date: today, runId: String(run), val: 5 } });
        if (!result.ok) throw Error(result.error.message);
      }
      for (let run = 1; run <= 28; run++) {
        const result = await api.addPoint({ data: { testId: id, level: 2, date: today, runId: String(run), val: run === 28 ? 17 : 15 } });
        if (!result.ok) throw Error(result.error.message);
      }
      return today.split('-').reverse().join('/');
    }, testId);
    await openPage(page, 'Phân tích Westgard');
    await page.getByRole('heading', { name: 'Bảng điểm QC', exact: true }).waitFor();
    await resizeAndWaitForLayout(page, 1920, 960);
    await checkPanelSpacing(page, ['.wg-table-filter + .chart-scroll']);
    assert.equal(await page.locator('details.wg-points, .wg-points summary').count(), 0);
    const head = page.locator('.wg-points > .panel-head');
    const titleBox = await head.getByRole('heading', { name: 'Bảng điểm QC' }).boundingBox();
    const filterBox = await head.getByRole('group', { name: 'Lọc lần chạy QC' }).boundingBox();
    assert.ok(filterBox.x > titleBox.x + titleBox.width);
    assert.ok(Math.abs(filterBox.y + filterBox.height / 2 - titleBox.y - titleBox.height / 2) < 1);
    const cards = page.locator('.wg-point-grid > .panel');
    assert.ok(await cards.evaluateAll(items => items.every(card => {
      const table = card.querySelector('.wg-table');
      return table.offsetWidth === card.clientWidth && getComputedStyle(table).borderWidth === '0px'
        && getComputedStyle(table.parentElement).padding === '0px';
    })), 'Bảng điểm sát khung mức QC và không có viền lồng bên trong');
    const rows = level => cards.nth(level - 1).locator('tbody tr');
    const checkAlignment = async count => {
      const [a, b] = await cards.evaluateAll(items => items.map(card => ({
        x: card.offsetLeft, y: card.offsetTop,
        rows: Array.from(card.querySelectorAll('tbody tr'), row => [
          row.cells[0].innerText, row.getBoundingClientRect().top, row.getBoundingClientRect().height,
        ]),
      })));
      assert.ok(a.x < b.x && a.y === b.y);
      assert.equal(a.rows.length, count);
      assert.deepEqual(a.rows, b.rows);
    };
    await checkAlignment(25);
    assert.equal(await cards.first().locator('thead th').first().innerText(), 'Ngày');
    assert.equal(await rows(1).first().locator('td').first().innerText(), dateText + '-28');
    assert.match(await cards.first().locator('h3').innerText(), /27 điểm/);
    assert.match(await cards.last().locator('h3').innerText(), /28 điểm/);
    assert.equal(await rows(1).nth(2).locator('td').nth(1).innerText(), '—');
    assert.equal(await rows(1).nth(2).locator('td').nth(3).innerText(), '—', 'chưa nhập khác với đã huỷ');
    assert.equal(await rows(2).nth(2).locator('td').nth(1).innerText(), '15.00');
    assert.match(await rows(2).first().innerText(), /Loại bỏ/);
    const note = rows(1).first().getByText('Bị loại ở Mức 2', { exact: true });
    assert.deepEqual(await note.evaluate(el => {
      const style = getComputedStyle(el);
      return [style.borderWidth, style.backgroundColor];
    }), ['0px', 'rgba(0, 0, 0, 0)']);
    const filter = page.getByRole('group', { name: 'Lọc lần chạy QC', exact: true });
    assert.doesNotMatch(await head.innerText(), /điểm cần xem|Có vi phạm/);
    assert.deepEqual(await filter.getByRole('button').allInnerTexts(), ['Cảnh báo (0)', 'Loại bỏ (1)', 'Tất cả (28)']);
    assert.equal(await filter.locator('button[aria-pressed=true]').innerText(), 'Tất cả (28)');
    await filter.getByRole('button', { name: /Loại bỏ/ }).click();
    await checkAlignment(1);
    assert.equal(await rows(2).first().locator('td').first().innerText(), dateText + '-28');
    await filter.getByRole('button', { name: /Tất cả/ }).click();
    const footer = page.getByRole('navigation', { name: 'Phân trang các lần chạy QC', exact: true });
    const before = footer.getByRole('button', { name: 'Trang trước' });
    const after = footer.getByRole('button', { name: 'Trang sau' });
    const range = footer.getByRole('status');
    assert.equal(await range.innerText(), '1–25 / 28 lần chạy');
    assert.equal(await before.isDisabled(), true);
    assert.equal(await footer.locator('button svg').count(), 2);
    const [left, right] = await Promise.all([range.boundingBox(), after.boundingBox()]);
    assert.ok(Math.abs(left.y + left.height / 2 - right.y - right.height / 2) < 1, 'số điểm và nút phân trang cùng hàng');
    await after.click();
    assert.equal(await range.innerText(), '26–28 / 28 lần chạy');
    assert.equal(await footer.locator('[aria-current="page"]').innerText(), '2 / 2');
    assert.equal(await after.isDisabled(), true);
    await checkAlignment(3);
    assert.equal(await rows(1).last().locator('td').first().innerText(), dateText + '-1');
    const header = await page.locator('main .head').boundingBox();
    assert.ok((await filter.boundingBox()).y >= header.y + header.height, 'tiêu đề trang không che bộ lọc');
    await before.click();
    assert.equal(await range.innerText(), '1–25 / 28 lần chạy');
    await filter.getByRole('button', { name: /Cảnh báo/ }).click();
    assert.equal(await range.innerText(), '0–0 / 0 lần chạy');
    assert.ok(await before.isDisabled() && await after.isDisabled());
    await filter.getByRole('button', { name: /Tất cả/ }).click();
    const cancelled = await page.evaluate(async id => {
      const api = window.qcApi;
      const p = (await api.queryPoints(id, 1)).find(p => p.run_id === '27');
      return api.voidPoint({ data: { pointId: p.id, kind: 'data-entry', reason: 'Đối chiếu sổ phát hiện nhập sai mức 1' } });
    }, testId);
    assert.ok(cancelled.ok, JSON.stringify(cancelled.error));
    await rows(1).nth(1).getByText('Đã huỷ', { exact: true }).waitFor();
    assert.equal(await rows(1).nth(2).locator('td').nth(3).innerText(), '—');
    await cards.first().getByText('26 điểm', { exact: true }).waitFor();
    assert.equal(await range.innerText(), '1–25 / 28 lần chạy');
    await checkAlignment(25);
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
    const summary = page.locator('.wg-rule-summary');
    await summary.getByText(/12x/).waitFor();
    assert.doesNotMatch(await summary.innerText(), /10x/);
    const editRules = summary.getByRole('button', { name: 'Cấu hình xét nghiệm', exact: true });
    assert.equal(await editRules.getAttribute('title'), 'Chỉnh sửa luật áp dụng cho xét nghiệm này');
    assert.equal(await editRules.innerText(), '');
    assert.ok(await editRules.evaluate(button => {
      const last = button.closest('.wg-rule-summary').querySelectorAll('.pill');
      const rule = last[last.length - 1].getBoundingClientRect();
      const icon = button.querySelector('svg').getBoundingClientRect();
      return getComputedStyle(button).borderWidth === '0px' && icon.left > rule.right
        && Math.abs(icon.top + icon.height / 2 - rule.top - rule.height / 2) < 1;
    }), 'Bút chì không viền nằm ngay sau luật cuối');
    await page.getByRole('heading', { name: 'Bảng điểm QC', exact: true }).waitFor();
    await page.locator('.wg-table').nth(5).waitFor();
    const originalSize = page.viewportSize();
    await resizeAndWaitForLayout(page, 1920, 960);
    const tops = await page.locator('.wg-point-grid .wg-table').evaluateAll(tables => tables.map(table => table.getBoundingClientRect().top));
    assert.deepEqual(tops, [tops[0], tops[0], tops[0], tops[3], tops[3], tops[3]]);
    assert.ok(tops[3] > tops[0]);
    if (originalSize) await resizeAndWaitForLayout(page, originalSize.width, originalSize.height);
    const counter = await countIpcCalls(app, [
      'westgard:analyzeLevel', 'westgard:listTestSummaries', 'westgard:listRuleSettings', 'config:listTestLevels',
    ]);
    // Đổi nhiều luật chỉ là nháp. Kiểm tra phạm vi và hai cách huỷ.
    const history = () => page.evaluate(async () => (await window.qcApi.queryActivity({ type: 'Sửa cấu hình luật Westgard' })).data.filteredCount);
    const editor = page.locator('.wg-config');
    const click = name => editor.getByRole('button', { name, exact: true }).click();
    const edit = () => editRules.click();
    const mode = id => editor.getByRole('combobox', { name: 'Hành động ' + id, exact: true });
    const list = editor.locator('.wg-rule-scroll');
    await edit();
    await page.waitForFunction(() => {
      const rect = document.querySelector('.modal-bg[data-placement="right"] .wg-config')?.getBoundingClientRect();
      return rect && Math.abs(rect.right - innerWidth) < 1 && rect.height === innerHeight;
    });
    assert.ok(await summary.isVisible());
    await click('Đóng hộp thoại');
    await editor.waitFor({ state: 'hidden' });
    await edit();
    assert.equal(await editor.locator('tbody tr').count(), 13);
    assert.equal(await editor.getByRole('navigation').count(), 0);
    const header = list.locator('th').first();
    const top = (await header.boundingBox()).y;
    await list.evaluate(el => { el.scrollTop = el.scrollHeight; });
    await mode('2of3-2s').scrollIntoViewIfNeeded();
    assert.ok(Math.abs((await header.boundingBox()).y - top) < 1);
    assert.ok((await mode('2of3-2s').boundingBox()).y < (await editor.locator('.modal-f').boundingBox()).y);
    assert.deepEqual(await editor.locator('thead th').allTextContents(), ['Luật Westgard', 'Mặc định', 'Thiết lập riêng']);
    assert.equal(await page.locator('.wg-setup-panel').getByRole('button', { name: 'Cấu hình chung' }).count(), 0);
    assert.equal(await page.evaluate(() => typeof window.qcApi.saveRuleSettings), 'undefined');
    await mode('2-2s').selectOption('reject');
    assert.equal(await editor.locator('.wg-rule-delta').count(), 1);
    await click('Huỷ');
    await click('Bỏ thay đổi');
    assert.doesNotMatch(await summary.innerText(), /10x/);
    await edit();
    assert.equal(await mode('2-2s').inputValue(), '');
    await mode('10x').selectOption('reject');
    assert.equal(await editor.locator('.wg-rule-delta').count(), 1);
    await mode('12x').selectOption('inactive');
    assert.equal(await editor.locator('.wg-rule-delta').count(), 2);
    assert.equal(await mode('10x').inputValue(), 'reject');
    const offset = await list.evaluate(el => el.scrollTop);
    await page.keyboard.press('Escape');
    await click('Tiếp tục sửa');
    await click('Đóng hộp thoại');
    await click('Tiếp tục sửa');
    await page.mouse.click(8, 8);
    await click('Tiếp tục sửa');
    assert.equal(await mode('12x').inputValue(), 'inactive');
    assert.equal(await list.evaluate(el => el.scrollTop), offset);
    assert.equal(await history(), 0);
    await click('Xem thay đổi');
    assert.equal(await editor.locator('tbody tr').count(), 2);
    assert.equal(await history(), 0);
    await click('Lưu cho QC sáu mức');
    await summary.getByText(/10x/).waitFor();
    assert.match(await summary.innerText(), /2 luật đặt riêng/);
    assert.doesNotMatch(await summary.innerText(), /12x/);
    assert.equal(await history(), 1);
    await page.waitForFunction(() => !document.querySelector('.wg-export-actions button').disabled);
    assert.deepEqual(await counter.read(), {
      'westgard:analyzeLevel': 6, 'westgard:listTestSummaries': 1,
      'westgard:listRuleSettings': 1, 'config:listTestLevels': 0,
    });
    await page.getByRole('button', { name: 'Xu hướng CUSUM', exact: true }).click();
    await page.locator('.wgCusumMulti').waitFor();
    await page.getByRole('combobox', { name: 'Cách xem biểu đồ CUSUM' }).selectOption('levels');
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
    await edit();
    await click('Bỏ thiết lập riêng');
    await click('Đưa vào bản nháp');
    assert.equal(await mode('10x').inputValue(), '');
    assert.equal(await history(), 1);
    await click('Xem thay đổi');
    await click('Lưu cho QC sáu mức');
    await page.locator('main .alert[role=alert]', { hasText: 'Chưa cập nhật được danh mục nội kiểm' }).waitFor();
    assert.equal(await page.locator('.wg-export-actions button:disabled').count(), 2);
    await page.getByRole('button', { name: 'Thử lại' }).click();
    await page.locator('.wg-table').nth(5).waitFor();
    assert.doesNotMatch(await summary.innerText(), /10x/);
    assert.match(await summary.innerText(), /12x/);
    assert.doesNotMatch(await summary.innerText(), /luật đặt riêng/);
    assert.equal(await history(), 2);
    assert.deepEqual(errors, []);
  } finally {
    await app.close();
  }
});

test('Westgard: lọc ngày LJ và CUSUM độc lập, giữ cộng dồn và không gọi lại engine', { timeout: 90_000 }, async () => {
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
    const ljPeriod = filter.getByRole('combobox', { name: 'Chọn khoảng ngày' });
    const from = filter.getByRole('textbox', { name: 'Từ ngày', exact: true });
    const to = filter.getByRole('textbox', { name: 'Đến ngày', exact: true });
    await filter.waitFor();
    assert.equal(await ljPeriod.inputValue(), '30');
    assert.equal(await filter.getByRole('textbox').count(), 0);
    await page.getByRole('heading', { name: 'Bảng điểm QC', exact: true }).waitFor();
    const guideName = 'Hướng dẫn nhanh luật Westgard';
    const openGuide = page.locator('.wg-setup-panel .panel-head').getByRole('button', { name: guideName });
    const guide = page.getByRole('dialog', { name: guideName });
    assert.equal(await guide.count(), 0);
    const before = await page.locator('.wg-lj-heading').boundingBox();
    await openGuide.click();
    await page.waitForFunction(() => {
      const rect = document.querySelector('.modal-bg[data-placement="right"] .wg-guide')?.getBoundingClientRect();
      return rect && Math.abs(rect.right - innerWidth) < 1 && rect.height === innerHeight;
    });
    assert.equal(await guide.locator('tbody tr').count(), 13);
    assert.match(await guide.locator('.modal-heading').innerText(), /Glucose E2E/);
    assert.equal(await guide.locator('select, input').count(), 0);
    const scroll = guide.locator('.wg-rule-scroll');
    const header = scroll.locator('th').first();
    const top = (await header.boundingBox()).y;
    await scroll.evaluate(el => { el.scrollTop = el.scrollHeight; });
    assert.ok(Math.abs((await header.boundingBox()).y - top) < 1);
    await page.keyboard.press('Escape');
    await guide.waitFor({ state: 'hidden' });
    assert.equal(await openGuide.evaluate(el => el === document.activeElement), true);
    assert.equal((await page.locator('.wg-lj-heading').boundingBox()).y, before.y);
    await openGuide.click();
    await page.setViewportSize({ width: 390, height: 780 });
    await guide.locator('.wg-rule-caption').first().waitFor();
    assert.ok(await scroll.evaluate(el => el.scrollWidth === el.clientWidth &&
      Array.from(el.querySelectorAll('tbody tr')).every(row =>
        row.lastElementChild.getBoundingClientRect().bottom <= row.getBoundingClientRect().bottom + 1)),
    'Trên màn hình hẹp, gợi ý xử lý nằm trọn trong từng hàng');
    await page.setViewportSize({ width: 1440, height: 1000 });
    await guide.getByRole('button', { name: 'Đóng hộp thoại' }).click();
    await guide.waitFor({ state: 'hidden' });
    assert.ok((await page.locator('.wg-lj-heading').boundingBox()).height <= 60, 'header trên desktop chỉ cao một hàng điều khiển');
    await ljPeriod.selectOption('custom');
    assert.equal(await from.inputValue(), baseline.ranges[30].split('-').reverse().join('/'));
    assert.equal(await to.inputValue(), baseline.today.split('-').reverse().join('/'));
    await ljPeriod.selectOption('all');
    assert.equal(await filter.getByRole('textbox').count(), 0);
    await ljPeriod.selectOption('90');
    await ljPeriod.selectOption('custom');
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
    const eventText = /Hiệu chuẩn ngày [\d/]+ · Sau lần chạy QC 1 · Glucose E2E · Calibrator lô CAL-IN · Thực hiện: KTV E2E/;
    assert.match(text, /● Đạt\s+▲ Cảnh báo\s+■ Loại bỏ\s+○ Không tính thống kê\s+┆ Sự kiện máy/);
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
    assert.doesNotMatch(pdf.html, /Vạch đứt là sự kiện máy/);
    assert.deepEqual([...pdf.html.matchAll(/<span class="(?:ok|warn|rej|excluded|event)">([^<]+)<\/span>/g)].map(m => m[1]),
      ['Đạt', 'Cảnh báo', 'Loại bỏ', 'Không tính thống kê', 'Sự kiện máy']);
    assert.ok(pdf.html.includes(baseline.first.split('-').reverse().join('/')));
    assert.ok(!pdf.html.includes(baseline.previous.split('-').reverse().join('/')));
    assert.match(pdf.html, /data:image\/png;base64/);
    const image = sheet.getImages().find(image => image.range.br.col === 13);
    assert.ok(image, 'Biểu đồ trải hết 13 cột của bảng Westgard');
    assert.ok(pdf.html.includes(book.getImage(image.imageId).buffer.toString('base64')), 'Excel và PDF dùng cùng ảnh biểu đồ');
    for (const days of [7, 14, 30, 60, 90]) {
      await ljPeriod.selectOption(String(days));
      assert.equal(await filter.getByRole('textbox').count(), 0);
      await ljPeriod.selectOption('custom');
      assert.equal(await from.inputValue(), baseline.ranges[days].split('-').reverse().join('/'));
      assert.equal(await to.inputValue(), baseline.today.split('-').reverse().join('/'));
    }
    await page.locator('.wg-table tr', { hasText: '5.44' }).waitFor();
    // Lỗi khoảng ngày gắn vào ô, không cho xuất một phạm vi ngược.
    await from.fill(baseline.first.split('-').reverse().join('/'));
    await from.press('Enter');
    await to.fill(baseline.previous.split('-').reverse().join('/'));
    await to.press('Enter');
    await to.locator('xpath=..').locator('input[aria-invalid="true"]').waitFor();
    assert.equal(await page.getByRole('button', { name: 'Xuất Excel', exact: true }).isDisabled(), true);
    await ljPeriod.selectOption('30');
    await ljPeriod.selectOption('custom');
    await from.fill('01/01/1901');
    await from.press('Enter');
    await to.fill('02/01/1901');
    await to.press('Enter');
    await page.getByText('Không có điểm QC trong khoảng ngày đã chọn', { exact: true }).first().waitFor();
    await ljPeriod.selectOption('90');
    await ljPeriod.selectOption('custom');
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
    const cusumFilter = page.getByRole('group', { name: 'Khoảng ngày CUSUM', exact: true });
    const cusumFrom = cusumFilter.getByRole('textbox', { name: 'Từ ngày' });
    const cusumTo = cusumFilter.getByRole('textbox', { name: 'Đến ngày' });
    const cusumPeriod = cusumFilter.getByRole('combobox', { name: 'Chọn khoảng ngày' });
    assert.equal(await cusumPeriod.inputValue(), 'all');
    assert.equal(await cusumFilter.getByRole('textbox').count(), 0);
    const cusumView = page.getByRole('combobox', { name: 'Cách xem biểu đồ CUSUM' });
    assert.equal(await cusumView.inputValue(), 'summary');
    await cusumView.selectOption('levels');
    assert.equal(await summaryNote.count(), 0);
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
    await cusumPeriod.selectOption('custom');
    await cusumFrom.fill(baseline.first.split('-').reverse().join('/'));
    await cusumFrom.press('Enter');
    await cusumChart.hover({ position: { x: 65, y: 60 } });
    const filteredTip = await cusumChart.getAttribute('title');
    assert.ok(filteredTip.includes(baseline.first.split('-').reverse().join('/')));
    assert.ok(filteredTip.includes('CUSUM+: ' + expectedCusum.cPos[1].toFixed(2)));
    assert.ok(filteredTip.includes('CUSUM−: ' + expectedCusum.cNeg[1].toFixed(2)));
    assert.ok(filteredTip.includes('Điểm không tham gia tính CUSUM'));
    await cusumView.selectOption('summary');
    await page.locator('.wgCusumMulti').waitFor();
    assert.equal(await cusumFrom.inputValue(), baseline.first.split('-').reverse().join('/'));
    await cusumTo.fill(baseline.previous.split('-').reverse().join('/'));
    await cusumTo.press('Enter');
    await page.getByText('Khoảng ngày chưa hợp lệ', { exact: true }).waitFor();
    assert.equal(await page.locator('.wgCusumMulti').count(), 0);
    await cusumPeriod.selectOption('all');
    await cusumPeriod.selectOption('custom');
    await cusumTo.fill('01/01/1901');
    await cusumTo.press('Enter');
    await page.getByText('Không có điểm QC trong khoảng ngày đã chọn', { exact: true }).waitFor();
    await cusumPeriod.selectOption('all');
    await page.locator('.wgCusumMulti').waitFor();
    assert.equal(await notes.count(), 0);
    assert.equal(await summaryNote.count(), 1);
    await page.locator('.wg-multi-panel').first().screenshot({ path: path.join(userDataDir, 'cusum-full-series.png') });
    await cusumPeriod.selectOption('14');
    assert.equal(await cusumFilter.getByRole('textbox').count(), 0);
    await page.getByRole('button', { name: 'Levey-Jennings', exact: true }).click();
    await filter.waitFor();
    assert.equal(await from.inputValue(), baseline.today.split('-').reverse().join('/'));
    await page.getByRole('button', { name: 'Xu hướng CUSUM', exact: true }).click();
    assert.equal(await cusumPeriod.inputValue(), '14');
    await cusumPeriod.selectOption('custom');
    assert.equal(await cusumFrom.inputValue(), baseline.ranges[14].split('-').reverse().join('/'));
    await cusumPeriod.selectOption('all');
    await page.getByRole('button', { name: 'Levey-Jennings', exact: true }).click();
    await ljPeriod.selectOption('90');
    await ljPeriod.selectOption('custom');
    for (const width of [1440, 1050, 720]) {
      await page.setViewportSize({ width, height: 1000 });
      await page.waitForFunction(() => document.querySelector('.wg-date-filter').getBoundingClientRect().right <= innerWidth);
    }
    await page.setViewportSize({ width: 1440, height: 1000 });
    await page.locator('.wg-multi-panel').first().screenshot({ path: path.join(userDataDir, 'westgard-date-filter.png') });
    assert.equal((await calls.read())['westgard:analyzeLevel'], 0, 'lọc ngày và đổi chế độ chỉ dùng kết quả đã tải');
    const after = await page.evaluate((id) => Promise.all([1, 2].map((level) => window.qcApi.analyzeLevel(id, level))), seeded.testId);
    assert.deepEqual(after, baseline.analysis);
    // Xét nghiệm chỉ có một mức vẫn dùng được bộ lọc ngày.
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
    await cusumPeriod.selectOption('7');
    await cusumPeriod.selectOption('custom');
    assert.equal(await cusumFrom.inputValue(), baseline.ranges[7].split('-').reverse().join('/'));
    await page.locator('canvas.cusumChart').waitFor();
    assert.equal(await notes.count(), 1);
    assert.equal(await cusumView.count(), 0);
    assert.deepEqual(errors, []);
    console.log(`Ảnh bộ lọc ngày: ${userDataDir}`);
  } catch (error) {
    await page.screenshot({ path: path.join(userDataDir, 'westgard-date-filter-failed.png') });
    console.log(`Ảnh kiểm tra khi lỗi: ${userDataDir}`);
    throw error;
  } finally { await app.close(); }
});
