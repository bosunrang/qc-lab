import assert from 'node:assert/strict';
import test from 'node:test';
import { ADMIN, bootstrapAndLogin, launchApp, login, openPage, resizeAndWaitForLayout, seedOperationalTest } from './helpers.mjs';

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
      await page.locator('.entry-main .empty-notice').waitFor();
      assert.equal(await firstMachine.getAttribute('aria-expanded'), 'false');
      assert.equal(await secondMachine.getAttribute('aria-expanded'), 'false');
      assert.equal(await page.getByRole('treeitem').count(), 2, 'Chỉ hiện tên hai máy');
      assert.equal(await page.locator('[data-entry-section]').count(), 0, 'Chưa chọn thì chưa có bảng nhập hoặc biểu đồ');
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
