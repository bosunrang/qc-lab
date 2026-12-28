// Hồi quy hồ sơ NCE phạm vi bệnh nhân và QC xác minh trên SQLite trong bộ nhớ.
import { createRequire } from 'node:module';
import { makeOperationalQc } from './helpers/operational-fixture.mjs';
import { ensureUser, must, releaseWith, createIqcNce, releaseByVerificationRun, recordTechnicalAssessment, reviewedInput } from './helpers/nce-flow.mjs';
const req = createRequire(import.meta.url);
const from = path => req('../../app-dist/main/' + path + '.js');
const { openDatabase } = from('db/open-database');
const { createConfigHandlers } = from('ipc/config-handlers');
const { createEntryHandlers } = from('ipc/entry-handlers');
const { createNceHandlers } = from('ipc/nce-handlers');
const actor = { userId: 'a', username: 'a', name: 'Người lập', role: 'admin', clientId: 'test' };
const reviewer = { ...actor, userId: 'b', username: 'b', name: 'Người duyệt' };
const run = (day, runId = '1') => ({ date: typeof day === 'number' ? '2026-09-' + String(day).padStart(2, '0') : day, runId });
const ref = d => ({ id: d.record.id, expectedVersion: d.record.row_version });
const low = { tier: 'low', tierReason: 'Đã kiểm tra số liệu toàn bộ', riskSeverity: 1, riskProbability: 1, riskLevel: 'low', riskBasis: 'Căn cứ SOP mẫu' };
import test from 'node:test';
import assert from 'node:assert/strict';

function setup(t) {
  const db = openDatabase(':memory:');
  t.after(() => db.close());
  const c = createConfigHandlers(db), e = createEntryHandlers(db), n = createNceHandlers(db);
  ensureUser(db, actor);
  ensureUser(db, reviewer);
  const instrumentId = must(c.saveInstrument({ data: { name: 'Máy thử' } }, actor)).id;
  const testId = must(c.saveTest({ data: { name: 'Glucose', instrumentId } }, actor)).id;
  const op = makeOperationalQc(db, { testId, instrumentId, assignments: [{ level: 1, lotNo: 'A1' }, { level: 2, lotNo: 'A2' }] });
  for (const level of [1, 2]) must(c.saveTestLevel({ testId, data: { level, qcLotId: op.lotIds[level - 1], mean: 100, sd: 2 } }, actor));
  const put = (day, val, level = 1, lotNo, runId = '1') => must(e.addPoint({ data: { testId, level, ...run(day, runId), val, lotNo, retroReason: 'Đối chiếu nhật ký vận hành' } }, actor));
  const create = day => createIqcNce(n, actor, testId, run(day));
  const release = (d, day) => releaseWith(n, actor, d, run(day));
  const attempt = (key, d, data = {}, who = actor) => n[key]({ data: reviewedInput(n, d, data) }, who);
  const write = (key, d, data, who) => must(attempt(key, d, data, who), key);
  const patch = (d, changes) => write('updateNce', d, { patch: changes });
  const close = d => write('approveNce', write('submitNce', d), {}, reviewer);
  return { db, c, e, n, testId, op, put, create, release, write, attempt, patch, close };
}

const impact = { outcome: 'not_reported', description: 'Đã đối chiếu phạm vi giữ kết quả mới', resultCount: 0, heldCount: 0 };
const confirmation = d => ({ release: { reason: 'Đã kiểm tra đủ mức và giá trị QC theo SOP', confirmEvidence: d.rerun_review.fingerprint } });

test('10 · Không có lần đạt trước đó, nhập lùi một lần thiếu mức vẫn phải rà soát lại', t => {
  const { n, put, create, release, patch, close, write, attempt } = setup(t);
  put(3, 107); put(4, 100);
  const d = patch(release(create(3), 4), low);
  const coverage = JSON.parse(d.decisions.find(row => row.type === 'patient_impact').payload_json).coverage;
  assert.equal(coverage.lastAccepted, null);
  assert.deepEqual(coverage.firstRun, run(3));
  put(2, 100);
  const current = n.getNce(d.record.id, actor);
  assert.ok(current.missing.some(m => m.code === 'patient-impact-start'));
  assert.equal(attempt('submitNce', d).error.code, 'gate');
  const amended = write('recordNcePatientImpact', current, { impact });
  assert.deepEqual(JSON.parse(amended.decisions.at(-1).payload_json).coverage.reviewedRuns, [run(2), run(3)]);
  assert.equal(close(amended).record.status, 'closed');
});

for (const first of [1, 2]) test('12 · Bổ sung điểm vào cùng lần khởi đầu, mức đầu tiên M' + first, t => {
  const { n, put, create, write, attempt, release, patch, close } = setup(t);
  const second = 3 - first;
  put(1, 107, first);
  const d = create(1);
  put(1, 109, second); put(2, 100, first);
  const preview = () => must(n.previewNceRelease({ data: { ...ref(d), rerun: run(2) } }));
  assert.ok(preview().problems.some(p => p.code === 'rerun-trigger-additions'));
  assert.match(attempt('releaseNce', d, { release: { reason: 'QC đã chạy lại', rerun: run(2) } }).error.message, /Lần khởi đầu có thêm/);
  const current = n.getNce(d.record.id, actor);
  assert.deepEqual(current.trigger_additions.points.map(p => p.level), [second]);
  assert.equal(attempt('attachNceRun', d, { run: run(1), confirmTrigger: 'cũ' }).error.code, 'stale');
  const updated = write('attachNceRun', d, { run: run(1), confirmTrigger: current.trigger_additions.fingerprint });
  assert.equal(updated.trigger_additions, undefined);
  const [before, after] = JSON.parse(updated.revisions.at(-1).changes_json).triggerEvidence;
  assert.equal(before.points.length, 1); assert.equal(after.points.length, 2);
  assert.ok(preview().problems.some(p => p.code === 'rerun-missing-level'));
  put(2, 100, second);
  assert.equal(preview().ok, true);
  assert.equal(close(patch(release(updated, 2), low)).record.status, 'closed');
  assert.equal(n.listNceQueue().length, 0);
});

test('12 · Mức nhập thêm trong khi chờ duyệt buộc trả hồ sơ và đánh giá lại trước khi đóng', t => {
  const { n, put, create, write, attempt, release, patch, close } = setup(t);
  put(1, 107); put(2, 100); put(2, 100, 2);
  const pending = write('submitNce', patch(release(create(1), 2), low));
  put(1, 109, 2);
  assert.match(attempt('approveNce', pending, {}, reviewer).error.message, /Lần khởi đầu có thêm/);
  const returned = write('returnNce', pending, { note: 'Đã bổ sung mức QC vào lần khởi đầu' }, reviewer);
  let d = write('attachNceRun', returned, { run: run(1), confirmTrigger: returned.trigger_additions.fingerprint });
  assert.ok(d.missing.some(m => m.code === 'technical-late'));
  assert.ok(d.missing.some(m => m.code === 'patient-late'));
  assert.equal(attempt('submitNce', d).error.code, 'gate');
  d = recordTechnicalAssessment(n, actor, d);
  d = write('recordNcePatientImpact', d, { impact });
  assert.equal(close(d).record.status, 'closed');
});

test('12–13 · Mức xác minh nhập bù sau khi ký phải được xác nhận trước khi dùng làm bằng chứng', t => {
  const { n, put, create, release, patch, write, attempt, close } = setup(t);
  put(1, 107); put(2, 100);
  const released = patch(release(create(1), 2), low);
  put(1, 109, 2);
  const issue = n.getNce(released.record.id, actor);
  let d = write('attachNceRun', issue, { run: run(1), confirmTrigger: issue.trigger_additions.fingerprint });
  assert.ok(d.missing.some(m => m.code === 'recheck-rerun-missing-level'));
  put(2, 100, 2);
  d = recordTechnicalAssessment(n, actor, d);
  d = write('recordNcePatientImpact', d, { impact });
  assert.ok(d.rerun_review.can_confirm);
  assert.equal(attempt('submitNce', d).error.code, 'gate');
  const confirmed = write('releaseNce', d, confirmation(d));
  assert.deepEqual(confirmed.rerun_confirmation.points.map(p => p.level), [1, 2]);
  assert.equal(close(confirmed).record.status, 'closed');
});

test('13 · Huỷ điểm bổ sung đã ký chặn nộp và đòi xác nhận đủ quyền, giữ nguyên bản gốc', t => {
  const { n, db, e, put, create, release, patch, attempt, write, close } = setup(t);
  put(1, 107); put(2, 100); put(2, 100, 2);
  const d = patch(release(create(1), 2), low);
  const signed = d.runs.find(r => r.role === 'rerun');
  const id = JSON.parse(signed.snapshot_json).points.find(p => p.level === 2).pointId;
  must(e.voidPoint({ data: { pointId: id, reason: 'Nhập nhầm mức 2 của mẫu xác minh này', kind: 'data-entry', openNce: false } }, actor));
  const current = n.getNce(d.record.id, actor);
  assert.ok(current.rerun_review.can_confirm);
  assert.match(attempt('submitNce', d).error.message, /M2/);
  const tech = { ...actor, role: 'technician', userId: 'tech' };
  ensureUser(db, tech);
  assert.equal(attempt('releaseNce', current, confirmation(current), tech).error.code, 'forbidden-release');
  assert.equal(attempt('releaseNce', current, { release: { ...confirmation(current).release, confirmEvidence: 'cũ' } }).error.code, 'stale');
  const updated = write('releaseNce', current, confirmation(current));
  assert.equal(updated.rerun_review, undefined);
  assert.equal(updated.runs.find(r => r.role === 'rerun').snapshot_json, signed.snapshot_json);
  assert.equal(updated.decisions.filter(d => d.type === 'release').length, 1);
  assert.ok(JSON.parse(updated.revisions.at(-1).changes_json).rerunEvidence[1].points.some(p => p.pointId === id && p.voided));
  assert.equal(close(updated).record.status, 'closed');
});

test('14 · Thêm mức M3 không làm mất hiệu lực bằng chứng hiệu chuẩn M1 và M2 đã ký', t => {
  const { n, c, op, put, testId } = setup(t);
  put(1, 100); put(1, 100, 2);
  const d = releaseByVerificationRun(n, actor, testId, run(1));
  const lot = must(c.saveLot({ data: { level: 3, lotNo: 'A3', groupId: op.groupId } }, actor));
  must(c.saveTestLevel({ testId, data: { level: 3, qcLotId: lot.id, mean: 100, sd: 2 } }, actor));
  const problems = () => n.getNce(d.record.id, actor).missing.filter(m => m.code.startsWith('recheck-'));
  assert.deepEqual(problems(), []);
  put(1, 100, 3);
  assert.deepEqual(problems(), []);
});

for (const source of ['calibration', 'other']) test('15 · Không dùng cắt chuỗi thay QC đạt, giữ bằng chứng khi xác nhận mốc cho nguồn ' + source, t => {
  const { n, put, create, testId, attempt } = setup(t);
  for (const day of [1, 2]) { put(day, 105); put(day, 100, 2); }
  const d = must(n.createNce({ data: {
    source, testId, description: 'Lệch hiệu chuẩn, đã hiệu chuẩn lại', correction: 'Hiệu chuẩn lại',
    holdResults: true, detectedAt: run(2).date, ownerUserId: actor.userId,
  } }, actor));
  const preview = () => must(n.previewNceRelease({ data: { ...ref(d), rerun: run(2) } }));
  const release = { reason: 'Hiệu chuẩn lại và chạy QC đạt', rerun: run(2) };
  assert.ok(preview().problems.some(p => p.code === 'rerun-unrecorded-failure'));
  assert.match(attempt('releaseNce', d, { release }).error.message, /hồ sơ IQC/);
  assert.equal(n.listNceQueue().length, 1);
  const linked = create(2);
  const checked = preview();
  assert.ok(checked.ok);
  assert.ok(checked.warnings.some(w => w.message.includes(linked.record.nce_id)));
  if (source === 'calibration') {
    assert.throws(() => releaseWith(n, actor, d, run(2), { confirmCut: checked.cut_fingerprint }), /vẫn bị loại/);
    assert.equal(n.getNce(d.record.id, actor).record.status, 'open');
    put(3, 100); put(3, 100, 2);
    const ready = n.getNce(d.record.id, actor);
    assert.equal(releaseWith(n, actor, ready, run(3)).record.status, 'released');
    assert.ok(n.listNceQueue().some(row => row.record?.id === linked.record.id));
    return;
  }
  const signed = releaseWith(n, actor, d, run(2), { confirmCut: checked.cut_fingerprint });
  const effects = JSON.parse(signed.decisions.at(-1).payload_json).cutEffects;
  assert.equal(effects.length, 2);
  assert.ok(effects.every(effect => effect.recordId === linked.record.id));
  assert.ok(effects.some(effect => effect.before === 'rej' && effect.after === 'warn'));
  assert.ok(n.listNceQueue().some(row => row.record?.id === linked.record.id));
});
