// Hồi quy ảnh hưởng bệnh nhân, CAPA và phê duyệt trên SQLite trong bộ nhớ.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { makeOperationalQc } from './helpers/operational-fixture.mjs';
import { createIqcNce, ensureUser, must, releaseWith, validTechnicalAssessment, reviewedInput } from './helpers/nce-flow.mjs';

const require = createRequire(import.meta.url);
const from = path => require('../../app-dist/main/' + path + '.js');
const { openDatabase } = from('db/open-database');
const { createConfigHandlers } = from('ipc/config-handlers');
const { createEntryHandlers } = from('ipc/entry-handlers');
const { createEqaHandlers } = from('ipc/eqa-handlers');
const { createNceHandlers } = from('ipc/nce-handlers');
const { checklistKeys } = from('domain/nce/checklist');
const { nceHistory } = from('domain/nce/presentation');
const { nceContentMissing } = from('domain/nce/gates');
const { canApproveNce } = from('domain/nce/permissions');
const { loadNce } = from('db/nce-repository');

const author = { userId: 'a', username: 'a', name: 'Người lập', role: 'admin', clientId: 'test' };
const operator = { ...author, userId: 'b', username: 'b', name: 'Người nộp trước' };
const reviewer = { ...author, userId: 'c', username: 'c', name: 'Người duyệt' };
const day = n => '2026-09-' + String(n).padStart(2, '0');
const run = n => ({ date: day(n), runId: '1' });
const low = { tier: 'low', tierReason: 'Đã đối chiếu số liệu toàn bộ', riskSeverity: 1, riskProbability: 1, riskLevel: 'low', riskBasis: 'Căn cứ SOP mẫu' };
const review = { result: 'effective', observationReason: 'SOP thử nghiệm cho phép đối chiếu thêm nhật ký giám sát', reviewedAt: day(4), evidence: 'Đã đối chiếu sau khắc phục', residualSeverity: 1, residualProbability: 1, residualLevel: 'low', residualBasis: 'Ma trận SOP mẫu' };

function setup(t) {
  const db = openDatabase(':memory:');
  t.after(() => db.close());
  for (const who of [author, operator, reviewer]) ensureUser(db, who);
  const c = createConfigHandlers(db), entry = createEntryHandlers(db), n = createNceHandlers(db);
  const instrumentId = must(c.saveInstrument({ data: { name: 'Máy A' } }, author)).id;
  const testId = must(c.saveTest({ data: { name: 'Glucose', instrumentId } }, author)).id;
  const op = makeOperationalQc(db, { testId, instrumentId, assignments: [{ level: 1, lotNo: 'A1' }] });
  must(c.saveTestLevel({ testId, data: { level: 1, qcLotId: op.lotIds[0], mean: 100, sd: 2 } }, author));
  const put = (date, val) => must(entry.addPoint({ data: { testId, level: 1, ...run(date), val } }, author));
  const attempt = (key, d, data = {}, who = author) => n[key]({ data: reviewedInput(n, d, data) }, who);
  const write = (key, d, data, who) => must(attempt(key, d, data, who), key);
  const patch = (d, changes) => write('updateNce', d, { patch: changes });
  const close = d => write('approveNce', write('submitNce', d), {}, reviewer);
  const create = () => { put(2, 107); return createIqcNce(n, author, testId, run(2)); };
  const basic = () => {
    const d = create();
    put(3, 100);
    return patch(releaseWith(n, author, d, run(3)), low);
  };
  const complete = (d, date) => {
    d = write('addNceAction', d, { action: { kind: 'corrective', description: 'Đối chiếu hai người trước khi trả kết quả', ownerUserId: author.userId, dueDate: day(date) } });
    return write('completeNceAction', d, { actionId: d.actions[0].id, doneAt: day(date), evidence: 'Đã thực hiện đối chiếu hai người' });
  };
  const capa = () => complete(patch(basic(), { tier: 'capa', causeStatus: 'identified', causeCategory: 'other',
    causeText: 'Lỗi đã xác định khi kiểm tra máy', effectivenessCriteria: 'QC sau xử lý đạt, không tái diễn' }), 4);
  const domain = d => loadNce(db, d.record.id, day(12), 30).dossier;
  return { db, n, instrumentId, testId, put, attempt, write, patch, close, create, basic, complete, capa, domain };
}

test('11 · Ghi quyết định mới không làm mất yêu cầu CAPA, chỉ đính chính đúng bản nhập nhầm có lý do', t => {
  const { basic, write, attempt, close } = setup(t);
  const key = 'recordNcePatientImpact';
  const affected = { outcome: 'reported_corrected', description: 'Đã đối chiếu và sửa báo cáo', resultCount: 3, reviewedCount: 12, reference: 'BC-1', notified: 'Đã báo cho khoa lúc 10 giờ' };
  const held = { outcome: 'not_reported', description: 'Đã giữ toàn bộ kết quả', resultCount: 0, heldCount: 0 };
  let d = write(key, basic(), { impact: affected });
  const original = d.decisions.at(-1);
  d = write(key, d, { impact: held });
  assert.ok(d.capa_triggers.some(c => c.code === 'patient'));
  assert.equal(attempt('submitNce', d).error.code, 'gate');
  const correction = { ...held, correctsDecisionId: original.id, correctionReason: 'Chọn nhầm kết luận, đã đối chiếu nhật ký' };
  assert.equal(attempt(key, d, { impact: { ...correction, correctsDecisionId: d.decisions.at(-1).id } }).error.code, 'invalid-impact-correction');
  assert.equal(attempt(key, d, { impact: { ...correction, correctionReason: '' } }).error.code, 'missing-impact-correction-reason');
  d = write(key, d, { impact: { ...affected, reference: 'BC-2' } });
  const second = d.decisions.at(-1);
  d = write(key, d, { impact: correction });
  assert.equal(attempt(key, d, { impact: correction }).error.code, 'invalid-impact-correction');
  assert.ok(d.capa_triggers.some(c => c.code === 'patient'));
  d = write(key, d, { impact: { ...correction, correctsDecisionId: second.id } });
  assert.ok(!d.capa_triggers.some(c => c.code === 'patient'));
  assert.equal(d.decisions.find(x => x.id === original.id).payload_json, original.payload_json);
  assert.ok(nceHistory(d).some(row => row.detail.includes('Đính chính quyết định #2') && row.detail.includes(correction.correctionReason)));
  assert.equal(close(d).record.status, 'closed');
});

test('16 · Không hạ tầng khi phải theo dõi thêm hoặc căn cứ hiệu lực thay đổi, kể cả cùng bản sửa', t => {
  const { capa, write, patch, attempt, domain, close } = setup(t);
  let d = capa();
  assert.equal(attempt('updateNce', d, { patch: low, confirmCapaCorrection: true }).error.code, 'tier-capa-required');
  d = write('reviewNceEffectiveness', d, { review: { ...review, result: 'extend' } });
  const reject = (patch = low) => assert.equal(attempt('updateNce', d, { patch }).error.code, 'tier-capa-required');
  reject();
  assert.ok(nceContentMissing({ ...domain(d), tier: 'low' }).some(m => m.code === 'effectiveness-not-effective'));
  d = write('reviewNceEffectiveness', d, { review });
  const change = { causeText: 'Đã tìm thấy nguyên nhân khác khi điều tra lại' };
  reject({ ...low, ...change });
  d = patch(d, change);
  reject();
  assert.ok(nceContentMissing({ ...domain(d), tier: 'low' }).some(m => m.code === 'effectiveness-basis-changed'));
  d = write('reviewNceEffectiveness', d, { review });
  assert.equal(close(patch(d, low)).record.status, 'closed');
});

test('16 · Mở CAPA nhầm chỉ đính chính khi đủ quyền, có lý do, xác nhận và lưu dấu người quyết định', t => {
  const { db, basic, patch, attempt, write, domain, close } = setup(t);
  const tech = { ...operator, userId: 'tech', role: 'technician' };
  ensureUser(db, tech);
  let d = patch(basic(), { tier: 'capa', tierReason: '' });
  const request = { patch: { tier: 'low', tierReason: 'Chọn nhầm tầng khi lập hồ sơ' }, confirmCapaCorrection: true };
  assert.equal(attempt('updateNce', d, request, tech).error.code, 'forbidden-release');
  assert.equal(attempt('updateNce', d, { patch: { tier: 'low' } }).error.code, 'tier-reason');
  assert.equal(attempt('updateNce', d, { patch: request.patch }).error.code, 'confirm-capa-correction');
  assert.equal(attempt('updateNce', d, { patch: { tier: '' } }).error.code, 'invalid-tier');
  d = write('updateNce', d, request, operator);
  assert.equal(canApproveNce(operator, domain(d)).ok, false);
  assert.ok(nceHistory(d).some(row => row.detail.includes(request.patch.tierReason)));
  assert.ok(nceContentMissing({ ...domain(d), unconfirmedCapaDowngrade: true }).some(m => m.code === 'tier-capa-required'));
  assert.equal(close(d).record.status, 'closed');
});

test('17 · Kiểm mức phân loại ngoài điểm nguy cơ, kiểm lại bản cũ cả khi cùng điểm', t => {
  const { capa, attempt, write, domain, close } = setup(t);
  let d = capa();
  assert.equal(attempt('reviewNceEffectiveness', d, { review: { ...review, residualLevel: 'critical' } }).error.code, 'residual-level-above-initial');
  assert.equal(attempt('reviewNceEffectiveness', d, { review: { ...review, residualSeverity: 2 } }).error.code, 'residual-above-initial');
  d = write('reviewNceEffectiveness', d, { review });
  const old = domain(d);
  old.effectivenessReviews[0].residualLevel = 'high';
  assert.ok(nceContentMissing(old).some(m => m.code === 'residual-level-above-initial'));
  assert.equal(close(d).record.status, 'closed');
});

function eqaSource({ db, n, testId }) {
  const eqa = createEqaHandlers(db);
  const input = {
    round: { program: 'VEQAS', provider: 'Trung tâm', programCode: 'BC', unitCode: '100', year: 2026, round: 'ĐỢT 01', reportDate: day(1) },
    rows: [{ code: 'GLUC', instrument: 'Máy A', sample: 'M1', unit: 'mmol/L', result: 8.5, assigned: 5, sigmaP: 1, zProvider: 3.5, peer: {} }],
    source: 'pdf', mappings: [{ code: 'GLUC', instrument: 'Máy A', testId }],
  };
  const first = must(eqa.importEqaRound({ data: input }, author));
  const resultId = first.results[0].id;
  const create = (who = author) => must(n.createNce({ data: {
    source: 'eqa', eqaResultId: resultId, expectedEqaFingerprint: eqa.getEqaCorrectiveEvidence({ resultId }).fingerprint,
    eqaRunDate: day(1), description: 'Kết quả ngoại kiểm không đạt', correction: 'Đã đối chiếu báo cáo và dữ liệu gốc',
    holdResults: false, detectedAt: day(1), ownerUserId: who.userId,
  } }, who));
  return { eqa, input, first, create };
}

function eqaCase(t) {
  const f = setup(t);
  const { instrumentId, put, patch, write, complete } = f;
  const { eqa, input, first, create } = eqaSource(f);
  let d = create();
  d = patch(d, { ...low, tier: 'capa', causeStatus: 'identified', causeCategory: 'eqa_administrative',
    checklist: Object.fromEntries(checklistKeys('eqa', true).map(k => [k, { status: 'ok', note: 'Đã đối chiếu chứng từ' }])),
    causeText: 'Đã xác định lỗi khi gửi kết quả', effectivenessCriteria: 'Đợt kế tiếp đạt, nội kiểm cùng ngày đạt' });
  d = write('recordNcePatientImpact', d, { impact: { outcome: 'not_applicable', description: 'Lỗi hành chính khi gửi ngoại kiểm', resultCount: null } });
  d = write('releaseNce', d, { release: { notApplicable: true, exemptionBasis: 'SOP-EQA-02 miễn cho lỗi hành chính', reason: 'Lỗi hành chính khi gửi ngoại kiểm' } });
  d = complete(d, 2);
  const publish = (secondDate, fromFile = false, replace = false) => {
    const sourceFiles = [day(4), secondDate].map((reportDate, i) => ({
      fileName: 'M' + (i + 1) + '.pdf', sha256: String(i).repeat(64), creationDate: i && fromFile ? reportDate : day(4),
      report: { reportCode: 'BC-' + i, instrumentId, samples: ['M' + (i + 1)], reportDate, reportDateFromFile: i === 1 && fromFile, assignedLevel: '' },
    }));
    must(eqa.importEqaRound({ data: { ...input, round: { ...input.round, round: 'ĐỢT 02', reportDate: day(4) },
      rows: sourceFiles.map(file => ({ ...input.rows[0], result: 5, zProvider: 0, sample: file.report.samples[0] })),
      sourceFiles, ...(replace && { replaceReason: 'Đối chiếu lại ngày phát hành' }) } }, author));
  };
  must(eqa.saveEqaSchedule({ data: { programId: first.round.program_id, year: 2026, round: 'ĐỢT 02', runDate: day(3), dueDate: day(4), instrumentIds: [instrumentId] } }, author));
  put(3, 100);
  return { ...f, publish, d };
}

test('18 · Phát hành trước ngày chạy ở riêng mẫu thứ hai chặn ghi hiệu quả và kiểm lại khi duyệt', t => {
  const { publish, d, attempt, write } = eqaCase(t);
  publish(day(2));
  const bad = attempt('reviewNceEffectiveness', d, { review: { ...review, eqaDateBasis: 'Xác nhận đã xem báo cáo' } });
  assert.equal(bad.error.code, 'effectiveness-eqa');
  assert.match(bad.error.message, /M2 trước ngày chạy/);
  publish(day(3), false, true);
  const pending = write('submitNce', write('reviewNceEffectiveness', d, { review }));
  publish(day(2), false, true);
  assert.equal(attempt('approveNce', pending, {}, reviewer).error.code, 'gate');
});

test('18 · Ngày tạo PDF sớm hơn ngày chạy cần đối chiếu nguồn, lưu căn cứ cùng quyết định', t => {
  const { publish, d, attempt, write, close } = eqaCase(t);
  publish(day(2), true);
  assert.equal(attempt('reviewNceEffectiveness', d, { review }).error.code, 'effectiveness-eqa-source');
  const eqaDateBasis = 'Đã kiểm tra bản giấy phát hành ngày 04/09/2026';
  const updated = write('reviewNceEffectiveness', d, { review: { ...review, eqaDateBasis } });
  assert.equal(JSON.parse(updated.decisions.at(-1).payload_json).eqaDateBasis, eqaDateBasis);
  assert.equal(close(updated).record.status, 'closed');
});

test('09 · Hồ sơ ngoại kiểm lập nhầm chưa ghi gì: chỉ người có quyền duyệt huỷ được, kết quả lập lại được hồ sơ', t => {
  const f = setup(t), { create } = eqaSource(f), { db, attempt, write, patch } = f;
  const tech = { ...operator, userId: 't', username: 't', name: 'Kỹ thuật viên', role: 'technician' };
  ensureUser(db, tech);
  const reason = 'Lập nhầm kết quả ngoại kiểm khác', d = create(tech);
  assert.equal(d.record.tier, 'capa');
  assert.equal(attempt('cancelNce', d, { reason }, tech).error.code, 'cancel-needs-approval');
  assert.equal(write('cancelNce', d, { reason }, reviewer).record.status, 'cancelled');

  // Đã ghi quyết định, nguyên nhân hoặc hành động thì vẫn là nghĩa vụ CAPA.
  const action = { kind: 'corrective', description: 'Đối chiếu hai người trước khi gửi', ownerUserId: author.userId, dueDate: day(5) };
  let again = create();
  again = write('addNceAction', again, { action });
  assert.equal(attempt('cancelNce', again, { reason }, reviewer).error.code, 'cancel-capa');
  again = write('cancelNceAction', again, { actionId: again.actions[0].id, reason: 'Hành động tạo nhầm hồ sơ' });
  assert.equal(write('cancelNce', again, { reason }, reviewer).record.status, 'cancelled');
  const cause = patch(create(), { causeStatus: 'identified', causeCategory: 'eqa_administrative', causeText: 'Đã xác định lỗi khi gửi kết quả' });
  assert.equal(attempt('cancelNce', cause, { reason }, reviewer).error.code, 'cancel-capa');
});

test('19 · Ngày dự kiến không trước phát hiện, kiểm cả hồ sơ cũ và cho phép cùng ngày', t => {
  const { capa, attempt, patch, domain } = setup(t);
  const d = capa();
  assert.equal(attempt('updateNce', d, { patch: { effectivenessReviewDue: day(1) } }).error.code, 'invalid-review-due');
  assert.ok(nceContentMissing({ ...domain(d), effectivenessReviewDue: day(1) }).some(m => m.code === 'effectiveness-invalid-due'));
  assert.equal(patch(d, { effectivenessReviewDue: day(2) }).record.effectiveness_review_due, day(2));
});

test('20 · Bàn giao không khôi phục tính độc lập của người từng nộp duyệt', t => {
  const { basic, write, patch, attempt, domain } = setup(t);
  let d = patch(basic(), { ownerUserId: operator.userId });
  d = patch(d, { ownerUserId: author.userId });
  assert.equal(canApproveNce(operator, domain(d)).ok, false);
  d = patch(d, { ownerUserId: operator.userId });
  d = write('submitNce', d, {}, operator);
  d = write('returnNce', d, { note: 'Rà soát lại hồ sơ trước khi duyệt' });
  d = write('submitNce', patch(d, { ownerUserId: author.userId }));
  const denied = attempt('approveNce', d, {}, operator);
  assert.equal(denied.error.code, 'not-independent');
  assert.match(denied.error.message, /đã nộp duyệt/);
  const exception = canApproveNce(operator, domain(d), { enabled: true, sopRef: 'SOP-02' });
  assert.equal(exception.usedException, true);
  assert.deepEqual(exception.conflicts, ['người từng phụ trách hồ sơ', 'người đã nộp duyệt']);
  assert.equal(write('approveNce', d, {}, reviewer).record.status, 'closed');
});

test('21 · Lịch sử phân biệt nháp và bản chính thức, đối chiếu kết luận và nguồn tại thời điểm ghi', t => {
  const { create, write } = setup(t);
  const save = (d, draft, text) => write('recordNceTechnicalAssessment', d, { draft, assessment: { ...validTechnicalAssessment, technicalConclusion: text } });
  let d = save(create(), true, 'Bản nháp đầu tiên');
  d = save(d, true, 'Bản nháp bổ sung');
  d = save(d, false, 'Kết luận sau khi kiểm tra lần một');
  d = save(d, false, 'Kết luận bổ sung sau rà soát');
  const history = nceHistory(d);
  assert.ok(history.some(row => row.title.startsWith('Lưu nháp')));
  assert.ok(history.some(row => row.title.startsWith('Cập nhật bản nháp')));
  assert.ok(history.some(row => row.title.startsWith('Kết thúc bản nháp')));
  assert.ok(history.every(row => !row.detail.includes('technicalDraft')));
  const first = history.find(row => row.title.endsWith('chính thức 1'));
  const next = history.find(row => row.title.endsWith('chính thức 2'));
  assert.equal(first.detail, 'Kết luận sau khi kiểm tra lần một');
  assert.ok(first.fields.some(([, value]) => value === validTechnicalAssessment.verificationMethod));
  assert.ok(next.fields.some(([, value]) => value === first.detail + ' → ' + next.detail));
  assert.equal(next.actor, author.name);
  assert.ok(next.at);
});
