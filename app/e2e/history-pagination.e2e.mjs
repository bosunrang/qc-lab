// Khung chi tiết lô ở Cấu hình chung → Lịch sử dữ liệu chỉ vẽ trang đang xem.
import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';
import { ADMIN, bootstrapAndLogin, launchApp, openPage, seedOperationalTest } from './helpers.mjs';

async function waitForDrawer(dialog) {
  await dialog.waitFor();
  await dialog.evaluate((el) => Promise.all(el.getAnimations().map((animation) => animation.finished)));
}

test('lịch sử lô xếp mới đến cũ trong từng mức và lọc mức ở phía trên bên phải', { timeout: 120_000 }, async () => {
  const { app, page, errors, userDataDir } = await launchApp();
  try {
    await bootstrapAndLogin(page);
    const seeded = await seedOperationalTest(page);
    const other = await page.evaluate((instrumentId) => window.qcApi.saveTest({ data: {
      name: 'Xét nghiệm đổi bộ lọc', instrumentId, unit: 'mmol/L',
    } }), seeded.instrumentId);
    assert.equal(other.ok, true);
    await page.evaluate(async ({ instrumentId, otherId }) => {
      const api = window.qcApi;
      const must = result => { if (!result.ok) throw new Error(result.error.message); return result.data; };
      const ast = must(await api.saveTest({ data: { name: 'AST', instrumentId, unit: 'U/L' } }));
      must(await api.savePanel({ data: { name: 'Panel bổ sung', instrumentId, testIds: [ast.id, otherId] } }));
      must(await api.saveTest({ data: { name: 'Ngoài panel', instrumentId, unit: 'U/L' } }));
    }, { instrumentId: seeded.instrumentId, otherId: other.data.id });
    const secondId = await page.evaluate(async () => {
      const api = window.qcApi;
      const must = result => { if (!result.ok) throw new Error(result.error.message); return result.data; };
      const machine = must(await api.saveInstrument({ data: { name: 'Máy thứ hai' } }));
      const alt = must(await api.saveTest({ data: { name: 'ALT', instrumentId: machine.id, unit: 'U/L' } }));
      must(await api.savePanel({ data: { name: 'Panel duy nhất', instrumentId: machine.id, testIds: [alt.id] } }));
      const glucose = must(await api.saveTest({ data: { name: 'Glucose E2E', instrumentId: machine.id, unit: 'mmol/L' } }));
      const lot = must(await api.saveLot({ data: { lotNo: 'MAY-2', level: 1 } }));
      must(await api.saveTestLevel({ testId: glucose.id, data: { level: 1, mean: 7, sd: 0.3, qcLotId: lot.id } }));
      const third = must(await api.saveInstrument({ data: { name: 'Máy chưa có panel' } }));
      must(await api.saveTest({ data: { name: 'Glucose E2E', instrumentId: third.id, unit: 'mmol/L' } }));
      return machine.id;
    });
    // Giả lập lịch sử cũ không theo ngày để kiểm tra thứ tự trình bày độc lập
    // với thứ tự lưu, gồm cả mốc trùng ngày và mốc không xác định ngày mở.
    await app.evaluate(({ ipcMain }, testId) => {
      const original = ipcMain._invokeHandlers.get('config:listTestLevels');
      ipcMain._invokeHandlers.set('config:listTestLevels', async (...args) => {
        const levels = await original(...args);
        if (args[1] !== testId) return levels;
        return levels.map((level) => ({ ...level, mean_sd_history_json: JSON.stringify([
          { qcLotId: 'khong-ngay', lot: `M${level.level}-khong-ngay`, mean: 1, sd: 0.1 },
          { qcLotId: 'thang-9', lot: `M${level.level}-thang-9`, effectiveFrom: '2026-09-01', mean: 2, sd: 0.1 },
          { qcLotId: level.qc_lot_id, lot: `E2E-${level.level}A`, effectiveFrom: '2026-10-01', mean: 3, sd: 0.1 },
          { qcLotId: 'thang-8', lot: `M${level.level}-thang-8`, effectiveFrom: '2026-08-01', mean: 4, sd: 0.1 },
          { qcLotId: level.qc_lot_id, lot: `E2E-${level.level}A`, effectiveFrom: '2026-10-01', mean: 6, sd: 0.1 },
        ]) }));
      });
    }, seeded.testId);
    await openPage(page, 'Cấu hình chung');
    await page.getByRole('button', { name: 'Lịch sử dữ liệu', exact: true }).click();
    const rows = page.locator('.history-table tbody tr');
    const machine = page.getByRole('combobox', { name: 'Máy xét nghiệm', exact: true });
    await machine.selectOption(seeded.instrumentId);
    await rows.nth(11).waitFor();
    assert.deepEqual(await rows.locator('td:first-child').allTextContents(), Array.from({ length: 12 }, (_, i) => String(i + 1)));
    assert.deepEqual(await rows.locator('td:nth-child(2)').allTextContents(), [
      ...Array(6).fill('M1'), ...Array(6).fill('M2'),
    ]);
    const lots = await rows.locator('td:nth-child(3) b').allTextContents();
    for (const level of [1, 2]) {
      assert.deepEqual(lots.slice((level - 1) * 6, level * 6), [
        `E2E-${level}A`, `E2E-${level}A`, `E2E-${level}A`,
        `M${level}-thang-9`, `M${level}-thang-8`, `M${level}-khong-ngay`,
      ]);
    }
    assert.deepEqual(await rows.locator('td:nth-child(4)').allTextContents(), [
      '5.00', '6.00', '3.00', '2.00', '4.00', '1.00',
      '15.00', '6.00', '3.00', '2.00', '4.00', '1.00',
    ], 'trùng ngày ưu tiên mốc ghi sau');
    const filter = page.getByRole('combobox', { name: 'Lọc theo mức QC' });
    assert.deepEqual(await filter.locator('option').allTextContents(), ['Tất cả mức', 'Mức 1', 'Mức 2']);
    await filter.selectOption('2');
    assert.equal(await filter.inputValue(), '2');
    assert.deepEqual(await rows.locator('td:nth-child(2)').allTextContents(), Array(6).fill('M2'));
    assert.deepEqual(await rows.locator('td:first-child').allTextContents(), ['1', '2', '3', '4', '5', '6'], 'đánh số lại sau khi lọc mức');
    assert.deepEqual(await rows.locator('td:nth-child(3) b').allTextContents(), lots.slice(6));
    await filter.selectOption('1');
    assert.deepEqual(await rows.locator('td:nth-child(2)').allTextContents(), Array(6).fill('M1'));
    const assayPicker = page.getByRole('combobox', { name: 'Tìm xét nghiệm', exact: true });
    const panel = page.getByRole('combobox', { name: 'Panel QC', exact: true });
    assert.equal(await panel.inputValue(), '');
    assert.equal(await machine.inputValue(), seeded.instrumentId);
    assert.equal(await assayPicker.inputValue(), 'Glucose E2E');
    await panel.selectOption({ label: 'Panel bổ sung' });
    assert.equal(await assayPicker.inputValue(), 'AST');
    assert.equal(await filter.inputValue(), '');
    await assayPicker.click();
    assert.deepEqual(await page.getByRole('listbox').getByRole('option').allTextContents(), ['AST', 'Xét nghiệm đổi bộ lọc']);
    await assayPicker.press('Escape');
    await panel.selectOption('');
    await assayPicker.fill('ngoai panel');
    await page.getByRole('listbox').getByRole('option', { name: 'Ngoài panel' }).click();
    await panel.selectOption({ label: 'Panel E2E' });
    await rows.nth(11).waitFor();
    assert.equal(await assayPicker.inputValue(), 'Glucose E2E');
    await filter.selectOption('1');
    await panel.selectOption('');
    assert.equal(await assayPicker.inputValue(), 'Glucose E2E');
    assert.equal(await filter.inputValue(), '');
    await panel.selectOption({ label: 'Panel E2E' });
    await filter.selectOption('1');
    await machine.selectOption(secondId);
    assert.ok(await panel.isVisible() && await panel.isEnabled());
    assert.deepEqual(await panel.locator('option').allTextContents(), ['Tất cả panel', 'Panel duy nhất']);
    await rows.getByText('MAY-2', { exact: true }).waitFor();
    assert.equal(await rows.count(), 1);
    assert.equal(await filter.inputValue(), '');
    assert.deepEqual(await filter.locator('option').allTextContents(), ['Tất cả mức', 'Mức 1']);
    await assayPicker.click();
    const names = await page.getByRole('listbox').getByRole('option').allTextContents();
    assert.deepEqual(names.sort(), ['ALT', 'Glucose E2E']);
    await assayPicker.press('Escape');
    await panel.selectOption({ label: 'Panel duy nhất' });
    assert.equal(await assayPicker.inputValue(), 'ALT');
    await machine.selectOption({ label: 'Máy chưa có panel' });
    assert.ok(await panel.isVisible() && await panel.isDisabled());
    assert.equal(await panel.inputValue(), '');
    assert.equal(await assayPicker.inputValue(), 'Glucose E2E');
    await machine.selectOption(seeded.instrumentId);
    await rows.nth(11).waitFor();
    assert.equal(await panel.inputValue(), '', 'Đổi máy trở về Tất cả panel');
    await filter.selectOption('1');
    await assayPicker.fill('Xét nghiệm đổi bộ lọc');
    await page.getByRole('listbox').getByRole('option').first().click();
    await assayPicker.fill('M1-thang-9');
    await page.getByRole('listbox').getByRole('option', { name: 'Glucose E2E' }).click();
    await rows.nth(11).waitFor();
    assert.equal(await filter.inputValue(), '', 'đổi xét nghiệm trở về tất cả mức');
    await filter.selectOption('2');
    await filter.selectOption('');
    assert.equal(await rows.count(), 12);
    for (const width of [700, 390]) {
      await page.setViewportSize({ width, height: 900 });
      for (const field of [machine, panel, assayPicker, filter]) {
        const box = await field.boundingBox();
        assert.ok(box.x >= 0 && box.x + box.width <= width, `bộ lọc vừa màn hình ${width}px`);
      }
    }
    await page.setViewportSize({ width: 1920, height: 900 });
    const sizes = await Promise.all([machine, panel, assayPicker].map(field => field.boundingBox()));
    assert.deepEqual(sizes.map(box => box.width), [195, 215, 293]);
    assert.ok(sizes.every(box => box.height === 36));
    await page.setViewportSize({ width: 1366, height: 900 });
    const filterBox = await filter.boundingBox();
    const selectorBox = await assayPicker.boundingBox();
    const machineBox = await machine.boundingBox();
    const panelBox = await panel.boundingBox();
    assert.ok(machineBox.x + machineBox.width < panelBox.x && Math.abs(machineBox.y - panelBox.y) < 1);
    assert.ok(panelBox.x + panelBox.width < selectorBox.x && Math.abs(panelBox.y - selectorBox.y) < 1);
    assert.ok(filterBox.x > selectorBox.x + selectorBox.width, 'bộ lọc nằm bên phải ô xét nghiệm');
    assert.ok(Math.abs(filterBox.y - selectorBox.y) < 1, 'bộ lọc thẳng hàng với ô xét nghiệm');
    await page.locator('.target-matrix-panel').screenshot({ path: path.join(userDataDir, 'history-lot-order-filter.png') });
    const detailButton = rows.first().getByRole('button', { name: 'Xem chi tiết mức 1, lô E2E-1A', exact: true });
    assert.equal(await detailButton.getAttribute('title'), 'Xem chi tiết');
    assert.equal(await detailButton.innerText(), '');
    assert.equal((await detailButton.locator('svg').boundingBox()).width, 16);
    await detailButton.press('Enter');
    const drawer = page.locator('.rcfg-history-detail-modal');
    await waitForDrawer(drawer);
    assert.deepEqual(await drawer.boundingBox(), { x: 366, y: 0, width: 1000, height: 900 });
    assert.equal(await detailButton.getAttribute('aria-expanded'), 'true');
    assert.deepEqual(await page.locator('.hist-meansd-table tbody td:nth-child(3)').allTextContents(), [
      '5.00', '6.00', '3.00',
    ], 'chi tiết giữ cùng thứ tự các mốc của lô');
    await page.keyboard.press('Escape');
    await drawer.waitFor({ state: 'hidden' });
    assert.equal(await detailButton.evaluate((el) => el === document.activeElement), true);
    await detailButton.click();
    await waitForDrawer(drawer);
    await page.mouse.click(100, 300);
    await drawer.waitFor({ state: 'hidden' });
    assert.equal(await detailButton.getAttribute('aria-expanded'), 'false');
    assert.equal(await detailButton.evaluate((el) => el === document.activeElement), true);
    console.log(`Ảnh lịch sử lô và bộ lọc: ${userDataDir}`);
    assert.deepEqual(errors, []);
  } finally {
    await app.close();
  }
});

test('chi tiết lô xếp điểm mới nhất trước, cùng ngày lần chạy sau trước, rồi phân trang', { timeout: 180_000 }, async () => {
  const { app, page, errors } = await launchApp();
  try {
    await page.setViewportSize({ width: 1366, height: 900 });
    await bootstrapAndLogin(page);
    const seeded = await seedOperationalTest(page);
    const added = await page.evaluate(async (testId) => {
      let ok = 0;
      const dates = [];
      for (let i = 0; i < 130; i++) {
        const d = new Date(); d.setDate(d.getDate() - i);
        const date = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
        dates.push(date);
        const result = await window.qcApi.addPoint({ data: { testId, level: 1, date, runId: `${date}-1`, val: 5 + ((i % 5) - 2) * 0.05 } });
        if (result.ok) ok++;
      }
      // Chạy 10 phải đứng trước 2; không xếp mã lần chạy như chuỗi chữ.
      for (const run of [2, 10]) {
        const date = dates[0];
        const result = await window.qcApi.addPoint({ data: { testId, level: 1, date, runId: `${date}-${run}`, val: 5 } });
        if (result.ok) ok++;
      }
      return { ok, dates };
    }, seeded.testId);
    assert.equal(added.ok, 132);

    await openPage(page, 'Cấu hình chung');
    await page.getByRole('button', { name: 'Lịch sử dữ liệu' }).click();
    await page.locator('tr', { hasText: 'E2E-1A' }).getByRole('button', { name: 'Chi tiết' }).first().click();
    const dialog = page.locator('.rcfg-history-detail-modal');
    await dialog.getByText('Điểm QC đã nhập (132)').waitFor();
    await waitForDrawer(dialog);
    const scroll = dialog.locator('.history-points-block .history-detail-scroll');
    const fixed = dialog.locator('.modal-h, .history-meansd-block, .history-points-toolbar, .hist-points-table th:first-child, .table-pagination');
    const positions = () => fixed.evaluateAll((nodes) => nodes.map((el) => el.getBoundingClientRect().top));
    const before = await positions();
    assert.equal(before.length, 5);
    assert.ok(await scroll.evaluate((el) => { el.scrollTop = 500; return el.scrollTop > 0; }));
    assert.deepEqual(await positions(), before, 'cuộn điểm giữ nguyên tiêu đề, Mean/SD, bộ lọc, hàng cột và phân trang');
    const rows = dialog.locator('.hist-points-table tbody tr');
    const pager = dialog.getByRole('navigation', { name: 'Phân trang điểm QC' });
    const range = pager.getByRole('status');
    const current = pager.locator('[aria-current="page"]');
    const prev = pager.getByRole('button', { name: 'Trang trước' });
    const next = pager.getByRole('button', { name: 'Trang sau' });
    assert.equal(await pager.getByRole('combobox').count(), 0);
    assert.equal(await pager.getByRole('button').count(), 2);
    assert.equal(await pager.locator('button svg').count(), 2);
    assert.equal(await rows.count(), 50);
    assert.equal(await range.innerText(), '1–50 / 132 điểm');
    assert.equal(await current.innerText(), '1 / 3');
    assert.equal(await prev.isDisabled(), true);
    const controls = await Promise.all([range.boundingBox(), prev.boundingBox(), current.boundingBox(), next.boundingBox()]);
    const centers = controls.map((box) => box.y + box.height / 2);
    assert.ok(Math.max(...centers) - Math.min(...centers) < 1, 'khoảng điểm và nút chuyển trang nằm cùng hàng');
    assert.equal(controls[1].width, 32);
    assert.ok(controls[1].x - controls[0].x > (await pager.boundingBox()).width / 2);
    assert.deepEqual((await rows.locator('td:nth-child(3)').allTextContents()).slice(0, 3),
      [10, 2, 1].map((run) => `${added.dates[0]}-${run}`));
    const dates = rows.locator('td:nth-child(2)');
    const allDates = await dates.allTextContents();
    await next.click();
    assert.equal(await scroll.evaluate((el) => el.scrollTop), 0, 'sang trang đưa danh sách về đầu');
    assert.equal(await range.innerText(), '51–100 / 132 điểm');
    assert.equal(await current.innerText(), '2 / 3');
    assert.equal(await rows.count(), 50);
    assert.equal(await rows.first().locator('td:first-child').innerText(), '51');
    allDates.push(...await dates.allTextContents());
    await next.click();
    assert.equal(await next.isDisabled(), true);
    assert.equal(await range.innerText(), '101–132 / 132 điểm');
    assert.equal(await current.innerText(), '3 / 3');
    assert.equal(await rows.count(), 32);
    assert.equal(await rows.first().locator('td:first-child').innerText(), '101');
    assert.equal(await rows.last().locator('td:first-child').innerText(), '132');
    allDates.push(...await dates.allTextContents());
    assert.deepEqual(allDates, [added.dates[0], added.dates[0], ...added.dates].map((date) => date.split('-').reverse().join('/')),
      'thứ tự mới đến cũ liên tục qua ba trang, không thiếu hoặc lặp điểm');
    await prev.click();
    assert.equal(await range.innerText(), '51–100 / 132 điểm');
    const filter = dialog.getByRole('group', { name: 'Lọc kết luận QC' });
    const passed = filter.getByRole('button', { name: 'Đạt', exact: true });
    await passed.click();
    assert.equal(await range.innerText(), '1–50 / 132 điểm', 'đổi bộ lọc về trang đầu');
    await dialog.getByText('Điểm QC đã nhập (132/132)', { exact: true }).waitFor();
    await next.click();
    assert.equal(await passed.getAttribute('aria-pressed'), 'true');
    assert.equal(await current.innerText(), '2 / 3');
    await filter.getByRole('button', { name: 'Loại', exact: true }).click();
    await dialog.getByText('Không có điểm QC phù hợp', { exact: true }).waitFor();
    assert.equal(await rows.count(), 0);
    assert.equal(await range.innerText(), '0–0 / 0 điểm');
    assert.equal(await current.innerText(), '1 / 1');
    assert.equal((await pager.boundingBox()).y, before.at(-1), 'giữ chân bảng tại đáy khi danh sách rỗng');
    await dialog.getByText('Điểm QC đã nhập (0/132)', { exact: true }).waitFor();
    await filter.getByRole('button', { name: 'Tất cả', exact: true }).click();
    assert.equal(await range.innerText(), '1–50 / 132 điểm');
    assert.equal(await rows.first().locator('td').nth(2).innerText(), `${added.dates[0]}-10`);
    await page.setViewportSize({ width: 390, height: 820 });
    assert.equal(await pager.evaluate((el) => el.scrollWidth <= el.clientWidth), true, 'thanh phân trang vừa khung hẹp');
    await next.click();
    assert.equal(await range.innerText(), '51–100 / 132 điểm');
    await page.keyboard.press('Escape');
    await dialog.waitFor({ state: 'hidden' });
    assert.deepEqual(errors, []);
  } finally {
    await app.close();
  }
});

test('chi tiết lịch sử hiện kết luận cả lần chạy từ Westgard, giữ Z và tự cập nhật điểm mới', { timeout: 120_000 }, async () => {
  const { app, page, errors, userDataDir } = await launchApp();
  try {
    await page.setViewportSize({ width: 1366, height: 900 });
    await bootstrapAndLogin(page);
    const seeded = await seedOperationalTest(page);
    await page.evaluate(async (testId) => {
      for (let n = 1; n <= 4; n++) {
        const date = `2026-10-0${n}`;
        const saved = await window.qcApi.addPoint({ data: { testId, level: 1, date, runId: '1', val: 5.24 } });
        if (!saved.ok) throw new Error(saved.error.message);
      }
      const peer = await window.qcApi.addPoint({ data: { testId, level: 2, date: '2026-10-04', runId: '1', val: 15 } });
      if (!peer.ok) throw new Error(peer.error.message);
    }, seeded.testId);
    await openPage(page, 'Cấu hình chung');
    await page.getByRole('button', { name: 'Lịch sử dữ liệu', exact: true }).click();
    await page.locator('tr', { hasText: 'E2E-1A' }).getByRole('button', { name: 'Chi tiết' }).first().click();
    const dialog = page.locator('.rcfg-history-detail-modal');
    await dialog.getByText('Điểm QC đã nhập (4)', { exact: true }).waitFor();
    const pager = dialog.getByRole('navigation', { name: 'Phân trang điểm QC' });
    assert.equal(await pager.getByRole('status').innerText(), '1–4 / 4 điểm');
    assert.equal(await pager.locator('button:disabled').count(), 2);
    assert.equal(await dialog.getByRole('columnheader', { name: 'Kết luận QC', exact: true }).count(), 1);
    assert.equal(await dialog.getByRole('columnheader', { name: 'Z', exact: true }).count(), 1);
    assert.equal(await dialog.getByRole('columnheader', { name: 'Phân loại Z-score' }).count(), 0);
    const latest = dialog.locator('.hist-points-table tbody tr').first();
    assert.deepEqual(await dialog.locator('.hist-points-table thead th').allTextContents(),
      ['STT', 'Ngày', 'Lần chạy', 'Giá trị', 'Z', 'Mean', 'SD', 'Kết luận QC', 'Người thực hiện']);
    assert.equal(await latest.locator('td').last().innerText(), ADMIN.name);
    assert.equal(await latest.locator('td').nth(1).innerText(), '04/10/2026');
    assert.equal(await latest.locator('td').nth(4).innerText(), '+1.20s');
    assert.equal(await latest.locator('td').nth(7).locator('.tag').innerText(), 'Loại');
    await latest.locator('td').nth(7).getByText('4-1s', { exact: true }).waitFor();
    assert.equal(await latest.locator('td').nth(7).locator('.hint').count(), 1, 'điểm tự vi phạm chỉ hiện tên luật, không lặp lý do lần chạy');
    assert.match(await latest.locator('td').nth(7).locator('.tag').getAttribute('title'), /4-1s/);
    const filter = dialog.getByRole('group', { name: 'Lọc kết luận QC' });
    const pointRows = dialog.locator('.hist-points-table tbody tr');
    const fullStats = await dialog.locator('.hist-meansd-table tbody').innerText();
    await filter.getByRole('button', { name: 'Loại', exact: true }).click();
    await dialog.getByText('Điểm QC đã nhập (1/4)', { exact: true }).waitFor();
    assert.equal(await pointRows.count(), 1);
    assert.equal(await latest.locator('td').nth(1).innerText(), '04/10/2026');
    await filter.getByRole('button', { name: 'Đạt', exact: true }).click();
    await dialog.getByText('Điểm QC đã nhập (3/4)', { exact: true }).waitFor();
    assert.deepEqual(await pointRows.locator('td:nth-child(8) .tag').allTextContents(), ['Đạt', 'Đạt', 'Đạt']);
    assert.deepEqual(await pointRows.locator('td:nth-child(2)').allTextContents(), ['03/10/2026', '02/10/2026', '01/10/2026']);
    assert.equal(await dialog.locator('.hist-meansd-table tbody').innerText(), fullStats, 'lọc kết luận không đổi số liệu tích luỹ');
    await filter.getByRole('button', { name: 'Cảnh báo', exact: true }).click();
    await dialog.getByText('Không có điểm QC phù hợp', { exact: true }).waitFor();
    await filter.getByRole('button', { name: 'Tất cả', exact: true }).click();
    assert.equal(await pointRows.count(), 4);
    await dialog.screenshot({ path: path.join(userDataDir, 'history-qc-rules.png') });
    // Đang mở chi tiết mà máy khác nhập điểm thì dữ liệu/kết luận cũng phải cập nhật.
    const saved = await page.evaluate((testId) => window.qcApi.addPoint({ data: { testId, level: 1, date: '2026-10-05', runId: '1', val: 5 } }), seeded.testId);
    assert.equal(saved.ok, true);
    await dialog.getByText('Điểm QC đã nhập (5)', { exact: true }).waitFor();
    assert.equal(await latest.locator('td').nth(1).innerText(), '05/10/2026');
    assert.equal(await latest.locator('td').nth(7).innerText(), 'Đạt');
    await filter.getByRole('button', { name: 'Cảnh báo', exact: true }).click();
    await dialog.getByText('Không có điểm QC phù hợp', { exact: true }).waitFor();
    const warned = await page.evaluate((testId) => window.qcApi.addPoint({ data: { testId, level: 1, date: '2026-10-06', runId: '1', val: 5.45 } }), seeded.testId);
    assert.equal(warned.ok, true);
    await dialog.getByText('Điểm QC đã nhập (1/6)', { exact: true }).waitFor();
    assert.equal(await latest.locator('td').nth(1).innerText(), '06/10/2026');
    assert.equal(await latest.locator('td').nth(7).locator('.tag').innerText(), 'Cảnh báo');
    const toolbarRight = await dialog.locator('.history-points-toolbar').evaluate((el) =>
      el.getBoundingClientRect().right - parseFloat(getComputedStyle(el).paddingRight));
    const filterBox = await filter.boundingBox();
    assert.ok(Math.abs(toolbarRight - filterBox.x - filterBox.width) < 1, 'bộ lọc căn phải trong thanh công cụ');
    const tableBox = await dialog.locator('.hist-points-table').boundingBox();
    assert.ok(tableBox.y >= filterBox.y + filterBox.height, 'bộ lọc không đè lên bảng');
    await dialog.screenshot({ path: path.join(userDataDir, 'history-qc-status-filter.png') });
    await page.setViewportSize({ width: 390, height: 900 });
    assert.deepEqual(await dialog.boundingBox(), { x: 0, y: 0, width: 390, height: 900 });
    assert.ok(await dialog.locator('.history-points-block .history-detail-scroll').evaluate((el) =>
      el.scrollWidth > el.clientWidth), 'bảng cuộn ngang riêng khi cửa sổ hẹp');
    const narrowFilter = await filter.boundingBox();
    assert.ok(narrowFilter.x >= 0 && narrowFilter.x + narrowFilter.width <= 390, 'bộ lọc vừa màn hình hẹp');
    await page.setViewportSize({ width: 1366, height: 900 });
    await filter.getByRole('button', { name: 'Loại', exact: true }).click();
    await dialog.getByRole('button', { name: 'Đóng hộp thoại', exact: true }).click();
    await page.locator('tr', { hasText: 'E2E-2A' }).getByRole('button', { name: 'Chi tiết' }).first().click();
    await dialog.getByText('Điểm QC đã nhập (1)', { exact: true }).waitFor();
    assert.equal(await filter.getByRole('button', { name: 'Tất cả', exact: true }).getAttribute('aria-pressed'), 'true', 'mở lô/mức khác trở về Tất cả');
    const peer = dialog.locator('.hist-points-table tbody tr').first();
    assert.equal(await peer.locator('td').nth(4).innerText(), '+0.00s');
    assert.equal(await peer.locator('td').nth(7).locator('.tag').innerText(), 'Loại');
    await peer.locator('td').nth(7).getByText('Bị loại theo Mức 1', { exact: true }).waitFor();
    assert.match(await peer.locator('td').nth(7).locator('.tag').getAttribute('title'), /Mức 1/);
    await filter.getByRole('button', { name: 'Đạt', exact: true }).click();
    await dialog.getByText('Không có điểm QC phù hợp', { exact: true }).waitFor();
    await filter.getByRole('button', { name: 'Loại', exact: true }).click();
    assert.equal(await pointRows.count(), 1, 'điểm có Z bằng 0 vẫn thuộc Loại do mức khác gây loại lần chạy');
    await dialog.screenshot({ path: path.join(userDataDir, 'history-qc-conclusion.png') });
    console.log(`Ảnh kết luận QC lịch sử: ${path.join(userDataDir, 'history-qc-conclusion.png')}`);
    assert.deepEqual(errors, []);
  } finally {
    await app.close();
  }
});
