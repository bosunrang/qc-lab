import assert from 'node:assert/strict';
import test from 'node:test';
import { POINT_FILTERS, POINT_PAGE_SIZE, filterCounts, matchesFilter, pointRows } from '../renderer/pages/westgard/point-filter.ts';

const point = (id, verdict = 'ok', extra = {}) => ({ id, verdict, runRejected: false, cusumSignal: null, ...extra });

test('đếm và lọc: loại bỏ gồm cả lần chạy bị loại ở mức khác; cảnh báo gồm CUSUM', () => {
  const points = [
    point('a'), point('b', 'warn'), point('c', 'rej'),
    point('d', 'ok', { runRejected: true }), point('e', 'ok', { cusumSignal: 'C+' }), point('f', 'warn', { runRejected: true }),
  ];
  assert.deepEqual(filterCounts(points), { warn: 2, rej: 3, all: 6 });
  assert.deepEqual(points.filter((p) => matchesFilter(p, 'rej')).map((p) => p.id), ['c', 'd', 'f']);
  assert.deepEqual(points.filter((p) => matchesFilter(p, 'warn')).map((p) => p.id), ['b', 'e']);
  assert.deepEqual(points.filter((p) => matchesFilter(p, 'all')), points);
});

test('bộ lọc Westgard chỉ có Cảnh báo, Loại bỏ và Tất cả, kể cả khi số đếm bằng 0', () => {
  assert.deepEqual(POINT_FILTERS.map(item => item.label), ['Cảnh báo', 'Loại bỏ', 'Tất cả']);
  assert.deepEqual(filterCounts([point('a')]), { warn: 0, rej: 0, all: 1 });
  assert.equal(pointRows([point('a')], 'rej', 1).total, 0);
});

test('Lần chỉ còn điểm đã huỷ chỉ xuất hiện khi chọn Tất cả', () => {
  const voidedRun = { date: '2026-12-24', runId: '1', runContext: 'main:x' };
  assert.deepEqual(filterCounts([voidedRun]), { warn: 0, rej: 0, all: 1 });
  assert.deepEqual(pointRows([voidedRun], 'all', 1).rows, [voidedRun]);
  for (const filter of ['warn', 'rej']) assert.equal(pointRows([voidedRun], filter, 1).total, 0);
});

test('mới nhất trước, giữ đúng điểm gốc khi lọc và chia trang', () => {
  const points = Array.from({ length: 60 }, (_, i) => point(`p${i + 1}`, i % 2 ? 'warn' : 'ok'));
  const first = pointRows(points, 'all', 1);
  assert.equal(first.total, 60);
  assert.equal(first.pageCount, Math.ceil(60 / POINT_PAGE_SIZE));
  assert.deepEqual(first.rows.slice(0, 2).map(row => row.id), ['p60', 'p59']);
  const last = pointRows(points, 'all', 99);
  assert.equal(last.page, last.pageCount, 'trang vượt quá bị kẹp về trang cuối');
  assert.deepEqual(last.rows.at(-1).id, 'p1');
  const warnings = pointRows(points, 'warn', 1);
  assert.equal(warnings.total, 30);
  assert.deepEqual(warnings.rows.slice(0, 2).map(row => row.id), ['p60', 'p58']);
});
