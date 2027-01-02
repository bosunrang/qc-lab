// Hồi quy lần rà soát lại thẻ Phân tích ngoại kiểm 02/01/2027: nhập, lịch, điểm J,
// phiếu năm. Mỗi ca dùng cơ sở dữ liệu riêng trong bộ nhớ.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { ensureUser } from './helpers/nce-flow.mjs';
const require = createRequire(import.meta.url);
const main = path => require('../../app-dist/main/' + path);
const { openDatabase } = main('db/open-database.js');
const { createConfigHandlers } = main('ipc/config-handlers.js');
const { createEqaHandlers } = main('ipc/eqa-handlers.js');
const { createNceHandlers } = main('ipc/nce-handlers.js');
const { createSigmaHandlers } = main('ipc/sigma-handlers.js');
const { eqaPaperModel } = main('domain/eqa/report-form.js');
const { eqaInvestigationReasons, eqaShownSignals } = main('domain/eqa/investigation.js');
const { parseEqaPdfReport } = main('domain/eqa/pdf-report.js');

const admin = { userId: 'admin', username: 'admin', name: 'Người ký', role: 'admin', clientId: 'test' };
const must = r => { assert.equal(r.ok, true, JSON.stringify(r.error)); return r.data; };
const sha = letter => letter.repeat(64);

function setup(t, now = '2027-01-02T03:00:00Z') {
  t.mock.timers.enable({ apis: ['Date'], now: new Date(now) });
  const db = openDatabase(':memory:');
  t.after(() => db.close());
  ensureUser(db, admin);
  const c = createConfigHandlers(db), eqa = createEqaHandlers(db), nce = createNceHandlers(db);
  const machines = ['Máy A', 'Máy B'].map(name => {
    const { id } = must(c.saveInstrument({ data: { name } }, admin));
    return { id, name, testId: must(c.saveTest({ data: { name: 'Glucose', instrumentId: id } }, admin)).id };
  });
  /** Một tệp PDF của một máy: `samples` là { mã mẫu: z }. */
  const file = (samples, { m = machines[0], n = 1, year = 2026, hash = 'a', label = m.name, date = `${year}-${String(n).padStart(2, '0')}-20`, map = true, ...extra } = {}) => ({ data: {
    round: { program: 'VEQAS', provider: 'Trung tâm', programCode: 'BC', unitCode: '100', year, round: `ĐỢT ${String(n).padStart(2, '0')}`, reportDate: date },
    rows: Object.entries(samples).map(([sample, z]) => ({ code: 'GLUC', instrument: label, sample, unit: 'mmol/L', result: 5 + z, assigned: 5, sigmaP: 1, zProvider: z, peer: {} })),
    source: 'pdf', sourceName: `${hash}.pdf`, mappings: map ? [{ code: 'GLUC', instrument: label, testId: m.testId }] : [],
    sourceFiles: [{ fileName: `${hash}.pdf`, sha256: sha(hash), creationDate: date,
      report: { reportCode: 'R', instrumentId: m.id, samples: Object.keys(samples), reportDate: date, assignedLevel: '' } }], ...extra } });
  const add = (samples, options) => must(eqa.importEqaRound(file(samples, options), admin));
  const scopeOf = ({ round }) => ({ programId: round.program_id, year: round.year, roundId: round.id });
  const sign = (scope, kind) => {
    const report = eqa.getEqaReport(scope);
    return eqa.reviewEqaReport({ data: { scope: report.scope, expectedFingerprint: report.fingerprint, expectedEvidence: report.evidence_key,
      expectedReviewId: report.reviews[0]?.id ?? '', kind, conclusion: 'Đã đối chiếu toàn bộ báo cáo.', communication: 'Đã truyền đạt cho tổ chuyên môn.',
      warningNote: '', receivedDate: '2027-01-02', nextReviewDate: kind === 'system_review' ? '2027-12-01' : '', alternatives: [] } }, admin);
  };
  const tryNce = resultId => nce.createNce({ data: { source: 'eqa', eqaResultId: resultId, expectedEqaFingerprint: eqa.getEqaCorrectiveEvidence({ resultId }).fingerprint,
    eqaRunDate: '2026-01-10', description: 'Kết quả ngoại kiểm không đáp ứng tiêu chí.', correction: 'Đã đối chiếu báo cáo và dữ liệu gốc.',
    holdResults: false, detectedAt: '2027-01-01', ownerUserId: admin.userId } }, admin);
  const createNce = resultId => must(tryNce(resultId));
  const schedule = (data = {}, row) => eqa.saveEqaSchedule({ id: row?.id, expectedVersion: row?.edit_version, data: { programName: 'VEQAS', provider: 'Trung tâm', year: 2026, round: 'ĐỢT 01',
    runDate: '2026-01-10', dueDate: '2026-01-15', instrumentIds: [machines[0].id], ...data } }, admin);
  const audits = type => db.prepare('SELECT detail FROM activity WHERE type=? ORDER BY seq').all(type).map(r => r.detail);
  return { db, c, eqa, machines, file, add, scopeOf, sign, createNce, tryNce, schedule, audits };
}
function reviewInput(eqa, scope, kind) {
  const report = eqa.getEqaReport(scope);
  return { scope: report.scope, expectedFingerprint: report.fingerprint, expectedEvidence: report.evidence_key, expectedReviewId: report.reviews[0]?.id ?? '', kind,
    conclusion: 'Đã đối chiếu toàn bộ báo cáo.', communication: 'Đã truyền đạt cho tổ chuyên môn.', warningNote: 'Đã xem xét cảnh báo của đợt.',
    receivedDate: scope.roundId ? '2027-01-02' : '', nextReviewDate: kind === 'system_review' ? '2027-12-01' : '', assessment: 'appropriate',
    alternatives: report.coverage.missing.map(m => ({ testId: m.test_id, method: 'Mẫu chia đôi', reason: 'Không có chương trình', result: 'Đạt yêu cầu' })) };
}
const bySample = view => Object.fromEntries(view.results.map(r => [r.sample, r]));

test('một mẫu |z| ≥ 3 không kéo mẫu đạt cùng đợt vào diện bắt buộc điều tra', t => {
  const { eqa, add, scopeOf, sign, createNce } = setup(t);
  const first = add({ M1: 3.2, M2: 1.2 });
  const { M1, M2 } = bySample(eqa.getEqaRound(first.round.id));
  assert.deepEqual(eqaInvestigationReasons(M1).reasons, ['Kết quả không chấp nhận']);
  assert.equal(eqaInvestigationReasons(M2).required, false);
  assert.deepEqual([eqaShownSignals(M1), eqaShownSignals(M2)], [['reject', 'j_score'], []]);
  const report = eqa.getEqaReport(scopeOf(first));
  assert.equal(report.investigation.required, 1);
  assert.match(eqaPaperModel(report).trend, /Chưa đủ số đợt/);
  const [attention] = eqa.listEqaAttention();
  assert.deepEqual([attention.flagged, attention.latest.chain], [1, false], 'loại đơn lẻ không tính vào xét nghiệm cần xem chuỗi');
  must(sign(scopeOf(first), 'preliminary_review'));
  createNce(M1.id);
  assert.equal(sign(scopeOf(first), 'analysis_review').error.code, 'carDecision', 'không còn đòi hồ sơ cho M2');
});

/** Sáu đợt cùng phía; đợt cuối có các mẫu theo `last`. */
function sixRounds(f, last) {
  for (let n = 1; n < 6; n++) f.add({ M1: 0.5 }, { n, hash: String(n) });
  return f.add(last, { n: 6, hash: '6' });
}

test('tín hiệu qua nhiều đợt: các mẫu đạt đi chung một hồ sơ NCE', t => {
  const f = setup(t), { db, eqa, scopeOf, createNce, tryNce } = f;
  const scope = scopeOf(sixRounds(f, { M1: 0.4, M2: 0.9, M3: 0.6 }));
  const { M1, M2 } = bySample(eqa.getEqaRound(scope.roundId));
  const rows = () => eqa.listEqaCorrective(scope).map(r => [r.result.sample, r.covered_samples, r.record?.nce_id ?? null]);
  assert.deepEqual(rows(), [['M2', ['M3', 'M1'], null]], 'mẫu lệch xa nhất đứng tên');
  assert.deepEqual(eqa.getEqaReport(scope).investigation, { required: 1, unlinked: ['Glucose · Máy A · ĐỢT 06 · M2, M3, M1'], reference: '' });
  assert.equal(eqa.getEqaWorkload(scope).required, 1);
  const { record } = createNce(M2.id);
  assert.deepEqual(JSON.parse(record.eqa_snapshot_json).covered_samples, ['M3', 'M1']);
  assert.deepEqual(rows(), [['M2', ['M3', 'M1'], record.nce_id]]);
  assert.deepEqual(eqa.getEqaReport(scope).investigation, { required: 1, unlinked: [], reference: record.nce_id });
  const again = tryNce(M1.id);
  assert.equal(again.error.code, 'eqa-has-record');
  assert.match(again.error.message, new RegExp(record.nce_id));
  // Kết luận nguyên nhân của hồ sơ chung áp dụng cho cả ba mẫu khi tính Bias.
  db.prepare("UPDATE nce_records SET cause_category='eqa_program',cause_status='identified'").run();
  const bias = createSigmaHandlers(db).eqaBias(M1.test_id, '2026-06', 1, 12);
  const sixth = [...bias.included, ...bias.excluded].filter(s => s.label.includes('ĐỢT 06'));
  assert.deepEqual([sixth.length, bias.included.some(s => s.label.includes('ĐỢT 06'))], [3, false]);
  // Huỷ hồ sơ chung thì cả nhóm lại cần lập hồ sơ.
  db.prepare("UPDATE nce_records SET status='cancelled'").run();
  assert.equal(eqa.getEqaReport(scope).investigation.unlinked.length, 1);
});

test('mẫu bị loại luôn có hồ sơ riêng và bao gồm tín hiệu chuỗi của cùng xét nghiệm', t => {
  const f = setup(t), { eqa, scopeOf, createNce, sign } = f;
  const scope = scopeOf(sixRounds(f, { M1: 3.4, M2: 3.1, M3: 0.6 }));
  const { M1, M2 } = bySample(eqa.getEqaRound(scope.roundId));
  assert.equal(eqa.getEqaReport(scope).investigation.required, 2, 'hai mẫu bị loại, mẫu đạt đi cùng');
  must(sign(scope, 'preliminary_review'));
  createNce(M1.id);
  assert.equal(sign(scope, 'analysis_review').error.code, 'investigation');
  assert.deepEqual(eqa.getEqaReport(scope).investigation.unlinked, ['Glucose · Máy A · ĐỢT 06 · M2']);
  createNce(M2.id);
  assert.deepEqual(eqa.getEqaReport(scope).investigation.unlinked, []);
  assert.equal(sign(scope, 'analysis_review').error.code, 'carDecision');
});

test('hồ sơ đã lập riêng cho từng mẫu trước khi gộp vẫn giữ nguyên', t => {
  const f = setup(t), { db, eqa, scopeOf, createNce } = f;
  const scope = scopeOf(sixRounds(f, { M1: 0.4, M2: 0.9 }));
  const { M1, M2 } = bySample(eqa.getEqaRound(scope.roundId));
  const first = createNce(M2.id).record;
  // Dựng lại tình trạng cũ: mỗi mẫu một hồ sơ.
  db.prepare("UPDATE nce_records SET status='cancelled' WHERE id=?").run(first.id);
  createNce(M1.id);
  db.prepare("UPDATE nce_records SET status='open' WHERE id=?").run(first.id);
  assert.deepEqual(eqa.listEqaCorrective(scope).map(r => [r.result.sample, r.covered_samples, !!r.record]).sort(), [['M1', [], true], ['M2', [], true]]);
  assert.equal(eqa.getEqaReport(scope).investigation.required, 2);
});

test('hồ sơ đã lập không tự bao mẫu xuất hiện sau khi lập', t => {
  const f = setup(t), { db, eqa, add, scopeOf, createNce } = f;
  const scope = scopeOf(sixRounds(f, { M1: 0.4, M2: 0.9 }));
  const first = createNce(bySample(eqa.getEqaRound(scope.roundId)).M2.id).record;
  db.prepare("UPDATE nce_records SET cause_category='eqa_program',cause_status='identified' WHERE id=?").run(first.id);
  add({ M3: 1.1 }, { n: 6, hash: '7' });
  const rows = () => eqa.listEqaCorrective(scope).map(r => [r.result.sample, r.covered_samples, r.record?.nce_id ?? null]);
  assert.deepEqual(rows(), [['M3', [], null], ['M2', ['M1'], first.nce_id]]);
  assert.deepEqual(eqa.getEqaReport(scope).investigation.unlinked, ['Glucose · Máy A · ĐỢT 06 · M3']);
  const { M3 } = bySample(eqa.getEqaRound(scope.roundId));
  const bias = createSigmaHandlers(db).eqaBias(M3.test_id, '2026-06', 1, 12);
  assert.deepEqual(bias.included.filter(s => s.label.includes('ĐỢT 06')).map(s => s.label.slice(-2)), ['M3'], 'M3 chưa ai điều tra nên vẫn được dùng');
  const second = createNce(M3.id).record;
  assert.deepEqual(rows().map(r => r[2]).sort(), [first.nce_id, second.nce_id].sort());
  assert.deepEqual(eqa.getEqaReport(scope).investigation, { required: 2, unlinked: [], reference: `${first.nce_id}, ${second.nce_id}` });
});

test('đính chính mẫu đứng tên không làm mẫu đi cùng mất hồ sơ', t => {
  const f = setup(t), { db, eqa, add, scopeOf, createNce, tryNce } = f;
  const scope = scopeOf(sixRounds(f, { M1: 0.4, M2: 0.9, M3: 0.6 }));
  const first = createNce(bySample(eqa.getEqaRound(scope.roundId)).M2.id).record;
  db.prepare("UPDATE nce_records SET cause_category='eqa_program',cause_status='identified' WHERE id=?").run(first.id);
  add({ M1: 0.4, M2: 0.8, M3: 0.6 }, { n: 6, hash: '8', replaceReason: 'Trung tâm phát hành bản đính chính.' });
  const { M1, M2 } = bySample(eqa.getEqaRound(scope.roundId));
  assert.deepEqual(eqa.listEqaCorrective(scope).map(r => [r.result.sample, r.current, r.record?.nce_id ?? null]), [['M2', true, null], ['M2', false, first.nce_id]]);
  assert.equal(tryNce(M1.id).error.code, 'eqa-has-record');
  const bias = createSigmaHandlers(db).eqaBias(M1.test_id, '2026-06', 1, 12);
  assert.deepEqual(bias.included.filter(s => s.label.includes('ĐỢT 06')).map(s => s.label.slice(-2)), ['M2']);
  const report = eqa.getEqaReport(scope);
  assert.deepEqual(report.investigation.unlinked, ['Glucose · Máy A · ĐỢT 06 · M2']);
  assert.deepEqual(report.paper_evidence.map(e => [e.nce?.code ?? null, e.covered_by ?? null]).sort(), [[first.nce_id, null], [null, first.nce_id], [null, null]].sort());
  createNce(M2.id);
  assert.deepEqual(eqa.getEqaReport(scope).investigation.unlinked, []);
});

test('sửa mã mẫu đi cùng thì hồ sơ chung vẫn bao mẫu đó', t => {
  const f = setup(t), { eqa, file, scopeOf, createNce } = f;
  for (let n = 1; n < 6; n++) f.add({ M1: 0.5 }, { n, hash: String(n) });
  f.add({ M1: 0.4 }, { n: 6, hash: '6' });
  const scope = scopeOf(f.add({ M2: 0.9 }, { n: 6, hash: '7' }));
  createNce(bySample(eqa.getEqaRound(scope.roundId)).M2.id);
  must(eqa.importEqaRound(file({ M9: 0.4 }, { n: 6, hash: '6', replaceReason: 'Chọn nhầm mã mẫu lúc nhập.' }), admin));
  assert.deepEqual(eqa.listEqaCorrective(scope).map(r => [r.result.sample, r.covered_samples, !!r.record]), [['M2', ['M9'], true]]);
});

test('phiếu năm của một máy tính cả đợt đã ký bằng phiếu tất cả máy', t => {
  const f = setup(t), { eqa, add, scopeOf, sign, machines: [a, b] } = f;
  add({ M1: 0.1 }, { hash: 'b' });
  const scope = scopeOf(add({ M1: 0.1 }, { m: b, hash: 'c' }));
  const year = { programId: scope.programId, year: scope.year };
  const unsigned = id => eqa.getEqaReport({ ...year, instrumentId: id }).unsigned_rounds;
  assert.deepEqual(unsigned(a.id), ['ĐỢT 01']);
  const ready = kind => must(eqa.reviewEqaReport({ data: { ...reviewInput(eqa, scope, kind), carDecision: 'not_required' } }, admin));
  ready('preliminary_review');
  assert.deepEqual(unsigned(a.id), ['ĐỢT 01']);
  ready('analysis_review');
  assert.deepEqual([unsigned(a.id), unsigned(b.id)], [[], []]);
});

test('huỷ hồ sơ khắc phục sau khi ký thì phiếu phân tích và phiếu năm phải xem xét lại', t => {
  const f = setup(t), { db, eqa, add, scopeOf, createNce } = f;
  const scope = scopeOf(add({ M1: 3.5 }));
  const year = { programId: scope.programId, year: scope.year };
  const { record } = createNce(eqa.getEqaRound(scope.roundId).results[0].id);
  const ready = (at, kind) => must(eqa.reviewEqaReport({ data: { ...reviewInput(eqa, at, kind), carDecision: 'proposed', carReference: record.nce_id } }, admin));
  ready(scope, 'preliminary_review'); ready(scope, 'analysis_review'); ready(year, 'system_review');
  const current = at => eqa.getEqaReport(at).reviews.map(r => [r.kind, r.current]);
  assert.deepEqual([current(scope), current(year)], [[['analysis_review', true], ['preliminary_review', true]], [['system_review', true]]]);
  db.prepare("UPDATE nce_records SET status='cancelled'").run();
  assert.deepEqual([current(scope), current(year)], [[['analysis_review', false], ['preliminary_review', true]], [['system_review', false]]]);
  assert.equal(eqa.getEqaWorkload(year).rounds[0].state, 'preliminary');
  assert.deepEqual(eqa.getEqaReport(year).unsigned_rounds, ['ĐỢT 01']);
  createNce(eqa.getEqaRound(scope.roundId).results[0].id);
  assert.equal(current(scope)[0][1], false, 'phiếu đang ghi mã hồ sơ đã huỷ nên vẫn phải ký lại');
});

test('điểm J có phần cộng dồn từ đợt trước thì mọi mẫu lệch cùng phía vẫn phải điều tra', t => {
  const { eqa, add, scopeOf } = setup(t);
  add({ M1: 1.5 }, { hash: 'b' });
  const second = add({ M1: 3.2, M2: 1.2 }, { n: 2 });
  const { M2 } = bySample(eqa.getEqaRound(second.round.id));
  assert.deepEqual(eqaInvestigationReasons(M2), { required: true, reasons: ['Điểm J cộng dồn đạt ngưỡng'] });
  assert.match(eqaPaperModel(eqa.getEqaReport(scopeOf(second))).trend, /Có tín hiệu chuỗi/);
  assert.equal(eqa.listEqaAttention()[0].latest.chain, true);
});

test('phiếu năm xét đủ số đợt ở đợt mới nhất, nêu kết quả bị loại trước và ghi z hai chữ số', t => {
  const { eqa, add } = setup(t);
  const z = [0.5, 2.1, -0.5, 0.5, -0.5, 0.5, -0.5];
  let last;
  z.forEach((value, i) => { last = add({ M1: value }, { n: i + 1, hash: String(i) }); });
  const annual = { programId: last.round.program_id, year: 2026 };
  assert.match(eqaPaperModel(eqa.getEqaReport(annual)).trend, /Không ghi nhận tín hiệu chuỗi/);
  // Báo cáo không ghi z: QC Lab tự tính ra -3,333…
  add({ M1: 0 }, { n: 8, hash: '8', rows: [{ code: 'GLUC', instrument: 'Máy A', sample: 'M1', unit: 'mmol/L', result: 4, assigned: 5, sigmaP: 0.3, zProvider: null, peer: {} }] });
  assert.match(eqaPaperModel(eqa.getEqaReport(annual)).attention, /^Glucose \/ ĐỢT 08 \/ M1: z=-3\.33 \(Không chấp nhận\)/);
});

test('phiếu năm đã qua tính bao phủ cho đợt cuối năm phát hành sang năm sau', t => {
  const { eqa, machines, add, db } = setup(t);
  for (const m of machines) db.prepare("INSERT INTO qc_points(id,test_id,level,date,run_id,lot,val) VALUES (?,?,1,'2026-03-01','1','L',5)").run(m.id, m.testId);
  const view = add({ M1: 0.5 }, { n: 12, date: '2027-01-02' });
  const { coverage } = eqa.getEqaReport({ programId: view.round.program_id, year: 2026 });
  assert.deepEqual(coverage.missing.map(m => m.test_id), [machines[1].testId], 'máy B không có ngoại kiểm nào vẫn phải nêu');
});

test('phiếu năm phải xem lại khi một đợt bên trong cần ký lại', t => {
  const { eqa, machines, add, scopeOf, sign, db } = setup(t);
  db.prepare('UPDATE tests SET active=0 WHERE id=?').run(machines[1].testId);
  const round = add({ M1: 0.5 }), scope = scopeOf(round), annual = { programId: scope.programId, year: 2026 };
  for (const kind of ['preliminary_review', 'analysis_review']) must(sign(scope, kind));
  must(sign(annual, 'system_review'));
  assert.deepEqual(eqa.getEqaReport(annual).reviews.map(r => r.current), [true]);
  // Chỉ chữ ký của đợt không còn hiệu lực, số liệu của phiếu năm giữ nguyên.
  const row = db.prepare("SELECT id,payload_json FROM eqa_decisions WHERE type='analysis_review'").get();
  db.prepare('UPDATE eqa_decisions SET payload_json=? WHERE id=?').run(JSON.stringify({ ...JSON.parse(row.payload_json), fingerprint: 'x' }), row.id);
  const report = eqa.getEqaReport(annual);
  assert.deepEqual([report.unsigned_rounds, report.reviews.map(r => r.current)], [['ĐỢT 01'], [false]]);
});

test('đổi cách viết mã mẫu giữ hồ sơ NCE gắn với kết quả', t => {
  const { eqa, add, scopeOf, createNce } = setup(t);
  const first = add({ '09-01': 4 }), { record } = createNce(first.results[0].id);
  add({ '0901': 4 }, { replaceReason: 'Sửa cách viết mã mẫu theo báo cáo' });
  const rows = eqa.listEqaCorrective(scopeOf(first)).map(r => [r.result.sample, r.record?.code]);
  assert.deepEqual(rows, [['0901', record.code]]);
});

test('lượt nhập cũ chỉ ghi mã băm theo máy vẫn bị nhận ra là tệp trùng', t => {
  const { db, eqa, machines, file, add } = setup(t);
  add({ M1: 0.5 });
  for (const row of db.prepare('SELECT id,payload_json FROM eqa_decisions').all()) {
    const { sampleSources: _removed, ...payload } = JSON.parse(row.payload_json);
    db.prepare('UPDATE eqa_decisions SET payload_json=? WHERE id=?').run(JSON.stringify(payload), row.id);
  }
  const preview = (...args) => must(eqa.previewEqaImport(file(...args)));
  assert.match(preview({ M1: 0.5 }, { year: 2027, date: '2027-01-01' }).round_errors.join(), /đã được nhập ở .*ĐỢT 01\/2026/);
  assert.deepEqual(preview({ M2: 0.5 }).existing.renamed.map(r => [r.from, r.to]), [['M1', 'M2']]);
  assert.equal(preview({ M1: 0.5 }, { m: machines[1] }).existing.renamed[0].from_instrument, 'Máy A');
  assert.equal(preview({ M1: 0.5 }, { n: 2, hash: 'b' }).round_errors.length, 0, 'tệp khác vẫn nhập được');
});

test('đổi tên máy giữ ánh xạ đã lưu và không coi tệp cũ là số liệu mới', t => {
  const { c, eqa, machines: [m], file, add } = setup(t);
  add({ M1: 0.5 });
  const current = c.listInstruments().find(i => i.id === m.id);
  must(c.saveInstrument({ id: m.id, expectedVersion: current.edit_version, data: { ...current, name: 'Máy A mới' } }, admin));
  const renamed = { label: 'Máy A mới', map: false };
  assert.equal(must(eqa.previewEqaImport(file({ M1: 0.5 }, { ...renamed, n: 2, hash: 'b' }))).pairs[0].test_id, m.testId);
  assert.equal(must(eqa.previewEqaImport(file({ M1: 0.5 }, renamed))).existing.unchanged, true);
});

test('sửa lịch: ngày chạy không sau ngày đã nộp, nhật ký ghi rõ trường đã đổi', t => {
  const { eqa, schedule, machines, audits } = setup(t);
  let row = must(schedule());
  row = must(eqa.markEqaSubmitted({ data: { id: row.id, changes: [{ instrumentId: machines[0].id, submitted: true, expectedSubmittedAt: '', submittedDate: '2026-01-11' }] } }, admin));
  assert.equal(schedule({ runDate: '2026-01-14' }, row).error.code, 'run-after-submitted');
  assert.equal(schedule({ runDate: '', receiveDate: '2026-01-14' }, row).error.code, 'receive-after-submitted');
  row = must(schedule({ runDate: '2026-01-09', note: 'Chạy sớm' }, row));
  assert.deepEqual(audits('Sửa lịch ngoại kiểm'), ['VEQAS · ĐỢT 01/2026 · ngày chạy: 10/01/2026 → 09/01/2026 · ghi chú: (trống) → Chạy sớm']);
});

test('không gỡ máy cuối khỏi lịch khi đợt đã có báo cáo của máy khác', t => {
  const { schedule, add, machines, eqa } = setup(t);
  const row = must(schedule());
  add({ M1: 0.5 }, { m: machines[1] });
  const now = eqa.listEqaSchedule().find(r => r.id === row.id);
  assert.equal(now.status, 'overdue');
  assert.equal(schedule({ instrumentIds: [] }, now).error.code, 'locked');
});

test('chỉ phân công được người vào được trang Ngoại kiểm', t => {
  const { db, eqa, schedule } = setup(t);
  const add = (id, pages) => db.prepare("INSERT INTO users(id,username,name,role,active,page_perms_json) VALUES (?,?,?,'technician',1,?)").run(id, id, id, JSON.stringify(pages));
  add('nhap', ['entry']); add('ngoaikiem', ['eqa']);
  assert.deepEqual(eqa.listEqaAssignees().map(u => u.id).sort(), ['admin', 'ngoaikiem']);
  assert.equal(schedule({ assigneeId: 'nhap' }).error.code, 'invalid-assignee');
});

test('VEQAS: thông số không đơn vị hoặc đơn vị nhiều từ khớp được với trang tổng hợp', () => {
  const errors = (detail, summary = detail) => {
    const doc = structuredClone(require('./fixtures/veqas-bc20c-dot09.json'));
    for (const item of doc.pages[1]) if (item.str.includes('(ALT (GPT)) U/L')) item.str = item.str.replace(' U/L', detail && ` ${detail}`);
    for (const item of doc.pages[17]) if (item.y === 693.1 && item.str === 'U/L') item.str = summary;
    return parseEqaPdfReport(doc).errors;
  };
  for (const unit of ['', 'mL/min/1.73 m2', '% hoạt động', '10^3/uL']) assert.deepEqual(errors(unit), [], unit || 'không đơn vị');
  for (const pair of [['', 'U/L'], ['U/L', ''], ['mL/min/1.73 m2', 'mL/min'], ['mg/L', 'Mg/L']]) assert.ok(errors(...pair).length, pair.join(' | '));
});
