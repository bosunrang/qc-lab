import assert from 'node:assert/strict';
import test from 'node:test';
import path from 'node:path';
import { bootstrapAndLogin, launchApp, openPage, resizeAndWaitForLayout, todayIn } from './helpers.mjs';
import { checkColors } from './ui-roles.mjs';

test('NCE: hai danh sách giữ riêng bộ lọc, trang và số đếm khi mở hồ sơ', { timeout: 90_000 }, async t => {
  const { app, page, errors, userDataDir } = await launchApp();
  t.after(() => app.close());
  await bootstrapAndLogin(page);
  const today = await todayIn(page);
  const original = await page.evaluate(async date => {
    const api = window.qcApi;
    const user = await api.currentUser();
    const result = await api.createNce({ data: {
      source: 'instrument', description: 'Nhiệt độ tủ bảo quản vượt giới hạn', correction: 'Đã kiểm tra thiết bị',
      holdResults: false, detectedAt: date, ownerUserId: user.id,
    } });
    if (!result.ok) throw new Error(result.error.message);
    return result.data.record;
  }, today);
  // Thêm các dòng minh hoạ vào kết quả đọc trong phiên Electron riêng.
  await app.evaluate(({ ipcMain }, record) => {
    const tests = ['Glucose (GLU)', 'Triglycerides (TG)', 'Cholesterol toàn phần (TC)', 'Sodium (Na)',
      'Alanine aminotransferase (ALT)', 'Aspartate aminotransferase (AST)', 'Urea'];
    const records = tests.map((test_name, i) => ({
      ...record, test_name, source: i === 2 ? 'eqa' : 'iqc', nce_id: 'NCE-202612' + (20 - i) + '-01',
      id: 'record-' + i, created_at: '2026-12-' + (20 - i), status: i === 1 ? 'pending_approval' : 'open',
      next_step: i === 1 ? 'approve' : 'release', overdue_days: i === 3 ? 2 : 0, overdue_actions: i === 2 ? 1 : 0,
      eqa_snapshot_json: i === 2 ? JSON.stringify({ result: { instrument_name: 'AU480' },
        round: { round: 'Đợt 11', year: 2026, program_name: 'Ngoại kiểm hoá sinh' } }) : '',
    }));
    ipcMain._invokeHandlers.set('nce:list', () => [record, ...records]);
    const pending = tests.map((test_name, i) => ({
      test_name, test_id: 'test-' + i, date: '2026-12-' + (21 - i), run_id: '2026-12-' + (21 - i) + '-DEMO-1',
      record: null, attach_to: i === 0 ? { id: records[0].id, nce_id: records[0].nce_id } : null,
      rejected_levels: (i === 0 ? [1, 2] : [2]).map(level => ({ level, point_id: i + '-' + level, rules: ['1-3s'] })),
    }));
    const tracked = { ...pending[0], date: '2026-12-20', run_id: '2026-12-20-DEMO-1',
      record: pending[0].attach_to, attach_to: null, rejected_levels: [{ level: 1, point_id: 'tracked', rules: ['1-3s'] }] };
    ipcMain._invokeHandlers.set('nce:listQueue', () => [...pending, tracked]);
  }, original);
  await openPage(page, 'Khắc phục sự cố');
  const records = page.getByRole('button', { name: /Hồ sơ NCE 8/ });
  const queue = page.getByRole('button', { name: /Lần chạy QC 7 chưa lập/ });
  const status = page.getByLabel('Lọc theo trạng thái hồ sơ');
  const assay = page.getByLabel('Lọc lần chạy theo xét nghiệm');
  const list = page.locator('.nce-record-table');
  const rows = list.locator('tbody tr');
  const footer = page.locator('.nce-overview .table-pagination');
  async function checkFooter() {
    const layout = await footer.evaluate(el => {
      const main = el.closest('main');
      const bottom = main.getBoundingClientRect().bottom - parseFloat(getComputedStyle(main).paddingBottom);
      return { gap: bottom - el.getBoundingClientRect().bottom, overflow: main.scrollHeight - main.clientHeight };
    });
    assert.ok(Math.abs(layout.gap) <= 2, 'Phân trang sát đáy khung, lệch ' + layout.gap + 'px');
    assert.ok(layout.overflow <= 1, 'Trang không cuộn theo bảng');
  }
  async function checkFirstColumn(control, expectedItems) {
    const { x } = await control.boundingBox();
    const starts = await page.locator('.nce-record-table th:first-child, .nce-record-table td:first-child > *, .table-pagination [role="status"]').evaluateAll(elements =>
      elements.map(el => {
        const text = document.createRange();
        text.selectNodeContents(el);
        // Một dòng có thể gồm nhiều đoạn chữ do React ghép lại.
        const lines = new Map();
        for (const { top, left } of text.getClientRects()) {
          lines.set(top, Math.min(lines.get(top) ?? Infinity, left));
        }
        return [...lines.values()];
      }));
    assert.equal(starts.length, expectedItems + 2);
    assert.ok(starts.every(lines => lines.length && lines.every(left => Math.abs(left - x) < 1)),
      'Tiêu đề, từng dòng cột đầu và số đếm thẳng mép trái ô lọc');
  }
  const next = page.getByRole('button', { name: 'Trang sau', exact: true });
  await records.waitFor();
  const urgent = { color: '--danger-text', 'background-color': '--danger-surface' };
  const selected = { color: '--on-accent', 'background-color': '--accent' };
  await checkColors(page, '.nce-tabs .nce-urgent', urgent);
  await checkColors(page, '.nce-filters .nce-urgent', urgent);
  for (const tab of [records, queue]) {
    await page.mouse.move(0, 0);
    const background = await tab.evaluate(el => getComputedStyle(el).backgroundColor);
    await tab.hover();
    assert.equal(await tab.evaluate(el => getComputedStyle(el).backgroundColor), background,
      'Rê chuột giữ nguyên nền của cả thẻ đang chọn và thẻ còn lại');
  }
  console.log('Ảnh danh sách NCE:', userDataDir);
  assert.equal(await page.getByLabel('Tìm hồ sơ NCE').getAttribute('placeholder'), 'Tìm mã hồ sơ, xét nghiệm…');
  for (const [width, collapsed] of [[1050, false], [1366, false], [1366, true], [1647, false], [1920, true], [1920, false]]) {
    const toggle = page.getByRole('button', { name: collapsed ? 'Thu gọn thanh điều hướng' : 'Mở thanh điều hướng', exact: true });
    if (await toggle.count()) await toggle.click();
    await resizeAndWaitForLayout(page, width, 900);
    for (const [tab, label, size] of [[records, 'records', 5], [queue, 'queue', 6]]) {
      await tab.click();
      assert.equal(await rows.count(), size);
      await checkFooter();
      assert.equal((await page.locator('.nce-workbar').boundingBox()).height, 53);
      if (tab === records) {
        const search = await page.locator('.nce-record-tools').boundingBox();
        const filters = await page.locator('.nce-filters').boundingBox();
        const bar = await page.locator('.nce-list-tools').evaluate(el => {
          const style = getComputedStyle(el);
          return {
            right: el.getBoundingClientRect().right - parseFloat(style.paddingRight),
            gap: parseFloat(style.rowGap), groupGap: parseFloat(style.columnGap),
          };
        });
        const input = await page.getByLabel('Tìm hồ sơ NCE').boundingBox();
        const select = await page.getByLabel('Lọc hồ sơ theo nguồn').boundingBox();
        assert.ok(input.width >= 260 && input.width <= 350 && select.width < 200);
        assert.equal(input.y, select.y);
        await checkFirstColumn(page.getByLabel('Tìm hồ sơ NCE'), size * 3);
        assert.ok(Math.abs(select.x - input.x - input.width - bar.gap) < 1);
        if (filters.y >= search.y + search.height) {
          assert.ok(Math.abs(filters.x - search.x) < 1, 'Bộ lọc xuống hàng thẳng với ô tìm kiếm');
        } else {
          assert.ok(Math.abs(filters.x + filters.width - bar.right) < 1, 'Bộ lọc cùng hàng sát lề phải');
        }
        if (width > 1366 || (width === 1366 && collapsed)) {
          assert.ok(Math.abs(search.y + search.height / 2 - filters.y - filters.height / 2) < 1, 'Hai nhóm căn giữa cùng hàng');
          assert.ok(filters.x >= search.x + search.width + bar.groupGap - 1);
        } else {
          assert.equal(filters.y - search.y - search.height, bar.gap, 'Hẹp thì xuống hàng theo khoảng cách thanh công cụ');
        }
      } else {
        assert.equal((await page.locator('.nce-queue-tools').boundingBox()).height, 53);
        // Dòng đầu có thêm gợi ý gắn hồ sơ.
        await checkFirstColumn(assay, size + 1);
        await checkColors(page, '.nce-tabs .nce-urgent', selected);
      }
      assert.ok(await list.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
      await page.screenshot({ path: path.join(userDataDir, label + '-' + width + (collapsed ? '-collapsed' : '') + '.png') });
    }
    const testBox = await assay.boundingBox();
    const statusBox = await status.boundingBox();
    const gap = await page.locator('.nce-queue-tools').evaluate(el => parseFloat(getComputedStyle(el).columnGap));
    assert.ok(Math.abs(statusBox.x - testBox.x - testBox.width - gap) < 1, 'Hai bộ lọc cách nhau đúng khoảng cách thanh công cụ');
    assert.equal(statusBox.y, testBox.y);
    assert.equal(statusBox.height, testBox.height);
  }
  assert.equal(await status.inputValue(), 'untracked');
  assert.deepEqual(await status.locator('option').allTextContents(), ['Chưa có hồ sơ (7)', 'Đã có hồ sơ (1)', 'Tất cả lần chạy (8)']);
  assert.equal(await rows.first().locator('.tag').count(), 2, 'Hai mức vi phạm cùng lần chạy nằm trên một dòng');
  await resizeAndWaitForLayout(page, 1050, 540);
  for (const tab of [records, queue]) {
    await tab.click();
    const scroll = await list.evaluate(el => {
      el.scrollTop = el.scrollHeight;
      return { top: el.scrollTop, offset: el.querySelector('th').getBoundingClientRect().top - el.getBoundingClientRect().top };
    });
    assert.ok(scroll.top > 0, 'Danh sách cuộn riêng khi cửa sổ thấp');
    assert.ok(Math.abs(scroll.offset) < 1, 'Tiêu đề cột luôn nằm trên cùng');
    await checkFooter();
    if (tab === records) {
      await next.click();
      assert.equal(await list.evaluate(el => el.scrollTop), 0, 'Đổi trang về đầu danh sách hồ sơ');
      await page.getByRole('button', { name: 'Trang trước', exact: true }).click();
    } else {
      await status.selectOption('all');
      assert.equal(await list.evaluate(el => el.scrollTop), 0, 'Đổi bộ lọc về đầu danh sách lần chạy');
      await status.selectOption('untracked');
    }
  }
  await next.click();
  assert.equal(await rows.count(), 1);
  await checkFooter();
  await resizeAndWaitForLayout(page, 1366, 768);
  await records.click();
  await page.getByRole('button', { name: /Quá hạn.*2/ }).click();
  await checkColors(page, '.nce-filters .nce-urgent', selected);
  assert.equal(await rows.count(), 2);
  await page.getByLabel('Lọc hồ sơ theo nguồn').selectOption('eqa');
  await page.getByRole('searchbox').fill('dot   11/2026');
  assert.equal(await rows.count(), 1, 'Tìm đợt không phụ thuộc dấu và khoảng cách quanh dấu /');
  await page.getByRole('searchbox').fill('hoa sinh');
  assert.equal(await rows.count(), 1);
  assert.match(await rows.innerText(), /1 hành động quá hạn/);
  assert.match(await rows.innerText(), /Đợt 11 \/ 2026/);
  await queue.click();
  assert.equal(await rows.count(), 1);
  await status.selectOption('tracked');
  assert.equal(await queue.getAttribute('aria-pressed'), 'true', 'Bộ đếm chưa lập độc lập với bộ lọc đã có hồ sơ');
  assert.equal(await rows.count(), 1);
  assert.equal(await rows.getByRole('button', { name: 'Mở hồ sơ' }).count(), 1);
  await checkFirstColumn(assay, 2);
  await assay.selectOption('test-1');
  assert.equal(await rows.count(), 0);
  await checkFooter();
  assert.equal(await footer.getByRole('status').innerText(), '0–0 / 0 lần chạy');
  assert.equal(await footer.getByRole('button', { disabled: true }).count(), 2);
  assert.equal(await status.inputValue(), 'tracked');
  await page.getByRole('button', { name: 'Xem mọi trạng thái' }).click();
  assert.equal(await assay.inputValue(), 'test-1');
  assert.equal(await status.inputValue(), 'all');
  assert.equal(await rows.count(), 1);
  await status.selectOption('tracked');
  await assay.selectOption('test-0');
  assert.deepEqual(await status.locator('option').allTextContents(), ['Chưa có hồ sơ (1)', 'Đã có hồ sơ (1)', 'Tất cả lần chạy (2)']);
  await status.selectOption('all');
  await checkFirstColumn(assay, 4);
  assert.equal(await queue.getAttribute('aria-pressed'), 'true', 'Bộ đếm chưa lập vẫn tính mọi xét nghiệm');
  assert.equal(await rows.count(), 2);
  await records.click();
  assert.equal(await page.getByRole('searchbox').inputValue(), 'hoa sinh');
  await page.getByRole('searchbox').clear();
  await page.getByLabel('Lọc hồ sơ theo nguồn').selectOption('instrument');
  await page.getByRole('button', { name: /Của tôi/ }).click();
  await rows.getByRole('button', { name: 'Mở hồ sơ' }).click();
  await page.getByRole('button', { name: 'Về danh sách', exact: true }).click();
  assert.equal(await page.getByLabel('Lọc hồ sơ theo nguồn').inputValue(), 'instrument');
  assert.equal(await page.getByRole('button', { name: /Của tôi/ }).getAttribute('aria-pressed'), 'true');
  await queue.click();
  assert.equal(await assay.inputValue(), 'test-0');
  assert.equal(await status.inputValue(), 'all');
  assert.deepEqual(errors, []);
});
