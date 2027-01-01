import assert from 'node:assert/strict';
import test from 'node:test';
import { createQcRunLabel } from '../renderer/lib/format.ts';

const run = (runId, date = '2026-12-26') => ({ date, runId });

test('Bảng QC chỉ ghi ngày khi nhiều mức thuộc cùng một lần chạy đầu tiên', () => {
  const first = run('2026-12-26-1');
  const next = run('1', '2026-12-27');
  const label = createQcRunLabel([first, first, next]);
  assert.equal(label(first).text, '26/12/2026');
  assert.equal(label(next).text, '27/12/2026');
});

test('Giữ hậu tố theo mã gốc khi lọc, thiếu lần chạy hoặc lần đầu bị huỷ', () => {
  const first = run('2026-12-26-1');
  const second = run('2026-12-26-2');
  const label = createQcRunLabel([first, second, run('10')]);
  assert.equal(label(first).text, '26/12/2026-1');
  assert.equal(label(second).text, '26/12/2026-2');
  assert.equal(label(run('10')).text, '26/12/2026-10');
  assert.equal(createQcRunLabel([second])(second).text, '26/12/2026-2');
});

test('Không trộn mã LIS tự do, mã có số 0 đầu và mã trùng phần số với lần chạy tự sinh', () => {
  const runs = [run('2026-12-26-1'), run('1'), run('01'), run('LIS-A')];
  const label = createQcRunLabel(runs);
  assert.equal(label(runs[0]).text, '26/12/2026-1');
  assert.equal(label(runs[1]).detail, '1');
  assert.equal(label(runs[2]).text, '26/12/2026-01');
  assert.equal(label(runs[3]).detail, 'LIS-A');
});
