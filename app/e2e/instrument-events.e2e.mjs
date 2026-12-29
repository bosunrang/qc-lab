// Sổ sự kiện máy trên app thật: ghi hiệu chuẩn giữa hai lần chạy, thấy vạch ở
// Nhập QC và Westgard, thấy trong hồ sơ NCE, sửa rồi huỷ sự kiện.
import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';
import { bootstrapAndLogin, launchApp, openPage, seedOperationalTest, selectSeededTest } from './helpers.mjs';

async function checkDrawer(dialog) {
  await dialog.waitFor();
  const aligned = await dialog.evaluate(async el => {
    await Promise.allSettled(el.getAnimations().map(animation => animation.finished));
    const box = el.getBoundingClientRect();
    return Math.abs(box.right - innerWidth) < 1 && Math.abs(box.height - innerHeight) < 1
      && Math.abs(el.querySelector('.modal-f').getBoundingClientRect().bottom - innerHeight) < 1;
  });
  assert.ok(aligned, 'Khung bám cạnh phải, hàng nút nằm sát đáy cửa sổ');
}

test('Mở biểu đồ từ sự kiện của ngày không chạy QC vẫn thấy vạch và QC sau đó', { timeout: 120_000 }, async () => {
  const { app, page, errors } = await launchApp();
  try {
    await bootstrapAndLogin(page);
    const { instrumentId, testId } = await seedOperationalTest(page);
    const { today } = await page.evaluate(() => window.qcApi.getBusinessClock());
    const daysAgo = days => { const at = new Date(today + 'T12:00:00Z'); at.setUTCDate(at.getUTCDate() - days); return at.toISOString().slice(0, 10); };
    for (const date of [daysAgo(3), daysAgo(1)]) for (const [level, val] of [[1, 5], [2, 15]]) {
      const result = await page.evaluate(data => window.qcApi.addPoint({ data }), { testId, date, runId: `${date}-1`, level, val });
      assert.ok(result.ok, JSON.stringify(result.error));
    }
    const saved = await page.evaluate(data => window.qcApi.saveInstrumentEvent({ data }), { instrumentId, kind: 'maintenance', date: daysAgo(2), afterRun: 0,
      testIds: [], lotOld: '', lotNew: '', note: 'Bảo trì tháng', performedBy: 'KTV E2E' });
    assert.ok(saved.ok, JSON.stringify(saved.error));
    await openPage(page, 'Sổ sự kiện máy');
    await page.getByRole('button', { name: /^Xem biểu đồ QC/ }).click();
    await page.getByRole('dialog', { name: 'Xem biểu đồ QC' }).getByRole('button', { name: 'Xem biểu đồ' }).click();
    await page.locator('canvas.entryLJStack').first().waitFor();
    await page.locator('.qc-legend').getByText('Sự kiện máy').waitFor({ timeout: 10_000 });
    assert.deepEqual(errors, []);
  } finally {
    await app.close();
  }
});

test('Ghi sự kiện máy, hiện vạch trên biểu đồ và trong hồ sơ NCE, huỷ thì vạch mất', { timeout: 120_000 }, async () => {
  const { app, page, errors, userDataDir } = await launchApp();
  try {
    await bootstrapAndLogin(page);
    const { testId } = await seedOperationalTest(page);
    const { today } = await page.evaluate(() => window.qcApi.getBusinessClock());
    for (const [run, level, val] of [[1, 1, 5.8], [1, 2, 15], [2, 1, 5], [2, 2, 15]]) {
      const result = await page.evaluate(data => window.qcApi.addPoint({ data }), { testId, date: today, runId: `${today}-${run}`, level, val });
      assert.ok(result.ok, JSON.stringify(result.error));
    }

    await openPage(page, 'Sổ sự kiện máy');
    await page.getByText('Chưa có sự kiện máy', { exact: true }).waitFor();
    await page.getByRole('button', { name: '+ Ghi sự kiện' }).click();
    const form = page.getByRole('dialog', { name: 'Ghi sự kiện máy' });
    await checkDrawer(form);
    await form.getByLabel('Thời điểm trong ngày').selectOption({ label: 'Sau lần chạy QC 1' });
    await form.getByLabel('Lô calibrator').fill('CAL-01');
    await form.getByRole('button', { name: 'Ghi sự kiện' }).click();
    await form.getByText('Chọn ít nhất một xét nghiệm.').waitFor();
    await form.getByRole('checkbox', { name: 'Glucose E2E' }).check();
    await page.screenshot({ path: path.join(userDataDir, 'events-form.png') });
    const search = form.getByRole('searchbox');
    await search.fill('không khớp');
    await search.press('Enter');
    await form.getByText('Không tìm thấy xét nghiệm phù hợp.').waitFor();
    await form.getByText('Đã chọn 1/1').waitFor();
    await form.getByRole('button', { name: 'Ghi sự kiện' }).click();
    await form.waitFor({ state: 'hidden' });
    const row = page.locator('.events-table tbody tr');
    await row.getByText('Calibrator lô CAL-01').waitFor();
    await row.getByText('Sau lần chạy QC 1').waitFor();
    await row.getByText('Glucose E2E').waitFor();
    await page.screenshot({ path: path.join(userDataDir, 'events-page.png') });
    await page.getByLabel('Lọc theo trạng thái').selectOption('voided');
    await page.getByText('Không tìm thấy sự kiện phù hợp').waitFor();
    assert.equal(await page.getByRole('button', { name: 'Xoá bộ lọc' }).count(), 0);
    await page.getByLabel('Lọc theo trạng thái').selectOption({ label: 'Tất cả trạng thái' });
    await row.getByText('Glucose E2E').waitFor();
    await page.getByLabel('Kỳ xem').selectOption('range');
    await page.getByLabel('Từ ngày', { exact: true }).waitFor();
    await page.getByLabel('Đến ngày', { exact: true }).waitFor();
    await row.getByRole('button', { name: /^Xem biểu đồ QC/ }).click();
    const chart = page.getByRole('dialog', { name: 'Xem biểu đồ QC' });
    await chart.getByRole('button', { name: 'Xem biểu đồ' }).click();
    await page.locator('canvas.entryLJStack').first().waitFor();

    /** Rê đúng giữa hai điểm: vùng vẽ chừa 56 px trái, 78 px phải. */
    async function hoverMark(canvas) {
      await canvas.scrollIntoViewIfNeeded();
      const { width, height } = await canvas.boundingBox();
      await canvas.hover({ position: { x: 56 + (width - 56 - 78) / 2, y: height * 0.75 } });
      const tip = page.locator('.qc-chart-tooltip');
      await tip.getByText(/^Hiệu chuẩn · /).waitFor();
      assert.match(await tip.innerText(), /Sau lần chạy QC 1\s+Calibrator lô CAL-01\s+Thực hiện: Quản trị E2E/);
    }
    await page.locator('.qc-legend').getByText('Sự kiện máy').waitFor();
    await hoverMark(page.locator('canvas.entryLJStack').first());
    await page.screenshot({ path: path.join(userDataDir, 'events-entry.png') });

    await openPage(page, 'Phân tích Westgard');
    await page.locator('.qc-legend').getByText('Sự kiện máy').waitFor();
    await hoverMark(page.locator('canvas.wgLJMulti'));
    await page.screenshot({ path: path.join(userDataDir, 'events-westgard.png') });

    const nceId = await page.evaluate(async ({ testId, today }) => {
      const { today: detectedAt } = await window.qcApi.getBusinessClock();
      const users = await window.qcApi.listNceUsers();
      const result = await window.qcApi.createNce({ data: {
        source: 'iqc', testId, trigger: { date: today, runId: `${today}-1` }, description: 'QC mức 1 vượt 3SD', correction: 'Dừng trả kết quả',
        holdResults: true, detectedAt, ownerUserId: users[0].id,
      } });
      if (!result.ok) throw Error(JSON.stringify(result.error));
      return result.data.record.nce_id;
    }, { testId, today });
    await openPage(page, 'Khắc phục sự cố');
    await page.locator('table.nce-table tbody tr', { hasText: nceId }).getByRole('button', { name: 'Mở hồ sơ' }).click();
    await page.getByRole('navigation', { name: 'Các bước xử lý hồ sơ' }).getByRole('button', { name: /Kiểm tra nhanh/ }).click();
    const near = page.getByRole('region', { name: 'Sự kiện máy gần sự cố' });
    await near.getByText('Calibrator lô CAL-01').waitFor();
    await near.getByText('Sau sự cố', { exact: true }).waitFor();
    assert.equal(await page.locator('[data-check-key="calibration"] .nce-checklist-hint').count(), 0, 'hiệu chuẩn sau QC bị loại không nhắc như nguyên nhân');
    await page.screenshot({ path: path.join(userDataDir, 'events-nce.png') });
    console.log(`Ảnh sổ sự kiện máy: ${userDataDir}`);

    await openPage(page, 'Sổ sự kiện máy');
    await row.getByRole('button', { name: /^Sửa / }).click();
    const edit = page.getByRole('dialog', { name: 'Sửa sự kiện máy' });
    await checkDrawer(edit);
    await edit.getByLabel('Loại sự kiện').selectOption('reagent_lot');
    assert.equal(await edit.getByLabel('Lô hoá chất mới').inputValue(), '', 'Không tự dùng lô calibrator làm lô hoá chất');
    await edit.getByLabel('Loại sự kiện').selectOption('calibration');
    assert.equal(await edit.getByLabel('Lô calibrator').inputValue(), 'CAL-01');
    assert.equal(await edit.getByRole('checkbox', { name: 'Glucose E2E' }).isChecked(), true);
    await edit.getByLabel('Nội dung').fill('Hiệu chuẩn lại sau QC loại');
    await edit.getByRole('button', { name: 'Lưu thay đổi' }).click();
    await edit.waitFor({ state: 'hidden' });
    await row.getByText('Hiệu chuẩn lại sau QC loại').waitFor();

    await row.getByRole('button', { name: /^Huỷ / }).click();
    const reason = page.getByRole('dialog', { name: 'Huỷ sự kiện máy' });
    await reason.getByLabel('Lý do huỷ').fill('Ghi nhầm xét nghiệm');
    await reason.getByRole('button', { name: 'Huỷ sự kiện' }).click();
    await row.getByText('Đã huỷ', { exact: true }).waitFor();
    assert.equal(await row.getByRole('button').count(), 0, 'sự kiện đã huỷ không sửa được');
    await openPage(page, 'Nhập QC & Biểu đồ');
    await selectSeededTest(page);
    await page.locator('.qc-legend').first().waitFor();
    assert.equal(await page.locator('.qc-legend').getByText('Sự kiện máy').count(), 0);
    assert.deepEqual(errors, []);
  } finally {
    await app.close();
  }
});
