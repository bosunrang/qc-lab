import assert from 'node:assert/strict';
import test from 'node:test';
import { createServer } from 'vite';
import { fileURLToPath } from 'node:url';

const server = await createServer({ configFile: false, root: fileURLToPath(new URL('../renderer', import.meta.url)), logLevel: 'error',
  appType: 'custom', server: { middlewareMode: true, hmr: false, ws: false }, optimizeDeps: { noDiscovery: true, include: [] } });
let model;
try { model = await server.ssrLoadModule('/pages/dashboard/machine-z.ts'); }
finally { await server.close(); }

test('Z-score chia nhóm nguyên theo chiều rộng và số mức QC', () => {
  const capacity = width => [1, 2, 3, 4, 5, 6].map(n => model.machineZCapacity(width, 60, n));
  assert.deepEqual(capacity(880), [20, 20, 16, 12, 10, 10]);
  assert.deepEqual(capacity(660), [15, 15, 12, 10, 8, 7]);
  assert.equal(model.machineZCapacity(660, 0, 2), 0);
  assert.equal(model.machineZCapacity(660, 3, 2), 3);
  assert.equal(model.machineZCapacity(60, 40, 6), 1);
  assert.equal(model.machineZCapacity(1320, 60, 6, true), 15);
  assert.equal(model.machineZCapacity(1320, 60, 2, true), 30);
  assert.equal(model.machineZCapacity(1320, 11, 6, true), 11);
});

test('Z-score dùng mã riêng của máy, giữ tên khi thiếu mã hoặc có thể nhầm với xét nghiệm khác', () => {
  const tests = [
    ['Glucose', ' GLU '], ['Albumin', 'ALB'], ['Albumin niệu', 'alb'],
    ['Cholesterol toàn phần', 'CHOL'], ['CHOL', ''], ['Protein - dịch', undefined],
  ].map(([testName, testAbbreviation], i) => ({ testId: String(i), testName, testAbbreviation, levels: [{ level: 1 }] }));
  const rows = tests.map(({ testId }, i) => ({ test_id: testId, level: 1, z: i, run_id: [2, 4].includes(i) ? 'B' : 'A' }));
  const { groups } = model.machineZGroups(tests, rows, 'A');
  assert.deepEqual(groups.map(g => g.label), ['GLU', 'Albumin', 'Cholesterol toàn phần', 'Protein - dịch']);
  assert.deepEqual(groups.map(g => g.levels.get(1).z), [0, 1, 3, 5]);
  assert.equal(groups[0].test.testName, 'Glucose');
});

for (const n of [1, 2, 3, 4, 5, 6]) {
  test('Biểu đồ Z: ' + n + ' mức, giữ đúng vị trí mức và không trộn lần chạy', () => {
    const levels = Array.from({ length: n }, (_, i) => ({ level: i + 1 }));
    const tests = [{ testId: 'a', levels }, { testId: 'b', levels }];
    const rows = [
      { test_id: 'a', level: n, z: 0, run_id: 'Mẻ 10' },
      ...levels.map(({ level }) => ({ test_id: 'a', level, z: -2.9999, run_id: 'Mẻ 9' })),
      { test_id: 'b', level: 1, z: null, run_id: '' },
    ];
    assert.deepEqual(model.machineRuns(rows), ['Mẻ 10', 'Mẻ 9', '']);
    const latest = model.machineZGroups(tests, rows, null);
    assert.deepEqual(latest.levels, levels.map(l => l.level));
    assert.equal(latest.groups.length, 2);
    assert.equal(latest.groups[0].levels.size, 1);
    assert.equal(latest.groups[0].levels.get(n).z, 0);
    assert.equal(latest.groups[1].levels.get(1).z, null);
    const older = model.machineZGroups(tests, rows, 'Mẻ 9');
    assert.equal(older.groups.length, 1);
    assert.equal(older.groups[0].levels.size, n);
    assert.equal(older.groups[0].levels.get(n).z, -2.9999);
    assert.equal(model.machineZGroups(tests, rows, '').groups[0].test.testId, 'b');
    assert.deepEqual(model.machineZGroups(tests, rows, 'Mẻ 1').groups, []);
  });
}
