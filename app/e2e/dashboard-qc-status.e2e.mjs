import assert from 'node:assert/strict';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { bootstrapAndLogin, enterValue, launchApp, openPage, seedOperationalTest, todayIn } from './helpers.mjs';

test('Tổng quan tách trạng thái chưa cấu hình, chưa đánh giá và đạt Westgard', { timeout: 90_000 }, async () => {
  const { app, page, errors, userDataDir } = await launchApp();
  try {
    await bootstrapAndLogin(page);
    await openPage(page, 'Tổng quan');
    const hero = (name) => page.getByRole('heading', { level: 2, name, exact: true });
    await hero('Chưa cấu hình').waitFor();

    const seeded = await seedOperationalTest(page);
    await hero('Chưa đánh giá').waitFor();
    const row = page.getByRole('row').filter({ has: page.getByText(seeded.testName, { exact: true }) });
    await row.getByRole('cell', { name: 'Chưa đánh giá', exact: true }).waitFor();

    const passFilter = page.getByRole('button', { name: /^Đạt\s*\d+$/ });
    assert.equal(await passFilter.count(), 0);
    await page.getByRole('button', { name: /^Chưa QC\s*1$/ }).click();
    await row.getByRole('cell', { name: 'Chưa QC', exact: true }).waitFor();
    await page.getByRole('button', { name: /^Tất cả\s*1$/ }).click();
    await row.waitFor();

    const list = page.locator('.panel').filter({ has: page.getByRole('heading', { name: 'Danh sách xét nghiệm', exact: true }) });
    const search = list.getByRole('searchbox', { name: 'Tìm xét nghiệm', exact: true });
    const empty = list.getByRole('status').filter({ hasText: 'Không tìm thấy xét nghiệm phù hợp' });
    await search.fill('mã không có trong danh sách');
    await empty.getByText('Không tìm thấy xét nghiệm phù hợp', { exact: true }).waitFor();
    await list.getByRole('table').waitFor({ state: 'hidden' });
    assert.equal(await empty.locator('.empty-notice-compact').count(), 1, 'dùng trạng thái trống thu gọn chung');
    assert.equal(await empty.locator('svg').count(), 0, 'không có biểu tượng riêng cho trạng thái trống');
    assert.equal(await empty.evaluate((element) => {
      const filterBar = element.closest('.panel')?.querySelector('.dash-test-filterbar');
      return !!filterBar && !!(filterBar.compareDocumentPosition(element) & Node.DOCUMENT_POSITION_FOLLOWING);
    }), true, 'thông báo nằm dưới bộ lọc trong cùng panel');
    await search.fill('');
    await list.getByRole('table').waitFor();
    await row.waitFor();
    await empty.waitFor({ state: 'hidden' });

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
    await page.locator('.qc-sheet-title strong', { hasText: seeded.testName }).waitFor();
    for (const [level, value] of [[1, 5.1], [2, 15.2]]) {
      await enterValue(page, today, level, value);
      await page.locator('[data-toast-kind="ok"]', { hasText: `Mức ${level}` }).waitFor();
    }

    await openPage(page, 'Tổng quan');
    await hero('Đang trong kiểm soát').waitFor();
    const kpi = (label) => page.locator('.dash-kpis .stat-card')
      .filter({ has: page.getByText(label, { exact: true }) }).locator('.stat-value');
    assert.equal(await kpi('Mức QC đã nhập hôm nay').innerText(), '2');
    assert.equal(await kpi('Xét nghiệm bị loại').innerText(), '0');

    const lotPanel = page.locator('.panel').filter({ has: page.getByRole('heading', { name: 'Lô & hạn dùng', exact: true }) });
    const lotRow = (name) => lotPanel.locator('.shift-item').filter({ has: page.getByText(name, { exact: true }) });
    await lotRow('Lô E2E-1A · M1').getByText('Đến hạn hôm nay', { exact: true }).waitFor();
    await lotRow('Lô E2E-2A · M2').getByText('Còn 7 ngày', { exact: true }).waitFor();
    await lotRow('Lô E2E-2A · M2').getByText('Sắp hết', { exact: true }).waitFor();

    await row.getByRole('cell', { name: 'Đủ hôm nay', exact: true }).waitFor();
    await page.getByRole('button', { name: /^Đạt\s*1$/ }).click();
    await row.getByRole('cell', { name: 'Đạt', exact: true }).waitFor();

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

    await hero('Chưa đánh giá').waitFor();
    await row.getByRole('cell', { name: 'Chưa đánh giá', exact: true }).waitFor();
    await page.getByRole('region', { name: 'Cần xử lý / Theo dõi' })
      .getByText('Chưa có Mean/SD hợp lệ — điểm QC mức này không được đánh giá Westgard', { exact: true }).waitFor();
    assert.equal(await hero('Đang trong kiểm soát').count(), 0);
    assert.equal(await row.getByRole('cell', { name: 'Đạt', exact: true }).count(), 0);
    assert.equal(await passFilter.count(), 0);
    await row.getByRole('cell', { name: 'Đủ hôm nay', exact: true }).waitFor();
    await row.getByRole('cell', { name: '2', exact: true }).waitFor();
    assert.deepEqual(errors, []);
  } finally {
    await app.close();
  }
});
