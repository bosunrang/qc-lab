// Chạy trong hồ sơ tạm do taoTram tạo. Ghi kho và so sánh qua đúng API của từng phiên.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { openPage } from '../../../app/e2e/helpers.mjs';

const shift = (day, n) => new Date(Date.parse(day) + n * 86400000).toISOString().slice(0, 10);
const month = (day, n) => {
  const d = new Date(day);
  d.setUTCMonth(d.getUTCMonth() + n);
  return d.toISOString().slice(0, 10);
};

export async function kho({ main, stations, dir, call, from, to }) {
  const actors = await Promise.all(stations.map(p => call(p, 'currentUser')));
  const writers = stations.filter((_, i) => actors[i].role === 'technician');
  const viewer = stations.find((_, i) => actors[i].role === 'viewer');
  assert.ok(writers.length >= 2);
  const ktv = i => writers[i % writers.length];
  const ok = async (p, method, ...args) => {
    const r = await call(p, method, ...args);
    assert.ok(r?.ok, method + ' ' + JSON.stringify(r?.error));
    return r.data;
  };
  const reject = (r, pattern) => {
    assert.equal(r.ok, false);
    assert.match(r.error.message, pattern);
  };
  const stock = (p = main) => ok(p, 'getInventory');
  const start = await stock();
  assert.equal(start.lines.length, 0, 'Cần kho trống của hồ sơ thử nghiệm');
  let revision = start.revision;
  const command = draft => ({ requestId: randomUUID(), revision, expectedToday: start.today, draft });
  async function save(p, draft) {
    const result = await ok(p, p === main ? 'saveInventoryAdmin' : 'saveInventory', command(draft));
    revision++;
    return result;
  }
  const item = (name, sourceCode, category, unit) => save(main, { kind: 'item', id: '', name, sourceCode, category, unit,
    supplier: 'Nhà cung cấp mô phỏng', trackLot: true, trackExpiry: true, active: true, decimals: 0 });
  const reagent = await item('Glucose AU480-A', 'MP-GLU-R', 'Hoá chất', 'Hộp');
  const tips = { itemId: await item('Đầu côn 200 µL', 'MP-TIP', 'Vật tư tiêu hao', 'Cái'),
    lot: 'MP-TIP-001', expiry: shift(to, 180) };
  const lots = Array.from({ length: 12 }, (_, i) => ({ itemId: reagent, lot: 'GLU-R-' + month(from, i).slice(0, 7),
    expiry: shift(month(from, i), 180) }));
  const move = (kind, day, lot, boxes, pieces) => ({ kind, day, number: '', note: '',
    recipient: kind === 'out' ? 'Tổ Sinh hoá' : '', lines: [
      { ...lot, quantity: String(boxes) }, { ...tips, quantity: String(pieces) }] });
  const vouchers = new Set();
  let stale = 0, insufficient = 0;
  for (const [i, lot] of lots.entries()) {
    const day = month(from, i);
    const end = shift(month(from, i + 1), -1);
    const receipt = command(move('in', day, lot, 12, 1000));
    const posted = await Promise.all([0, 1].map(() => ok(ktv(i), 'saveInventory', receipt)));
    assert.equal(posted[0], posted[1]);
    vouchers.add(posted[0]);
    revision++;
    if (!i) {
      reject(await call(ktv(1), 'saveInventory', receipt), /Mã lệnh đã dùng/);
      reject(await call(ktv(0), 'saveInventory', { ...receipt, draft: move('in', day, lot, 15, 1000) }), /Mã lệnh đã dùng/);
      if (viewer) assert.equal((await call(viewer, 'saveInventory', command(receipt.draft))).error?.code, 'forbidden');
    }
    for (const [j, offset] of [1, 4, 8, 11, 15, 18, 21, 24].entries()) {
      vouchers.add(await save(ktv(i + j), move('out', shift(day, offset), lot, 1, 100)));
    }
    // Còn bốn hộp, các trạm cùng gửi yêu cầu lấy ba hộp từ một phiên bản kho.
    const requests = writers.map(() => command(move('out', end, lot, 3, 20)));
    const results = await Promise.all(writers.map((p, j) => call(p, 'saveInventory', requests[j])));
    assert.equal(results.filter(r => r.ok).length, 1);
    vouchers.add(results.find(r => r.ok).data);
    revision++;
    for (const r of results.filter(r => !r.ok)) {
      reject(r, /Kho vừa thay đổi/);
      stale++;
    }
    const loser = results.findIndex(r => !r.ok);
    reject(await call(ktv(loser), 'saveInventory', { ...requests[loser], revision }), /không đủ tồn/);
    insufficient++;
  }
  assert.equal(shift(month(from, 12), -1), to);
  const data = await stock();
  assert.equal(data.revision, revision);
  assert.equal(vouchers.size, 120);
  assert.equal(data.vouchers.length, 120);
  assert.deepEqual(new Set(data.vouchers.map(v => v.id)), vouchers);
  assert.equal(new Set(data.vouchers.map(v => v.number)).size, vouchers.size);
  assert.equal(data.lines.length, 240);
  const balances = {};
  const lotId = lot => data.lots.find(l => l.item_id === lot.itemId && l.lot === lot.lot).id;
  for (const lot of [...lots, tips]) {
    const lines = data.lines.filter(l => l.lot_id === lotId(lot));
    assert.equal(lines.filter(l => l.is_first_out).length, 1);
    balances[lot.lot] = lines.reduce((sum, l) => sum + l.delta, 0) / 1000;
    assert.equal(balances[lot.lot], lot === tips ? 2160 : 1);
  }
  const pages = await Promise.all(Array.from({ length: 5 }, (_, i) =>
    ok(ktv(i), 'getInventory', { from, to, kind: '', page: i + 1 })));
  pages.forEach((d, i) => assert.deepEqual(d.journal, { total: 240, active: 240, page: i + 1 }));
  const ids = lines => lines.map(l => l.id).sort();
  assert.deepEqual(ids(pages.flatMap(d => d.lines)), ids(data.lines));
  assert.deepEqual(ids(pages.flatMap(d => d.lines).filter(l => l.is_first_out)), ids(data.lines.filter(l => l.is_first_out)));
  // Ghi sử dụng lần xuất đầu cho từng lô và rà lại tồn trên các máy trạm sau kiểm kê.
  for (const [i, lot] of lots.entries()) {
    const line = data.lines.find(l => l.lot_id === lotId(lot) && l.is_first_out);
    const usage = { kind: 'usage', id: '', lineId: line.id, quantity: '1', opened: shift(month(from, i), 1),
      ended: shift(month(from, i), 3), operator: 'Kỹ thuật viên mô phỏng', result: 'Đã đối chiếu',
      evidence: 'AU480-A · GLU-LAN-1/2', note: '' };
    await save(ktv(i), usage);
    if (!i) reject(await call(ktv(1), 'saveInventory', command(usage)), /vượt số lượng/);
  }
  const count = await save(ktv(1), { kind: 'countDraft', id: '', day: to, rows: [
    { lotId: lotId(lots.at(-1)), quantity: '1', note: '' },
    { lotId: lotId(tips), quantity: '2159', note: 'Thiếu một đầu côn khi đối chiếu trên kệ' }] });
  await save(main, { kind: 'closeCount', id: count });
  reject(await call(ktv(0), 'saveInventory', command(move('out', to, lots.at(-1), 1, 1))), /chốt kiểm kê/);
  const final = await stock();
  assert.equal(final.revision, revision);
  assert.equal(final.usages.length, 12);
  assert.deepEqual(final.counts.find(c => c.id === count).rows.map(r => [r.book, r.actual]), [[1000, 1000], [2160000, 2159000]]);
  const tipBalance = final.lines.filter(l => l.lot_id === lotId(tips)).reduce((s, l) => s + l.delta, 0) / 1000;
  assert.equal(tipBalance, 2159);
  await Promise.all(stations.map(async p => {
    const other = await stock(p);
    assert.equal(other.revision, final.revision);
    assert.deepEqual(other.lines, final.lines);
    assert.deepEqual(other.counts, final.counts);
  }));
  const inventory = { writers: writers.length, receipts: 12, issues: 108, retrySameId: 12, stale, insufficient,
    pages: pages.length, movementLines: data.lines.length, usages: final.usages.length, lots: lots.length + 1,
    boxes: 12, tipsBeforeCount: balances[tips.lot], tipsAfterCount: tipBalance, countLocked: true,
    revision, stationsChecked: stations.length, viewerDenied: !!viewer };
  const comparison = await compare({ main, writers, viewer, ok, call, dir, lots, from });
  return { inventory, comparison };
}

async function compare({ main, writers, viewer, ok, call, dir, lots, from }) {
  const [page, other] = writers;
  const create = (p, name) => ok(p, 'createReagentComparison', { data: { name, unit: 'mmol/L' } });
  const version = r => ({ id: r.id, expectedVersion: r.edit_version });
  const meta = (p, r, data) => ok(p, 'saveReagentMetadata', { ...version(r), data });
  const rows = (p, r, rows) => ok(p, 'saveReagentRows', { ...version(r), rows });
  const read = async (p, id) => (await call(p, 'listReagentComparisons')).find(r => r.id === id);
  let stale = 0, staleCoverage = 0;
  const annual = [];
  for (const [i, lot] of lots.entries()) {
    const p = writers[i % writers.length];
    const date = month(from, i);
    const draft = await create(p, 'Glucose ' + date);
    const current = await meta(p, draft, { date, lotOld: lots[i - 1]?.lot ?? 'GLU-R-2025-11', lotNew: lot.lot,
      operator: 'KTV mô phỏng', sampleType: 'Huyết thanh mô phỏng', biasTarget: 3, alpha: 0.05 });
    const samples = writers.map((_, j) => Array.from({ length: 20 }, (_, k) => {
      const old = 210 + 60 * k;
      return [(old / 100).toFixed(2), ((old + j + (i % 4 === 3 ? 32 : 2)) / 100).toFixed(2)];
    }));
    const saved = await Promise.all(writers.map((w, j) =>
      call(w, 'saveReagentRows', { ...version(current), rows: samples[j] })));
    assert.equal(saved.filter(r => r.ok).length, 1);
    for (const r of saved.filter(r => !r.ok)) {
      assert.equal(r.error.code, 'stale');
      stale++;
    }
    const j = saved.findIndex(r => r.ok);
    const winner = saved[j].data;
    assert.deepEqual(winner.rows, samples[j]);
    assert.equal(winner.coverage_confirmed, 0);
    const rejected = await call(writers[(j + 1) % writers.length], 'saveReagentMetadata',
      { ...version(current), data: { coverageConfirmed: true } });
    assert.equal(rejected.error?.code, 'stale');
    staleCoverage++;
    if (viewer && !i) assert.equal((await call(viewer, 'saveReagentRows',
      { ...version(winner), rows: [['1', '2']] })).error?.code, 'forbidden');
    const confirmed = await meta(writers[j], winner, { coverageConfirmed: true });
    // Đối chiếu Bias độc lập, cộng theo đơn vị 0,01 mmol/L.
    const total = c => samples[j].reduce((sum, pair) => sum + Math.round(Number(pair[c]) * 100), 0);
    const bias = Math.abs(total(1) - total(0)) * 100 / total(0);
    assert.equal(confirmed.result.N, 20);
    assert.ok(Math.abs(confirmed.result.bias - bias) < 1e-10);
    assert.equal(confirmed.result.passScreen, bias < 3);
    assert.equal(confirmed.coverage_confirmed, 1);
    annual.push(confirmed);
  }
  const persisted = await call(main, 'listReagentComparisons');
  for (const r of annual) assert.equal(persisted.find(item => item.id === r.id).edit_version, r.edit_version);
  const temp = await rows(other, await create(other, 'Thử xoá dòng cuối'), [['5.36', '5.42']]);
  await openPage(page, 'So sánh hoá chất');
  const select = page.locator('#rcSel');
  const first = page.getByLabel('Mẫu 1 – lô cũ', { exact: true });
  const coverage = page.locator('.rc-coverage-check input');
  const id = annual[0].id;
  await select.selectOption(id);
  await first.fill('7');
  assert.ok(await coverage.isDisabled());
  const concurrent = await read(other, id);
  concurrent.rows[1][1] = '25';
  await rows(other, concurrent, concurrent.rows);
  await first.blur();
  const discard = page.getByRole('button', { name: 'Bỏ nháp và tải lại' });
  await discard.waitFor();
  assert.equal(await first.inputValue(), '7');
  assert.ok(await coverage.isDisabled());
  assert.ok(await page.locator('.rc-report-btn').isDisabled());
  assert.equal((await read(main, id)).coverage_confirmed, 0);
  await page.screenshot({ path: path.join(dir, 'so-sanh-xung-dot-lan.png'), animations: 'disabled' });
  await discard.click();
  await page.getByRole('button', { name: 'Xác nhận', exact: true }).click();
  await discard.waitFor({ state: 'hidden' });
  assert.equal(await first.inputValue(), annual[0].rows[0][0]);
  assert.equal(await page.getByLabel('Mẫu 2 – lô mới', { exact: true }).inputValue(), '25');
  await select.selectOption(temp.id);
  await page.getByRole('button', { name: 'Xoá dòng mẫu 1', exact: true }).click();
  await page.locator('.rc-coverage-check input:enabled').waitFor();
  assert.deepEqual((await read(other, temp.id)).rows, [['', '']]);
  assert.equal(await page.getByRole('button', { name: 'Thử lưu lại' }).count(), 0);
  await openPage(page, 'Báo cáo & Biểu mẫu');
  return { comparisons: annual.length, pairs: annual.reduce((sum, r) => sum + r.result.N, 0),
    passedBeforeEdit: annual.filter(r => r.result.passScreen).length, stale, staleCoverage,
    uiConflictReloaded: true, coverageReset: true, lastRowCleared: true, viewerDenied: !!viewer };
}
