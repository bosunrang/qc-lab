// Dùng hồ sơ Electron tạm để đối chiếu giao diện với dữ liệu thực lưu.
import test from 'node:test';
import assert from 'node:assert/strict';
import { bootstrapAndLogin, countIpcCalls, launchApp, login, openPage, TECH, resizeAndWaitForLayout, seedOperationalTest, todayIn } from './helpers.mjs';

function offset(day, days) {
  const date = new Date(day + 'T00:00:00Z');
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}
const display = day => day.split('-').reverse().join('/');

test('Lập NCE một màn hình: nhiều mức, hồi cứu, hạn cấu hình, huỷ và lưu khi chưa giữ kết quả', { timeout: 120_000 }, async () => {
  const { app, page, errors } = await launchApp();
  try {
    await bootstrapAndLogin(page);
    const { testId, testName } = await seedOperationalTest(page);
    const today = await todayIn(page);
    const runDate = offset(today, -3);
    await page.evaluate(async ({ testId, runDate }) => {
      const api = window.qcApi;
      const config = await api.getNceConfig();
      const saved = await api.saveNceConfig({ data: { ...config, dueDays: { low: 11, capa: 33 } } });
      if (!saved.ok) throw Error(saved.error.message);
      for (const [level, val] of [[1, 6], [2, 17.1]]) {
        const result = await api.addPoint({ data: { testId, date: runDate, runId: 'QC-A', level, val } });
        if (!result.ok) throw Error(result.error.message);
      }
    }, { testId, runDate });
    await openPage(page, 'Khắc phục sự cố');
    await page.getByRole('button', { name: /Lần chạy QC/ }).click();
    const create = page.locator('.nce-queue-item').getByRole('button', { name: 'Lập hồ sơ' });
    const modal = page.getByRole('dialog', { name: 'Lập hồ sơ NCE', exact: true });
    const cancel = modal.getByRole('button', { name: 'Huỷ', exact: true });
    await create.click();
    await cancel.click();
    await modal.waitFor({ state: 'hidden' });
    await create.click();
    const summary = modal.locator('.nce-create-summary');
    assert.equal(await summary.locator('strong').innerText(), testName);
    assert.equal(await summary.locator('.tag.rej').innerText(), 'Bị loại');
    const text = await summary.innerText();
    for (const part of ['Máy E2E', display(runDate), 'QC-A', 'Mức 1 · Lô E2E-1A', 'Mức 2 · Lô E2E-2A', '1-3s']) assert.ok(text.includes(part), text);
    assert.match(await modal.locator('#nceDescription').inputValue(), /M1.*M2/);
    assert.equal(await modal.locator('[aria-required="true"]').count(), 5);
    assert.equal(await modal.locator('input[name=nceHold]:checked').count(), 0);
    assert.equal(await modal.locator('#nceDetected').isDisabled(), true);
    const due = modal.locator('#nceDue');
    const detected = modal.locator('#nceDetected');
    const retrospective = modal.getByLabel('Nhập hồi cứu');
    const save = modal.getByRole('button', { name: 'Lập hồ sơ', exact: true });
    await page.waitForFunction(() => document.querySelector('#nceDue')?.value);
    assert.equal(await due.inputValue(), display(offset(today, 11)));
    for (const [width, height] of [[1366, 768], [1280, 720], [480, 640]]) {
      await resizeAndWaitForLayout(page, width, height);
      const box = await modal.locator('.modal-b').evaluate(el => ({
        x: el.scrollWidth - el.clientWidth, y: el.scrollHeight - el.clientHeight,
        rows: [...el.querySelectorAll('.nce-create-management .datebox, #nceOwner')].map(item => {
          const rect = item.getBoundingClientRect();
          return [rect.y, rect.height];
        }),
      }));
      assert.equal(box.x, 0, 'không tràn ngang ở ' + width);
      if (width >= 1280) {
        assert.equal(box.y, 0, 'không cuộn biểu mẫu ban đầu ở ' + width);
        assert.equal(box.rows.length, 3);
        assert.deepEqual(box.rows, Array(3).fill(box.rows[0]));
      }
      const footer = await save.boundingBox();
      assert.ok(footer && footer.y + footer.height <= height);
    }
    await resizeAndWaitForLayout(page, 1366, 768);
    const enterDate = async (field, date) => { await field.fill(date); await field.press('Tab'); };
    await due.focus(); await due.press('Tab');
    await retrospective.check();
    assert.equal(await detected.inputValue(), '');
    assert.equal(await due.inputValue(), '');
    await enterDate(detected, runDate);
    assert.equal(await due.inputValue(), display(offset(runDate, 11)));
    await enterDate(due, offset(today, 5));
    await retrospective.uncheck();
    assert.equal(await detected.inputValue(), display(today));
    assert.equal(await due.inputValue(), display(offset(today, 5)), 'hạn tự chọn được giữ khi thay ngày phát hiện');
    await enterDate(due, '');
    assert.equal(await due.inputValue(), display(offset(today, 11)));
    await modal.getByLabel('Chưa dừng/giữ').check();
    await modal.getByRole('status').filter({ hasText: 'Vẫn có thể lập hồ sơ' }).waitFor();
    const correction = modal.locator('#nceCorrection');
    await correction.fill('Đã kiểm tra lại thiết bị.');
    await cancel.click();
    await page.locator('.confirm-modal').getByRole('button', { name: 'Tiếp tục sửa' }).click();
    assert.equal(await correction.inputValue(), 'Đã kiểm tra lại thiết bị.');
    await enterDate(due, '31/02/2026');
    await save.click();
    await modal.getByRole('alert').filter({ hasText: 'Nhập ngày hợp lệ' }).waitFor();
    await retrospective.check();
    assert.equal(await due.inputValue(), '31/02/2026', 'đổi ngày phát hiện không làm mất hạn đang sửa');
    await retrospective.uncheck();
    assert.equal((await page.evaluate(() => window.qcApi.listNce())).length, 0);
    await enterDate(due, '');
    await save.click();
    await page.locator('.nce-dossier-summary').waitFor();
    const records = await page.evaluate(() => window.qcApi.listNce());
    assert.equal(records.length, 1);
    assert.equal(records[0].due_date, offset(today, 11));
    assert.equal(records[0].detected_at, today);
    assert.equal(records[0].hold_results, 0);
    assert.deepEqual(errors, []);
  } finally { await app.close(); }
});

test('NCE từ nguồn khác: lưu ngày hồi cứu và hạn tự chọn sau khi sửa lỗi', { timeout: 90_000 }, async () => {
  const { app, page, errors } = await launchApp();
  try {
    await bootstrapAndLogin(page);
    const today = await todayIn(page);
    await openPage(page, 'Khắc phục sự cố');
    await page.getByRole('button', { name: '+ Lập hồ sơ từ nguồn khác', exact: true }).click();
    const modal = page.getByRole('dialog', { name: 'Lập hồ sơ NCE từ nguồn khác' });
    await modal.locator('#nceSource').selectOption('reagent');
    await modal.locator('#ncePhase').selectOption('pre');
    await modal.locator('#nceDescription').fill('Phát hiện vật tư không đúng quy cách.');
    await modal.locator('#nceCorrection').fill('Đã cách ly vật tư.');
    await modal.getByLabel('Không cần', { exact: true }).check();
    await modal.getByLabel('Nhập hồi cứu').check();
    const detected = modal.locator('#nceDetected');
    const due = modal.locator('#nceDue');
    const save = modal.getByRole('button', { name: 'Lập hồ sơ', exact: true });
    await detected.fill(offset(today, -2)); await detected.press('Tab');
    await due.fill(offset(today, -3)); await due.press('Tab');
    await save.click();
    await modal.getByRole('alert').filter({ hasText: 'Hạn hoàn thành không được trước ngày phát hiện' }).waitFor();
    await due.fill(offset(today, 15)); await due.press('Tab');
    await save.click();
    await page.locator('.nce-dossier-summary').waitFor();
    const records = await page.evaluate(() => window.qcApi.listNce());
    assert.equal(records.length, 1);
    assert.equal(records[0].source, 'reagent');
    assert.equal(records[0].phase, 'pre');
    assert.equal(records[0].detected_at, offset(today, -2));
    assert.equal(records[0].due_date, offset(today, 15));
    assert.deepEqual(errors, []);
  } finally { await app.close(); }
});

test('Kỹ thuật viên lập hồ sơ dùng hạn tự động mà không gọi kênh Cài đặt', { timeout: 90_000 }, async t => {
  const { app, page, errors } = await launchApp();
  t.after(() => app.close());
  await bootstrapAndLogin(page);
  const tech = { ...TECH };
  await page.evaluate(async user => {
    const created = await window.qcApi.createUser({ data: { ...user, role: 'technician' } });
    if (!created.ok) throw new Error(created.error.message);
  }, tech);
  await page.getByRole('button', { name: 'Đăng xuất' }).first().click();
  await login(page, tech);
  await openPage(page, 'Khắc phục sự cố');
  const calls = await countIpcCalls(app, ['nce:getConfig']);
  await page.getByRole('button', { name: '+ Lập hồ sơ từ nguồn khác', exact: true }).click();
  const modal = page.getByRole('dialog', { name: 'Lập hồ sơ NCE từ nguồn khác' });
  await modal.getByText('Hệ thống sẽ tính hạn khi lưu.', { exact: true }).waitFor();
  await modal.locator('#nceDescription').fill('Phát hiện lỗi thiết bị trong ca trực.');
  await modal.locator('#nceCorrection').fill('Đã ngừng sử dụng thiết bị.');
  await modal.getByLabel('Không cần', { exact: true }).check();
  await modal.getByRole('button', { name: 'Lập hồ sơ', exact: true }).click();
  await page.locator('.nce-dossier-summary').waitFor();
  const [record] = await page.evaluate(() => window.qcApi.listNce());
  assert.ok(record.due_date >= record.detected_at);
  assert.equal((await calls.read())['nce:getConfig'], 0);
  assert.deepEqual(errors, []);
});
