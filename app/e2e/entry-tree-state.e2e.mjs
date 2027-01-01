import assert from 'node:assert/strict';
import test from 'node:test';
import { ADMIN, bootstrapAndLogin, enterValue, entryCell, launchApp, login, openPage, resizeAndWaitForLayout, seedOperationalTest, selectSeededTest } from './helpers.mjs';

test('Ngừng máy khi đang nhập QC ẩn ô nhập và nút Thêm, vẫn xem được điểm cũ và nhập lại khi bật máy', { timeout: 60_000 }, async () => {
  const { app, page, errors } = await launchApp();
  try {
    await bootstrapAndLogin(page);
    const { instrumentId, testId } = await seedOperationalTest(page);
    const { today } = await page.evaluate(() => window.qcApi.getBusinessClock());
    const setActive = active => page.evaluate(async ({ id, active }) => {
      const machine = (await window.qcApi.listInstruments()).find(i => i.id === id);
      const saved = await window.qcApi.saveInstrument({ id, expectedVersion: machine.edit_version, data: { name: machine.name, active } });
      if (!saved.ok) throw new Error(saved.error.message);
    }, { id: instrumentId, active });
    await openPage(page, 'Nhập QC & Biểu đồ');
    await selectSeededTest(page);
    const sheet = page.locator('.qc-sheet');
    const row = sheet.locator('tr.today');
    await enterValue(page, today, 1, 5);
    await row.locator('.qc-add-run-btn').waitFor();
    await entryCell(page, today, 2).fill('15.1');
    await setActive(false);
    await page.getByRole('status').filter({ hasText: 'đã ngừng hoạt động' }).waitFor();
    await page.locator('.tn-machine').getByText('Đã ngừng').waitFor();
    assert.equal(await sheet.locator('.qc-inline-input, .qc-add-run-btn').count(), 0);
    assert.equal(await row.locator('.qc-value-cell').count(), 1);
    const blocked = await page.evaluate(data => window.qcApi.addPoint({ data }), { testId, level: 2, date: today, val: 15.1 });
    assert.equal(blocked.error?.code, 'instrument-inactive');
    await setActive(true);
    await row.locator('.qc-add-run-btn').waitFor();
    assert.equal(await entryCell(page, today, 2).inputValue(), '');
    await enterValue(page, today, 2, 15);
    await row.locator('.qc-value-cell').nth(1).waitFor();
    assert.equal(await page.locator('.qc-instrument-notice').count(), 0);
    assert.deepEqual(errors, []);
  } finally {
    await app.close();
  }
});

test('Nhập QC ghi lý do cảnh báo CUSUM và giữ nguyên khi quản trị viên đổi ngưỡng', { timeout: 60_000 }, async () => {
  const { app, page, errors } = await launchApp();
  try {
    await bootstrapAndLogin(page);
    const { instrumentId, testId } = await seedOperationalTest(page);
    const { today } = await page.evaluate(() => window.qcApi.getBusinessClock());
    const setLimit = cusumH => page.evaluate(async ({ id, instrumentId, cusumH }) => {
      const saved = await window.qcApi.saveTest({ id, data: { name: 'Glucose E2E', instrumentId, unit: 'mmol/L', cusumOn: true, cusumK: 0.5, cusumH } });
      if (!saved.ok) throw new Error(saved.error.message);
    }, { id: testId, instrumentId, cusumH });
    await setLimit(1);
    await openPage(page, 'Nhập QC & Biểu đồ');
    await selectSeededTest(page);
    const notice = page.locator('.qc-cusum-notice');
    await enterValue(page, today, 2, 15);
    await page.locator('.qc-sheet tr.today .qc-value-cell').first().waitFor();
    assert.equal(await notice.count(), 0);
    await enterValue(page, today, 1, 5.3);
    await notice.filter({ hasText: 'Mức 1 lệch cao dần' }).waitFor();
    await setLimit(4);
    await page.waitForTimeout(500);
    assert.match(await notice.innerText(), /^Cảnh báo CUSUM: Mức 1 lệch cao dần\./);
    assert.deepEqual(errors, []);
  } finally {
    await app.close();
  }
});

async function checkEntryLayout(page) {
  const layout = await page.locator('.entrygrid').evaluate(grid => {
    const main = grid.closest('main');
    const header = main.querySelector('.head');
    const top = header.getBoundingClientRect().bottom;
    const bottom = main.getBoundingClientRect().bottom;
    const margins = selector => {
      const box = grid.querySelector(selector)?.getBoundingClientRect();
      return box?.height ? { top: box.top - top, bottom: bottom - box.bottom } : null;
    };
    return {
      gap: parseFloat(getComputedStyle(header).marginBottom),
      tree: margins('#entryTreePanel'),
      handle: margins('.entry-tree-dock > .resize-handle'),
      empty: margins('.entry-empty-panel'),
      overflow: main.scrollHeight > main.clientHeight || main.scrollWidth > main.clientWidth,
    };
  });
  const panel = layout.tree ?? layout.empty;
  assert.ok(panel, 'Có danh mục hoặc khung chờ chọn xét nghiệm');
  assert.ok(Math.abs(panel.top - layout.gap) <= 1, 'Giữ lề dưới tiêu đề');
  assert.ok(Math.abs(panel.bottom - layout.gap) <= 1, 'Giữ lề dưới cửa sổ');
  assert.deepEqual(layout.handle, layout.tree, 'Thanh kéo thẳng hai mép với danh mục');
  if (layout.empty) {
    if (layout.tree) assert.deepEqual(layout.empty, layout.tree, 'Khung chờ chọn xét nghiệm thẳng hai mép với danh mục');
    assert.equal(layout.overflow, false, 'Trang chưa chọn xét nghiệm không có khoảng cuộn thừa');
  }
}

test('danh mục nội kiểm thu gọn máy khi đăng nhập và giữ các nhánh đã chọn trong phiên', { timeout: 90_000 }, async () => {
  const { app, page, errors } = await launchApp();
  try {
    await page.setViewportSize({ width: 1440, height: 900 });
    await bootstrapAndLogin(page);
    const first = await seedOperationalTest(page);
    const second = { machineName: 'Máy điện giải E2E', testName: 'Alanine aminotransferase E2E' };
    await page.evaluate(async ({ firstId, machineName, testName }) => {
      const api = window.qcApi;
      const must = (result) => {
        if (!result.ok) throw new Error(result.error.message);
        return result.data;
      };
      const levels = await api.listTestLevels(firstId);
      const machine = must(await api.saveInstrument({ data: { name: machineName } }));
      const assay = must(await api.saveTest({ data: { name: testName, instrumentId: machine.id, unit: 'mmol/L' } }));
      // Dùng cùng nhóm lô trên hai máy để kiểm tra mỗi nhánh mở độc lập.
      const lotId = levels.find((level) => level.level === 1).qc_lot_id;
      must(await api.saveTestLevel({ testId: assay.id, data: { level: 1, mean: 140, sd: 2, qcLotId: lotId } }));
      must(await api.savePanel({ data: { name: 'Panel điện giải E2E', instrumentId: machine.id, testIds: [assay.id] } }));
    }, { firstId: first.testId, ...second });

    const machine = (name) => page.getByRole('treeitem', { name, exact: true });
    const group = (name) => machine(name).locator('..').getByRole('treeitem', { name: /^Nhóm lô E2E/ });
    const firstMachine = machine('Máy E2E');
    const secondMachine = machine(second.machineName);
    const firstGroup = group('Máy E2E');
    const secondGroup = group(second.machineName);
    const currentTest = (name) => page.locator('.qc-sheet-title').getByText(name, { exact: true });
    const checkInitialTree = async () => {
      await page.locator('.entry-empty-panel .empty-notice').waitFor();
      assert.equal(await firstMachine.getAttribute('aria-expanded'), 'false');
      assert.equal(await secondMachine.getAttribute('aria-expanded'), 'false');
      assert.equal(await page.getByRole('treeitem').count(), 2, 'Chỉ hiện tên hai máy');
      assert.equal(await page.locator('[data-entry-section]').count(), 0, 'Chưa chọn thì chưa có bảng nhập hoặc biểu đồ');
      await checkEntryLayout(page);
    };
    const navigateBackToEntry = async () => {
      await openPage(page, 'Tổng quan');
      await openPage(page, 'Nhập QC & Biểu đồ');
    };

    await openPage(page, 'Nhập QC & Biểu đồ');
    await checkInitialTree();
    const search = page.getByRole('searchbox', { name: 'Tìm xét nghiệm hoặc máy trong danh mục' });
    const filter = page.getByLabel('Lọc danh mục theo máy');
    const results = page.locator('.tn-config .config-name');
    await search.fill('  DIEN GIAI  ');
    assert.deepEqual(await results.allTextContents(), [second.testName], 'Tên máy không dấu mở tới xét nghiệm');
    assert.equal(await firstMachine.count(), 0);
    assert.equal(await page.locator('.qc-sheet').count(), 0, 'Tìm kiếm chưa chọn xét nghiệm');
    await secondGroup.click();
    assert.equal(await results.count(), 0, 'Có thể đóng nhóm trong lúc tìm');
    await search.fill('E2E');
    assert.deepEqual(await results.allTextContents(), [first.testName, second.testName]);
    await filter.selectOption({ label: second.machineName });
    assert.deepEqual(await results.allTextContents(), [second.testName]);
    await search.fill('glucose');
    await page.getByText('Không có xét nghiệm phù hợp.', { exact: true }).waitFor();
    await page.getByRole('button', { name: 'Ẩn danh mục nội kiểm' }).click();
    await page.locator('#entryTreePanel').waitFor({ state: 'hidden' });
    await checkEntryLayout(page);
    await page.getByRole('button', { name: 'Hiện danh mục nội kiểm' }).click();
    assert.equal(await search.inputValue(), 'glucose');
    assert.equal(await filter.locator('option:checked').textContent(), second.machineName);
    await checkEntryLayout(page);
    await filter.selectOption('');
    assert.deepEqual(await results.allTextContents(), [first.testName]);
    await search.clear();
    await checkInitialTree();
    await firstMachine.click();
    assert.equal(await firstGroup.getAttribute('aria-expanded'), 'false');
    await firstGroup.click();
    assert.equal(await page.locator('.qc-sheet').count(), 0, 'Mở nhóm lô chưa chọn xét nghiệm');
    await page.locator('.tn-config').getByText(first.testName, { exact: true }).click();
    await currentTest(first.testName).waitFor();
    assert.equal(await secondMachine.getAttribute('aria-expanded'), 'false');
    await search.fill('alanine');
    await page.locator('.tn-config').getByText(second.testName, { exact: true }).click();
    await currentTest(second.testName).waitFor();
    await search.clear();
    assert.equal(await firstGroup.getAttribute('aria-expanded'), 'true', 'Giữ nhánh đã mở trước lúc tìm');
    assert.equal(await secondMachine.getAttribute('aria-expanded'), 'false', 'Thu lại máy được mở do tìm kiếm');
    await currentTest(second.testName).waitFor();
    await secondMachine.click();
    assert.equal(await secondGroup.getAttribute('aria-expanded'), 'false');
    await secondGroup.click();
    await page.locator('.tn-config').filter({ hasText: second.testName }).click();
    await currentTest(second.testName).waitFor();
    await resizeAndWaitForLayout(page, 1024, 768);
    await checkEntryLayout(page);
    await page.locator('main').evaluate(el => { el.scrollTop = el.scrollHeight; });
    await checkEntryLayout(page);
    await page.locator('main').evaluate(el => { el.scrollTop = 0; });
    assert.ok(await page.locator('.tn-config[aria-current="true"]').evaluate(row => {
      const name = row.querySelector('.config-name');
      const badge = row.querySelector('.tag').getBoundingClientRect();
      const text = document.createRange();
      text.selectNodeContents(name);
      return [...text.getClientRects()].every(rect => rect.right < badge.left);
    }), 'tên xét nghiệm dài phải nằm gọn trước nhãn trạng thái');
    await resizeAndWaitForLayout(page, 1440, 900);
    await firstMachine.click();

    await navigateBackToEntry();
    await currentTest(second.testName).waitFor();
    assert.equal(await firstMachine.getAttribute('aria-expanded'), 'false');
    assert.equal(await secondGroup.getAttribute('aria-expanded'), 'true');
    assert.equal(await page.locator('.tn-config[aria-current="true"] .config-name').textContent(), second.testName);
    await firstMachine.click();
    assert.equal(await firstGroup.getAttribute('aria-expanded'), 'true');

    // Khi thu gọn chính nhóm chứa xét nghiệm đang xem, bảng nhập vẫn giữ
    // xét nghiệm đó. Quay lại trang không tự mở nhóm lần nữa.
    await secondGroup.click();
    await openPage(page, 'Tổng quan');
    await page.goBack();
    await currentTest(second.testName).waitFor();
    assert.equal(await secondGroup.getAttribute('aria-expanded'), 'false');

    await secondMachine.click();
    await openPage(page, 'Tổng quan');
    const card = page.locator('.dash-device').filter({ hasText: second.machineName });
    await card.getByRole('button', { name: 'Xem xét nghiệm trên ' + second.machineName }).click();
    await page.getByRole('dialog', { name: 'Xét nghiệm · ' + second.machineName })
      .getByRole('link', { name: new RegExp(second.testName) }).click();
    await currentTest(second.testName).waitFor();
    await page.locator('.tn-config[aria-current="true"]').getByText(second.testName, { exact: true }).waitFor();
    assert.equal(await secondMachine.getAttribute('aria-expanded'), 'true');
    assert.equal(await secondGroup.getAttribute('aria-expanded'), 'true');

    await openPage(page, 'Tổng quan');
    await page.getByRole('button', { name: 'Đăng xuất', exact: true }).click();
    await login(page, ADMIN);
    await openPage(page, 'Nhập QC & Biểu đồ');
    await checkInitialTree();
    await secondMachine.click();
    assert.equal(await secondGroup.getAttribute('aria-expanded'), 'false');
    assert.deepEqual(errors, []);
  } finally {
    await app.close();
  }
});
