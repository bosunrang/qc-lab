// Hồi quy cho bản nháp NCE: đổi bước giữ nội dung; thay đổi từ người khác
// không được nâng phiên bản của bản nháp rồi ghi đè dữ liệu đã lưu.
import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';
import { bootstrapAndLogin, launchApp, openPage, resizeAndWaitForLayout, seedOperationalTest, todayIn } from './helpers.mjs';

test('NCE 02: bản nháp bước 1 giữ hạn CAPA tự gia hạn ở bước 6 khi chỉ sửa mô tả', { timeout: 90_000 }, async t => {
  const { app, page, errors, userDataDir } = await launchApp();
  t.after(() => app.close());
  await bootstrapAndLogin(page);
  const { testId } = await seedOperationalTest(page);
  const created = await page.evaluate(async ({ testId, date }) => {
    const api = window.qcApi, user = await api.currentUser();
    const point = await api.addPoint({ data: { testId, level: 1, date, runId: '1', val: 6 } });
    if (!point.ok) throw new Error(point.error.message);
    const result = await api.createNce({ data: {
      source: 'iqc', testId, trigger: { date, runId: '1' }, description: 'QC vượt giới hạn, cần kiểm tra lại',
      correction: 'Đã dừng trả kết quả', holdResults: true, detectedAt: date, ownerUserId: user.id,
    } });
    if (!result.ok) throw new Error(result.error.message);
    return result.data.record;
  }, { testId, date: await todayIn(page) });
  const read = () => page.evaluate(id => window.qcApi.getNce(id), created.id);
  await openPage(page, 'Khắc phục sự cố');
  await page.getByRole('button', { name: 'Mở hồ sơ', exact: true }).click();
  const nav = page.getByRole('navigation', { name: 'Các bước xử lý hồ sơ' });
  const identity = page.getByRole('region', { name: 'Ghi nhận và xử lý tức thời' });
  const edit = identity.getByRole('button', { name: 'Sửa', exact: true });
  await nav.getByRole('button', { name: /Ghi nhận sự cố/ }).click();
  await edit.click();
  const description = 'Chỉ thay đổi mô tả trong khi phân tầng CAPA';
  await identity.locator('#idDesc').fill(description);
  await nav.getByRole('button', { name: /Điều tra & CAPA/ }).click();
  const tier = page.getByRole('region', { name: 'Phân tầng và đánh giá nguy cơ' });
  await tier.locator('#riskS').check();
  await tier.locator('#riskP').check();
  await tier.locator('#riskL').selectOption('low');
  await tier.getByRole('radio', { name: /Xử lý nhanh/ }).check();
  await tier.getByRole('button', { name: 'Lưu phân tầng' }).click();
  const capa = page.locator('.nce-capa-shell');
  await capa.locator(':scope > .panel-head .tag', { hasText: 'Cần bổ sung' }).waitFor();
  await nav.getByRole('button', { name: /Điều tra & CAPA/ }).locator('.nce-stage-status', { hasText: 'Cần bổ sung' }).waitFor();
  assert.equal(await tier.locator('.nce-tier-notes dd').getByText('Chưa ghi nhận', { exact: true }).count(), 2);
  assert.equal(await tier.locator('.nce-capa-overview dd').last().textContent(), '1 × 1 = 1');
  await capa.screenshot({ path: path.join(userDataDir, 'nce-tier-missing.png') });
  console.log(`Ảnh phân tầng thiếu căn cứ: ${userDataDir}`);
  await capa.locator(':scope > .panel-head').getByRole('button', { name: 'Sửa', exact: true }).click();
  await tier.locator('#riskB').fill('SOP thử nghiệm');
  await tier.locator('#tierReason').fill('Đã kiểm tra theo hồ sơ');
  await tier.locator('#riskL').selectOption('high');
  await tier.getByRole('button', { name: 'Lưu phân tầng', exact: true }).click();
  await tier.locator('#tierSel').waitFor({ state: 'detached' });
  await tier.getByText(/Phải xử lý theo CAPA đầy đủ/).waitFor();
  await capa.locator(':scope > .panel-head .tag', { hasText: 'Cần bổ sung' }).waitFor();
  await nav.getByRole('button', { name: /Điều tra & CAPA/ }).locator('.nce-stage-status', { hasText: 'Cần bổ sung' }).waitFor();
  await capa.locator(':scope > .panel-head').getByRole('button', { name: 'Sửa', exact: true }).click();
  await tier.locator('#riskL').selectOption('low');
  await tier.getByRole('radio', { name: /Điều tra & CAPA/ }).check();
  await tier.getByRole('button', { name: 'Lưu phân tầng', exact: true }).click();
  await tier.locator('#tierSel').waitFor({ state: 'detached' });
  const extended = (await read()).record.due_date;
  assert.ok(extended > created.due_date, 'bước 6 tự dời hạn mặc định khi đổi sang CAPA');
  await nav.getByRole('button', { name: /Ghi nhận sự cố/ }).click();
  assert.equal(await identity.locator('#idDesc').inputValue(), description);
  assert.equal(await identity.locator('#idDue').inputValue(), extended.split('-').reverse().join('/'));
  await identity.getByRole('button', { name: 'Lưu', exact: true }).click();
  await edit.waitFor();
  const stored = await read();
  assert.equal(stored.record.description, description);
  assert.equal(stored.record.due_date, extended);
  assert.deepEqual(Object.keys(JSON.parse(stored.revisions.at(-1).changes_json)), ['description']);
  assert.deepEqual(errors, []);
});

test('NCE: lưu bước 3 tự mở bước 4 khi chưa đánh giá ảnh hưởng bệnh nhân', { timeout: 90_000 }, async () => {
  const { app, page, errors } = await launchApp();
  try {
    await bootstrapAndLogin(page);
    const { testId } = await seedOperationalTest(page);
    const date = await todayIn(page);
    await page.evaluate(async ({ testId, date }) => {
      const api = window.qcApi;
      const must = (result) => { if (!result.ok) throw new Error(JSON.stringify(result.error)); return result.data; };
      must(await api.addPoint({ data: { testId, level: 1, date, runId: '1', val: 6 } }));
      const user = await api.currentUser();
      const created = must(await api.createNce({ data: {
        source: 'iqc', testId, trigger: { date, runId: '1' },
        description: 'QC vượt giới hạn, kiểm tra chuyển bước sau xác minh',
        correction: 'Đã giữ kết quả và kiểm tra máy', holdResults: true,
        detectedAt: date, ownerUserId: user.id,
      } }));
      const checklist = Object.fromEntries(['qcMaterial', 'reagent', 'calibration', 'instrument', 'environment', 'operator', 'lotChange'].map((key) => [key, { status: 'ok', note: '' }]));
      must(await api.updateNce({ data: { id: created.record.id, expectedVersion: created.record.row_version, patch: {
        containmentNote: 'Giữ toàn bộ kết quả ca sáng, đã báo phụ trách xét nghiệm.', checklist,
      } } }));
    }, { testId, date });
    await openPage(page, 'Khắc phục sự cố');
    await page.getByRole('region', { name: 'Danh sách hồ sơ NCE' }).getByRole('button', { name: 'Mở hồ sơ' }).click();
    const navigation = page.getByRole('navigation', { name: 'Các bước xử lý hồ sơ' });
    await navigation.getByRole('button', { name: /Xác minh kỹ thuật/, pressed: true }).waitFor();
    const technical = page.getByRole('region', { name: 'Xác minh kỹ thuật IQC' });
    await technical.getByRole('button', { name: 'Ghi đánh giá', exact: true }).click();
    for (const [width, expected] of [[480, Array(10).fill(1)], [800, [2, 2, 2, 2, 2]], [1366, [4, 4, 2]]]) {
      await resizeAndWaitForLayout(page, width, 720);
      const grid = await technical.locator('.nce-technical-input-grid').evaluate(element => {
        const inputs = [...element.querySelectorAll('input')];
        const rows = Object.values(Object.groupBy(inputs, input => input.offsetTop)).map(row => row.length);
        return { rows, overflow: element.scrollWidth - element.clientWidth, last: inputs.slice(-2).map(input => input.id) };
      });
      assert.deepEqual(grid, { rows: expected, overflow: 0, last: ['techTeaSource', 'techSdSource'] }, `Đánh giá định lượng ở ${width}px`);
    }
    const reader = page.locator('.nce-stage-scroll');
    const summary = page.locator('.nce-dossier-summary');
    const footer = page.locator('.nce-stage-footer');
    const bounds = () => Promise.all([summary, navigation, reader].map(el => el.boundingBox()));
    const before = await bounds();
    const [, navBox, readerBox] = before;
    const bottom = readerBox.y + readerBox.height;
    assert.ok(Math.abs(navBox.y + navBox.height - bottom) < 1, 'vùng đọc kéo dài đến đáy cột bước');
    assert.equal(await footer.isVisible(), false, 'ẩn điều hướng ngay khi mở biểu mẫu, trước khi nhập');
    const actions = technical.locator('.nce-editor-actions');
    const start = await actions.boundingBox();
    assert.ok(start.y >= bottom, 'nút lưu nằm sau biểu mẫu dài, không ghim ở đáy');
    await reader.evaluate(el => { el.scrollTop = el.scrollHeight; });
    assert.ok(await reader.evaluate(el => el.scrollTop > 0), 'biểu mẫu kỹ thuật dài cuộn trong khung bên phải');
    assert.deepEqual(await bounds(), before);
    const offset = await reader.evaluate(el => el.scrollTop);
    const end = await actions.boundingBox();
    assert.ok(Math.abs(start.y - offset - end.y) < 1, 'nút lưu cuộn cùng nội dung');
    assert.ok(end.y >= readerBox.y && end.y + end.height <= bottom + 1, 'cuộn hết biểu mẫu sẽ thấy toàn bộ nút lưu');
    await navigation.evaluate(el => { el.scrollTop = el.scrollHeight; });
    assert.ok(await navigation.evaluate(el => el.scrollTop > 0), 'danh sách bước cuộn riêng khi thiếu chiều cao');
    assert.equal(await reader.evaluate(el => el.scrollTop), offset);
    await actions.getByRole('button', { name: 'Huỷ', exact: true }).click();
    assert.equal(await reader.getByRole('button', { name: /Bước trước|Bước sau/ }).count(), 0, 'không có nút chuyển bước dưới bảng khi xem');
    await navigation.getByRole('button', { name: /Ảnh hưởng bệnh nhân/ }).click();
    await navigation.getByRole('button', { name: /Ảnh hưởng bệnh nhân/, pressed: true }).waitFor();
    assert.equal(await reader.evaluate(el => el.scrollTop), 0);
    await navigation.getByRole('button', { name: /Xác minh kỹ thuật/ }).click();
    await technical.getByRole('button', { name: 'Ghi đánh giá', exact: true }).click();
    await technical.locator('#techNature').selectOption('random');
    await technical.locator('#techMode').selectOption('not_applicable');
    await technical.locator('#techMethod').fill('Đối chiếu nhật ký máy và thao tác của ca chạy.');
    await technical.locator('#techEvidence').fill('Đã thay lọ QC và kiểm tra lại thao tác hút mẫu.');
    await technical.locator('#techConclusion').fill('Chưa ghi nhận bằng chứng sai lệch hệ thống.');
    await technical.locator('#techControl').selectOption('controlled');
    if (await technical.locator('#techClassification').count()) await technical.locator('#techClassification').fill('Đã xác minh nguyên nhân do thao tác hút mẫu riêng lẻ.');
    await technical.locator('#techMetricReason').fill('Sai số ngẫu nhiên, chưa đủ dữ liệu ước lượng Bias tin cậy.');
    await technical.getByRole('button', { name: /Lưu và tiếp tục/ }).click();
    await navigation.getByRole('button', { name: /Ảnh hưởng bệnh nhân/, pressed: true }).waitFor();
    await page.getByRole('region', { name: 'Ảnh hưởng kết quả bệnh nhân' }).waitFor();
    assert.equal(await navigation.getByRole('button', { name: /Cho hoạt động trở lại/ }).getAttribute('aria-pressed'), 'false');
    assert.deepEqual(errors, []);
  } finally {
    await app.close();
  }
});

test('NCE: khung bước và nội dung thẳng hàng khi mở hoặc thu gọn menu', { timeout: 90_000 }, async () => {
  const { app, page, errors } = await launchApp();
  try {
    await bootstrapAndLogin(page);
    await page.evaluate(async (date) => {
      const user = await window.qcApi.currentUser();
      const result = await window.qcApi.createNce({ data: { source: 'instrument', description: 'Kiểm tra căn hàng hai khung hồ sơ', correction: 'Đã kiểm soát sự cố ban đầu', holdResults: false, detectedAt: date, ownerUserId: user.id } });
      if (!result.ok) throw new Error(JSON.stringify(result.error));
    }, await todayIn(page));
    await openPage(page, 'Khắc phục sự cố');
    await page.getByRole('region', { name: 'Danh sách hồ sơ NCE' }).getByRole('button', { name: 'Mở hồ sơ' }).click();
    const navigation = page.getByRole('navigation', { name: 'Các bước xử lý hồ sơ' });
    await navigation.waitFor();
    assert.equal(await page.getByText('Hướng dẫn kết hợp 6 bước — chờ thẩm định theo SOP', { exact: true }).count(), 0, 'không hiện hướng dẫn SOP dài ở đầu hồ sơ');
    assert.equal(await navigation.locator('.nce-note').count(), 0, 'hồ sơ đang xử lý không có dòng ghi chú dưới nút xem toàn bộ');
    assert.equal(await navigation.locator('.nce-stage-link').count(), 7, 'bảy bước thao tác tách xác minh kỹ thuật và ảnh hưởng bệnh nhân');
    for (const width of [1647, 1366]) {
      await page.setViewportSize({ width, height: 900 });
      for (const collapsed of [false, true]) {
        const toggle = page.getByRole('button', { name: collapsed ? 'Thu gọn thanh điều hướng' : 'Mở thanh điều hướng', exact: true });
        if (await toggle.count()) await toggle.click();
        await navigation.getByRole('button', { name: /Ghi nhận sự cố/ }).click();
        // Hai khung luôn bắt đầu cùng hàng trên màn hình rộng.
        const geometry = await page.evaluate(() => {
          document.querySelector('main').scrollTop = 0;
          const nav = document.querySelector('.nce-workflow-nav');
          const panel = document.querySelector('.nce-stage:not([hidden]) > .panel');
          return { nav: nav.getBoundingClientRect().top, panel: panel.getBoundingClientRect().top, margin: getComputedStyle(nav).marginTop };
        });
        assert.equal(geometry.margin, '0px', 'không kế thừa khoảng cách trên của menu chính');
        assert.ok(Math.abs(geometry.nav - geometry.panel) < 1, `hai khung lệch tại ${width}px, menu ${collapsed ? 'thu gọn' : 'mở'}: ${JSON.stringify(geometry)}`);
      }
    }
    // Ở màn hình hẹp, hai khung xếp dọc với đúng khoảng cách của lưới.
    await page.setViewportSize({ width: 1050, height: 768 });
    const picker = navigation.getByRole('combobox', { name: 'Chọn bước xử lý hồ sơ' });
    assert.equal(await navigation.locator('.nce-steps').isVisible(), false);
    assert.equal(await picker.locator('option').count(), 7);
    assert.match(await picker.locator('option:checked').innerText(), /Bước 1\/7 · Ghi nhận sự cố/);
    assert.match(await picker.locator('option[value="check"]').innerText(), /Kiểm tra nhanh · 0\/\d+ mục/);
    assert.equal((await picker.boundingBox()).height, 36, 'Bộ chọn bước giữ chiều cao ô nhập');
    assert.equal((await navigation.boundingBox()).height, 54, 'Một hàng có đệm 8 px và hai viền 1 px');
    await picker.selectOption('check');
    await page.getByRole('region', { name: 'Kiểm tra nhanh các yếu tố thường gặp' }).waitFor();
    await navigation.getByRole('button', { name: 'Xem toàn bộ hồ sơ' }).click();
    assert.equal(await picker.inputValue(), '');
    await picker.selectOption('identity');
    assert.equal(await page.locator('.nce-stage:visible').count(), 1);
    const stacked = await page.evaluate(() => {
      document.querySelector('main').scrollTop = 0;
      const nav = document.querySelector('.nce-workflow-nav').getBoundingClientRect();
      const panel = document.querySelector('.nce-stage:not([hidden]) > .panel').getBoundingClientRect();
      const workspace = document.querySelector('.nce-workspace');
      return { navBottom: nav.bottom, panelTop: panel.top, gap: parseFloat(getComputedStyle(workspace).rowGap) };
    });
    assert.ok(Math.abs(stacked.panelTop - stacked.navBottom - stacked.gap) < 1, `khoảng cách hai khung xếp dọc: ${JSON.stringify(stacked)}`);
    for (const width of [480, 800, 1050, 1366, 1680]) {
      await page.setViewportSize({ width, height: 900 });
      const box = await page.locator('.nce-dossier-summary').evaluate(el => {
        const heading = el.querySelector('h2');
        return { height: el.offsetHeight, lines: heading.offsetHeight / parseFloat(getComputedStyle(heading).lineHeight),
          overflow: el.scrollWidth - el.clientWidth };
      });
      assert.ok(box.lines <= 1.1 && box.overflow <= 1, `Mã hồ sơ ở ${width}px: ${JSON.stringify(box)}`);
      if (width >= 1050) assert.ok(box.height <= 150, 'Đầu hồ sơ ngắn có một hàng thông tin');
    }
    await page.setViewportSize({ width: 1366, height: 768 });
    assert.equal(await picker.isVisible(), false);
    await navigation.getByRole('button', { name: /Ghi nhận sự cố/, pressed: true }).click();
    const identity = page.getByRole('region', { name: 'Ghi nhận và xử lý tức thời' });
    await identity.getByRole('button', { name: 'Sửa', exact: true }).click();
    await identity.locator('#idContainment').fill('Máy A, ca sáng; báo phụ trách lúc 08:15');
    for (const [width, rows] of [[1647, 1], [1120, 2], [480, 4]]) {
      await resizeAndWaitForLayout(page, width, 768);
      const layout = await identity.locator('.nce-identity-form').evaluate(form => {
        const fields = ['idHold', 'idPhase', 'idOwner', 'idDue'].map(id => form.querySelector('#' + id).closest('.field'));
        return { rows: new Set(fields.map(field => field.offsetTop)).size, overflow: form.scrollWidth - form.clientWidth };
      });
      assert.deepEqual(layout, { rows, overflow: 0 }, `Bốn ô cuối bước ghi nhận ở chiều rộng ${width}px`);
    }
    await page.setViewportSize({ width: 1050, height: 768 });
    await picker.selectOption('check');
    await picker.selectOption('identity');
    assert.match(await identity.locator('#idContainment').inputValue(), /08:15/);
    await page.setViewportSize({ width: 1366, height: 768 });
    assert.equal(await identity.locator('#idOccurred').count(), 0, 'đã bỏ ô nhập diễn biến bổ sung khỏi biểu mẫu');
    await navigation.getByRole('button', { name: /Kiểm tra nhanh/ }).click();
    await page.getByRole('region', { name: 'Kiểm tra nhanh các yếu tố thường gặp' }).waitFor();
    await navigation.getByRole('button', { name: /Ghi nhận sự cố/ }).click();
    assert.match(await identity.locator('#idContainment').inputValue(), /08:15/);
    await identity.getByRole('button', { name: 'Lưu', exact: true }).click();
    await identity.getByText('Máy A, ca sáng; báo phụ trách lúc 08:15', { exact: true }).waitFor();
    if (process.env.QCLAB_NCE_SCREENSHOT_DIR) {
      await page.screenshot({ path: `${process.env.QCLAB_NCE_SCREENSHOT_DIR}/nce-six-step-workspace.png` });
    }
    assert.deepEqual(errors, []);
  } finally {
    await app.close();
  }
});

test('NCE: rời hồ sơ có bản nháp ở bước ẩn phải xác nhận, lưu xong được rời ngay', { timeout: 90_000 }, async t => {
  const { app, page, errors } = await launchApp();
  t.after(() => app.close());
  await bootstrapAndLogin(page);
  await page.evaluate(async detectedAt => {
    const user = await window.qcApi.currentUser();
    const result = await window.qcApi.createNce({ data: { source: 'instrument', description: 'Theo dõi nhiệt độ tủ bảo quản',
      correction: 'Đã chuyển mẫu sang tủ khác', holdResults: false, detectedAt, ownerUserId: user.id } });
    if (!result.ok) throw new Error(result.error.message);
  }, await todayIn(page));
  await openPage(page, 'Khắc phục sự cố');
  const open = page.getByRole('button', { name: 'Mở hồ sơ', exact: true });
  const back = page.getByRole('button', { name: 'Về danh sách', exact: true });
  const nav = page.getByRole('navigation', { name: 'Các bước xử lý hồ sơ' });
  const edit = async () => {
    await nav.getByRole('button', { name: /Ghi nhận sự cố/ }).click();
    await page.getByRole('button', { name: 'Sửa', exact: true }).click();
  };
  const field = page.locator('#idContainment');
  const draft = 'Đã thông báo trưởng ca, khoanh vùng tủ số 2';
  const dialog = page.getByRole('dialog');
  await open.click();
  await edit();
  assert.equal(await page.locator('.nce-stage-footer').isVisible(), false);
  await field.fill(draft);
  await nav.getByRole('button', { name: /Kiểm tra nhanh/ }).click();
  await page.getByRole('button', { name: /Về bản nháp · Ghi nhận sự cố/ }).waitFor();
  assert.equal(await page.locator('.nce-stage-footer button').count(), 1, 'chỉ giữ nút quay về bản nháp');
  await back.click();
  await dialog.getByRole('button', { name: 'Tiếp tục sửa' }).click();
  await page.getByRole('button', { name: /Về bản nháp · Ghi nhận sự cố/ }).click();
  assert.equal(await field.inputValue(), draft);
  await page.getByRole('link', { name: 'Tổng quan', exact: true }).click();
  await dialog.getByRole('button', { name: 'Tiếp tục sửa' }).click();
  assert.equal(await field.inputValue(), draft);
  await page.getByRole('button', { name: 'Đăng xuất', exact: true }).click();
  await dialog.getByRole('button', { name: 'Tiếp tục sửa' }).click();
  await page.evaluate(() => history.back());
  await dialog.getByRole('button', { name: 'Tiếp tục sửa' }).click();
  assert.equal(await field.inputValue(), draft);
  await back.click();
  await dialog.getByRole('button', { name: 'Bỏ thay đổi', exact: true }).click();
  await open.click();
  await edit();
  assert.equal(await field.inputValue(), '');
  await field.fill(draft);
  await page.getByRole('button', { name: /Lưu và tiếp tục/ }).click();
  await nav.getByRole('button', { name: /Kiểm tra nhanh/, pressed: true }).waitFor();
  await back.click();
  await open.click();
  await edit();
  assert.equal(await field.inputValue(), draft);
  await back.click();
  await open.waitFor();
  // Giới hạn quyền ở phiên thử để kiểm tra cả phần giải thích lẫn nút quyết định.
  await app.evaluate(({ ipcMain }) => {
    const read = ipcMain._invokeHandlers.get('nce:get');
    ipcMain.removeHandler('nce:get');
    ipcMain.handle('nce:get', async (...args) => {
      const view = await read(...args);
      return { ...view, can: { ...view.can, release: false } };
    });
  });
  await open.click();
  await nav.getByRole('button', { name: /Cho hoạt động trở lại/ }).click();
  await page.getByText('Bạn chưa được cấp quyền cho hoạt động trở lại. Chuyển hồ sơ cho người có thẩm quyền để xem xét.', { exact: true }).waitFor();
  assert.equal(await page.getByRole('button', { name: 'Cho phép hoạt động trở lại', exact: true }).count(), 0);
  assert.deepEqual(errors, []);
});

test('NCE: tìm không dấu, chuyển bước giữ bản nháp và chặn ghi đè nội dung/hành động', { timeout: 180_000 }, async () => {
  const { app, page, errors, userDataDir } = await launchApp();
  try {
    await bootstrapAndLogin(page);
    const today = await todayIn(page);
    const created = await page.evaluate(async (date) => {
      const user = await window.qcApi.currentUser();
      const result = await window.qcApi.createNce({ data: { source: 'other', description: 'Sai sót vận chuyển mẫu xét nghiệm', correction: 'Đã kiểm soát sự cố ban đầu', holdResults: false, detectedAt: date, ownerUserId: user.id } });
      if (!result.ok) throw new Error(JSON.stringify(result.error));
      return result.data;
    }, today);
    await openPage(page, 'Khắc phục sự cố');
    const tabs = page.getByRole('group', { name: 'Danh sách công việc' });
    const dossiers = tabs.getByRole('button', { name: /Hồ sơ NCE/ });
    const queue = tabs.getByRole('button', { name: /Lần chạy QC/ });
    await dossiers.waitFor();
    assert.equal(await queue.locator('.count').innerText(), '0 chưa lập');
    assert.equal(await queue.locator('.nce-urgent').count(), 0);
    assert.equal(await dossiers.getAttribute('aria-pressed'), 'true');
    assert.equal(await page.locator('.nce-overview .nce-summary').count(), 0);
    const records = page.getByRole('region', { name: 'Danh sách hồ sơ NCE' });
    const search = records.getByRole('searchbox', { name: 'Tìm hồ sơ NCE' });
    const source = records.getByRole('combobox', { name: 'Lọc hồ sơ theo nguồn' });
    await search.fill('van chuyen');
    await source.selectOption('other');
    await records.getByRole('button', { name: /Của tôi/ }).click();
    await queue.click();
    assert.equal(await records.count(), 0);
    assert.equal(await queue.getAttribute('aria-pressed'), 'true');
    await page.getByText('Không có lần chạy QC mới cần lập hồ sơ').waitFor();
    await dossiers.click();
    assert.equal(await search.inputValue(), 'van chuyen');
    assert.equal(await source.inputValue(), 'other');
    assert.equal(await records.getByRole('button', { name: /Của tôi/ }).getAttribute('aria-pressed'), 'true');
    const searchBox = await search.boundingBox();
    const sourceBox = await source.boundingBox();
    assert.ok(searchBox.x < sourceBox.x && Math.abs(searchBox.y - sourceBox.y) < 1);
    const row = records.locator('tbody tr', { hasText: created.record.nce_id });
    for (const width of [1050, 1366, 1647]) {
      await page.setViewportSize({ width, height: 900 });
      assert.ok(await records.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
      await page.screenshot({ path: path.join(userDataDir, 'nce-overview-' + width + '.png') });
      const alignment = await records.locator('.nce-record-table').evaluate((wrapper) => {
        const cells = [...wrapper.querySelectorAll('thead th, tbody td')].map((cell) => ({ column: cell.cellIndex, textAlign: getComputedStyle(cell).textAlign, verticalAlign: getComputedStyle(cell).verticalAlign }));
        const centered = [...wrapper.querySelectorAll('tbody .tag, tbody button')].map((element) => {
          const box = element.getBoundingClientRect(), cell = element.closest('td').getBoundingClientRect();
          return { label: element.textContent, offset: (box.left + box.width / 2) - (cell.left + cell.width / 2) };
        });
        return { cells, centered };
      });
      assert.ok(alignment.cells.filter((cell) => cell.column === 0).every((cell) => cell.textAlign === 'left'), `cột hồ sơ/sự kiện giữ căn trái tại ${width}px`);
      assert.ok(alignment.cells.filter((cell) => cell.column > 0).every((cell) => cell.textAlign === 'center' && cell.verticalAlign === 'middle'), `header và nội dung bốn cột sau căn giữa tại ${width}px: ${JSON.stringify(alignment.cells)}`);
      assert.ok(alignment.centered.length >= 2, 'có badge tiến độ và nút Mở hồ sơ để đo');
      assert.ok(alignment.centered.every((element) => Math.abs(element.offset) <= 1), `badge và nút nằm giữa ô tại ${width}px: ${JSON.stringify(alignment.centered)}`);
    }
    await records.locator('.nce-record-table').screenshot({ path: path.join(userDataDir, 'nce-record-table-alignment.png') });
    console.log(`Ảnh căn giữa bảng hồ sơ: ${path.join(userDataDir, 'nce-record-table-alignment.png')}`);
    await row.getByRole('button', { name: 'Mở hồ sơ' }).click();
    const navigation = page.getByRole('navigation', { name: 'Các bước xử lý hồ sơ' });
    const stage = (name) => navigation.getByRole('button', { name }).click();
    await stage(/Ghi nhận sự cố/);
    const identity = page.getByRole('region', { name: 'Ghi nhận và xử lý tức thời' });
    await identity.getByRole('button', { name: 'Sửa', exact: true }).click();
    await identity.locator('#idDesc').fill('Bản nháp A đang sửa mô tả sự kiện');
    await stage(/Điều tra & CAPA/);
    await stage(/Ghi nhận sự cố/);
    assert.equal(await identity.locator('#idDesc').inputValue(), 'Bản nháp A đang sửa mô tả sự kiện');

    const second = await page.evaluate(async ({ id, version }) => {
      const result = await window.qcApi.updateNce({ data: { id, expectedVersion: version, patch: { correction: 'Bản sửa mới của người B cần được giữ nguyên' } } });
      if (!result.ok) throw new Error(JSON.stringify(result.error));
      return result.data;
    }, { id: created.record.id, version: created.record.row_version });
    await identity.getByText('Hồ sơ đã được cập nhật ở nơi khác').waitFor();
    await identity.getByRole('button', { name: /Lưu và tiếp tục/ }).click();
    await page.locator('.nce-dossier-error', { hasText: 'Hồ sơ vừa được người khác cập nhật' }).waitFor();
    assert.equal(await identity.locator('#idDesc').inputValue(), 'Bản nháp A đang sửa mô tả sự kiện');
    let stored = await page.evaluate(id => window.qcApi.getNce(id), created.record.id);
    assert.equal(stored.record.correction, second.record.correction);
    assert.equal(stored.record.description, created.record.description);
    assert.equal(stored.record.row_version, second.record.row_version);
    await page.getByRole('button', { name: 'Tải dữ liệu mới', exact: true }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Tải dữ liệu mới', exact: true }).click();
    await identity.getByRole('button', { name: 'Sửa', exact: true }).waitFor();
    await identity.getByText(second.record.correction, { exact: true }).waitFor();

    // Modal sửa hành động cũng phải giữ phiên bản tại lúc mở bản nháp.
    await stage(/Điều tra & CAPA/);
    const actions = page.getByRole('region', { name: 'Hành động khắc phục và phòng ngừa' });
    if (await actions.locator('.nce-capa-toggle').getAttribute('aria-expanded') !== 'true') await actions.locator('.nce-capa-toggle').click();
    await actions.getByRole('button', { name: 'Thêm hành động' }).click();
    let dialog = page.getByRole('dialog');
    await dialog.locator('#actDesc').fill('Hành động khắc phục ban đầu cần thực hiện');
    await dialog.locator('#actOwner').selectOption(created.record.owner_user_id);
    await dialog.locator('#actDue').fill(today);
    await dialog.getByRole('button', { name: 'Lưu', exact: true }).click();
    await actions.getByRole('button', { name: 'Sửa', exact: true }).click();
    dialog = page.getByRole('dialog');
    await dialog.locator('#actDesc').fill('Bản nháp hành động của người A');
    await page.evaluate(async (id) => {
      const current = await window.qcApi.getNce(id), action = current.actions[0];
      const result = await window.qcApi.updateNceAction({ data: { id, expectedVersion: current.record.row_version, actionId: action.id, action: { kind: action.kind, description: 'Người B đã cập nhật hành động khắc phục', ownerUserId: action.owner_user_id, dueDate: action.due_date } } });
      if (!result.ok) throw new Error(JSON.stringify(result.error));
    }, created.record.id);
    await actions.getByText('Người B đã cập nhật hành động khắc phục', { exact: true }).waitFor();
    await dialog.getByRole('button', { name: 'Lưu', exact: true }).click();
    stored = await page.evaluate(id => window.qcApi.getNce(id), created.record.id);
    assert.equal(stored.actions[0].description, 'Người B đã cập nhật hành động khắc phục');
    await dialog.getByRole('button', { name: 'Huỷ', exact: true }).click();
    await page.locator('.confirm-modal').getByRole('button', { name: 'Bỏ thay đổi', exact: true }).click();
    await page.locator('.nce-dossier-error', { hasText: 'Hồ sơ vừa được người khác cập nhật' }).waitFor();
    assert.deepEqual(errors, []);
  } finally {
    await app.close();
  }
});

test('NCE: modal hoàn thành và huỷ không xác nhận hành động đã được người khác sửa', { timeout: 120_000 }, async () => {
  const { app, page, errors } = await launchApp();
  try {
    await bootstrapAndLogin(page);
    const created = await page.evaluate(async (date) => {
      const api = window.qcApi;
      const user = await api.currentUser();
      const must = (result) => {
        if (!result.ok) throw new Error(JSON.stringify(result.error));
        return result.data;
      };
      let dossier = must(await api.createNce({ data: { source: 'other', description: 'Kiểm tra xác nhận hành động khi hồ sơ thay đổi', correction: 'Đã kiểm soát sự cố ban đầu', holdResults: false, detectedAt: date, ownerUserId: user.id } }));
      for (const description of ['Hành động kiểm tra modal hoàn thành', 'Hành động kiểm tra modal huỷ bỏ']) {
        dossier = must(await api.addNceAction({ data: { id: dossier.record.id, expectedVersion: dossier.record.row_version, action: { kind: 'corrective', description, ownerUserId: user.id, dueDate: date } } }));
      }
      return dossier;
    }, await todayIn(page));
    await openPage(page, 'Khắc phục sự cố');
    const records = page.getByRole('region', { name: 'Danh sách hồ sơ NCE' });
    await records.locator('tbody tr', { hasText: created.record.nce_id }).getByRole('button', { name: 'Mở hồ sơ' }).click();
    await page.getByRole('navigation', { name: 'Các bước xử lý hồ sơ' }).getByRole('button', { name: /Điều tra & CAPA/ }).click();
    const actions = page.getByRole('region', { name: 'Hành động khắc phục và phòng ngừa' });

    if (await actions.locator('.nce-capa-toggle').getAttribute('aria-expanded') !== 'true') await actions.locator('.nce-capa-toggle').click();

    for (const mode of ['complete', 'cancel']) {
      const original = mode === 'complete' ? 'Hành động kiểm tra modal hoàn thành' : 'Hành động kiểm tra modal huỷ bỏ';
      const action = created.actions.find((item) => item.description === original);
      assert.ok(action, `có hành động cho ca ${mode}`);
      const row = actions.locator('tbody tr', { hasText: original });
      await row.getByRole('button', { name: mode === 'complete' ? 'Hoàn thành' : 'Huỷ', exact: true }).click();
      let dialog = page.getByRole('dialog');
      const input = mode === 'complete' ? '#actEvidence' : '#actCancel';
      const draft = mode === 'complete' ? 'Bằng chứng đang nhập của người A' : 'Lý do đang nhập của người A để huỷ hành động';
      const confirm = mode === 'complete' ? 'Xác nhận hoàn thành' : 'Huỷ hành động';
      const close = mode === 'complete' ? 'Huỷ' : 'Quay lại';
      await dialog.locator(input).fill(draft);

      // Mô phỏng người B qua đúng IPC, để cả dữ liệu và thông báo thay đổi
      // chạy như một người dùng khác; modal của A không được đổi phiên bản.
      const changed = await page.evaluate(async ({ id, actionId, description }) => {
        const current = await window.qcApi.getNce(id);
        const target = current.actions.find((item) => item.id === actionId);
        const result = await window.qcApi.updateNceAction({ data: { id, expectedVersion: current.record.row_version, actionId, action: { kind: target.kind, description, ownerUserId: target.owner_user_id, dueDate: target.due_date } } });
        if (!result.ok) throw new Error(JSON.stringify(result.error));
        return result.data;
      }, { id: created.record.id, actionId: action.id, description: `${original} đã được người B sửa` });
      const changedAction = changed.actions.find((item) => item.id === action.id);
      await actions.getByText(changedAction.description, { exact: true }).waitFor();
      await dialog.getByText(/Hồ sơ đã được cập nhật ở nơi khác/).waitFor();
      assert.equal(await dialog.locator(input).inputValue(), draft, 'không làm mất bản nháp khi báo xung đột');
      await dialog.getByRole('button', { name: confirm, exact: true }).click();
      await page.locator('.nce-dossier-error', { hasText: 'Hồ sơ vừa được người khác cập nhật' }).waitFor();
      let stored = await page.evaluate((id) => window.qcApi.getNce(id), created.record.id);
      assert.equal(stored.record.row_version, changed.record.row_version, 'lệnh cũ không tạo thêm phiên bản');
      assert.deepEqual(stored.actions.find((item) => item.id === action.id), changedAction, 'lệnh cũ không hoàn thành, huỷ hoặc ghi bằng chứng lên hành động mới');
      assert.equal(changedAction.status, 'open');
      await dialog.getByRole('button', { name: close, exact: true }).click();
      await page.locator('.confirm-modal').getByRole('button', { name: 'Bỏ thay đổi', exact: true }).click();

      // Người dùng xem lại nội dung hiện hành, mở xác nhận mới thì vẫn có
      // thể hoàn thành/huỷ bình thường, không bị kẹt bởi xung đột trước đó.
      await actions.locator('tbody tr', { hasText: changedAction.description }).getByRole('button', { name: mode === 'complete' ? 'Hoàn thành' : 'Huỷ', exact: true }).click();
      dialog = page.getByRole('dialog');
      const finalEvidence = mode === 'complete' ? 'Phiếu xác minh sau khi đã rà soát nội dung mới' : 'Đã rà soát nội dung mới và xác nhận không còn cần hành động';
      await dialog.locator(input).fill(finalEvidence);
      await dialog.getByRole('button', { name: confirm, exact: true }).click();
      await dialog.waitFor({ state: 'hidden' });
      stored = await page.evaluate((id) => window.qcApi.getNce(id), created.record.id);
      const finalAction = stored.actions.find((item) => item.id === action.id);
      assert.equal(finalAction.status, mode === 'complete' ? 'done' : 'cancelled');
      assert.equal(mode === 'complete' ? finalAction.evidence : finalAction.cancel_reason, finalEvidence);
      assert.equal(finalAction.description, changedAction.description);
      if (mode === 'complete') {
        const filters = actions.getByRole('group', { name: 'Lọc hành động' });
        await filters.getByRole('button', { name: /Đang theo dõi/ }).click();
        assert.equal(await actions.locator('tbody tr').count(), 1);
        await filters.getByRole('button', { name: /Tất cả/ }).click();
        assert.equal(await actions.locator('tbody tr').count(), 2);
      }
    }
    assert.deepEqual(errors, []);
  } finally {
    await app.close();
  }
});

test('NCE: kiểm tra nhanh phủ đủ khung, lưu bằng chứng và không tràn khi đổi độ rộng', { timeout: 120_000 }, async () => {
  const { app, page, errors, userDataDir } = await launchApp();
  try {
    await bootstrapAndLogin(page);
    const seeded = await seedOperationalTest(page);
    const created = await page.evaluate(async ({ testId, date }) => {
      const api = window.qcApi;
      const user = await api.currentUser();
      const runId = `${date}-quick-check`;
      for (const [level, val] of [[1, 5], [2, 17.1]]) {
        const point = await api.addPoint({ data: { testId, level, date, runId, val } });
        if (!point.ok) throw new Error(JSON.stringify(point.error));
      }
      const result = await api.createNce({ data: { source: 'iqc', testId, trigger: { date, runId }, description: 'Kiểm tra bố cục checklist sự cố QC hai mức', correction: 'Đã dừng trả kết quả và kiểm soát lô QC bị loại', holdResults: true, detectedAt: date, ownerUserId: user.id } });
      if (!result.ok) throw new Error(JSON.stringify(result.error));
      return result.data;
    }, { testId: seeded.testId, date: await todayIn(page) });
    await openPage(page, 'Khắc phục sự cố');
    await page.getByRole('region', { name: 'Danh sách hồ sơ NCE' }).locator('tbody tr', { hasText: created.record.nce_id }).getByRole('button', { name: 'Mở hồ sơ' }).click();
    await page.getByRole('navigation', { name: 'Các bước xử lý hồ sơ' }).getByRole('button', { name: /Kiểm tra nhanh/ }).click();
    const checks = page.getByRole('region', { name: 'Kiểm tra nhanh các yếu tố thường gặp' });
    const list = checks.locator('.nce-checklist-list');
    assert.equal(await list.locator('.nce-checklist-row').count(), 7, 'IQC có sáu nhóm kiểm tra cũ và điều kiện môi trường');
    await checks.locator('.nce-checklist-summary', { hasText: '0/7 mục đã đánh giá' }).waitFor();
    assert.equal(await checks.locator('.nce-filters').count(), 0, 'không có hàng lọc khi xem kiểm tra nhanh');
    assert.equal(await list.locator('.tag', { hasText: 'Chưa đánh giá' }).count(), 7, 'trạng thái có nhãn chữ, không chỉ màu');
    assert.equal(await list.getByText('Chưa có ghi chú', { exact: true }).count(), 0, 'không lặp ghi chú trống trên các dòng');
    assert.equal(await checks.getByText('Hướng dẫn rà soát', { exact: true }).count(), 0, 'không đưa khối hướng dẫn dài trở lại checklist');

    // Danh sách gọn (đánh giá giao diện 09/11/2026): mỗi mục một dòng, luôn
    // phủ đủ khung và nội dung dài xuống dòng, không tràn ngang.
    async function assertFullWidth(mode) {
      for (const width of [1647, 1366, 1265, 1110, 1000]) {
        await page.setViewportSize({ width, height: 900 });
        const geometry = await checks.evaluate((panel) => {
          const list = panel.querySelector('.nce-checklist-list');
          const rows = [...list.querySelectorAll('.nce-checklist-row')];
          const parentStyle = getComputedStyle(list.parentElement);
          return {
            listWidth: list.getBoundingClientRect().width,
            contentWidth: list.parentElement.clientWidth - parseFloat(parentStyle.paddingLeft) - parseFloat(parentStyle.paddingRight),
            rowOverflow: rows.map((row) => row.scrollWidth - row.clientWidth),
            controlOverflow: [...list.querySelectorAll('textarea, [role=group]')].map((control) => control.getBoundingClientRect().right - list.getBoundingClientRect().right),
          };
        });
        const context = `${mode} tại ${width}px: ${JSON.stringify(geometry)}`;
        assert.ok(geometry.listWidth >= geometry.contentWidth * 0.99 && geometry.listWidth <= geometry.contentWidth + 1, `danh sách phủ đủ chiều rộng khung — ${context}`);
        assert.ok(geometry.rowOverflow.every((overflow) => overflow <= 1) && geometry.controlOverflow.every((overflow) => overflow <= 1), `nội dung dài xuống dòng, không tràn ngang — ${context}`);
      }
    }
    await assertFullWidth('chưa đánh giá');
    await page.setViewportSize({ width: 1366, height: 900 });
    await checks.scrollIntoViewIfNeeded();
    await page.screenshot({ path: path.join(userDataDir, 'nce-quick-check-initial.png'), fullPage: true });
    await checks.getByRole('button', { name: 'Sửa', exact: true }).click();
    const results = checks.locator('[role=group][aria-label^="Kết quả:"]');
    const evidence = checks.locator('textarea[aria-label^="Bằng chứng:"]');
    assert.equal(await checks.locator('.nce-filters').count(), 0, 'không có hàng lọc khi sửa kiểm tra nhanh');
    assert.equal(await results.count(), 7);
    assert.equal(await evidence.count(), 0, 'ô bằng chứng chỉ hiện khi Bất thường / Không áp dụng');
    await results.nth(0).getByRole('button', { name: 'Bất thường', exact: true }).click();
    assert.equal(await evidence.count(), 1, 'hiện ô bằng chứng khi đánh dấu bất thường');
    assert.equal(await results.count(), 7, 'giữ đủ các mục sau khi chọn kết quả');
    await checks.locator('.nce-checklist-summary', { hasText: '1/7 mục đã đánh giá' }).waitFor();
    await results.nth(1).getByRole('button', { name: 'Không áp dụng', exact: true }).click();
    assert.equal(await evidence.count(), 2, 'chọn Bất thường / Không áp dụng thì hiện ô bằng chứng');
    // "Đánh dấu … là Đạt" chỉ chạm mục chưa đánh giá và không có lời nhắc từ
    // dữ liệu; mục có lời nhắc (lô QC mới dùng hôm nay) người dùng tự chọn.
    await checks.getByRole('button', { name: /là Đạt$/ }).click();
    for (let index = 0; index < 7; index++) {
      if (!(await results.nth(index).locator('[aria-pressed="true"]').count())) await results.nth(index).getByRole('button', { name: 'Đạt', exact: true }).click();
    }
    assert.equal(await results.nth(0).getByRole('button', { name: 'Bất thường', exact: true }).getAttribute('aria-pressed'), 'true', 'đánh dấu hàng loạt không ghi đè mục đã chọn');
    await checks.getByRole('button', { name: 'Lưu', exact: true }).click();
    await checks.getByRole('button', { name: 'Sửa', exact: true }).waitFor();
    let stored = await page.evaluate((id) => window.qcApi.getNce(id), created.record.id);
    assert.ok(stored.missing.some((item) => item.code === 'check-note-qcMaterial'), 'bất thường vẫn bắt buộc bằng chứng trước khi qua cổng');
    assert.ok(stored.missing.some((item) => item.code === 'check-note-reagent'), 'không áp dụng vẫn bắt buộc lý do trước khi qua cổng');
    await checks.getByRole('button', { name: 'Sửa', exact: true }).click();
    const abnormalNote = `Lọ QC bất thường đã được cách ly; đối chiếu nhật ký và thay lọ mới. ${'MaThamChieuDaiKhongCoKhoangTrang'.repeat(12)}`;
    const naNote = 'Không thay đổi hoá chất trong ca; đã đối chiếu nhật ký nhận và sử dụng hoá chất.';
    await evidence.nth(0).fill(abnormalNote);
    await evidence.nth(1).fill(naNote);
    await checks.locator('.nce-checklist-summary', { hasText: '7/7 mục đã đánh giá' }).waitFor();
    await assertFullWidth('đang sửa');
    await page.setViewportSize({ width: 1366, height: 900 });
    await checks.scrollIntoViewIfNeeded();
    await page.screenshot({ path: path.join(userDataDir, 'nce-quick-check-edit.png'), fullPage: true });
    await checks.getByRole('button', { name: 'Lưu', exact: true }).click();
    await checks.getByRole('button', { name: 'Sửa', exact: true }).waitFor();
    await checks.locator('.nce-checklist-summary', { hasText: '7/7 mục đã đánh giá' }).waitFor();
    await list.getByText(abnormalNote, { exact: true }).waitFor();
    await list.getByText(naNote, { exact: true }).waitFor();
    stored = await page.evaluate((id) => window.qcApi.getNce(id), created.record.id);
    const saved = JSON.parse(stored.record.checklist_json);
    assert.deepEqual(saved.qcMaterial, { status: 'abnormal', note: abnormalNote });
    assert.deepEqual(saved.reagent, { status: 'na', note: naNote });
    assert.equal(stored.missing.filter((item) => item.code.startsWith('check-')).length, 0, 'đủ checklist vẫn được công nhận theo cổng nghiệp vụ hiện hành');
    await assertFullWidth('đã lưu bằng chứng dài');
    await page.setViewportSize({ width: 1366, height: 900 });
    await checks.scrollIntoViewIfNeeded();
    await page.screenshot({ path: path.join(userDataDir, 'nce-quick-check-readonly.png'), fullPage: true });
    await checks.getByRole('button', { name: 'Sửa', exact: true }).click();
    assert.equal(await evidence.nth(0).inputValue(), abnormalNote, 'mở sửa lại giữ nguyên bằng chứng bất thường');
    assert.equal(await evidence.nth(1).inputValue(), naNote, 'mở sửa lại giữ nguyên lý do không áp dụng');
    assert.deepEqual(errors, []);
    console.log(`Ảnh Kiểm tra nhanh: ${path.join(userDataDir, 'nce-quick-check-initial.png')}, ${path.join(userDataDir, 'nce-quick-check-readonly.png')} và ${path.join(userDataDir, 'nce-quick-check-edit.png')}`);
  } finally {
    await app.close();
  }
});
