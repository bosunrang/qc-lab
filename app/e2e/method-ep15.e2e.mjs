import assert from 'node:assert/strict';
import test from 'node:test';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { bootstrapAndLogin, launchApp, openPage } from './helpers.mjs';
import { sodiumPlan, sodiumWorkbookRows } from '../tests/fixtures/ep15-sodium.mjs';

async function confirm(page, label) {
  await page.locator('.confirm-modal').getByRole('button', { name: label, exact: true }).click();
}

test('Natri EP15 chạy trọn luồng trên Electron: tạo, nhập Excel, ký, in và lập phiên bản mới', { timeout: 100_000 }, async () => {
  const { app, page, errors, userDataDir } = await launchApp();
  try {
    await page.setViewportSize({ width: 1366, height: 900 });
    await bootstrapAndLogin(page);
    await page.evaluate(async () => {
      const must = (result) => { if (!result.ok) throw Error(result.error.message); return result.data; };
      const machine = must(await window.qcApi.saveInstrument({ data: { name: 'Máy điện giải thử nghiệm' } }));
      must(await window.qcApi.saveTest({ data: { name: 'Sodium (Na)', instrumentId: machine.id, unit: 'mmol/L' } }));
    });
    await openPage(page, 'Xác minh & thẩm định');
    await page.getByRole('button', { name: '+ Lập hồ sơ EP15', exact: true }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Lập hồ sơ', exact: true }).click();
    await page.getByRole('heading', { name: 'Phương pháp và phạm vi' }).waitFor();
    for (const [label, value] of [
      ['Phạm vi sử dụng', sodiumPlan.scope], ['Loại mẫu', sodiumPlan.specimen], ['Nguyên lý', sodiumPlan.principle],
      ['Hệ thuốc thử', sodiumPlan.reagent], ['Lô thuốc thử', sodiumPlan.reagentLot], ['Hiệu chuẩn', sodiumPlan.calibration],
      ['Tài liệu nhà sản xuất · phiên bản', sodiumPlan.ifu], ['SOP · phiên bản', sodiumPlan.sop],
    ]) await page.getByLabel(label, { exact: true }).fill(value);
    await page.getByRole('textbox', { name: 'Ngày bắt đầu dự kiến' }).fill('01/06/2025');
    for (const [index, level] of sodiumPlan.levels.entries()) {
      const panel = page.locator('section.method-panel').filter({ has: page.getByRole('heading', { name: 'Mức ' + (index + 1) + ' · Vật liệu và tiêu chí' }) });
      await panel.getByLabel('Dạng tuyên bố độ chụm').selectOption(level.claimKind);
      await panel.getByLabel('Bất định giá trị ấn định').selectOption(level.uncertaintyKind);
      await panel.getByLabel('Dạng giới hạn Bias').selectOption(level.biasKind);
      for (const [label, value] of [
        ['Mã mẫu', level.sampleCode], ['Vật liệu', level.material], ['Lô vật liệu', level.lot], ['Nhà cung cấp', level.supplier],
        [index ? 'Lặp lại (%CV)' : 'Lặp lại (mmol/L)', level.repeatClaim], [index ? 'Trong phòng (%CV)' : 'Trong phòng (mmol/L)', level.labClaim],
        ['Nguồn tuyên bố độ chụm', level.precisionSource], ['Giá trị ấn định (mmol/L)', level.target],
        ['Nguồn giá trị ấn định · mã chứng chỉ', level.targetSource], ['Bất định (mmol/L)', level.uncertainty],
        [index ? 'Bias cho phép (%)' : 'Bias cho phép (mmol/L)', level.biasLimit], ['Nguồn giới hạn Bias', level.biasSource],
      ]) await panel.getByLabel(label, { exact: true }).fill(value);
      if (index) await panel.getByLabel('Hệ số phủ k').fill(level.coverage);
    }
    await page.getByRole('button', { name: 'Chốt kế hoạch', exact: true }).click();
    await confirm(page, 'Chốt kế hoạch');
    await page.getByRole('heading', { name: 'Số đo EP15' }).waitFor();
    const workbook = await page.evaluate(async (rows) => {
      const result = await window.qcApi.exportTableXlsx({
        sheetName: 'EP15-v1',
        headers: ['Ngày chạy', 'Phiên', 'Mức', 'Mã mẫu', 'Lần lặp', 'Giá trị', 'Đơn vị', 'QC phiên', 'Ghi chú phiên'], rows,
      });
      if (!result.ok) throw Error(result.error.message);
      return result.data;
    }, sodiumWorkbookRows());
    await page.locator('.method-page input[type=file]').setInputFiles({
      name: 'natri-mo-phong.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: Buffer.from(workbook, 'base64'),
    });
    const preview = page.getByRole('dialog', { name: 'Xem trước dữ liệu Excel', exact: true });
    await preview.getByText('natri-mo-phong.xlsx · Thêm 5 phiên · Thay 0 phiên').waitFor();
    await preview.getByRole('button', { name: 'Mức 2', exact: true }).click();
    await preview.getByRole('cell', { name: '149', exact: true }).first().waitFor();
    await preview.getByRole('button', { name: 'Nhập dữ liệu', exact: true }).click();
    await preview.waitFor({ state: 'hidden' });
    await page.locator('.method-summary').getByText('5/5', { exact: true }).waitFor();
    for (const width of [1680, 1366, 1050]) {
      await page.setViewportSize({ width, height: 900 });
      await page.getByRole('button', { name: 'Kết quả', exact: true }).click();
      const result = page.getByRole('heading', { name: 'Kết quả xác minh', exact: true });
      await result.waitFor();
      assert.equal(await page.locator('main').evaluate((element) => element.scrollWidth - element.clientWidth), 0, 'Nội dung EP15 phải vừa khung ở ' + width);
      assert.equal(await page.locator('.method-panel td').first().evaluate((element) => getComputedStyle(element).fontSize), '13.5px');
      await page.getByRole('button', { name: 'Dữ liệu', exact: true }).click();
    }
    // Số liệu mô phỏng chạy trước ngày chốt kế hoạch nên phải giải trình khi gửi.
    await page.getByLabel('Lý do sửa dữ liệu hoặc giải trình khi gửi xem xét').fill('Số liệu mô phỏng chạy trước ngày chốt');
    await page.getByRole('button', { name: 'Gửi xem xét', exact: true }).click();
    await page.getByRole('heading', { name: 'Xem xét và phê duyệt' }).waitFor();
    await page.getByRole('button', { name: 'Trả về thực hiện', exact: true }).click();
    const returning = page.getByRole('dialog', { name: 'Trả về thực hiện', exact: true });
    await returning.getByLabel('Lý do', { exact: true }).fill('Đối chiếu lần lặp đầu với hồ sơ mô phỏng');
    await returning.getByRole('button', { name: 'Trả về thực hiện', exact: true }).click();
    await returning.waitFor({ state: 'hidden' });
    await page.getByRole('textbox', { name: 'Phiên 1 mức 1 lần 1', exact: true }).fill('137,1');
    await page.getByLabel('Lý do sửa dữ liệu hoặc giải trình khi gửi xem xét').fill('Cập nhật theo phiếu máy mô phỏng');
    await page.getByRole('button', { name: 'Gửi xem xét', exact: true }).click();
    await page.getByRole('heading', { name: 'Xem xét và phê duyệt' }).waitFor();
    await page.getByLabel(/^Kết luận/).selectOption('pass');
    await page.getByLabel('Căn cứ kết luận', { exact: true }).fill('Hai mức đáp ứng tiêu chí mô phỏng đã chốt.');
    await page.getByRole('button', { name: 'Ký kết luận', exact: true }).click();
    await confirm(page, 'Ký kết luận');
    await page.locator('.method-study-top').getByText('Đã ký', { exact: true }).waitFor();
    await page.getByRole('button', { name: 'Xem báo cáo', exact: true }).click();
    const report = page.getByRole('dialog', { name: 'Xem trước báo cáo EP15', exact: true });
    await report.frameLocator('iframe').getByText('PHIẾU XÁC NHẬN GIÁ TRỊ SỬ DỤNG CỦA PHƯƠNG PHÁP', { exact: true }).waitFor();
    await report.frameLocator('iframe').getByText(/Hai mức đáp ứng tiêu chí mô phỏng đã chốt/).waitFor();
    await page.waitForTimeout(600);
    await page.screenshot({ path: path.join(userDataDir, 'ep15-xem-truoc.png') });
    const pdf = path.join(userDataDir, 'natri-ep15.pdf');
    await app.evaluate(({ dialog }, filePath) => { dialog.showSaveDialog = async () => ({ canceled: false, filePath }); }, pdf);
    await report.getByRole('button', { name: 'In / PDF' }).click();
    const until = Date.now() + 10000;
    while (!existsSync(pdf) && Date.now() < until) await new Promise((resolve) => setTimeout(resolve, 100));
    assert.equal(readFileSync(pdf).subarray(0, 5).toString(), '%PDF-');
    console.log('PDF EP15 mô phỏng: ' + pdf);
    await report.getByRole('button', { name: 'Đóng', exact: true }).click();
    await page.getByRole('button', { name: 'Tạo phiên bản mới', exact: true }).click();
    const revising = page.getByRole('dialog', { name: 'Tạo phiên bản mới', exact: true });
    await revising.getByLabel('Lý do', { exact: true }).fill('Thử trên lô mới');
    await revising.getByRole('button', { name: 'Tạo phiên bản mới', exact: true }).click();
    await page.locator('.method-study-top').getByText(/Phiên bản 2/).waitFor();
    await page.getByRole('button', { name: 'Phiên bản trước', exact: true }).click();
    await page.locator('.method-study-top').getByText('Đã ký', { exact: true }).waitFor();
    assert.deepEqual(errors, []);
  } finally {
    await app.close();
  }
});
