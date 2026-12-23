// Ô Mean/SD ở Cấu hình chung hiện đủ số chữ số thập phân như giới hạn
// dưới/trên (1.2 → "1.20" cạnh "1.10"), nhưng không làm tròn giá trị đã lưu
// có nhiều chữ số hơn — ô được lưu lại nguyên văn (đánh giá giao diện 09/11/2026).
import assert from 'node:assert/strict';
import test from 'node:test';
import { readTarget, targetFieldSelector, targetInputText } from '../renderer/lib/target-range.ts';

test('Đọc đúng cặp ô người dùng vừa chỉnh, không dùng số cũ để bù SD sai hoặc thiếu', () => {
  const fields = { mean: '5', sd: '0.2', low: '4.4123', high: '5.65' };
  const row = {
    dataset: { k: '2' },
    querySelector: selector => ({ value: fields[Object.keys(fields).find(field => targetFieldSelector(field) === selector)] }),
  };
  assert.deepEqual(readTarget(row), { use: true, mean: 5, sd: 0.2, low: 4.4123, high: 5.65 });
  row.dataset.source = 'target';
  fields.sd = '';
  assert.equal(readTarget(row).error, 'missing-sd');
  fields.sd = '-1';
  assert.equal(readTarget(row).error, 'invalid-sd');
  row.dataset.source = 'limits';
  fields.low = '0.002';
  fields.high = '0.006';
  assert.equal(readTarget(row).sd, 0.001);
  fields.high = '';
  assert.equal(readTarget(row).error, 'invalid-range');
});

test('thêm số 0 cho đủ chữ số thập phân, không làm tròn', () => {
  assert.equal(targetInputText(1.2, 2), '1.20');
  assert.equal(targetInputText(12, 1), '12.0');
  assert.equal(targetInputText(0.05, 2), '0.05');
  assert.equal(targetInputText(5.2134, 2), '5.2134', 'giá trị nhiều chữ số hơn giữ nguyên');
  assert.equal(Number(targetInputText(1.2, 3)), 1.2, 'đọc lại ra đúng số cũ');
  assert.equal(targetInputText(null, 2), '');
  assert.equal(targetInputText(undefined, 2), '');
});
