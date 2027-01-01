import assert from 'node:assert/strict';
import test from 'node:test';
import { bootstrapAndLogin, launchApp, openPage, seedOperationalTest } from './helpers.mjs';

async function assertTodayVisible(page) {
  const positions = await page.locator('.qc-sheet-wrap').evaluate(async sheet => {
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const main = sheet.closest('main');
    const title = sheet.closest('.qc-sheet-panel').querySelector('.qc-sheet-title').getBoundingClientRect();
    const header = sheet.querySelector('thead th').getBoundingClientRect();
    const today = sheet.querySelector('tr.today').getBoundingClientRect();
    return {
      title: title.top >= main.querySelector('.head').getBoundingClientRect().bottom,
      header: header.top >= title.bottom && header.bottom <= today.top + 1,
      today: today.bottom <= Math.min(sheet.getBoundingClientRect().bottom, main.getBoundingClientRect().bottom) + 1,
    };
  });
  assert.deepEqual(positions, { title: true, header: true, today: true }, 'Phải thấy đồng thời tên xét nghiệm, tiêu đề cột và hàng hôm nay');
}

test('đổi xét nghiệm giữ khung đang xem và chỉ cuộn tới hôm nay trong bảng nhập', { timeout: 90_000 }, async () => {
  const { app, page, errors } = await launchApp();
  try {
    await page.setViewportSize({ width: 1440, height: 900 });
    await bootstrapAndLogin(page);
    // Ngày 28 luôn có trong tháng và nằm gần cuối bảng.
    const now = new Date();
    const date = new Date(Date.UTC(now.getFullYear(), now.getMonth() - 1, 28));
    const today = date.toISOString().slice(0, 10);
    // Máy trạm lệch tháng so với máy chủ. Bảng nhập và biểu đồ phải theo máy chủ.
    await app.evaluate(({ ipcMain }, today) => {
      ipcMain._invokeHandlers.set('clock:businessDay', () => ({ today, untilMidnight: 60000 }));
    }, today);
    const yesterday = `${today.slice(0, 7)}-27`;
    const partial = await seedOperationalTest(page);
    const emptyName = 'Ure E2E';
    await page.evaluate(async ({ partial, emptyName, today, yesterday }) => {
      const api = window.qcApi;
      const must = (result) => {
        if (!result.ok) throw new Error(result.error.message);
        return result.data;
      };
      const levels = await api.listTestLevels(partial.testId);
      const empty = must(await api.saveTest({ data: { name: emptyName, instrumentId: partial.instrumentId, unit: 'mmol/L' } }));
      must(await api.saveTestLevel({ testId: empty.id, data: { level: 1, mean: 5, sd: 0.2, qcLotId: levels.find((l) => l.level === 1).qc_lot_id } }));
      must(await api.savePanel({ data: { name: 'Panel Ure E2E', instrumentId: partial.instrumentId, testIds: [empty.id] } }));
      must(await api.addPoint({ data: { testId: partial.testId, level: 1, date: today, val: 5 } }));
      must(await api.addPoint({ data: { testId: empty.id, level: 1, date: yesterday, val: 5.1 } }));

      const scrollIntoView = Element.prototype.scrollIntoView;
      window.entryJumps = [];
      Element.prototype.scrollIntoView = function (...args) {
        if (this.closest('.qc-sheet')) window.entryJumps.push(this.matches('tr.today') ? 'today' : 'other');
        return scrollIntoView.apply(this, args);
      };
    }, { partial, emptyName, today, yesterday });

    const sheet = page.locator('.qc-sheet-wrap');
    const jumpLog = () => page.evaluate(() => window.entryJumps);
    const selectTest = (name) => page.locator('.tn-config').getByText(name, { exact: true }).click();
    const choose = async (name, count) => {
      await selectTest(name);
      await page.waitForFunction((expected) => window.entryJumps.length >= expected, count);
      assert.deepEqual(await jumpLog(), Array(count).fill('today'));
      assert.ok(await sheet.evaluate((el) => el.scrollTop > 0));
      await assertTodayVisible(page);
    };
    const assertPlainInput = async (date, level) => {
      const input = sheet.locator(`input[data-focus-date="${date}"][data-focus-level="${level}"]`);
      const style = await input.evaluate((el) => ({ border: getComputedStyle(el).borderTopStyle, focused: el === document.activeElement }));
      assert.deepEqual(style, { border: 'dashed', focused: false });
    };
    const filledToday = sheet.locator('tr.today .qc-run-cell[data-has-qc]');

    await openPage(page, 'Nhập QC & Biểu đồ');
    await page.getByRole('treeitem', { name: 'Máy E2E', exact: true }).click();
    await page.getByRole('treeitem', { name: /^Nhóm lô E2E/ }).click();
    assert.deepEqual(await jumpLog(), []);
    // Danh mục tính theo ngày máy chủ: hôm qua đạt mà hôm nay chưa nhập thì không ghi Đạt.
    const label = name => page.locator('.tn-config', { hasText: name }).locator('.tag').innerText();
    assert.equal(await label(emptyName), 'Chưa chạy');
    assert.equal(await label(partial.testName), 'Chưa đủ mức');
    await choose(partial.testName, 1);
    await page.evaluate(() => { window.entryJumps = []; });
    assert.equal(await filledToday.count(), 1);
    // Khi bảng đang cuộn dở, đổi xét nghiệm phải đưa tiêu đề trở lại.
    await page.locator('main').evaluate(el => { el.scrollTop = 220; });
    await choose(emptyName, 1);
    await assertPlainInput(today, 1);
    assert.equal(await filledToday.count(), 0);

    await choose(partial.testName, 2);
    await assertPlainInput(today, 2);

    const added = await page.evaluate(({ testId, date }) => window.qcApi.addPoint({ data: { testId, level: 2, date, val: 15 } }),
      { testId: partial.testId, date: today });
    assert.equal(added.ok, true, JSON.stringify(added));
    await filledToday.nth(1).waitFor();
    assert.equal(await filledToday.count(), 2);
    await choose(partial.testName, 3);
    await assertPlainInput(yesterday, 2);

    const month = page.getByRole('combobox', { name: 'Tháng của bảng nhập' });
    const previousMonth = String(Number(today.slice(5, 7)) === 1 ? 12 : Number(today.slice(5, 7)) - 1);
    await month.selectOption(previousMonth);
    const charts = page.locator('[data-entry-section="charts"]');
    const preset = charts.getByRole('button', { name: '14 ngày', exact: true });
    await preset.click();
    await charts.evaluate((panel) => {
      const viewport = panel.closest('main');
      viewport.scrollTop += panel.getBoundingClientRect().top - viewport.querySelector('.head').getBoundingClientRect().bottom + 72;
    });
    await selectTest(emptyName);
    await charts.locator('.lj-range', { hasText: '1 mức QC' }).waitFor();
    await charts.locator('.lj-point-count', { hasText: '1 điểm' }).waitFor();
    await page.waitForFunction(() => {
      const panel = document.querySelector('[data-entry-section="charts"]');
      return Math.abs(document.querySelector('main .head').getBoundingClientRect().bottom - panel.getBoundingClientRect().top - 72) < 2;
    });
    assert.equal(await preset.getAttribute('aria-pressed'), 'true');
    assert.equal(await month.inputValue(), previousMonth);
    assert.deepEqual(await jumpLog(), Array(3).fill('today'));

    await page.locator('main').evaluate((viewport) => { viewport.scrollTop = viewport.scrollHeight; });
    await selectTest(partial.testName);
    const range = page.locator('[data-entry-section="range"]');
    await range.getByRole('button', { name: 'Mức 2', exact: true }).waitFor();
    assert.ok(await range.evaluate((panel) => panel.getBoundingClientRect().top < panel.closest('main').getBoundingClientRect().bottom));
    assert.deepEqual(await jumpLog(), Array(3).fill('today'));

    await page.locator('main').evaluate((viewport) => { viewport.scrollTop = 0; });
    await choose(partial.testName, 4);
    assert.equal(await month.inputValue(), String(Number(today.slice(5, 7))));
    await openPage(page, 'Tổng quan');
    await openPage(page, 'Nhập QC & Biểu đồ');
    await filledToday.nth(1).waitFor();
    assert.equal(await sheet.evaluate((el) => el.scrollTop), 0);
    assert.deepEqual(await jumpLog(), Array(4).fill('today'));
    const from = charts.getByRole('textbox', { name: 'Từ ngày', exact: true });
    const to = charts.getByRole('textbox', { name: 'Đến ngày', exact: true });
    assert.equal(await to.inputValue(), today.split('-').reverse().join('/'));
    const thirty = charts.getByRole('button', { name: '30 ngày', exact: true });
    assert.equal(await thirty.getAttribute('aria-pressed'), 'true');
    await from.fill(today.split('-').reverse().join('/'));
    await from.press('Enter');
    assert.equal(await thirty.getAttribute('aria-pressed'), 'false');
    await to.fill(yesterday.split('-').reverse().join('/'));
    await to.press('Enter');
    await charts.getByText('Đến ngày phải bằng hoặc sau Từ ngày.').first().waitFor();
    assert.equal(await charts.locator('.lj-mini').count(), 0);
    assert.equal(await page.locator('.qc-cumulative').count(), 0);
    assert.equal(await filledToday.count(), 2);
    await preset.click();
    await charts.locator('.lj-mini').first().waitFor();
    assert.equal(await preset.getAttribute('aria-pressed'), 'true');
    assert.equal(await to.inputValue(), today.split('-').reverse().join('/'));
    assert.deepEqual(errors, []);
  } finally {
    await app.close();
  }
});

test('danh sách máy và công việc trong ca cuộn tới đúng lần chạy của từng mức QC', { timeout: 90_000 }, async () => {
  const { app, page, errors } = await launchApp();
  try {
    await page.setViewportSize({ width: 1366, height: 768 });
    await bootstrapAndLogin(page);
    const { testId } = await seedOperationalTest(page);
    await openPage(page, 'Cấu hình chung');
    const date = await page.evaluate(async testId => {
      const api = window.qcApi;
      const { today } = await api.getBusinessClock();
      const [year, month] = today.split('-').map(Number);
      const date = new Date(Date.UTC(year, month - 2, 21)).toISOString().slice(0, 10);
      for (const [day, level, runId, val] of [[date, 2, '1', 15], [date, 2, '2', 17], [today, 1, '1', 5.45]]) {
        const result = await api.addPoint({ data: { testId, level, date: day, runId, val } });
        if (!result.ok) throw new Error(result.error.message);
      }
      return date;
    }, testId);

    await openPage(page, 'Tổng quan');
    await page.getByRole('button', { name: 'Xem xét nghiệm trên Máy E2E' }).click();
    const link = page.getByRole('dialog').getByRole('link', { name: /Glucose E2E.*M2 · Bị loại/ });
    assert.equal(await link.locator('time').getAttribute('datetime'), date);
    await link.click();

    const checkRejectedRun = async () => {
      const point = page.locator('.qc-sheet .qc-value-cell.rej:focus');
      await point.waitFor();
      assert.equal(await page.getByLabel('Tháng của bảng nhập').inputValue(), String(Number(date.slice(5, 7))));
      assert.equal(await page.getByLabel('Năm của bảng nhập').inputValue(), date.slice(0, 4));
      assert.ok(await point.evaluate(el => {
        const sheet = el.closest('.qc-sheet-wrap');
        const row = el.closest('tr');
        const cell = el.closest('td');
        const box = el.getBoundingClientRect();
        const frame = sheet.getBoundingClientRect();
        return row.cells[0].innerText.trim() === '21' && cell.cellIndex === 2
          && cell.querySelectorAll('.qc-value-cell')[1] === el
          && sheet.scrollTop > 0 && box.top >= sheet.querySelector('thead th').getBoundingClientRect().bottom
          && box.bottom <= frame.bottom && box.left >= frame.left && box.right <= frame.right;
      }), 'Phải thấy đúng lần chạy thứ hai, không trỏ vào ô chạy lại');
    };
    await checkRejectedRun();
    const firstRun = page.locator('.qc-sheet .qc-run-cell:has(.qc-value-cell.rej) .qc-value-cell').first();
    await firstRun.click();
    assert.ok(await firstRun.evaluate(el => {
      const grid = el.closest('.qc-run-grid').getBoundingClientRect();
      const box = el.getBoundingClientRect();
      const ring = parseFloat(getComputedStyle(el).outlineWidth);
      return ring > 0 && box.left - grid.left >= ring && grid.right - box.right >= ring;
    }), 'Khung cuộn phải hiện đủ viền chọn của ô đầu tiên');
    await page.getByRole('button', { name: 'Tới hôm nay' }).click();
    await page.locator('.qc-sheet tr.today .qc-value-cell').waitFor();
    await assertTodayVisible(page);

    await openPage(page, 'Tổng quan');
    const work = page.locator('.dash-work');
    await work.locator('.shift-item').filter({ hasText: 'Glucose E2E · Mức 2' })
      .getByRole('link', { name: 'Xem QC' }).click();
    await checkRejectedRun();

    await openPage(page, 'Tổng quan');
    await work.getByRole('button', { name: 'Xem tất cả' }).click();
    await page.getByRole('dialog', { name: 'Công việc trong ca' }).locator('.shift-item')
      .filter({ hasText: 'Glucose E2E · Mức 1' }).getByRole('link', { name: 'Xem QC' }).click();
    await page.locator('.qc-sheet tr.today td:nth-child(2) .qc-value-cell.warn:focus').waitFor();
    assert.deepEqual(errors, []);
  } finally {
    await app.close();
  }
});
