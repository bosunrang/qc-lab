import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { bootstrapAndLogin, launchApp, openPage, resizeAndWaitForLayout } from './helpers.mjs';

test('Công việc trong ca: ba dòng ở đầu trang, chuông và khung trượt cập nhật khi đã nộp ngoại kiểm', { timeout: 100_000 }, async () => {
  const { app, page, errors, userDataDir } = await launchApp();
  try {
    await bootstrapAndLogin(page);
    await openPage(page, 'Cấu hình chung');
    const seed = await page.evaluate(async () => {
      const api = window.qcApi;
      const must = r => { if (!r.ok) throw new Error(r.error.message); return r.data; };
      const { today } = await api.getBusinessClock();
      const at = offset => {
        const date = new Date(today + 'T12:00:00Z');
        date.setUTCDate(date.getUTCDate() + offset);
        return date.toISOString().slice(0, 10);
      };
      const instrumentId = must(await api.saveInstrument({ data: { name: 'EasyLyte Expand', section: 'Sinh hoá' } })).id;
      const lotIds = [], testIds = [];
      for (const level of [1, 2]) {
        lotIds.push(must(await api.saveLot({ data: { level, lotNo: '110' + level, exp: at(level === 1 ? 11 : 4) } })).id);
      }
      must(await api.saveLotGroup({ data: { name: 'Điện giải', lotIds } }));
      for (const name of ['Sodium (Na)', 'Potassium (K)', 'Chloride (Cl)']) {
        const testId = must(await api.saveTest({ data: { instrumentId, name } })).id;
        testIds.push(testId);
        for (const level of [1, 2]) {
          must(await api.saveTestLevel({ testId, data: { level, mean: 100, sd: 2, qcLotId: lotIds[level - 1] } }));
        }
      }
      must(await api.savePanel({ data: { instrumentId, name: 'Điện giải', testIds } }));
      for (const [i, testId] of testIds.entries()) {
        for (let j = -6; j <= 0; j++) {
          // Đầu tháng, điểm của tháng trước làm app nhắc thêm việc ký biên bản tháng đó.
          if (at(j).slice(0, 7) !== today.slice(0, 7)) continue;
          for (const level of [1, 2]) {
            const z = j === 0 ? [[.84, 1.27], [-.72, .38], [1.41, -.95]][i][level - 1] : (j + level + i) % 2 ? -.4 : .5;
            must(await api.addPoint({ data: { testId, date: at(j), level, val: 100 + 2 * z } }));
          }
        }
      }
      const schedule = { sampleType: 'Điện giải', instrumentIds: [instrumentId] };
      const late = must(await api.saveEqaSchedule({ data: { ...schedule, programName: 'Ngoại kiểm sinh hoá', round: '1',
        year: Number(at(-2).slice(0, 4)), dueDate: at(-2) } }));
      const soon = must(await api.saveEqaSchedule({ data: { ...schedule, programId: late.program_id, round: '2',
        year: Number(at(2).slice(0, 4)), dueDate: at(2) } }));
      return { instrumentId, id: soon.id };
    });
    await page.setViewportSize({ width: 1660, height: 980 });
    await openPage(page, 'Tổng quan');
    const work = page.locator('.dash-work');
    const bell = page.locator('.dash-bell');
    await bell.getByText('4', { exact: true }).waitFor();
    const stamp = page.locator('.dash-updated');
    assert.match(await stamp.innerText(), /^Cập nhật lúc \d{2}:\d{2}:\d{2}$/);
    const loaded = await stamp.getAttribute('datetime');
    assert.ok(Number.isFinite(Date.parse(loaded)));
    assert.deepEqual(await work.locator('.dash-work-counts span').allTextContents(), ['1 cần xử lý', '3 theo dõi']);
    assert.equal(await work.locator('.shift-item').count(), 3);
    assert.match(await work.locator('.shift-item').first().innerText(), /Quá hạn 2 ngày/);
    assert.equal(await work.getByText(/Lô 1101/).count(), 0);
    await page.locator('main').evaluate(node => { node.scrollTop = node.scrollHeight; });
    await bell.click();
    const drawer = page.getByRole('dialog', { name: 'Công việc trong ca' });
    await drawer.getByText(/Lô 1101/).waitFor();
    assert.equal(await drawer.locator('.shift-item').count(), 4);
    assert.equal(await drawer.locator('.dash-work-copy .meta').first().evaluate(el => getComputedStyle(el).webkitLineClamp), 'none');
    await drawer.getByText('Cần xử lý · 1').waitFor();
    await drawer.getByText('Theo dõi · 3').waitFor();
    await drawer.screenshot({ path: path.join(userDataDir, 'work-drawer.png') });
    const result = await page.evaluate(({ id, instrumentId }) =>
      window.qcApi.markEqaSubmitted({ data: { id, instrumentIds: [instrumentId] } }), seed);
    assert.ok(result.ok);
    await drawer.getByText('Theo dõi · 2').waitFor();
    await page.keyboard.press('Escape');
    await drawer.waitFor({ state: 'hidden' });
    await bell.getByText('3', { exact: true }).waitFor();
    assert.deepEqual(await work.locator('.dash-work-counts span').allTextContents(), ['1 cần xử lý', '2 theo dõi']);
    assert.equal(await stamp.getAttribute('datetime'), loaded, 'Lịch ngoại kiểm cập nhật riêng với QC');
    await work.getByText(/Lô 1101/).waitFor();
    assert.equal(await work.locator('.shift-item').count(), 3);
    await page.locator('main').evaluate(node => { node.scrollTop = 0; });
    await page.locator('.mz-test').nth(2).waitFor();
    assert.equal(await page.locator('.dash-device-test').count(), 0);
    await page.locator('.dash-device').getByRole('button', { name: /^Xem xét nghiệm trên / }).click();
    const testsDrawer = page.getByRole('dialog', { name: /^Xét nghiệm · / });
    assert.equal(await testsDrawer.locator('.dash-device-test').filter({ hasText: '2 mức · Đạt' }).count(), 3);
    await page.keyboard.press('Escape');
    await testsDrawer.waitFor({ state: 'hidden' });
    console.log('Ảnh công việc trong ca:', userDataDir);
    await page.locator('.mz-bars').first().waitFor();
    for (const [width, height] of [[1660, 920], [1366, 768], [1050, 768]]) {
      await resizeAndWaitForLayout(page, width, height);
      const bottom = await work.locator('.shift-item').last().boundingBox();
      assert.ok(bottom.y + bottom.height < 550);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await page.screenshot({ path: path.join(userDataDir, 'work-' + width + '.png') });
      assert.ok(await page.locator('main').evaluate(el => el.scrollHeight <= el.clientHeight + 1), 'Trang cuộn ở ' + width);
    }
    // Đổi tên máy và lập hồ sơ NCE khi Tổng quan vẫn đang mở.
    const renamed = await page.evaluate(async id => window.qcApi.saveInstrument({
      id, expectedVersion: (await window.qcApi.listInstruments()).find(i => i.id === id).edit_version, data: { name: 'EasyLyte mới', section: 'Sinh hoá' },
    }), seed.instrumentId);
    assert.ok(renamed.ok, JSON.stringify(renamed));
    await work.locator('.shift-item').filter({ hasText: 'Ngoại kiểm' }).getByText(/EasyLyte mới/).waitFor();
    const created = await page.evaluate(async () => {
      const api = window.qcApi;
      const owner = (await api.listNceUsers()).find(user => user.role === 'admin');
      const { today } = await api.getBusinessClock();
      const date = new Date(today + 'T12:00:00Z');
      date.setUTCDate(date.getUTCDate() - 3);
      const detectedAt = date.toISOString().slice(0, 10);
      return api.createNce({ data: {
        source: 'other', description: 'Hồ sơ đào tạo thiếu chữ ký', correction: 'Yêu cầu bổ sung chữ ký',
        holdResults: false, ownerUserId: owner.id, detectedAt, dueDate: detectedAt,
      } });
    });
    assert.ok(created.ok, JSON.stringify(created));
    await bell.getByText('4', { exact: true }).waitFor();
    await work.locator('.shift-item').first().getByText(/Hồ sơ NCE/).waitFor();
    await bell.click();
    await drawer.getByText('Cần xử lý · 2').waitFor();
    await drawer.getByText('Quá hạn 3 ngày', { exact: true }).waitFor();
    assert.deepEqual(errors, []);
  } finally {
    await app.close();
  }
});
