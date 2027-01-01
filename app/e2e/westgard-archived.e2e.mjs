// Kiểm tra bộ lọc nhóm lô và dữ liệu lịch sử trên Electron.
import assert from 'node:assert/strict';
import path from 'node:path';
import ExcelJS from 'exceljs';
import test from 'node:test';
import { checkPanelSpacing } from './ui-roles.mjs';
import { bootstrapAndLogin, countIpcCalls, launchApp, openPage, seedOperationalTest, selectSeededTest, todayIn } from './helpers.mjs';

test('Westgard lọc nhóm đã dừng theo máy và xét nghiệm, cho phép thử lại khi đọc lỗi', { timeout: 180_000 }, async () => {
  const { app, page, errors } = await launchApp();
  try {
    await bootstrapAndLogin(page);
    const seeded = await seedOperationalTest(page);
    const today = await todayIn(page);
    await page.evaluate(async ({ instrumentId, date }) => {
      const api = window.qcApi;
      const must = (result, step) => { if (!result?.ok) throw new Error(`${step}: ${JSON.stringify(result?.error)}`); return result.data; };
      const other = must(await api.saveInstrument({ data: { name: 'AU480' } }), 'saveInstrument');
      for (const [machine, number, val] of [[instrumentId, 1, 6.12], [other.id, 2, 6.24]]) {
        const test = must(await api.saveTest({ data: { name: 'Ure E2E', instrumentId: machine, unit: 'mmol/L' } }), 'saveTest');
        const lotA = must(await api.saveLot({ data: { lotNo: `URE-${number}A`, level: 1 } }), 'saveLot A');
        const lotB = must(await api.saveLot({ data: { lotNo: `URE-${number}B`, level: 1 } }), 'saveLot B');
        const group = must(await api.saveLotGroup({ data: { name: `Nhóm Ure ${number}`, lotIds: [lotA.id, lotB.id] } }), 'saveLotGroup');
        must(await api.saveTestLevel({ testId: test.id, data: { level: 1, mean: 6, sd: 0.3, qcLotId: lotA.id } }), 'saveTestLevel');
        must(await api.savePanel({ data: { name: `Panel Ure ${number}`, instrumentId: machine, testIds: [test.id] } }), 'savePanel');
        must(await api.addPoint({ data: { testId: test.id, level: 1, date, val } }), 'addPoint');
        must(await api.stopLotGroup({ id: group.id }), 'stopLotGroup');
      }
    }, { instrumentId: seeded.instrumentId, date: today });

    await openPage(page, 'Phân tích Westgard');
    const machine = page.locator('#wgMachineSelect');
    const group = page.getByLabel('Nhóm lô QC', { exact: true });
    const input = page.locator('#wgTestSelect');
    await group.locator('option:checked').filter({ hasText: 'Đang vận hành' }).waitFor({ state: 'attached' });
    assert.equal(await page.getByRole('button', { name: /Nhóm lô đã dừng|Xét nghiệm đang vận hành/ }).count(), 0);
    await checkPanelSpacing(page, ['.wg-test-picker']);
    await app.evaluate(({ ipcMain }) => {
      const name = 'westgard:getLotScope';
      const read = ipcMain._invokeHandlers.get(name);
      ipcMain._invokeHandlers.set(name, () => {
        ipcMain._invokeHandlers.set(name, read);
        throw new Error('Mất kết nối tạm thời');
      });
    });
    await machine.selectOption({ label: 'AU480' });
    const alert = page.getByRole('alert').filter({ hasText: 'Không tải được phân tích của nhóm lô.' });
    await alert.waitFor();
    assert.equal(await page.locator('.wg-table').count(), 0);
    await alert.getByRole('button', { name: 'Thử lại' }).click();
    await page.getByRole('heading', { name: 'Bảng điểm QC', exact: true }).waitFor();
    await page.locator('.wg-table tr', { hasText: '6.24' }).waitFor();
    assert.equal(await input.inputValue(), 'Ure E2E');
    assert.match(await group.locator('option:checked').textContent(), /Nhóm Ure 2.*URE-2A.*Đã dừng/);
    assert.equal(await group.locator('option').count(), 1);
    assert.equal(await page.locator('.wg-export-actions button:enabled').count(), 2);
    await machine.selectOption(seeded.instrumentId);
    await input.fill('Ure');
    await page.getByRole('listbox').getByRole('option').click();
    await page.locator('.wg-table tr', { hasText: '6.12' }).waitFor();
    assert.match(await group.locator('option:checked').textContent(), /Nhóm Ure 1.*URE-1A.*Đã dừng/);
    assert.equal(await page.locator('.wg-table tr', { hasText: '6.24' }).count(), 0);
    assert.deepEqual(errors, []);
  } finally {
    await app.close();
  }
});

test('đổi xét nghiệm giữ nhóm lô cũ theo đúng mức và trở về nhóm vận hành khi không còn khớp', { timeout: 90_000 }, async () => {
  const { app, page, errors } = await launchApp();
  try {
    await bootstrapAndLogin(page);
    const seed = await seedOperationalTest(page);
    const secondId = await page.evaluate(async ({ testId, instrumentId }) => {
      const api = window.qcApi;
      const must = result => { if (!result.ok) throw Error(result.error.message); return result.data; };
      const [level] = await api.listTestLevels(testId);
      const tests = [];
      for (const name of ['Ure', 'Natri']) {
        const test = must(await api.saveTest({ data: { name, instrumentId, unit: 'mmol/L' } }));
        must(await api.saveTestLevel({ testId: test.id, data: {
          level: 1, mean: 5, sd: .2, qcLotId: level.qc_lot_id,
        } }));
        tests.push(test.id);
      }
      must(await api.savePanel({ data: { name: 'Panel phụ', instrumentId, testIds: tests } }));
      return tests[0];
    }, seed);
    await app.evaluate(({ app }, [first, second]) => {
      const { DatabaseSync } = process.getBuiltinModule('node:sqlite');
      const path = process.getBuiltinModule('node:path');
      const db = new DatabaseSync(path.join(app.getPath('userData'), 'qclab.sqlite'));
      try {
        db.exec(`INSERT INTO lot_groups(id,name,active,archived_lot_ids_json)
          VALUES ('old','Nhóm trước',0,'["old-1","old-2"]');
          INSERT INTO qc_lots(id,lot_no,level,group_id) VALUES ('old-1','CU-1',1,'old'),('old-2','CU-2',2,'old')`);
        const add = db.prepare(`INSERT INTO qc_points(id,test_id,level,date,run_id,val,lot,qc_mean,qc_sd)
          VALUES (?,?,?,'2026-01-05','1',?,?,5,0.2)`);
        add.run('A1', first, 1, 5.1, 'CU-1');
        add.run('A2', first, 2, 5.2, 'CU-2');
        add.run('B1', second, 1, 5.3, 'CU-1');
      } finally { db.close(); }
    }, [seed.testId, secondId]);
    const pick = async (id, name) => {
      await page.locator(id).fill(name);
      await page.getByRole('option', { name, exact: true }).click();
    };
    await openPage(page, 'Phân tích Westgard');
    const group = page.locator('#wgLotGroup');
    const archived = group.locator('option').filter({ hasText: 'CU-2' });
    await group.selectOption(await archived.getAttribute('value'));
    await pick('#wgTestSelect', 'Ure');
    await group.locator('option:checked').filter({ hasText: 'CU-1' }).waitFor({ state: 'attached' });
    assert.doesNotMatch(await group.locator('option:checked').textContent(), /CU-2/);
    await page.getByRole('heading', { name: 'Bảng điểm QC', exact: true }).waitFor();
    await page.locator('.wg-table tr', { hasText: '5.30' }).waitFor();
    await openPage(page, 'Báo cáo & Biểu mẫu');
    const selected = page.locator('#rLotGroup option:checked');
    await selected.filter({ hasText: 'CU-1' }).waitFor({ state: 'attached' });
    assert.doesNotMatch(await selected.textContent(), /CU-2/);
    await pick('#rTest', 'Natri');
    await selected.filter({ hasText: 'Đang vận hành' }).waitFor({ state: 'attached' });
    await pick('#rTest', seed.testName);
    await selected.filter({ hasText: 'Đang vận hành' }).waitFor({ state: 'attached' });
    assert.deepEqual(errors, []);
  } finally { await app.close(); }
});

test('Westgard xuất đúng lô song song khi trùng mã lần chạy với lô đang vận hành', { timeout: 90_000 }, async () => {
  const { app, page, userDataDir, errors } = await launchApp();
  try {
    await bootstrapAndLogin(page);
    const { testId } = await seedOperationalTest(page);
    await page.evaluate(async id => {
      const api = window.qcApi;
      const must = result => { if (!result.ok) throw new Error(result.error.message); return result.data; };
      const { today } = await api.getBusinessClock();
      const next = must(await api.saveLot({ data: { lotNo: 'SS-01', level: 1 } }));
      const [panel] = await api.listPanels();
      const [level] = await api.listTestLevels(id);
      must(await api.createLotTransition({ data: { panelId: panel.id, fromLotId: level.qc_lot_id, toLotId: next.id,
        status: 'active', startDate: today, criteria: [{ testId: id, level: 1, mean: 8, sd: 0.2 }] } }));
      const data = { testId: id, level: 1, date: today, runId: '1', val: 5.1 };
      must(await api.addPoint({ data }));
      must(await api.addPoint({ data: { ...data, lotNo: 'SS-01', val: 8.25 } }));
    }, testId);
    await openPage(page, 'Phân tích Westgard');
    const group = page.locator('#wgLotGroup');
    await page.getByRole('heading', { name: 'Bảng điểm QC', exact: true }).waitFor();
    await page.locator('.wg-table tr', { hasText: '5.10' }).waitFor();
    const parallel = group.locator('option').filter({ hasText: 'Chạy song song' });
    await group.selectOption(await parallel.getAttribute('value'));
    await page.locator('.wg-table tr', { hasText: '8.25' }).waitFor();
    assert.equal(await page.locator('.wg-table tr', { hasText: '5.10' }).count(), 0);
    const file = path.join(userDataDir, 'parallel.xlsx');
    await app.evaluate(({ ipcMain, session }, output) => {
      globalThis.__wgFile = new Promise(resolve => session.defaultSession.once('will-download', (_, item) => {
        item.setSavePath(output);
        item.once('done', (_, state) => resolve(state));
      }));
      globalThis.__wgPdf = new Promise(resolve => ipcMain._invokeHandlers.set('print:htmlToPdf', (_, input) => {
        resolve(input.html);
        return { ok: true, data: { path: '' } };
      }));
    }, file);
    await page.getByRole('button', { name: 'Xuất Excel' }).click();
    assert.equal(await app.evaluate(() => globalThis.__wgFile), 'completed');
    const book = new ExcelJS.Workbook();
    await book.xlsx.readFile(file);
    const sheet = book.worksheets[0].getSheetValues().flat().join(' ');
    await page.getByRole('button', { name: 'In PDF' }).click();
    const html = await app.evaluate(() => globalThis.__wgPdf);
    for (const output of [html, sheet]) {
      assert.match(output, /SS-01.*Chạy song song/);
      assert.match(output, /8\.25/);
      assert.doesNotMatch(output, /E2E-1A/);
    }
    await openPage(page, 'Báo cáo & Biểu mẫu');
    const report = page.locator('#rLotGroup');
    await report.locator('option:checked').filter({ hasText: 'SS-01' }).waitFor({ state: 'attached' });
    await report.selectOption('all');
    await openPage(page, 'Phân tích Westgard');
    await page.getByRole('heading', { name: 'Bảng điểm QC', exact: true }).waitFor();
    await page.locator('.wg-table tr', { hasText: '8.25' }).waitFor();
    assert.match(await group.locator('option:checked').textContent(), /SS-01/);
    await openPage(page, 'Báo cáo & Biểu mẫu');
    await report.locator('option:checked[value="all"]').waitFor({ state: 'attached' });
    const current = report.locator('option').filter({ hasText: 'Đang vận hành' });
    await report.selectOption(await current.getAttribute('value'));
    await openPage(page, 'Phân tích Westgard');
    await page.getByRole('heading', { name: 'Bảng điểm QC', exact: true }).waitFor();
    await page.locator('.wg-table tr', { hasText: '5.10' }).waitFor();
    assert.match(await group.locator('option:checked').textContent(), /E2E-1A/);
    await openPage(page, 'Báo cáo & Biểu mẫu');
    await page.locator('#rTest').fill('Tất cả xét nghiệm');
    await page.getByRole('option', { name: 'Tất cả xét nghiệm', exact: true }).click();
    await report.selectOption('all');
    await openPage(page, 'Phân tích Westgard');
    await page.getByRole('heading', { name: 'Bảng điểm QC', exact: true }).waitFor();
    await page.locator('.wg-table tr', { hasText: '5.10' }).waitFor();
    await openPage(page, 'Báo cáo & Biểu mẫu');
    await report.locator('option:checked[value="all"]').waitFor({ state: 'attached' });
    assert.equal(await page.inputValue('#rTest'), 'Tất cả xét nghiệm');
    assert.deepEqual(errors, []);
  } finally {
    await app.close();
  }
});

test('Westgard hiện lô hiện hành trước và bảng Nhập QC mở đúng tháng lô cũ', { timeout: 120_000 }, async () => {
  const { app, page, errors } = await launchApp();
  try {
    await bootstrapAndLogin(page);
    const { testId, instrumentId } = await seedOperationalTest(page);
    await page.evaluate(async ({ testId, instrumentId }) => {
      const api = window.qcApi;
      const must = (result) => { if (!result.ok) throw new Error(result.error.message); return result.data; };
      const mainLot = (await api.listTestLevels(testId))[0].qc_lot_id;
      const other = must(await api.saveTest({ data: { name: 'Ure đổi xét nghiệm', instrumentId, unit: 'mmol/L' } }));
      must(await api.saveTestLevel({ testId: other.id, data: { level: 1, mean: 5, sd: 0.2, qcLotId: mainLot } }));
      must(await api.savePanel({ data: { name: 'Panel thử đổi xét nghiệm', instrumentId, testIds: [other.id] } }));
    }, { testId, instrumentId });
    const today = await todayIn(page);
    const oldDay = await page.evaluate(() => {
      const now = new Date();
      const old = new Date(now.getFullYear(), now.getMonth() - 3, 15);
      return [old.getFullYear(), String(old.getMonth() + 1).padStart(2, '0'), '15'].join('-');
    });
    const added = await page.evaluate(({ testId, today }) => window.qcApi.addPoint({ data: { testId, level: 1, date: today, val: 5.1 } }), { testId, today });
    assert.equal(added.ok, true);
    await app.evaluate(({ app, ipcMain }, { testId, oldDay, today }) => {
      const { DatabaseSync } = process.getBuiltinModule('node:sqlite');
      const path = process.getBuiltinModule('node:path');
      const db = new DatabaseSync(path.join(app.getPath('userData'), 'qclab.sqlite'));
      try {
        const lot = db.prepare('SELECT ql.id, ql.group_id FROM test_levels tl JOIN qc_lots ql ON ql.id=tl.qc_lot_id WHERE tl.test_id=? AND tl.level=1').get(testId);
        const panel = db.prepare('SELECT panel_id FROM qc_panel_tests WHERE test_id=?').get(testId);
        db.prepare("INSERT INTO qc_lots(id,group_id,lot_no,level) VALUES ('old-e2e',?,'LO-CU-E2E',1)").run(lot.group_id);
        db.prepare('UPDATE test_levels SET mean_sd_history_json=? WHERE test_id=? AND level=1')
          .run(JSON.stringify([{ qcLotId: 'old-e2e', mean: 7, sd: 0.5 }]), testId);
        db.prepare(`INSERT INTO lot_transitions(id,panel_id,from_lot_id,to_lot_id,status,start_date,approved_at)
          VALUES ('transition-e2e',?,'old-e2e',?,'accepted',?,?)`).run(panel.panel_id, lot.id, today, today);
        db.prepare(`INSERT INTO qc_points(id,test_id,level,date,run_id,val,lot,qc_mean,qc_sd)
          VALUES ('old-point-e2e',?,1,?,'1',7.25,'LO-CU-E2E',7,0.5)`).run(testId, oldDay);
      } finally {
        db.close();
      }
      const channel = 'westgard:listPreviousLotBlocks';
      const calculate = ipcMain._invokeHandlers.get(channel);
      const gate = new Promise(resolve => { globalThis.releaseOldLots = resolve; });
      ipcMain._invokeHandlers.set(channel, async (...args) => {
        await gate;
        return calculate(...args);
      });
    }, { testId, today, oldDay });
    const historyChannel = 'westgard:listPreviousLotBlocks';
    const calls = await countIpcCalls(app, [historyChannel]);

    await openPage(page, 'Phân tích Westgard');
    await page.getByRole('heading', { name: 'Bảng điểm QC', exact: true }).waitFor();
    await page.locator('.wg-table tr', { hasText: '5.10' }).waitFor();
    const showOld = page.getByRole('button', { name: 'Xem lô cũ', exact: true });
    const rangeFilter = page.getByRole('group', { name: 'Khoảng ngày Levey-Jennings', exact: true });
    await rangeFilter.getByRole('combobox').selectOption('custom');
    const rangeFrom = rangeFilter.getByRole('textbox', { name: 'Từ ngày', exact: true });
    await rangeFrom.fill(oldDay.split('-').reverse().join('/'));
    await rangeFrom.press('Enter');
    await showOld.waitFor();
    assert.equal((await calls.read())[historyChannel], 0, 'mở kết quả hiện hành không tính lô cũ');
    await showOld.click();
    await page.getByRole('status').filter({ hasText: 'Đang tải lô cũ…' }).waitFor();
    assert.equal(await page.locator('.wg-table tr', { hasText: '5.10' }).count(), 1, 'bảng hiện hành vẫn đọc được trong lúc chờ');
    for (const name of ['Xuất Excel', 'In PDF']) {
      assert.equal(await page.getByRole('button', { name, exact: true }).isDisabled(), true);
    }
    await app.evaluate(() => globalThis.releaseOldLots());
    await page.locator('.wg-prev-lot .wg-table tr', { hasText: '7.25' }).waitFor();
    assert.equal((await calls.read())[historyChannel], 1);
    await page.locator('.wg-prev-lot .tag.none').filter({ hasText: 'Đã chuyển tiếp' }).waitFor();
    for (const name of ['Ure đổi xét nghiệm', 'Glucose E2E']) {
      await page.locator('#wgTestSelect').fill(name);
      await page.getByRole('option', { name: new RegExp(name) }).click();
    }
    await page.locator('.wg-prev-lot .wg-table tr', { hasText: '7.25' }).waitFor();
    assert.equal((await calls.read())[historyChannel], 2, 'quay lại dùng một yêu cầu mới cho lô cũ đang mở');
    await page.getByRole('button', { name: 'Xem lô mới', exact: true }).click();
    await page.locator('.wg-table tr', { hasText: '5.10' }).waitFor();

    const group = page.locator('#wgLotGroup');
    const current = await group.inputValue();
    const archived = await group.locator('option').filter({ hasText: 'LO-CU-E2E' }).getAttribute('value');
    await group.selectOption(archived);
    await page.locator('.wg-table tr', { hasText: '7.25' }).waitFor();
    assert.equal(await page.locator('.wg-table tr', { hasText: '5.10' }).count(), 0);
    assert.equal(await page.locator('.wg-export-actions button:enabled').count(), 2);
    await openPage(page, 'Báo cáo & Biểu mẫu');
    const report = page.locator('#rLotGroup');
    await report.locator('option:checked').filter({ hasText: 'LO-CU-E2E' }).waitFor({ state: 'attached' });
    assert.equal(await report.inputValue(), archived);
    await report.selectOption(current);
    await report.selectOption(archived);
    await openPage(page, 'Phân tích Westgard');
    await page.getByRole('heading', { name: 'Bảng điểm QC', exact: true }).waitFor();
    await page.locator('.wg-table tr', { hasText: '7.25' }).waitFor();
    assert.equal(await group.inputValue(), archived);
    await group.selectOption(current);
    await page.locator('.wg-table tr', { hasText: '5.10' }).waitFor();

    await page.locator('main').evaluate(main => { main.scrollTop = main.scrollHeight; });
    assert.ok(await page.locator('main').evaluate(main => main.scrollTop > 0));
    await openPage(page, 'Nhập QC & Biểu đồ');
    await page.getByRole('treeitem', { name: 'Máy E2E', exact: true }).waitFor();
    assert.equal(await page.locator('main').evaluate(main => main.scrollTop), 0, 'đổi trang mở ở đầu');
    await selectSeededTest(page);
    const entry = page.locator('.entry-main[aria-busy="false"]');
    await entry.locator('.qc-value-cell', { hasText: '5.10' }).first().waitFor();
    assert.equal(await entry.locator('.qc-value-cell.prev').count(), 0);
    const chartRange = await entry.locator('.lj-range').innerText();
    await page.getByRole('combobox', { name: 'Năm của bảng nhập' }).selectOption(oldDay.slice(0, 4));
    await page.getByRole('combobox', { name: 'Tháng của bảng nhập' }).selectOption(String(Number(oldDay.slice(5, 7))));
    await entry.locator('.qc-value-cell.prev', { hasText: '7.25' }).waitFor();
    assert.equal(await entry.locator('.lj-range').innerText(), chartRange, 'đổi tháng giữ khoảng biểu đồ');
    await page.locator('.lj-mini').getByRole('button', { name: 'Xem lô cũ', exact: true }).click();
    const chartInputs = page.locator('.lj-date-field .date-text');
    for (const date of await chartInputs.all()) {
      await date.fill(oldDay.split('-').reverse().join('/'));
      await date.press('Enter');
    }
    const chart = entry.locator('.lj-mini', { hasText: 'Lô cũ LO-CU-E2E' });
    await chart.locator('.lj-point-count', { hasText: '1 điểm' }).waitFor();
    assert.deepEqual(errors, []);
  } finally {
    await app.close();
  }
});
