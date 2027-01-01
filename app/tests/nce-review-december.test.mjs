// Hồi quy hồ sơ NCE ngày 24/12/2026 trên SQLite trong bộ nhớ.
import { createRequire } from 'node:module';
import { makeOperationalQc } from './helpers/operational-fixture.mjs';
import { ensureUser, must, releaseWith, createIqcNce, validTechnicalAssessment, reviewedInput } from './helpers/nce-flow.mjs';
import { confirmLock } from './helpers/confirm-lock.mjs';
const req = createRequire(import.meta.url);
const from = path => req('../../app-dist/main/' + path + '.js');
const { openDatabase } = from('db/open-database');
const { createConfigHandlers } = from('ipc/config-handlers');
const { createEntryHandlers } = from('ipc/entry-handlers');
const { createNceHandlers } = from('ipc/nce-handlers');
const { createWestgardHandlers } = from('ipc/westgard-handlers');
const { createReportHandlers } = from('ipc/report-handlers');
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
  const w = createWestgardHandlers(db), report = createReportHandlers(db);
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
  return { db, c, e, n, w, testId, report, op, instrumentId, put, create, release, write, attempt, patch, close };
}

test('Xác minh IQC một điểm lưu được nháp, chặn chốt sai và yêu cầu căn cứ khi nhập ngoài', t => {
  const { put, create, n, write, attempt } = setup(t);
  put(1, 107); put(2, 100);
  const d = create(1);
  const command = 'recordNceTechnicalAssessment';
  const incomplete = { ...validTechnicalAssessment, metricMode: 'calculated', errorNature: 'systematic', technicalConclusion: '', correctiveEvidence: '' };
  const first = write(command, d, { draft: true, assessment: incomplete });
  assert.equal(first.decisions.length, 0);
  assert.equal(attempt(command, d, { draft: true, assessment: incomplete }).error.code, 'stale');
  const reopened = n.getNce(d.record.id, actor);
  assert.equal(reopened.technical_draft.assessment.verificationMethod, incomplete.verificationMethod);
  assert.ok(reopened.missing.some(m => m.code === 'technical-draft'));
  assert.equal(attempt('releaseNce', reopened, { release: { rerun: run(2), reason: 'Kiểm tra điều kiện cho phép hoạt động' } }).error.code, 'gate');
  const data = { ...validTechnicalAssessment, errorNature: 'systematic', metricMode: 'calculated',
    unit: '%', tea: 8, teaSource: 'SOP 01', stableBias: 0, incidentBias: 7, sd: 2, sdSource: 'QC đích', sampleCount: 5, observedDispersion: 0.7 };
  assert.equal(attempt(command, reopened, { assessment: data }).error.code, 'technical-insufficient');
  assert.equal(attempt(command, reopened, { assessment: { ...data, metricMode: 'not_applicable' } }).error.code, 'technical-systematic-metrics');
  const outside = { ...data, dispersionMode: 'external', evidenceKey: reopened.technical_prefill.evidenceKey, biasSource: 'Phiếu xác minh 123' };
  assert.equal(attempt(command, reopened, { assessment: outside }).error.code, 'technical-dispersion-source');
  assert.equal(attempt(command, reopened, { assessment: { ...outside, sampleCount: 1 } }).error.code, 'technical-sample-count');
  const assessment = { ...outside, dispersionSource: 'Phiếu xác minh 123, 5 điểm cùng mức' };
  const done = write(command, reopened, { assessment });
  assert.equal(done.technical_draft, null);
  assert.equal(done.decisions.length, 1);
  const saved = JSON.parse(done.decisions[0].payload_json);
  assert.equal(saved.reObs, 0.35);
  assert.equal(saved.dispersionSource, assessment.dispersionSource);
  assert.ok(!done.missing.some(m => m.code.startsWith('technical-')));
  const again = write(command, done, { draft: true, assessment });
  assert.ok(again.missing.some(m => m.code === 'technical-draft'), 'bản nháp mới không được dùng quyết định cũ để qua cổng');
});

test('N01: 2of3-2s dùng đúng hai điểm vượt ngưỡng, rà soát cả lần đạt xen giữa', t => {
  const { put, w, create, testId } = setup(t);
  must(w.saveRuleAction(testId, '2of3-2s', 'reject', actor));
  for (let day = 1; day <= 4; day++) { put(day, day % 2 ? 100 : 105); put(day, 100, 2); }
  const d = create(4);
  assert.deepEqual(d.suspect_window.last_accepted, run(1));
  assert.deepEqual(d.suspect_window.onset, run(2));
  assert.deepEqual(d.suspect_window.runs, [run(2), run(3), run(4)]);
  assert.equal(d.technical_prefill.incidentCount, 2);
  assert.equal(d.technical_prefill.incidentBias, 5);
});

test('N02: thay căn cứ giữ kết quả cần xác nhận của người đủ quyền và kiểm lại khi nộp, duyệt', t => {
  const { db, put, create, release, patch, write, attempt } = setup(t);
  put(2, 107); put(3, 100);
  let d = patch(release(create(2), 3), low);
  const change = { patch: { containmentNote: 'Đã giữ toàn bộ kết quả ca sáng, đã báo trưởng ca.' } };
  assert.equal(attempt('updateNce', d, { patch: { holdResults: false, containmentNote: '' } }).error.code, 'hold-iqc');
  assert.equal(attempt('updateNce', d, change).error.code, 'confirm-containment');
  d = write('updateNce', d, { ...change, confirmContainment: true });
  assert.ok(JSON.parse(d.revisions.at(-1).changes_json).confirmContainment);
  const setHold = db.prepare('UPDATE nce_records SET hold_results=? WHERE id=?');
  setHold.run(0, d.record.id);
  assert.equal(attempt('submitNce', d).error.code, 'gate');
  setHold.run(1, d.record.id);
  d = write('submitNce', d);
  setHold.run(0, d.record.id);
  assert.equal(attempt('approveNce', d, {}, reviewer).error.code, 'gate');
});

test('N03: chỉ gắn lần hỏng bổ sung trước mốc khôi phục và buộc đánh giá lại', t => {
  const { db, put, create, release, patch, n, attempt, write } = setup(t);
  put(2, 107); put(4, 100);
  let d = write('submitNce', patch(release(create(2), 4), low));
  put(3, 107); put(5, 107);
  assert.equal(attempt('approveNce', d, {}, reviewer).error.code, 'gate');
  d = write('returnNce', d, { note: 'Bổ sung lần chạy còn thiếu' }, reviewer);
  assert.equal(attempt('submitNce', d).error.code, 'gate');
  const queue = n.listNceQueue();
  assert.equal(queue.find(r => r.date === run(3).date).attach_to.id, d.record.id);
  assert.equal(queue.find(r => r.date === run(5).date).attach_to, null);
  assert.equal(attempt('attachNceRun', d, { run: run(5) }).error.code, 'run-after-release');
  d = write('attachNceRun', d, { run: run(3) });
  for (const code of ['tier-capa-required', 'technical-late', 'patient-late']) assert.ok(d.missing.some(m => m.code === code));
  d = write('recordNceTechnicalAssessment', d, { assessment: validTechnicalAssessment });
  d = write('recordNcePatientImpact', d, { impact: { outcome: 'not_reported', description: 'Kiểm lại toàn bộ kết quả đã giữ', resultCount: 1, heldCount: 1, heldHandling: 'Chạy lại các mẫu đang giữ sau khi QC đạt' } });
  assert.ok(!d.missing.some(m => m.code.startsWith('recheck-') || m.code.endsWith('-late')));
  assert.deepEqual(db.prepare('SELECT date FROM nce_cuts').all().map(r => r.date), [run(4).date]);
});

const action = { kind: 'corrective', description: 'Thực hiện hành động khắc phục', ownerUserId: actor.userId, dueDate: run(10).date };
const review = { result: 'ineffective', reviewedAt: run(9).date, evidence: 'Vẫn còn sai số, cần xử lý thêm', residualSeverity: 1, residualProbability: 1, residualLevel: 'low', residualBasis: 'Đã thực hiện khắc phục' };
test('N04, N09: không lùi ngày, hạ tầng hay bỏ qua hành động bổ sung sau đánh giá không hiệu quả', t => {
  const { put, create, release, patch, write, attempt, close } = setup(t);
  put(2, 107); put(3, 100);
  let d = patch(release(create(2), 3), { ...low, tier: 'capa', causeStatus: 'identified', causeCategory: 'other', causeText: 'Thiết bị sai số ngẫu nhiên', effectivenessCriteria: 'Không còn vi phạm sau khắc phục' });
  const complete = (d, day) => {
    const updated = write('addNceAction', d, { action });
    return write('completeNceAction', updated, { actionId: updated.actions.find(a => a.status === 'open').id, doneAt: run(day).date, evidence: 'Đã xác nhận kết quả' });
  };
  d = write('reviewNceEffectiveness', complete(d, 5), { review });
  const effective = { ...review, result: 'effective', observationReason: 'SOP thử nghiệm cho phép đối chiếu thêm nhật ký giám sát', reviewedAt: run(11).date };
  assert.equal(attempt('reviewNceEffectiveness', d, { review: { ...effective, reviewedAt: run(7).date } }).error.code, 'review-before-previous');
  assert.equal(attempt('reviewNceEffectiveness', d, { review: effective }).error.code, 'review-new-action');
  assert.equal(attempt('updateNce', d, { patch: low }).error.code, 'tier-capa-required');
  assert.equal(attempt('submitNce', d).error.code, 'gate');
  assert.equal(close(write('reviewNceEffectiveness', complete(d, 10), { review: effective })).record.status, 'closed');
});

test('N05: mốc đặt trước kỳ khoá mà đổi kết luận của kỳ đó thì bị chặn từ bước xem trước', t => {
  const { put, w, create, report, release, e, testId, db, n } = setup(t);
  must(w.saveRuleAction(testId, '2of3-2s', 'reject', actor)); must(w.saveRuleAction(testId, '2-2s', 'inactive', actor));
  // Lần 01/10 bị loại nhờ bằng chứng 29/09. Mốc ở 30/09 tách hai lần này.
  put(29, 107); put(30, 100); put('2026-10-01', 105);
  const d = create(29);
  must(confirmLock(report, { ym: '2026-10', note: 'Khoá hồ sơ tháng 10' }, actor));
  const preview = must(n.previewNceRelease({ data: { id: d.record.id, rerun: run(30) } }));
  assert.equal(preview.problems[0].code, 'period-locked');
  assert.throws(() => release(d, 30), /period-locked/);
  assert.equal(e.queryPoints(testId, 1).find(p => p.date === '2026-10-01').verdict, 'rej');
  assert.equal(db.prepare('SELECT COUNT(*) n FROM nce_cuts').get().n, 0);
});

test('N07: lô song song trùng ngày và mã được lưu riêng khi xem trước, cho chạy và kiểm lại', t => {
  const { put, create, release, n, testId, c, op, close, patch } = setup(t);
  const next = must(c.saveLot({ data: { level: 1, lotNo: 'B1' } }, actor));
  must(c.createLotTransition({ data: { panelId: op.panelId, fromLotId: op.lotIds[0], toLotId: next.id, startDate: run(1).date, status: 'active', criteria: [{ testId, level: 1, mean: 100, sd: 2 }] } }, actor));
  put(2, 107); put(2, 100, 1, 'B1'); put(3, 100); put(3, 100, 1, 'B1');
  const d = create(2);
  const preview = must(n.previewNceRelease({ data: { id: d.record.id, rerun: run(3) } }));
  assert.deepEqual(preview.points.map(p => p.lot), ['A1']);
  assert.deepEqual(preview.problems, []);
  const released = release(d, 3);
  assert.equal(JSON.parse(released.runs.find(r => r.role === 'rerun').snapshot_json).points.length, 2);
  assert.equal(close(patch(released, low)).record.status, 'closed');
});

test('N03, N07: chuyển lô trước xác minh vẫn phải xử lý lần hỏng nhập bù của lô mới', t => {
  const { put, create, n, testId, c, op, patch, attempt, write } = setup(t);
  const lot = must(c.saveLot({ data: { level: 1, lotNo: 'B1' } }, actor));
  const data = { panelId: op.panelId, fromLotId: op.lotIds[0], toLotId: lot.id, startDate: run(1).date, criteria: [{ testId, level: 1, mean: 100, sd: 2 }] };
  const { id } = must(c.createLotTransition({ data: { ...data, status: 'active' } }, actor));
  for (let i = 1; i <= 10; i++) put(i, 100, 1, 'B1');
  put(11, 107);
  const d = create(11);
  must(c.createLotTransition({ id, data: { ...data, status: 'accepted' } }, actor));
  put(13, 100, 1, 'B1');
  const released = patch(releaseWith(n, actor, d, run(13), { lotChangeNote: 'Đã duyệt chuyển lô M1' }), low);
  put(12, 107, 1, 'B1');
  assert.match(attempt('submitNce', released).error.message, /12\/09\/2026/);
  const saved = write('attachNceRun', released, { run: run(12) });
  assert.ok(saved.missing.some(p => p.code === 'technical-late'));
  assert.ok(!saved.missing.some(p => p.code === 'recheck-rerun-unattached-failure'));
});

test('N08: ngày đính chính không được trước ngày chạy trong ảnh chụp EQA', t => {
  const { db, n, testId, attempt } = setup(t);
  const eqa = from('ipc/eqa-handlers').createEqaHandlers(db);
  const input = { round: { program: 'VEQAS', provider: 'Trung tâm', programCode: 'BC', unitCode: '100', year: 2026, round: 'ĐỢT 01', reportDate: run(4).date },
    rows: [{ code: 'GLUC', instrument: 'Máy thử', sample: 'M1', unit: 'mmol/L', result: 8.5, assigned: 5, sigmaP: 1, zProvider: 3.5, peer: {} }],
    source: 'pdf', mappings: [{ code: 'GLUC', instrument: 'Máy thử', testId }] };
  const id = must(eqa.importEqaRound({ data: input }, actor)).results[0].id;
  const source = { source: 'eqa', eqaResultId: id, expectedEqaFingerprint: eqa.getEqaCorrectiveEvidence({ resultId: id }).fingerprint,
    eqaRunDate: run(3).date, description: 'Kết quả ngoại kiểm không đáp ứng tiêu chí.', correction: 'Đã đối chiếu báo cáo và dữ liệu gốc.', holdResults: false, ownerUserId: actor.userId };
  const create = day => n.createNce({ data: { ...source, detectedAt: run(day).date } }, actor);
  assert.equal(create(2).error.code, 'eqa-run-date');
  const d = must(create(4));
  const correct = day => attempt('updateNce', d, { detectedAtCorrection: { detectedAt: run(day).date, reason: 'Đã đối chiếu nhật ký gốc' } });
  assert.equal(correct(2).error.code, 'eqa-run-date');
  assert.equal(must(correct(3)).record.detected_at, run(3).date);
});

test('N10: hồ sơ thiếu mức không thu hẹp yêu cầu mức của lần đạt cuối', t => {
  const { put, create, n, db } = setup(t);
  put(1, 100); put(1, 100, 2); put(2, 100); put(3, 107);
  const d = create(3);
  assert.deepEqual(d.suspect_window.last_accepted, run(1));
  assert.equal(d.technical_prefill.sampleCount, null);
  assert.equal(d.technical_prefill.stableCount, 1);
  const snapshot = JSON.parse(d.runs[0].snapshot_json);
  delete snapshot.design;
  db.prepare('UPDATE nce_runs SET snapshot_json=?').run(JSON.stringify(snapshot));
  assert.deepEqual(n.getNce(d.record.id, actor).suspect_window.last_accepted, run(1));
});

test('N11, N14: huỷ hồ sơ sau khi dừng Panel trả việc lại hàng chờ và ngừng đếm hành động đã huỷ', t => {
  const { put, create, n, c, instrumentId, op, testId, report, write } = setup(t);
  put(1, 107); put(1, 100, 2);
  const off = () => c.savePanel({ id: op.panelId, data: { name: 'Panel ngừng hoạt động', instrumentId, active: false, testIds: [testId] } }, actor);
  assert.equal(off().error.code, 'pending-rejected-runs');
  const d = write('addNceAction', create(1), { action });
  must(off());
  const cancelled = write('cancelNce', d, { reason: 'Lập nhầm loại hồ sơ, cần lập lại' });
  assert.equal(cancelled.actions[0].status, 'cancelled');
  assert.match(cancelled.actions[0].cancel_reason, /Lập nhầm/);
  assert.equal(cancelled.record.open_actions, 0);
  assert.equal(cancelled.record.overdue_actions, 0);
  assert.equal(from('domain/nce/presentation').filterNceRecords(n.listNce(), 'overdue', actor.userId).length, 0);
  assert.equal(n.listNceQueue()[0].record, null);
  assert.equal(report.getQcMonthlyReview('2026-09').pending_runs.length, 1);
  const replacement = create(1);
  assert.equal(n.listNceQueue()[0].record.id, replacement.record.id);
});

test('N12: đã trả và rà soát đòi số nguyên dương', t => {
  const { put, create, attempt } = setup(t);
  put(1, 107);
  const d = create(1);
  const record = resultCount => attempt('recordNcePatientImpact', d, { impact: { outcome: 'reported_no_impact', resultCount, description: 'Đã trả và rà soát kết quả' } });
  for (const count of [0, -1, 0.5, true]) assert.equal(record(count).error.code, 'invalid-count');
  assert.equal(record(1).ok, true);
});

test('N13: mã LIS 1 và 01 là hai lần chạy độc lập', t => {
  const { put, create, n, release, close, patch } = setup(t);
  put(2, 107); put(2, 108, 1, undefined, '01'); put(3, 100);
  const d = create(2);
  assert.deepEqual(n.listNceQueue().map(r => [r.run_id, !!r.record]), [['1', true], ['01', false]]);
  close(patch(release(d, 3), low));
  assert.deepEqual(n.listNceQueue().map(r => r.run_id), ['01']);
});

test('N15: điểm mới cùng ngày và mã được lập hồ sơ bổ sung, giữ nguyên hồ sơ đã ký', t => {
  const { put, create, n, release, close, patch, db, testId } = setup(t);
  put(2, 107); put(3, 100);
  const prior = close(patch(release(create(2), 3), low));
  const late = put(2, 108, 2);
  assert.ok(!from('db/nce-repository').nceResolvedPointIds(db, testId).includes(late.id));
  assert.deepEqual(n.listNceQueue()[0].rejected_levels.map(l => l.level), [2]);
  const extra = create(2);
  assert.equal(JSON.parse(extra.revisions[0].changes_json).supplements, prior.record.nce_id);
  assert.equal(n.listNceQueue()[0].record.id, extra.record.id);
  assert.throws(() => create(2), /run-has-record/);
  assert.equal(n.getNce(prior.record.id, actor).runs[0].snapshot_json, prior.runs[0].snapshot_json);
});

test('N15: gắn điểm mới vào sự cố khác cũng giữ liên kết tới hồ sơ đã ký', t => {
  const { put, create, release, close, patch, write, n } = setup(t);
  put(2, 107); put(3, 100);
  const signed = close(patch(release(create(2), 3), low));
  put(1, 107);
  const earlier = create(1);
  put(2, 108, 2);
  const attached = write('attachNceRun', earlier, { run: run(2) });
  assert.equal(JSON.parse(attached.revisions.at(-1).changes_json).supplements, signed.record.nce_id);
  assert.equal(n.getNce(signed.record.id, actor).record.row_version, signed.record.row_version);
});

test('Mức đạt nhập sau duyệt vẫn bị loại theo lần và cần hồ sơ bổ sung để giải phóng Sigma', t => {
  const { put, create, release, close, patch, db, testId, n, report, write, attempt } = setup(t);
  const sigma = from('ipc/sigma-handlers').createSigmaHandlers(db);
  const cohorts = () => sigma.listCohorts(testId, '2026-09', [1, 2])
    .map(c => [c.level, c.n, c.status, c.excluded.resolved, c.outOfControl.unresolved]);
  const month = () => report.getQcMonthlyReview('2026-09');
  for (let day = 0; day <= 28; day++) {
    const date = day || '2026-08-31';
    put(date, day % 2 ? 99 : 101);
    put(date, day % 2 ? 101 : 99, 2);
  }
  put(29, 108);
  put(30, 100); put(30, 100, 2);
  const prior = close(patch(release(create(29), 30), low));
  assert.deepEqual(cohorts(), [[1, 30, 'eligible', 1, 0], [2, 30, 'eligible', 0, 0]]);
  assert.deepEqual(n.listNceQueue(), []);
  const late = put(29, 100, 2);
  assert.deepEqual(cohorts(), [[1, 30, 'eligible', 1, 0], [2, 31, 'out-of-control', 0, 1]]);
  const [pending] = n.listNceQueue();
  assert.equal(pending.record, null);
  assert.deepEqual(pending.rejected_levels, [{ point_id: late.id, level: 2, lot: 'A2', rules: [], run_rejected_by: [1] }]);
  assert.deepEqual(month().pending_runs.map(r => [r.test_id, r.date, r.run_id]), [[testId, run(29).date, '1']]);
  assert.equal(report.lockPeriod({ data: { ym: '2026-09' } }, actor).error.code, 'period-open-items');
  const extra = create(29);
  assert.equal(JSON.parse(extra.revisions[0].changes_json).supplements, prior.record.nce_id);
  assert.equal(extra.recurrence, false);
  assert.equal(n.listNceQueue()[0].record.id, extra.record.id);
  assert.deepEqual(month().pending_runs, []);
  assert.equal(month().totals.nce_open, 1);
  const snapshot = JSON.parse(extra.runs[0].snapshot_json);
  assert.deepEqual(snapshot.points.map(p => [p.level, p.verdict]), [[1, 'rej'], [2, 'ok']]);
  assert.throws(() => create(29), /run-has-record/);
  const submitted = write('submitNce', patch(release(extra, 30), low));
  assert.equal(attempt('approveNce', submitted).ok, false);
  assert.equal(cohorts()[1][4], 1, 'chưa duyệt thì chưa loại khỏi số liệu Sigma');
  write('approveNce', submitted, {}, reviewer);
  assert.deepEqual(cohorts(), [[1, 30, 'eligible', 1, 0], [2, 30, 'eligible', 1, 0]]);
  assert.deepEqual(n.listNceQueue(), []);
  assert.deepEqual(month().pending_runs, []);
  assert.equal(month().totals.nce_open, 0);
  assert.throws(() => create(29), /run-has-record/);
  const old = n.getNce(prior.record.id, actor);
  assert.deepEqual(old.runs, prior.runs);
  assert.deepEqual(old.decisions, prior.decisions);
  assert.equal(old.record.row_version, prior.record.row_version);
  put('2026-10-01', 108);
  assert.equal(create('2026-10-01').recurrence, true, 'lần hỏng mới vẫn là tái diễn');
});

test('Mức cảnh báo bị loại theo lần chặn bỏ sót bằng chứng và có thể gắn bổ sung', t => {
  const { put, create, release, close, patch, n, write, w, testId } = setup(t);
  // Tắt luật liên mức để M2 chỉ cảnh báo, không tự vi phạm 2-2s cùng M1.
  must(w.saveRuleAction(testId, '2-2s', 'inactive', actor));
  put(2, 107); put(3, 100); put(3, 100, 2);
  const signed = close(patch(release(create(2), 3), low));
  put(1, 107);
  const earlier = create(1);
  const late = put(2, 105, 2);
  const row = n.listNceQueue().find(r => r.date === run(2).date);
  assert.equal(row.attach_to.id, earlier.record.id);
  assert.deepEqual(row.rejected_levels, [{ point_id: late.id, level: 2, lot: 'A2', rules: [], run_rejected_by: [1] }]);
  const preview = must(n.previewNceRelease({ data: { id: earlier.record.id, rerun: run(3) } }));
  assert.ok(preview.problems.some(p => p.code === 'rerun-unattached-failure'));
  const attached = write('attachNceRun', earlier, { run: run(2) });
  assert.equal(JSON.parse(attached.revisions.at(-1).changes_json).supplements, signed.record.nce_id);
  assert.equal(n.listNceQueue().find(r => r.date === run(2).date).record.id, attached.record.id);
  assert.throws(() => create(2), /run-has-record/);
});

test('Không mất việc bổ sung khi ngừng Panel và huỷ hồ sơ bổ sung', t => {
  const { put, create, release, close, patch, n, write, c, instrumentId, op, testId } = setup(t);
  put(1, 107); put(2, 100); put(2, 100, 2);
  close(patch(release(create(1), 2), low));
  const late = put(1, 100, 2);
  const off = () => c.savePanel({ id: op.panelId, data: { name: 'Tạm ngừng', instrumentId, active: false, testIds: [testId] } }, actor);
  assert.equal(off().error.code, 'pending-rejected-runs');
  const extra = create(1);
  must(off());
  assert.equal(n.listNceQueue()[0].record.id, extra.record.id);
  write('cancelNce', extra, { reason: 'Lập lại hồ sơ bổ sung theo phạm vi đã đối chiếu' });
  assert.equal(n.listNceQueue()[0].record, null);
  assert.equal(n.listNceQueue()[0].rejected_levels[0].point_id, late.id);
  const replacement = create(1);
  assert.equal(n.listNceQueue()[0].record.id, replacement.record.id);
});

test('Lô song song trùng ngày và mã không phát sinh việc bổ sung, huỷ điểm nhập muộn giữ nguyên hồ sơ gốc', t => {
  const { put, create, release, close, patch, n, c, e, db, op, testId } = setup(t);
  const next = must(c.saveLot({ data: { level: 2, lotNo: 'B2' } }, actor));
  must(c.createLotTransition({ data: { panelId: op.panelId, fromLotId: op.lotIds[1], toLotId: next.id,
    startDate: run(1).date, status: 'active', criteria: [{ testId, level: 2, mean: 100, sd: 2 }] } }, actor));
  const rejected = put(1, 107);
  put(2, 100); put(2, 100, 2);
  const signed = close(patch(release(create(1), 2), low));
  put(1, 100, 2, 'B2');
  assert.deepEqual(n.listNceQueue(), []);
  assert.throws(() => create(1), /run-has-record/);
  const late = put(1, 100, 2, 'A2');
  assert.deepEqual(n.listNceQueue()[0].rejected_levels.map(l => l.point_id), [late.id]);
  must(e.voidPoint({ data: { pointId: late.id, kind: 'data-entry', reason: 'Đối chiếu máy, nhập nhầm lần chạy' } }, actor));
  assert.deepEqual(n.listNceQueue(), []);
  assert.deepEqual(from('db/nce-repository').nceResolvedPointIds(db, testId), [rejected.id]);
  assert.deepEqual(n.getNce(signed.record.id, actor).runs, signed.runs);
});
