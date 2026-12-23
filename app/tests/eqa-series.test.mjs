// Theo dõi ngoại kiểm qua nhiều đợt (docs/Nghiệp vụ/EQA-REVIEW-2026-10-28.md, N-05..N-07):
// tín hiệu chuỗi, điểm J, "không thành công" và độ tin cậy của giá trị ấn định.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { eqaSeries, eqaJPoint, eqaAssignedUncertainty } = require('../../app-dist/main/domain/eqa/series.js');
const { eqaClass, eqaPct, eqaWithinTea } = require('../../app-dist/main/domain/eqa/evaluation.js');

const chain = (zs, year = 2026) => zs.map((z, i) => ({ id: `r${i + 1}`, year, roundNo: i + 1, round: `ĐỢT ${String(i + 1).padStart(2, '0')}`, sample: '', z }));
const signalsAt = (result, i) => result.points[i].signals;

test('ranh giới làm tròn đối xứng và đồng nhất giữa xếp loại, điểm J và chuỗi', () => {
  for (const sign of [-1, 1]) {
    for (const [z, cls, j] of [[0.995, 'ok', 2], [1.995, 'ok', 4], [2.004, 'ok', 4], [2.005, 'warn', 4], [2.995, 'rej', 8]]) {
      const point = eqaSeries(chain([sign * z])).points[0];
      assert.deepEqual([point.cls, eqaClass(sign * z), point.j], [cls, cls, sign * j]);
      assert.equal(point.signals.includes('reject'), cls === 'rej');
    }
  }
});

test('đối chiếu TEa và độ không đảm bảo tại ngưỡng, thiếu số liệu và số không hợp lệ', () => {
  assert.equal(eqaWithinTea(eqaPct(1.1, 1), 10), true);
  assert.equal(eqaWithinTea(-10.00001, 10), false);
  assert.equal(eqaWithinTea(eqaPct(1, 0), 10), null);
  assert.equal(eqaWithinTea(3, null), null);
  const check = (sd, n = 4) => eqaAssignedUncertainty(11, 10, 1, { all: { mean: 10, sd, n } });
  assert.equal(check(0.48).uncertain, false);
  assert.equal(check(0.48001).uncertain, true);
  assert.equal(check(0.48, 1.5), null);
  assert.equal(check(Infinity), null);
});

test('điểm J: 0/2/4/8 theo |z| < 1 / < 2 / < 3 / ≥ 3, mang dấu', () => {
  assert.deepEqual([0.99, 1, -1.99, 2.5, -3, 3.004].map(eqaJPoint), [0, 2, -2, 4, -8, 8]);
});

test('N-07: |z| ≥ 3, 2/3 đợt vượt ±2 cùng phía, 6 đợt cùng phía, J cộng dồn', () => {
  const r = eqaSeries(chain([0.5, 2.2, 0.1, 2.4, -2.3, 3.1]));
  assert.deepEqual(signalsAt(r, 1), [], 'một lần vượt 2 chưa đủ 2/3');
  // 2,2 và 2,4 trong 3 đợt gần nhất; J: 4 + 0 + 4 = 8 cũng đạt ngưỡng.
  assert.deepEqual(signalsAt(r, 3), ['two_of_three', 'j_score']);
  assert.deepEqual(signalsAt(r, 4), [], 'khác phía');
  assert.deepEqual(signalsAt(r, 5), ['reject', 'two_of_three', 'j_score']);

  const six = eqaSeries(chain([0.3, 0.4, 0.2, 0.6, 0.1, 0.5, -0.2]));
  assert.deepEqual(six.points.map((p) => p.signals.includes('six_same_side')), [false, false, false, false, false, true, false]);

  // J: 1,5 + 1,8 + 2,1 → 2 + 2 + 4 = 8 thì báo rồi đặt lại; đổi dấu cũng đặt lại.
  const j = eqaSeries(chain([1.5, 1.8, 2.1, 1.2, -1.5, -1.1]));
  assert.deepEqual(j.points.map((p) => p.j), [2, 4, 8, 2, -2, -4]);
  assert.deepEqual(j.points.map((p) => p.signals.includes('j_score')), [false, false, true, false, false, false]);
  assert.equal(j.enough, true);
  assert.equal(eqaSeries(chain([1, 2])).enough, false, 'dưới 6 đợt chưa kết luận xu hướng');
});

test('N-06: không thành công khi không chấp nhận 2 đợt liên tiếp hoặc 2 trong 3 đợt; tính theo đợt', () => {
  const consecutive = eqaSeries(chain([3.2, -3.1]));
  assert.deepEqual(consecutive.points.map((p) => p.unsuccessful), [false, true]);
  const twoOfThree = eqaSeries(chain([3.5, 0.2, 3.3, 0.1, 0.4, 3.2]));
  assert.deepEqual(twoOfThree.points.map((p) => p.unsuccessful), [false, false, true, false, false, false]);
  // Hai mẫu trong cùng một đợt chỉ tính là một đợt không chấp nhận.
  const samples = eqaSeries([{ id: 'a', year: 2026, roundNo: 1, round: 'ĐỢT 01', sample: '01-01', z: 3.4 }, { id: 'b', year: 2026, roundNo: 1, round: 'ĐỢT 01', sample: '01-02', z: 3.1 }]);
  assert.deepEqual(samples.points.map((p) => p.unsuccessful), [false, false]);
  // Thứ tự theo năm rồi số đợt, không theo thứ tự nhập.
  const unordered = eqaSeries([...chain([0.1], 2027), ...chain([3.3, 3.1], 2026)]);
  assert.deepEqual(unordered.points.map((p) => [p.year, p.roundNo, p.unsuccessful]), [[2026, 1, false], [2026, 2, true], [2027, 1, false]]);
});

test('N-05: u(x_pt) ≈ 1,25·SD/√N của nhóm làm giá trị ấn định; > 0,3·σp là kém chắc chắn, có z′', () => {
  // Báo cáo thật: ALT nhóm Beckman DxC 700 AU (N 1108, SD 11,58), σp 9,405.
  const alt = eqaAssignedUncertainty(141, 141.069, 9.405, { all: { mean: 140.876, sd: 11.56, cv: 8, n: 8611 }, instrument: { mean: 141.069, sd: 11.58, cv: 3.4, n: 1108 } });
  assert.equal(alt.level, 'instrument');
  assert.equal(alt.u.toFixed(3), '0.435');
  assert.equal(alt.uncertain, false);
  // Nhóm nhỏ: N = 6, SD = 4, σp = 2 → u = 2,04 > 0,6.
  const small = eqaAssignedUncertainty(12, 10, 2, { instrument: { mean: 10, sd: 4, cv: 40, n: 6 } });
  assert.equal(small.uncertain, true);
  assert.equal(small.zPrime.toFixed(2), '0.70', 'z = 1,00 nhưng z′ = 2 / √(4 + 4,17)');
  assert.equal(eqaAssignedUncertainty(12, 11, 2, { instrument: { mean: 10, sd: 4, cv: 40, n: 6 } }), null, 'không nhóm nào trùng giá trị ấn định');
});

// N-06/N-07 (2026-11-03): tín hiệu xu hướng đếm ĐỢT, không đếm mẫu; `enough` đếm
// số đợt; chuỗi tách theo chương trình.
const rounds = (zsByRound, programId = 'p1', start = 1) => zsByRound.flatMap((zs, i) => zs.map((z, k) => ({
  id: `${programId}-${start + i}-${k}`, year: 2026, roundNo: start + i, round: `ĐỢT ${start + i}`, sample: `M${k + 1}`, z, roundId: `${programId}-${start + i}`, programId,
})));
const has = (result, signal) => result.points.filter((p) => p.signals.includes(signal)).map((p) => p.id);

test('N-07: 2/3 đếm theo đợt — hai mẫu vượt +2 trong CÙNG một đợt chưa phải tín hiệu', () => {
  assert.deepEqual(has(eqaSeries(rounds([[2.3, 2.4]])), 'two_of_three'), []);
  // Đợt 1 có mẫu vượt +2, đợt 3 cũng vậy: chỉ mẫu vượt của đợt 3 mang tín hiệu.
  const r = eqaSeries(rounds([[2.3, 0.4], [0.1, 0.2], [2.2, -0.5]]));
  assert.deepEqual(has(r, 'two_of_three'), ['p1-3-0']);
});

test('N-07: điểm J cộng dồn theo đợt — nhiều mẫu lệch nhẹ trong một đợt chưa đạt ngưỡng', () => {
  const one = eqaSeries(rounds([[1.2, 1.2, 1.2, 1.2]]));
  assert.deepEqual(has(one, 'j_score'), []);
  assert.deepEqual(one.points.map((p) => p.j), [2, 2, 2, 2]);
  // Đợt lấy điểm của mẫu lệch xa nhất: 2 + 4 + 2 = 8 ở đợt 3, báo trên mẫu cùng phía.
  const r = eqaSeries(rounds([[1.2, 1.5], [2.1, 0.3], [1.1, -0.4]]));
  assert.deepEqual(r.points.map((p) => p.j), [2, 2, 6, 6, 8, 8]);
  assert.deepEqual(has(r, 'j_score'), ['p1-3-0']);
  // Hai phía lệch ngang nhau thì đợt không góp điểm, không đặt lại chuỗi.
  assert.deepEqual(eqaSeries(rounds([[1.5], [1.4, -1.6], [2.5]])).points.map((p) => p.j), [2, 2, 2, 6]);
});

test('N-07: 6 đợt liên tiếp cùng phía — đợt có mẫu trái dấu cắt chuỗi', () => {
  const same = eqaSeries(rounds([[0.3, 0.5], [0.2, 0.1], [0.4, 0.6], [0.1, 0.3], [0.2, 0.2], [0.5, 0.1]]));
  assert.deepEqual(has(same, 'six_same_side'), ['p1-6-0', 'p1-6-1']);
  const broken = eqaSeries(rounds([[0.3, 0.5], [0.2, -0.1], [0.4, 0.6], [0.1, 0.3], [0.2, 0.2], [0.5, 0.1]]));
  assert.deepEqual(has(broken, 'six_same_side'), []);
  // Sáu kết quả nhưng chỉ ba đợt: chưa đủ để kết luận xu hướng.
  const three = eqaSeries(rounds([[0.3, 0.5], [0.2, 0.1], [0.4, 0.6]]));
  assert.deepEqual([three.points.length, three.rounds, three.enough], [6, 3, false]);
});

test('N-07: hai chương trình không trộn chuỗi', () => {
  // Cùng đợt 1–2 ở hai nhà cung cấp: mỗi bên chỉ một lần vượt +2.
  const mixed = eqaSeries([...rounds([[2.3]], 'A'), ...rounds([[2.4]], 'B'), ...rounds([[0.1]], 'A', 2)]);
  assert.deepEqual(has(mixed, 'two_of_three'), []);
  assert.deepEqual(mixed.points.map((p) => p.id), ['A-1-0', 'B-1-0', 'A-2-0'], 'gộp lại theo thời gian để vẽ');
  const unsuccessful = eqaSeries([...rounds([[3.3]], 'A'), ...rounds([[3.4]], 'B', 2)]);
  assert.deepEqual(unsuccessful.points.map((p) => p.unsuccessful), [false, false], 'không chấp nhận ở hai chương trình khác nhau không phải "2 đợt liên tiếp"');
});

test('N-07: số đợt và "đủ đợt" tính riêng cho từng chương trình', () => {
  // A đủ 6 đợt nhưng đợt mới nhất thuộc B (mới 1 đợt): màn xem A không được
  // mượn `enough` của B.
  const result = eqaSeries([...rounds([[0.1], [0.2], [0.3], [0.1], [0.2], [0.3]], 'A'), ...rounds([[0.4]], 'B', 7)]);
  assert.deepEqual([result.rounds, result.enough], [1, false], 'mức chung theo chương trình có đợt mới nhất');
  assert.deepEqual(result.programs, [{ programId: 'A', rounds: 6, enough: true }, { programId: 'B', rounds: 1, enough: false }]);
  assert.deepEqual(eqaSeries([]).programs, []);
});
