import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { bootstrapAndLogin, launchApp, openPage, resizeAndWaitForLayout, seedOperationalTest, todayIn } from './helpers.mjs';

test('Bốn danh sách cấu hình giữ chân bảng, lọc trước khi phân trang và lùi trang khi xoá dòng cuối', { timeout: 120_000 }, async t => {
  const { app, page, userDataDir, errors } = await launchApp();
  t.after(() => app.close());
  console.log('Ảnh kiểm tra', userDataDir);
  await bootstrapAndLogin(page);
  await seedOperationalTest(page);
  await page.evaluate(async date => {
    const api = window.qcApi;
    const must = result => {
      if (!result.ok) throw new Error(JSON.stringify(result.error));
      return result.data;
    };
    const [panel] = await api.listPanels();
    const from = (await api.listLots()).find(lot => lot.level === 1);
    for (let i = 1; i <= 16; i++) {
      const code = String(i).padStart(2, '0');
      const next = must(await api.saveLot({ data: { lotNo: 'QC-' + code, level: 1 } }));
      must(await api.createLotTransition({ data: {
        panelId: panel.id, fromLotId: from.id, toLotId: next.id, status: 'planned', startDate: date,
      } }));
      if (i === 16) break;
      const machine = must(await api.saveInstrument({ data: { name: 'Máy ' + code } }));
      const assay = must(await api.saveTest({ data: { name: 'Chỉ số ' + code, unit: 'U/L', instrumentId: machine.id } }));
      must(await api.savePanel({ data: { name: 'Panel ' + code, instrumentId: machine.id, testIds: [assay.id] } }));
      if (i === 1) must(await api.saveTest({ data: { name: 'Glucose E2E', unit: 'mmol/L', instrumentId: machine.id } }));
    }
  }, await todayIn(page));
  await openPage(page, 'Cấu hình chung');
  const main = page.locator('.config-shell-main');
  const body = main.locator('.rcfg-list');
  const search = main.locator('.rcfg-toolbar .search-input');
  const footer = main.locator('.table-pagination.is-footer');
  const next = footer.getByRole('button', { name: 'Trang sau' });
  const prev = footer.getByRole('button', { name: 'Trang trước' });
  const numbers = body.locator('tbody tr td:first-child');
  const tabs = [
    ['instruments', 'máy', 'may 13'],
    ['tests', 'xét nghiệm', 'Glucose'],
    ['panels', 'panel', 'chi so 14'],
    ['transitions', 'hồ sơ', 'QC-13'],
  ];
  for (const [width, height] of [[1600, 900], [1366, 768], [1024, 720], [800, 640]]) {
    await resizeAndWaitForLayout(page, width, height);
    for (const [tab, unit, query] of tabs) {
      const label = page.locator('#config-label-' + tab);
      await label.click();
      await footer.getByText('1–15 / 16 ' + unit, { exact: true }).waitFor();
      assert.equal(await label.locator('..').locator('.count').innerText(), '16');
      assert.equal(await numbers.count(), 15);
      assert.ok(await prev.isDisabled());
      const initial = await footer.boundingBox();
      assert.ok(Math.abs(initial.y + initial.height - (height - 17)) <= 1, JSON.stringify({ width, tab, initial }));
      assert.ok(await main.evaluate(el => el.scrollWidth <= el.clientWidth + 1 && el.scrollHeight <= el.clientHeight + 1));
      await body.evaluate(el => { el.scrollTop = el.scrollHeight; });
      const heading = await body.locator('th').first().boundingBox();
      assert.ok(Math.abs(heading.y - (await body.boundingBox()).y) <= 1);
      assert.deepEqual(await footer.boundingBox(), initial);
      await next.click();
      await footer.getByText('16–16 / 16 ' + unit).waitFor();
      assert.deepEqual(await numbers.allTextContents(), ['16']);
      assert.equal(await body.evaluate(el => el.scrollTop), 0);
      assert.ok(await next.isDisabled());
      assert.deepEqual(await footer.boundingBox(), initial);
      await search.fill(query);
      await footer.getByText('1–1 / 1 ' + unit).waitFor();
      assert.deepEqual(await numbers.allTextContents(), ['1']);
      assert.equal(await footer.locator('button:disabled').count(), 2);
      if (tab === 'tests') {
        for (const machine of ['Máy 01', 'Máy E2E']) {
          await search.fill(machine);
          assert.equal(await body.getByRole('button', { name: 'Sửa Glucose E2E trên ' + machine, exact: true }).count(), 1);
          assert.equal(await body.getByRole('button', { name: 'Xoá Glucose E2E khỏi ' + machine, exact: true }).count(), 1);
        }
      }
      if (tab === 'panels') {
        await search.fill('máy 09');
        await body.getByText('Panel 09', { exact: true }).waitFor();
      }
      await search.fill('kk-9999');
      await footer.getByText('0–0 / 0 ' + unit).waitFor();
      assert.equal(await footer.locator('button:disabled').count(), 2);
      assert.deepEqual(await footer.boundingBox(), initial);
      await search.fill('');
      await footer.getByText('1–15 / 16 ' + unit).waitFor();
      if (tab === 'instruments' || width === 1024) {
        await main.screenshot({ path: path.join(userDataDir, tab + '-' + width + '.png') });
      }
    }
  }
  await next.click();
  await body.getByRole('button', { name: /^Xoá hồ sơ chuyển lô/ }).click();
  await page.getByRole('button', { name: 'Xoá', exact: true }).click();
  await footer.getByText('1–15 / 15 hồ sơ').waitFor();
  assert.equal(await footer.locator('button:disabled').count(), 2);
  assert.deepEqual(errors, []);
});

test('Lịch sử và TEa phân trang theo dữ liệu đã lọc, không mất mốc chi tiết hoặc mục tự thêm', { timeout: 120_000 }, async t => {
  const { app, page, userDataDir, errors } = await launchApp();
  t.after(() => app.close());
  console.log('Ảnh lịch sử và TEa', userDataDir);
  await bootstrapAndLogin(page);
  const { testId, instrumentId } = await seedOperationalTest(page);
  await page.evaluate(async machine => {
    const api = window.qcApi;
    const other = await api.saveTest({ data: { name: 'Xét nghiệm trống', unit: 'U/L', instrumentId: machine } });
    if (!other.ok) throw new Error(other.error.message);
    const added = await api.addTeaAnalyte({ name: 'Mẫu tham chiếu E2E', unit: 'U/L', section: 'Demo', cliaRule: 'percent', clia: '8' });
    if (!added.ok) throw new Error(added.error.message);
  }, instrumentId);
  // Lô M1 gồm mốc hiện tại cùng 15 lần thay Mean/SD. M2 chỉ có một mốc.
  await app.evaluate(({ ipcMain }, id) => {
    const original = ipcMain._invokeHandlers.get('config:listTestLevels');
    ipcMain._invokeHandlers.set('config:listTestLevels', async (...args) => {
      const levels = await original(...args);
      if (args[1] !== id) return levels;
      return levels.map(level => level.level !== 1 ? level : {
        ...level,
        mean_sd_history_json: JSON.stringify(Array.from({ length: 15 }, (_, i) => ({
          qcLotId: level.qc_lot_id, mean: 11 + i, sd: 0.2, effectiveFrom: '2026-01-' + String(i + 1).padStart(2, '0'),
        }))),
      });
    });
  }, testId);
  await openPage(page, 'Cấu hình chung');
  const main = page.locator('.config-shell-main');
  const body = main.locator('.rcfg-list');
  const footer = main.locator('.table-pagination.is-footer');
  const next = footer.getByRole('button', { name: 'Trang sau' });
  const rows = body.locator('tbody tr');
  for (const tab of ['history', 'tearefs']) {
    await page.locator('#config-label-' + tab).click();
    await rows.nth(14).waitFor();
    for (const [width, height] of [[1600, 900], [1366, 768], [1024, 720], [800, 640]]) {
      await resizeAndWaitForLayout(page, width, height);
      const box = await footer.boundingBox();
      assert.ok(Math.abs(box.y + box.height - (height - 17)) <= 1, JSON.stringify({ width, tab, box }));
      assert.ok(await body.evaluate(el => el.clientHeight >= 98 && el.scrollHeight > el.clientHeight));
      await main.screenshot({ path: path.join(userDataDir, tab + '-' + width + '.png') });
      await body.evaluate(el => { el.scrollTop = el.scrollHeight; });
      assert.ok(Math.abs((await body.locator('th').first().boundingBox()).y - (await body.boundingBox()).y) <= 1);
      assert.deepEqual(await footer.boundingBox(), box);
      await body.evaluate(el => el.scrollTo(0, 0));
    }
    await resizeAndWaitForLayout(page, 1366, 768);
    if (tab === 'history') {
      await footer.getByText('1–15 / 17 mốc').waitFor();
      assert.equal(await page.locator('#config-label-history + .count').innerText(), '17');
      await next.click();
      assert.deepEqual(await rows.locator('td:first-child').allTextContents(), ['16', '17']);
      assert.deepEqual(await rows.locator('td:nth-child(2)').allTextContents(), ['M1', 'M2']);
      await rows.first().getByRole('button').click();
      await page.locator('.hist-meansd-table tbody tr').nth(15).waitFor();
      await page.keyboard.press('Escape');
      await footer.getByText('16–17 / 17 mốc').waitFor();
      await main.getByRole('button', { name: 'Mức 1', exact: true }).click();
      await footer.getByText('1–15 / 16 mốc').waitFor();
      await next.click();
      const picker = main.getByRole('combobox', { name: 'Xét nghiệm / Máy' });
      await picker.fill('Xét nghiệm trống');
      await picker.press('Enter');
      await footer.getByText('0–0 / 0 mốc').waitFor();
      assert.equal(await footer.locator('button:disabled').count(), 2);
      await picker.fill('Glucose');
      await picker.press('Enter');
      await footer.getByText('1–15 / 17 mốc').waitFor();
    } else {
      const total = Number(await page.locator('#config-label-tearefs + .count').innerText());
      const seen = [];
      for (let start = 1; start <= total; start += 15) {
        if (start > 1) await next.click();
        await footer.getByText(start + '–' + Math.min(total, start + 14) + ' / ' + total + ' xét nghiệm').waitFor();
        seen.push(...await rows.locator('td:first-child').allTextContents());
      }
      assert.deepEqual(seen, Array.from({ length: total }, (_, i) => String(i + 1)));
      await rows.last().getByText('Mẫu tham chiếu E2E').waitFor();
      const search = main.getByLabel('Tìm trong bảng TEa tham chiếu');
      await search.fill('mau tham chieu');
      await footer.getByText('1–1 / 1 xét nghiệm').waitFor();
      await search.fill('không khớp');
      await footer.getByText('0–0 / 0 xét nghiệm').waitFor();
      await search.fill('');
      await footer.getByText('1–15 / ' + total + ' xét nghiệm').waitFor();
    }
  }
  assert.deepEqual(errors, []);
});
