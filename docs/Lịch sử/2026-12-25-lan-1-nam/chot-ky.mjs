// Chạy sau các lượt ghi nghiệp vụ. Giữ nguyên trạng thái khóa để thử sao lưu và khôi phục.
import assert from 'node:assert/strict';
import { reviewSnapshotKey } from '../../../app-dist/main/domain/monthly-review.js';

function ok(result, label) {
  assert.equal(result?.ok, true, label + ' ' + JSON.stringify(result?.error));
  return result.data;
}

function blocked(result, code, label) {
  assert.equal(result?.ok, false, label);
  assert.equal(result.error.code, code, label + ' ' + JSON.stringify(result.error));
}

function near(a, b, label) {
  assert.ok(Number.isFinite(a) && Math.abs(a - b) < 1e-8, label + ' ' + a + ' ≠ ' + b);
}

// Tính lại từ từng điểm trên báo cáo IQC, không dùng hàm thống kê của ứng dụng.
function checkRow(row, points) {
  const label = [row.test_name, row.lot, row.level].join(' · ');
  const matched = points.filter(p => p.level === row.level && p.lot === row.lot);
  const actual = matched.filter(p => !p.voided);
  const values = actual.filter(p => p.accepted).map(p => p.val);
  assert.equal(row.voided, matched.length - actual.length, label);
  assert.equal(row.n, actual.length, label);
  assert.equal(row.accepted, values.length, label);
  assert.equal(row.n, row.rejected + row.unevaluated + row.accepted, label);
  assert.ok(values.length >= 2, label);
  const mean = values.reduce((a, x) => a + x, 0) / values.length;
  const sd = Math.sqrt(values.reduce((s, x) => s + (x - mean) ** 2, 0) / (values.length - 1));
  near(row.mean, mean, label + ' Mean');
  near(row.sd, sd, label + ' SD');
  near(row.cv, sd * 100 / Math.abs(mean), label + ' CV');
}

export async function chotKy({ main, stations, call, admin, glucose, seed }) {
  const ym = '2026-11';
  const from = ym + '-01', to = ym + '-30';
  const users = await Promise.all(stations.map(p => call(p, 'currentUser')));
  const techs = stations.filter((_, i) => users[i].role === 'technician');
  const viewer = stations.find((_, i) => users[i].role === 'viewer');
  const reader = viewer ?? techs.at(-1);
  assert.ok(techs.length >= 2);
  assert.ok(stations.length !== 6 || viewer);
  const get = p => call(p, 'getQcMonthlyReview', ym);
  const report = (p, testId) => call(p, 'queryIqcReport', { testId, from, to, withNce: true });
  const before = await get(main);
  assert.equal(before.signatures.length, 0);
  const tests = [...new Set(before.rows.map(r => r.test_id))];
  assert.equal(tests.length, seed ? 25 : 1);
  const n = seed ? 3300 : 60;
  assert.equal(before.totals.points, n);
  assert.equal(before.totals.rejected, seed ? 50 : 0);
  assert.equal(before.totals.accepted, n - before.totals.rejected);
  assert.equal(before.totals.voided, seed ? 8 : 0);
  assert.equal(before.pending_runs.length, seed ? 20 : 0);
  const pending = before.pending_runs.length;
  const note = pending
    ? 'Mô phỏng khóa có xác nhận ngoại lệ. Còn ' + pending + ' lần chạy bị loại chưa có hồ sơ khắc phục. Giữ nguyên để thử sao lưu và khôi phục, không dùng kết luận cho vận hành thực.'
    : 'Đã đối chiếu kỳ thử nghiệm mạng nội bộ.';
  const lock = reviewKey => call(main, 'lockPeriod', { data: { ym, note, ...(reviewKey ? { acknowledge: true, reviewKey } : {}) } });
  const records = new Map();
  await Promise.all(stations.map(async (page, i) => {
    for (let k = i; k < tests.length; k += stations.length) {
      const testId = tests[k];
      const details = await report(page, testId);
      assert.ok(details.points.every(p => p.test_id === testId && p.date >= from && p.date <= to));
      records.set(testId, details);
    }
  }));
  for (const row of before.rows) checkRow(row, records.get(row.test_id).points);
  const allPoints = [...records.values()].flatMap(r => r.points);
  const ids = allPoints.map(p => p.id);
  assert.equal(ids.length, n + before.totals.voided);
  assert.equal(new Set(ids).size, ids.length);
  const voided = allPoints.filter(p => p.voided);
  assert.equal(voided.length, before.totals.voided);
  assert.ok(voided.every(p => p.void_reason && !p.accepted));
  const key = p => JSON.stringify([p.test_id, p.date, p.run_id]);
  const rejected = allPoints.filter(p => !p.voided && p.run_rejected_by.length > 0);
  assert.equal(rejected.length, before.totals.rejected);
  assert.deepEqual(new Set(rejected.map(key)), new Set(before.pending_runs.map(key)));
  const original = records.get(glucose.testId);
  assert.equal(original.points.length, 60);

  // Thử khóa sớm, sau đó hai lệnh ký đều dựa trên đúng bản chưa ký vừa đọc.
  const unsigned = await lock();
  blocked(unsigned, 'period-open-items', 'Khóa khi chưa ký');
  assert.ok(unsigned.error.reviewKey);
  const expectedReview = reviewSnapshotKey(before, before.signatures.at(-1)?.id);
  const sign = k => call(main, 'signQcMonthlyReview', { data: {
    ym, conclusion: pending ? 'action' : 'ok', note: note + ' Lượt ' + k, expectedReview,
  } });
  const attempts = await Promise.all(['A', 'B'].map(sign));
  const signature = ok(attempts.find(r => r.ok), 'Ký biên bản tháng');
  blocked(attempts.find(r => !r.ok), 'review-changed', 'Ký lần hai trên bản cũ');
  assert.equal(signature.reviewer_username, admin.username);
  const stale = await lock(unsigned.error.reviewKey);
  blocked(stale, 'period-open-items', 'Dùng xác nhận cũ sau khi ký');
  assert.notEqual(stale.error.reviewKey, unsigned.error.reviewKey);
  let result = await lock();
  if (pending) {
    blocked(result, 'period-open-items', 'Cảnh báo việc tồn sau khi ký');
    assert.equal(result.error.reviewKey, stale.error.reviewKey);
    result = await lock(result.error.reviewKey);
  }
  const locked = ok(result, 'Khóa tháng 11');
  assert.equal(locked.ym, ym);
  assert.equal(locked.note, note);
  blocked(await lock(), 'already-locked', 'Khóa lại');
  const copy = async p => ok(await call(p, 'getQcMonthlyReviewSignedCopy', ym, signature.id), 'Đọc bản đã ký');
  const signed = await copy(reader);
  assert.deepEqual(signed.signature, signature);
  assert.equal(signed.identity.labName, 'PXN MÔ PHỎNG LAN');
  for (const key of ['rows', 'totals', 'nce', 'open_items', 'pending_runs', 'machine_summaries']) {
    assert.deepEqual(signed.data[key], before[key], key);
  }
  blocked(await call(reader, 'getQcMonthlyReviewSignedCopy', '2026-10', signature.id),
    'signed-copy-not-found', 'Đọc chữ ký khác tháng');

  // Các yêu cầu hợp lệ với kỳ mở. Không chỉ kiểm tra trạm bị vô hiệu hóa nút nhập.
  const { testId } = glucose;
  const actions = techs.flatMap((page, i) => {
    const { id: pointId, date } = original.points[2 * i];
    return [
      [page, 'addPoint', { testId, level: 1, date, runId: '2', val: 5.04 }],
      [page, 'voidPoint', { pointId, kind: 'data-entry', reason: 'Thử hủy sau khi đã khóa kỳ' }],
      [page, 'setDayNote', { testId, date, note: 'Thử đổi ghi chú khi kỳ đã khóa' }],
    ];
  });
  await Promise.all(actions.map(async ([page, method, data]) => {
    blocked(await call(page, method, { data }), 'period-locked', method);
  }));
  const [after, points, copies, locks] = await Promise.all([
    get(reader), report(reader, testId),
    Promise.all(stations.map(copy)),
    Promise.all(stations.map(p => call(p, 'listPeriodLocks'))),
  ]);
  assert.deepEqual(points, original);
  assert.deepEqual(after.signatures, [signature]);
  assert.equal(after.signature_stale, false);
  assert.deepEqual(after, { ...before, signatures: [signature] });
  for (const saved of copies) assert.deepEqual(saved, signed);
  for (const rows of locks) assert.deepEqual(rows.filter(r => r.ym === ym), [locked]);
  return {
    ym, tests: tests.length, rows: before.rows.length, totals: before.totals, pending,
    acknowledgedPending: Boolean(pending), staleAcknowledgementBlocked: true, conclusion: signature.conclusion,
    checkedStatistics: before.rows.length, signatures: after.signatures.length,
    signatureStale: after.signature_stale, rejectedOldSignature: true, earlyLockWarned: true, locked: true,
    rejectedDuplicateLock: true, rejectedAfterLock: { add: techs.length, void: techs.length, note: techs.length },
    signedCopiesMatched: copies.length, viewerChecked: Boolean(viewer), differentMonthBlocked: true,
  };
}

