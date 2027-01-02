// Hồi quy rà soát 02/01/2027: điều kiện ký phiếu ngoại kiểm, hiệu lực chữ ký
// và nội dung in. Mỗi ca dùng cơ sở dữ liệu riêng trong bộ nhớ.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { ensureUser } from './helpers/nce-flow.mjs';
import { initialEqaReportDraft, rebaseEqaReportDraft } from '../renderer/lib/eqa-report-draft.ts';
const require = createRequire(import.meta.url);
const { openDatabase } = require('../../app-dist/main/db/open-database.js');
const { createConfigHandlers } = require('../../app-dist/main/ipc/config-handlers.js');
const { createEqaHandlers } = require('../../app-dist/main/ipc/eqa-handlers.js');
const { createNceHandlers } = require('../../app-dist/main/ipc/nce-handlers.js');
const { eqaPaperModel } = require('../../app-dist/main/domain/eqa/report-form.js');
const { eqaInvestigationReasons } = require('../../app-dist/main/domain/eqa/investigation.js');

const admin = { userId: 'admin', username: 'admin', name: 'Người ký', role: 'admin', clientId: 'test' };
const must = r => { assert.equal(r.ok, true, JSON.stringify(r.error)); return r.data; };
const NOW = new Date('2027-01-02T03:00:00Z');

function setup(t, { z = 0.5, year = 2026 } = {}) {
  t.mock.timers.enable({ apis: ['Date'], now: NOW });
  const db = openDatabase(':memory:');
  t.after(() => db.close());
  ensureUser(db, admin);
  const c = createConfigHandlers(db), eqa = createEqaHandlers(db), nce = createNceHandlers(db);
  const machine = must(c.saveInstrument({ data: { name: 'Máy A' } }, admin));
  const assay = must(c.saveTest({ data: { name: 'Glucose', instrumentId: machine.id } }, admin));
  const add = (n = 1, value = z, extra = {}) => must(eqa.importEqaRound({ data: {
    round: { program: 'VEQAS', provider: 'Trung tâm', programCode: 'BC', unitCode: '100', year, round: `ĐỢT ${String(n).padStart(2, '0')}`, reportDate: year === 2027 ? '2027-01-01' : `${year}-${String(n).padStart(2, '0')}-20` },
    rows: [{ code: 'GLUC', instrument: 'Máy A', sample: 'M1', unit: 'mmol/L', result: 5 + value, assigned: 5, sigmaP: 1, zProvider: value, peer: {} }],
    source: 'pdf', sourceName: 'bc.pdf', mappings: [{ code: 'GLUC', instrument: 'Máy A', testId: assay.id }], ...extra } }, admin));
  const first = add();
  const scopeOf = round => ({ programId: round.program_id, year: round.year, roundId: round.id });
  const scope = scopeOf(first.round), annual = { programId: scope.programId, year };
  const sign = (at, kind, extra = {}) => {
    const report = eqa.getEqaReport(at);
    return eqa.reviewEqaReport({ data: { scope: report.scope, expectedFingerprint: report.fingerprint, expectedEvidence: report.evidence_key,
      expectedReviewId: report.reviews[0]?.id ?? '', kind, conclusion: 'Đã đối chiếu toàn bộ báo cáo.', communication: 'Đã truyền đạt cho tổ chuyên môn.',
      warningNote: '', receivedDate: '2027-01-01', nextReviewDate: '', alternatives: [], ...extra } }, admin);
  };
  const signBoth = (at, extra) => { must(sign(at, 'preliminary_review', extra)); return must(sign(at, 'analysis_review', extra)); };
  const current = at => eqa.getEqaReport(at).reviews.map(r => r.current);
  const createNce = resultId => must(nce.createNce({ data: { source: 'eqa', eqaResultId: resultId,
    expectedEqaFingerprint: eqa.getEqaCorrectiveEvidence({ resultId }).fingerprint, eqaRunDate: '2026-01-10', description: 'Kết quả ngoại kiểm không đáp ứng tiêu chí.',
    correction: 'Đã đối chiếu báo cáo và dữ liệu gốc.', holdResults: false, detectedAt: '2027-01-01', ownerUserId: admin.userId } }, admin));
  return { db, c, eqa, nce, machine, assay, add, first, scope, scopeOf, annual, sign, signBoth, current, createNce };
}

test('kết quả không chấp nhận phải có hồ sơ NCE thật trước khi ký phân tích', t => {
  const { eqa, nce, scope, first, sign, createNce } = setup(t, { z: 3.5 });
  must(sign(scope, 'preliminary_review'));
  for (const extra of [{}, { carDecision: 'proposed' }, { carDecision: 'recorded', carReference: 'CAR-2026-01' }]) {
    const denied = sign(scope, 'analysis_review', { assessment: 'appropriate', ...extra });
    assert.equal(denied.error.code, 'investigation');
    assert.match(denied.error.message, /Glucose · Máy A · ĐỢT 01/);
  }
  const { record } = createNce(first.results[0].id);
  const report = eqa.getEqaReport(scope);
  assert.deepEqual(report.investigation, { required: 1, unlinked: [], reference: record.nce_id });
  assert.equal(sign(scope, 'analysis_review').error.code, 'carDecision', 'không được để "Chưa ghi nhận"');
  assert.equal(sign(scope, 'analysis_review', { carDecision: 'recorded', carReference: 'NCE-20270102-99' }).error.code, 'carReference');
  const draft = initialEqaReportDraft(report, 'analysis_review');
  assert.deepEqual([draft.carDecision, draft.carReference], ['recorded', record.nce_id], 'điền sẵn mã hồ sơ đang liên kết');
  must(sign(scope, 'analysis_review', { carDecision: draft.carDecision, carReference: draft.carReference }));
  // Huỷ hồ sơ: kết quả lại thiếu hồ sơ, lần ký sau bị chặn.
  const fresh = nce.getNce(record.id, admin).record;
  must(nce.cancelNce({ data: { id: fresh.id, expectedVersion: fresh.row_version, reason: 'Lập nhầm hồ sơ cho kết quả này.' } }, admin));
  assert.equal(sign(scope, 'analysis_review', { carDecision: 'recorded', carReference: record.nce_id }).error.code, 'investigation');
});

test('bản nháp có trước hồ sơ nhận mã khi đối chiếu lại, không ghi đè lựa chọn của người xem xét', t => {
  const { eqa, scope, first, createNce } = setup(t, { z: 3.5 });
  const draft = initialEqaReportDraft(eqa.getEqaReport(scope), 'preliminary_review');
  assert.equal(draft.carDecision, 'pending');
  const { record } = createNce(first.results[0].id);
  const report = eqa.getEqaReport(scope);
  assert.equal(rebaseEqaReportDraft(draft, report).carReference, record.nce_id);
  assert.equal(rebaseEqaReportDraft({ ...draft, carDecision: 'proposed' }, report).carDecision, 'proposed');
});

test('thiếu dấu căn cứ thì không ký được phiếu đợt', t => {
  const { scope, sign } = setup(t);
  assert.equal(sign(scope, 'preliminary_review', { expectedEvidence: undefined }).error.code, 'stale');
});

test('báo mọi ô còn thiếu trong một lần, theo thứ tự trên màn hình', t => {
  const { scope, sign } = setup(t, { z: 2.5 });
  const { error } = sign(scope, 'preliminary_review', { receivedDate: '', conclusion: '', communication: '' });
  assert.equal(error.code, 'receivedDate');
  assert.match(error.message, /Cần sửa thêm: Nhận xét sơ khởi, Xử lý cảnh báo, Truyền đạt cho nhân viên\.$/);
});

test('đổi tên xét nghiệm, tên máy không làm mất hiệu lực chữ ký hay báo đổi căn cứ', t => {
  const { db, eqa, c, machine, assay, scope, annual, signBoth, sign, current } = setup(t);
  const other = must(c.saveTest({ data: { name: 'Urê', instrumentId: machine.id } }, admin));
  must(eqa.importEqaRound({ data: { round: { program: 'VEQAS', provider: 'Trung tâm', programCode: 'BC', unitCode: '100', year: 2026, round: 'ĐỢT 01', reportDate: '2026-01-20' },
    rows: [{ code: 'URE', instrument: 'Máy A', sample: 'M2', unit: 'mmol/L', result: 5, assigned: 5, sigmaP: 1, zProvider: 0, peer: {} }],
    source: 'pdf', mappings: [{ code: 'URE', instrument: 'Máy A', testId: other.id }] } }, admin));
  signBoth(scope);
  must(sign(annual, 'system_review', { nextReviewDate: '2027-06-01' }));
  // Tên mới đổi cả thứ tự dòng trên phiếu.
  db.prepare("UPDATE tests SET display_name='Xét nghiệm đường huyết' WHERE id=?").run(assay.id);
  db.prepare("UPDATE instruments SET name='Máy Z phòng 2' WHERE id=?").run(machine.id);
  const report = eqa.getEqaReport(scope);
  assert.deepEqual(report.rounds[0].results.map(r => r.test_name), ['Urê', 'Xét nghiệm đường huyết']);
  assert.deepEqual(current(scope), [true, true]);
  assert.equal(report.live_evidence_changed, false);
  assert.deepEqual(current(annual), [true]);
});

test('phiếu ký bằng dấu cũ vẫn hiệu lực sau nâng cấp và hết hiệu lực khi số liệu đổi', t => {
  const { db, eqa, add, scope, signBoth, current } = setup(t);
  signBoth(scope);
  for (const row of db.prepare("SELECT id,payload_json FROM eqa_decisions WHERE type LIKE '%_review'").all()) {
    const p = JSON.parse(row.payload_json);
    delete p.fingerprintVersion;
    p.fingerprint = p.snapshot.fingerprint = 'dau-cu';
    p.snapshot.evidence_key = 'can-cu-cu';
    for (const r of p.snapshot.reviews) r.fingerprint = 'dau-cu';
    db.prepare('UPDATE eqa_decisions SET payload_json=? WHERE id=?').run(JSON.stringify(p), row.id);
  }
  const report = eqa.getEqaReport(scope);
  assert.deepEqual(report.reviews.map(r => r.current), [true, true]);
  assert.equal(report.live_evidence_changed, false);
  assert.equal(eqaPaperModel(eqa.getEqaReport(scope, report.reviews[0].id)).preliminary.signed, true, 'mở lại từ lịch sử vẫn đủ hai chữ ký');
  add(1, 1.5, { replaceReason: 'Sửa kết quả theo báo cáo đính chính.' });
  assert.deepEqual(current(scope), [false, false]);
});

test('phiếu năm đã qua không đổi theo danh mục hôm nay; năm đang chạy thì có', t => {
  const { db, c, eqa, machine, assay, annual, scope, signBoth, sign, current } = setup(t, { year: 2025 });
  db.prepare("INSERT INTO qc_points(id,test_id,level,date,run_id,lot,val) VALUES ('q','" + assay.id + "',1,'2025-03-01','1','L',5)").run();
  signBoth(scope);
  must(sign(annual, 'system_review', { nextReviewDate: '2027-06-01' }));
  const later = must(c.saveTest({ data: { name: 'Xét nghiệm mới 2027', instrumentId: machine.id } }, admin));
  assert.deepEqual(eqa.getEqaReport(annual).coverage.missing, []);
  assert.deepEqual(current(annual), [true]);
  db.prepare('UPDATE tests SET active=0 WHERE id=?').run(assay.id);
  assert.deepEqual(current(annual), [true]);
  // Xét nghiệm có chạy nội kiểm trong năm ấy mà không có ngoại kiểm vẫn phải nêu.
  db.prepare("INSERT INTO qc_points(id,test_id,level,date,run_id,lot,val) VALUES ('q2',?,1,'2025-05-01','1','L',5)").run(later.id);
  assert.deepEqual(eqa.getEqaReport(annual).coverage.missing.map(m => m.test_id), [later.id]);
});

test('phiếu năm đang chạy cần xem lại khi có thêm xét nghiệm chưa bao phủ, không khi bớt', t => {
  const { c, db, machine, annual, scope, signBoth, sign, current } = setup(t, { year: 2027 });
  const extra = must(c.saveTest({ data: { name: 'Urê', instrumentId: machine.id } }, admin));
  const receivedDate = '2027-01-02';
  signBoth(scope, { receivedDate });
  must(sign(annual, 'system_review', { nextReviewDate: '2027-06-01', alternatives: [{ testId: extra.id, method: 'So sánh liên phòng', reason: 'Chưa có mẫu', result: 'Đạt tiêu chí' }] }));
  db.prepare('UPDATE tests SET active=0 WHERE id=?').run(extra.id);
  assert.deepEqual(current(annual), [true]);
  must(c.saveTest({ data: { name: 'Creatinin', instrumentId: machine.id } }, admin));
  assert.deepEqual(current(annual), [false]);
});

test('nhập bù đợt cũ chỉ mở lại đợt có tín hiệu mới, không mở lại vì điểm J đổi', t => {
  const { add, scopeOf, signBoth, current } = setup(t, { z: -0.5 });
  const later = [4, 5, 6, 7, 8].map(n => scopeOf(add(n, 0.5).round));
  for (const at of later) signBoth(at);
  add(3, 1.2);
  assert.deepEqual(later.map(at => current(at)[0]), [true, true, true, true, false], 'chỉ đợt 8 vừa đủ 6 đợt cùng phía');
});

test('một kết quả |z| ≥ 3 đơn lẻ bắt buộc điều tra nhưng không gọi là tín hiệu chuỗi', t => {
  const { eqa, scope, add, scopeOf } = setup(t, { z: 3.5 });
  const [single] = eqa.getEqaReport(scope).rounds[0].results;
  assert.deepEqual(single.trend.signals, ['reject', 'j_score'], 'tín hiệu N-07 giữ nguyên');
  assert.deepEqual(eqaInvestigationReasons(single), { required: true, reasons: ['Kết quả không chấp nhận'] });
  assert.match(eqaPaperModel(eqa.getEqaReport(scope)).trend, /Chưa đủ số đợt/);
  // Điểm J tích từ các đợt trước thì vẫn là tín hiệu qua nhiều đợt.
  add(2, -1.5);
  const mixed = add(3, -3.2);
  assert.match(eqaPaperModel(eqa.getEqaReport(scopeOf(mixed.round))).trend, /Có tín hiệu chuỗi/);
});

test('phiếu in phân biệt ngày phát hành với ngày tạo tệp PDF', t => {
  const { eqa, add, scopeOf, machine } = setup(t);
  const file = fromFile => ({ sourceFiles: [{ fileName: 'v.pdf', sha256: (fromFile ? 'a' : 'b').repeat(64), creationDate: '2026-02-20',
    report: { reportCode: 'R', instrumentId: machine.id, samples: ['M1'], reportDate: '2026-02-20', assignedLevel: '', reportDateFromFile: fromFile } }] });
  const model = (n, fromFile) => eqaPaperModel(eqa.getEqaReport(scopeOf(add(n, 0.5, file(fromFile)).round)));
  assert.equal(model(2, true).reportDate, 'Chưa ghi trên báo cáo (tệp tạo ngày 20/02/2026)');
  assert.equal(model(3, false).reportDate, '20/02/2026');
});

test('phiếu năm nêu số đợt đã ký thay cho ô sơ khởi trống; phụ lục in nhóm nguyên nhân', t => {
  const { eqa, nce, annual, scope, first, createNce, signBoth } = setup(t, { z: 3.5 });
  assert.match(eqaPaperModel(eqa.getEqaReport(annual)).signedRounds, /^0\/1 đợt/);
  const { record } = createNce(first.results[0].id);
  must(nce.updateNce({ data: { id: record.id, expectedVersion: record.row_version,
    patch: { causeStatus: 'identified', causeCategory: 'eqa_administrative', causeText: 'Gõ nhầm dấu thập phân.' } } }, admin));
  const report = signBoth(scope, { carDecision: 'recorded', carReference: record.nce_id });
  assert.equal(report.paper_evidence[0].nce.detail.cause, 'Đã xác định · Lỗi hành chính · Gõ nhầm dấu thập phân.');
  assert.match(eqaPaperModel(eqa.getEqaReport(annual)).signedRounds, /^1\/1 đợt/);
});
