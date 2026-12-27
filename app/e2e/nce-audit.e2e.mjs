// Kiểm tra lựa chọn bằng chứng trên Electron bằng hồ sơ và máy tạm.
import assert from 'node:assert/strict';
import test from 'node:test';
import { launchApp, bootstrapAndLogin, seedOperationalTest, openPage, todayIn } from './helpers.mjs';

async function setup(t, pairs) {
  const { app, page, errors } = await launchApp();
  t.after(async () => { await app.close(); });
  await bootstrapAndLogin(page);
  const f = await seedOperationalTest(page);
  const date = await todayIn(page);
  await page.evaluate(async ({ pairs, date, testId }) => {
    for (const [i, pair] of pairs.entries()) for (const [j, val] of pair.entries()) {
      const result = await window.qcApi.addPoint({ data: { testId, level: j + 1, date, runId: String(i + 1), val } });
      if (!result.ok) throw Error(result.error.message);
    }
  }, { pairs, date, testId: f.testId });
  await openPage(page, 'Khắc phục sự cố');
  return { ...f, page, errors };
}

test('NCE · lựa chọn nhóm QC xác minh khi 2-2s chỉ có một điểm ở mỗi mức', { timeout: 90000 }, async t => {
  const { page, errors } = await setup(t, [[5, 15], [5.5, 16.25], [4.9, 15], [5.1, 15]]);
  await page.getByRole('button', { name: /Lần chạy QC/ }).click();
  await page.locator('.nce-queue-item').getByRole('button', { name: 'Lập hồ sơ' }).click();
  const modal = page.getByRole('dialog', { name: 'Lập hồ sơ NCE', exact: true });
  await modal.locator('#nceCorrection').fill('Đã giữ kết quả và kiểm tra máy');
  await modal.locator('input[name="nceHold"]').first().check();
  await modal.getByRole('button', { name: 'Lập hồ sơ', exact: true }).click();
  const steps = page.getByRole('navigation', { name: 'Các bước xử lý hồ sơ' });
  await steps.getByRole('button', { name: /Xác minh kỹ thuật/ }).click();
  await page.getByRole('button', { name: 'Ghi đánh giá', exact: true }).click();
  const bias = await page.locator('#techIncidentBias').inputValue();
  assert.equal(await page.locator('#techN').inputValue(), '');
  await page.locator('#techVerification').check();
  await page.locator('#techVerificationFrom').selectOption({ index: 1 });
  await page.locator('#techVerificationTo').selectOption({ index: 1 });
  assert.equal(await page.locator('#techN').inputValue(), '2');
  const measured = await page.locator('#techDispersion').inputValue();
  assert.ok(measured && Number.isFinite(Number(measured)));
  assert.equal(await page.locator('#techIncidentBias').inputValue(), bias);
  await page.getByRole('button', { name: 'Lưu nháp', exact: true }).click();
  await page.getByRole('button', { name: 'Tiếp tục bản nháp', exact: true }).click();
  assert.equal(await page.locator('#techN').inputValue(), '2');
  assert.deepEqual(errors, []);
});

test('NCE · chọn máy, xét nghiệm và đối chiếu lần QC ở bước cho hoạt động trở lại', { timeout: 90000 }, async t => {
  const { page, errors, instrumentId, testName } = await setup(t, [[5, 15]]);
  await page.getByRole('button', { name: '+ Lập hồ sơ từ nguồn khác', exact: true }).click();
  const modal = page.getByRole('dialog', { name: 'Lập hồ sơ NCE từ nguồn khác' });
  await modal.locator('#nceInstrument').selectOption(instrumentId);
  await modal.getByRole('checkbox', { name: testName }).check();
  await modal.locator('#nceDescription').fill('Thay đầu hút trên máy xét nghiệm.');
  await modal.locator('#nceCorrection').fill('Đã kiểm tra sau thay thế.');
  await modal.getByLabel('Không cần', { exact: true }).check();
  await modal.getByRole('button', { name: 'Lập hồ sơ', exact: true }).click();
  await page.getByRole('navigation', { name: 'Các bước xử lý hồ sơ' }).getByRole('button', { name: /Cho hoạt động trở lại/ }).click();
  const panel = page.locator('.nce-release-verification', { hasText: 'Phạm vi xác minh' });
  assert.match(await panel.innerText(), /Máy E2E/);
  assert.ok((await panel.innerText()).includes(testName));
  await panel.locator('#relEquipment').check();
  assert.deepEqual(errors, []);
});
