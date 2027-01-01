// Bộ chọn xét nghiệm dùng chung (kế hoạch kiến trúc D.8) ở Báo cáo và Phân
// tích Westgard: một ô chọn có tìm kiếm (`SearchSelect`, cùng ô ở Ngoại kiểm),
// tìm không dấu. Trước 2026-09-26, Westgard chỉ hạ chữ thường nên gõ
// "dien giai" không tìm được "Điện giải".
import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';
import { ADMIN, bootstrapAndLogin, launchApp, login, openPage, resizeAndWaitForLayout, seedOperationalTest } from './helpers.mjs';
import { checkDropdownColors } from './dropdown-colors.mjs';

async function checkMenu(menu, anchor) {
  const box = await menu.evaluate(el => {
    const r = el.getBoundingClientRect();
    const css = getComputedStyle(el);
    return {
      visible: r.top >= 0 && r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth
        && [r.top + 2, r.bottom - 2].every(y => el.contains(document.elementFromPoint(r.left + r.width / 2, y))),
      left: r.left, width: r.width, top: r.top, bottom: r.bottom,
      shadow: css.boxShadow, border: css.borderBottomWidth, background: css.backgroundColor,
    };
  });
  const field = await anchor.boundingBox();
  assert.ok(box.visible, 'Hai mép danh sách đều nhìn thấy và nhận được thao tác ' + JSON.stringify(box));
  assert.deepEqual([box.shadow, box.border, box.background], ['none', '1px', 'rgb(255, 255, 255)']);
  assert.ok(Math.abs(box.left - field.x) < 1 && Math.abs(box.width - field.width) < 1, 'Danh sách thẳng với ô mở');
  assert.ok(box.bottom <= field.y || box.top >= field.y + field.height, 'Danh sách không che ô nhập');
}

test('Westgard, Six Sigma và báo cáo ngày chọn máy cụ thể và phân biệt xét nghiệm trùng tên khi đổi máy', { timeout: 90_000 }, async () => {
  const { app, page, errors } = await launchApp();
  try {
    await bootstrapAndLogin(page);
    const seeded = await seedOperationalTest(page);
    await page.evaluate(async ({ testId, testName }) => {
      const api = window.qcApi;
      const must = result => {
        if (!result.ok) throw new Error(JSON.stringify(result.error));
        return result.data;
      };
      const { today } = await api.getBusinessClock();
      must(await api.addPoint({ data: { testId, level: 1, date: today, val: 5 } }));
      const machine = must(await api.saveInstrument({ data: { name: 'AU480' } }));
      for (const [name, unit] of [[testName, 'mg/dL'], ['Sodium', 'mmol/L']]) {
        must(await api.saveTest({ data: { name, instrumentId: machine.id, unit } }));
      }
      must(await api.saveSigmaPeriod({
        testId, period: today.slice(0, 7), teaSource: 'lab',
        levels: [1, 2].map(level => ({ level, cv: 1, biasEqa: 0 })),
      }));
    }, seeded);

    await openPage(page, 'Phân tích Westgard');
    const machine = page.getByLabel('Máy xét nghiệm', { exact: true });
    const input = page.locator('#wgTestSelect');
    const count = page.locator('#wgTestCount');
    assert.equal(await machine.inputValue(), seeded.instrumentId);
    assert.equal(await machine.locator('option[value=""]').count(), 0);
    assert.equal(await count.innerText(), '(1)');
    assert.equal(await input.inputValue(), 'Glucose E2E');
    await page.getByRole('heading', { name: 'Bảng điểm QC', exact: true }).waitFor();
    await page.locator('.wg-table').first().waitFor();
    await page.locator('.wg-export-actions button:enabled').first().waitFor();
    await input.fill('Sodium');
    await page.locator('.search-select-empty').waitFor();
    await input.press('Escape');

    await machine.selectOption({ label: 'AU480' });
    assert.equal(await count.innerText(), '(2)');
    assert.doesNotMatch(await input.inputValue(), /AU480|· LOT/);
    await page.getByText('Chưa có mức QC đang vận hành').waitFor();
    assert.equal(await page.locator('.wg-table').count(), 0);
    assert.equal(await page.locator('.wg-export-actions button:disabled').count(), 2);
    await input.fill('Sodium');
    await page.getByRole('listbox').getByRole('option').click();
    assert.equal(await input.inputValue(), 'Sodium');
    await machine.selectOption({ label: 'Máy E2E' });
    assert.equal(await count.innerText(), '(1)');
    assert.equal(await input.inputValue(), 'Glucose E2E');

    await openPage(page, 'Six Sigma & Sai số');
    const sigma = page.locator('#sgTestSelect');
    const noLevel = page.locator('#sgTestSelectNoLevel');
    const sigmaCount = page.locator('#sgTestCount');
    const period = page.locator('.sg-period-table');
    await period.waitFor();
    for (const width of [600, 1024, 1366, 1920]) {
      await resizeAndWaitForLayout(page, width, 900);
      const setupWidth = await page.locator('.sg-top-grid > .panel').first().evaluate(panel => panel.clientWidth);
      const [machineBox, testBox, unitBox, sourceBox, valueBox] = await Promise.all(
        [machine, sigma, page.locator('#sg-unit'), page.locator('#sg-tea-source'), page.locator('#sg-tea-value')]
          .map(field => field.boundingBox()),
      );
      assert.ok(Math.abs(sourceBox.x - machineBox.x) < 1
        && Math.abs(sourceBox.x + sourceBox.width - testBox.x - testBox.width) < 1,
        `Sigma ${width}px: nguồn TEa rộng bằng hai ô máy và xét nghiệm`);
      assert.ok(Math.abs(valueBox.x - unitBox.x) < 1 && Math.abs(valueBox.width - unitBox.width) < 1,
        `Sigma ${width}px: tiêu chí TEa thẳng cột với đơn vị`);
      if (setupWidth <= 500) {
        assert.ok(unitBox.y > testBox.y && sourceBox.y > unitBox.y && valueBox.y > sourceBox.y,
          `Sigma ${width}px: đơn vị, nguồn và tiêu chí TEa lần lượt xuống hàng khi khung hẹp`);
      } else {
        assert.ok(Math.abs(unitBox.y - testBox.y) < 1 && Math.abs(sourceBox.y - valueBox.y) < 1,
          `Sigma ${width}px: bộ lọc và TEa thẳng hàng trong khung rộng`);
      }
    }
    assert.equal(await machine.inputValue(), seeded.instrumentId);
    assert.equal(await machine.locator('option[value=""]').count(), 0);
    assert.equal(await sigmaCount.innerText(), '(1)');
    assert.equal(await sigma.inputValue(), 'Glucose E2E');
    await sigma.fill('Sodium');
    await page.locator('.search-select-empty').waitFor();
    await sigma.press('Escape');

    await machine.selectOption({ label: 'AU480' });
    await noLevel.waitFor();
    assert.equal(await sigmaCount.innerText(), '(2)');
    assert.equal(await noLevel.inputValue(), 'Glucose E2E');
    assert.equal(await page.locator('#sg-unit').inputValue(), 'mg/dL');
    assert.equal(await period.count(), 0, 'không hiện kỳ của xét nghiệm cùng tên trên máy khác');
    await noLevel.fill('Sodium');
    assert.deepEqual(await page.getByRole('listbox').getByRole('option').allTextContents(), ['Sodium']);
    await page.getByRole('listbox').getByRole('option').click();
    assert.equal(await noLevel.inputValue(), 'Sodium');
    await machine.selectOption({ label: 'Máy E2E' });
    await period.waitFor();
    assert.equal(await page.locator('#sg-unit').inputValue(), 'mmol/L');
    assert.equal(await sigma.inputValue(), 'Glucose E2E');

    await openPage(page, 'Báo cáo & Biểu mẫu');
    const report = page.locator('.report-filter-grid');
    const reportMachine = report.getByLabel('Máy xét nghiệm', { exact: true });
    const reportTest = report.locator('#rTest');
    const reportCount = report.locator('#reportTestCount');
    const reportGroup = report.locator('#rLotGroup');
    const dateRange = () => report.locator('.date-text').evaluateAll(fields => fields.map(field => field.value));
    assert.equal(await reportMachine.inputValue(), seeded.instrumentId);
    assert.equal(await reportMachine.locator('option[value=""]').count(), 0);
    const dates = await dateRange();
    assert.equal(dates.length, 2);
    await page.locator('#reportNceAppendix').uncheck();
    assert.equal(await reportCount.innerText(), '(1)');
    assert.equal(await reportTest.inputValue(), 'Tất cả xét nghiệm');
    await reportGroup.locator('option').filter({ hasText: 'E2E-1A' }).waitFor({ state: 'attached' });
    await reportGroup.selectOption('all');
    await reportTest.fill('Sodium');
    await page.locator('.search-select-empty').waitFor();
    await reportTest.press('Escape');
    await reportMachine.selectOption({ label: 'AU480' });
    assert.equal(await reportCount.innerText(), '(2)');
    assert.equal(await reportTest.inputValue(), 'Tất cả xét nghiệm');
    await reportGroup.locator('option[value="all"]').waitFor({ state: 'attached' });
    assert.doesNotMatch(await reportGroup.textContent(), /E2E-1A/);
    await reportTest.fill('Sodium');
    await page.getByRole('listbox').getByRole('option').click();
    assert.equal(await reportTest.inputValue(), 'Sodium');
    await reportTest.fill('Glucose AU480');
    assert.deepEqual(await page.getByRole('listbox').getByRole('option').allTextContents(), ['Glucose E2E']);
    await reportTest.press('Escape');
    await reportMachine.selectOption({ label: 'Máy E2E' });
    assert.equal(await reportTest.inputValue(), 'Tất cả xét nghiệm');
    assert.deepEqual(await dateRange(), dates);
    assert.equal(await page.locator('#reportNceAppendix').isChecked(), false);
    assert.deepEqual(errors, []);
  } finally {
    await app.close();
  }
});

test('Westgard, Sigma và báo cáo ngày dùng chung máy đến khi đăng xuất', { timeout: 90_000 }, async () => {
  const { app, page, errors } = await launchApp();
  try {
    await bootstrapAndLogin(page);
    const seeded = await seedOperationalTest(page);
    const au480 = await page.evaluate(async () => {
      const api = window.qcApi;
      const machine = await api.saveInstrument({ data: { name: 'AU480' } });
      if (!machine.ok) throw Error(machine.error.message);
      const test = await api.saveTest({ data: { name: 'Sodium', instrumentId: machine.data.id, unit: 'mmol/L' } });
      if (!test.ok) throw Error(test.error.message);
      return machine.data.id;
    });
    const westgard = page.locator('#wgMachineSelect');
    const sigma = page.locator('#sgMachineSelect');
    const report = page.locator('#rMachineSelect');
    await openPage(page, 'Phân tích Westgard');
    await westgard.selectOption(au480);
    await openPage(page, 'Six Sigma & Sai số');
    assert.equal(await sigma.inputValue(), au480);
    assert.equal(await page.inputValue('#sgTestSelectNoLevel'), 'Sodium');
    await openPage(page, 'Báo cáo & Biểu mẫu');
    assert.equal(await report.inputValue(), au480);
    assert.equal(await page.inputValue('#rTest'), 'Tất cả xét nghiệm');
    await report.selectOption(seeded.instrumentId);
    await openPage(page, 'Phân tích Westgard');
    assert.equal(await westgard.inputValue(), seeded.instrumentId);
    await openPage(page, 'Six Sigma & Sai số');
    await sigma.selectOption(au480);
    await openPage(page, 'Tổng quan');
    await openPage(page, 'Phân tích Westgard');
    assert.equal(await westgard.inputValue(), au480);
    assert.equal(await page.inputValue('#wgTestSelect'), 'Sodium');
    await page.getByRole('button', { name: 'Đăng xuất', exact: true }).click();
    await login(page, ADMIN);
    await openPage(page, 'Phân tích Westgard');
    assert.equal(await westgard.inputValue(), seeded.instrumentId);
    assert.deepEqual(errors, []);
  } finally {
    await app.close();
  }
});

test('đồng bộ xét nghiệm qua ba thẻ, giữ riêng lựa chọn tất cả và mở được xét nghiệm ngoài Panel', { timeout: 90_000 }, async () => {
  const { app, page, errors } = await launchApp();
  try {
    await bootstrapAndLogin(page);
    const seeded = await seedOperationalTest(page);
    const created = await page.evaluate(instrumentId => window.qcApi.saveTest({
      data: { name: 'Sodium', instrumentId, unit: 'mmol/L' },
    }), seeded.instrumentId);
    assert.ok(created.ok);
    async function choose(selector, name) {
      await page.locator(selector).fill(name);
      await page.getByRole('listbox').getByRole('option', { name, exact: true }).click();
    }
    await openPage(page, 'Phân tích Westgard');
    await choose('#wgTestSelect', 'Sodium');
    await openPage(page, 'Six Sigma & Sai số');
    assert.equal(await page.inputValue('#sgTestSelectNoLevel'), 'Sodium');
    await openPage(page, 'Báo cáo & Biểu mẫu');
    assert.equal(await page.inputValue('#rTest'), 'Sodium');
    assert.equal(await page.inputValue('#rPanelSelect'), '');
    await choose('#rTest', 'Tất cả xét nghiệm');
    await openPage(page, 'Phân tích Westgard');
    assert.equal(await page.inputValue('#wgTestSelect'), 'Sodium');
    await openPage(page, 'Báo cáo & Biểu mẫu');
    assert.equal(await page.inputValue('#rTest'), 'Tất cả xét nghiệm');
    await choose('#rTest', seeded.testName);
    await openPage(page, 'Six Sigma & Sai số');
    assert.equal(await page.inputValue('#sgTestSelect'), seeded.testName);
    await choose('#sgTestSelect', 'Sodium');
    await openPage(page, 'Tổng quan');
    await openPage(page, 'Phân tích Westgard');
    assert.equal(await page.inputValue('#wgTestSelect'), 'Sodium');
    await page.getByRole('button', { name: 'Đăng xuất', exact: true }).click();
    await login(page, ADMIN);
    await openPage(page, 'Phân tích Westgard');
    assert.equal(await page.inputValue('#wgTestSelect'), seeded.testName);
    assert.deepEqual(errors, []);
  } finally {
    await app.close();
  }
});

test('ô tìm/chọn xét nghiệm toàn app: chọn chữ, xoá nhanh và giữ đúng lựa chọn hoặc tên nháp', { timeout: 120_000 }, async () => {
  const { app, page, errors, userDataDir } = await launchApp();
  try {
    await bootstrapAndLogin(page);
    const seeded = await seedOperationalTest(page);
    const created = await page.evaluate((instrumentId) => window.qcApi.saveTest({ data: { name: 'Điện giải đồ E2E', instrumentId, unit: 'mmol/L' } }), seeded.instrumentId);
    assert.equal(created.ok, true, JSON.stringify(created));

    let pickerStyle;
    for (const [label, inputId, countId] of [
      ['Phân tích Westgard', '#wgTestSelect', '#wgTestCount'],
      ['Báo cáo & Biểu mẫu', '#rTest', '#reportTestCount'],
      ['Six Sigma & Sai số', '#sgTestSelect, #sgTestSelectNoLevel', '#sgTestCount'],
    ]) {
      await openPage(page, label);
      const input = page.locator(inputId);
      await input.waitFor();
      if (label === 'Báo cáo & Biểu mẫu') await page.locator('#rPanelSelect').selectOption('');
      assert.equal(await page.locator(countId).innerText(), '(2)', `${label}: đủ hai xét nghiệm`);
      assert.notEqual(await input.inputValue(), '', `${label}: mở trang đã có xét nghiệm được chọn sẵn`);
      if (label === 'Phân tích Westgard') {
        for (const width of [900, 1024, 1049, 1050, 1051, 1100, 1280, 1366, 1920]) {
          // Chờ thanh điều hướng thu gọn hoặc mở rộng trước khi so vị trí hai ô.
          await resizeAndWaitForLayout(page, width, 900);
          const inputBox = await input.boundingBox();
          const machineBox = await page.locator('#wgMachineSelect').boundingBox();
          assert.ok(machineBox.x + machineBox.width < inputBox.x && Math.abs(machineBox.y - inputBox.y) < 1,
            `Westgard ${width}px: ô máy nằm bên trái và thẳng hàng với ô xét nghiệm`);
          const lotBox = await page.locator('#wgLotGroup').boundingBox();
          if (width <= 1100) {
            assert.ok(lotBox.y > inputBox.y && Math.abs(lotBox.x - machineBox.x) < 1 && lotBox.width > 400,
              'Nhóm lô đủ rộng ở hàng kế tiếp tại ' + width);
          }
          if (width === 1920) assert.ok(Math.abs(lotBox.y - inputBox.y) < 1, 'Màn hình rộng giữ cả bộ lọc trên một hàng');
          for (const button of await page.locator('.wg-export-actions .btn').all()) {
            const box = await button.boundingBox();
            assert.ok(box.x >= lotBox.x + lotBox.width && Math.abs(box.y - lotBox.y) < 1, `Westgard ${width}px: nút xuất thẳng hàng ô nhóm lô`);
            assert.ok(Math.abs(box.height - inputBox.height) < 1, 'nút và ô chọn cùng chiều cao');
          }
        }
        await page.locator('.wg-setup-panel').screenshot({ path: path.join(userDataDir, 'westgard-picker-aligned.png') });
      }
      assert.equal(await input.getAttribute('type'), 'text');
      await input.focus();
      assert.equal(await page.getByRole('listbox').count(), 0, `${label}: focus không tự mở danh sách`);
      await input.click();
      {
        await checkMenu(page.getByRole('listbox'), input);
        const selected = page.getByRole('listbox').getByRole('option',{selected:true});
        const other = page.getByRole('listbox').getByRole('option',{selected:false}).first();
        await selected.hover();
        await checkDropdownColors(selected, '--accent', '--on-accent');
        await checkDropdownColors(other, '--surface', '--text-primary');
        await other.hover();
        await checkDropdownColors(other, '--surface-subtle', '--accent');
        await checkDropdownColors(selected, '--accent', '--on-accent');
        const current = await input.inputValue();
        assert.equal(await input.evaluate(el => el.selectionStart === 0 && el.selectionEnd === el.value.length), true, `${label}: bấm chọn toàn bộ tên hiện tại`);
        await input.press('d');
        assert.equal(await input.inputValue(), 'd', 'gõ trực tiếp thay tên hiện tại, không nối thêm vào cuối');
        await input.press('Escape');
        assert.equal(await input.inputValue(), current);
        const clear = page.getByRole('button', { name: 'Xoá nội dung tìm kiếm xét nghiệm', exact: true });
        await clear.click();
        assert.equal(await input.inputValue(), '');
        assert.equal(await input.evaluate(el => document.activeElement === el), true);
        const choices = page.getByRole('listbox').getByRole('option');
        assert.equal(await choices.count(), inputId === '#rTest' ? 3 : 2, 'xoá nội dung hiển thị lại toàn bộ danh sách');
        if (inputId === '#rTest') assert.equal(await choices.first().innerText(), 'Tất cả xét nghiệm');
        if (label === 'Phân tích Westgard') await page.locator('.wg-setup-panel').screenshot({ path: path.join(userDataDir, 'westgard-picker-cleared.png') });
        await input.press('Escape');
        assert.equal(await input.inputValue(), current, 'Escape khôi phục xét nghiệm đang xem');
        await input.focus(); await page.keyboard.press('Tab');
        assert.equal(await clear.evaluate(el => document.activeElement === el), true, 'bàn phím tới được nút xoá');
        await clear.press('Enter');
        assert.equal(await input.inputValue(), '');
        await page.locator('h1').click();
        assert.equal(await input.inputValue(), current, 'rời ô giữ xét nghiệm đang xem');
        await input.click();
      }
      await input.press('Escape');
      await page.keyboard.press('Tab');
      await page.keyboard.press('Shift+Tab');
      assert.equal(await page.getByRole('listbox').count(), 0, `${label}: Tab không mở danh sách`);
      await input.press('ArrowDown');
      await page.getByRole('listbox').waitFor();
      await input.press('Escape');
      await input.fill('dien giai');
      const options = page.locator('[role="listbox"] [role="option"]');
      await options.first().waitFor();
      assert.equal(await options.count(), 1, `${label}: tìm không dấu chỉ còn mục khớp`);
      pickerStyle = await options.first().evaluate((el) => {
        const css = getComputedStyle(el);
        return [css.fontSize, css.minHeight, css.paddingTop, css.paddingLeft, css.borderBottomWidth];
      });
      await input.press('Enter');
      assert.match(await input.inputValue(), /Điện giải đồ E2E/, `${label}: Enter chọn mục khớp`);
      await input.fill('khong co xet nghiem nay');
      await page.locator('.search-select-empty').waitFor();
      await input.press('Enter');
      assert.equal(await input.inputValue(), 'khong co xet nghiem nay', `${label}: không nhận tên tự gõ thành lựa chọn`);
      await input.press('Escape');
      assert.match(await input.inputValue(), /Điện giải đồ E2E/, `${label}: Esc giữ xét nghiệm đang chọn`);
      await input.fill('glucose');
      await page.getByRole('listbox').getByRole('option').first().click();
      assert.match(await input.inputValue(), /Glucose E2E/, `${label}: bấm chuột đổi được xét nghiệm`);
      assert.equal(await input.evaluate((el) => el.selectionStart === el.selectionEnd), true, `${label}: chọn xong không bôi đen chữ`);
    }

    await openPage(page, 'Cấu hình chung');
    await page.getByRole('button', { name: /Lịch sử dữ liệu/ }).click();
    const history = page.locator('#history-test');
    await history.fill('dien giai');
    await page.getByRole('listbox').getByRole('option').first().click();
    assert.match(await history.inputValue(), /Điện giải đồ E2E/);
    await history.click();
    assert.equal(await history.evaluate(el => el.selectionStart === 0 && el.selectionEnd === el.value.length), true);
    await page.getByRole('button', { name: 'Xoá nội dung tìm kiếm xét nghiệm', exact: true }).click();
    assert.equal(await history.inputValue(), '');
    await history.press('Escape');
    assert.match(await history.inputValue(), /Điện giải đồ E2E/);
    await page.getByRole('button', { name: /Danh mục xét nghiệm/ }).click();
    await page.getByRole('button', { name: /Thêm xét nghiệm/ }).click();
    const name = page.locator('#test-name');
    const menu = page.locator('#assayTeaSuggestions');
    await name.click();
    await menu.waitFor();
    for (const [width, height] of [[1920, 1017], [1024, 680], [1366, 768]]) {
      await page.setViewportSize({ width, height });
      await checkMenu(menu, name);
      const inside = await menu.evaluate(el => {
        const card = el.closest('.assay-settings-column').getBoundingClientRect();
        const bounds = el.getBoundingClientRect();
        const rows = Array.from(el.children, item => item.getBoundingClientRect());
        return bounds.bottom < card.bottom && bounds.top > card.top && bounds.left > card.left && bounds.right < card.right
          && rows[5].bottom === bounds.bottom - 1 && el.scrollHeight > el.clientHeight;
      });
      assert.ok(inside, 'Sáu dòng nằm gọn trong khung Thiết lập xét nghiệm ở chiều rộng ' + width);
      await page.screenshot({ path: path.join(userDataDir, 'assay-menu-' + width + '.png') });
    }
    const last = menu.getByRole('option').last();
    await menu.evaluate(el => { el.scrollTop = el.scrollHeight; });
    assert.ok(await last.evaluate(el => el.getBoundingClientRect().bottom <= el.parentElement.getBoundingClientRect().bottom));
    await last.click({ timeout: 3000 });
    assert.notEqual(await name.inputValue(), '', 'Chọn được mục cuối của danh sách dài');
    await name.fill('glucose');
    const suggestion = page.locator('#assayTeaSuggestions [role="option"]').first();
    await suggestion.waitFor();
    const formStyle = await suggestion.evaluate((el) => {
      const css = getComputedStyle(el);
      return [css.fontSize, css.minHeight, css.paddingTop, css.paddingLeft, css.borderBottomWidth];
    });
    assert.deepEqual(formStyle.slice(0, 4), pickerStyle.slice(0, 4), 'gợi ý trong form và ô chọn dùng cùng cách trình bày');
    await page.screenshot({ path: path.join(userDataDir, 'assay-search-shared.png'), fullPage: true });
    await suggestion.click();
    assert.match(await name.inputValue(), /Glucose/i);
    assert.notEqual(await page.locator('input[name="teaRefKey"]').inputValue(), '', 'chọn gợi ý đã gắn liên kết TEa');
    await name.click();
    const selectedTea = page.locator('#assayTeaSuggestions').getByRole('option',{selected:true}).first();
    await selectedTea.hover();
    await checkDropdownColors(selectedTea, '--accent', '--on-accent');
    await name.press('Escape');
    const draftUnit = await page.locator('#test-unit').inputValue();
    await page.getByRole('button', { name: 'Xoá tên xét nghiệm', exact: true }).click();
    assert.equal(await name.inputValue(), '', 'nút xoá trong form làm trống tên nháp');
    assert.equal(await page.locator('input[name="teaRefKey"]').inputValue(), '', 'xoá tên gỡ liên kết TEa cũ');
    assert.equal(await page.locator('#test-unit').inputValue(), draftUnit, 'giữ đơn vị như khi xoá tên bằng bàn phím');
    await name.fill('Xét nghiệm tự đặt mới');
    await name.press('Escape');
    await page.locator('#test-unit').click();
    assert.equal(await name.inputValue(), 'Xét nghiệm tự đặt mới', 'form thêm xét nghiệm vẫn cho phép nhập tên mới');
    await name.click();
    assert.equal(await name.evaluate(el => el.selectionStart === 0 && el.selectionEnd === el.value.length), true);
    await name.fill('Tên xét nghiệm nhập lại');
    await name.press('Escape');
    await page.locator('#test-unit').click();
    assert.equal(await name.inputValue(), 'Tên xét nghiệm nhập lại');
    const advanced = page.locator('.assay-advanced').first();
    await advanced.locator('summary').click();
    const header = advanced.locator('.assay-rule-head');
    await advanced.locator('summary').evaluate(el => el.scrollIntoView({ block: 'start' }));
    const summary = await advanced.locator('summary').boundingBox();
    const head = await header.boundingBox();
    assert.equal(head.y - summary.y - summary.height, 1, 'Chỉ có đường viền giữa tiêu đề Westgard và đầu bảng');
    const columns = await advanced.evaluate(el => ['.assay-rule-head', '.assay-rule-row'].map(selector =>
      Array.from(el.querySelector(selector).children, cell => cell.getBoundingClientRect().left)));
    assert.deepEqual(columns[0], columns[1], 'Các tiêu đề thẳng hàng với nội dung ba cột');
    await page.screenshot({ path: path.join(userDataDir, 'assay-rule-head.png') });
    console.log(`Ảnh kiểm tra: ${userDataDir}`);
    assert.deepEqual(errors, []);
  } finally {
    await app.close();
  }
});
