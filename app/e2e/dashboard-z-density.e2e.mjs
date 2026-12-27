import assert from 'node:assert/strict';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { bootstrapAndLogin, launchApp, openPage, resizeAndWaitForLayout } from './helpers.mjs';

async function openDevices(page, userDataDir, cases) {
  await bootstrapAndLogin(page);
  await openPage(page, 'Cấu hình chung');
  const { today, localKey, devices } = await page.evaluate(async cases => {
    const api = window.qcApi;
    const must = result => {
      if (!result.ok) throw new Error(result.error.message);
      return result.data;
    };
    const { today } = await api.getBusinessClock();
    const local = must(await api.addTeaAnalyte({ name: 'Xét nghiệm đặc hiệu', abbreviation: 'XDH', section: 'Sinh hoá' }));
    const devices = [];
    for (const [count, levels] of cases) {
      const name = 'Máy ' + count;
      const instrumentId = must(await api.saveInstrument({ data: { name, section: 'Sinh hoá' } })).id;
      const lotIds = [];
      for (let level = 1; level <= levels; level++) {
        lotIds.push(must(await api.saveLot({ data: { lotNo: 'QC-' + count + '-' + level, level } })).id);
      }
      must(await api.saveLotGroup({ data: { name: 'Nhóm ' + count, lotIds } }));
      devices.push({ count, instrumentId, lotIds });
    }
    return { today, localKey: local.analyteId, devices };
  }, cases);
  const previousDay = new Date(today + 'T12:00:00Z');
  previousDay.setUTCDate(previousDay.getUTCDate() - 1);
  const yesterday = previousDay.toISOString().slice(0, 10);
  // Chỉ nạp hàng loạt vào CSDL tạm của phiên Electron để tránh hàng nghìn lượt làm mới giao diện.
  const db = new DatabaseSync(path.join(userDataDir, 'qclab.sqlite'));
  try {
    const assay = db.prepare('INSERT INTO tests(id,name,tea_ref_key,instrument_id) VALUES (?,?,?,?)');
    const target = db.prepare('INSERT INTO test_levels(id,test_id,level,qc_lot_id,mean,sd,mfg_mean,mfg_sd) VALUES (?,?,?,?,100,2,100,2)');
    const point = db.prepare("INSERT INTO qc_points(id,test_id,level,date,run_id,lot,val,qc_mean,qc_sd) VALUES (?,?,?,?,'Mẻ 1',?,?,100,2)");
    const samples = [
      ['Glucose', 'qclab-glucose'], ['Creatinine', 'qclab-creatinine'], ['Urea', 'qclab-urea'],
      ['Aspartate aminotransferase', 'qclab-ast'], ['Total bilirubin', 'qclab-bilirubin-total'],
      ['Direct bilirubin', 'qclab-bilirubin-direct'], ['Triglycerides', 'qclab-triglycerides'],
    ];
    db.exec('BEGIN');
    for (const { count, instrumentId, lotIds } of devices) {
      const panel = 'panel-' + count;
      db.prepare('INSERT INTO qc_panels(id,name,instrument_id,active) VALUES (?,?,?,1)').run(panel, 'Panel ' + count, instrumentId);
      for (let i = 1; i <= count; i++) {
        const [testName, teaRefKey] = i === count - 1 ? ['Alanine aminotransferase', 'qclab-alt']
          : i === count - 2 ? ['Xét nghiệm đặc hiệu', localKey] : samples[i - 1] ?? ['XN ' + i, ''];
        const testId = 'xn-' + count + '-' + i;
        assay.run(testId, testName, teaRefKey, instrumentId);
        db.prepare('INSERT INTO qc_panel_tests(panel_id,test_id,position) VALUES (?,?,?)').run(panel, testId, i - 1);
        for (let level = 1; level <= lotIds.length; level++) {
          const id = testId + ':' + level;
          const val = i === count && level === lotIds.length ? 107
            : i === count - 1 && level === 1 ? 104.5 : 100 + (i - 1 + level * 3) % 7 - 3;
          target.run(id, testId, level, lotIds[level - 1]);
          if (count === 11 && i === 3) continue;
          // Máy 10 chưa chạy hôm nay. Máy 11 đã chạy nhưng mức 1 của ALT vẫn có cảnh báo hôm qua.
          const historical = count === 10 || (count === 11 && i === count - 1 && level === 1);
          point.run(id, testId, level, historical ? yesterday : today, 'QC-' + count + '-' + level, val);
        }
      }
    }
    db.exec('COMMIT');
  } finally {
    db.close();
  }
  await openPage(page, 'Tổng quan');
  return { today, yesterday };
}

test('Khung trượt xét nghiệm theo máy cuộn riêng, tìm theo tên và mã, giữ thứ tự ưu tiên', { timeout: 90_000 }, async t => {
  const { app, page, errors, userDataDir } = await launchApp();
  t.after(() => app.close());
  const { today, yesterday } = await openDevices(page, userDataDir, [[10, 2], [11, 2], [20, 4], [30, 5], [60, 2]]);
  const currentLabel = today.split('-').reverse().join('/');
  const previousLabel = yesterday.split('-').reverse().join('/');
  console.log('Ảnh danh sách xét nghiệm:', userDataDir);
  const list = page.locator('.dash-devices-grid');
  const openTests = async name => {
    await list.getByRole('button', { name: 'Xem xét nghiệm trên ' + name, exact: true }).click();
    const drawer = page.getByRole('dialog', { name: 'Xét nghiệm · ' + name, exact: true });
    await drawer.waitFor();
    await drawer.evaluate(el => Promise.all(el.getAnimations().map(animation => animation.finished)));
    return drawer;
  };
  const closeTests = async () => {
    await page.keyboard.press('Escape');
    await page.locator('.dash-tests-drawer').waitFor({ state: 'hidden' });
  };
  await resizeAndWaitForLayout(page, 1680, 1050);
  const headerDate = page.locator('.dash-machines>.panel-head time');
  assert.equal(await headerDate.innerText(), currentLabel);
  const ten = await openTests('Máy 10');
  assert.ok((await list.locator('.dash-device-button').filter({ hasText: 'Máy 10' }).innerText()).includes('Gần nhất ' + previousLabel));
  assert.equal(await ten.locator('.dash-device-test time').first().innerText(), previousLabel);
  assert.equal(await ten.locator('.dash-device-test').count(), 10);
  await ten.getByRole('searchbox').fill('ALT');
  assert.equal(await ten.locator('.dash-device-test').count(), 1);
  await closeTests();
  const eleven = await openTests('Máy 11');
  const search = eleven.getByRole('searchbox');
  await search.waitFor();
  const rows = eleven.locator('.dash-device-test');
  assert.ok(!(await eleven.innerText()).includes(currentLabel));
  assert.ok((await list.locator('.dash-device-button[aria-current=true]').getAttribute('title')).includes(currentLabel));
  assert.equal(await rows.first().locator('[data-tone]').innerText(), 'M2 · Bị loại · 1-3s');
  assert.ok((await rows.first().getAttribute('title')).includes(currentLabel));
  assert.equal(await rows.nth(1).locator('time').innerText(), previousLabel);
  assert.equal(await rows.count(), 11);
  assert.match(await rows.nth(0).innerText(), /Bị loại/);
  assert.match(await rows.nth(1).innerText(), /Cảnh báo/);
  assert.match(await rows.nth(2).innerText(), /Chưa nhập hôm nay/);
  assert.match(await rows.nth(3).innerText(), /Đạt/);
  await search.fill('ALT');
  assert.deepEqual(await rows.locator('strong').allTextContents(), ['Alanine aminotransferase']);
  await search.fill('dac hieu');
  assert.deepEqual(await rows.locator('strong').allTextContents(), ['Xét nghiệm đặc hiệu']);
  await search.clear();
  assert.equal(await rows.locator('time').innerText(), previousLabel);
  await search.fill('alt');
  assert.deepEqual(await rows.locator('strong').allTextContents(), ['Alanine aminotransferase']);
  await search.fill('không có kết quả');
  await eleven.getByText('Không tìm thấy xét nghiệm phù hợp.').waitFor();
  await closeTests();
  await openTests('Máy 11');
  assert.equal(await search.inputValue(), '');
  await closeTests();
  await resizeAndWaitForLayout(page, 1366, 768);
  const bottom = await list.evaluate(el => {
    el.scrollTop = el.scrollHeight;
    return el.scrollTop;
  });
  assert.ok(bottom > 0);
  const last = list.locator('.dash-device').last();
  const lastName = await last.locator('strong').innerText();
  await openTests(lastName);
  assert.equal(await list.locator('.dash-device').count(), 5);
  assert.equal(await last.locator('.dash-device-label strong').innerText(), lastName);
  await closeTests();
  assert.equal(await list.evaluate(el => el.scrollTop), bottom, 'Đóng khung giữ nguyên vị trí danh sách máy');
  const many = await openTests('Máy 60');
  const results = many.locator('.dash-device-tests');
  const field = many.getByRole('searchbox');
  for (const [width, height] of [[1680, 1050], [1366, 768], [1050, 768]]) {
    await resizeAndWaitForLayout(page, width, height);
    await field.clear();
    assert.ok(await headerDate.isVisible());
    assert.equal(await results.locator('[data-tone="warn"]').first().innerText(), 'M1 · Cảnh báo · 1-2s');
    assert.ok(!(await many.innerText()).includes(currentLabel));
    const drawerBox = await many.boundingBox();
    assert.ok(Math.abs(drawerBox.x + drawerBox.width - width) <= 1, 'Khung phải sát cạnh phải màn hình');
    assert.ok(Math.abs(drawerBox.height - height) <= 1);
    await page.screenshot({ path: path.join(userDataDir, 'device-list-' + width + '.png') });
    const metrics = await results.evaluate(el => {
      const box = el.getBoundingClientRect();
      const visible = [...el.children].filter(row => row.getBoundingClientRect().bottom <= box.bottom + 1).length;
      return { visible, overflow: el.scrollHeight > el.clientHeight, fits: el.scrollWidth <= el.clientWidth + 1 };
    });
    assert.ok(metrics.visible >= 10 && metrics.overflow && metrics.fits, JSON.stringify({ width, metrics }));
    const before = await field.boundingBox();
    assert.equal(await list.locator('.dash-device').count(), 5);
    const scrollBefore = await list.evaluate(el => el.scrollTop);
    const header = many.locator('.modal-h');
    const headerBox = await header.boundingBox();
    await results.evaluate(el => { el.scrollTop = el.scrollHeight; });
    assert.ok(await results.evaluate(el => el.scrollTop > 0));
    assert.equal(await list.evaluate(el => el.scrollTop), scrollBefore);
    assert.deepEqual(await header.boundingBox(), headerBox);
    assert.ok((await results.boundingBox()).y >= before.y + before.height, 'Xét nghiệm không chồng lên ô tìm kiếm');
    assert.deepEqual(await field.boundingBox(), before);
    await field.fill('xn');
    assert.equal(await results.evaluate(el => el.scrollTop), 0);
    assert.equal(await results.locator('strong').first().innerText(), 'XN 60');
    assert.equal(await page.locator('.mz-test').count(), 60);
    await field.fill('ALT');
    assert.deepEqual(await field.boundingBox(), before, 'Ô tìm kiếm giữ nguyên vị trí khi thu hẹp kết quả');
  }
  await field.clear();
  assert.equal(await results.locator('.dash-device-test').count(), 60);
  await field.fill('ALT');
  await many.getByRole('link', { name: /Alanine aminotransferase.*M1 · Cảnh báo/ }).click();
  await page.locator('.qc-sheet-title strong', { hasText: 'Alanine aminotransferase' }).waitFor();
  await page.locator('.qc-sheet tr.today .qc-value-cell.warn:focus').waitFor();
  assert.deepEqual(errors, []);
});

test('Z-score vẫn chuyển được nhóm khi dưới 10 xét nghiệm và thiếu chiều rộng', async t => {
  const { app, page, errors, userDataDir } = await launchApp();
  t.after(() => app.close());
  await openDevices(page, userDataDir, [[5, 2]]);
  await resizeAndWaitForLayout(page, 1024, 768);
  const panel = page.locator('.mz-panel');
  const next = panel.getByRole('button', { name: 'Nhóm xét nghiệm tiếp theo' });
  await next.click();
  await panel.locator('.mz-nav').getByText(/–5 \/ 5$/).waitFor();
  assert.ok(await next.isDisabled());
  await panel.getByRole('button', { name: 'Nhóm xét nghiệm trước' }).click();
  await panel.locator('.mz-nav').getByText(/^XN 1–/).waitFor();
  await resizeAndWaitForLayout(page, 1680, 900);
  await next.waitFor({ state: 'hidden' });
  assert.deepEqual(errors, []);
});

test('Z-score nhiều xét nghiệm giữ trọn nhóm mức và điều hướng đến cột cuối', { timeout: 180_000 }, async () => {
  const { app, page, errors, userDataDir } = await launchApp();
  try {
    const cases = [[20, 4], [30, 5], [40, 6], [50, 3], [60, 2]];
    await openDevices(page, userDataDir, cases);
    console.log('Ảnh mật độ Z-score:', userDataDir);
    const panel = page.locator('.mz-panel');
    const chart = panel.locator('.mz-scroll');
    const nav = panel.getByRole('group', { name: 'Duyệt xét nghiệm' });
    const next = nav.getByRole('button', { name: 'Nhóm xét nghiệm tiếp theo' });
    const prev = nav.getByRole('button', { name: 'Nhóm xét nghiệm trước' });
    for (const [count, levels] of cases) {
      await resizeAndWaitForLayout(page, 1366, 768);
      const name = 'Máy ' + count;
      const button = page.locator('.dash-device-button').filter({ hasText: name });
      if (await button.getAttribute('aria-current') !== 'true') await button.click();
      await panel.getByRole('heading', { name: 'Z-score · ' + name }).waitFor();
      await nav.waitFor();
      const notes = button.locator('.dash-device-note');
      assert.deepEqual(await notes.allTextContents(), ['1 bị loại', '1 cảnh báo']);
      assert.match(await notes.first().getAttribute('title'), /^1 xét nghiệm bị loại/);
      assert.deepEqual(await notes.evaluateAll(nodes => nodes.map(n => n.dataset.tone)), ['rej', 'warn']);
      const colors = await notes.evaluateAll(nodes => nodes.map(n => getComputedStyle(n).color));
      assert.notEqual(colors[0], colors[1]);
      const checkProgress = async () => {
        assert.ok(await button.locator('.dash-progress').evaluate(el => {
          const row = el.previousElementSibling.getBoundingClientRect();
          const bar = el.getBoundingClientRect();
          return bar.top > row.bottom && bar.left === row.left && bar.right === row.right
            && [...el.children].every(part => part.getBoundingClientRect().width >= 1);
        }), 'Thanh QC phải nằm dưới các số đếm và đủ rộng cho từng đoạn màu');
      };
      await checkProgress();
      assert.deepEqual(await button.locator('.dash-progress>span').evaluateAll((nodes, size) =>
        nodes.map(el => [el.dataset.status, Math.round(parseFloat(el.style.width) * size / 100)]), count),
        [['ok', count - 2], ['warn', 1], ['rej', 1]]);
      assert.ok(await button.evaluate(el => {
        const list = el.closest('.dash-devices-grid').getBoundingClientRect();
        const box = el.getBoundingClientRect();
        return box.top >= list.top - 1 && box.bottom <= list.bottom + 1;
      }), 'Máy đang chọn phải còn trong vùng nhìn thấy');
      assert.equal(await chart.locator('.mz-test').count(), count);
      assert.equal(await chart.locator('.mz-slot i').count(), count * levels);
      assert.ok(await prev.isDisabled());
      const search = panel.getByRole('combobox', { name: 'Tìm xét nghiệm trên biểu đồ Z-score' });
      const checkFields = async expanded => {
        const run = panel.getByLabel('Lần chạy theo máy');
        assert.equal(await search.getAttribute('placeholder'), 'Tìm xét nghiệm');
        assert.equal(await run.locator('option:checked').textContent(), 'Gần nhất từng xét nghiệm');
        const zoomBox = await panel.locator('.mz-zoom').boundingBox();
        const runBox = await run.boundingBox();
        assert.equal(zoomBox.height, runBox.height, 'Nút phóng to và thu nhỏ cao bằng ô chọn lần chạy');
        assert.equal(zoomBox.y, runBox.y, 'Nút và ô chọn lần chạy thẳng hàng');
        const widths = await panel.evaluate(el => {
          const input = el.querySelector('.mz-key input');
          const select = el.querySelector('.mz-fields select');
          return [input.clientWidth, select.clientWidth];
        });
        assert.ok(widths[0] >= (expanded ? 300 : 180) && widths[1] >= (expanded ? 260 : 225),
          'Độ rộng ô tìm và ô lần chạy theo máy ' + widths.join(', '));
      };
      await checkFields(false);
      const labels = chart.locator('.mz-name');
      assert.equal(await labels.first().innerText(), 'GLU');
      assert.equal(await labels.nth(count - 2).innerText(), 'ALT');
      assert.equal(await labels.nth(count - 3).innerText(), 'XDH');
      assert.equal(await labels.last().innerText(), 'XN ' + count);
      const check = async () => {
        const [first, last, total] = (await nav.innerText()).match(/\d+/g).map(Number);
        assert.equal(total, count);
        const visible = await chart.evaluate(el => {
          const left = el.querySelector('.mz-axis').getBoundingClientRect().right;
          const right = el.getBoundingClientRect().right;
          return Array.from(el.querySelectorAll('.mz-test'), node => node.getBoundingClientRect())
            .flatMap((box, i) => box.left >= left - 1 && box.right <= right + 1 ? [i + 1] : []);
        });
        assert.deepEqual(visible, Array.from({ length: last - first + 1 }, (_, i) => first + i));
        const overflow = await page.locator('main').evaluate(el => el.scrollHeight - el.clientHeight);
        assert.ok(overflow <= 1, count + ' xét nghiệm, tràn ' + overflow + 'px');
      };
      await check();
      // Để con trỏ ngoài vùng cột khi kiểm tra lựa chọn bằng bàn phím và đổi kích thước.
      await panel.locator('.panel-title').hover();
      await search.fill('alt');
      await search.press('Enter');
      const detail = panel.locator('.mz-values');
      await detail.getByText('Alanine aminotransferase · Mẻ 1').waitFor();
      assert.equal(await detail.locator('[data-level]').count(), levels);
      assert.equal(await chart.locator('.mz-test[data-inspected=true] .mz-name').innerText(), 'ALT');
      await check();
      const original = await panel.boundingBox();
      await panel.getByRole('button', { name: 'Phóng to biểu đồ Z-score' }).click();
      const dialog = page.getByRole('dialog', { name: 'Z-score theo máy' });
      assert.ok(await dialog.evaluate(el => el.offsetWidth === innerWidth && el.offsetHeight === innerHeight));
      await checkFields(true);
      assert.equal(await dialog.locator('.mz-guide').count(), 5);
      assert.equal(await dialog.locator('.mz-test[data-inspected=true] .mz-name').innerText(), 'ALT');
      if (levels === 6) await page.keyboard.press('Escape');
      else await dialog.getByRole('button', { name: 'Thu nhỏ biểu đồ Z-score' }).click();
      await dialog.waitFor({ state: 'hidden' });
      assert.deepEqual(await panel.boundingBox(), original);
      assert.equal(await chart.locator('.mz-test[data-inspected=true] .mz-name').innerText(), 'ALT');
      await check();
      await search.fill('dac hieu');
      await panel.getByRole('option', { name: /Xét nghiệm đặc hiệu.*XDH/ }).click();
      await detail.getByText('Xét nghiệm đặc hiệu · Mẻ 1').waitFor();
      await search.fill('glucose');
      await search.press('Enter');
      await nav.getByText(/^XN 1–/).waitFor();
      await detail.getByText('Glucose · Mẻ 1').waitFor();
      await page.screenshot({ path: path.join(userDataDir, 'catalog-' + count + '.png') });
      const ast = chart.locator('.mz-test').nth(3);
      await ast.hover();
      await detail.getByText('Aspartate aminotransferase · Mẻ 1').waitFor();
      assert.ok((await ast.getAttribute('title')).includes('M' + levels + ' '));
      await check();
      await next.click();
      await nav.getByText(/^XN (?!1–)/).waitFor();
      await check();
      await prev.click();
      await nav.getByText(/^XN 1–/).waitFor();
      await chart.locator('.mz-test').first().press('End');
      await panel.locator('.mz-values').getByText('XN ' + count + ' · Mẻ 1').waitFor();
      assert.ok(await next.isDisabled());
      await check();
      await page.screenshot({ path: path.join(userDataDir, 'dense-' + count + '.png') });
      await resizeAndWaitForLayout(page, 1050, 768);
      await checkProgress();
      await checkFields(false);
      await page.locator('.mz-test').last().press('Home');
      await nav.getByText(/^XN 1–/).waitFor();
      await page.screenshot({ path: path.join(userDataDir, 'narrow-' + count + '.png') });
      await check();
    }
    assert.deepEqual(errors, []);
  } finally {
    await app.close();
  }
});
