// Hồi quy bước 3 qua IPC và SQLite trong bộ nhớ. Hai tài khoản dùng chung
// dữ liệu để kiểm tra cả các thay đổi QC không làm tăng phiên bản hồ sơ.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createRequire } from 'node:module';
import { teaVersion } from './helpers/tea-config.mjs';
import { makeOperationalQc } from './helpers/operational-fixture.mjs';
import { createIqcNce, ensureUser, must, releaseWith, validTechnicalAssessment, reviewedInput } from './helpers/nce-flow.mjs';

const require = createRequire(import.meta.url);
const { createSigmaHandlers } = require('../../app-dist/main/ipc/sigma-handlers.js');
const { createReportHandlers } = require('../../app-dist/main/ipc/report-handlers.js');
const { verificationGroup } = require('../../app-dist/main/domain/nce/technical-prefill.js');
const { openDatabase } = require('../../app-dist/main/db/open-database.js');
const { createConfigHandlers } = require('../../app-dist/main/ipc/config-handlers.js');
const { createEntryHandlers } = require('../../app-dist/main/ipc/entry-handlers.js');
const { createNceHandlers } = require('../../app-dist/main/ipc/nce-handlers.js');
const { computeTechnicalPrefill } = require('../../app-dist/main/domain/nce/technical-prefill.js');
const { validateNceTechnicalAssessment } = require('../../app-dist/main/domain/nce/technical-assessment.js');
const { checklistKeys } = require('../../app-dist/main/domain/nce/checklist.js');
const author = { userId: 'A', username: 'a', name: 'Người lập', role: 'admin', clientId: 'a' };
const other = { ...author, userId: 'B', username: 'b', name: 'Người duyệt', clientId: 'b' };
const run = day => ({ date: '2026-09-' + String(day).padStart(2, '0'), runId: '1' });
const assessment = 'recordNceTechnicalAssessment';
const low = { tier: 'low', tierReason: 'Đã kiểm tra số liệu toàn bộ', riskSeverity: 1, riskProbability: 1, riskLevel: 'low', riskBasis: 'Căn cứ SOP mẫu' };
const quant = p => ({ ...validTechnicalAssessment, ...p, errorNature: 'systematic', metricMode: 'calculated',
  stableBias: p.stableBias ?? 0.5, biasSource: p.stableBias == null ? 'Phiếu đối chiếu Bias độc lập 01' : '',
  metricReason: '', tea: 8, teaSource: 'SOP 01', classificationReason: '' });

function setup(t) {
  const db = openDatabase(':memory:');
  t.after(() => db.close());
  ensureUser(db, author); ensureUser(db, other);
  const c = createConfigHandlers(db), e = createEntryHandlers(db), n = createNceHandlers(db);
  const instrumentId = must(c.saveInstrument({ data: { name: 'Máy thử' } }, author)).id;
  const testId = must(c.saveTest({ data: { name: 'Glucose', instrumentId } }, author)).id;
  const op = makeOperationalQc(db, { testId, instrumentId, assignments: [{ level: 1, lotNo: 'A1' }, { level: 2, lotNo: 'A2' }] });
  for (const level of [1, 2]) must(c.saveTestLevel({ testId, data: { level, qcLotId: op.lotIds[level - 1], mean: 100, sd: 2 } }, author));
  const put = (day, val, level = 1) => must(e.addPoint({ data: { testId, level, ...run(day), val, retroReason: 'Đối chiếu nhật ký vận hành' } }, author));
  const both = (day, val) => { const p = put(day, val); put(day, 100, 2); return p; };
  const create = day => createIqcNce(n, author, testId, run(day));
  const get = d => n.getNce(d.record.id, author);
  const cancel = p => must(e.voidPoint({ data: { pointId: p.id, kind: 'data-entry', reason: 'Nhập nhầm điểm QC' } }, other));
  const attempt = (method, d, args = {}, who = author) => n[method]({ data: reviewedInput(n, d, args) }, who);
  const write = (...args) => must(attempt(...args), args[0]);
  const prep = d => write('updateNce', d, { patch: { ...low, containmentNote: 'Đã giữ kết quả và báo phụ trách ca',
    checklist: Object.fromEntries(checklistKeys('iqc').map(k => [k, { status: 'ok', note: '' }])) } });
  const impact = d => write('recordNcePatientImpact', d, { impact: { outcome: 'not_reported', description: 'Đã giữ toàn bộ kết quả trong khoảng',
    reviewBasis: 'Đã đối chiếu nhật ký LIS, không có kết quả được phát hành trong khoảng rà soát.', heldCount: 0, resultCount: 0 } });
  return { c, instrumentId, testId, db, put, both, create, cancel, attempt, write, prep, impact, get, n };
}

test('05 · hai lần 1-3s riêng lẻ không tạo thành nhóm hai điểm, giữ đủ khoảng rà soát', t => {
  const { both, create } = setup(t);
  both(1, 100); both(2, 93); both(3, 107);
  const d = create(3), p = d.technical_prefill;
  assert.deepEqual(d.suspect_window.onset, run(3));
  assert.deepEqual(d.suspect_window.runs, [run(2), run(3)]);
  assert.equal(p.incidentCount, 1);
  assert.equal(p.incidentBias, 7);
  assert.equal(p.observedDispersion, null);
  assert.equal(p.sampleCount, null);
});

test('05 · các cửa sổ 2-2s chồng nhau chỉ lấy đúng cặp gây loại ở lần đang xét', t => {
  const { both, create } = setup(t);
  both(1, 100); both(2, 106); both(3, 105); both(4, 105);
  const p = create(4).technical_prefill;
  assert.equal(p.incidentCount, 2);
  assert.equal(p.incidentBias, 5);
  assert.equal(p.observedDispersion, 0);
});

test('06 · hồ sơ bổ sung sau khi đóng dùng M2 mới bị loại dù M1 lệch nhiều hơn', t => {
  const { put, create, write, n, get } = setup(t);
  put(1, 111); put(2, 100);
  const first = write('updateNce', releaseWith(n, author, create(1), run(2)), { patch: low });
  const closed = write('approveNce', write('submitNce', first), {}, other);
  const added = put(1, 107, 2);
  const second = get(create(1));
  assert.equal(second.technical_prefill.level, 2);
  assert.equal(second.technical_prefill.incidentBias, 7);
  assert.deepEqual(JSON.parse(second.runs[0].snapshot_json).supplementalPointIds, [added.id]);
  assert.deepEqual(get(closed).decisions, closed.decisions);
});

test('đánh giá lưu số điểm tính Bias lúc sự cố khi giữ nguyên số điền sẵn', t => {
  const { both, create, write } = setup(t);
  both(1, 100); both(2, 107);
  let d = create(2);
  const p = d.technical_prefill;
  const save = over => {
    d = write(assessment, d, { assessment: { ...quant(p), dispersionMode: 'external', sampleCount: 10,
      observedDispersion: 2, dispersionSource: 'Phiếu đo 10 lần', ...over } });
    return JSON.parse(d.decisions.at(-1).payload_json).incidentBiasCount;
  };
  assert.equal(p.incidentCount, 1);
  assert.equal(save({}), 1);
  assert.equal(save({ incidentBias: 6.5 }), undefined, 'Bias nhập riêng không mang số điểm của app');
});

test('nhiều mức cùng bị loại: điền sẵn mức chiếm nhiều TEa nhất, thiếu TEa thì theo |z|', t => {
  const prefill = tea => {
    const { c, db, testId, put, create } = setup(t);
    // M1 z = 4,5 nhưng chỉ lệch 4,5% + 1,65%; M2 z = 3,5 lệch 7% + 3,3%.
    db.prepare('UPDATE test_levels SET sd=1 WHERE test_id=? AND level=1').run(testId);
    if (tea) must(createSigmaHandlers(db).saveTeaConfig({ testId, expectedVersion: teaVersion(db, testId), source: 'eflm',
      tea, eflmAnalyte: 'Glucose', eflmLookupDate: '2026-08-25', eflmRef: 'Nguồn thử' }, author));
    put(1, 100); put(1, 100, 2); put(2, 104.5); put(2, 107, 2);
    return create(2).technical_prefill;
  };
  const known = prefill(8);
  assert.equal(known.tea, 8);
  assert.equal(known.level, 2);
  assert.equal(known.incidentBias, 7);
  assert.equal(prefill(null).level, 1);
});

const release = { release: { rerun: run(5), reason: 'Đối chiếu kết quả chạy lại đủ mức' } };
const newLotData = d => ({ ...validTechnicalAssessment, metricMode: 'new_lot', errorNature: 'systematic',
  evidenceKey: d.technical_prefill.evidenceKey, metricReason: 'Lô QC mới đưa vào sử dụng, chưa đủ điểm nền.',
  newLotSop: 'SOP kiểm thử 01 v2', newLotCriteria: 'Tiêu chí thay thế tại mục 4.2 của quy trình thử.',
  newLotEvidence: 'Đối chiếu đạt theo phiếu kiểm thử số 15.' });
const confirmLot = d => ({ release: { ...release.release, confirmNewLotId: d.decisions.filter(x => x.type === 'technical_assessment').at(-1).id } });

test('Lô mới · thiếu Bias và độ phân tán, giữ nháp và ghi theo SOP mà không tạo số liệu giả', t => {
  const { db, both, create, prep, write, attempt, impact } = setup(t);
  const tech = { ...author, userId: 'T', username: 'tech', name: 'Kỹ thuật viên', role: 'technician' };
  ensureUser(db, tech);
  both(1, 107); both(5, 100);
  let d = prep(create(1));
  const a = { ...newLotData(d), stableBias: 0, tea: 8, sampleCount: 8, observedDispersion: 2, technicalSignal: 'below_threshold',
    independentMetrics: true, newLotContext: 'Lô không có thật', deltaSeCrit: 1 };
  assert.equal(d.technical_prefill.stableCount, 0);
  assert.equal(d.technical_prefill.sampleCount, null);
  for (const [key, code] of [['metricReason', 'metric-reason'], ['newLotSop', 'new-lot-sop'],
    ['newLotCriteria', 'new-lot-criteria'], ['newLotEvidence', 'new-lot-evidence']]) {
    for (const bad of ['    ', {}]) {
      assert.equal(attempt(assessment, d, { assessment: { ...a, [key]: bad } }).error.code, 'technical-' + code);
    }
  }
  assert.equal(attempt(assessment, d, { assessment: { ...a, evidenceKey: 'cũ' } }).error.code, 'technical-basis-changed');
  assert.equal(attempt(assessment, d, { assessment: { ...a, meanResetDecision: 'eligible', postCorrectionBias: 0 } }).error.code, 'technical-mean-reset-metrics');
  d = write(assessment, d, { draft: true, assessment: { ...a, newLotEvidence: '' } });
  assert.equal(d.technical_draft.assessment.newLotSop, a.newLotSop);
  assert.equal(d.technical_draft.assessment.stableBias, null);
  assert.ok(d.missing.some(m => m.code === 'technical-draft'));
  d = write(assessment, d, { assessment: a });
  const saved = JSON.parse(d.decisions.at(-1).payload_json);
  assert.match(saved.newLotContext, /Mức 1 · Lô A1 · 0\/20/);
  assert.equal(saved.technicalSignal, 'not_calculated');
  assert.equal(saved.independentMetrics, undefined);
  for (const key of ['stableBias', 'tea', 'sampleCount', 'observedDispersion', 'deltaSeCrit', 'deltaReCrit', 'seObs', 'reObs']) {
    assert.equal(saved[key], null, key);
  }
  assert.equal(attempt('releaseNce', d, confirmLot(d)).error.code, 'gate');
  const reported = { outcome: 'reported_no_impact', resultCount: 1, description: 'Đã rà soát' };
  assert.equal(attempt('recordNcePatientImpact', d, { impact: reported }).error.code, 'missing-impact-review');
  d = impact(d);
  assert.equal(attempt('releaseNce', d, release).error.code, 'gate');
  assert.equal(attempt('releaseNce', d, { release: { ...release.release, confirmNewLotId: 'sai' } }).error.code, 'gate');
  assert.equal(attempt('releaseNce', d, { release: { ...confirmLot(d).release, rerun: null } }).error.code, 'missing-rerun');
  assert.equal(attempt('releaseNce', d, confirmLot(d), tech).error.code, 'forbidden-release');
  d = write('releaseNce', d, confirmLot(d));
  assert.equal(JSON.parse(d.decisions.at(-1).payload_json).confirmNewLotId, confirmLot(d).release.confirmNewLotId);
  d = write('submitNce', d);
  assert.equal(write('approveNce', d, {}, other).record.status, 'closed');
});

test('Lô mới · khi đổi đánh giá phải đối chiếu lại và không tái sử dụng xác nhận của bản cũ', t => {
  const { both, create, prep, write, attempt, impact, get } = setup(t);
  both(1, 101); both(2, 105); both(3, 105); both(5, 100);
  let d = prep(create(3));
  const a = newLotData(d);
  d = impact(write(assessment, d, { assessment: { ...a, controlStatus: 'insufficient' } }));
  assert.equal(attempt('releaseNce', d, confirmLot(d)).error.code, 'gate');
  const old = confirmLot(d);
  d = write(assessment, d, { assessment: a });
  assert.equal(attempt('releaseNce', d, old).error.code, 'gate');
  d = write('releaseNce', d, confirmLot(d));
  d = write(assessment, d, { assessment: { ...newLotData(d), newLotEvidence: 'Đối chiếu bổ sung theo phiếu số 20.' } });
  assert.equal(d.record.status, 'open');
  assert.deepEqual(d.suspended_after, run(5));
  assert.ok(d.missing.some(m => m.code === 'patient-late'));
  both(6, 100);
  const confirmAgain = { release: { ...confirmLot(d).release, rerun: run(6) } };
  assert.equal(attempt('releaseNce', d, confirmAgain).error.code, 'gate');
  d = impact(get(d));
  assert.equal(attempt('releaseNce', d, confirmLot(d)).error.code, 'gate');
  assert.equal(write('releaseNce', d, confirmAgain).record.status, 'released');
});

test('Lô mới · thay đổi điểm nền khi đang chờ duyệt chặn đóng hồ sơ', t => {
  const { both, create, prep, get, write, attempt, impact, cancel } = setup(t);
  const prior = both(1, 101);
  both(2, 105); both(3, 105); both(5, 100);
  let d = prep(create(3));
  d = impact(write(assessment, d, { assessment: newLotData(d) }));
  d = write('submitNce', write('releaseNce', d, confirmLot(d)));
  cancel(prior);
  assert.ok(get(d).missing.some(m => m.code === 'technical-basis-changed'));
  assert.equal(attempt('approveNce', d, {}, other).error.code, 'gate');
});

test('Lô mới · từ chối nếu đã đủ 20 điểm, thiếu thông tin lô hoặc đã huỷ điểm khởi đầu', () => {
  const base = { stableCount: 19, stableBias: null, evidenceKey: 'test', lot: 'A1', level: 1 };
  const a = newLotData({ technical_prefill: base });
  const check = prefill => validateNceTechnicalAssessment(a, { source: 'iqc', runs: [] }, { prefill });
  assert.equal(check(base).ok, true);
  for (const p of [null, { ...base, lot: '' }, { ...base, triggerVoided: true }, { ...base, stableCount: 20, stableBias: 0 }]) {
    assert.equal(check(p).code, 'technical-new-lot');
  }
});

test('Bias tạm tính không tự trở thành Bias chính thức khi lưu nháp hoặc ghi đánh giá', t => {
  const { both, create, prep, attempt, write, impact } = setup(t);
  both(1, 101); both(2, 105); both(3, 105); both(5, 100);
  let d = prep(create(3));
  const p = d.technical_prefill;
  assert.equal(p.provisionalBias, 1);
  assert.equal(p.stableBias, null);
  const raw = { ...quant(p), stableBias: p.stableBias, biasSource: '', stableBiasCount: 20 };
  d = write(assessment, d, { draft: true, assessment: raw });
  assert.equal(d.technical_draft.assessment.stableBias, null);
  assert.equal(d.technical_draft.assessment.provisionalBias, undefined);
  for (const stableBias of [null, '   ', false]) {
    assert.equal(attempt(assessment, d, { assessment: { ...raw, stableBias } }).error.code, 'technical-stable-bias');
  }
  for (const biasSource of ['', '    ', {}, 'abc']) {
    const data = { ...raw, stableBias: p.provisionalBias, biasSource };
    assert.equal(attempt(assessment, d, { assessment: data }).error.code, 'technical-bias-source');
  }
  d = write(assessment, d, { assessment: { ...raw, stableBias: 0, biasSource: 'Phiếu Bias độc lập 03' } });
  const saved = JSON.parse(d.decisions.at(-1).payload_json);
  assert.equal(saved.stableBias, 0);
  assert.equal(saved.stableBiasCount, undefined);
  assert.equal(saved.provisionalBias, undefined);
  assert.equal(write('releaseNce', impact(d), release).record.status, 'released');
});

test('Hồ sơ cũ dùng Bias từ một điểm thiếu căn cứ phải đánh giá lại và giữ nguyên bản đã ghi', t => {
  const { db, both, create, prep, impact, get, write, attempt } = setup(t);
  both(1, 101); both(2, 105); both(3, 105); both(5, 100);
  let d = prep(create(3));
  const data = { ...quant(d.technical_prefill), stableBias: 1 };
  d = impact(write(assessment, d, { assessment: data }));
  const decision = d.decisions.find(x => x.type === 'technical_assessment');
  const legacy = JSON.stringify({ ...JSON.parse(decision.payload_json), biasSource: '' });
  db.prepare('UPDATE nce_decisions SET payload_json=? WHERE id=?').run(legacy, decision.id);
  assert.ok(get(d).missing.some(item => item.code === 'technical-bias-unverified'));
  assert.equal(attempt('releaseNce', d, release).error.code, 'gate');
  d = write(assessment, d, { assessment: data });
  assert.equal(d.decisions.find(x => x.id === decision.id).payload_json, legacy);
  assert.equal(write('releaseNce', d, release).record.status, 'released');
});

for (const stage of ['releaseNce', 'submitNce', 'approveNce']) {
  test('07 · huỷ điểm nền tại máy khác chặn ' + stage + ' kể cả khi cỡ mẫu và SD sự cố không đổi', t => {
    const { both, create, write, attempt, cancel, get, prep, impact } = setup(t);
    const prior = both(1, 102);
    both(2, 100); both(3, 105); both(4, 105); both(5, 100);
    let d = prep(create(4));
    const data = quant(d.technical_prefill);
    assert.equal(d.technical_prefill.stableBias, null);
    assert.equal(d.technical_prefill.provisionalBias, 1);
    d = impact(write(assessment, d, { assessment: data }));
    if (stage !== 'releaseNce') d = write('releaseNce', d, release);
    if (stage === 'approveNce') d = write('submitNce', d);
    cancel(prior);
    const updated = get(d);
    assert.ok(updated.missing.some(m => m.code === 'technical-basis-changed'));
    assert.equal(updated.record.row_version, d.record.row_version);
    assert.equal(attempt(stage, d, release, stage === 'approveNce' ? other : author).error.code, 'gate');
    assert.deepEqual(get(d).decisions, d.decisions);
    if (stage === 'releaseNce') {
      assert.equal(updated.technical_prefill.provisionalBias, 0);
      assert.equal(attempt(assessment, d, { assessment: data }).error.code, 'technical-basis-changed');
      const reviewed = write(assessment, updated, { assessment: quant(updated.technical_prefill) });
      assert.equal(write('releaseNce', reviewed, release).record.status, 'released');
    }
  });
}

test('07b · nháp giữ nguyên dữ liệu cũ, cần đối chiếu nguồn trước khi chốt', t => {
  const { both, create, write, attempt, cancel, get } = setup(t);
  const p = both(1, 101);
  both(2, 105); both(3, 105);
  const d = create(3);
  const saved = write(assessment, d, { draft: true, assessment: { ...quant(d.technical_prefill), stableBias: 1, biasSource: '' } });
  cancel(p);
  const updated = get(saved);
  assert.equal(updated.technical_prefill.stableBias, null);
  const data = { ...updated.technical_draft.assessment, sampleCount: 2, observedDispersion: 0 };
  assert.equal(data.stableBias, 1);
  assert.equal(attempt(assessment, updated, { assessment: data }).error.code, 'technical-basis-changed');
  data.evidenceKey = updated.technical_prefill.evidenceKey;
  assert.equal(attempt(assessment, updated, { assessment: data }).error.code, 'technical-bias-source');
  data.biasSource = 'Phiếu xác minh độc lập số 01';
  assert.equal(write(assessment, updated, { assessment: data }).technical_draft, null);
});

test('07 · kiểm nguồn khi sửa SD hoặc TEa, tách số liệu xác minh hoàn toàn độc lập', t => {
  const { both, create, write, attempt, get, cancel } = setup(t);
  const prior = both(1, 102);
  both(2, 100); both(3, 105); both(4, 105);
  const d = create(4);
  const data = quant(d.technical_prefill);
  assert.equal(attempt(assessment, d, { assessment: { ...data, sd: 0.001 } }).error.code, 'technical-sd-source');
  const separate = { ...data, dispersionMode: 'external', unit: 'mmol/L', sampleCount: 20, observedDispersion: 1,
    dispersionSource: 'Phiếu đo 20 lần', sd: 3, sdSource: 'Phiếu SD 01', stableBias: 0.75, incidentBias: 4.8, biasSource: 'Phiếu Bias 01' };
  const saved = write(assessment, d, { assessment: separate });
  assert.equal(JSON.parse(saved.decisions.at(-1).payload_json).independentMetrics, true);
  cancel(prior);
  assert.equal(get(saved).missing.some(m => m.code.startsWith('technical-')), false);
});

test('07 · hồ sơ cũ thiếu dữ liệu điền sẵn có thể ghi nguồn độc lập sau khi lưu nháp', t => {
  const { db, put, create, write, get } = setup(t);
  put(1, 107);
  const original = create(1);
  const snapshot = JSON.parse(original.runs[0].snapshot_json);
  snapshot.points[0].verdict = 'none';
  db.prepare('UPDATE nce_runs SET snapshot_json=? WHERE id=?').run(JSON.stringify(snapshot), original.runs[0].id);
  const d = get(original);
  assert.equal(d.technical_prefill, null);
  const separate = { ...validTechnicalAssessment, metricMode: 'calculated', metricReason: '', unit: '%',
    tea: 8, teaSource: 'SOP 01', dispersionMode: 'external', sampleCount: 10, observedDispersion: 1,
    dispersionSource: 'Phiếu đo 10 lần', sd: 3, sdSource: 'Phiếu SD 01', stableBias: 0.75, incidentBias: 4.8, biasSource: 'Phiếu Bias 01' };
  const draft = write(assessment, d, { draft: true, assessment: separate });
  const saved = write(assessment, draft, { assessment: draft.technical_draft.assessment });
  assert.equal(get(saved).missing.some(m => m.code.startsWith('technical-')), false);
});

test('08 · số điền sẵn giữ đủ độ chính xác ở hai phía ngưỡng', () => {
  const point = val => ({ val, mean: 56, sd: 1.37 });
  const p = computeTechnicalPrefill({ level: 1, lot: 'A', target: point(56), stable: Array.from({ length: 20 }, () => point(56)),
    incident: [point(58.78), point(58.78)], tea: 9, teaSource: 'SOP 01' });
  const check = tea => validateNceTechnicalAssessment({ ...quant(p), tea, teaSource: 'SOP 02' }, { source: 'iqc', runs: [] }, { prefill: p }).data.technicalSignal;
  assert.ok(p.incidentBias + 1.65 * p.sd > 9);
  assert.equal(check(9), 'exceeds_threshold');
  assert.equal(check(9.001), 'below_threshold');
  assert.equal(check(p.incidentBias + 1.65 * p.sd), 'exceeds_threshold');
  const data = { ...quant(p), stableBias: 0, incidentBias: 5, sd: 2, sdSource: 'Phiếu SD', tea: 8.3 };
  const validate = v => validateNceTechnicalAssessment(v, { source: 'iqc', runs: [] });
  assert.equal(validate(data).data.technicalSignal, 'exceeds_threshold');
  assert.equal(validate({ ...data, tea: 8.3000000001 }).data.technicalSignal, 'below_threshold');
  assert.equal(validateNceTechnicalAssessment({ ...p, ...quant(p), teaSource: p.teaSource }, { source: 'iqc', runs: [] },
    { prefill: p }).code, 'technical-tea-source');
});

test('09 · phân loại lại sau 2-2s cần căn cứ, chưa kiểm soát được lưu nhưng không cho hoạt động lại', t => {
  const { both, create, write, prep, impact, attempt } = setup(t);
  both(1, 100); both(2, 105); both(3, 105); both(5, 100);
  let d = prep(create(3));
  const data = { ...validTechnicalAssessment, classificationReason: '', controlStatus: undefined,
    technicalConclusion: 'Chưa kiểm soát được sự cố, chưa đề nghị hoạt động trở lại.' };
  assert.equal(attempt(assessment, d, { assessment: data }).error.code, 'technical-control');
  data.controlStatus = 'uncontrolled';
  assert.equal(attempt(assessment, d, { assessment: data }).error.code, 'technical-classification');
  data.classificationReason = 'Đã xác minh thao tác sai trên hai lọ QC.';
  d = impact(write(assessment, d, { assessment: data }));
  assert.ok(d.missing.some(m => m.code === 'technical-control'));
  assert.equal(attempt('releaseNce', d, release).error.code, 'gate');
  const pending = write(assessment, d, { assessment: { ...data, controlStatus: 'insufficient' } });
  assert.equal(attempt('releaseNce', pending, release).error.code, 'gate');
  const corrected = write(assessment, pending, { assessment: validTechnicalAssessment });
  assert.equal(write('releaseNce', corrected, release).record.status, 'released');
});

test('NCE 06 · 2-2s cùng lần, chọn QC xác minh liên tiếp cùng mức, kiểm lại khi huỷ điểm', t => {
  const { both, put, create, prep, write, attempt, impact, get, cancel } = setup(t);
  both(1, 100); put(2, 105); put(2, 105, 2);
  const first = both(3, 99), middle = both(4, 100), end = both(5, 101);
  let d = prep(create(2));
  const p = d.technical_prefill;
  assert.equal(p.sampleCount, null);
  assert.equal(p.incidentCount, 1);
  assert.equal(p.verificationPoints.length, 3);
  assert.equal(verificationGroup(p, first.id, first.id), null);
  assert.equal(verificationGroup(p, first.id, 'ngoài-nhóm'), null);
  const group = verificationGroup(p, first.id, end.id);
  assert.equal(group.sampleCount, 3);
  assert.equal(group.observedDispersion, 1);
  const data = { ...quant(p), ...group, dispersionMode: 'verification' };
  for (const change of [{ observedDispersion: 0 }, { sampleCount: 2 }, { verificationKey: 'sai' }, { unit: 'mmol/L' }]) {
    assert.equal(attempt(assessment, d, { assessment: { ...data, ...change } }).error.code, 'technical-verification');
  }
  d = write(assessment, d, { assessment: data, draft: true });
  assert.equal(d.technical_draft.assessment.verificationTo, end.id);
  d = write(assessment, d, { assessment: data });
  const signed = JSON.parse(d.decisions.at(-1).payload_json);
  assert.equal(signed.incidentBias, 5);
  assert.deepEqual(signed.evidencePointIds.slice(-3), [first.id, middle.id, end.id]);
  d = impact(d);
  assert.match(attempt('releaseNce', d, { release: { ...release.release, rerun: run(4) } }).error.message, /nhóm xác minh/);
  d = write('releaseNce', d, release);
  both(6, 100);
  assert.ok(!get(d).missing.some(m => m.code === 'technical-basis-changed'));
  cancel(middle);
  assert.ok(get(d).missing.some(m => m.code === 'technical-basis-changed'));
  assert.equal(attempt('submitNce', d).error.code, 'gate');
});

for (const [manual, legacy] of [[false, false], [true, false], [false, true], [true, true]]) test(`NCE 07 · TEa thay giữa các bước, nguồn riêng ${manual}, hồ sơ cũ ${legacy}`, t => {
  const { db, testId, both, create, prep, write, get, impact } = setup(t);
  const sigma = createSigmaHandlers(db);
  const setTea = tea => must(sigma.saveTeaConfig({ testId, expectedVersion: teaVersion(db, testId), source: 'eflm',
    tea, eflmAnalyte: 'Glucose', eflmLookupDate: '2026-08-25', eflmRef: 'Nguồn thử' }, author));
  setTea(10);
  both(1, 100); both(2, 105); both(3, 105);
  setTea(9.5);
  both(5, 100);
  let d = prep(create(3));
  if (legacy) {
    const snapshot = JSON.parse(d.runs[0].snapshot_json);
    for (const point of snapshot.points) delete point.teaSnapshot;
    db.prepare('UPDATE nce_runs SET snapshot_json=? WHERE id=?').run(JSON.stringify(snapshot), d.runs[0].id);
    d = get(d);
  }
  const p = d.technical_prefill;
  assert.equal(p.tea, legacy ? 9.5 : 10);
  assert.equal(!!p.teaCapturedAt, !legacy);
  const data = manual ? quant(p) : { ...quant(p), tea: p.tea, teaSource: p.teaSource };
  d = write(assessment, d, { assessment: data });
  setTea(9.25);
  d = write('submitNce', write('releaseNce', impact(d), release));
  setTea(9);
  assert.equal(get(d).missing.length, 0);
  d = write('approveNce', d, {}, other);
  assert.equal(d.record.status, 'closed');
  assert.equal(JSON.parse(d.decisions.find(x => x.type === 'technical_assessment').payload_json).tea, data.tea);
});

function equipment(t) {
  const f = setup(t);
  const { db, n, c, testId, write, instrumentId } = f;
  const open = data => n.createNce({ data: { source: 'instrument', detectedAt: run(2).date, ownerUserId: author.userId,
    description: 'Cần kiểm tra thiết bị sau khi thay bộ phận', correction: 'Kiểm tra đường hút', holdResults: true, ...data } }, author);
  const prepare = data => f.impact(write('updateNce', must(open(data)), { patch: { ...low,
    checklist: Object.fromEntries(checklistKeys('instrument').map(k => [k, { status: 'ok', note: '' }])) } }));
  const reason = 'Đã đối chiếu QC và nhật ký thiết bị sau can thiệp';
  const confirm = d => ({ release: { reason, confirmInstrument: d.instrument_review.fingerprint,
    exemptionBasis: 'Theo SOP máy in, không ảnh hưởng phép đo',
    repairLog: { completed_at: run(2).date + 'T07:00', runs: [{ test_id: testId, time: '08:00' }] } } });
  const second = must(c.saveTest({ data: { name: 'Bilirubin', instrumentId } }, author)).id;
  const op = makeOperationalQc(db, { testId: second, instrumentId, assignments: [{ level: 1, lotNo: 'B1' }] });
  must(c.saveTestLevel({ testId: second, data: { level: 1, qcLotId: op.lotIds[0], mean: 100, sd: 2 } }, author));
  const point = (day, val) => must(createEntryHandlers(db).addPoint({ data: { testId: second, level: 1, ...run(day), val } }, author));
  return { ...f, second, point, testId, open, prepare, confirm };
}

test('NCE 08 · cùng máy, đủ xét nghiệm, chặn QC cũ, thiếu mức, bị loại hoặc đổi bằng chứng', t => {
  const { db, c, instrumentId, testId, second, open, prepare, attempt, write, get, put, point, both, confirm, cancel } = equipment(t);
  const otherId = must(c.saveInstrument({ data: { name: 'Máy thứ hai' } }, author)).id;
  assert.equal(open({ testId, instrumentId: otherId }).error.code, 'instrument-scope');
  assert.equal(open({ testId, testIds: ['không có'] }).error.code, 'instrument-scope');
  both(1, 100);
  let d = prepare({ testIds: [testId, second], instrumentId });
  assert.equal(d.instrument_review.checks.length, 2);
  const reports = createReportHandlers(db);
  for (const id of [testId, second]) {
    const entries = reports.queryIqcReport({ testId: id, from: run(2).date, to: run(2).date, withNce: true }).nce;
    assert.deepEqual(entries.map(item => item.nce_id), [d.record.nce_id]);
  }
  const month = reports.getQcMonthlyReview('2026-09');
  assert.equal(month.nce.length, 1);
  assert.match(month.nce[0].test_name, /Glucose, Bilirubin/);
  assert.equal(d.instrument_review.fingerprint, '');
  put(2, 100); point(2, 107);
  assert.equal(get(d).instrument_review.checks.filter(i => i.issue).length, 2);
  put(2, 100, 2);
  assert.equal(attempt('releaseNce', d, confirm(get(d))).error.code, 'gate');
  point(3, 100);
  d = get(d);
  assert.ok(d.instrument_review.fingerprint);
  assert.equal(attempt('releaseNce', d, { release: { reason: 'Không kèm xác nhận' } }).error.code, 'gate');
  const newer = point(4, 100);
  assert.equal(attempt('releaseNce', d, confirm(d)).error.code, 'gate');
  d = write('releaseNce', d, confirm(get(d)));
  assert.equal(d.instrument_review.confirmed, true);
  cancel(newer);
  assert.equal(attempt('submitNce', d).error.code, 'gate');
  d = get(d);
  assert.ok(d.instrument_review.can_confirm);
  d = write('releaseNce', d, confirm(d));
  assert.equal(d.instrument_review.checks[1].run.date, run(3).date);
  d = write('submitNce', d);
  assert.equal(write('approveNce', d, {}, other).record.status, 'closed');
});

test('NCE 08 · thiết bị ngoài phép đo cần xác nhận rõ ràng, lưu lý do', t => {
  const { prepare, attempt, write, confirm } = equipment(t);
  const d = prepare({});
  const reason = 'Máy in hỏng, không tác động đến phép đo';
  assert.equal(attempt('releaseNce', d, { release: { reason } }).error.code, 'gate');
  const released = write('releaseNce', d, { release: { ...confirm(d).release, reason } });
  assert.equal(released.instrument_review.reason, reason);
  assert.equal(released.instrument_review.confirmed, true);
});
