import assert from 'node:assert/strict';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { bootstrapAndLogin, enterValue, launchApp, openPage, resizeAndWaitForLayout, seedOperationalTest, selectSeededTest, todayIn } from './helpers.mjs';
import { checkColors, checkPanelSpacing } from './ui-roles.mjs';

async function checkDashboardPanels(page) {
  const [work, trend] = await page.locator('.dash-main > .panel').evaluateAll(panels => panels.map(panel => {
    const { top, bottom } = panel.getBoundingClientRect();
    const header = panel.querySelector('.panel-head').getBoundingClientRect();
    return { top, bottom, divider: header.bottom };
  }));
  assert.deepEqual(work, trend, 'Hai khung Tổng quan phải thẳng hàng ở mép trên, vạch dưới tiêu đề và mép dưới');
}

test('Tổng quan tách trạng thái chưa cấu hình, chưa đánh giá và đạt Westgard', { timeout: 90_000 }, async () => {
  const { app, page, errors, userDataDir } = await launchApp();
  try {
    await bootstrapAndLogin(page);
    await openPage(page, 'Tổng quan');
    const summary = page.locator('.dash-monitor-title [role="status"]');
    await page.getByText('Chưa có xét nghiệm đang vận hành', { exact: true }).waitFor();
    assert.equal(await page.locator('.mz-panel').count(), 0);
    const message = page.locator('.dash-work .dash-work-message');
    await message.waitFor();
    await page.locator('.dash-main[data-empty="true"]').waitFor();
    await page.locator('.dash-bell').getByText('0').waitFor();
    await checkColors(page, '.dash-work-message', { color: '--text-high-contrast' });
    assert.equal(await page.locator('.dash-work .alert').count(), 0);

    const oldList = page.getByRole('heading', { name: 'Danh sách xét nghiệm', exact: true });
    assert.equal(await oldList.count(), 0);
    await page.getByRole('link', { name: 'Cấu hình Mean/SD' }).waitFor();
    const seeded = await seedOperationalTest(page);
    await summary.filter({ hasText: '0/1 máy đã chạy · 0/1 XN đủ mức' }).waitFor();
    const device = page.locator('.dash-device').filter({ hasText: 'Máy E2E' });
    await device.getByText('Chưa chạy', { exact: true }).waitFor();
    await message.waitFor();
    for (const width of [1660, 1366, 1050, 921, 920]) {
      await resizeAndWaitForLayout(page, width, 1000);
      const offset = await message.evaluate(el => {
        const panel = el.closest('.dash-work');
        const box = panel.getBoundingClientRect();
        const top = panel.querySelector('.panel-head').getBoundingClientRect().bottom;
        const text = el.getBoundingClientRect();
        return { x: (text.left + text.right - box.left - box.right) / 2,
          y: (text.top + text.bottom - top - box.bottom + panel.clientTop) / 2 };
      });
      assert.ok(Math.abs(offset.x) <= 1 && Math.abs(offset.y) <= 1, JSON.stringify({ width, offset }));
      if (width > 920) await checkDashboardPanels(page);
      else {
        const work = await page.locator('.dash-work').boundingBox();
        const trend = await page.locator('.dash-trend').boundingBox();
        assert.ok(work.y + work.height < trend.y && work.height < trend.height, 'Khung trống gọn khi xếp dọc');
      }
      await page.locator('.dash-main').screenshot({ path: path.join(userDataDir, 'empty-work-' + width + '.png') });
    }
    assert.equal(await device.locator('.dash-progress>span').count(), 0);
    assert.equal(await page.locator('.dash-rate .dash-progress').count(), 0);
    assert.equal(await oldList.count(), 0);
    assert.equal(await page.getByRole('searchbox', { name: 'Tìm xét nghiệm' }).count(), 0);
    assert.equal(await device.getByRole('link').count(), 0);
    await device.getByRole('button', { name: 'Xem xét nghiệm trên Máy E2E' }).click();
    const testsDrawer = page.getByRole('dialog', { name: 'Xét nghiệm · Máy E2E' });
    await testsDrawer.getByRole('link', { name: /Glucose E2E.*Chưa nhập hôm nay/ }).waitFor();
    await page.keyboard.press('Escape');
    await testsDrawer.waitFor({ state: 'hidden' });
    assert.equal(await device.getByRole('link').count(), 0);

    const today = await todayIn(page);
    const nextWeek = new Date(`${today}T00:00:00Z`);
    nextWeek.setUTCDate(nextWeek.getUTCDate() + 7);
    const lotExpiries = [['E2E-1A', today], ['E2E-2A', nextWeek.toISOString().slice(0, 10)]];
    const savedLots = await page.evaluate(async expiries => {
      const api = window.qcApi;
      const lots = await api.listLots();
      const results = [];
      for (const [lotNo, exp] of expiries) {
        const lot = lots.find(item => item.lot_no === lotNo);
        if (!lot) throw new Error(`Thiếu lô kiểm thử ${lotNo}.`);
        results.push(await api.saveLot({ id: lot.id, data: { lotNo, level: lot.level, exp } }));
      }
      return results;
    }, lotExpiries);
    assert.deepEqual(savedLots.map(result => result.ok), [true, true], JSON.stringify(savedLots));

    await openPage(page, 'Nhập QC & Biểu đồ');
    await selectSeededTest(page);
    await page.locator('.qc-sheet-title strong', { hasText: seeded.testName }).waitFor();
    for (const [level, value] of [[1, 5.1], [2, 15.2]]) {
      await enterValue(page, today, level, value);
      await page.locator('[data-toast-kind="ok"]', { hasText: `Mức ${level}` }).waitFor();
      if (level === 1) {
        await openPage(page, 'Tổng quan');
        await device.getByText('Chưa đủ mức', { exact: true }).waitFor();
        await checkColors(page, '.dash-device', { 'border-left-color': '--neutral-accent' });
        await openPage(page, 'Nhập QC & Biểu đồ');
        await page.locator('.qc-sheet-title strong', { hasText: seeded.testName }).waitFor();
      }
    }

    await openPage(page, 'Tổng quan');
    await summary.filter({ hasText: '1/1 máy đã chạy · 1/1 XN đủ mức' }).waitFor();
    assert.equal(await page.locator('.dash-kpis,.dash-shift,.dash-status').count(), 0);
    await page.locator('.dash-rate').getByText('100%', { exact: true }).waitFor();
    assert.deepEqual(await page.locator('.dash-counts b').allTextContents(), ['2', '0', '0']);
    assert.equal(await device.locator('.dash-progress>[data-status="ok"]').count(), 1);

    const lotPanel = page.getByRole('region', { name: 'Cần xử lý / Theo dõi' });
    const lotRow = (name) => lotPanel.locator('.shift-item').filter({ has: page.getByText(name, { exact: true }) });
    await lotRow('Lô E2E-1A · M1').getByText('Đến hạn hôm nay', { exact: true }).waitFor();
    await checkPanelSpacing(page, ['.dash-list']);
    await lotRow('Lô E2E-2A · M2').getByText('Còn 7 ngày', { exact: true }).waitFor();
    await lotRow('Lô E2E-2A · M2').getByRole('link', { name: 'Xem lô' }).waitFor();

    await device.getByText('Đạt', { exact: true }).waitFor();
    await checkColors(page, '.dash-device', { 'border-left-color': '--success-accent' });
    await device.getByText('1/1', { exact: true }).waitFor();
    const panel = page.locator('.mz-panel');
    await panel.locator('.mz-slot i').nth(1).waitFor();
    await page.locator('[data-toast-kind="ok"]').first().waitFor({ state: 'hidden' });
    for (const width of [1660, 1050]) {
      await resizeAndWaitForLayout(page, width, 1000);
      await checkDashboardPanels(page);
      // Đo cùng một khung hình trong khi thanh điều hướng đang thu gọn.
      assert.ok(await page.evaluate(() => {
        const box = document.querySelector('.mz-panel').getBoundingClientRect();
        const card = document.querySelector('.dash-device').getBoundingClientRect();
        const work = document.querySelector('.dash-work').getBoundingClientRect();
        return work.top < card.top && (box.left >= card.right || box.top >= card.bottom);
      }));
      assert.ok(await panel.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
      await page.screenshot({ path: path.join(userDataDir, 'single-' + width + '.png') });
    }
    console.log('Ảnh Tổng quan một máy:', userDataDir);
    await page.locator('.dash-bell').getByText('2', { exact: true }).waitFor();
    await lotPanel.getByRole('button', { name: 'Xem tất cả' }).click();
    const drawer = page.getByRole('dialog', { name: 'Công việc trong ca' });
    await drawer.waitFor();
    assert.equal(await drawer.locator('.shift-item').count(), 2);
    await page.keyboard.press('Escape');
    await drawer.waitFor({ state: 'hidden' });
    await page.locator('.dash-bell').click();
    await drawer.locator('.shift-item').filter({ hasText: 'E2E-2A' }).getByRole('link', { name: 'Xem lô' }).click();
    await page.locator('.lot-table tbody tr').filter({ hasText: 'E2E-2A' }).waitFor();
    assert.equal(await page.locator('.lot-table tbody tr').count(), 1);
    await openPage(page, 'Tổng quan');
    await device.waitFor();
    assert.equal(await oldList.count(), 0);

    // Dữ liệu cũ có thể đã lưu điểm nhưng thiếu Mean/SD ở mức vẫn gắn lô.
    // API không tạo trạng thái này, nên chỉ dựng lại trong CSDL tạm.
    const db = new DatabaseSync(path.join(userDataDir, 'qclab.sqlite'));
    try {
      const result = db.prepare('UPDATE test_levels SET mean=NULL, sd=NULL WHERE test_id=? AND level=1').run(seeded.testId);
      assert.equal(result.changes, 1);
    } finally { db.close(); }

    // Lưu lại mức hợp lệ qua IPC để Tổng quan tự nạp sau thông báo đổi cấu hình.
    const saved = await page.evaluate(async testId => {
      const api = window.qcApi;
      const level = (await api.listTestLevels(testId)).find(item => item.level === 2);
      if (!level?.qc_lot_id) throw new Error('Thiếu lô của mức kiểm thử.');
      return api.saveTestLevel({ testId, data: { level: 2, mean: level.mean, sd: 0.6, qcLotId: level.qc_lot_id } });
    }, seeded.testId);
    assert.equal(saved.ok, true, JSON.stringify(saved));

    await device.getByText('Thiếu Mean/SD', { exact: true }).waitFor();
    await checkColors(page, '.dash-device', { 'border-left-color': '--warning-accent' });
    assert.equal(await device.locator('.dash-progress>[data-status="unevaluated"]').count(), 1);
    await page.getByRole('button', { name: 'Thiếu Mean/SD, 1 máy' }).click();
    await device.getByText('Thiếu Mean/SD', { exact: true }).waitFor();
    await page.getByRole('button', { name: 'Đạt, 0 máy' }).click();
    assert.equal(await device.count(), 0);
    await page.getByRole('button', { name: 'Tất cả, 1 máy' }).click();
    await page.getByRole('region', { name: 'Cần xử lý / Theo dõi' })
      .getByText('Chưa có Mean/SD hợp lệ — điểm QC mức này không được đánh giá Westgard', { exact: true }).waitFor();
    assert.equal(await device.getByText('Đạt', { exact: true }).count(), 0);
    await device.getByText('1/1', { exact: true }).waitFor();
    assert.equal(await summary.innerText(), '1/1 máy đã chạy · 1/1 XN đủ mức');
    assert.equal(await oldList.count(), 0);
    assert.deepEqual(errors, []);
  } finally {
    await app.close();
  }
});
