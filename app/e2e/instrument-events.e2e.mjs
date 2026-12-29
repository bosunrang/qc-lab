// Sổ sự kiện máy trên app thật: ghi hiệu chuẩn giữa hai lần chạy, thấy vạch ở
// Nhập QC và Westgard, thấy trong hồ sơ NCE, sửa rồi huỷ sự kiện.
import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';
import { bootstrapAndLogin, launchApp, openPage, resizeAndWaitForLayout, seedOperationalTest, selectSeededTest } from './helpers.mjs';

test('Sổ trống vẫn hiện tiêu đề cột, bộ lọc và nút ghi nằm trong thanh Danh sách sự kiện', { timeout: 90_000 }, async t => {
  const { app, page, userDataDir } = await launchApp();
  t.after(() => app.close());
  await bootstrapAndLogin(page);
  await openPage(page, 'Sổ sự kiện máy');
  await page.getByText('Chưa có sự kiện máy', { exact: true }).waitFor();
  const bar = page.locator('.events-toolbar');
  const columns = page.locator('.events-table').getByRole('columnheader');
  assert.deepEqual(await columns.allTextContents(), [
    'Ngày', 'Thời điểm', 'Máy', 'Loại sự kiện', 'Phạm vi', 'Nội dung', 'Người thực hiện', 'Trạng thái', 'Thao tác',
  ]);
  console.log('Ảnh thanh công cụ sự kiện:', userDataDir);
  let wideColumns;
  for (const width of [1920, 1647, 1366, 1050]) {
    await resizeAndWaitForLayout(page, width, 768);
    const sizes = await columns.evaluateAll(items => items.map(el => el.getBoundingClientRect().width));
    if (width === 1920) wideColumns = sizes;
    if (width === 1647) {
      for (const i of [0, 1, 3, 4, 7, 8]) assert.equal(sizes[i], wideColumns[i], 'Cột cố định giữ nguyên chiều rộng');
      assert.ok(sizes[5] < wideColumns[5], 'Cột Nội dung giãn theo vùng bảng');
    }
    const box = await bar.boundingBox();
    const controls = await bar.locator('input, select, button').evaluateAll(items =>
      items.map(el => el.getBoundingClientRect().toJSON()));
    assert.equal(controls.length, 6);
    assert.ok(controls.every(c => c.left >= box.x && c.right <= box.x + box.width));
    if (width === 1920) {
      assert.deepEqual(controls.slice(0, 5).map(c => c.width), [300, 220, 190, 170, 160]);
      assert.equal(box.height, 53);
      assert.ok(controls.every(c => c.top === controls[0].top && c.height === controls[0].height));
    }
    assert.equal((await columns.first().boundingBox()).y, box.y + box.height);
    await page.screenshot({ path: path.join(userDataDir, 'events-empty-' + width + '.png') });
    const period = bar.getByLabel('Kỳ xem');
    await period.selectOption('range');
    const range = await bar.locator('.events-period-actions select, .events-dates .datebox, .events-period-actions button')
      .evaluateAll(items => items.map(el => el.getBoundingClientRect().toJSON()));
    assert.equal(range.length, 4);
    assert.ok(range.every(c => c.top === range[0].top && c.height === range[0].height),
      'Kỳ xem, hai mốc ngày và nút ghi nằm cùng hàng');
    assert.ok(range.slice(1).every((c, i) => c.left > range[i].right && c.right <= box.x + box.width));
    if (width === 1920) assert.equal((await bar.boundingBox()).height, box.height);
    await period.selectOption('all');
    assert.equal(await bar.locator('.datebox').count(), 0);
  }
});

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

test('Ghi sự kiện chọn cả danh sách hoặc riêng kết quả tìm kiếm, giữ phạm vi khi sửa', { timeout: 90_000 }, async t => {
  const { app, page, errors } = await launchApp();
  t.after(() => app.close());
  await bootstrapAndLogin(page);
  const { instrumentId } = await seedOperationalTest(page);
  await page.evaluate(async instrumentId => {
    for (let i = 1; i <= 10; i++) {
      const result = await window.qcApi.saveTest({ data: { name: 'Điện giải ' + i, instrumentId } });
      if (!result.ok) throw new Error(result.error.message);
    }
  }, instrumentId);
  await openPage(page, 'Sổ sự kiện máy');
  await page.getByRole('button', { name: '+ Ghi sự kiện' }).click();
  const form = page.getByRole('dialog', { name: 'Ghi sự kiện máy' });
  await checkDrawer(form);
  assert.equal((await form.boundingBox()).width, 600);
  const group = form.getByRole('group', { name: 'Xét nghiệm chịu ảnh hưởng' });
  const positions = await group.locator('.event-tests-list label').evaluateAll(labels =>
    labels.map(label => label.getBoundingClientRect().toJSON()));
  const [first, second, third, fourth] = positions;
  assert.ok(first.x < second.x && second.x < third.x && first.y === second.y && second.y === third.y,
    'Ba xét nghiệm đầu xếp từ trái sang phải trên cùng một hàng');
  assert.ok(fourth.x === first.x && fourth.y > first.y, 'Xét nghiệm thứ tư bắt đầu hàng tiếp theo');
  const all = group.getByRole('checkbox', { name: 'Chọn tất cả' });
  const search = group.getByRole('searchbox');
  const count = group.getByRole('status');
  await all.check();
  assert.equal(await count.innerText(), 'Đã chọn 11/11');
  await all.uncheck();
  assert.equal(await count.innerText(), 'Đã chọn 0/11');
  await group.getByLabel('Glucose E2E').check();
  assert.ok(await all.evaluate(el => el.indeterminate));
  await search.fill('dien giai');
  const matches = group.getByRole('checkbox', { name: 'Chọn kết quả' });
  await matches.check();
  assert.equal(await count.innerText(), 'Đã chọn 11/11');
  await matches.uncheck();
  assert.equal(await count.innerText(), 'Đã chọn 1/11');
  await search.fill('không khớp');
  await search.press('Enter');
  await group.getByText('Không tìm thấy xét nghiệm phù hợp.').waitFor();
  assert.ok(await matches.isDisabled());
  await search.clear();
  assert.ok(await group.getByLabel('Glucose E2E').isChecked());
  await all.check();
  await form.getByRole('button', { name: 'Ghi sự kiện' }).click();
  await form.waitFor({ state: 'hidden' });
  const row = page.locator('.events-table tbody tr');
  await row.getByRole('button', { name: '11 xét nghiệm', exact: true }).waitFor();
  await row.getByRole('button', { name: /^Sửa / }).click();
  const edit = page.getByRole('dialog', { name: 'Sửa sự kiện máy' });
  await checkDrawer(edit);
  assert.ok(await edit.getByLabel('Chọn tất cả').isChecked());
  assert.equal(await edit.getByLabel('Phạm vi ảnh hưởng').inputValue(), 'tests');
  assert.deepEqual(errors, []);
});

test('Khung xem biểu đồ hiện đủ xét nghiệm toàn máy, tìm không dấu và chỉ cho chọn xét nghiệm đang chạy QC', { timeout: 90_000 }, async t => {
  const { app, page, userDataDir, errors } = await launchApp();
  t.after(() => app.close());
  await bootstrapAndLogin(page);
  const seed = await seedOperationalTest(page);
  await page.evaluate(async ({ instrumentId, testId }) => {
    const api = window.qcApi;
    const must = result => { if (!result.ok) throw new Error(result.error.message); return result.data; };
    const second = must(await api.saveTest({ data: { name: 'Điện giải đồ', instrumentId, unit: 'mmol/L' } }));
    must(await api.saveTest({ data: { name: 'Ure', instrumentId } }));
    for (let i = 1; i <= 8; i++) must(await api.saveTest({ data: { name: 'Xét nghiệm phụ ' + i, instrumentId } }));
    const [panel] = await api.listPanels();
    must(await api.savePanel({ id: panel.id, data: { name: panel.name, instrumentId, testIds: [testId, second.id] } }));
    for (const lot of await api.listLots()) {
      must(await api.saveTestLevel({ testId: second.id, data: { level: lot.level, mean: 4, sd: 0.1, qcLotId: lot.id } }));
    }
    const { today } = await api.getBusinessClock();
    must(await api.saveInstrumentEvent({ data: { instrumentId, kind: 'maintenance', date: today, afterRun: 0,
      testIds: [], lotOld: '', lotNew: '', note: 'Kiểm tra máy', performedBy: 'KTV E2E' } }));
  }, seed);
  await openPage(page, 'Sổ sự kiện máy');
  const eventSearch = page.getByRole('searchbox', { name: 'Tìm sự kiện máy' });
  await eventSearch.fill('dien giai');
  await page.getByRole('button', { name: 'Toàn máy (11)' }).click();
  const scope = page.getByRole('dialog', { name: 'Phạm vi sự kiện' });
  await checkDrawer(scope);
  assert.equal(await scope.getByRole('searchbox').count(), 0);
  assert.equal(await scope.getByRole('status').innerText(), 'Toàn máy hiện tại · 11 xét nghiệm');
  assert.equal(await scope.locator('tbody tr').count(), 11);
  await scope.getByRole('cell', { name: 'Điện giải đồ' }).waitFor();
  await page.keyboard.press('Escape');
  await scope.waitFor({ state: 'hidden' });
  await eventSearch.clear();
  await page.getByRole('button', { name: /^Xem biểu đồ QC/ }).click();
  const chart = page.getByRole('dialog', { name: 'Xem biểu đồ QC' });
  await checkDrawer(chart);
  const tests = chart.locator('tbody tr');
  await tests.first().waitFor();
  assert.equal(await tests.count(), 11);
  assert.deepEqual(await chart.getByRole('columnheader').allTextContents(), ['STT', 'Xét nghiệm', 'Thao tác']);
  const unavailable = tests.filter({ hasText: 'Ure' });
  assert.equal(await unavailable.getByRole('button').count(), 0);
  assert.match(await unavailable.innerText(), /Không có trong Nhập QC/);
  const open = chart.getByRole('button', { name: 'Xem biểu đồ Điện giải đồ' });
  const search = chart.getByRole('searchbox');
  await search.fill('dien giai');
  assert.equal(await tests.count(), 1);
  assert.ok(await open.isEnabled());
  await search.fill('không khớp');
  assert.equal(await tests.count(), 0);
  await chart.getByText('Không tìm thấy xét nghiệm phù hợp.').waitFor();
  await search.clear();
  assert.equal(await tests.count(), 11);
  await page.screenshot({ path: path.join(userDataDir, 'events-chart.png') });
  console.log('Ảnh khung chọn xét nghiệm:', userDataDir);
  await chart.locator('.modal-f').getByRole('button', { name: 'Đóng' }).click();
  await chart.waitFor({ state: 'hidden' });
  assert.deepEqual(errors, []);
});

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
    const cells = page.locator('.events-table tbody td');
    assert.equal(await cells.nth(0).innerText(), daysAgo(2).split('-').reverse().join('/'));
    assert.equal(await cells.nth(1).innerText(), 'Trước khi chạy QC');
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
    assert.equal(await form.getByRole('searchbox').count(), 0);
    assert.equal(await form.getByRole('status').innerText(), 'Đã chọn 1/1');
    assert.ok(await form.getByLabel('Chọn tất cả').isChecked());
    await form.getByRole('button', { name: 'Ghi sự kiện' }).click();
    await form.waitFor({ state: 'hidden' });
    const row = page.locator('.events-table tbody tr');
    await row.getByText('Calibrator lô CAL-01').waitFor();
    assert.equal(await row.getByRole('cell').nth(0).innerText(), today.split('-').reverse().join('/'));
    assert.equal(await row.getByRole('cell').nth(1).innerText(), 'Sau lần chạy QC 1');
    const statusCell = row.getByRole('cell').nth(7);
    assert.equal(await statusCell.innerText(), 'Còn hiệu lực');
    const scopeLink = row.getByRole('button', { name: '1 xét nghiệm' });
    await scopeLink.click();
    const scope = page.getByRole('dialog', { name: 'Phạm vi sự kiện' });
    await checkDrawer(scope);
    assert.equal(await scope.getByRole('searchbox').count(), 0);
    assert.equal(await scope.getByRole('status').innerText(), 'Khi ghi sự kiện · 1 xét nghiệm');
    assert.equal(await scope.locator('tbody td').last().innerText(), 'Glucose E2E');
    await scope.locator('.modal-f').getByRole('button', { name: 'Đóng' }).click();
    await scope.waitFor({ state: 'hidden' });
    await page.screenshot({ path: path.join(userDataDir, 'events-page.png') });
    await page.getByLabel('Lọc theo trạng thái').selectOption('voided');
    await page.getByText('Không tìm thấy sự kiện phù hợp').waitFor();
    assert.equal(await page.locator('.events-table').getByRole('columnheader').count(), 9);
    assert.equal(await row.count(), 0);
    assert.equal(await page.getByRole('button', { name: 'Xoá bộ lọc' }).count(), 0);
    await page.getByLabel('Lọc theo trạng thái').selectOption({ label: 'Tất cả trạng thái' });
    await scopeLink.waitFor();
    await page.getByLabel('Kỳ xem').selectOption('range');
    await page.getByLabel('Từ ngày', { exact: true }).waitFor();
    await page.getByLabel('Đến ngày', { exact: true }).waitFor();
    await row.getByRole('button', { name: /^Xem biểu đồ QC/ }).click();
    const chart = page.getByRole('dialog', { name: 'Xem biểu đồ QC' });
    await checkDrawer(chart);
    const glucose = chart.getByRole('button', { name: 'Xem biểu đồ Glucose E2E' });
    await glucose.waitFor();
    assert.equal(await chart.getByRole('searchbox').count(), 0);
    assert.equal(await chart.getByRole('radio').count(), 0);
    await glucose.click();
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
    const cancelled = statusCell.getByText('Đã huỷ', { exact: true });
    await cancelled.waitFor();
    assert.equal(await row.getByRole('cell').nth(3).innerText(), 'Hiệu chuẩn');
    assert.equal(await statusCell.innerText(), 'Đã huỷ');
    const height = (await row.boundingBox()).height;
    const tooltip = statusCell.getByRole('tooltip');
    await cancelled.hover();
    await tooltip.waitFor();
    assert.match(await tooltip.innerText(), /Lý do huỷ: Ghi nhầm xét nghiệm/);
    assert.match(await tooltip.innerText(), /Người huỷ: Quản trị E2E/);
    assert.equal((await row.boundingBox()).height, height);
    await page.mouse.move(0, 0);
    await tooltip.waitFor({ state: 'hidden' });
    await statusCell.locator('[aria-describedby]').focus();
    await tooltip.waitFor();
    await page.keyboard.press('Escape');
    await tooltip.waitFor({ state: 'hidden' });
    const content = await row.getByRole('cell').nth(5).innerText();
    assert.match(content, /Hiệu chuẩn lại sau QC loại/);
    assert.doesNotMatch(content, /Lý do huỷ/);
    assert.equal(await row.getByRole('cell').last().getByRole('button').count(), 0, 'sự kiện đã huỷ không sửa được');
    await scopeLink.click();
    await scope.getByText('Glucose E2E').waitFor();
    await page.keyboard.press('Escape');
    await scope.waitFor({ state: 'hidden' });
    await openPage(page, 'Nhập QC & Biểu đồ');
    await selectSeededTest(page);
    await page.locator('.qc-legend').first().waitFor();
    assert.equal(await page.locator('.qc-legend').getByText('Sự kiện máy').count(), 0);
    assert.deepEqual(errors, []);
  } finally {
    await app.close();
  }
});
