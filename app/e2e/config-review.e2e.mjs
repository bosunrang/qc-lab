import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { ADMIN, bootstrapAndLogin, countIpcCalls, launchApp, openPage, resizeAndWaitForLayout, seedOperationalTest } from './helpers.mjs';

async function setup(t) {
  const session = await launchApp();
  const { app, page, errors } = session;
  t.after(async () => { await app.close(); assert.deepEqual(errors, []); });
  await bootstrapAndLogin(page);
  const seed = await seedOperationalTest(page);
  return { ...session, ...seed, tab: id => page.locator('#config-label-' + id).click() };
}

test('Mean/SD giữ giới hạn đã lưu, không dùng số cũ khi xoá SD và giữ đúng SD nhỏ', async t => {
  const { page, tab, testId } = await setup(t);
  await page.evaluate(async id => {
    const api = window.qcApi;
    const old = (await api.listTestLevels(id)).find(item => item.level === 1);
    const result = await api.saveTestLevel({ testId: id, data: {
      level: 1, qcLotId: old.qc_lot_id, mean: 5, sd: 0.2, low: 4.4123, high: 5.65,
    } });
    if (!result.ok) throw new Error(result.error.message);
    // Lô đã có điểm QC thì đổi số mới tạo thêm mốc trong lịch sử.
    const { today } = await api.getBusinessClock();
    const point = await api.addPoint({ data: { testId: id, date: today, level: 1, val: 5 } });
    if (!point.ok) throw new Error(point.error.message);
  }, testId);
  await openPage(page, 'Cấu hình chung');
  await tab('targets');
  const row = page.locator('.target-row').first();
  const input = field => row.locator(`[data-target-field="${field}"]`);
  const save = page.getByRole('button', { name: 'Lưu Mean/SD mức này' });
  await page.getByText('1/1 đã gán', { exact: false }).waitFor();
  assert.equal(await input('low').inputValue(), '4.4123');
  assert.equal(await input('high').inputValue(), '5.65');
  await input('sd').clear();
  await save.click();
  await row.locator('[aria-invalid=true]').waitFor();
  assert.ok(await input('sd').evaluate(el => el === document.activeElement));
  assert.equal(await input('low').inputValue(), '');
  assert.equal(await page.locator('#reauth-password').count(), 0);
  await input('sd').fill('0.001');
  assert.equal(Number(await input('low').inputValue()), 4.998);
  assert.equal(Number(await input('high').inputValue()), 5.002);
  await save.click();
  await page.getByRole('button', { name: 'Đổi dải từ hôm nay', exact: true }).click();
  await page.fill('#reauth-password', ADMIN.password);
  await page.getByRole('button', { name: 'Xác thực', exact: true }).click();
  await page.getByText('Đã lưu Mean/SD mức 1 cho 1 xét nghiệm.', { exact: true }).waitFor();
  const stored = await page.evaluate(async id => (await window.qcApi.listTestLevels(id)).find(l => l.level === 1), testId);
  assert.deepEqual([stored.mean, stored.sd, stored.low, stored.high], [5, 0.001, 4.998, 5.002]);
  await tab('history');
  await page.locator('.history-table tbody tr').first().getByText('0.001', { exact: true }).waitFor();
  await page.locator('.history-table').getByText('4.4123', { exact: true }).waitFor();
});

test('Nhấn Enter để xác thực khi lưu hai xét nghiệm, chỉ ghi Mean/SD một lần nếu mật khẩu đúng', async t => {
  const { app, page, tab, instrumentId, testId } = await setup(t);
  const secondId = await page.evaluate(async ({ instrumentId, testId }) => {
    const api = window.qcApi;
    const assay = await api.saveTest({ data: { instrumentId, name: 'Ure E2E' } });
    if (!assay.ok) throw new Error(assay.error.message);
    const [panel] = await api.listPanels();
    const saved = await api.savePanel({ id: panel.id, data: { instrumentId, name: panel.name, testIds: [testId, assay.data.id] } });
    if (!saved.ok) throw new Error(saved.error.message);
    return assay.data.id;
  }, { instrumentId, testId });
  const calls = await countIpcCalls(app, ['config:saveTargetMatrix', 'config:saveTestLevel', 'config:savePlannedTargets']);
  await openPage(page, 'Cấu hình chung');
  await tab('targets');
  const rows = page.locator('.target-row');
  await rows.nth(0).locator('[data-target-field="mean"]').fill('6');
  await rows.nth(1).locator('[data-target-field="mean"]').fill('10');
  await rows.nth(1).locator('[data-target-field="sd"]').fill('0.5');
  await page.getByRole('button', { name: 'Lưu Mean/SD mức này' }).click();
  const password = page.locator('#reauth-password');
  await password.fill('mat-khau-sai');
  await password.press('Enter');
  await page.locator('#reauth-password-error').waitFor();
  assert.equal((await calls.read())['config:saveTargetMatrix'], 0);
  assert.equal(await password.inputValue(), '');
  assert.ok(await password.evaluate(el => el === document.activeElement));
  await password.fill(ADMIN.password);
  await password.press('Enter');
  await page.getByText('Đã lưu Mean/SD mức 1 cho 2 xét nghiệm.', { exact: true }).waitFor();
  assert.deepEqual(await calls.read(), { 'config:saveTargetMatrix': 1, 'config:saveTestLevel': 0, 'config:savePlannedTargets': 0 });
  const means = await page.evaluate(ids => Promise.all(ids.map(async id =>
    (await window.qcApi.listTestLevels(id)).find(level => level.level === 1).mean)), [testId, secondId]);
  assert.deepEqual(means, [6, 10]);
});

test('Dự kiến giữ nguyên lô hiện hành và chưa gán ngay xét nghiệm mới', async t => {
  const { page, tab, testId, instrumentId } = await setup(t);
  const secondId = await page.evaluate(async ({ testId, instrumentId }) => {
    const api = window.qcApi;
    const must = result => { if (!result.ok) throw new Error(result.error.message); return result.data; };
    const second = must(await api.saveTest({ data: { name: 'Ure', instrumentId } }));
    const [panel] = await api.listPanels();
    must(await api.savePanel({ id: panel.id, data: { name: panel.name, instrumentId, testIds: [testId, second.id] } }));
    const lotIds = [];
    for (const level of [1, 2]) lotIds.push(must(await api.saveLot({ data: { lotNo: 'F' + level, level } })).id);
    must(await api.saveLotGroup({ data: { lotIds, name: 'Nhóm mới' } }));
    return second.id;
  }, { testId, instrumentId });
  await openPage(page, 'Cấu hình chung');
  await tab('targets');
  await page.locator('#target-lot-group').selectOption({ label: 'Nhóm mới' });
  const row = id => page.locator(`.target-row[data-test="${id}"]`);
  await row(testId).getByRole('checkbox').check();
  await row(testId).locator('[data-target-field=mean]').fill('7');
  await row(secondId).locator('[data-target-field=mean]').fill('11');
  await row(secondId).locator('[data-target-field=sd]').fill('1');
  await page.getByRole('button', { name: 'Lưu Mean/SD mức này' }).click();
  await page.getByRole('button', { name: 'Dự kiến', exact: true }).click();
  await page.getByText(/Lưu dự kiến 2 dòng.*Nhập lại mật khẩu/).waitFor();
  await page.fill('#reauth-password', ADMIN.password);
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: 'Đã hiểu' }).waitFor();
  assert.match(await page.locator('#dialog-message').innerText(), /2 xét nghiệm/);
  await page.keyboard.press('Enter');
  const saved = await page.evaluate(async ids => {
    const api = window.qcApi;
    const plans = await api.listPlannedTargets();
    return Promise.all(ids.map(async id => {
      const live = (await api.listTestLevels(id))[0];
      return [live.mean, !!live.qc_lot_id, plans.find(p => p.test_id === id)?.mean];
    }));
  }, [testId, secondId]);
  assert.deepEqual(saved, [[5, true, 7], [null, false, 11]]);
});

test('Lịch sử giữ cả ba mốc khi Mean quay lại số cũ và dùng ngày hiệu lực đã lưu', async t => {
  const { page, tab, testId } = await setup(t);
  const date = await page.evaluate(async id => {
    const api = window.qcApi;
    const level = (await api.listTestLevels(id))[0];
    const lot = await api.saveLot({ id: level.qc_lot_id, data: { level: 1, lotNo: 'E2E-1A', opened: '2020-01-01' } });
    if (!lot.ok) throw new Error(lot.error.message);
    const { today } = await api.getBusinessClock();
    const point = await api.addPoint({ data: { testId: id, date: today, level: 1, val: 5 } });
    if (!point.ok) throw new Error(point.error.message);
    for (const mean of [6, 5]) {
      const save = await api.saveTestLevel({ testId: id, data: { level: 1, qcLotId: level.qc_lot_id, mean, sd: 0.2 } });
      if (!save.ok) throw new Error(save.error.message);
    }
    return (await api.listTestLevels(id))[0].mean_sd_effective_from;
  }, testId);
  await openPage(page, 'Cấu hình chung');
  await tab('history');
  const rows = page.locator('.history-table tbody tr').filter({ hasText: 'E2E-1A' });
  await rows.nth(2).waitFor();
  assert.deepEqual(await rows.locator('td:nth-child(4)').allTextContents(), ['5.00', '6.00', '5.00']);
  assert.ok((await rows.first().locator('td:nth-child(8)').innerText()).startsWith(date.split('-').reverse().join('/')));
});

test('Chọn đúng lô khi kích hoạt nhóm có hai lô cùng mức và giữ lại dự kiến khác', async t => {
  const { page, tab, testId } = await setup(t);
  const ids = await page.evaluate(async id => {
    const api = window.qcApi;
    const must = result => { if (!result.ok) throw new Error(result.error.message); return result.data; };
    const lotIds = [];
    for (const lotNo of ['M1-A', 'M1-B']) lotIds.push(must(await api.saveLot({ data: { lotNo, level: 1 } })).id);
    must(await api.saveLotGroup({ data: { lotIds, name: 'Hai lô' } }));
    must(await api.savePlannedTargets({ items: lotIds.map((qcLotId, i) => ({
      testId: id, level: 1, qcLotId, mean: 10 + i, sd: 1, low: null, high: null,
    })) }));
    return lotIds;
  }, testId);
  await openPage(page, 'Cấu hình chung');
  await tab('lots');
  const button = name => page.getByRole('button', { name, exact: true });
  await button('Thao tác với nhóm lô Hai lô').click();
  await button('Kích hoạt nhóm lô').click();
  await button('M1-B').click();
  await button('Áp dụng').click();
  await page.fill('#reauth-password', ADMIN.password);
  await page.keyboard.press('Enter');
  await page.getByText(/^Đã áp Mean\/SD cho 1 mức QC/).waitFor();
  const result = await page.evaluate(async id => {
    const [live] = await window.qcApi.listTestLevels(id);
    const plans = await window.qcApi.listPlannedTargets();
    return [live.qc_lot_id, live.mean, plans.map(p => p.qc_lot_id)];
  }, testId);
  assert.deepEqual(result, [ids[1], 11, [ids[0]]]);
});

test('Chặn ngày mở không có thật và hạn dùng trước ngày mở ngay trong biểu mẫu lô', async t => {
  const { page, tab } = await setup(t);
  await openPage(page, 'Cấu hình chung');
  await tab('lots');
  await page.getByRole('button', { name: '+ Thêm lô', exact: true }).click();
  await page.fill('#lot-no', 'Sai ngày');
  await page.fill('#lot-opened', '31/02/2026');
  await page.locator('#lot-opened').press('Tab');
  await page.locator('#lot-opened[aria-invalid=true]').waitFor();
  await page.fill('#lot-opened', '10/03/2026');
  await page.fill('#lot-exp', '09/03/2026');
  await page.getByRole('button', { name: 'Thêm lô QC', exact: true }).click();
  await page.locator('#lot-exp[aria-invalid=true]').waitFor();
  assert.ok(!(await page.evaluate(() => window.qcApi.listLots())).some(lot => lot.lot_no === 'Sai ngày'));
});

test('Mean/SD báo số mới và giữ bản nháp nếu cấu hình cùng lô đổi trong khi xác thực', async t => {
  const { page, tab, testId } = await setup(t);
  await openPage(page, 'Cấu hình chung');
  await tab('targets');
  const mean = page.locator('.target-row [data-target-field=mean]');
  await mean.fill('12');
  await page.getByRole('button', { name: 'Lưu Mean/SD mức này' }).click();
  await page.locator('#reauth-password').waitFor();
  await page.evaluate(async id => {
    const [live] = await window.qcApi.listTestLevels(id);
    const saved = await window.qcApi.saveTestLevel({ testId: id, data: { level: 1, qcLotId: live.qc_lot_id, mean: 14, sd: 1 } });
    if (!saved.ok) throw new Error(saved.error.message);
  }, testId);
  await page.fill('#reauth-password', ADMIN.password);
  await page.keyboard.press('Enter');
  await page.getByRole('alertdialog', { name: 'Mean/SD đã thay đổi' }).waitFor();
  assert.match(await page.locator('#dialog-message').innerText(), /14\/1.*12\/0\.2/);
  await page.keyboard.press('Enter');
  assert.equal(await mean.inputValue(), '12');
  assert.equal(await page.evaluate(async id => (await window.qcApi.listTestLevels(id))[0].mean, testId), 14);
});

test('Kéo thả Panel QC, đánh lại số và đồng bộ thứ tự sang Nhập QC', async t => {
  const { page, tab, testId, instrumentId, userDataDir } = await setup(t);
  const names = ['Glucose E2E', 'Urea', 'Creatinine (CREA)', 'Alanine aminotransferase (ALT)', 'Aspartate aminotransferase (AST)',
    'Direct bilirubin (DBIL)', 'Total bilirubin (TBIL)', 'Total cholesterol (TC)', 'HDL cholesterol (HDL-C)', 'Iron (Fe)',
    'LDL cholesterol (LDL-C)', 'Triglycerides (TG)', 'Uric acid (UA)', 'Gamma-glutamyl transferase (GGT)'];
  await page.evaluate(async ({ testId, instrumentId, names }) => {
    const api = window.qcApi;
    const panel = (await api.listPanels())[0];
    const lot = (await api.listTestLevels(testId)).find(l => l.level === 1);
    const testIds = [testId];
    for (const name of names.slice(1)) {
      const created = await api.saveTest({ data: { name, instrumentId, unit: 'mg/dL' } });
      if (!created.ok) throw new Error(created.error.message);
      testIds.push(created.data.id);
      const level = await api.saveTestLevel({ testId: created.data.id, data: { level: 1, mean: 5, sd: 0.2, qcLotId: lot.qc_lot_id } });
      if (!level.ok) throw new Error(level.error.message);
    }
    const saved = await api.savePanel({ id: panel.id, data: { instrumentId, testIds, name: panel.name, active: true } });
    if (!saved.ok) throw new Error(saved.error.message);
  }, { testId, instrumentId, names });
  await resizeAndWaitForLayout(page, 1280, 800);
  await openPage(page, 'Cấu hình chung');
  await tab('panels');
  const edit = page.getByRole('button', { name: 'Sửa Panel QC Panel E2E' });
  await edit.click();
  const picker = page.locator('.panel-order-scroll');
  const handles = picker.locator('.panel-order-handle > button');
  const read = () => picker.locator('.panel-test-name').allTextContents();
  const numbers = () => picker.locator('.panel-position').allTextContents();
  await handles.first().waitFor();
  assert.deepEqual(await read(), names);
  // Chờ nút đứng yên và nhận được chuột rồi mới đo đích kéo.
  const startDrag = async index => {
    const handle = handles.nth(index);
    await handle.hover();
    const box = await handle.boundingBox();
    await page.mouse.down();
    return box.x + box.width / 2;
  };
  const moveUp = async () => {
    const x = await startDrag(2);
    const target = await handles.first().boundingBox();
    await page.mouse.move(x, target.y + target.height / 2, { steps: 8 });
    await picker.locator('.panel-moving .panel-position').filter({ hasText: /^01$/ }).waitFor();
  };
  await moveUp();
  await page.keyboard.press('Escape');
  await page.mouse.up();
  await picker.locator('.panel-moving').waitFor({ state: 'detached' });
  assert.deepEqual(await read(), names);
  await moveUp();
  assert.deepEqual((await numbers()).slice(0, 3), ['02', '03', '01']);
  await page.mouse.up();
  await picker.locator('.panel-moving').waitFor({ state: 'detached' });
  names.unshift(...names.splice(2, 1));
  // Nút vừa di chuyển lấy lại tiêu điểm ở khung hình sau. Chờ qua khung hình đó
  // mới thao tác tiếp, nếu không phím hoặc chuột tác động nhầm hàng.
  const settleFocus = () => page.evaluate(() => new Promise(resolve => requestAnimationFrame(resolve)));
  await settleFocus();
  assert.deepEqual(await read(), names);
  assert.deepEqual(await numbers(), names.map((_, i) => String(i + 1).padStart(2, '0')));
  await handles.nth(1).press('ArrowDown');
  names.splice(2, 0, ...names.splice(1, 1));
  await settleFocus();
  await handles.nth(2).click();
  await page.getByRole('button', { name: 'Đưa lên đầu' }).click();
  await settleFocus();
  names.unshift(...names.splice(2, 1));
  const check = picker.getByRole('checkbox', { name: 'Chọn Glucose E2E', exact: true });
  await check.uncheck();
  assert.equal((await numbers()).at(-1), '—');
  await check.check();
  names.push(...names.splice(names.indexOf('Glucose E2E'), 1));
  assert.deepEqual(await read(), names);
  await page.click('button[form="panel-form"]');
  await picker.waitFor({ state: 'detached' });
  await edit.click();
  await handles.first().waitFor();
  assert.deepEqual(await read(), names);
  await page.locator('.panel-qc-modal').screenshot({ path: path.join(userDataDir, 'panel-order.png') });
  // Kéo tới cuối vùng cuộn, thả ở hàng cuối rồi bỏ thay đổi. Thứ tự đã lưu phải còn nguyên.
  const x = await startDrag(0);
  const viewport = await picker.boundingBox();
  await page.mouse.move(x, viewport.y + viewport.height - 4, { steps: 8 });
  await page.waitForFunction(() => document.querySelector('.panel-moving .panel-position')?.textContent === '14');
  await page.mouse.up();
  await picker.locator('.panel-moving').waitFor({ state: 'detached' });
  assert.equal((await read()).at(-1), names[0]);
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Bỏ thay đổi', exact: true }).click();
  await openPage(page, 'Nhập QC & Biểu đồ');
  await page.getByRole('treeitem', { name: 'Máy E2E', exact: true }).click();
  await page.getByRole('treeitem', { name: /^Nhóm lô E2E/ }).click();
  const tree = page.locator('.tn-config .config-name');
  await tree.first().waitFor();
  assert.deepEqual(await tree.allTextContents(), names);
});

test('Sửa Panel QC và lô không xoá ghi chú hoặc chương trình không hiện trên biểu mẫu', async t => {
  const { page, tab, instrumentId, testId } = await setup(t);
  await page.evaluate(async ({ instrumentId, testId }) => {
    const api = window.qcApi;
    const panel = await api.savePanel({ data: { instrumentId, testIds: [testId], name: 'Panel kiểm tra', note: 'Ghi chú cũ' } });
    const lot = await api.saveLot({ data: { lotNo: 'LOT-META', level: 1, program: 'Chương trình cũ' } });
    if (!panel.ok || !lot.ok) throw new Error('Không tạo được dữ liệu kiểm tra');
  }, { instrumentId, testId });
  await openPage(page, 'Cấu hình chung');
  await tab('panels');
  await page.getByRole('button', { name: 'Sửa Panel QC Panel kiểm tra' }).click();
  await page.fill('#panel-name', 'Panel đổi tên');
  await page.click('button[form="panel-form"]');
  await page.getByText('Panel đổi tên', { exact: true }).waitFor();
  await tab('lots');
  await page.getByRole('button', { name: 'Sửa lô QC LOT-META' }).click();
  await page.fill('#lot-description', 'Mô tả mới');
  await page.click('button[form="lot-form"]');
  await page.locator('#lot-form').waitFor({ state: 'detached' });
  const stored = await page.evaluate(async () => {
    const panel = (await window.qcApi.listPanels()).find(item => item.name === 'Panel đổi tên');
    const lot = (await window.qcApi.listLots()).find(item => item.lot_no === 'LOT-META');
    return [panel.note, lot.program, lot.description];
  });
  assert.deepEqual(stored, ['Ghi chú cũ', 'Chương trình cũ', 'Mô tả mới']);
});

test('TEa mặc định hiện đúng sau khi xoá nội dung ô và sau lần ghi bị từ chối', async t => {
  const { page, tab } = await setup(t);
  await openPage(page, 'Cấu hình chung');
  await tab('tearefs');
  const search = page.getByLabel('Tìm trong bảng TEa tham chiếu');
  await search.fill('Albumin');
  const cell = page.getByRole('textbox', { name: 'TEa CLIA % cho Albumin (ALB)' });
  assert.equal(await cell.inputValue(), '8');
  await cell.clear();
  await search.click();
  await page.waitForFunction(() => document.querySelector('.tea-ref-value')?.value === '8', null, { timeout: 4000 });
  await cell.fill('-10');
  await search.click();
  await page.getByText('Chưa lưu được TEa', { exact: true }).waitFor();
  assert.equal(await cell.inputValue(), '8');
});

test('Cả tám thẻ cấu hình giữ thanh công cụ và vùng cuộn trong cửa sổ', { timeout: 120_000 }, async t => {
  const { page, tab, userDataDir } = await setup(t);
  console.log('Ảnh kiểm tra cấu hình', userDataDir);
  await openPage(page, 'Cấu hình chung');
  const problems = [];
  for (const [width, height] of [[1600, 900], [1366, 768], [1024, 720], [800, 640]]) {
    await resizeAndWaitForLayout(page, width, height);
    for (const id of ['instruments', 'tests', 'panels', 'lots', 'targets', 'transitions', 'history', 'tearefs']) {
      await tab(id);
      const main = page.locator('.config-shell-main');
      if (id === 'history') await main.locator('.history-table').waitFor();
      if (id === 'targets') await main.locator('.target-row').waitFor();
      if (id === 'tearefs' && height <= 720) {
        const toggle = main.locator('.tea-source-toggle');
        assert.ok(await toggle.isVisible());
        assert.ok(await main.locator('.tea-ref-panel').evaluate(el => el.clientHeight >= 220));
        await toggle.click();
        assert.ok(await main.locator('.tea-source-card a').first().isVisible());
        await toggle.click();
      }
      const issues = await main.evaluate(el => {
        const result = [];
        if (el.getBoundingClientRect().bottom > innerHeight + 1) result.push('tràn khung');
        const actions = el.querySelector('.target-actions');
        if (actions && Math.abs(innerHeight - actions.getBoundingClientRect().bottom - 17) > 1) result.push('chân bảng Mean/SD');
        const bars = el.querySelectorAll('.rcfg-toolbar,.target-selector,.target-level-toolbar,.target-actions,.table-pagination,.lot-panel-head,.tea-source-card');
        for (const bar of bars) {
          if (bar.scrollWidth > bar.clientWidth + 1 || bar.scrollHeight > bar.clientHeight + 1) result.push(bar.className);
        }
        for (const list of el.querySelectorAll('.rcfg-list,.target-table')) {
          if (list.clientHeight < 50) result.push('thiếu vùng cuộn ' + list.className);
          if (list.scrollWidth > list.clientWidth + 1) result.push('phải cuộn ngang ' + list.className);
          const head = list.querySelector('thead');
          const first = list.querySelector('tbody tr');
          if (first && head && first.getBoundingClientRect().top < head.getBoundingClientRect().bottom - 1) result.push('che dòng đầu');
          for (const cell of list.querySelectorAll('th,td,.target-head>span')) {
            if (cell.scrollWidth > cell.clientWidth + 1) result.push('tràn ô ' + cell.textContent);
          }
        }
        return result;
      });
      if (issues.length) problems.push({ id, width, issues });
      if (width === 1366 || width === 800) await main.screenshot({ path: path.join(userDataDir, id + '-' + width + '.png') });
    }
  }
  assert.deepEqual(problems, []);
});
