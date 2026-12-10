import assert from 'node:assert/strict';
import test from 'node:test';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { bootstrapAndLogin, launchApp, openPage } from './helpers.mjs';
import { sodiumPlan, sodiumRuns, sodiumWorkbookRows } from '../tests/fixtures/ep15-sodium.mjs';

async function confirm(page, label) {
  await page.locator('.confirm-modal').getByRole('button', { name: label, exact: true }).click();
}

test('Natri EP15 chạy trọn luồng trên Electron: tạo, nhập Excel, ký, in và lập phiên bản mới', { timeout: 100_000 }, async () => {
  const { app, page, errors, userDataDir } = await launchApp();
  try {
    await page.setViewportSize({ width: 1366, height: 900 });
    await bootstrapAndLogin(page);
    await openPage(page, 'Báo cáo & Biểu mẫu');
    await page.locator('.report-template-summary').click();
    const methodForm = page.locator('.report-template-fields').filter({ hasText: 'Thẩm định phương pháp' });
    await page.waitForFunction(() => document.getElementById('reportFormCode-method')?.value === 'QC-EP15');
    assert.equal(await methodForm.getByLabel('Mã biểu mẫu', { exact: true }).inputValue(), 'QC-EP15');
    await methodForm.getByLabel('Mã biểu mẫu', { exact: true }).fill('BM-TD-07');
    await methodForm.getByLabel('Phiên bản', { exact: true }).fill('2.3');
    await methodForm.getByLabel('Ngày hiệu lực', { exact: true }).fill('01/11/2026');
    await methodForm.getByRole('button', { name: 'Lưu', exact: true }).click();
    await page.waitForFunction(async () => (await window.qcApi.getReportTemplateSettings()).method.effectiveDate === '2026-11-01');
    await methodForm.screenshot({ path: path.join(userDataDir, 'ep15-cau-hinh-bieu-mau.png') });
    await page.evaluate(async () => {
      const must = (result) => { if (!result.ok) throw Error(result.error.message); return result.data; };
      must(await window.qcApi.saveInstrument({ data: { name: 'Máy điện giải thử nghiệm' } }));
      must(await window.qcApi.addTeaAnalyte({
        name: 'Xét nghiệm tham chiếu mô phỏng có tên dài trong danh mục để đo mức hiển thị khi mở danh sách gợi ý',
        abbreviation: 'XNDAI', unit: 'U/L',
      }));
    });
    await openPage(page, 'Thẩm định phương pháp');
    const begin = page.getByRole('button', { name: '+ Lập hồ sơ EP15', exact: true });
    const create = page.getByRole('dialog', { name: 'Lập hồ sơ xác minh EP15' });
    const assay = create.getByRole('combobox', { name: 'Xét nghiệm', exact: true });
    const cancel = create.getByRole('button', { name: 'Huỷ', exact: true });
    const machine = create.getByLabel('Máy xét nghiệm');
    for (const width of [1366, 1050, 809]) {
      await page.setViewportSize({ width, height: 720 });
      await begin.click();
      const list = create.getByRole('listbox', { name: 'Xét nghiệm' });
      assert.equal(await assay.getAttribute('aria-expanded'), 'false', 'Mở hộp lập hồ sơ chưa xổ danh sách');
      assert.equal(await list.count(), 0);
      const machineBefore = await machine.boundingBox();
      const cancelBefore = await cancel.boundingBox();
      if (width === 809) await page.screenshot({ path: path.join(userDataDir, 'ep15-lap-ho-so-gon.png') });
      await assay.click();
      await list.waitFor();
      const listBefore = await list.boundingBox();
      assert.ok(listBefore.height >= 200, 'Danh sách phải có đủ chiều cao để xem nhiều xét nghiệm');
      assert.ok(await list.getByRole('option').count() > 7);
      assert.ok(listBefore.y + listBefore.height <= 720, 'Danh sách không vượt cửa sổ');
      assert.ok(await list.evaluate((element) => {
        const box = element.getBoundingClientRect();
        return element.contains(document.elementFromPoint(box.x + box.width / 2, box.bottom - 12));
      }), 'Phần cuối danh sách vẫn hiển thị và bấm được ngoài khung hộp thoại');
      assert.ok(cancelBefore.y + cancelBefore.height <= 720, 'Nút Huỷ nằm trong cửa sổ');
      assert.deepEqual(await machine.boundingBox(), machineBefore);
      assert.deepEqual(await cancel.boundingBox(), cancelBefore);
      if (width === 809) await page.screenshot({ path: path.join(userDataDir, 'ep15-chon-xet-nghiem.png') });
      await assay.fill('XNDAI');
      const label = create.getByRole('option', { name: /XNDAI/ }).locator('span');
      assert.ok(await label.evaluate((element) => {
        const text = document.createRange();
        text.selectNodeContents(element);
        const box = element.getBoundingClientRect();
        return element.scrollWidth <= element.clientWidth && [...text.getClientRects()].every((line) =>
          line.left >= box.left - 1 && line.right <= box.right + 1 && line.bottom <= box.bottom + 1);
      }), 'Tên dài phải đọc được đầy đủ, xuống dòng khi không đủ chỗ');
      assert.deepEqual(await cancel.boundingBox(), cancelBefore, 'Lọc danh sách không thay kích thước hộp thoại');
      await assay.fill('khong-co-xet-nghiem-xyz');
      await list.getByText('Không tìm thấy xét nghiệm phù hợp', { exact: true }).waitFor();
      assert.deepEqual(await machine.boundingBox(), machineBefore);
      assert.equal(await create.getByRole('button', { name: 'Lập hồ sơ', exact: true }).isDisabled(), true);
      await assay.press('Escape');
      await list.waitFor({ state: 'hidden' });
      assert.equal(await create.isVisible(), true, 'Esc chỉ thu danh sách, không đóng hộp thoại');
      await cancel.click();
      await create.waitFor({ state: 'hidden' });
    }
    await begin.click();
    await assay.fill('Sodium');
    await assay.press('Enter');
    await create.getByRole('listbox', { name: 'Xét nghiệm' }).waitFor({ state: 'hidden' });
    assert.equal(await assay.inputValue(), 'Sodium (Na)');
    await assay.click();
    await create.getByRole('option', { name: 'Sodium (Na)', exact: true, selected: true }).waitFor();
    await assay.press('Escape');
    assert.equal(await create.getByLabel('Đơn vị', { exact: true }).inputValue(), 'mmol/L');
    await create.getByRole('button', { name: 'Lập hồ sơ', exact: true }).click();
    await page.getByRole('heading', { name: 'Phương pháp và phạm vi' }).waitFor();
    await page.locator('.method-study-top').getByRole('heading', { name: 'Sodium (Na)', exact: true }).waitFor();
    await page.locator('.method-study-meta').getByText('Máy điện giải thử nghiệm · mmol/L', { exact: true }).waitFor();
    assert.equal(await page.getByRole('button', { name: 'Kế hoạch', exact: true }).getAttribute('aria-current'), 'step');
    for (const width of [1680, 1366, 1050]) {
      await page.setViewportSize({ width, height: 900 });
      await page.locator('.app-shell').evaluate((element) => Promise.all(element.getAnimations().map((animation) => animation.finished)));
      const header = page.getByRole('region', { name: 'Thông tin và tiến trình hồ sơ', exact: true });
      assert.ok((await header.boundingBox()).height <= 150, 'Phần đầu hồ sơ gọn ở ' + width);
      const navigation = header.getByRole('group', { name: 'Hồ sơ xác minh', exact: true });
      const tabBoxes = await navigation.getByRole('button').evaluateAll((buttons) => buttons.map((button) => {
        const { width, left, right } = button.getBoundingClientRect();
        return { width, left, right };
      }));
      assert.equal(tabBoxes.length, 4);
      assert.ok(tabBoxes.every((box) => Math.abs(box.width - tabBoxes[0].width) < 1), 'Bốn tab rộng bằng nhau');
      const gaps = tabBoxes.slice(1).map((box, index) => box.left - tabBoxes[index].right);
      assert.ok(gaps.every((gap) => Math.abs(gap - gaps[0]) < 1) && gaps[0] > 32, 'Các tab có khoảng cách đều và thoáng hơn');
      assert.ok((await navigation.boundingBox()).height <= 48, 'Bốn bước nằm trên một hàng tab mảnh');
      assert.equal(await page.locator('main').evaluate((element) => element.scrollWidth - element.clientWidth), 0);
      if (width === 1366 || width === 1050) await header.screenshot({ path: path.join(userDataDir, 'ep15-dau-ho-so-' + width + '.png') });
    }
    assert.equal(await page.getByRole('group', { name: 'Phạm vi và phương pháp', exact: true }).count(), 1);
    assert.equal(await page.getByRole('group', { name: 'Vật liệu QC', exact: true }).count(), 2);
    assert.equal(await page.locator('.method-summary').count(), 0);
    const sopRule = await page.getByLabel(/^SOP cho phép/).locator('..').boundingBox();
    const addLevel = await page.getByRole('button', { name: '+ Thêm mức 3', exact: true }).boundingBox();
    assert.equal(addLevel.y - sopRule.y - sopRule.height, 16);
    // Chọn nhanh loại bệnh phẩm, thêm để dùng lại và không thay ô nhập khi xoá gợi ý.
    const specimenPicker = page.getByRole('dialog', { name: 'Chọn nhanh loại mẫu', exact: true });
    await page.getByRole('button', { name: 'Chọn nhanh loại mẫu', exact: true }).click();
    await specimenPicker.getByText('Huyết thanh', { exact: true }).waitFor();
    await specimenPicker.getByRole('button', { name: 'Thêm', exact: true }).click();
    await specimenPicker.locator('input[aria-invalid="true"]').waitFor();
    await specimenPicker.getByRole('textbox', { name: 'Thêm loại mẫu mới', exact: true }).fill('Dịch não tuỷ thử nghiệm');
    await specimenPicker.getByRole('button', { name: 'Thêm', exact: true }).click();
    await specimenPicker.locator('.mrow').filter({ hasText: 'Dịch não tuỷ thử nghiệm' }).getByRole('button', { name: 'Chọn', exact: true }).click();
    assert.equal(await page.getByLabel('Loại mẫu', { exact: true }).inputValue(), 'Dịch não tuỷ thử nghiệm');
    for (const [label, preset] of [['Nguyên lý', 'ISE trực tiếp'], ['Hệ thuốc thử', 'Hệ thuốc thử điện giải']]) {
      const pickerLabel = label.toLocaleLowerCase('vi');
      const trigger = page.getByRole('button', { name: 'Chọn nhanh ' + pickerLabel, exact: true });
      const picker = page.getByRole('dialog', { name: 'Chọn nhanh ' + pickerLabel, exact: true });
      await trigger.click();
      await picker.locator('.mrow').filter({ hasText: preset }).getByRole('button', { name: 'Chọn', exact: true }).click();
      assert.equal(await page.getByLabel(label, { exact: true }).inputValue(), preset);
      await trigger.click();
      const custom = label + ' tuỳ chỉnh';
      await picker.getByRole('textbox', { name: 'Thêm ' + pickerLabel + ' mới', exact: true }).fill(custom);
      await picker.getByRole('button', { name: 'Thêm', exact: true }).click();
      await picker.locator('.mrow').filter({ hasText: custom }).getByRole('button', { name: 'Chọn', exact: true }).click();
      assert.equal(await page.getByLabel(label, { exact: true }).inputValue(), custom);
      await trigger.click();
      await picker.getByRole('button', { name: 'Xoá ' + custom, exact: true }).click();
      await picker.getByText(custom, { exact: true }).waitFor({ state: 'hidden' });
      await picker.getByRole('button', { name: 'Đóng hộp thoại', exact: true }).click();
      assert.equal(await page.getByLabel(label, { exact: true }).inputValue(), custom);
    }
    await page.getByRole('button', { name: 'Chọn nhanh loại mẫu', exact: true }).click();
    await specimenPicker.getByRole('button', { name: 'Xoá Dịch não tuỷ thử nghiệm', exact: true }).click();
    await specimenPicker.getByText('Dịch não tuỷ thử nghiệm', { exact: true }).waitFor({ state: 'hidden' });
    await specimenPicker.getByRole('button', { name: 'Đóng hộp thoại', exact: true }).click();
    assert.equal(await page.getByLabel('Loại mẫu', { exact: true }).inputValue(), 'Dịch não tuỷ thử nghiệm');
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
        [index ? 'Độ lặp lại (%CV)' : 'Độ lặp lại (mmol/L)', level.repeatClaim], [index ? 'Độ chụm (%CV)' : 'Độ chụm (mmol/L)', level.labClaim],
        ['Nguồn tuyên bố độ chụm', level.precisionSource], ['Giá trị ấn định (mmol/L)', level.target],
        ['Nguồn giá trị ấn định · mã chứng chỉ', level.targetSource], ['Bất định (mmol/L)', level.uncertainty],
        [index ? 'Bias cho phép (%)' : 'Bias cho phép (mmol/L)', level.biasLimit], ['Nguồn giới hạn Bias', level.biasSource],
      ]) await panel.getByLabel(label, { exact: true }).fill(value);
      if (index) await panel.getByLabel('Hệ số phủ k').fill(level.coverage);
    }
    await page.setViewportSize({ width: 1366, height: 900 });
    // Đợi thanh điều hướng kết thúc chuyển động sau khi đổi cỡ cửa sổ để ảnh không chụp giữa chừng.
    await page.locator('.app-shell').evaluate((element) => Promise.all(element.getAnimations().map((animation) => animation.finished)));
    await page.locator('main').evaluate((element) => { element.scrollTop = 0; });
    await page.screenshot({ path: path.join(userDataDir, 'ep15-ke-hoach.png') });
    await page.locator('.method-panel').filter({ has: page.getByRole('heading', { name: 'Mức 1 · Vật liệu và tiêu chí', exact: true }) })
      .screenshot({ path: path.join(userDataDir, 'ep15-nhom-truong.png') });
    await page.getByRole('button', { name: 'Chốt kế hoạch', exact: true }).click();
    await confirm(page, 'Chốt kế hoạch');
    await page.getByRole('heading', { name: 'Số đo EP15' }).waitFor();
    assert.equal(await page.getByRole('button', { name: 'Dữ liệu', exact: true }).getAttribute('aria-current'), 'step');
    await page.getByRole('button', { name: 'Kế hoạch', exact: true }).click();
    await page.locator('.method-quick-button:disabled').nth(2).waitFor();
    for (const label of ['loại mẫu', 'nguyên lý', 'hệ thuốc thử']) {
      await page.getByRole('button', { name: 'Chọn nhanh ' + label, exact: true }).waitFor();
      assert.equal(await page.getByRole('button', { name: 'Chọn nhanh ' + label, exact: true }).isDisabled(), true);
    }
    await page.getByRole('button', { name: 'Dữ liệu', exact: true }).click();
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
    assert.equal(await page.evaluate(async () => (await window.qcApi.getMethodStudy(new URLSearchParams(location.hash.split('?')[1]).get('id'))).study.valid_runs), 5);
    const calculationBeforeView = await page.evaluate(async () => (await window.qcApi.getMethodStudy(new URLSearchParams(location.hash.split('?')[1]).get('id'))).calculation);
    for (const width of [1680, 1366, 1050]) {
      await page.setViewportSize({ width, height: 900 });
      await page.locator('.app-shell').evaluate((element) => Promise.all(element.getAnimations().map((animation) => animation.finished)));
      await page.getByRole('button', { name: 'Kết quả', exact: true }).click();
      const result = page.getByRole('heading', { name: 'Kết quả xác minh', exact: true });
      await result.waitFor();
      const number = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 4 });
      for (const [index, level] of calculationBeforeView.levels.entries()) {
        const summary = page.getByRole('group', { name: 'Tóm tắt mức ' + (index + 1), exact: true });
        const unit = sodiumPlan.levels[index].claimKind === 'cv' ? '%' : 'mmol/L';
        assert.deepEqual((await summary.locator('.method-result-value').allTextContents()).map((text) => text.trim()),
          [number.format(level.repeat.observed) + ' ' + unit, number.format(level.lab.observed) + ' ' + unit, number.format(level.bias) + ' mmol/L']);
      }
      await page.locator('.method-result-details').first().locator('summary').click();
      await page.getByRole('cell', { name: 'Bias quan sát', exact: true }).first().waitFor();
      assert.equal(await page.locator('main').evaluate((element) => element.scrollWidth - element.clientWidth), 0, 'Nội dung EP15 phải vừa khung ở ' + width);
      assert.equal(await page.locator('.method-panel td').first().evaluate((element) => getComputedStyle(element).fontSize), '13.5px');
      if (width === 1366) {
        await page.locator('.method-result-details').first().locator('summary').click();
        await page.locator('main').evaluate((element) => { element.scrollTop = 0; });
        await page.screenshot({ path: path.join(userDataDir, 'ep15-tom-tat.png') });
      }
      await page.getByRole('button', { name: 'Dữ liệu', exact: true }).click();
    }
    assert.deepEqual(await page.evaluate(async () => (await window.qcApi.getMethodStudy(new URLSearchParams(location.hash.split('?')[1]).get('id'))).calculation), calculationBeforeView,
      'Chuyển bước và mở phần tóm tắt không làm thay đổi kết quả tính');
    // Số liệu mô phỏng chạy trước ngày chốt kế hoạch nên phải giải trình khi gửi.
    await page.getByLabel('Lý do sửa dữ liệu hoặc giải trình khi gửi xem xét').fill('Số liệu mô phỏng chạy trước ngày chốt');
    await page.getByRole('button', { name: 'Gửi xem xét', exact: true }).click();
    await page.getByRole('heading', { name: 'Xem xét và phê duyệt' }).waitFor();
    assert.equal(await page.getByRole('button', { name: 'Phê duyệt', exact: true }).getAttribute('aria-current'), 'step');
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
    assert.equal(await page.locator('.method-step.is-complete').count(), 4);
    await page.getByRole('button', { name: 'Xem báo cáo', exact: true }).click();
    const report = page.getByRole('dialog', { name: 'Xem trước báo cáo EP15', exact: true });
    await report.frameLocator('iframe').getByText('PHIẾU XÁC NHẬN GIÁ TRỊ SỬ DỤNG CỦA PHƯƠNG PHÁP', { exact: true }).waitFor();
    await report.frameLocator('iframe').getByText(/Hai mức đáp ứng tiêu chí mô phỏng đã chốt/).waitFor();
    await report.frameLocator('iframe').getByText('Mã biểu mẫu: BM-TD-07', { exact: true }).waitFor();
    await report.frameLocator('iframe').getByText('Phiên bản: 2.3', { exact: true }).waitFor();
    await report.frameLocator('iframe').getByText('Ngày hiệu lực: 01/11/2026', { exact: true }).waitFor();
    await page.waitForTimeout(600);
    await page.screenshot({ path: path.join(userDataDir, 'ep15-xem-truoc.png') });
    const pdf = path.join(userDataDir, 'natri-ep15.pdf');
    await app.evaluate(({ dialog }, filePath) => { dialog.showSaveDialog = async () => ({ canceled: false, filePath }); }, pdf);
    await report.getByRole('button', { name: 'In / PDF' }).click();
    const until = Date.now() + 10000;
    while (!existsSync(pdf) && Date.now() < until) await new Promise((resolve) => setTimeout(resolve, 100));
    assert.equal(readFileSync(pdf).subarray(0, 5).toString(), '%PDF-');
    console.log('PDF EP15 mô phỏng: ' + pdf);
    console.log('Ảnh giao diện EP15: ' + userDataDir);
    await report.getByRole('button', { name: 'Đóng', exact: true }).click();
    await page.evaluate(async () => {
      const result = await window.qcApi.saveReportTemplateSettings({ data: { kind: 'method', formCode: 'BM-TD-08', version: '3.0', effectiveDate: '2026-11-25' } });
      if (!result.ok) throw Error(result.error.message);
    });
    await page.getByRole('button', { name: 'Xem báo cáo', exact: true }).click();
    await report.frameLocator('iframe').getByText('Mã biểu mẫu: BM-TD-07', { exact: true }).waitFor();
    await report.frameLocator('iframe').getByText('Ngày hiệu lực: 01/11/2026', { exact: true }).waitFor();
    assert.equal(await report.frameLocator('iframe').getByText(/BM-TD-08/).count(), 0);
    await report.getByRole('button', { name: 'Đóng', exact: true }).click();
    await page.getByRole('button', { name: 'Tạo phiên bản mới', exact: true }).click();
    const revising = page.getByRole('dialog', { name: 'Tạo phiên bản mới', exact: true });
    await revising.getByLabel('Lý do', { exact: true }).fill('Thử trên lô mới');
    await revising.getByRole('button', { name: 'Tạo phiên bản mới', exact: true }).click();
    await page.locator('.method-study-top').getByText(/Phiên bản 2/).waitFor();
    await page.getByRole('button', { name: 'Phê duyệt', exact: true }).click();
    await page.getByRole('button', { name: 'Xem báo cáo', exact: true }).click();
    await report.frameLocator('iframe').getByText('Mã biểu mẫu: BM-TD-08', { exact: true }).waitFor();
    await report.frameLocator('iframe').getByText('Ngày hiệu lực: 25/11/2026', { exact: true }).waitFor();
    await report.getByRole('button', { name: 'Đóng', exact: true }).click();
    await page.getByRole('button', { name: 'Phiên bản trước', exact: true }).click();
    await page.locator('.method-study-top').getByText('Đã ký', { exact: true }).waitFor();
    assert.deepEqual(errors, []);
  } finally {
    await app.close();
  }
});

test('Danh sách EP15 lọc trạng thái kết hợp tìm kiếm và hiển thị số phiên hợp lệ đã lưu', { timeout: 60_000 }, async () => {
  const { app, page, errors, userDataDir } = await launchApp();
  try {
    await page.setViewportSize({ width: 1366, height: 900 });
    await bootstrapAndLogin(page);
    const fixture = await page.evaluate(async ({ plan, runs }) => {
      const api = window.qcApi;
      const must = (result) => { if (!result.ok) throw Error(result.error.message); return result.data; };
      const first = must(await api.saveInstrument({ data: { name: 'Máy điện giải A' } }));
      const second = must(await api.saveInstrument({ data: { name: 'Máy điện giải B' } }));
      const { assays } = await api.listMethodStudies();
      const sodium = assays.find((assay) => assay.name === 'Sodium (Na)');
      const potassium = assays.find((assay) => assay.name === 'Potassium (K)');
      if (!sodium || !potassium) throw Error('Thiếu xét nghiệm trong danh mục tham chiếu');
      for (const status of ['draft', 'collecting', 'review', 'signed', 'cancelled', 'other-machine']) {
        let detail = must(await api.saveMethodStudy({ action: 'create', teaRefKey: status === 'other-machine' ? potassium.tea_ref_key : sodium.tea_ref_key,
          instrumentId: status === 'other-machine' ? second.id : first.id, unit: 'mmol/L' }));
        const save = async (command) => {
          detail = must(await api.saveMethodStudy({ ...command, id: detail.study.id, rowVersion: detail.study.row_version }));
        };
        if (['collecting', 'review', 'signed'].includes(status)) await save({ action: 'freeze', plan });
        if (status === 'collecting') {
          // Đủ ngày và số đo chưa đủ để tính phiên hợp lệ: QC không đạt hoặc thiếu một ô đều bị loại.
          const partial = structuredClone(runs);
          partial[3].qc = 'fail';
          partial[3].note = 'QC mô phỏng không đạt';
          partial[4].values[0][4] = '';
          await save({ action: 'save-runs', runs: partial, reason: 'Dữ liệu mô phỏng để đối chiếu tiến độ' });
        }
        if (status === 'review' || status === 'signed') await save({ action: 'submit', runs, reason: 'Dữ liệu mô phỏng chạy trước ngày chốt kế hoạch' });
        if (status === 'signed') await save({ action: 'sign', review: { decision: 'pass', rationale: 'Đáp ứng tiêu chí mô phỏng', action: '', nceRef: '' } });
        if (status === 'cancelled') await save({ action: 'cancel', reason: 'Huỷ hồ sơ mô phỏng' });
      }
      return { first: first.id, second: second.id, studies: (await api.listMethodStudies()).studies };
    }, { plan: sodiumPlan, runs: sodiumRuns });
    await openPage(page, 'Thẩm định phương pháp');
    const filters = page.getByRole('group', { name: 'Lọc nhanh trạng thái hồ sơ', exact: true });
    const tab = (label) => filters.getByRole('button', { name: label, exact: true });
    const expectCount = async (label, count) => {
      await page.waitForFunction(({ label, count }) => {
        const button = [...document.querySelectorAll('.method-status-filters button')].find((element) => element.getAttribute('aria-label') === label);
        return button?.querySelector('.count')?.textContent === String(count);
      }, { label, count });
    };
    await expectCount('Tất cả', 6);
    const statuses = [['Tất cả', '', 6], ['Nháp', 'draft', 2], ['Đang thực hiện', 'collecting', 1], ['Chờ duyệt', 'review', 1], ['Đã ký', 'signed', 1], ['Đã huỷ', 'cancelled', 1]];
    for (const [label, status, count] of statuses) {
      await expectCount(label, count);
      await tab(label).click();
      assert.equal(await tab(label).getAttribute('aria-pressed'), 'true');
      const expected = fixture.studies.filter((study) => !status || study.status === status);
      assert.equal(await page.locator('.method-table tbody tr').count(), expected.length);
      for (const study of expected) {
        const row = page.getByRole('row').filter({ hasText: study.study_code });
        assert.equal(await row.locator('.method-run-progress span').textContent(), study.valid_runs + '/5');
        assert.deepEqual(await row.getByRole('progressbar').evaluate((element) => ({ value: element.value, max: element.max })), { value: study.valid_runs, max: 5 });
      }
    }
    assert.equal(fixture.studies.find((study) => study.status === 'collecting').valid_runs, 3);
    await tab('Đang thực hiện').click();
    await page.getByLabel('Máy xét nghiệm').selectOption(fixture.second);
    await expectCount('Tất cả', 1);
    await expectCount('Đang thực hiện', 0);
    assert.equal(await tab('Đang thực hiện').getAttribute('aria-pressed'), 'true');
    await page.getByText('Không có hồ sơ phù hợp', { exact: true }).waitFor();
    await tab('Nháp').click();
    await page.getByRole('cell', { name: /Potassium/ }).waitFor();
    await page.getByLabel('Tìm hồ sơ', { exact: true }).fill('Sodium');
    await expectCount('Tất cả', 0);
    await page.getByText('Không có hồ sơ phù hợp', { exact: true }).waitFor();
    await page.getByLabel('Tìm hồ sơ', { exact: true }).fill('');
    await page.getByLabel('Người lập').selectOption(fixture.studies[0].owner_name);
    await page.getByLabel('Năm').selectOption(fixture.studies[0].created_at.slice(0, 4));
    await expectCount('Nháp', 1);
    await page.getByLabel('Máy xét nghiệm').selectOption('');
    await expectCount('Nháp', 2);
    await tab('Tất cả').click();
    assert.deepEqual((await page.evaluate(() => window.qcApi.listMethodStudies())).studies, fixture.studies,
      'Lọc và xem tiến độ không làm thay đổi hồ sơ đã lưu');
    for (const width of [1680, 1366, 1050]) {
      await page.setViewportSize({ width, height: 900 });
      await page.locator('.app-shell').evaluate((element) => Promise.all(element.getAnimations().map((animation) => animation.finished)));
      assert.equal(await page.locator('main').evaluate((element) => element.scrollWidth - element.clientWidth), 0, 'Danh sách phải vừa khung ở ' + width);
      if (width === 1366) await page.screenshot({ path: path.join(userDataDir, 'ep15-danh-sach.png') });
    }
    // Danh sách đang mở phải cập nhật bộ đếm khi hồ sơ đổi trạng thái qua IPC.
    await page.evaluate(async (study) => {
      const result = await window.qcApi.saveMethodStudy({ action: 'cancel', id: study.id, rowVersion: study.row_version, reason: 'Huỷ hồ sơ mô phỏng đang hiển thị' });
      if (!result.ok) throw Error(result.error.message);
    }, fixture.studies.find((study) => study.status === 'draft' && study.instrument_id === fixture.first));
    await expectCount('Nháp', 1);
    await expectCount('Đã huỷ', 2);
    await expectCount('Tất cả', 6);
    assert.deepEqual(errors, []);
    console.log('Ảnh danh sách EP15: ' + path.join(userDataDir, 'ep15-danh-sach.png'));
  } finally {
    await app.close();
  }
});
