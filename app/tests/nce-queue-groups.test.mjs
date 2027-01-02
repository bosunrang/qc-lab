// Hàng chờ "Lần chạy QC cần xử lý" (đánh giá giao diện 09/11/2026): nhóm theo
// xét nghiệm, nhóm có lần chạy gần nhất lên đầu, trong nhóm mới nhất trước;
// lọc theo một xét nghiệm; chia trang theo số dòng, nhóm giữ tổng của cả hàng chờ.
import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const server = await createServer({
  configFile: false, root: fileURLToPath(new URL('../renderer', import.meta.url)), logLevel: 'error', appType: 'custom',
  server: { middlewareMode: true, hmr: false, ws: false }, optimizeDeps: { noDiscovery: true, include: [] },
});
let queuePage, queueTestOptions, selectQueue, withMachineNames;
try { ({ queuePage, queueTestOptions, selectQueue, withMachineNames } = await server.ssrLoadModule('/pages/actions/queue-groups.ts')); }
finally { await server.close(); }

const row = (testId, testName, date, n = 1) => ({ test_id: testId, test_name: testName, date, run_id: `${date}-${n}`, rejected_levels: [], record: null, attach_to: null });
const rows = [
  row('a', 'ALT', '2026-09-22'),
  row('c', 'Cholesterol', '2026-11-05'), row('c', 'Cholesterol', '2026-11-09'), row('c', 'Cholesterol', '2026-11-07'),
  row('t', 'TSH', '2026-11-06'),
];

test('N16: lần 10 đứng đầu nhóm và đưa nhóm lên trước nhóm có lần 9', () => {
  const runs = Array.from({ length: 10 }, (_, i) => row('t', 'TSH', '2026-09-02', i + 1));
  const first = queuePage([row('a', 'ALT', '2026-09-02', 9), ...runs], 1);
  assert.deepEqual(first.groups[0].rows.map(r => r.run_id), [10, 9, 8, 7, 6, 5].map(n => '2026-09-02-' + n));
});

test('nhóm có lần chạy gần nhất lên đầu, trong nhóm mới nhất trước', () => {
  const view = queuePage(rows, 1);
  assert.deepEqual(view.groups.map((g) => [g.testName, g.total, g.rows.map((r) => r.date)]), [
    ['Cholesterol', 3, ['2026-11-09', '2026-11-07', '2026-11-05']],
    ['TSH', 1, ['2026-11-06']],
    ['ALT', 1, ['2026-09-22']],
  ]);
});

test('lọc theo xét nghiệm; ô lọc xếp xét nghiệm nhiều lần chạy nhất lên đầu', () => {
  assert.deepEqual(queuePage(selectQueue(rows, 't', 'all').visible, 1).groups.map((g) => g.testName), ['TSH']);
  assert.deepEqual(queueTestOptions(rows).map((o) => [o.testName, o.count]), [['Cholesterol', 3], ['ALT', 1], ['TSH', 1]]);
});

test('chia trang theo dòng; nhóm bị cắt qua trang vẫn ghi tổng của cả hàng chờ', () => {
  const first = queuePage(rows, 1, 2);
  assert.equal(first.pageCount, 3);
  assert.deepEqual(first.groups.map((g) => [g.testName, g.rows.length, g.total]), [['Cholesterol', 2, 3]]);
  const second = queuePage(rows, 2, 2);
  assert.deepEqual(second.groups.map((g) => [g.testName, g.rows.length, g.total]), [['Cholesterol', 1, 3], ['TSH', 1, 1]]);
  assert.equal(queuePage(rows, 99, 2).page, 3, 'trang vượt quá bị kẹp về trang cuối');
});

test('lọc một xét nghiệm không làm sai số đếm hoặc tự đổi trạng thái khi hết kết quả', () => {
  const tracked = { ...rows[1], record: { id: 'nce' } };
  const queue = [tracked, ...rows.slice(2)];
  const view = selectQueue(queue, 'c', 'untracked');
  assert.deepEqual(view.counts, { all: 3, tracked: 1, untracked: 2 });
  assert.equal(view.visible.length, 2);
  assert.deepEqual(selectQueue(queue, 'c', 'tracked').visible, [tracked]);
  const empty = selectQueue(queue, 't', 'tracked');
  assert.equal(empty.test, 't');
  assert.deepEqual(empty.visible, []);
  const stale = selectQueue(queue, 'deleted', 'all');
  assert.equal(stale.test, '');
  assert.deepEqual(stale.visible, queue);
});

test('hai xét nghiệm trùng tên và lần chạy gần nhất vẫn giữ các dòng cùng nhóm', () => {
  const queue = [row('x', 'ALT', '2026-09-22'), row('y', 'ALT', '2026-09-22'),
    row('x', 'ALT', '2026-09-20'), row('y', 'ALT', '2026-09-21')];
  const view = queuePage(queue, 1);
  assert.deepEqual(view.groups.map(group => [group.testId, group.rows.length]), [['x', 2], ['y', 2]]);
  assert.deepEqual(queue.map(r => r.test_id), ['x', 'y', 'x', 'y']);
});

test('hai máy cùng chạy một xét nghiệm: dòng và ô lọc kèm tên máy, xét nghiệm khác giữ nguyên tên', () => {
  const tests = [{ id: 'x', name: 'Glucose', instrument_id: 'm1' }, { id: 'y', name: 'glucose ', instrument_id: 'm2' }, { id: 'a', name: 'ALT', instrument_id: 'm1' }];
  const machines = [{ id: 'm1', name: 'AU480' }, { id: 'm2', name: 'AU680' }];
  const named = withMachineNames([row('x', 'Glucose', '2026-11-09'), row('a', 'ALT', '2026-11-08')], tests, machines);
  assert.deepEqual(named.map(r => r.test_name), ['Glucose · AU480', 'ALT'], 'kèm máy cả khi chỉ một máy đang có việc');
  const both = withMachineNames([row('x', 'Glucose', '2026-11-09'), row('y', 'glucose ', '2026-11-09')], tests, machines);
  assert.deepEqual(queueTestOptions(both).map(o => o.testName), ['Glucose · AU480', 'glucose · AU680']);
  assert.deepEqual(queuePage(both, 1).groups.map(g => g.testId), ['x', 'y']);
});
