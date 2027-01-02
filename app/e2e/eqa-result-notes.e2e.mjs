// Lưu ý phải nhìn thấy từ chuỗi xét nghiệm, trước khi mở chi tiết đợt.
import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';
import { bootstrapAndLogin, launchApp } from './helpers.mjs';

test('ngoại kiểm: nhãn Có lưu ý và Cần xem nhất quán giữa chuỗi xét nghiệm và đợt', { timeout: 90_000 }, async () => {
  const { app, page, errors, userDataDir } = await launchApp();
  try {
    await bootstrapAndLogin(page);
    const scope = await page.evaluate(async () => {
      const api = window.qcApi, must = r => { if (!r.ok) throw new Error(JSON.stringify(r.error)); return r.data; };
      const machine = must(await api.saveInstrument({ data: { name: 'Máy rà soát lưu ý' } }));
      const assay = must(await api.saveTest({ data: { name: 'Oxygen partial pressure (pO2)', instrumentId: machine.id, unit: 'mmHg' } }));
      let programId;
      for (const [month, z, peer] of [[1, 1, {}], [2, .98, { instrument: { n: 17, mean: 100, sd: 1, cv: 1 } }], [3, .5, {}]]) {
        const view = must(await api.importEqaRound({ data: { source: 'pdf',
          round: { program: 'Ngoại kiểm khí máu', provider: 'Kiểm thử', programCode: 'BG', unitCode: 'TEST', year: 2026, round: `ĐỢT 0${month}`, reportDate: `2026-0${month}-20` },
          rows: [{ code: 'pO2', instrument: machine.name, result: 101, assigned: 100, sigmaP: 1, zProvider: z, sample: 'A', unit: 'mmHg', peer }],
          mappings: [{ code: 'pO2', instrument: machine.name, testId: assay.id }] } }));
        programId = view.round.program_id;
      }
      return { test: assay.id, machine: machine.id, program: programId, year: '2026' };
    });
    await page.setViewportSize({ width: 1600, height: 1000 });
    await page.evaluate(scope => { location.hash = '/eqa?' + new URLSearchParams(scope); }, scope);
    const results = page.getByRole('region', { name: 'Kết quả từng đợt', exact: true });
    const rows = results.locator('tbody > tr');
    await rows.nth(2).waitFor();
    assert.equal(await results.getByText('Có lưu ý', { exact: true }).count(), 2);
    assert.equal(await rows.getByText('Chấp nhận', { exact: true }).count(), 3);
    const uncertain = rows.filter({ hasText: 'ĐỢT 02 / 2026' });
    assert.match(await uncertain.getByText('Có lưu ý', { exact: true }).getAttribute('title'), /N = 17/);
    const filter = results.getByRole('combobox', { name: 'Lọc kết quả từng đợt theo đánh giá' });
    const markers = await results.locator('tbody > tr[data-eqa-attention] > td:first-child')
      .evaluateAll(cells => cells.map(cell => getComputedStyle(cell).boxShadow));
    assert.deepEqual(markers, ['none', 'none'], 'hai dòng cần xem trong chuỗi xét nghiệm không có vạch màu bên trái');
    const open = results.getByRole('button', { name: 'Mở đợt báo cáo', exact: true });
    await filter.selectOption('attention');
    assert.equal(await filter.locator('option:checked').innerText(), 'Cần xem (2)');
    assert.equal(await rows.count(), 2, 'Cần xem giữ mẫu có lưu ý dù xếp loại chấp nhận');
    await filter.selectOption('all');
    assert.equal(await filter.inputValue(), 'all');
    assert.equal(await rows.count(), 3);
    await filter.selectOption('ok');
    assert.equal(await rows.count(), 3);
    await filter.selectOption('warn');
    await results.getByText('Không có kết quả phù hợp bộ lọc', { exact: true }).waitFor();
    assert.equal(await open.isEnabled(), false, 'không mở một đợt đã bị bộ lọc ẩn');
    await filter.selectOption('attention');
    assert.equal(await filter.inputValue(), 'attention');
    assert.equal(await filter.locator('option:checked').innerText(), 'Cần xem (2)');
    for (const width of [1600, 900]) {
      await page.setViewportSize({ width, height: 1000 });
      await results.scrollIntoViewIfNeeded();
      await page.screenshot({ path: path.join(userDataDir, `eqa-result-notes-${width}.png`) });
    }
    await uncertain.locator('td').nth(1).click();
    await uncertain.locator('button[aria-pressed=true]').waitFor();
    assert.match(await open.getAttribute('title'), /ĐỢT 02 \/ 2026/);
    await open.click();
    const roundResults = page.getByRole('region', { name: 'Kết quả ngoại kiểm', exact: true });
    await roundResults.getByText('Có lưu ý', { exact: true }).waitFor();
    await roundResults.locator('tbody > tr').getByText('Chấp nhận', { exact: true }).waitFor();
    const drawer = page.getByRole('dialog', { name: 'Chi tiết kết quả ngoại kiểm', exact: true });
    await drawer.locator('.eqa-detail-notes').getByText(/N = 17/).waitFor();
    assert.match(await drawer.locator('.eqa-result-context').innerText(), /ĐỢT 02 \/ 2026 · Mẫu A/);
    assert.equal(await drawer.getByRole('group', { name: 'Chuyển kết quả' }).count(), 0);
    assert.equal(await drawer.getByText('z QC Lab tính', { exact: true }).locator('..').locator('dd').innerText(), '1.00');
    assert.equal(await drawer.getByText('z nhà cung cấp', { exact: true }).locator('..').locator('dd').innerText(), '0.98');
    const peers = drawer.getByRole('table', { name: 'So với nhóm đồng đẳng' });
    await peers.getByText('17', { exact: true }).waitFor();
    assert.equal(await peers.getByRole('columnheader').count(), 7);
    await drawer.evaluate(el => Promise.all(el.getAnimations().map(a => a.finished)));
    for (const width of [1600, 480]) {
      await page.setViewportSize({ width, height: 800 });
      const box = await drawer.boundingBox();
      assert.equal(box.x + box.width, width, 'khung sát cạnh phải');
      assert.equal(box.height, 800);
      const footer = await drawer.locator('.modal-f').boundingBox();
      assert.equal(footer.y + footer.height, box.height, 'thanh thao tác giữ ở đáy khung');
      assert.ok(await drawer.locator('.modal-b').evaluate(el => el.scrollWidth === el.clientWidth), 'chỉ bảng nhóm được cuộn ngang');
      const wrap = drawer.getByRole('region', { name: 'Số liệu nhóm đồng đẳng' });
      assert.equal(await wrap.evaluate(el => el.getBoundingClientRect().top - el.previousElementSibling.getBoundingClientRect().bottom),
        0, 'khi có số liệu, bảng nhóm đồng đẳng nối sát tiêu đề');
      assert.equal(await wrap.evaluate(el => el.scrollWidth > el.clientWidth), width === 480);
      await page.screenshot({ path: path.join(userDataDir, `eqa-result-detail-${width}.png`) });
    }
    await page.keyboard.press('Escape');
    await drawer.waitFor({ state: 'detached' });
    const quickFilter = roundResults.getByRole('group', { name: 'Lọc kết quả', exact: true });
    await quickFilter.getByRole('button', { name: /^Không chấp nhận/ }).click();
    await roundResults.getByText('Không có kết quả phù hợp bộ lọc', { exact: true }).waitFor();
    assert.ok(await quickFilter.evaluate(el => el.scrollWidth <= el.clientWidth
      && [...el.children].every(item => item.scrollWidth <= item.clientWidth)),
    'ở 480px, thanh lọc hiển thị đủ nút và nhãn Không chấp nhận');
    await quickFilter.getByRole('button', { name: /^Chấp nhận/ }).click();
    assert.equal(await roundResults.getByRole('button', { name: /^Cần xem/ }).count(), 0);
    assert.equal(await roundResults.locator('tr[data-eqa-attention="warn"]').count(), 1);
    assert.equal(await roundResults.locator('tr[data-eqa-result]').getByText('0.98', { exact: true }).count(), 1, 'bảng chính dùng z nhà cung cấp');
    const trigger = roundResults.getByRole('button', { name: 'Chi tiết', exact: true });
    await trigger.click();
    await drawer.getByRole('button', { name: 'Đóng hộp thoại' }).click();
    await drawer.waitFor({ state: 'detached' });
    assert.ok(await trigger.evaluate(el => el === document.activeElement), 'trả tiêu điểm về đúng nút mở khung');
    assert.deepEqual(errors, []);
    console.log('Ảnh lưu ý ở chuỗi xét nghiệm: ' + userDataDir);
  } finally { await app.close(); }
});
