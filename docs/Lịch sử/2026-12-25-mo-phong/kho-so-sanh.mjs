import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { openPage } from '../../../app/e2e/helpers.mjs';

const button = (root, name) => root.getByRole('button', { name, exact: true });
const shift = (day, days) => new Date(Date.parse(day) + days * 86400000).toISOString().slice(0, 10);

// Tính độc lập theo số nguyên đơn vị 0,01 mmol/L. Hai dãy có cùng cỡ mẫu.
function expected(pairs) {
  const total = i => pairs.reduce((s, p) => s + Math.round(Number(p[i]) * 100), 0);
  const oldTotal = total(0), newTotal = total(1);
  const expectedBias = 100 * Math.abs(newTotal - oldTotal) / oldTotal;
  return { oldTotal: oldTotal / 100, newTotal: newTotal / 100, expectedBias };
}

function compare(row, pairs, coverage, threshold) {
  const { result } = row;
  const { oldTotal, newTotal, expectedBias } = expected(pairs);
  const pass = expectedBias < threshold && coverage && pairs.length >= 20;
  assert.equal(result.N, pairs.length);
  assert.equal(result.biasT, threshold);
  assert.ok(Math.abs(result.bias - expectedBias) < 1e-10);
  assert.equal(result.passBias, expectedBias < threshold);
  assert.equal(row.coverage_confirmed, Number(coverage));
  assert.equal(result.passScreen, pass);
  assert.equal(result.level, expectedBias >= threshold ? 'no' : pass ? 'ok' : 'mid');
  return { n: result.N, oldTotal, newTotal, expectedBias,
    observedBias: result.bias, threshold, coverage, level: result.level, pass };
}

// Các lô ở đây là lô thuốc thử, độc lập với hai lô nội kiểm của Glucose.
export async function stockFlow({ page, dir, lab }) {
  const { today, date, ym, glucose, tech } = lab;
  const checks = [], refusals = {}, findings = [];
  const call = (method, ...args) => page.evaluate(([name, args]) => window.qcApi[name](...args), [method, args]);
  const ok = async (method, ...args) => {
    const result = await call(method, ...args);
    assert.ok(result.ok, method + ' · ' + JSON.stringify(result.error));
    return result.data;
  };
  const shot = async filename => {
    await page.locator('.toast').first().waitFor({ state: 'hidden' });
    await page.screenshot({ path: path.join(dir, filename), animations: 'disabled' });
  };
  const inventory = () => ok('getInventory');
  const command = async draft => ({ requestId: randomUUID(), revision: (await inventory()).revision, expectedToday: today, draft });
  const save = async draft => ok('saveInventoryAdmin', await command(draft));
  async function reject(name, draft, pattern, overrides = {}) {
    const before = await inventory();
    const result = await call('saveInventoryAdmin', { ...await command(draft), ...overrides });
    assert.equal(result.ok, false, name);
    assert.match(result.error.message, pattern);
    assert.deepEqual(await inventory(), before, name);
    refusals[name] = result.error;
  }
  assert.equal((await inventory()).today, today);
  const item = (name, sourceCode, category, unit) => save({ kind: 'item', id: '', name, sourceCode, category,
    unit, supplier: 'Nhà cung cấp mô phỏng', trackLot: true, trackExpiry: true, active: true, decimals: 0 });
  const reagent = await item(glucose.name + ' · thuốc thử ' + glucose.instrumentName, 'GLU-R', 'Hoá chất', 'Hộp');
  const tips = await item('Đầu côn 200 µL', 'TIP-200', 'Vật tư tiêu hao', 'Cái');
  const oldLot = { itemId: reagent, lot: 'GLU-R-1026', expiry: shift(today, -1) };
  const newLot = { itemId: reagent, lot: 'GLU-R-1126', expiry: shift(today, 30) };
  const tipLot = { itemId: tips, lot: '001126', expiry: shift(today, 31) };
  const lots = [oldLot, newLot, tipLot];
  const move = (kind, day, lot, qty, note = '') => ({ kind, day, number: '', note,
    recipient: kind === 'out' ? 'Tổ Sinh hoá' : '', lines: [{ ...lot, quantity: String(qty) }] });
  const receipt = await command(move('in', ym + '-02', oldLot, 12));
  const receiptId = await ok('saveInventory', receipt);
  assert.equal(await ok('saveInventory', receipt), receiptId);
  assert.equal((await inventory()).revision, receipt.revision + 1);
  await save(move('in', ym + '-02', tipLot, 1000));
  await save(move('in', ym + '-12', newLot, 10));
  await reject('stale', move('out', date, oldLot, 1), /Kho vừa thay đổi/, { revision: receipt.revision });
  await reject('midnight', move('out', date, oldLot, 1), /sang ngày mới/, { expectedToday: shift(today, -1) });
  const first = await save(move('out', ym + '-03', oldLot, 4));
  const second = await save(move('out', date, newLot, 1, 'Đối chiếu hai lô Glucose'));
  await save(move('out', date, tipLot, 200));
  await reject('negativeLater', move('out', ym + '-02', oldLot, 9), /không đủ tồn/);
  await reject('expired', move('out', today, oldLot, 1), /hết hạn/);
  checks.push('Nhập 2 lô Glucose và 1 lô đầu côn. Gửi lại cùng mã chỉ ghi 1 phiếu. Từ chối phiên cũ, đổi ngày, xuất quá hạn và ghi lùi gây âm tồn.');

  const issued = await inventory();
  const lotId = lot => issued.lots.find(l => l.item_id === lot.itemId && l.lot === lot.lot).id;
  const lineId = voucherId => issued.lines.find(l => l.voucher_id === voucherId).id;
  const usage = (voucherId, opened, quantity) => ({ kind: 'usage', id: '', lineId: lineId(voucherId),
    quantity: String(quantity), opened, ended: date, operator: tech.name, result: 'Đã đối chiếu',
    evidence: [glucose.instrumentName, glucose.lot1, glucose.lot2].join(' · '), note: 'Mẫu mô phỏng' });
  await save(usage(first, ym + '-03', 4));
  await save(usage(second, date, 1));
  await reject('openedTwice', usage(second, date, 1), /vượt số lượng/);
  await reject('deleteUsed', { kind: 'deleteMovement', voucherId: second, lineId: lineId(second) }, /sổ sử dụng/);
  const usages = (await inventory()).usages.filter(u => [lineId(first), lineId(second)].includes(u.line_id));
  assert.deepEqual(usages.map(u => u.amount).sort(), [1000, 4000]);
  checks.push('Ghi sổ sử dụng qua IPC cho hai lô. Không thể mở quá số đã xuất hoặc xoá phiếu đã ghi sổ.');

  const countDay = ym + '-30';
  const draft = { kind: 'countDraft', day: countDay, id: '', rows: [
    { lotId: lotId(oldLot), quantity: '7', note: 'Thiếu một hộp trên kệ khi đối chiếu cuối tháng' },
    { lotId: lotId(newLot), quantity: '9', note: '' },
  ] };
  draft.id = await save(draft);
  const readCount = async () => (await inventory()).counts.find(c => c.id === draft.id);
  assert.deepEqual((await readCount()).rows.map(r => [r.book, r.actual]), [[8000, 7000], [9000, 9000]]);
  await openPage(page, 'Kho vật tư & hoá chất');
  const tabs = page.getByRole('navigation', { name: 'Quản lý kho' });
  await button(tabs, 'Kiểm kê').click();
  await button(page, 'Xem nháp').click();
  await button(page.locator('.stock-count'), 'Chốt kiểm kê').click();
  await button(page, 'Xác nhận chốt').click();
  await page.locator('.stock-counts').getByText('Đã chốt', { exact: true }).waitFor();
  const count = await readCount();
  assert.ok(count.voucher_id);
  await reject('lockedChanged', move('out', countDay, oldLot, 1), /chốt kiểm kê/);
  await reject('lockedEqual', move('in', shift(countDay, -1), newLot, 1), /chốt kiểm kê/);
  await save(move('out', countDay, tipLot, 20));
  await save(move('out', shift(countDay, 1), newLot, 3));
  checks.push('Chốt kiểm kê từ giao diện, điều chỉnh 8 xuống 7 hộp. Cả lô lệch và lô khớp đều bị khoá. Lô ngoài phiếu và ngày sau chốt vẫn ghi được.');

  await button(tabs, 'Tổng quan').click();
  const attention = page.getByRole('table', { name: 'Mặt hàng cần chú ý' });
  const alert = lot => attention.locator('tbody tr').filter({ hasText: lot.lot }).locator('.tag');
  assert.equal(await alert(oldLot).innerText(), 'Đã hết hạn');
  assert.equal(await alert(newLot).innerText(), 'Còn 30 ngày');
  assert.equal(await alert(tipLot).count(), 0);
  await shot('kho-han-dung.png');
  await save(move('dispose', today, oldLot, 7, 'Huỷ các hộp quá hạn còn trên kệ'));
  await alert(oldLot).waitFor({ state: 'detached' });
  await button(tabs, 'Tồn kho').click();
  await page.getByLabel('Tình trạng tồn kho').selectOption('all');
  const final = await inventory();
  const byId = new Map(final.vouchers.map(v => [v.id, v]));
  const balances = [];
  for (const [i, lot] of lots.entries()) {
    const lines = final.lines.filter(l => l.lot_id === lotId(lot));
    const sum = kind => lines.filter(l => byId.get(l.voucher_id).kind === kind).reduce((s, l) => s + l.delta, 0) / 1000;
    const incoming = sum('in'), outgoing = Math.abs(sum('out')), disposed = Math.abs(sum('dispose')), adjustment = sum('count');
    const end = incoming - outgoing - disposed + adjustment;
    assert.deepEqual([incoming, outgoing, disposed, adjustment, end],
      [[12, 4, 7, -1, 0], [10, 4, 0, 0, 6], [1000, 220, 0, 0, 780]][i]);
    const row = page.locator('.stock-lots tbody tr').filter({ hasText: lot.lot });
    await row.waitFor();
    const cells = (await row.locator('td').allTextContents()).slice(5, 11);
    assert.deepEqual(cells, [0, incoming, outgoing, disposed, adjustment, end].map(n => n.toLocaleString('vi-VN')));
    balances.push({ lot: lot.lot, expiry: lot.expiry, unit: i === 2 ? 'Cái' : 'Hộp', incoming, outgoing, disposed, adjustment, end });
  }
  await shot('kho-ton-theo-lo.png');
  checks.push('Cảnh báo đúng lô quá hạn và lô còn 30 ngày, loại lô còn 31 ngày. Xuất huỷ hết lô cũ, đối chiếu từng cột và số dư của ba lô.');

  const create = name => ok('createReagentComparison', { data: { name, unit: glucose.unit } });
  const version = r => ({ id: r.id, expectedVersion: r.edit_version });
  const rows = (r, data) => ok('saveReagentRows', { ...version(r), rows: data });
  const meta = (r, data) => ok('saveReagentMetadata', { ...version(r), data });
  const read = async id => (await call('listReagentComparisons')).find(r => r.id === id);
  const select = id => page.locator('#rcSel').selectOption(id);
  const cover = page.locator('.rc-coverage-check input');
  const verdict = level => page.locator('.rc-verdict.' + level).waitFor();
  const cell = (n, lot) => page.getByLabel('Mẫu ' + n + ' – lô ' + lot, { exact: true });
  const fields = { date, lotOld: oldLot.lot, lotNew: newLot.lot, operator: tech.name,
    sampleType: 'Huyết thanh mô phỏng', biasTarget: 3, alpha: 0.05 };
  const input = [245, 301, 357, 383, 429, 462, 495, 512, 551, 589, 600, 634,
    671, 695, 703, 755, 824, 900, 1050, 1145, 1275, 1420, 1677, 2150];
  const pairs = input.map((x, i) => [(x / 100).toFixed(2), ((x + [3, -2, 6, 5, -1, 4][i % 6]) / 100).toFixed(2)]);
  let r = await meta(await create(glucose.name), fields);
  r = await rows(r, pairs);
  const before = compare(r, pairs, false, 3);
  await openPage(page, 'So sánh hoá chất');
  await select(r.id);
  await verdict('mid');
  await cover.click();
  await verdict('ok');
  const confirmed = compare(await read(r.id), pairs, true, 3);
  pairs[0][1] = '2.50';
  await cell(1, 'mới').fill(pairs[0][1]);
  await cell(1, 'mới').blur();
  await verdict('mid');
  const edited = compare(await read(r.id), pairs, false, 3);
  assert.equal(await cover.isChecked(), false);
  await cover.click();
  await verdict('ok');
  const current = await read(r.id);
  const reconfirmed = compare(current, pairs, true, 3);
  assert.deepEqual([current.lot_old, current.lot_new], [oldLot.lot, newLot.lot]);
  assert.equal(await page.locator('.rc-charts .rc-chart-box').count(), 2);
  await page.locator('.rc-crit-panel').scrollIntoViewIfNeeded();
  await shot('so-sanh-ket-luan.png');
  checks.push('Dùng cùng hai mã lô Glucose cho 24 cặp. Bias khớp phép tính độc lập. Sửa một ô gỡ xác nhận, xác nhận lại mới đạt sàng lọc.');

  // Phép riêng để thử ngưỡng, hai lượt sửa chồng nhau và thao tác xoá dòng cuối.
  const temp = await meta(await create('Glucose · thử xung đột'), fields);
  try {
    const boundary = Array.from({ length: 20 }, (_, i) => [String(i + 2), ((i + 2) * 103 / 100).toFixed(2)]);
    let test = await rows(temp, boundary);
    const equal = compare(test, boundary, false, 3);
    assert.equal(equal.level, 'no');
    const concurrent = Array.from({ length: 20 }, (_, i) => [(2 + i / 4).toFixed(2), (2.02 + i / 4).toFixed(2)]);
    test = await rows(test, concurrent);
    await select(test.id);
    await verdict('mid');
    await cell(1, 'cũ').fill('7');
    concurrent[12][1] = '5.09';
    test = await rows(test, concurrent);
    await cell(1, 'cũ').blur();
    const discard = button(page, 'Bỏ nháp và tải lại');
    await discard.waitFor();
    const visible = await page.locator('.rc-pair-row').evaluateAll(rows =>
      rows.map(row => Array.from(row.querySelectorAll('input'), input => input.value)));
    const displayed = [visible[0][0], visible[12][1]];
    assert.deepEqual(displayed, ['7', '5.02']);
    assert.equal(await page.locator('.rc-report-btn').isDisabled(), true);
    assert.ok(await cover.isDisabled());
    await page.locator('.rc-coverage-check span').click({ force: true });
    test = await read(test.id);
    assert.deepEqual([test.rows[0][0], test.rows[12][1]], ['2.00', '5.09']);
    assert.ok(expected(visible).expectedBias > fields.biasTarget && test.result.bias < fields.biasTarget);
    assert.equal(test.coverage_confirmed, 0);
    assert.equal(test.result.passScreen, false);
    await shot('so-sanh-chan-xung-dot.png');
    await discard.click();
    await button(page, 'Xác nhận').click();
    await discard.waitFor({ state: 'detached' });
    assert.deepEqual([await cell(1, 'cũ').inputValue(), await cell(13, 'mới').inputValue()], ['2.00', '5.09']);
    assert.equal(await cover.isChecked(), false);
    await cover.click();
    await verdict('ok');
    assert.equal((await read(test.id)).coverage_confirmed, 1);
    await page.locator('.rc-crit-panel').scrollIntoViewIfNeeded();
    await shot('so-sanh-xac-nhan-sau-tai-lai.png');
    await cover.click();
    await verdict('mid');
    checks.push('Bias đúng bằng ngưỡng 3% không đạt. Xung đột chặn cả xác nhận và in. Sau khi bỏ nháp và đối chiếu bản mới, xác nhận lại thành công.');

    test = await rows(await read(temp.id), [['5.36', '5.42']]);
    await page.waitForFunction(() => document.querySelectorAll('.rc-pair-row').length === 1);
    const remove = button(page, 'Xoá dòng mẫu 1');
    await remove.click();
    await page.locator('.rc-coverage-check input:enabled').waitFor();
    assert.deepEqual((await read(temp.id)).rows, [['', '']]);
    assert.equal(await page.locator('.rc-pair-row').count(), 1);
    assert.deepEqual([await cell(1, 'cũ').inputValue(), await cell(1, 'mới').inputValue()], ['', '']);
    assert.equal(await button(page, 'Thử lưu lại').count(), 0);
    await shot('so-sanh-da-xoa-dong-cuoi.png');
    checks.push('Xoá mẫu cuối cùng để lại một dòng trống trên màn hình và trong SQLite, không báo lỗi lưu.');
  } finally {
    await select(current.id);
    await ok('removeReagentComparison', version(await read(temp.id)));
  }
  return { checks, findings, refusals, balances, countDay, countNumber: byId.get(count.voucher_id).number,
    usageAmounts: usages.map(u => u.amount / 1000), vouchers: final.vouchers.map(v => ({ day: v.day, number: v.number, kind: v.kind })),
    comparison: { id: current.id, old: current.lot_old, new: current.lot_new, before, confirmed, edited, reconfirmed } };
}
