import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const req = createRequire(import.meta.url);
const stats = req('../../app-dist/main/domain/reagent-stats.js');
const { openDatabase } = req('../../app-dist/main/db/open-database.js');
const { createReagentHandlers } = req('../../app-dist/main/ipc/reagent-handlers.js');
const pairs = (fn, n = 20) => Array.from({ length: n }, (_, i) => fn(i + 1));
const run = (rows, alpha = 0.05) => stats.calculateReagentComparison({ rows, test: { biasTarget: 6, coverageConfirmed: true, alpha } });

test('SS01 · Hiệu số đúng ngưỡng không đạt, đảo thứ tự không đổi kết luận', () => {
  const boundary = pairs(i => [String(i), (1.06 * i).toFixed(2)]);
  boundary[0] = ['1.0000000000000100', '1.0600000000000106'];
  assert.equal(run(boundary).passScreen, false);
  assert.equal(run(boundary.reverse()).passScreen, false);
  for (const ratio of [1.0599, 1.06, 1.0601]) {
    const data = pairs(i => [i + 1, ((i + 1) * ratio).toFixed(4)]);
    for (const list of [data, [...data].reverse()]) {
      const result = run(list);
      assert.equal(result.passScreen, ratio < 1.06);
      if (ratio === 1.06) assert.equal(result.bias, 6);
    }
  }
});

test('SS01 · Đối chiếu 1.008 tổ hợp ngưỡng, thang đo, dấu chênh lệch và thứ tự', () => {
  for (const scale of [1, 10, 100, 1000, 10000, 1e6, 1e8]) {
    for (const target of [1, 2.5, 3, 4.5, 6, 7.5, 12, 25]) {
      for (const sign of [1, -1]) for (const delta of [-1, 0, 1]) {
        // Dựng số nguyên trước khi đổi thang. Chỉ thay cặp đầu một đơn vị
        // cuối để biết chính xác phía của ngưỡng mà không dùng lại hàm tính Bias.
        const rows = pairs(i => [(i + 1) / scale,
          ((i + 1) * (1000 + sign * target * 10) + (i === 1 ? delta : 0)) / (1000 * scale)]);
        for (const data of [rows, [...rows].reverse(), rows.slice(12).concat(rows.slice(0, 12))]) {
          const result = stats.calculateReagentComparison({ rows: data, test: { biasTarget: target, coverageConfirmed: true } });
          assert.equal(result.passScreen, delta * sign < 0, JSON.stringify({ scale, target, sign, delta }));
        }
      }
    }
  }
});

test('SS02–04, SS08 · Phân biệt thiếu điều kiện tính với số 0 cả trên JSON', () => {
  for (const rows of [pairs(() => [0, 0]), pairs(i => i > 10 ? [1, 50] : [-1, -50])]) {
    const result = run(rows);
    assert.equal(result.bias, null);
    assert.equal(result.passScreen, false);
    assert.equal(result.level, 'mid');
  }
  for (const rows of [pairs(i => [i, 21 - i]), pairs(i => [(7 + i) / 10, (27 - i) / 10]), pairs(i => [20 + i, 91 - 2 * (20 + i)])]) {
    assert.equal(run(rows).pb, null);
  }
  const constant = run(pairs(() => [3.7, 3.7]));
  assert.deepEqual([constant.r, constant.fit.b, constant.fit.r2], [null, null, null]);
  assert.equal(constant.passR2, false);
  const offset = run(pairs(i => [i, i + 1]));
  for (const item of [offset, JSON.parse(JSON.stringify(offset))]) {
    assert.deepEqual([item.tStat, item.p1, item.p2, item.passP], [null, null, null, false]);
  }
});

test('SS12–13 · R² đúng 0,95 và t tới hạn vượt 1000', () => {
  // Hai vectơ có trung bình 0, tổng tích 38, tổng bình phương 38 và 40.
  const data = [[0, 1], [0, -1], ...Array.from({ length: 19 }, () => [[1, 1], [-1, -1]]).flat()];
  assert.equal(run(data).fit.r2, 0.95);
  assert.equal(run(data).passR2, true);
  const tiny = run(pairs(i => [i, 2 * i], 5), 1e-12);
  assert.ok(tiny.tc2 > 1000);
  assert.ok(Math.abs(stats.reagentTwoSidedPValue(tiny.tc2, 4) / 1e-12 - 1) < 1e-7);
});

test('SS05–07, SS09, SS11 · Từ chối dữ liệu sai kiểu và lệnh xoá từ phiên cũ', t => {
  const db = openDatabase(':memory:');
  t.after(() => db.close());
  const c = createReagentHandlers(db);
  const actor = { userId: 'review', username: 'admin', name: 'Kiểm tra', role: 'admin', clientId: 'test' };
  const must = result => { assert.ok(result.ok, JSON.stringify(result.error)); return result.data; };
  const fresh = must(c.createComparison({ data: { name: 'Kiểm tra' } }, actor));
  must(c.createComparison({ data: { name: 'Đối chứng' } }, actor));
  const id = fresh.id;
  const rows = pairs(i => [String(i), String(i)]);
  const current = must(c.saveRows({ id, expectedVersion: fresh.edit_version, rows }, actor));
  const expectedVersion = current.edit_version;
  for (const data of [{ coverageConfirmed: 'false' }, { date: '2026-02-31' }]) {
    assert.equal(c.saveMetadata({ id, expectedVersion, data }, actor).ok, false);
  }
  assert.equal(c.saveRows({ id, expectedVersion, rows: [] }, actor).ok, false);
  assert.equal(c.removeComparison({ id, expectedVersion: fresh.edit_version }, actor).error?.code, 'stale');
  assert.equal(c.removeComparison({ id }, actor).ok, false);
  assert.equal(c.listComparisons().find(r => r.id === id).result.N, 20);
  assert.equal(c.saveRows({ id, expectedVersion, rows: [['0xA', '10']] }, actor).error?.code, 'invalid-rows');
  db.prepare("UPDATE reagent_tests SET coverage_confirmed='false' WHERE id=?").run(id);
  const restored = c.listComparisons().find(r => r.id === id);
  assert.equal(restored.coverage_confirmed, 0);
  assert.equal(restored.result.passScreen, false);
  const type = 'sampleType';
  const items = must(c.listQuickValues({ type }));
  assert.ok(items.length >= 2);
  const remove = () => c.removeQuickListValue({ type, index: 0, value: items[0] }, actor);
  must(remove());
  assert.equal(remove().error?.code, 'stale');
  assert.deepEqual(must(c.listQuickValues({ type })), items.slice(1));
});

test('So sánh · Chỉ xác nhận bộ đo đã đọc, xoá mẫu cuối vẫn có ô nhập và không cho ghi đè từ phiên cũ', t => {
  const db = openDatabase(':memory:');
  t.after(() => db.close());
  const c = createReagentHandlers(db);
  const actor = { userId: 'ktv', username: 'ktv', name: 'Kỹ thuật viên', role: 'technician', clientId: 'test' };
  const must = result => { assert.ok(result.ok, JSON.stringify(result.error)); return result.data; };
  const created = must(c.createComparison({ data: { name: 'Glucose' } }, actor));
  const id = created.id;
  const save = (base, rows) => c.saveRows({ id, expectedVersion: base.edit_version, rows }, actor);
  const confirm = base => c.saveMetadata({ id, expectedVersion: base.edit_version, data: { coverageConfirmed: true } }, actor);
  const count = () => db.prepare('SELECT COUNT(*) AS n FROM activity').get().n;
  const read = () => c.listComparisons().find(item => item.id === id);
  const lots = must(c.saveMetadata({ id, expectedVersion: created.edit_version, data: { lotOld: 'L1', lotNew: 'L2' } }, actor));
  const first = must(save(lots, pairs(i => [String(i), String(i)])));
  const edited = first.rows.map(row => row.slice());
  edited[12][1] = '13.09';
  const second = must(save(first, edited));
  const before = count();
  assert.equal(confirm(first).error.code, 'stale');
  assert.equal(save(first, [['', '']]).error.code, 'stale');
  assert.equal(read().coverage_confirmed, 0);
  assert.deepEqual(read().rows, edited);
  assert.equal(count(), before);
  const confirmed = must(confirm(second));
  assert.equal(confirmed.result.passScreen, true);
  const last = must(save(confirmed, [['5.36', '5.42']]));
  assert.equal(last.coverage_confirmed, 0);
  assert.equal(save(last, []).error.code, 'invalid-rows');
  assert.deepEqual(read().rows, last.rows);
  const cleared = must(save(last, [['', '']]));
  assert.deepEqual(read().rows, [['', '']]);
  assert.equal(cleared.result, null);
  assert.equal(cleared.coverage_confirmed, 0);
  assert.equal(save(last, last.rows).error.code, 'stale');
  const after = count();
  must(save(cleared, [['', '']]));
  assert.equal(count(), after);
});
