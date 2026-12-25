import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createRequire } from 'node:module';
import { normalizeTargetPick, targetFromLimits } from '../renderer/lib/target-range.ts';
const { westgard, westgardByPoint, westgardMultiByPoint, cusumScan, stats, pointTarget } =
  createRequire(import.meta.url)('../../app-dist/main/domain/westgard-engine.js');

const mean = 3.7, sd = 0.15;
const sample = val => ({ val, qcMean: mean, qcSd: sd });
const repeat = (val, n) => Array.from({ length: n }, () => sample(val));

test('Hai cách nhập dải và dải cũ cho cùng kết luận ở 4.300 điểm đúng biên ±2 SD', () => {
  // Tạo các biên từ số nguyên để phép tính đối chứng độc lập với biểu mẫu.
  for (let m = 100; m <= 520; m += 10) for (let s = 1; s <= 50; s++) {
    const low = (m - 2 * s) / 100, high = (m + 2 * s) / 100;
    const limits = normalizeTargetPick({ lowRaw: low.toFixed(2), highRaw: high.toFixed(2) });
    const direct = normalizeTargetPick({ meanRaw: (m / 100).toFixed(2), sdRaw: (s / 100).toFixed(2) });
    const saved = { mean: (low + high) / 2, sd: (high - low) / 4 };
    assert.equal(limits.mean, m / 100);
    assert.equal(limits.sd, s / 100);
    for (const target of [limits, direct, saved]) {
      for (const sign of [-1, 1]) {
        const val = (m + sign * 2 * s) / 100;
        const pt = { val, qcMean: target.mean, qcSd: target.sd };
        const result = westgardByPoint([pt, pt], 0, 1, id => id === '1-2s' || id === '2-2s');
        assert.equal(result.zs[0], sign * 2);
        assert.equal(result.F[0].level, 'ok');
        assert.equal(result.F[1].level, 'ok');
        for (const delta of [-1e-10, 1e-10]) {
          const near = { ...pt, val: val + sign * delta };
          const z = pointTarget(near, 0, 1).z;
          assert.equal(Math.abs(z) > 2, delta > 0);
        }
      }
    }
  }
});

test('Dải suy từ giới hạn giữ chữ số cần thiết kể cả khi hẹp hơn độ chính xác hiển thị', () => {
  for (const [low, high, m, s] of [
    [3.40, 4, 3.7, 0.15], [0.97, 1.37, 1.17, 0.1], [-0.17, 0.03, -0.07, 0.05],
    [0.002, 0.005, 0.0035, 0.00075], [3.333333, 3.333334, 3.3333335, 0.00000025],
  ]) {
    const target = targetFromLimits(low, high);
    assert.deepEqual(target, { low, high, mean: m, sd: s, k: 2 });
    assert.equal(pointTarget({ val: low }, m, s).z, -2);
    assert.equal(pointTarget({ val: high }, m, s).z, 2);
  }
  assert.equal(targetFromLimits(3.4, 4, 3).sd, 0.1);
});

test('Điểm cũ chỉ được nhận đúng biên khi khớp phép suy dải, vượt ngưỡng thật vẫn phải loại', () => {
  const prior = { qcMean: (3.4 + 4) / 2, qcSd: (4 - 3.4) / 4 };
  for (const z of [-3, -2, -1, 1, 2, 3]) {
    assert.equal(pointTarget({ ...prior, val: (370 + z * 15) / 100 }, 0, 1).z, z);
  }
  const beyond = { ...prior, val: 3.3999999999 };
  const r = westgardByPoint([beyond, beyond], 0, 1, () => true);
  assert.ok(r.F[0].rules.includes('1-2s'));
  assert.ok(r.F[1].rules.includes('2-2s'));
  assert.equal(r.F[1].level, 'rej');
  assert.ok(pointTarget({ val: 3.4 }, 3.7, 0.1499999999999999).z < -2);
});

for (const sign of [1, -1]) {
  for (const threshold of [1, 2, 3]) {
    test(`W01: chỉ vượt ${sign * threshold} SD khi lệch thật, kể cả sát biên`, () => {
      const boundary = (370 + sign * threshold * 15) / 100;
      const n = threshold === 1 ? 4 : 1;
      const rule = threshold === 1 ? '4-1s' : `1-${threshold}s`;
      const enabled = id => id === rule;
      for (const delta of [-1e-10, 0, 1e-10]) {
        const pts = repeat(boundary + sign * delta, n);
        for (const result of [westgard(pts, mean, sd, enabled), westgardByPoint(pts, 100, 2, enabled)]) {
          assert.equal(result.F.at(-1).rules.includes(rule), delta > 0);
          if (delta === 0) assert.equal(result.zs.at(-1), sign * threshold);
        }
      }
    });
  }

  test(`W01: CUSUM phía ${sign} báo khi vừa đạt h, không báo sớm`, () => {
    const boundary = (370 + sign * 15) / 100;
    for (const delta of [-1e-10, 0, 1e-10]) {
      const scan = cusumScan(repeat(boundary + sign * delta, 8), 0, 1);
      assert.ok(scan.flags.slice(0, 7).every(flag => flag === 'ok'));
      assert.equal(scan.flags.at(-1), delta < 0 ? 'ok' : 'rej');
      if (delta === 0) assert.equal((sign > 0 ? scan.cPos : scan.cNeg).at(-1), sign * 4);
    }
    // 40 lần tăng 0,1 SD, không biểu diễn chính xác ở hệ nhị phân.
    const scan = cusumScan(repeat((370 + sign * 9) / 100, 40), 0, 1);
    assert.equal(scan.flags.at(-2), 'ok');
    assert.equal(scan.flags.at(-1), 'rej');
  });
}

test('W01: biên liên mức R4s, 2-2s, 2of3-2s và 3-1s', () => {
  const hit = (rule, ...values) => {
    const sets = values.map((val, index) => ({ level: index + 1, pts: [sample(val)], mean, sd }));
    return westgardMultiByPoint(sets, id => id === rule).size > 0;
  };
  assert.equal(hit('R4s', 4.01, 3.40), false);
  assert.equal(hit('R4s', 4.01, 3.399999), true);
  assert.equal(hit('2-2s', 3.39, 3.40), false);
  assert.equal(hit('2-2s', 3.39, 3.399999), true);
  assert.equal(hit('2of3-2s', 3.39, 3.40, 3.70), false);
  assert.equal(hit('2of3-2s', 3.39, 3.399999, 3.70), true);
  assert.equal(hit('3-1s', 3.54, 3.55, 3.54), false);
  assert.equal(hit('3-1s', 3.54, 3.549999, 3.54), true);
});

test('Chuỗi hằng thập phân có SD và CV bằng 0', () => {
  assert.deepEqual(stats(Array(30).fill(3.7)), { n: 30, m: 3.7, sd: 0, cv: 0 });
});

test('Thiếu Mean dùng cả cặp dự phòng, không coi NULL là 0', () => {
  const incomplete = { val: 12, qcMean: null, qcSd: 1 };
  assert.equal(pointTarget(incomplete, 10, 2).z, 1);
  assert.equal(pointTarget(incomplete, null, 2).key, '');
  assert.ok(Number.isNaN(pointTarget(incomplete, null, 2).z));
  assert.ok(Number.isNaN(westgard([incomplete], null, 2).zs[0]));
  assert.equal(cusumScan([incomplete], null, 2).flags[0], 'ok');
  assert.equal(pointTarget(incomplete, 0, 2).z, 6);
  assert.equal(pointTarget({ ...incomplete, qcMean: 0 }, 10, 2).z, 12);
  assert.ok(Number.isNaN(pointTarget({ val: null }, 10, 2).z));
});
