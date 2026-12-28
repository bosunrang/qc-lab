// Hồi quy hồ sơ NCE phạm vi bệnh nhân và QC xác minh trên SQLite trong bộ nhớ.
import { createRequire } from 'node:module';
import { makeOperationalQc } from './helpers/operational-fixture.mjs';
import { ensureUser, must, createIqcNce, validTechnicalAssessment, recordTechnicalAssessment, reviewedInput } from './helpers/nce-flow.mjs';
const req = createRequire(import.meta.url);
const from = path => req('../../app-dist/main/' + path + '.js');
const { openDatabase } = from('db/open-database');
const { createConfigHandlers } = from('ipc/config-handlers');
const { createEntryHandlers } = from('ipc/entry-handlers');
const { createNceHandlers } = from('ipc/nce-handlers');
const { checklistKeys } = from('domain/nce/checklist');
const { nceOperationalLevels } = from('db/nce-evaluation');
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
  const attempt = (key, d, data = {}, who = actor) => n[key]({ data: reviewedInput(n, d, data) }, who);
  const write = (key, d, data, who) => must(attempt(key, d, data, who), key);
  const ready = d => {
    const checklist = Object.fromEntries(checklistKeys(d.record.source).map(key => [key, { status: 'ok', note: '' }]));
    d = write('updateNce', d, { patch: { checklist, containmentNote: 'Đã giữ kết quả liên quan và báo người phụ trách.' } });
    d = recordTechnicalAssessment(n, actor, d);
    return write('recordNcePatientImpact', d, { impact: { outcome: 'not_reported', description: 'Đã giữ kết quả trong khoảng nghi ngờ', resultCount: 0, heldCount: 0 } });
  };
  const release = (d, day, extra = {}) => attempt('releaseNce', d, { release: { reason: 'Đã khắc phục và đối chiếu nhật ký', rerun: run(day), missingLevelReason: 'SOP thử cho phép xác minh riêng mức bị loại', ...extra } });
  const preview = (d, day) => must(n.previewNceRelease({ data: { ...ref(d), rerun: run(day) } }), 'Xem trước');
  const close = d => write('approveNce', write('submitNce', write('updateNce', d, { patch: low })), {}, reviewer);
  const cuts = () => db.prepare('SELECT date FROM nce_cuts ORDER BY date').all().map(p => p.date);
  return { db, c, e, n, testId, op, put, create, release, write, attempt, close, preview, ready, cuts };
}

for (const level of [1, 2]) test('A01: xem trước, giải trình và lưu bằng chứng hai vi phạm 10x M' + level + ' đổi khi đặt mốc', t => {
  const { db, n, put, create, ready, preview, release, close, cuts } = setup(t);
  for (let day = 1; day <= 12; day++) {
    put(day, day === 9 ? 107 : level === 1 && day >= 2 ? 101 : 100);
    put(day, level === 2 && day >= 2 ? 101 : 100, 2);
  }
  const d = ready(create(9)), p = preview(d, 10);
  assert.equal(p.ok, true);
  assert.equal(p.warnings.filter(w => w.message.includes('10x')).length, 2);
  assert.ok(p.cut_fingerprint);
  assert.equal(release(d, 10).error.code, 'stale');
  assert.equal(release(d, 10, { confirmCut: p.cut_fingerprint }).error.code, 'cut-reason');
  const cutReason = 'Đã kiểm tra từng mức và nguyên nhân đổi luật sau xử lý.';
  assert.equal(release(d, 10, { confirmCut: 'cũ', cutReason }).error.code, 'stale');
  assert.deepEqual(cuts(), []);
  assert.equal(n.listNceQueue().filter(r => !r.record).length, 2);
  const released = must(release(d, 10, { confirmCut: p.cut_fingerprint, cutReason }));
  const decision = JSON.parse(released.decisions.find(it => it.type === 'release').payload_json);
  assert.equal(decision.cutReason, cutReason);
  const changes = decision.cutEffects.filter(it => it.level === level);
  assert.deepEqual(changes.map(it => it.date).sort(), [run(11).date, run(12).date]);
  assert.ok(changes.every(it => it.recordId === d.record.id && it.rules.includes('10x') && it.after === 'ok' && it.val === 101));
  assert.equal(n.listNceQueue().filter(r => !r.record).length, 0);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM qc_points WHERE voided=0').get().n, 24);
  assert.equal(close(released).record.status, 'closed');
});

test('A01: không cho dùng giải trình để bỏ qua lần 1-3s độc lập', t => {
  const { put, create, ready, preview, release, cuts } = setup(t);
  put(9, 107); put(10, 100); put(12, 107);
  const d = ready(create(9));
  assert.ok(preview(d, 10).problems.some(p => p.code === 'rerun-too-early'));
  assert.equal(release(d, 10, { cutReason: 'Đã xem xét các lần khác' }).error.code, 'gate');
  assert.deepEqual(cuts(), []);
});

for (const controlStatus of ['uncontrolled', 'insufficient']) test('A05: tạm dừng sau kết luận ' + controlStatus + ', giữ mốc cũ và chỉ cho phép lại sau QC mới', t => {
  const { put, create, n, write, ready, release, cuts, attempt, preview, close } = setup(t);
  put(9, 107); put(10, 100); put(11, 100);
  const released = must(release(ready(create(9)), 10));
  const assessment = { ...validTechnicalAssessment, controlStatus, technicalConclusion: 'Xác minh lại cho thấy sự cố chưa được kiểm soát.' };
  const draft = write('recordNceTechnicalAssessment', released, { assessment, draft: true });
  assert.equal(draft.record.status, 'released');
  const d = recordTechnicalAssessment(n, actor, draft, assessment);
  assert.equal(d.record.status, 'open');
  assert.equal(d.record.suspended, true);
  assert.equal(n.listNce()[0].suspended, true);
  assert.deepEqual(d.suspended_after, run(11));
  assert.ok(d.missing.some(p => p.code === 'patient-late'));
  assert.equal(attempt('submitNce', d).ok, false);
  assert.equal(attempt('cancelNce', d, { reason: 'Cần dừng lại dịch vụ sau kết luận mới.' }).error.code, 'cancel-after-release');
  assert.deepEqual(cuts(), [run(10).date]);
  const recovered = ready(d);
  assert.ok(preview(recovered, 11).problems.some(p => p.code === 'rerun-after-suspension'));
  assert.equal(release(recovered, 10).ok, false);
  put(12, 100);
  assert.match(release(recovered, 12).error.message, /ảnh hưởng bệnh nhân/);
  const rechecked = write('recordNcePatientImpact', n.getNce(recovered.record.id, actor), { impact: {
    outcome: 'not_reported', description: 'Đã kiểm tra lại kết quả đến hết lần ngày 12', resultCount: 0, heldCount: 0,
  } });
  const latest = must(release(rechecked, 12));
  assert.deepEqual(cuts(), [run(10).date, run(12).date]);
  assert.equal(latest.record.status, 'released');
  assert.equal(latest.decisions.filter(it => it.type === 'release').length, 2);
  assert.equal(latest.runs.filter(it => it.role === 'rerun').length, 2);
  assert.equal(close(latest).record.status, 'closed');
});

test('A05: hồ sơ cũ đã có kết luận bất lợi và chưa lưu trạng thái tạm dừng được xử lý thống nhất', t => {
  const { db, c, n, testId, put, create, ready, release } = setup(t);
  put(9, 107); put(10, 100);
  const released = must(release(ready(create(9)), 10));
  const { insertNceDecision } = from('db/nce-repository');
  insertNceDecision(db, released.record.id, 'technical_assessment', {
    ...validTechnicalAssessment, controlStatus: 'uncontrolled', technicalConclusion: 'Phát hiện lại sai lệch sau khi cho hoạt động.',
  }, actor, released.decisions.at(-1).decided_at);
  assert.equal(n.getNce(released.record.id, actor).record.suspended, true);
  assert.equal(n.listNce()[0].status, 'open');
  assert.equal(c.saveTestLevel({ testId, data: { level: 1, qcLotId: '', mean: 100, sd: 2 } }, actor).error.code, 'nce-required-level');
  put(11, 107);
  assert.equal(n.listNceQueue().find(p => p.date === run(11).date).attach_to.id, released.record.id);
});

for (const replacement of [100, 108]) test('A10b: đính chính lần QC nhập nhầm đã gắn, điểm thay thế ' + replacement, t => {
  const { db, e, n, put, create, write, attempt, ready, release, close } = setup(t);
  put(1, 107);
  const opened = create(1);
  put(2, 109);
  const d = write('attachNceRun', opened, { run: run(2) });
  const pointId = db.prepare('SELECT id FROM qc_points WHERE date=? AND level=1').get(run(2).date).id;
  must(e.voidPoint({ data: { pointId, reason: 'Nhập nhầm số liệu, đối chiếu lại sổ gốc', kind: 'data-entry', openNce: false } }, actor));
  put(2, replacement);
  const current = n.getNce(d.record.id, actor);
  assert.ok(current.capa_triggers.some(it => it.code === 'repeat'));
  if (replacement === 108) {
    assert.equal(current.repeat_reviews.length, 0);
    return;
  }
  const { fingerprint } = current.repeat_reviews[0];
  const correction = { run: run(2), entryCorrection: { fingerprint, reason: 'Đối chiếu lại bản in từ máy và số đã thay.' } };
  const staff = { ...actor, userId: 't', role: 'technician' };
  ensureUser(db, staff);
  assert.equal(attempt('attachNceRun', current, correction, staff).error.code, 'forbidden-release');
  assert.equal(attempt('attachNceRun', current, { ...correction, entryCorrection: { ...correction.entryCorrection, reason: '' } }).error.code, 'correction-reason');
  assert.equal(attempt('attachNceRun', current, { ...correction, entryCorrection: { ...correction.entryCorrection, fingerprint: 'cũ' } }).error.code, 'stale');
  const amended = write('attachNceRun', current, correction);
  assert.equal(amended.repeat_reviews[0].corrected, true);
  assert.ok(!amended.capa_triggers.some(it => it.code === 'repeat'));
  assert.ok(amended.runs.some(it => it.role === 'repeat_reject'));
  put(3, 100); put(3, 100, 2);
  assert.equal(close(must(release(ready(amended), 3))).record.status, 'closed');
});

for (const present of [true, false]) test('A10c: kiểm soát gỡ M3 khi khởi đầu ' + (present ? 'đã' : 'chưa') + ' đo M3', t => {
  const { db, c, n, testId, op, put, create, ready, release } = setup(t);
  const lot = must(c.saveLot({ data: { level: 3, lotNo: 'A3', groupId: op.groupId } }, actor));
  const assign = qcLotId => c.saveTestLevel({ testId, data: { level: 3, qcLotId, mean: 100, sd: 2 } }, actor);
  must(assign(lot.id));
  put(1, 107); put(1, 100, 2);
  if (present) put(1, 100, 3);
  const d = create(1);
  const target = c.listTestLevels(testId).find(l => l.level === 3);
  const remove = c.saveTargetMatrix({ level: 3, items: [{ testId, planned: false, qcLotId: '', mean: target.mean, sd: target.sd,
    low: target.low, high: target.high, expectedLotId: target.qc_lot_id, expectedLevelVersion: target.edit_version, expectedPlanVersion: null }] }, actor);
  if (!present) {
    must(remove);
    assert.deepEqual(nceOperationalLevels(db, testId), [1, 2]);
    return;
  }
  assert.equal(remove.error.code, 'nce-required-level');
  assert.equal(assign('').error.code, 'nce-required-level');
  assert.deepEqual(nceOperationalLevels(db, testId), [1, 2, 3]);
  // Mô phỏng dữ liệu cũ đã gỡ M3 trước khi có chốt chặn.
  db.prepare('UPDATE test_levels SET qc_lot_id=NULL WHERE test_id=? AND level=3').run(testId);
  assert.match(n.getNce(d.record.id, actor).missing.find(p => p.code === 'rerun-inactive-level').message, /M3.+Mean\/SD/);
  must(assign(lot.id));
  put(3, 100); put(3, 100, 2); put(3, 100, 3);
  assert.equal(must(release(ready(d), 3)).record.status, 'released');
  must(assign(''));
});
