// Đối chiếu cổng phê duyệt, huỷ, đính chính hành động và ma trận nguy cơ.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import { makeOperationalQc } from './helpers/operational-fixture.mjs';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createIqcNce, ensureUser, must, releaseWith, reviewedInput, validTechnicalAssessment as technical } from './helpers/nce-flow.mjs';

const require = createRequire(import.meta.url);
const from = path => require('../../app-dist/main/' + path + '.js');
const { openDatabase } = from('db/open-database');
const { createConfigHandlers } = from('ipc/config-handlers');
const { createEntryHandlers } = from('ipc/entry-handlers');
const { createNceHandlers } = from('ipc/nce-handlers');
const { patientImpactWorsened } = from('domain/nce/patient-impact');
const { actionCompletionCorrections, nceHistory } = from('domain/nce/presentation');
const admin = { userId: 'a', username: 'a', name: 'Người lập', role: 'admin', clientId: 'test' };
const sign = { ...admin, userId: 'b', username: 'b', name: 'Người duyệt', role: 'technician' };
const tech = { ...sign, userId: 'c', username: 'c', name: 'Kỹ thuật viên' };
const release = { ...sign, userId: 'd', username: 'd', name: 'Trưởng ca' };
const day = n => '2026-09-' + String(n).padStart(2, '0');
const run = n => ({ date: day(n), runId: '1' });
const low = { tier: 'low', tierReason: 'Đã đối chiếu toàn bộ số liệu', riskSeverity: 1, riskProbability: 1, riskLevel: 'low', riskBasis: 'Theo SOP thử nghiệm' };
const cause = { causeStatus: 'identified', causeCategory: 'instrument', causeText: 'Đã xác minh tắc đầu hút của máy' };
const review = { result: 'effective', observationReason: 'SOP thử nghiệm cho phép đối chiếu thêm nhật ký giám sát', reviewedAt: day(5), evidence: 'Đã đối chiếu theo tiêu chí đã đặt', residualSeverity: 1, residualProbability: 1, residualLevel: 'low', residualBasis: 'Theo ma trận SOP thử nghiệm' };
const action = { kind: 'corrective', description: 'Kiểm tra và làm sạch đầu hút', ownerUserId: tech.userId, dueDate: day(6) };
const correct = { mode: 'correct', reason: 'Đính chính theo nhật ký thực hiện' };
const matrix = { sopRef: 'SOP-QL-01 v1', levels: ['low', 'low', 'medium', 'high', 'high',
  'medium', 'medium', 'medium', 'high', 'high', 'medium', 'medium', 'high', 'high', 'critical',
  'high', 'high', 'high', 'critical', 'critical', 'high', 'high', 'critical', 'critical', 'critical'] };

function fixture(t, file = ':memory:') {
  const db = openDatabase(file);
  t.after(() => db.close());
  ensureUser(db, admin);
  ensureUser(db, sign, ['nce.approve']);
  ensureUser(db, tech);
  ensureUser(db, release, ['nce.release', 'nce.approve']);
  const c = createConfigHandlers(db), entry = createEntryHandlers(db), n = createNceHandlers(db);
  const instrumentId = must(c.saveInstrument({ data: { name: 'Máy A' } }, admin)).id;
  const testId = must(c.saveTest({ data: { name: 'Glucose', instrumentId } }, admin)).id;
  const op = makeOperationalQc(db, { testId, instrumentId, assignments: [{ level: 1, lotNo: 'L1' }] });
  must(c.saveTestLevel({ testId, data: { level: 1, qcLotId: op.lotIds[0], mean: 100, sd: 2 } }, admin));
  const put = (date, val) => must(entry.addPoint({ data: { testId, level: 1, ...run(date), val } }, admin));
  const attempt = (key, d, data = {}, who = admin) => n[key]({ data: reviewedInput(n, d, data) }, who);
  const write = (key, d, data, who) => must(attempt(key, d, data, who), key);
  const patch = (d, p, who) => write('updateNce', d, { patch: p }, who);
  const read = (d, who = admin) => n.getNce(d.record.id, who);
  const open = (owner = admin) => { put(2, 107); return createIqcNce(n, admin, testId, run(2), { ownerUserId: owner.userId }); };
  const released = owner => { const d = open(owner); put(3, 100); return releaseWith(n, admin, d, run(3)); };
  const complete = (date = 4) => {
    let d = patch(released(), { ...low, tier: 'capa', ...cause, effectivenessCriteria: 'Không tái diễn sau khắc phục' });
    d = write('addNceAction', d, { action });
    return write('completeNceAction', d, { actionId: d.actions[0].id, doneAt: day(date), evidence: 'Xác nhận sau vệ sinh' }, tech);
  };
  return { db, n, entry, instrumentId, testId, put, open, released, attempt, write, patch, read, complete };
}

for (const [field, role] of Object.entries({ cause: 'ghi nguyên nhân', risk: 'ghi nguy cơ', tier: 'chọn tầng', previousOwner: 'phụ trách' })) test('03 · Chặn người duyệt từng ' + role, t => {
  const { n, released, patch, write, read, attempt } = fixture(t);
  let d = released(field === 'previousOwner' ? sign : admin);
  d = patch(d, { ...low, ...(field === 'tier' ? { tier: '' } : {}), ownerUserId: admin.userId });
  if (field === 'cause') d = patch(d, cause, sign);
  if (field === 'risk') d = patch(d, { riskProbability: 2, riskBasis: 'Rà soát lại theo SOP' }, sign);
  if (field === 'tier') d = patch(d, { tier: 'low' }, sign);
  const pending = write('submitNce', d);
  assert.equal(read(pending, sign).can.approve, false);
  assert.equal(attempt('approveNce', pending, {}, sign).error.code, 'not-independent');
  must(n.saveNceConfig({ data: { ...n.getNceConfig(), separationException: { enabled: true, sopRef: 'SOP-PD-02' } } }, admin));
  const approved = write('approveNce', pending, {}, sign);
  const approval = JSON.parse(approved.decisions.at(-1).payload_json);
  assert.equal(approval.usedException, true);
  assert.equal(approval.sopRef, 'SOP-PD-02');
  assert.ok(approval.conflicts.includes(field === 'previousOwner' ? 'người từng phụ trách hồ sơ' : 'người ghi nội dung chuyên môn'));
});

for (const role of ['đính chính ngày phát hiện', 'gắn lần QC bị loại']) test('03 · Chặn người duyệt đã ' + role, t => {
  const { n, entry, put, open, write, patch, read, attempt } = fixture(t);
  let d = open();
  if (role === 'đính chính ngày phát hiện') {
    d = write('updateNce', d, { patch: {}, detectedAtCorrection: {
      detectedAt: day(3), reason: 'Đối chiếu ngày phát hiện với nhật ký vận hành',
    } }, release);
  } else {
    const point = put(3, 109);
    d = write('attachNceRun', d, { run: run(3) }, release);
    must(entry.voidPoint({ data: { pointId: point.id, reason: 'Đối chiếu lại bản in thấy nhập nhầm', kind: 'data-entry', openNce: false } }, admin));
    put(3, 100);
    const { fingerprint } = read(d).repeat_reviews[0];
    d = write('attachNceRun', d, { run: run(3), entryCorrection: { fingerprint, reason: 'Đã đối chiếu điểm thay thế với bản in' } });
  }
  put(4, 100);
  const pending = write('submitNce', patch(releaseWith(n, admin, d, run(4)), low));
  assert.equal(read(pending, release).can.approve, false);
  assert.equal(attempt('approveNce', pending, {}, release).error.code, 'not-independent');
  assert.equal(write('approveNce', pending, {}, sign).record.status, 'closed');
});

test('03 · Người chỉ bàn giao hành chính giữa hai tài khoản khác vẫn có thể duyệt', t => {
  const { released, patch, write } = fixture(t);
  const d = patch(patch(released(tech), low), { ownerUserId: admin.userId }, sign);
  assert.equal(write('approveNce', write('submitNce', d), {}, sign).record.status, 'closed');
});

test('08 · Thay đổi bất thường thiết bị sau khi cho hoạt động phải có quyền, căn cứ và người duyệt độc lập', t => {
  const { n, instrumentId, testId, put, write, patch, read, attempt } = fixture(t);
  put(3, 100);
  const ok = { status: 'ok', note: '' };
  const checklist = { maintenance: ok, instrument: ok, iqcHistory: ok };
  let d = must(n.createNce({ data: { source: 'instrument', instrumentId, testIds: [testId], detectedAt: day(2),
    ownerUserId: admin.userId, description: 'Tắc đường hút máy xét nghiệm', correction: 'Vệ sinh đường hút', holdResults: true,
  } }, admin));
  d = patch(d, { ...low, checklist });
  d = write('recordNcePatientImpact', d, { impact: { outcome: 'not_reported', heldCount: 0, resultCount: 0,
    description: 'Đã giữ kết quả và đối chiếu danh sách LIS', reviewBasis: 'Chưa phát hành kết quả trong khoảng rà soát' } });
  const decision = { release: { reason: 'Đã kiểm tra lại máy và QC sau vệ sinh', repairLog: { completed_at: day(2) + 'T13:00', runs: [] }, confirmInstrument: d.instrument_review.fingerprint } };
  assert.equal(attempt('releaseNce', d, decision, tech).error.code, 'forbidden-release');
  d = write('releaseNce', d, decision);
  const changed = { patch: { checklist: { ...checklist, maintenance: { status: 'abnormal', note: 'Quá hạn bảo trì' } } } };
  const confirmChecklist = 'Đã bảo trì bổ sung và đối chiếu kết quả dùng để xác minh máy';
  assert.equal(attempt('updateNce', d, changed, release).error.code, 'confirm-checklist');
  assert.equal(attempt('updateNce', d, { ...changed, confirmChecklist }, tech).error.code, 'forbidden-release');
  assert.equal(read(d).record.row_version, d.record.row_version);
  d = write('updateNce', d, { ...changed, confirmChecklist }, release);
  assert.deepEqual(JSON.parse(d.revisions.at(-1).changes_json).confirmChecklist, [null, confirmChecklist]);
  assert.equal(attempt('updateNce', d, { patch: { checklist } }, release).error.code, 'confirm-checklist');
  d = write('submitNce', d);
  assert.equal(attempt('approveNce', d, {}, release).error.code, 'not-independent');
  assert.equal(write('approveNce', d, {}, sign).record.status, 'closed');
});

for (const source of ['iqc', 'other']) test('09 · Không huỷ để bỏ nghĩa vụ với kết quả đã trả, nguồn ' + source, t => {
  const { n, open, attempt, write, read } = fixture(t);
  let d = source === 'iqc' ? open(tech) : must(n.createNce({ data: {
    source, description: 'Sự cố phát hành kết quả cần sửa báo cáo', correction: 'Rà soát quyết định trước đó',
    holdResults: true, detectedAt: day(2), ownerUserId: tech.userId,
  } }, admin));
  const impact = { outcome: 'reported_corrected', description: 'Đối chiếu hồ sơ đã trả', resultCount: 3, reviewedCount: 12, reference: 'BC-03', notified: 'Đã báo cho khoa lúc 10 giờ' };
  assert.equal(attempt('recordNcePatientImpact', d, { impact }, tech).error.code, 'forbidden-patient-impact');
  d = write('recordNcePatientImpact', d, { impact }, release);
  d = write('recordNcePatientImpact', d, { impact: { outcome: 'not_reported', description: 'Chưa trả kết quả khác', heldCount: 0, resultCount: 0 } }, release);
  d = write('addNceAction', d, { action });
  for (const who of [admin, tech, sign]) {
    const view = read(d, who);
    assert.equal(view.can.cancel, false);
    assert.match(view.cancel_block, /bị ảnh hưởng/);
    assert.equal(attempt('cancelNce', d, { reason: 'Hồ sơ được cho là lập nhầm' }, who).error.code, 'cancel-patient-impact');
  }
  assert.equal(read(d).actions[0].status, 'open');
  assert.equal(read(d).record.row_version, d.record.row_version);
  assert.equal(read(d).record.status, 'open');
  if (source === 'iqc') assert.equal(n.listNceQueue()[0].record.id, d.record.id);
});

test('09 · Huỷ được hồ sơ mở nhầm chưa có quyết định, chặn khi có nghĩa vụ CAPA', t => {
  const { open, patch, attempt } = fixture(t);
  const d = open(tech), reason = 'Lập trùng hồ sơ khi nhập sự cố';
  assert.equal(attempt('cancelNce', patch(d, { tier: 'capa' }), { reason }, admin).error.code, 'cancel-capa');
  const next = fixture(t);
  assert.equal(next.write('cancelNce', next.open(tech), { reason }, tech).record.status, 'cancelled');
});

test('10a · Đính chính ngày và bằng chứng giữ bản gốc, ghi người sửa, bắt đánh giá lại', t => {
  const { complete, write, attempt, read } = fixture(t);
  const d = complete(6), actionId = d.actions[0].id;
  const input = { actionId, doneAt: day(4), evidence: 'Đã kiểm tra nhật ký giấy', correction: correct };
  assert.equal(attempt('reviewNceEffectiveness', d, { review }).error.code, 'review-before-action');
  assert.equal(attempt('completeNceAction', d, input, tech).error.code, 'forbidden-release');
  assert.equal(attempt('completeNceAction', d, { ...input, doneAt: day(1) }, release).error.code, 'invalid-done-order');
  assert.equal(attempt('completeNceAction', d, { ...input, correction: { ...correct, reason: '' } }, release).error.code, 'action-correction-reason');
  const amended = write('completeNceAction', d, input, release);
  assert.equal(actionCompletionCorrections(amended.revisions).get(actionId).actor_name, release.name);
  assert.equal(amended.actions[0].done_by_user_id, tech.userId);
  assert.equal(amended.actions[0].done_at, day(4));
  assert.equal(attempt('completeNceAction', d, input, release).error.code, 'stale');
  assert.ok(nceHistory(amended).some(r => r.actor === release.name && r.detail.includes(correct.reason)
    && r.detail.includes(day(6)) && r.detail.includes(day(4)) && r.detail.includes(d.actions[0].evidence) && r.detail.includes(input.evidence)));
  const reviewed = write('reviewNceEffectiveness', amended, { review });
  const changed = write('completeNceAction', reviewed, { ...input, evidence: 'Thêm biên bản xác nhận' }, release);
  assert.ok(changed.missing.some(m => m.code === 'effectiveness-basis-changed'));
  const reverted = write('completeNceAction', changed, input, release);
  assert.equal(attempt('submitNce', reverted).error.code, 'gate');
  const pending = write('submitNce', write('reviewNceEffectiveness', reverted, { review }));
  assert.equal(read(pending, release).can.approve, false);
  assert.equal(attempt('completeNceAction', pending, input, release).ok, false);
  assert.equal(write('approveNce', pending, {}, sign).record.status, 'closed');
});

test('10a · Mở lại hành động ghi nhầm trạng thái, sau đó sửa hoặc huỷ có lý do', t => {
  const { complete, write, attempt } = fixture(t);
  const d = complete(), actionId = d.actions[0].id;
  const opened = write('completeNceAction', d, { actionId, correction: { ...correct, mode: 'reopen' } }, release);
  assert.equal(opened.actions[0].status, 'open');
  assert.equal(opened.actions[0].done_at, '');
  assert.ok(opened.missing.some(m => m.code === 'actions-open'));
  assert.equal(attempt('reviewNceEffectiveness', opened, { review }).error.code, 'no-done-action');
  const fixed = write('updateNceAction', opened, { actionId, action: { ...action, description: 'Đã kiểm tra nhầm đầu hút' } });
  assert.equal(write('cancelNceAction', fixed, { actionId, reason: 'Hành động đã được tạo trùng' }).actions[0].status, 'cancelled');
});

test('11 · Không phân loại thấp hoặc xử lý nhanh ở 5 × 5, không tự đặt các ngưỡng còn lại', t => {
  const { released, patch, attempt } = fixture(t);
  const d = released();
  const maximum = { ...low, riskSeverity: 5, riskProbability: 5 };
  assert.equal(attempt('updateNce', d, { patch: maximum }).error.code, 'risk-matrix');
  assert.equal(attempt('updateNce', d, { patch: { ...maximum, riskLevel: 'high' } }).error.code, 'tier-capa-required');
  assert.equal(patch(d, { ...low, riskProbability: 2 }).record.risk_level, 'low');
});

test('11 · Ma trận 25 ô theo SOP đối chiếu đúng từng trục, kiểm lại khi duyệt và giữ nếu máy cũ bỏ trường', t => {
  const { n, released, patch, write, attempt } = fixture(t);
  const config = riskMatrix => n.saveNceConfig({ data: { ...n.getNceConfig(), riskMatrix } }, admin);
  assert.equal(config({ ...matrix, sopRef: '' }).error.code, 'matrix-sop');
  assert.equal(config({ ...matrix, levels: [] }).error.code, 'matrix-incomplete');
  assert.equal(config({ ...matrix, levels: Array(25).fill('low') }).error.code, 'matrix-maximum');
  assert.equal(config({ ...matrix, levels: ['critical', ...matrix.levels.slice(1)] }).error.code, 'matrix-order');
  must(config(matrix));
  must(n.saveNceConfig({ data: { dueDays: { low: 4, capa: 24 } } }, admin));
  assert.deepEqual(n.getNceConfig().riskMatrix, matrix);
  const d = released();
  assert.deepEqual(d.risk_matrix, matrix);
  assert.equal(attempt('updateNce', d, { patch: { ...low, riskSeverity: 2 } }).error.code, 'risk-matrix');
  const pending = write('submitNce', patch(d, { ...low, riskProbability: 2 }));
  must(config({ ...matrix, sopRef: 'SOP-QL-01 v2', levels: ['low', 'medium', ...matrix.levels.slice(2)] }));
  assert.equal(attempt('approveNce', pending, {}, sign).error.code, 'gate');
  assert.ok(n.getNce(pending.record.id, sign).missing.some(m => m.code === 'risk-matrix'));
});

test('11 · Nguy cơ còn lại phải khớp ma trận SOP khi ghi hiệu lực', t => {
  const { n, complete, patch, attempt } = fixture(t);
  must(n.saveNceConfig({ data: { ...n.getNceConfig(), riskMatrix: matrix } }, admin));
  const d = patch(complete(), { riskSeverity: 3, riskProbability: 2, riskLevel: 'medium' });
  assert.equal(attempt('reviewNceEffectiveness', d, { review: { ...review, residualSeverity: 2 } }).error.code, 'residual-matrix');
  assert.equal(attempt('reviewNceEffectiveness', d, { review: { ...review, residualSeverity: 2, residualLevel: 'medium' } }).ok, true);
});

// Hồi quy toàn luồng. Dùng cùng dữ liệu nền với các ca phân quyền ở trên.
const { verificationGroup } = from('domain/nce/technical-prefill');
const { checklistKeys } = from('domain/nce/checklist');
const checked = Object.fromEntries(checklistKeys('iqc').map(key => [key, { status: 'ok', note: '' }]));
const form = { checklist: checked, containmentNote: 'Đã giữ kết quả và báo phụ trách tại thời điểm phát hiện' };
const impact = { outcome: 'not_reported', description: 'Đã giữ toàn bộ kết quả trong khoảng nghi ngờ', resultCount: 0, heldCount: 0 };
const permit = i => ({ release: { reason: 'Đã kiểm tra kết quả QC đạt', rerun: run(i) } });
const ref = d => ({ id: d.record.id, expectedVersion: d.record.row_version });

test('01 · Không tách lần hỏng lặp để xử lý nhanh bằng cùng bằng chứng', t => {
  const { n, testId, open, put, write, patch, attempt } = fixture(t);
  let d = open();
  put(3, 108);
  assert.equal(n.listNceQueue().find(r => r.date === day(3)).attach_to.id, d.record.id);
  const separate = n.createNce({ data: { source: 'iqc', testId, trigger: run(3), detectedAt: day(3), ownerUserId: tech.userId,
    description: 'QC bị loại, cần lập hồ sơ', correction: 'Dừng trả kết quả, kiểm tra máy', holdResults: true } }, tech);
  assert.equal(separate.error.code, 'attach-prior-failure');
  d = write('attachNceRun', d, { run: run(3) });
  put(4, 100);
  d = patch(releaseWith(n, admin, d, run(4)), low);
  assert.ok(d.capa_triggers.some(r => r.code === 'repeat'));
  assert.equal(attempt('submitNce', d).error.code, 'gate');
});

test('01 · Nhập hồi cứu lần hỏng sớm hơn cũng không dùng chung mốc đã ký', t => {
  const { n, testId, put, read } = fixture(t);
  put(3, 108);
  const later = createIqcNce(n, admin, testId, run(3));
  put(4, 100);
  releaseWith(n, admin, later, run(4));
  put(2, 107);
  const earlier = createIqcNce(n, admin, testId, run(2));
  assert.ok(read(earlier).capa_triggers.some(r => r.code === 'repeat'));
  const preview = must(n.previewNceRelease({ data: { id: earlier.record.id, rerun: run(4) } }));
  assert.ok(preview.problems.some(r => r.code === 'rerun-in-use'));
});

test('02–03 · Hai kết nối, thêm lần chạy hoặc thay điểm đạt giữa lúc xem và ghi', t => {
  const dir = mkdtempSync(join(tmpdir(), 'qc-nce-'));
  const file = join(dir, 'review.sqlite');
  const { db, n, open, testId, write, read, patch } = fixture(t, file);
  const other = openDatabase(file);
  t.after(() => { other.close(); rmSync(dir, { recursive: true, force: true }); });
  const e = createEntryHandlers(other);
  const add = (i, val) => must(e.addPoint({ data: { testId, level: 1, ...run(i), val } }, tech));
  let d = write('recordNceTechnicalAssessment', patch(open(), form), { assessment: technical });
  assert.equal(d.suspect_window.runs.length, 1);
  assert.equal(n.recordNcePatientImpact({ data: { ...ref(d), impact } }, admin).error.code, 'impact-scope-changed');
  add(3, 101);
  const old = add(4, 100);
  assert.equal(n.recordNcePatientImpact({ data: { ...ref(d), impact, impactScopeKey: d.impact_scope_key } }, admin).error.code, 'impact-scope-changed');
  assert.equal(read(d).record.row_version, d.record.row_version);
  d = write('recordNcePatientImpact', read(d), { impact });
  assert.equal(JSON.parse(d.decisions.at(-1).payload_json).coverage.runCount, 3);
  const preview = must(n.previewNceRelease({ data: { id: d.record.id, rerun: run(4) } }));
  assert.equal(preview.points[0].val, 100);
  const send = evidenceKey => n.releaseNce({ data: { ...ref(d), release: { ...permit(4).release, evidenceKey } } }, admin);
  assert.equal(send().error.code, 'rerun-preview-changed');
  must(e.voidPoint({ data: { pointId: old.id, kind: 'data-entry', reason: 'Đối chiếu và sửa lỗi nhập kết quả', openNce: false } }, tech));
  add(4, 103);
  assert.equal(send(preview.evidence_key).error.code, 'rerun-preview-changed');
  assert.equal(read(d).record.row_version, d.record.row_version);
  assert.equal(db.prepare('SELECT count(*) AS n FROM nce_cuts').get().n, 0);
  const current = must(n.previewNceRelease({ data: { id: d.record.id, rerun: run(4) } }));
  assert.notEqual(preview.evidence_key, current.evidence_key);
  // Ghi xen ngay sau tiền kiểm, trước thao tác đầu tiên của giao dịch.
  let inject = true;
  const concurrent = createNceHandlers({
    prepare: sql => db.prepare(sql),
    exec(sql) {
      if (inject && sql.startsWith('SAVEPOINT')) { inject = false; add(5, 101); }
      db.exec(sql);
    },
  });
  const raced = concurrent.releaseNce({ data: { ...ref(d), release: { ...permit(4).release, evidenceKey: current.evidence_key } } }, admin);
  assert.equal(raced.error.code, 'stale');
  assert.equal(read(d).record.row_version, d.record.row_version);
  assert.equal(db.prepare('SELECT count(*) AS n FROM nce_cuts').get().n, 0);
  assert.equal(must(send(current.evidence_key)).record.status, 'released');
});

test('04 · Điểm thay thế làm thay đổi kết luận, cần xác minh và rà soát lại', t => {
  const { open, put, patch, entry, write, attempt } = fixture(t);
  let d = patch(open(), form);
  const old = put(3, 101);
  put(4, 100);
  d = write('recordNceTechnicalAssessment', d, { assessment: technical });
  d = write('recordNcePatientImpact', d, { impact });
  must(entry.voidPoint({ data: { pointId: old.id, kind: 'data-entry', reason: 'Đối chiếu lại kết quả', openNce: false } }, admin));
  put(3, 108);
  d = write('attachNceRun', d, { run: run(3) });
  for (const code of ['technical-late', 'patient-late']) assert.ok(d.missing.some(r => r.code === code));
  assert.equal(attempt('releaseNce', d, permit(4)).error.code, 'gate');
  d = write('recordNceTechnicalAssessment', d, { assessment: technical });
  assert.equal(attempt('releaseNce', d, permit(4)).error.code, 'gate');
  d = write('recordNcePatientImpact', d, { impact });
  assert.equal(write('releaseNce', d, permit(4)).record.status, 'released');
});

test('05 · Không bỏ sót lần bị loại giữa ngày hoàn thành hành động và ngày xác minh', t => {
  const { n, open, put, patch, write, attempt } = fixture(t);
  let d = open();
  put(4, 108); put(7, 100);
  d = write('attachNceRun', d, { run: run(4) });
  d = patch(releaseWith(n, admin, d, run(7)), { ...low, tier: 'capa', ...cause, effectivenessCriteria: 'Không tái diễn 1-3s sau xử lý' });
  d = write('addNceAction', d, { action });
  d = write('completeNceAction', d, { actionId: d.actions[0].id, doneAt: day(3), evidence: 'Đã làm sạch đầu hút' }, tech);
  assert.deepEqual(d.capa_findings.map(r => r.date), [day(4)]);
  assert.equal(attempt('reviewNceEffectiveness', d, { review }).error.code, 'effectiveness-before-verification');
  const later = { ...review, reviewedAt: day(8) };
  assert.equal(attempt('reviewNceEffectiveness', d, { review: later }).error.code, 'effectiveness-qc-reason');
  const reviewed = write('reviewNceEffectiveness', d, { review: { ...later, qcFindings: d.capa_findings, qcReason: 'Đối chiếu theo tiêu chí và nhật ký bổ sung' } });
  assert.equal(reviewed.missing.length, 0);
});

test('06 · Không thay căn cứ đã ký bằng nhóm QC kết thúc sau khi cho chạy lại', t => {
  const { released, put, read, attempt } = fixture(t);
  const d = released();
  put(4, 101);
  const p = read(d).technical_prefill;
  const group = verificationGroup(p, p.verificationPoints[0].id, p.verificationPoints.at(-1).id);
  assert.equal(group.verificationEnd.date, day(4));
  const assessment = { ...technical, ...p, errorNature: 'systematic', metricMode: 'calculated', stableBias: p.stableBias ?? 0.5,
    biasSource: 'Phiếu xác minh riêng', metricReason: '', tea: 8, teaSource: 'SOP 01', classificationReason: '', ...group, dispersionMode: 'verification' };
  assert.equal(attempt('recordNceTechnicalAssessment', d, { assessment }).error.code, 'technical-verification');
  assert.equal(read(d).record.row_version, d.record.row_version);
});

test('07 · Lịch sử đã duyệt cố định cả mốc đạt cuối và những lần QC trong phạm vi', t => {
  const { db, n, open, put, patch, write, read } = fixture(t);
  const d = open();
  put(5, 100);
  const submitted = write('submitNce', patch(releaseWith(n, admin, d, run(5)), low));
  const closed = write('approveNce', submitted, {}, sign);
  assert.deepEqual(closed.suspect_window.runs, [run(2)]);
  put(1, 100); put(3, 101);
  assert.deepEqual(read(closed).suspect_window, closed.suspect_window);
  // Mô phỏng dữ liệu phiên bản cũ chỉ có phạm vi của quyết định ảnh hưởng.
  db.prepare("UPDATE nce_decisions SET payload_json='{}' WHERE type='approve'").run();
  assert.deepEqual(read(closed).suspect_window, closed.suspect_window);
});

test('08 · Phân tầng hiển thị đúng điều kiện từ khi còn mở', t => {
  const { open, patch } = fixture(t);
  const d = patch(open(), { ...low, riskBasis: 'a', tierReason: 'b' });
  assert.deepEqual(d.classification_missing.map(m => m.code), ['risk-basis', 'tier-reason']);
  const high = patch(d, { ...low, riskLevel: 'high' });
  assert.ok(high.classification_missing.some(m => m.code === 'tier-capa-required'));
  assert.deepEqual(patch(high, { tier: 'capa' }).classification_missing, []);
});

test('09 · Không ghi số liệu ẩn khi chọn không áp dụng định lượng', t => {
  const { open, write } = fixture(t);
  const d = open();
  const assessment = { ...technical, ...d.technical_prefill, tea: 11.234, sd: 2.414, stableBias: 0.9, metricMode: 'not_applicable' };
  const saved = write('recordNceTechnicalAssessment', d, { assessment });
  const signed = JSON.parse(saved.decisions.at(-1).payload_json);
  for (const key of ['tea', 'sd', 'stableBias', 'incidentBias', 'postCorrectionBias', 'observedDispersion', 'sampleCount']) assert.equal(signed[key], null);
  assert.equal(signed.unit, '');
  assert.equal(nceHistory(saved).find(v => v.kind === 'decision').fields.some(([label]) => label === 'TEa / APS'), false);
});

for (const manual of ['khi lập', 'sau khi sửa', 'tự động']) test('10 · Nguồn hạn hoàn thành ' + manual, t => {
  const { n, testId, put, patch } = fixture(t);
  put(2, 107);
  let d = createIqcNce(n, admin, testId, run(2), manual === 'khi lập' ? { dueDate: day(9) } : {});
  if (manual === 'sau khi sửa') d = patch(patch(d, { dueDate: day(15) }), { dueDate: day(9) });
  assert.equal(d.record.due_date, day(9));
  assert.equal(patch(d, { ...low, tier: 'capa' }).record.due_date, manual === 'tự động' ? '2026-10-02' : day(9));
});

test('01 · Huỷ điểm bị loại do sự cố phân tích giữ ảnh chụp và không tách hồ sơ', t => {
  const { open, put, entry, read, n, write } = fixture(t);
  const d = write('recordNceTechnicalAssessment', open(), { assessment: technical });
  const old = put(3, 108);
  const result = must(entry.voidPoint({ data: { pointId: old.id, kind: 'analytical', reason: 'Máy báo lỗi khi hút mẫu' } }, admin));
  assert.equal(result.nceId, d.record.nce_id);
  assert.equal(n.listNce().length, 1);
  const after = read(d);
  assert.equal(after.record.row_version, d.record.row_version + 1);
  assert.ok(after.missing.some(r => r.code === 'technical-late'));
  const saved = JSON.parse(after.runs.find(r => r.role === 'repeat_reject').snapshot_json);
  assert.equal(saved.points[0].val, 108);
  assert.equal(saved.points[0].voided, false);
});

// Tái hiện các tình huống kiểm tra chéo qua đúng handler và SQLite tạm.
function incident(f, source, dayNo = 2, extra = {}) {
  return must(f.n.createNce({ data: { source, detectedAt: day(dayNo), ownerUserId: admin.userId, holdResults: true,
    testId: f.testId, description: 'Kết quả bất thường sau khi vận hành', correction: 'Đã dừng và giữ kết quả', ...extra } }, admin));
}

const hold = { outcome: 'not_reported', resultCount: 0, heldCount: 0, description: 'Đã kiểm tra, chưa nhận mẫu' };
function assessed(f, d) {
  const checklist = Object.fromEntries(checklistKeys(d.record.source).map(k => [k, { status: 'ok', note: 'Đã đối chiếu theo hồ sơ' }]));
  d = f.patch(d, { checklist, ...(d.record.source === 'eqa' && { ...cause, causeCategory: 'eqa_technical' }) });
  return f.write('recordNcePatientImpact', d, { impact: hold });
}
const verify = (d, extra = {}) => ({ release: { reason: 'Đã kiểm tra lại sau khắc phục', confirmInstrument: d.instrument_review?.fingerprint, ...extra } });

for (const source of ['reagent', 'calibration', 'eqa']) {
  test('Xác minh QC · không bỏ qua lần bị loại hoặc dùng xác nhận cũ · ' + source, t => {
    const f = fixture(t);
    f.put(3, 107);
    const d = assessed(f, incident(f, source));
    assert.match(f.attempt('releaseNce', d, verify(d, { exemptionBasis: 'Đã ghi lý do đề nghị miễn QC' })).error.message, /bị loại/);
    assert.equal(f.n.listNceQueue().length, 1);
    f.put(4, 100);
    const ok = f.read(d);
    assert.ok(ok.instrument_review.fingerprint);
    assert.equal(f.attempt('releaseNce', ok, verify(d)).error.code, 'gate');
    const released = f.write('releaseNce', ok, verify(ok));
    assert.equal(released.record.status, 'released');
    assert.equal(released.instrument_review.confirmed, true);
  });
}

test('Hiệu lực · không đủ thời gian hoặc thiếu dữ liệu cần căn cứ, phát sinh điểm phải kiểm lại khi duyệt', t => {
  const f = fixture(t);
  const d = f.patch(f.complete(), { effectivenessReviewDue: '2026-10-04', effectivenessCriteria: 'Theo dõi tái diễn trong 30 ngày' });
  const early = { ...review, reviewedAt: day(4), observationReason: '' };
  assert.equal(f.attempt('reviewNceEffectiveness', d, { review: early }).error.code, 'observation-reason');
  assert.equal(f.attempt('reviewNceEffectiveness', d, { review: { ...early, reviewedAt: '2026-10-04' } }).error.code, 'observation-reason');
  f.put(5, 100);
  assert.equal(f.attempt('reviewNceEffectiveness', d, { review: { ...early, reviewedAt: day(5) } }).error.code, 'observation-reason');
  const valid = { ...early, reviewedAt: '2026-10-04' };
  assert.equal(f.attempt('reviewNceEffectiveness', d, { review: { ...valid, observationKey: 'cũ' } }).error.code, 'observation-stale');
  const reviewed = f.write('reviewNceEffectiveness', d, { review: valid });
  assert.match(JSON.parse(reviewed.decisions.at(-1).payload_json).observationSummary, /1 lần QC đủ mức/);
  const submitted = f.write('submitNce', reviewed);
  f.put(6, 107);
  assert.equal(f.attempt('approveNce', submitted, {}, sign).error.code, 'gate');
});

test('Hiệu lực · QC đạt nhập thêm không chặn duyệt, mất hết dữ liệu thì phải đánh giá lại', t => {
  const f = fixture(t);
  const d = f.patch(f.complete(), { effectivenessReviewDue: day(6), effectivenessCriteria: 'Theo dõi tái diễn đến ngày hẹn' });
  const first = f.put(5, 100);
  const reviewed = f.write('reviewNceEffectiveness', d, { review: { ...review, reviewedAt: day(6), observationReason: '' } });
  assert.deepEqual(JSON.parse(reviewed.decisions.at(-1).payload_json).observationGaps, []);
  const submitted = f.write('submitNce', reviewed);
  const second = f.put(6, 101);
  assert.ok(!f.read(submitted).missing.some(m => m.code.startsWith('effectiveness')));
  for (const point of [first, second]) must(f.entry.voidPoint({ data: { pointId: point.id, kind: 'data-entry', reason: 'Nhập nhầm sang xét nghiệm khác', openNce: false } }, admin));
  assert.ok(f.read(submitted).missing.some(m => m.code === 'effectiveness-observation'));
  assert.equal(f.attempt('approveNce', submitted, {}, sign).error.code, 'gate');
  f.put(5, 100.5);
  assert.equal(f.write('approveNce', submitted, {}, sign).record.status, 'closed');
});

test('Hiệu lực · căn cứ đánh giá sớm không thay cho dữ liệu bị mất sau khi ký', t => {
  const f = fixture(t);
  const d = f.patch(f.complete(), { effectivenessReviewDue: day(20), effectivenessCriteria: 'Theo dõi tái diễn đến ngày hẹn' });
  const point = f.put(5, 100);
  const reviewed = f.write('reviewNceEffectiveness', d, { review: { ...review, reviewedAt: day(6) } });
  assert.ok(!reviewed.missing.some(m => m.code === 'effectiveness-observation'));
  must(f.entry.voidPoint({ data: { pointId: point.id, kind: 'data-entry', reason: 'Nhập nhầm sang xét nghiệm khác', openNce: false } }, admin));
  assert.ok(f.read(reviewed).missing.some(m => m.code === 'effectiveness-observation'));
});

const corrected = { outcome: 'reported_corrected', description: 'Rà soát thấy kết quả đã trả bị sai', resultCount: 4, reviewedCount: 20, reference: 'BC-01', notified: 'Khoa Nội, 9 giờ, điện thoại' };
const changedImpact = d => d.missing.some(m => m.code === 'effectiveness-impact-changed');

test('Hiệu lực · ảnh hưởng bệnh nhân nặng hơn sau khi kết luận hiệu quả phải đánh giá lại', t => {
  const f = fixture(t);
  const save = (d, fields) => f.write('recordNcePatientImpact', d, { impact: { ...corrected, ...fields } });
  let d = f.write('reviewNceEffectiveness', f.complete(), { review });
  assert.ok(!changedImpact(d));
  // Ghi lại cùng kết luận với mô tả rõ hơn không làm mất đánh giá.
  d = f.write('recordNcePatientImpact', d, { impact: { ...impact, description: 'Bổ sung cách đối chiếu nhật ký trả kết quả' } });
  assert.ok(!changedImpact(d));

  d = save(d);
  assert.ok(changedImpact(d));
  assert.equal(f.attempt('submitNce', d).error.code, 'gate');
  d = f.write('reviewNceEffectiveness', d, { review });
  assert.ok(!changedImpact(d));
  d = save(d, { description: 'Sửa lỗi chính tả trong phần mô tả', reference: ' bc-01 ', resultCount: 3 });
  assert.ok(!changedImpact(d));
  assert.ok(changedImpact(save(d, { resultCount: 5 })));
  d = f.write('reviewNceEffectiveness', f.read(d), { review });
  d = save(d, { reference: 'BC-02' });
  assert.ok(changedImpact(d));

  // Quyết định ghi nhầm đã đính chính thì đánh giá trước đó có hiệu lực lại.
  const wrong = d.decisions.at(-1).id;
  d = f.write('recordNcePatientImpact', d, { impact: { ...impact, correctsDecisionId: wrong, correctionReason: 'Nhập nhầm phiếu của hồ sơ khác' } });
  assert.ok(!changedImpact(d));
  assert.equal(f.write('approveNce', f.write('submitNce', d), {}, sign).record.status, 'closed');
});

test('Hiệu lực · bản ký cũ đối chiếu theo thời điểm, mở rộng phạm vi rà soát cũng phải đánh giá lại', () => {
  const row = (decisionId, decidedAt, runs, more) => ({ decisionId, decidedAt, outcome: 'not_reported', reference: '', resultCount: 0,
    coverage: { reviewedRuns: runs.map(run) }, ...more });
  const first = row('1', '2026-09-05T01:00:00Z', [2, 3]), old = { decidedAt: '2026-09-05T02:00:00Z' };
  const next = (runs, more) => [first, row('2', '2026-09-05T03:00:00Z', runs, more)];
  assert.equal(patientImpactWorsened([first], old), false);
  assert.equal(patientImpactWorsened(next([2, 3]), old), false);
  assert.equal(patientImpactWorsened(next([1, 2, 3]), old), true);
  assert.equal(patientImpactWorsened(next([2, 3], corrected), old), true);
  assert.equal(patientImpactWorsened(next([1, 2, 3], corrected), { impactDecisionId: '2' }), false);
});

test('Độc lập · người được giao hành động không duyệt đóng dù người khác ghi hoàn thành', t => {
  const f = fixture(t);
  const pending = (assign, change = d => d) => {
    let d = f.patch(f.released(), { ...low, tier: 'capa', ...cause, effectivenessCriteria: 'Không tái diễn sau khắc phục' });
    d = change(f.write('addNceAction', d, { action: { ...action, ownerUserId: assign } }));
    d = f.write('completeNceAction', d, { actionId: d.actions.find(a => a.status === 'open').id, doneAt: day(4), evidence: 'Xác nhận sau vệ sinh' });
    return f.write('submitNce', f.write('reviewNceEffectiveness', d, { review }));
  };
  const d = pending(sign.userId);
  assert.equal(d.actions[0].done_by_user_id ?? admin.userId, admin.userId);
  assert.equal(f.read(d, sign).can.approve, false);
  const refused = f.attempt('approveNce', d, {}, sign).error;
  assert.equal(refused.code, 'not-independent');
  assert.match(refused.message, /người được giao hành động/);
  must(f.n.saveNceConfig({ data: { ...f.n.getNceConfig(), separationException: { enabled: true, sopRef: 'SOP-PD-02' } } }, admin));
  const approved = f.write('approveNce', d, {}, sign);
  assert.ok(JSON.parse(approved.decisions.at(-1).payload_json).conflicts.includes('người được giao hành động'));
});

test('Độc lập · đổi người được giao trước khi nộp không bỏ được kiểm tra, hành động đã huỷ thì không tính', t => {
  const f = fixture(t);
  const start = () => f.write('addNceAction', f.patch(f.released(), { ...low, tier: 'capa', ...cause, effectivenessCriteria: 'Không tái diễn sau khắc phục' }),
    { action: { ...action, ownerUserId: sign.userId } });
  let d = start();
  const actionId = d.actions[0].id;
  d = f.write('updateNceAction', d, { actionId, action: { ...action, ownerUserId: tech.userId } });
  const finish = (d, id) => f.write('submitNce', f.write('reviewNceEffectiveness',
    f.write('completeNceAction', d, { actionId: id, doneAt: day(4), evidence: 'Xác nhận sau vệ sinh' }, tech), { review }));
  d = finish(d, actionId);
  assert.match(f.attempt('approveNce', d, {}, sign).error.message, /người từng được giao hành động/);
  assert.equal(f.write('approveNce', d, {}, release).record.status, 'closed');
});

test('Độc lập · hành động giao nhầm đã huỷ không làm mất quyền duyệt', t => {
  const f = fixture(t);
  let d = f.patch(f.released(), { ...low, tier: 'capa', ...cause, effectivenessCriteria: 'Không tái diễn sau khắc phục' });
  d = f.write('addNceAction', d, { action: { ...action, ownerUserId: sign.userId } });
  d = f.write('cancelNceAction', d, { actionId: d.actions[0].id, reason: 'Giao nhầm người, lập lại hành động' });
  d = f.write('addNceAction', d, { action });
  d = f.write('completeNceAction', d, { actionId: d.actions.find(a => a.status === 'open').id, doneAt: day(4), evidence: 'Xác nhận sau vệ sinh' }, tech);
  d = f.write('submitNce', f.write('reviewNceEffectiveness', d, { review }));
  assert.equal(f.write('approveNce', d, {}, sign).record.status, 'closed');
});

for (const source of ['reagent', 'calibration']) test('Phạm vi còn thiếu · phải gắn xét nghiệm khi đã giữ kết quả · ' + source, t => {
  const f = fixture(t), c = createConfigHandlers(f.db);
  const data = { source, detectedAt: day(2), ownerUserId: admin.userId, description: 'Kết quả bất thường sau khi vận hành', correction: 'Đã dừng và giữ kết quả' };
  for (const fields of [{}, { instrumentId: f.instrumentId }]) {
    assert.equal(f.n.createNce({ data: { ...data, ...fields, holdResults: true } }, admin).error.code, 'missing-scope');
  }
  // Không giữ kết quả thì vẫn lập và miễn QC được, sau đó đổi sang giữ kết quả.
  let d = assessed(f, must(f.n.createNce({ data: { ...data, instrumentId: f.instrumentId, lotNo: 'LOT-9', holdResults: false } }, admin)));
  assert.ok(!d.missing.some(m => m.code === 'instrument-scope'));
  d = f.patch(d, { holdResults: true });
  assert.ok(d.missing.some(m => m.code === 'instrument-scope'));
  assert.equal(f.attempt('releaseNce', d, verify(d, { exemptionBasis: 'SOP 12 miễn xác minh QC' })).error.code, 'gate');

  const other = must(c.saveInstrument({ data: { name: 'Máy B' } }, admin)).id;
  const foreign = must(c.saveTest({ data: { name: 'Urea', instrumentId: other } }, admin)).id;
  for (const ids of [[], [foreign], ['x'], f.testId]) assert.equal(f.attempt('updateNce', d, { patch: {}, assignTestIds: ids }).error.code, 'test-not-found');
  d = f.write('updateNce', d, { patch: {}, assignTestIds: [f.testId] });
  assert.equal(d.record.test_id, f.testId);
  assert.equal(d.instrument_review.scope.lot_no, 'LOT-9');
  assert.ok(d.missing.some(m => m.code === 'patient-late'), 'phạm vi đổi thì rà soát lại ảnh hưởng');
  assert.equal(f.attempt('updateNce', d, { patch: {}, assignTestIds: [f.testId] }).error.code, 'assign-scope');
  f.put(3, 107);
  d = f.write('recordNcePatientImpact', f.read(d), { impact: hold });
  assert.match(f.attempt('releaseNce', d, verify(d)).error.message, /bị loại/);
  f.put(4, 100);
  d = f.read(d);
  assert.equal(f.write('releaseNce', d, verify(d)).record.status, 'released');
});

test('Tái diễn · nhóm nguyên nhân Khác không dùng để so', t => {
  const f = fixture(t);
  const add = (dayNo, description, causeCategory) => f.patch(incident(f, 'reagent', dayNo, { description }), { causeCategory });
  add(2, 'Hộp thuốc thử bị đông đá', 'other');
  const unrelated = add(3, 'Dán nhầm nhãn hạn dùng', 'other');
  assert.equal(unrelated.recurrence, false);
  assert.equal(unrelated.nearby_incidents.length, 1);
  add(4, 'Bảo quản sai nhiệt độ', 'reagent');
  assert.equal(add(5, 'Hoá chất đổi màu bất thường', 'reagent').recurrence, true, 'nhóm cụ thể vẫn nhận tái diễn');
  assert.equal(add(6, 'Hộp thuốc thử bị đông đá', 'reagent').recurrence, true, 'cùng mô tả không bị nhóm Khác loại trừ');
});

test('Thiết bị · đối chiếu thời điểm sửa và QC cùng ngày, giữ nhật ký khi ký', t => {
  const f = fixture(t);
  f.put(2, 100);
  const d = assessed(f, incident(f, 'instrument'));
  const times = time => verify(d, { repairLog: { completed_at: day(2) + 'T14:00', runs: [{ test_id: f.testId, time }] } });
  for (const data of [verify(d), times('08:00'), times('14:00'), times('25:61')])
    assert.equal(f.attempt('releaseNce', d, data).error.code, 'gate');
  const saved = f.write('releaseNce', d, times('14:01'));
  assert.equal(saved.instrument_review.repair_log.runs[0].time, '14:01');
});

for (const source of ['instrument', 'reagent', 'calibration', 'eqa']) {
  test('Tái diễn từ lần cùng nguồn và phạm vi · ' + source, t => {
    const f = fixture(t);
    const first = incident(f, source);
    assert.equal(first.recurrence, false);
    const different = incident(f, source, 5, { description: 'Một nguyên nhân hoàn toàn khác' });
    assert.equal(different.recurrence, false);
    assert.equal(different.nearby_incidents.length, 1);
    const repeated = incident(f, source, 11);
    assert.ok(repeated.recurrence);
    assert.ok(repeated.capa_triggers.some(r => r.code === 'recurrence'));
    assert.equal(f.read(first).recurrence, false);
  });
}

test('Ngoại kiểm lập tay · phân loại trước khi miễn rà soát, bắt buộc ghi căn cứ miễn QC', t => {
  const f = fixture(t);
  let d = incident(f, 'eqa', 2, { holdResults: false });
  const impact = { outcome: 'not_applicable', description: 'Lỗi sao chép báo cáo ngoại kiểm' };
  assert.equal(f.attempt('recordNcePatientImpact', d, { impact }).error.code, 'outcome-not-applicable');
  assert.ok(d.missing.some(i => i.code === 'cause-eqa-status'));
  d = f.patch(d, { ...cause, causeCategory: 'eqa_administrative',
    checklist: Object.fromEntries(checklistKeys('eqa').map(k => [k, { status: 'ok', note: '' }])) });
  d = f.write('recordNcePatientImpact', d, { impact });
  assert.equal(f.attempt('releaseNce', d, verify(d)).error.code, 'gate');
  const released = f.write('releaseNce', d, verify(d, { exemptionBasis: 'SOP-EQA-02 lỗi sao chép' }));
  assert.match(JSON.parse(released.decisions.at(-1).payload_json).exemptionBasis, /SOP-EQA/);
  const technical = f.patch(released, { causeCategory: 'eqa_technical' });
  assert.ok(technical.missing.some(i => i.code === 'patient-impact-invalid'));
  assert.ok(technical.missing.some(i => i.code === 'instrument-recheck'));
});

test('Mẫu đang giữ · số lượng tách biệt số kết quả đã rà soát', t => {
  const f = fixture(t), d = incident(f, 'reagent');
  const save = fields => f.attempt('recordNcePatientImpact', d, { impact: { ...hold, ...fields } });
  assert.equal(save({ resultCount: null }).error.code, 'missing-count');
  for (const heldCount of [null, undefined, -1, 1.5, '0']) assert.equal(save({ heldCount }).error.code, 'missing-held-count');
  assert.equal(save({ heldCount: 2 }).error.code, 'missing-held-handling');
  assert.equal(save({ heldCount: 2, heldHandling: 'Chạy lại sau khi QC đạt' }).ok, true);
});

test('Mẫu đang giữ · nội kiểm chưa trả kết quả cũng phải khai, quyết định cũ không phải ghi lại', t => {
  const f = fixture(t), d = f.open();
  const save = fields => f.attempt('recordNcePatientImpact', d, { impact: { ...hold, ...fields } });
  for (const heldCount of [null, undefined, -1]) assert.equal(save({ heldCount }).error.code, 'missing-held-count');
  assert.equal(save({ heldCount: 3 }).error.code, 'missing-held-handling');
  const saved = must(save({ heldCount: 0 }));
  const row = saved.decisions.at(-1), { heldCount, ...old } = JSON.parse(row.payload_json);
  assert.equal(heldCount, 0);
  f.db.prepare('UPDATE nce_decisions SET payload_json=? WHERE id=?').run(JSON.stringify(old), row.id);
  assert.ok(!f.read(saved).missing.some(m => m.code === 'patient-impact-invalid'));
});

test('Thiết bị quên chọn xét nghiệm · gắn bổ sung thì phải xác minh QC, không gắn vẫn miễn được', t => {
  const f = fixture(t);
  const bare = () => assessed(f, incident(f, 'instrument', 2, { testId: undefined, instrumentId: f.instrumentId }));
  const exemption = { exemptionBasis: 'SOP-TB-03 tủ bảo quản, không liên quan phép đo' };
  let d = bare();
  assert.equal(f.write('releaseNce', d, verify(d, exemption)).record.status, 'released');

  d = f.write('updateNce', bare(), { patch: {}, assignTestIds: [f.testId] });
  assert.equal(d.record.test_id, f.testId);
  assert.ok(d.missing.some(m => m.code === 'patient-late'));
  f.put(3, 100);
  d = f.write('recordNcePatientImpact', f.read(d), { impact: hold });
  assert.equal(f.attempt('releaseNce', d, verify(d, exemption)).error.code, 'gate');
  const repairLog = { completed_at: day(2) + 'T14:00', runs: [] };
  assert.equal(f.write('releaseNce', d, verify(d, { repairLog })).record.status, 'released');
});

test('Của tôi · người chỉ được giao việc có thể thấy đến khi hoàn thành', t => {
  const f = fixture(t), { filterNceRecords, nceFilterCounts } = from('domain/nce/presentation');
  const d = f.write('addNceAction', f.released(), { action });
  assert.equal(nceFilterCounts(f.n.listNce(), tech.userId).mine, 1);
  assert.deepEqual(filterNceRecords(f.n.listNce(), 'mine', tech.userId).map(r => r.id), [d.record.id]);
  f.write('completeNceAction', d, { actionId: d.actions[0].id, doneAt: day(4), evidence: 'Đã xác nhận sau vệ sinh' }, tech);
  assert.equal(nceFilterCounts(f.n.listNce(), tech.userId).mine, 0);
});

for (const source of ['calibration', 'reagent']) test('Phạm vi nhiều xét nghiệm · ' + source, t => {
  const f = fixture(t), c = createConfigHandlers(f.db);
  const second = must(c.saveTest({ data: { name: 'Urea', instrumentId: f.instrumentId } }, admin)).id;
  const op = makeOperationalQc(f.db, { testId: second, instrumentId: f.instrumentId, assignments: [{ level: 1, lotNo: 'A2' }] });
  must(c.saveTestLevel({ testId: second, data: { level: 1, qcLotId: op.lotIds[0], mean: 100, sd: 2 } }, admin));
  f.put(3, 100);
  let d = assessed(f, incident(f, source, 2, { testIds: [f.testId, second], lotNo: 'LOT-01' }));
  assert.equal(d.instrument_review.checks.length, 2);
  assert.equal(d.instrument_review.scope.lot_no, 'LOT-01');
  assert.match(f.attempt('releaseNce', d, verify(d)).error.message, /Urea/);
  must(f.entry.addPoint({ data: { testId: second, ...run(3), level: 1, val: 100 } }, admin));
  d = f.read(d);
  const signed = f.write('releaseNce', d, verify(d));
  assert.equal(JSON.parse(signed.decisions.at(-1).payload_json).instrumentEvidence.length, 2);
  const reports = from('ipc/report-handlers').createReportHandlers(f.db);
  assert.equal(reports.queryIqcReport({ testId: second, from: day(2), to: day(2), withNce: true }).nce[0].nce_id, d.record.nce_id);
});

test('Ngoại kiểm lập tay thiếu xét nghiệm · bổ sung một lần, yêu cầu rà soát lại phạm vi', t => {
  const f = fixture(t);
  let d = assessed(f, incident(f, 'eqa', 2, { testId: undefined }));
  assert.ok(d.missing.some(i => i.code === 'instrument-scope'));
  const assign = { patch: {}, assignTestIds: [f.testId] };
  d = f.write('updateNce', d, assign);
  assert.equal(f.attempt('updateNce', d, assign).error.code, 'assign-scope');
  assert.ok(d.missing.some(i => i.code === 'patient-late'));
  f.put(3, 100);
  d = f.write('recordNcePatientImpact', f.read(d), { impact: hold });
  assert.equal(f.write('releaseNce', d, verify(d)).record.status, 'released');
});

test('Tái diễn · khác lô, ngoài cửa sổ, đã huỷ và khác nguồn không tự áp CAPA', t => {
  const f = fixture(t);
  const first = incident(f, 'reagent', 1, { lotNo: 'LOT-A' });
  const second = incident(f, 'reagent', 2, { lotNo: 'LOT-B' });
  assert.equal(second.recurrence, false);
  assert.equal(incident(f, 'calibration', 3, { lotNo: 'LOT-A' }).recurrence, false);
  f.write('cancelNce', first, { reason: 'Nhập trùng một sự cố đã xử lý' });
  assert.equal(incident(f, 'reagent', 4, { lotNo: 'LOT-A' }).recurrence, false);
  const later = incident(f, 'reagent', 5, { detectedAt: '2026-12-15', lotNo: 'LOT-B' });
  assert.equal(later.recurrence, false);
});

test('Gắn phạm vi nhiều xét nghiệm · không được đổi đơn vị của xét nghiệm phụ đã gắn', t => {
  const f = fixture(t), c = createConfigHandlers(f.db);
  const second = must(c.saveTest({ data: { name: 'Xét nghiệm phụ', instrumentId: f.instrumentId, unit: 'mg/L' } }, admin));
  incident(f, 'reagent', 2, { testIds: [f.testId, second.id] });
  const result = c.saveTest({ id: second.id, expectedVersion: second.edit_version,
    data: { name: 'Xét nghiệm phụ', instrumentId: f.instrumentId, unit: 'g/L' } }, admin);
  assert.equal(result.ok, false);
  assert.match(result.error.message, /đơn vị/);
});
