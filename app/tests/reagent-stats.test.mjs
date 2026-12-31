import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { calculateReagentComparison, reagentValidPairs } = require('../../app-dist/main/domain/reagent-stats.js');
const values = [10, 20, 30, 40, 50, 60];
const result = calculateReagentComparison({ rows: values.map(value => [value, value * 1.01]), test: { biasTarget: 6, alpha: .05, coverageConfirmed: true } }, 5);
assert.equal(result.N, 6); assert.ok(Math.abs(result.bias - 1) < 1e-9); assert.equal(result.enoughN, false);
assert.equal(calculateReagentComparison({ rows: [[10, 10], [20, 20]] }, 5), null);
assert.deepEqual(reagentValidPairs([['12abc', '13'], ['12.5', '13.5'], [-2, '-1']]), { o: [12.5, -2], n: [13.5, -1] });

// S01: Bias gộp 0% vẫn phải xem xét khi các vùng nồng độ lệch ngược chiều.
const zoned = (pairs, biasTarget, coverageConfirmed = true) =>
  calculateReagentComparison({ rows: pairs.map(pair => pair.map(String)), test: { biasTarget, alpha: .05, coverageConfirmed } });
const biases = r => r.zones.map(z => z.bias.toFixed(1));
const ramp = Array.from({ length: 20 }, (_, i) => 100 + i);
const opposed = ramp.map((v, i) => [v, i < 10 ? v + 20 : v - 20]);
const crossed = zoned(opposed, 3);
assert.equal(crossed.bias, 0); assert.equal(crossed.passScreen, true); assert.equal(crossed.needsReview, true);
assert.ok(Math.abs(crossed.mard - 18.3157) < 1e-3); assert.ok(crossed.fit.b < 0);
assert.deepEqual(biases(crossed), ['19.4', '0.0', '-17.2']);
assert.deepEqual(crossed.zones.map(z => [z.zone, z.N, z.from, z.to]), [['low', 7, 100, 106], ['mid', 6, 107, 112], ['high', 7, 113, 119]]);
assert.deepEqual(zoned([...opposed].reverse(), 3).zones, crossed.zones, 'thứ tự nhập không đổi kết quả');
const olds = [3, 3.5, 4, 4.4, 4.8, 5, 5.2, 5.5, 5.8, 6, 6.3, 6.8, 7.2, 8, 9, 10, 12, 14, 16, 20];
const news = [2.42, 2.98, 3.54, 3.99, 4.44, 4.66, 4.88, 5.22, 5.56, 5.78, 6.12, 6.68, 7.13, 8.02, 9.14, 10.26, 12.5, 14.74, 16.98, 21.46];
const sloped = zoned(olds.map((v, i) => [v, news[i]]), 6);
assert.deepEqual(biases(sloped), ['-10.0', '-3.0', '4.6']); assert.equal(sloped.needsReview, true);
assert.ok(sloped.fit.r2 > 0.999);
assert.equal(zoned(olds.map(v => [v, +(v * 1.01).toFixed(4)]), 6).needsReview, false);
// Mốc ngưỡng của từng vùng tính trên số gốc: bằng ngưỡng là phải xem xét.
for (const [low, pending] of [[102.9999, false], [103, true], [103.0001, true]]) {
  const pairs = [...Array(7).fill([100, low]), ...Array(6).fill([200, 200]), ...Array(7).fill([300, 300])];
  assert.equal(zoned(pairs, 3).needsReview, pending, String(low));
}
// Các mẫu cùng nồng độ nằm chung một vùng, không tách theo kết quả lô mới.
assert.deepEqual(zoned(Array.from({ length: 20 }, (_, i) => [100, 90 + i]), 6).zones.map(z => z.N), [20]);
// Chỉ đòi xem xét khi đã đạt sàng lọc. Hồ sơ thiếu cặp hoặc Bias gộp vượt ngưỡng giữ kết luận cũ.
assert.deepEqual(calculateReagentComparison({ rows: opposed.slice(0, 19), test: { biasTarget: 3, coverageConfirmed: true } }).zones, []);
assert.equal(zoned(opposed, 3, false).needsReview, false);
const failed = zoned(ramp.map(v => [v, v * 1.1]), 3);
assert.equal(failed.passScreen, false); assert.equal(failed.needsReview, false);
console.log('app reagent-stats tests passed');


