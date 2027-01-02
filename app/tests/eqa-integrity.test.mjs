// Hồi quy E01–E15. Mỗi ca dùng cơ sở dữ liệu riêng, PDF chỉ sửa trên bản sao.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { openDatabase } = require('../../app-dist/main/db/open-database.js');
const { createConfigHandlers } = require('../../app-dist/main/ipc/config-handlers.js');
const { createEqaHandlers } = require('../../app-dist/main/ipc/eqa-handlers.js');
const { createSigmaHandlers } = require('../../app-dist/main/ipc/sigma-handlers.js');
const { createNceHandlers } = require('../../app-dist/main/ipc/nce-handlers.js');
const { eqaReviewDateNotice } = require('../../app-dist/main/domain/eqa/report-source.js');
const { eqaPaperModel } = require('../../app-dist/main/domain/eqa/report-form.js');
const { eqaSubmittedDate } = require('../../app-dist/main/domain/eqa/schedule.js');
const { groupEqaSources } = require('../../app-dist/main/domain/eqa/import.js');
const { parseEqaPdfReport } = require('../../app-dist/main/domain/eqa/pdf-report.js');
const { eqaClass, eqaRoundZ } = require('../../app-dist/main/domain/eqa/evaluation.js');
const { eqaSeries } = require('../../app-dist/main/domain/eqa/series.js');
const veqas = () => structuredClone(require('./fixtures/veqas-bc20c-dot09.json'));
const riqas = () => structuredClone(require('./fixtures/riqas-mc-cycle23-sample7.json'));
const actor = { userId: 'admin', username: 'admin', name: 'Quản trị', role: 'admin', clientId: 'test' };
const other = { ...actor, userId: 'admin2', name: 'Người thứ hai', clientId: 'test2' };
const must = r => { assert.equal(r.ok, true, JSON.stringify(r.error)); return r.data; };
const round = { program: 'VEQAS', provider: 'Trung tâm', programCode: 'BC', unitCode: '100', year: 2026, round: 'ĐỢT 01', reportDate: '2026-02-28' };

function setup(t) {
  const db = openDatabase(':memory:');
  t.after(() => db.close());
  const c = createConfigHandlers(db), e = createEqaHandlers(db);
  const [a, b] = ['Máy A', 'Máy B'].map(name => must(c.saveInstrument({ data: { name } }, actor)).id);
  const assay = { name: 'Sodium (Na)', instrumentId: a, unit: 'mmol/L', teaRefKey: 'qclab-sodium', operationalTeaSource: 'clia' };
  const id = must(c.saveTest({ data: assay }, actor)).id;
  const input = (row = {}, metadata = {}, testId = id) => ({
    round: { ...round, ...metadata }, source: 'pdf', sourceName: 'bc.pdf',
    rows: [{ ref: 'Na', code: 'Na', instrument: 'Máy A', sample: 'M1', unit: 'mmol/L', result: 141, assigned: 140, sigmaP: 1, zProvider: 1, peer: {}, ...row }],
    mappings: [{ code: 'Na', instrument: row.instrument || 'Máy A', testId }],
  });
  const add = (...args) => must(e.importEqaRound({ data: input(...args) }, actor));
  const plan = { programName: round.program, provider: round.provider, year: 2026, round: round.round, dueDate: '2026-02-12', runDate: '2026-02-10' };
  const schedule = (instrumentIds = [], id) => must(e.saveEqaSchedule({ id, expectedVersion: id && e.listEqaSchedule().find(s => s.id === id).edit_version, data: { ...plan, instrumentIds } }, actor));
  return { db, c, e, a, b, id, assay, input, add, schedule, plan };
}

for (const reverse of [false, true]) test(`E01 · Bias đúng ngày từng mẫu, từng máy, nhập ngược = ${reverse}`, t => {
  const { db, c, e, id, assay, b, add, input } = setup(t);
  const sigma = createSigmaHandlers(db);
  const second = must(c.saveTest({ data: { ...assay, instrumentId: b } }, actor)).id;
  const samples = [[{ sample: 'M1' }], [{ sample: 'M2' }, { reportDate: '2026-03-01' }]];
  for (const args of reverse ? samples.reverse() : samples) add(...args);
  add({ instrument: 'Máy B' }, { reportDate: '2026-04-01' }, second);
  const dates = (test, period) => sigma.eqaBias(test, period, 1, 1).included.map(s => s.reportDate);
  assert.deepEqual(dates(id, '2026-02'), ['2026-02-28']);
  assert.deepEqual(dates(id, '2026-03'), ['2026-03-01']);
  assert.deepEqual(dates(second, '2026-04'), ['2026-04-01']);
  must(e.importEqaRound({ data: { ...input({}, { reportDate: '2026-05-01' }), replaceReason: 'Đổi ngày phát hành của mẫu M1' } }, actor));
  assert.deepEqual(dates(id, '2026-02'), []);
  assert.deepEqual(dates(id, '2026-05'), ['2026-05-01']);
  assert.deepEqual(dates(id, '2026-03'), ['2026-03-01']);
});

test('E02 · ghi theo ánh xạ đã lưu hoặc bản nháp đều phải phát hiện ánh xạ đổi sau khi xem trước', t => {
  const { c, e, a, id, add, input } = setup(t);
  add();
  const newId = must(c.saveTest({ data: { name: 'Sodium ion', instrumentId: a, unit: 'mmol/L' } }, actor)).id;
  const draft = input({}, { round: 'ĐỢT 02' });
  const batch = { ...draft, mappings: [] };
  const previews = [draft, batch].map(data => must(e.previewEqaImport({ data })));
  must(e.importEqaRound({ data: input({}, { round: 'ĐỢT 03' }, newId) }, other));
  for (const [i, data] of [draft, batch].entries()) {
    assert.equal(previews[i].pairs[0].test_id, id);
    assert.equal(e.importEqaRound({ data: { ...data, expectedMappingFingerprint: previews[i].mapping_fingerprint } }, actor).error.code, 'stale-mapping');
  }
  assert.equal(e.importEqaRound({ data: batch }, actor).error.code, 'stale-mapping');
  assert.equal(e.listEqaRounds().length, 2);
  const fresh = must(e.previewEqaImport({ data: batch }));
  assert.equal(must(e.importEqaRound({ data: { ...batch, expectedMappingFingerprint: fresh.mapping_fingerprint } }, actor)).results[0].test_id, newId);
});

test('E03, E14 · sơ khởi thay thế không ghép với phân tích cũ và mã CAR ẩn', t => {
  const { e, add, db } = setup(t);
  const { round } = add();
  const scope = { programId: round.program_id, year: round.year, roundId: round.id };
  const sign = (view, kind, extra = {}) => e.reviewEqaReport({ data: {
    scope, expectedFingerprint: view.fingerprint, expectedEvidence: view.evidence_key, expectedReviewId: view.reviews[0]?.id ?? '', kind,
    conclusion: 'Nhận định sơ khởi A', communication: 'Đã truyền đạt cho nhân viên.', warningNote: '', receivedDate: round.report_date,
    nextReviewDate: '', alternatives: [], carDecision: 'pending', ...extra,
  } }, actor);
  const first = must(sign(e.getEqaReport(scope), 'preliminary_review'));
  const signed = must(sign(first, 'analysis_review', { conclusion: 'Phân tích lần A.', carDecision: 'recorded', carReference: 'CAR-001' }));
  assert.equal(signed.reviews[0].preliminary_id, first.reviews[0].id);
  assert.equal(sign(first, 'preliminary_review').error.code, 'stale');
  const pending = eqaPaperModel(signed, [{ kind: 'preliminary_review', receivedDate: round.report_date, carDecision: 'pending', carReference: 'CAR-001' }]);
  assert.equal(pending.analysis.signed, false);
  assert.equal(pending.carReference, '—');
  const second = must(sign(signed, 'preliminary_review', { conclusion: 'Nhận định sơ khởi B', carDecision: 'not_required', carReference: 'CAR-001' }));
  const model = eqaPaperModel(second);
  assert.equal(model.analysis.signed, false);
  assert.equal(model.carReference, '—');
  assert.equal(JSON.parse(db.prepare('SELECT payload_json FROM eqa_decisions WHERE id=?').get(second.reviews[0].id).payload_json).draft.carReference, '');
  assert.equal(e.getEqaWorkload(scope).rounds[0].state, 'preliminary');
  const history = eqaPaperModel(e.getEqaReport(scope, signed.reviews[0].id));
  assert.equal(history.carReference, 'CAR-001');
  assert.equal(history.preliminary.conclusion, 'Nhận định sơ khởi A');
  assert.equal(history.analysis.signed, true);
  assert.equal(must(sign(second, 'analysis_review')).reviews[0].preliminary_id, second.reviews[0].id);
});

/** Một PDF của một máy, một mẫu; `hash` là một ký tự lặp lại thành mã băm. */
const pdfInput = (input, instrumentId) => (sample, hash = 'a', { row = {}, metadata = {}, file = {}, report = {} } = {}) => ({
  ...input({ sample, ...row }, metadata), sourceFiles: [{ fileName: sample + '.pdf', sha256: hash.repeat(64), creationDate: '', ...file,
    report: { instrumentId, samples: [sample], reportDate: metadata.reportDate ?? round.reportDate, reportCode: 'BC1', assignedLevel: '', ...report } }],
});
const signer = e => (scope, kind, extra = {}) => {
  const report = e.getEqaReport(scope);
  return e.reviewEqaReport({ data: { scope: report.scope, kind, expectedFingerprint: report.fingerprint, expectedEvidence: report.evidence_key, expectedReviewId: report.reviews[0]?.id ?? '',
    conclusion: 'Đã đối chiếu báo cáo.', communication: 'Đã trao đổi với tổ.', warningNote: '', receivedDate: round.reportDate,
    nextReviewDate: '', alternatives: [], ...extra } }, actor);
};
const reason = 'Gõ sai mã mẫu khi nhập lần đầu';

test('Cùng PDF đổi mã mẫu là sửa mã: cần lý do, thay mã cũ, không tính hai lần vào Bias', t => {
  const { db, e, id, a, input } = setup(t);
  const sigma = createSigmaHandlers(db), pdf = pdfInput(input, a);
  const first = must(e.importEqaRound({ data: pdf('M1') }, actor));
  const scope = { programId: first.round.program_id, year: round.year, roundId: first.round.id, instrumentId: a };
  must(signer(e)(scope, 'preliminary_review'));
  const bias = () => sigma.eqaBias(id, '2026-02', 1, 1).included;
  assert.equal(bias().length, 1);
  const preview = must(e.previewEqaImport({ data: pdf('M2', 'A') }));
  assert.deepEqual([preview.blocking, preview.existing.needs_reason, preview.existing.renamed], [0, true, [{ instrument: 'Máy A', from: 'M1', to: 'M2' }]]);
  assert.equal(e.importEqaRound({ data: pdf('M2') }, actor).error.code, 'replace-reason');
  assert.equal(e.getEqaReport(scope).reviews[0].current, true, 'chưa ghi thì chữ ký giữ nguyên');
  const fixed = must(e.importEqaRound({ data: { ...pdf('M2'), replaceReason: reason } }, actor));
  assert.deepEqual([fixed.round.version, fixed.results.map(r => r.sample)], [2, ['M2']]);
  assert.equal(bias().length, 1);
  assert.equal(e.getEqaReport(scope).reviews[0].current, false);
  assert.match(db.prepare('SELECT detail FROM activity ORDER BY rowid DESC LIMIT 1').get().detail, /đổi mã mẫu M1 → M2 trên Máy A: Gõ sai/);
  assert.equal(db.prepare('SELECT count(*) AS n FROM eqa_results WHERE version=1').get().n, 1, 'phiên bản cũ vẫn được giữ');
  // Mã cũ đã trống, nhận được đúng tệp của nó. Nhập lại tệp đã sửa không tạo phiên bản mới.
  assert.equal(must(e.previewEqaImport({ data: pdf('M2') })).existing.unchanged, true);
  const added = pdf('M1', 'b');
  assert.equal(must(e.previewEqaImport({ data: added })).existing.needs_reason, false);
  assert.equal(must(e.importEqaRound({ data: added }, actor)).results.length, 2);
  assert.equal(bias().length, 2);
});

test('Hai PDF bị gõ đảo mã mẫu đổi lại được trong một lượt, dù số liệu giống nhau', t => {
  const { e, a, input } = setup(t);
  const pdf = pdfInput(input, a);
  const both = (x, y) => {
    const [p, q] = [pdf(x, 'a'), pdf(y, 'b')];
    return { ...p, rows: [...p.rows, ...q.rows], sourceFiles: [...p.sourceFiles, ...q.sourceFiles] };
  };
  const { round: saved } = must(e.importEqaRound({ data: both('M1', 'M2') }, actor));
  assert.equal(must(e.previewEqaImport({ data: both('M2', 'M1') })).existing.renamed.length, 2);
  const view = must(e.importEqaRound({ data: { ...both('M2', 'M1'), replaceReason: reason } }, actor));
  assert.deepEqual([view.round.id, view.results.map(r => r.sample)], [saved.id, ['M1', 'M2']]);
  assert.equal(must(e.previewEqaImport({ data: both('M2', 'M1') })).existing.unchanged, true);
});

test('Sửa mã mẫu sau khi huỷ đợt không đưa mã sai trở lại', t => {
  const { e, a, input } = setup(t);
  const pdf = pdfInput(input, a);
  const first = must(e.importEqaRound({ data: pdf('M1') }, actor));
  must(e.importEqaRound({ data: pdf('M3', 'c') }, actor));
  must(e.cancelEqaRound({ data: { id: first.round.id, expectedVersion: 2, reason: 'Nhập nhầm mã mẫu của báo cáo' } }, actor));
  const view = must(e.importEqaRound({ data: { ...pdf('M2'), replaceReason: reason } }, actor));
  assert.deepEqual([view.round.status, view.results.map(r => r.sample)], ['open', ['M2', 'M3']]);
});

test('Đổi mã mẫu giữ liên kết hồ sơ NCE và lý do loại khỏi Bias', t => {
  const { db, e, id, a, input } = setup(t);
  const nce = createNceHandlers(db), sigma = createSigmaHandlers(db), pdf = pdfInput(input, a);
  db.prepare('INSERT INTO users(id,username,name,initials,role,pass_hash,active,must_change_password) VALUES (?,?,?,?,?,?,?,?)').run('admin', 'admin', 'Quản trị', 'QT', 'admin', 'x', 1, 0);
  const bad = { row: { result: 146, zProvider: 6 } };
  const first = must(e.importEqaRound({ data: pdf('M1', 'a', bad) }, actor));
  const scope = { programId: first.round.program_id, year: round.year };
  const [source] = e.listEqaCorrective(scope);
  const record = must(nce.createNce({ data: { source: 'eqa', eqaResultId: source.result.id, expectedEqaFingerprint: source.fingerprint, eqaRunDate: '2026-02-10',
    detectedAt: '2026-03-01', description: 'Kết quả ngoại kiểm không đạt', correction: 'Đã báo tổ trưởng', holdResults: false, ownerUserId: 'admin' } }, actor)).record;
  db.prepare("UPDATE nce_records SET cause_category='eqa_administrative', cause_status='identified' WHERE id=?").run(record.id);
  const excluded = () => sigma.eqaBias(id, '2026-02', 1, 1).excluded.map(r => r.reason);
  assert.deepEqual(excluded(), ['nce-cause']);
  must(e.importEqaRound({ data: { ...pdf('M2', 'a', bad), replaceReason: reason } }, actor));
  const rows = e.listEqaCorrective(scope);
  assert.deepEqual(rows.map(r => [r.current, r.result.sample, r.record?.id, r.evidence.result.sample]), [[true, 'M2', record.id, 'M1']]);
  assert.deepEqual(excluded(), ['nce-cause']);
});

test('Cùng PDF đổi năm bị chặn, huỷ đợt nhập sai thì nhập lại được và Bias chỉ tính một lần', t => {
  const { db, e, id, a, b, c, assay, input } = setup(t);
  const sigma = createSigmaHandlers(db), pdf = pdfInput(input, a);
  const wrongYear = { metadata: { year: 2025 } };
  const real = must(e.importEqaRound({ data: pdf('M9', 'c', wrongYear) }, actor));
  must(e.importEqaRound({ data: pdf('M1', 'a', wrongYear) }, actor));
  const n = db.prepare('SELECT count(*) AS n FROM activity').get().n;
  const preview = must(e.previewEqaImport({ data: pdf('M1') }));
  assert.equal(preview.blocking, 1);
  assert.match(preview.round_errors.join(' '), /VEQAS · ĐỢT 01\/2025 \(Máy A \(mẫu M1\)\).*huỷ đợt đó trước/);
  assert.equal(e.importEqaRound({ data: { ...pdf('M2'), replaceReason: reason } }, actor).error.code, 'blocking', 'đổi cả mã mẫu vẫn nhận ra tệp');
  assert.equal(db.prepare('SELECT count(*) AS n FROM activity').get().n, n);
  // Mỗi tệp là báo cáo của một máy: chọn máy khác ở năm khác vẫn là nhập trùng.
  const second = must(c.saveTest({ data: { ...assay, instrumentId: b } }, actor)).id;
  const otherMachine = pdf('M1', 'a', { row: { instrument: 'Máy B' }, report: { instrumentId: b } });
  otherMachine.mappings[0].testId = second;
  assert.match(must(e.previewEqaImport({ data: otherMachine })).round_errors.join(' '), /ĐỢT 01\/2025 \(Máy A/);
  must(e.cancelEqaRound({ data: { id: real.round.id, expectedVersion: 2, reason: 'Ghi sai năm của báo cáo M1' } }, actor));
  must(e.importEqaRound({ data: pdf('M1') }, actor));
  // Mở lại đợt 2025 bằng mẫu thật: mẫu M1 đã chuyển sang 2026 không quay lại.
  const reopen = pdf('M9', 'c', wrongYear);
  assert.match(must(e.previewEqaImport({ data: reopen })).existing.dropped.join(), /mẫu M1.*2026/);
  const reopened = must(e.importEqaRound({ data: { ...reopen, replaceReason: 'Mở lại đợt năm 2025 với mẫu đúng' } }, actor));
  assert.deepEqual(reopened.results.map(r => r.sample), ['M9']);
  const again = must(e.cancelEqaRound({ data: { id: reopened.round.id, expectedVersion: reopened.round.row_version, reason: 'Huỷ lại để thử tệp nhập sai' } }, actor));
  assert.equal(e.importEqaRound({ data: { ...pdf('M1', 'a', wrongYear), replaceReason: reason } }, actor).error.code, 'blocking');
  assert.equal(again.round.status, 'cancelled');
  assert.equal(sigma.eqaBias(id, '2026-02', 1, 1).included.length, 1);
});

test('Dữ liệu cũ đã nhập cùng PDF vào hai năm chỉ tính lượt đầu vào Bias', t => {
  const { db, e, id, a, input } = setup(t);
  const pdf = pdfInput(input, a);
  must(e.importEqaRound({ data: pdf('M1') }, actor));
  const copy = must(e.importEqaRound({ data: pdf('M1', 'b', { metadata: { year: 2025 } }) }, actor));
  db.prepare('UPDATE eqa_decisions SET payload_json=replace(payload_json,?,?), decided_at=? WHERE round_id=?')
    .run('b'.repeat(64), 'a'.repeat(64), '2099-01-01T00:00:00.000Z', copy.round.id);
  const bias = createSigmaHandlers(db).eqaBias(id, '2026-02', 1, 1);
  assert.deepEqual([bias.included.map(r => r.label), bias.excluded.map(r => r.reason)], [['VEQAS · ĐỢT 01/2026 · mẫu M1'], ['repeated-pdf']]);
});

test('Ngày tạo tệp PDF chỉ nhắc, ngày phát hành ghi trên báo cáo vẫn chặn ngày nhận', t => {
  const { e, a, input } = setup(t);
  const pdf = pdfInput(input, a), sign = signer(e);
  const scopeOf = ({ round: r }) => ({ programId: r.program_id, year: r.year, roundId: r.id, instrumentId: a });
  const file = { creationDate: round.reportDate };
  const cases = [
    ['ĐỢT 01', { reportDateFromFile: true }, false],
    ['ĐỢT 02', { reportDateFromFile: false }, true],
    ['ĐỢT 03', {}, false], // lượt nhập cũ: suy từ ngày tạo của chính tệp
  ];
  for (const [i, [name, report, blocks]] of cases.entries()) {
    const scope = scopeOf(must(e.importEqaRound({ data: pdf('M1', String(i), { metadata: { round: name }, file, report }) }, actor)));
    const [view] = e.getEqaReport(scope).rounds;
    assert.equal(!!eqaReviewDateNotice(view, '2026-02-20'), !blocks, name);
    assert.equal(eqaReviewDateNotice(view, round.reportDate), null);
    const early = sign(scope, 'preliminary_review', { receivedDate: '2026-02-20' });
    if (blocks) assert.equal(early.error.code, 'receivedDate'); else must(early);
    assert.equal(sign(scope, 'preliminary_review', { receivedDate: round.reportDate, communicationDate: '2026-02-27' }).error.code, 'communicationDate');
  }
  assert.equal(parseEqaPdfReport(veqas()).reportDateFromFile, true);
  assert.equal(parseEqaPdfReport(riqas()).reportDateFromFile, false);
});

test('Chặn tệp lặp trong cùng lô, vẫn cho một tệp có nhiều mẫu thực', t => {
  const { e, a, input } = setup(t);
  const file = samples => ({ fileName: samples.join('-') + '.pdf', sha256: 'e'.repeat(64), creationDate: '',
    report: { instrumentId: a, samples, reportDate: round.reportDate, reportCode: 'BC', assignedLevel: '' } });
  const data = input();
  data.rows.push({ ...data.rows[0], sample: 'M2' });
  data.sourceFiles = [file(['M1']), file(['M2'])];
  assert.match(must(e.previewEqaImport({ data })).round_errors.join(' '), /bị chọn lặp/);
  assert.equal(e.importEqaRound({ data }, actor).error.code, 'blocking');
  assert.equal(e.listEqaRounds().length, 0);
  data.sourceFiles = [file(['M1', 'M2'])];
  assert.equal(must(e.importEqaRound({ data }, actor)).results.length, 2);
  assert.equal(must(e.previewEqaImport({ data })).existing.unchanged, true);
});

test('Lịch chưa ghi đơn vị tổ chức nhận đúng báo cáo và không tạo thêm chương trình', t => {
  const { e, a, b, input, plan } = setup(t);
  const first = must(e.saveEqaSchedule({ data: { ...plan, provider: '', instrumentIds: [a] } }, actor));
  const other = must(e.saveEqaSchedule({ data: { ...plan, programId: first.program_id, instrumentIds: [b] } }, actor));
  const preview = must(e.previewEqaImport({ data: input() }));
  assert.equal(preview.complete_provider, true);
  assert.equal(e.listEqaPrograms()[0].provider, '');
  const result = must(e.importEqaRound({ data: { ...input(), expectedMappingFingerprint: preview.mapping_fingerprint } }, actor));
  assert.equal(result.round.program_id, first.program_id);
  assert.equal(e.listEqaPrograms().length, 1);
  const rows = e.listEqaSchedule();
  const linked = rows.find(r => r.id === first.id);
  assert.deepEqual([linked.round_id, linked.status, linked.provider], [result.round.id, 'reported', round.provider]);
  assert.notEqual(rows.find(r => r.id === other.id).status, 'reported');
  assert.equal(must(e.previewEqaImport({ data: input() })).complete_provider, false);
});

test('Không ghép nhầm hai đơn vị tổ chức cùng tên chương trình, không tự chọn khi mơ hồ', t => {
  const { e, plan, input } = setup(t);
  for (const provider of ['Đơn vị A', 'Đơn vị B']) must(e.saveEqaSchedule({ data: { ...plan, provider } }, actor));
  assert.equal(e.listEqaPrograms().length, 2);
  assert.equal(e.saveEqaSchedule({ data: { ...plan, provider: '' } }, actor).error.code, 'ambiguous-program');
  assert.match(must(e.previewEqaImport({ data: input({}, { provider: '' }) })).round_errors.join(' '), /nhiều chương trình/);
  assert.equal(e.importEqaRound({ data: input({}, { provider: '' }) }, actor).error.code, 'blocking');
  assert.equal(must(e.importEqaRound({ data: input({}, { provider: 'Đơn vị B' }) }, actor)).round.provider, 'Đơn vị B');
  assert.equal(e.listEqaPrograms().length, 2);
});

test('Ngày nhận theo nguồn muộn nhất thuộc đúng máy và mẫu, ngày truyền đạt không trước ngày nhận', t => {
  const { e, c, a, b, assay, add } = setup(t);
  const { round } = add({ sample: 'M1' }, { reportDate: '2026-02-23' });
  add({ sample: 'M2' }, { reportDate: '2026-02-19' });
  const other = must(c.saveTest({ data: { ...assay, instrumentId: b } }, actor)).id;
  add({ instrument: 'Máy B' }, { reportDate: '2026-02-28' }, other);
  const scope = { programId: round.program_id, year: round.year, roundId: round.id };
  const sign = (instrumentId, receivedDate, communicationDate, kind = 'preliminary_review') => {
    const report = e.getEqaReport({ ...scope, instrumentId });
    return e.reviewEqaReport({ data: { scope: report.scope, expectedFingerprint: report.fingerprint, expectedEvidence: report.evidence_key, expectedReviewId: report.reviews[0]?.id ?? '',
      kind, conclusion: 'Đã đối chiếu báo cáo.', communication: 'Đã trao đổi với tổ.', warningNote: '',
      receivedDate, communicationDate, nextReviewDate: '', alternatives: [] } }, actor);
  };
  assert.equal(sign(a, '2026-02-22', '').error.code, 'receivedDate');
  assert.equal(sign(a, '2026-02-24', '2026-02-23').error.code, 'communicationDate');
  assert.equal(sign('', '2026-02-24', '').error.code, 'receivedDate');
  assert.equal(e.getEqaReport({ ...scope, instrumentId: a }).reviews.length, 0);
  must(sign(a, '2026-02-23', '2026-02-23'));
  assert.equal(sign(a, '2026-02-23', '2026-02-22', 'analysis_review').error.code, 'communicationDate');
  must(sign(a, '2026-02-23', '', 'analysis_review'));
  must(sign('', '2026-02-28', '2026-03-01'));
});

test('E04 · chỉ phục hồi z khi số liệu và đơn vị khớp duy nhất', t => {
  const { add } = setup(t);
  const doc = veqas();
  const line = doc.pages[17].filter(x => x.y === 693.1);
  doc.pages[1].find(x => x.str === '-0.01' && x.y === 589.6).str = '';
  assert.equal(parseEqaPdfReport(doc).rows[0].zProvider, -0.01);
  for (const x of [...doc.pages[1].filter(x => x.y > 580 && x.y < 645), ...line]) if (x.str === '141.000') x.str = '169.236';
  line.find(x => x.str === '-0.01').str = '3.00';
  const report = parseEqaPdfReport(doc);
  assert.deepEqual(report.errors, []);
  const row = report.rows[0];
  assert.equal(row.zProvider, 3);
  const saved = add({ ...row, instrument: 'Máy A', code: 'Na' }).results[0];
  assert.equal(saved.class, 'rej');
  assert.match(saved.warnings.join(' '), /bảng tổng hợp/);
  const duplicate = structuredClone(doc);
  duplicate.pages.push(structuredClone(duplicate.pages[17]));
  assert.match(parseEqaPdfReport(duplicate).errors.join(' '), /nhiều dòng/);
  line.find(x => x.str === 'U/L').str = 'IU/L';
  assert.match(parseEqaPdfReport(doc).errors.join(' '), /khác trang tổng hợp/);
  doc.pages.length = 17;
  assert.match(parseEqaPdfReport(doc).errors.join(' '), /thiếu z-score/);
});

test('E05 · TEa dùng đúng đơn vị tại từng mẫu, thiếu phép đổi thì không xếp loại TEa', t => {
  const { add, e, id } = setup(t);
  const row = add({ result: 142000, assigned: 140000, sigmaP: 2000, unit: 'µmol/L' }).results[0];
  assert.equal(row.tea_pct, 4 / 140 * 100);
  assert.equal(row.within_tea, true);
  assert.match(row.tea_note, /quy đổi/);
  add({ sample: 'M2', unit: 'mg/L' });
  const points = e.getEqaSeries(id).points;
  assert.deepEqual(points.map(p => [p.unit, p.within_tea, p.class]), [['µmol/L', true, 'ok'], ['mg/L', null, 'ok']]);
  assert.equal(points[1].tea_pct, null);
  assert.match(points[1].tea_note, /Không đánh giá được TEa/);
});

test('E06 · RIQAS dùng SDPA cùng nhóm với Mean for Comparison', () => {
  for (const [mean, label] of [['110.125', 'Ion Selective Electrode'], ['110.262', 'All Method'], ['110.100', null]]) {
    const doc = riqas();
    for (const item of doc.pages[1]) item.str = item.str.replace('Mean for Comparison 112.325', 'Mean for Comparison ' + mean).replace('SDI -0.38', 'SDI 0.37');
    for (const item of doc.pages[4]) item.str = item.str.replace('Chloride 112.325 111.200 -0.38', 'Chloride ' + mean + ' 111.200 0.37');
    const parsed = parseEqaPdfReport(doc);
    if (!label) { assert.match(parsed.errors.join(' '), /SDPA/); continue; }
    assert.deepEqual(parsed.errors, []);
    assert.equal(parsed.rows[0].sigmaP, 2.88);
    assert.equal(parsed.rows[0].peerGroup, label);
    assert.equal(parsed.round.assignedLevel, 'Theo từng thông số');
  }
});

test('E07 · số 0 đầu không tạo đợt RIQAS hoặc tín hiệu thứ hai', t => {
  const { add, e, id, input } = setup(t);
  const doc = riqas();
  const plain = parseEqaPdfReport(doc);
  for (const item of doc.pages.flat()) item.str = item.str.replaceAll('CYCLE 23', 'CYCLE 023').replaceAll('SAMPLE 7', 'SAMPLE 07');
  const padded = parseEqaPdfReport(doc);
  assert.equal(padded.round.round, plain.round.round);
  assert.match(padded.round.reportCode, /-023-07$/);
  const label = 'CYCLE 023 SAMPLE 07';
  const variant = { ...padded.round, round: label };
  assert.equal(groupEqaSources([plain, { ...padded, round: variant }]).length, 1);
  const row = { sample: '', result: 142.4, zProvider: 2.4 };
  add(row, plain.round);
  assert.equal(e.importEqaRound({ data: input(row, variant) }, actor).error.code, 'replace-reason');
  assert.equal(e.listEqaRounds().length, 1);
  assert.equal(e.getEqaSeries(id).points[0].j, 4);
  const old = eqaSeries([label, plain.round.round].map((round, i) => ({ id: String(i), roundId: String(i), round, roundNo: 2307, year: 2026, sample: '', z: 2.4 })));
  assert.equal(old.rounds, 1);
  assert.ok(old.points.every(p => !p.signals.length && p.j === 4));
});

test('E08 · ngưỡng thập phân đối xứng cho z tính lại và điểm nhà cung cấp', t => {
  const { e, add } = setup(t);
  for (const sign of [1, -1]) for (const [delta, cls] of [[0.400999, 'ok'], [0.401, 'warn'], [0.401001, 'warn'], [0.598999, 'warn'], [0.599, 'rej'], [0.599001, 'rej']]) {
    const result = Number((140 + sign * delta).toFixed(6));
    const { results, round } = add({ sample: String(result), result, sigmaP: 0.2, zProvider: null });
    const saved = results.find(r => r.sample === String(result));
    assert.equal(saved.class, cls);
    assert.equal(eqaClass(sign * Number((delta / 0.2).toFixed(6))), cls);
    if (delta === 0.599) {
      assert.equal(eqaRoundZ(saved.z), sign * 3);
      assert.ok(e.listEqaCorrective({ programId: round.program_id, year: round.year }).some(r => r.result.id === saved.id && r.required));
    }
  }
  const saved = add({ sample: 'NCC', result: 140.599, sigmaP: 0.2, zProvider: 2.99 }).results.find(r => r.sample === 'NCC');
  assert.equal(saved.class, 'warn');
  assert.equal(saved.provider_check, 'mismatch');
});

test('E09 · căn cứ thay đổi khi nhập bù đợt trước, giữ khoá chống lập trùng', t => {
  const { db, add, e } = setup(t);
  db.prepare('INSERT OR IGNORE INTO users(id,username,name,role,active) VALUES (?,?,?,?,1)').run(actor.userId, 'qt', actor.name, actor.role);
  const nce = createNceHandlers(db);
  const row = { result: 142.4, zProvider: 2.4 };
  const resultId = add(row, { round: 'ĐỢT 02' }).results[0].id;
  const read = () => e.getEqaCorrectiveEvidence({ resultId, runDate: '2026-02-20' });
  const before = read();
  add(row, { reportDate: '2026-02-05' });
  const after = read();
  assert.deepEqual([before.required, after.required], [false, true]);
  assert.notEqual(before.fingerprint, after.fingerprint);
  const save = ev => nce.createNce({ data: { source: 'eqa', eqaResultId: resultId, expectedEqaFingerprint: ev.fingerprint,
    eqaRunDate: ev.run_date, description: ev.reasons.join(', '), correction: 'Đã đối chiếu báo cáo và dữ liệu gốc.',
    holdResults: false, detectedAt: '2026-02-21', ownerUserId: actor.userId } }, actor);
  assert.equal(save(before).error.code, 'eqa-stale');
  assert.deepEqual(JSON.parse(must(save(after)).record.eqa_snapshot_json).reasons, after.reasons);
  assert.equal(save(after).error.code, 'eqa-has-record');
});

test('E10 · không chuyển máy hoặc đổi đơn vị khi đã có kết quả EQA', t => {
  const { c, e, id, a, b, assay, add, schedule } = setup(t);
  schedule([a]);
  const { round } = add();
  for (const change of [{ instrumentId: b }, { unit: 'mg/L' }]) assert.equal(c.saveTest({ id, data: { ...assay, ...change } }, actor).error.code, 'test-history');
  assert.equal(e.getEqaRound(round.id).results[0].instrument_id, a);
  assert.equal(e.listEqaSchedule()[0].status, 'reported');
});

test('E11 · lịch chung đã báo cáo không chuyển đợt, năm, chương trình hay bỏ máy có báo cáo', t => {
  const { schedule, add, e, plan, b } = setup(t);
  const { id } = schedule();
  add();
  for (const patch of [{ round: 'ĐỢT 02' }, { year: 2027 }, { programName: 'Khác' }, { instrumentIds: [b] }])
    assert.equal(e.saveEqaSchedule({ id, data: { ...plan, ...patch } }, actor).error.code, 'locked');
  assert.equal(e.removeEqaSchedule({ data: { id } }, actor).error.code, 'locked');
});

test('E12 · hai người nộp độc lập, xung đột cùng máy và thao tác bỏ nộp có chủ ý', t => {
  const { e, schedule, a, b, db } = setup(t);
  const { id } = schedule([a, b]);
  const change = (instrumentId, submitted = true, expectedSubmittedAt = '', user = actor) =>
    e.markEqaSubmitted({ data: { id, changes: [{ instrumentId, submitted, expectedSubmittedAt }] } }, user);
  const first = must(change(a));
  const second = must(change(b, true, '', other));
  assert.equal(second.status, 'submitted');
  assert.equal(change(a, true, '', other).error.code, 'stale');
  assert.equal(db.prepare("SELECT count(*) n FROM activity WHERE type='Bỏ đánh dấu đã nộp ngoại kiểm'").get().n, 0);
  const cleared = must(change(a, false, first.instruments.find(m => m.instrument_id === a).submitted_at));
  assert.equal(cleared.instruments.find(m => m.instrument_id === a).submitted_at, '');
  assert.equal(cleared.instruments.find(m => m.instrument_id === b).submitted_by, other.name);
});

test('E13 · dấu nộp chung chỉ chuyển một lần, gỡ máy cuối không khôi phục dấu cũ', t => {
  const { e, schedule, a, db } = setup(t);
  const { id } = schedule();
  const marked = must(e.markEqaSubmitted({ data: { id, submitted: true } }, actor));
  const moved = schedule([a], id);
  assert.equal(moved.instruments[0].submitted_at, marked.submitted_at);
  assert.equal(db.prepare('SELECT submitted_at FROM eqa_schedule WHERE id=?').get(id).submitted_at, '');
  must(e.markEqaSubmitted({ data: { id, changes: [{ instrumentId: a, submitted: false, expectedSubmittedAt: marked.submitted_at }] } }, actor));
  assert.equal(schedule([], id).submitted_at, '');
});

test('E15 · ngày nộp theo máy chủ Việt Nam ngay trước và sau nửa đêm', () => {
  const previous = process.env.TZ;
  try {
    process.env.TZ = 'Asia/Ho_Chi_Minh';
    assert.equal(eqaSubmittedDate('2026-12-23T16:59:59.999Z'), '2026-12-23');
    assert.equal(eqaSubmittedDate('2026-12-23T17:00:00.000Z'), '2026-12-24');
    assert.equal(eqaSubmittedDate('2026-12-23T18:00:00.000Z'), '2026-12-24');
    assert.equal(eqaSubmittedDate(''), '');
  } finally { if (previous === undefined) delete process.env.TZ; else process.env.TZ = previous; }
});
