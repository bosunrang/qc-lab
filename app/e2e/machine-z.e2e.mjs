import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { bootstrapAndLogin, launchApp, openPage, resizeAndWaitForLayout } from './helpers.mjs';

test('Tổng quan mở sẵn Z-score, đổi máy theo thẻ và mở Levey-Jennings đúng ngày', { timeout: 120_000 }, async () => {
  const { app, page, errors, userDataDir } = await launchApp();
  try {
    await bootstrapAndLogin(page);
    await openPage(page, 'Cấu hình chung');
    const day = await page.evaluate(async () => {
      const api = window.qcApi;
      const must = result => {
        if (!result.ok) throw new Error(result.error.message);
        return result.data;
      };
      const now = new Date((await api.getBusinessClock()).today + 'T12:00:00Z');
      now.setUTCDate(now.getUTCDate() - 37);
      const day = now.toISOString().slice(0, 10);
      const levels = [1, 2, 3, 4, 5, 6];
      const lots = [];
      for (const level of levels) lots.push(must(await api.saveLot({ data: { lotNo: 'Z-' + level, level } })).id);
      must(await api.saveLotGroup({ data: { name: 'Nhóm đối chiếu', lotIds: lots } }));
      const instrument = must(await api.saveInstrument({ data: { name: 'AU480', section: 'Sinh hoá' } })).id;
      const other = must(await api.saveInstrument({ data: { name: 'AU680' } })).id;
      for (const [instrumentId, names] of [[instrument, ['Glucose', 'Creatinin', 'Natri', 'Kali', 'Clorua', 'AST', 'ALT']], [other, ['Ure']]]) {
        const tests = [];
        for (const name of names) {
          const assay = must(await api.saveTest({ data: { name, instrumentId } }));
          tests.push(assay.id);
          for (const level of levels) must(await api.saveTestLevel({ testId: assay.id, data: { level, mean: 100, sd: 2, qcLotId: lots[level - 1] } }));
        }
        must(await api.savePanel({ data: { name: 'Panel ' + names[0], instrumentId, testIds: tests } }));
        for (const [i, testId] of tests.entries()) {
          for (const level of levels) {
            const val = 100 + ((i + level * 3) % 13 - 6);
            must(await api.addPoint({ data: { testId, level, date: day, runId: 'Mẻ 9', val } }));
          }
          if (i === 0) must(await api.addPoint({ data: { testId, level: 1, date: day, runId: 'Mẻ 10', val: 104 } }));
        }
      }
      return day;
    });
    await openPage(page, 'Tổng quan');
    const board = page.getByRole('region', { name: 'Giám sát theo máy' });
    const panel = board.getByRole('region', { name: 'Z-score theo máy' });
    const controls = panel.locator('.mz-fields');
    const selectMachine = async name => {
      await board.locator('.dash-device-button').filter({ hasText: name }).click();
      assert.equal(await board.locator('.dash-device-test').count(), 0);
    };
    const run = controls.getByLabel('Lần chạy theo máy');
    const groups = panel.locator('.mz-test');
    await groups.first().waitFor();
    await selectMachine('AU680');
    await panel.getByRole('button', { name: /Ure.*Mẻ 10/ }).waitFor();
    await panel.getByRole('heading', { name: 'Z-score · AU680' }).waitFor();
    assert.equal(await panel.getByRole('button', { name: 'Thu gọn' }).count(), 0);
    assert.equal(await panel.getByLabel('Máy theo dõi Z-score').count(), 0);
    await selectMachine('AU480');
    await groups.nth(6).waitFor();
    await panel.getByRole('heading', { name: 'Z-score · AU480' }).waitFor();
    assert.equal(await groups.count(), 7);
    assert.deepEqual(await groups.locator('.mz-name').allTextContents(), ['Glucose', 'Creatinin', 'Natri', 'Kali', 'Clorua', 'AST', 'ALT']);
    assert.equal(await groups.first().locator('i').count(), 1);
    assert.equal(await run.locator('option').nth(1).innerText(), 'Mẻ 10');
    await run.selectOption({ label: 'Mẻ 9' });
    assert.equal(await panel.locator('.mz-slot i').count(), 42);
    await panel.getByRole('button', { name: 'Phóng to biểu đồ Z-score' }).click();
    const expanded = page.getByRole('dialog', { name: 'Z-score theo máy' });
    assert.equal(await expanded.getByLabel('Lần chạy theo máy').inputValue(), 'r:Mẻ 9');
    assert.equal(await expanded.getByRole('textbox', { name: 'Ngày QC theo máy' }).inputValue(), day.split('-').reverse().join('/'));
    assert.equal(await expanded.locator('.mz-slot i').count(), 42);
    await page.keyboard.press('Escape');
    await panel.waitFor();
    assert.equal(await run.inputValue(), 'r:Mẻ 9');
    console.log('Ảnh Z-score theo máy:', userDataDir);
    const heights = [];
    for (const [width, height] of [[1366, 960], [1050, 768]]) {
      // Biểu đồ chia lại cột và đặt lại vị trí cuộn sau khi khung đổi bề rộng.
      await resizeAndWaitForLayout(page, width, height);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
      const aligned = await panel.evaluate(el => {
        const bars = el.querySelector('.mz-bars').getBoundingClientRect();
        const labels = el.querySelectorAll('.mz-axis span');
        const lines = el.querySelectorAll('.mz-guide');
        return [3, 2, 0, -2, -3].every((sd, index) => {
          const y = bars.top + bars.height * (5 - sd) / 10;
          const label = labels[index].getBoundingClientRect();
          return Math.abs(label.top + label.height / 2 - y) < 1 && Math.abs(lines[index].getBoundingClientRect().top - y) < 1;
        });
      });
      assert.ok(aligned, 'Nhãn, đường tham chiếu và cột Z phải dùng cùng chiều cao vùng vẽ');
      heights.push((await panel.locator('.mz-bars').first().boundingBox()).height);
      const scroll = panel.locator('.mz-scroll');
      await scroll.evaluate(node => { node.scrollLeft = node.scrollWidth; });
      assert.ok(await scroll.evaluate(node => node.scrollLeft > 0));
      assert.ok(await scroll.evaluate(node =>
        Math.abs(node.querySelector('.mz-axis').getBoundingClientRect().left - node.getBoundingClientRect().left) < 1));
      await scroll.evaluate(node => { node.scrollLeft = 0; });
      await panel.screenshot({ path: path.join(userDataDir, 'z-machine-' + width + '.png') });
      const overflow = await page.locator('main').evaluate(node => node.scrollHeight - node.clientHeight);
      assert.ok(overflow <= 1, 'Trang cuộn thêm ' + overflow + 'px ở ' + width);
    }
    assert.ok(heights[0] > heights[1] && heights[1] > 100);
    await selectMachine('AU680');
    await panel.getByRole('button', { name: /Ure.*Mẻ 10/ }).waitFor();
    assert.equal(await groups.count(), 1);
    await selectMachine('AU480');
    await groups.nth(6).waitFor();
    const date = controls.getByRole('textbox', { name: 'Ngày QC theo máy' });
    await date.fill('01/01/2001');
    await date.press('Enter');
    await panel.getByText('Chưa có kết quả QC của lô đang dùng trong ngày này').waitFor();
    await panel.getByRole('button', { name: 'Phóng to biểu đồ Z-score' }).click();
    await expanded.getByText('Chưa có kết quả QC của lô đang dùng trong ngày này').waitFor();
    await expanded.getByRole('button', { name: 'Thu nhỏ biểu đồ Z-score' }).click();
    assert.equal(await date.inputValue(), '01/01/2001');
    await date.fill(day.split('-').reverse().join('/'));
    await date.press('Enter');
    await panel.getByRole('button', { name: /Creatinin.*Mẻ 9/ }).click();
    await page.locator('.qc-sheet-title strong', { hasText: 'Creatinin' }).waitFor();
    assert.equal(await page.locator('.mz-panel').count(), 0);
    const charts = page.locator('[data-entry-section="charts"]');
    await page.waitForFunction(() => {
      const top = document.querySelector('main .head').getBoundingClientRect().bottom;
      return Math.abs(document.querySelector('[data-entry-section="charts"]').getBoundingClientRect().top - top) < 3;
    });
    assert.equal(await charts.getByRole('textbox').last().inputValue(), day.split('-').reverse().join('/'));
    assert.deepEqual(errors, []);
  } finally {
    await app.close();
  }
});
