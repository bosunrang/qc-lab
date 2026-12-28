// Đối chiếu cổng phê duyệt, huỷ, đính chính hành động và ma trận nguy cơ.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';
import { makeOperationalQc } from './helpers/operational-fixture.mjs';
import { createIqcNce, ensureUser, must, releaseWith } from './helpers/nce-flow.mjs';

const require = createRequire(import.meta.url);
const from = path => require('../../app-dist/main/' + path + '.js');
const { openDatabase } = from('db/open-database');
const { createConfigHandlers } = from('ipc/config-handlers');
const { createEntryHandlers } = from('ipc/entry-handlers');
const { createNceHandlers } = from('ipc/nce-handlers');
const { actionCompletionCorrections, nceHistory } = from('domain/nce/presentation');
const admin = { userId: 'a', username: 'a', name: 'Người lập', role: 'admin', clientId: 'test' };
const sign = { ...admin, userId: 'b', username: 'b', name: 'Người duyệt', role: 'technician' };
const tech = { ...sign, userId: 'c', username: 'c', name: 'Kỹ thuật viên' };
const release = { ...sign, userId: 'd', username: 'd', name: 'Trưởng ca' };
const day = n => '2026-09-' + String(n).padStart(2, '0');
const run = n => ({ date: day(n), runId: '1' });
const low = { tier: 'low', tierReason: 'Đã đối chiếu toàn bộ số liệu', riskSeverity: 1, riskProbability: 1, riskLevel: 'low', riskBasis: 'Theo SOP thử nghiệm' };
const cause = { causeStatus: 'identified', causeCategory: 'instrument', causeText: 'Đã xác minh tắc đầu hút của máy' };
const review = { result: 'effective', reviewedAt: day(5), evidence: 'Đã đối chiếu theo tiêu chí đã đặt', residualSeverity: 1, residualProbability: 1, residualLevel: 'low', residualBasis: 'Theo ma trận SOP thử nghiệm' };
const action = { kind: 'corrective', description: 'Kiểm tra và làm sạch đầu hút', ownerUserId: tech.userId, dueDate: day(6) };
const correct = { mode: 'correct', reason: 'Đính chính theo nhật ký thực hiện' };
const matrix = { sopRef: 'SOP-QL-01 v1', levels: ['low', 'low', 'medium', 'high', 'high',
  'medium', 'medium', 'medium', 'high', 'high', 'medium', 'medium', 'high', 'high', 'critical',
  'high', 'high', 'high', 'critical', 'critical', 'high', 'high', 'critical', 'critical', 'critical'] };

function fixture(t) {
  const db = openDatabase(':memory:');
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
  const attempt = (key, d, data = {}, who = admin) => n[key]({ data: { id: d.record.id, expectedVersion: d.record.row_version, ...data } }, who);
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
  d = write('recordNcePatientImpact', d, { impact: { outcome: 'not_reported', resultCount: 0,
    description: 'Đã giữ kết quả và đối chiếu danh sách LIS', reviewBasis: 'Chưa phát hành kết quả trong khoảng rà soát' } });
  const decision = { release: { reason: 'Đã kiểm tra lại máy và QC sau vệ sinh', confirmInstrument: d.instrument_review.fingerprint } };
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
  d = write('recordNcePatientImpact', d, { impact: { outcome: 'not_reported', description: 'Chưa trả kết quả khác', resultCount: 0 } }, release);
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
