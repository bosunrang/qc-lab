// Đối chiếu kết luận với dữ liệu QC thật của bộ kiểm thử, không dùng hồ sơ vận hành.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { createServer } from 'vite';
import { makeOperationalQc } from './helpers/operational-fixture.mjs';
import { createIqcNce, ensureUser, must, releaseWith, validTechnicalAssessment, reviewedInput } from './helpers/nce-flow.mjs';

const require = createRequire(import.meta.url);
const from = path => require('../../app-dist/main/' + path + '.js');
const { openDatabase } = from('db/open-database');
const { createConfigHandlers } = from('ipc/config-handlers');
const { createEntryHandlers } = from('ipc/entry-handlers');
const { createNceHandlers } = from('ipc/nce-handlers');
const { createWestgardHandlers } = from('ipc/westgard-handlers');
const { filterNceRecords, nceHistory } = from('domain/nce/presentation');
const { isoLocalDateAfter } = from('domain/local-date');
const user = { userId: 'a', name: 'Người lập', username: 'a', role: 'admin', clientId: 'test1' };
const reviewer = { ...user, userId: 'b', name: 'Người duyệt độc lập', username: 'b', clientId: 'test2' };
const today = new Date(), day = k => isoLocalDateAfter(k, today), run = k => ({ date: day(k), runId: '1' });
const low = { tier: 'low', tierReason: 'Đã đối chiếu hồ sơ thiết bị, sai sót riêng lẻ',
  riskSeverity: 1, riskProbability: 1, riskLevel: 'low', riskBasis: 'Ma trận SOP 01' };
const review = { result: 'effective', observationReason: 'SOP thử nghiệm cho phép đối chiếu thêm nhật ký giám sát', reviewedAt: day(-2), evidence: 'Đã đối chiếu hồ sơ vận hành',
  residualSeverity: 1, residualProbability: 1, residualLevel: 'low', residualBasis: 'SOP 01' };

function setup(t) {
  const db = openDatabase(':memory:');
  t.after(() => db.close());
  ensureUser(db, user); ensureUser(db, reviewer);
  const c = createConfigHandlers(db), e = createEntryHandlers(db), n = createNceHandlers(db), w = createWestgardHandlers(db);
  const instrumentId = must(c.saveInstrument({ data: { name: 'Máy kiểm thử' } }, user)).id;
  const testId = must(c.saveTest({ data: { name: 'Glucose', instrumentId } }, user)).id;
  const op = makeOperationalQc(db, { testId, instrumentId, assignments: [{ level: 1, lotNo: 'A1' }, { level: 2, lotNo: 'A2' }] });
  for (const level of [1, 2]) must(c.saveTestLevel({ testId, data: { level, qcLotId: op.lotIds[level - 1], mean: 100, sd: 2 } }, user));
  const put = (k, m1, m2 = 100) => [m1, m2].forEach((val, i) => must(e.addPoint({
    data: { testId, level: i + 1, ...run(k), val, retroReason: 'Đối chiếu nhật ký máy xét nghiệm' },
  }, user), 'nhập QC'));
  const create = k => createIqcNce(n, user, testId, run(k));
  const read = d => n.getNce(d.record.id, user);
  const attempt = (method, d, fields = {}, who = user) => n[method]({ data: reviewedInput(n, d, fields) }, who);
  const write = (method, ...args) => must(attempt(method, ...args), method);
  const patch = (d, patch) => write('updateNce', d, { patch });
  const close = d => write('approveNce', write('submitNce', d), {}, reviewer);
  function first(k = -12) {
    put(k, 107); put(k + 1, 100);
    return patch(releaseWith(n, user, create(k), run(k + 1)), low);
  }
  function capa() {
    const record = patch(first(), { tier: 'capa', causeStatus: 'identified', causeCategory: 'other',
      causeText: 'Sai sót vận hành kim hút', effectivenessCriteria: 'Không tái diễn sai sót kim hút sau khắc phục', effectivenessReviewDue: day(-2) });
    return write('addNceAction', record, { action: { kind: 'corrective', description: 'Vệ sinh và thay kim hút', ownerUserId: user.userId, dueDate: day(-9) } });
  }
  const done = d => write('completeNceAction', d, { actionId: d.actions[0].id, doneAt: day(-10), evidence: 'Đã đối chiếu biên bản thay kim hút' });
  return { db, n, c, w, put, create, read, write, attempt, patch, close, first, capa, done };
}

test('02a · chuỗi 10x chưa trả kết quả cần đối chiếu nguồn, vẫn có thể xác minh số kết quả bằng 0', t => {
  const { put, create, attempt, write } = setup(t);
  for (let k = -12; k <= -2; k++) put(k, 101);
  const d = create(-2);
  assert.equal(d.suspect_window.runs.length, 11);
  assert.equal(d.accepted_before_trigger, 9);
  const impact = { outcome: 'not_reported', description: 'Đã giữ', resultCount: 0, heldCount: 0 };
  assert.equal(attempt('recordNcePatientImpact', d, { impact }).error.code, 'missing-impact-review');
  const reviewBasis = 'Đối chiếu nhật ký LIS và sổ nhận mẫu, không có báo cáo đã phát hành.';
  const signed = write('recordNcePatientImpact', d, { impact: { ...impact, reviewBasis } });
  const saved = JSON.parse(signed.decisions.at(-1).payload_json);
  assert.equal(saved.resultCount, 0);
  assert.equal(saved.acceptedBeforeTrigger.length, 9);
  assert.ok(nceHistory(signed).some(item => item.detail.includes(reviewBasis)));
});

test('02b · tín hiệu vượt ngưỡng cần căn cứ lâm sàng khi kết luận không ảnh hưởng, kể cả quyết định có trước xác minh', t => {
  const { put, create, attempt, write } = setup(t);
  put(-7, 100); put(-6, 105); put(-5, 105);
  const impact = { outcome: 'reported_no_impact', description: 'Đã rà', resultCount: 1 };
  let d = write('recordNcePatientImpact', create(-5), { impact });
  const assessment = { ...validTechnicalAssessment, ...d.technical_prefill, errorNature: 'systematic', metricMode: 'calculated',
    stableBias: 0, biasSource: 'Phiếu đối chiếu Bias độc lập 01',
    metricReason: '', tea: 4, teaSource: 'SOP 01', classificationReason: '' };
  d = write('recordNceTechnicalAssessment', d, { assessment });
  assert.equal(JSON.parse(d.decisions.at(-1).payload_json).technicalSignal, 'exceeds_threshold');
  assert.ok(d.missing.some(item => item.code === 'patient-impact-invalid'));
  assert.equal(attempt('recordNcePatientImpact', d, { impact }).error.code, 'missing-impact-review');
  const reviewBasis = 'Đã rà từng báo cáo theo ngưỡng quyết định lâm sàng, đối chiếu phép đo thay thế.';
  d = write('recordNcePatientImpact', d, { impact: { ...impact, reviewBasis } });
  assert.ok(!d.missing.some(item => item.code.startsWith('patient-impact-')));
  d = write('recordNceTechnicalAssessment', d, { assessment: { ...assessment, tea: 3, teaSource: 'SOP 02' } });
  assert.ok(d.missing.some(item => item.code === 'patient-impact-review'));
});

test('02c · chưa tính ngưỡng vẫn cần căn cứ khi kết luận không ảnh hưởng, ghi lại xác minh thì đối chiếu lại', t => {
  const { put, create, attempt, write } = setup(t);
  put(-7, 100); put(-6, 93);
  const impact = { outcome: 'reported_no_impact', description: 'Đã rà', resultCount: 1 };
  // Quyết định ghi trước xác minh kỹ thuật không được lọt qua cổng.
  let d = write('recordNcePatientImpact', create(-6), { impact });
  d = write('recordNceTechnicalAssessment', d, { assessment: validTechnicalAssessment });
  assert.equal(JSON.parse(d.decisions.at(-1).payload_json).technicalSignal, 'not_calculated');
  assert.ok(d.missing.some(item => item.code === 'patient-impact-invalid'));
  const denied = attempt('recordNcePatientImpact', d, { impact });
  assert.equal(denied.error.code, 'missing-impact-review');
  assert.match(denied.error.message, /Chưa tính ngưỡng/);
  d = write('recordNcePatientImpact', d, { impact: { ...impact, reviewBasis: 'Đã đối chiếu từng báo cáo với phép đo thay thế.' } });
  assert.ok(!d.missing.some(item => item.code.startsWith('patient-impact')));
  d = write('recordNceTechnicalAssessment', d, { assessment: { ...validTechnicalAssessment, technicalConclusion: 'Bổ sung kết luận sau khi xem lại nhật ký' } });
  assert.ok(d.missing.some(item => item.code === 'patient-impact-review'));
  // Kết quả chưa trả không phải giải trình về ngưỡng.
  assert.equal(attempt('recordNcePatientImpact', d, { impact: { ...impact, outcome: 'not_reported', resultCount: 0, heldCount: 0 } }).ok, true);
});

test('02d · ghi hướng xử lý mẫu đang giữ và tổng số đã rà soát, quyết định cũ không phải ghi lại', t => {
  const { db, put, create, read, attempt, write } = setup(t);
  put(-7, 100); put(-6, 107);
  let d = write('recordNceTechnicalAssessment', create(-6), { assessment: validTechnicalAssessment });
  const key = 'recordNcePatientImpact', error = impact => attempt(key, d, { impact }).error?.code;
  const held = { outcome: 'not_reported', description: 'Đã giữ kết quả', resultCount: 12, heldCount: 12 };
  assert.equal(error(held), 'missing-held-handling');
  assert.equal(error({ ...held, resultCount: 0, heldCount: 0 }), undefined);
  d = read(d);
  const heldHandling = 'Chạy lại 12 mẫu sau khi QC đạt, KTV ca sáng thực hiện.';
  d = write(key, d, { impact: { ...held, heldHandling } });
  assert.ok(nceHistory(d).some(item => item.detail.includes(heldHandling)));
  // Quyết định ghi trước khi có ô này vẫn còn hiệu lực.
  const old = d.decisions.at(-1), { heldHandling: _, ...legacy } = JSON.parse(old.payload_json);
  db.prepare('UPDATE nce_decisions SET payload_json=? WHERE id=?').run(JSON.stringify(legacy), old.id);
  assert.ok(!read(d).missing.some(item => item.code.startsWith('patient-impact')));

  const corrected = { outcome: 'reported_corrected', description: 'Đã đối chiếu báo cáo', resultCount: 3, reference: 'BC-01', notified: 'Đã báo khoa lúc 10 giờ' };
  for (const reviewedCount of [undefined, null, 2, 3.5]) assert.equal(error({ ...corrected, reviewedCount }), 'missing-reviewed-count');
  d = write(key, d, { impact: { ...corrected, reviewedCount: 40 } });
  const saved = JSON.parse(d.decisions.at(-1).payload_json);
  assert.deepEqual([saved.resultCount, saved.reviewedCount], [3, 40]);
  assert.ok(nceHistory(d).some(item => item.detail.includes('3 bị ảnh hưởng trên 40 kết quả đã rà soát')));
});

test('04 · hiệu quả CAPA cần đối chiếu vi phạm cùng xét nghiệm kể cả hàng chờ, tái kiểm khi có thêm điểm hồi cứu', t => {
  const { n, put, read, write, attempt, close, capa, done } = setup(t);
  let d = done(capa());
  put(-8, 107); put(-7, 100); put(-6, 93);
  const qcFindings = read(d).capa_findings;
  assert.deepEqual(qcFindings.map(r => [r.date, r.rules]), [[day(-8), ['1-3s']], [day(-6), ['1-3s']]]);
  assert.deepEqual(qcFindings.map(r => r.levels), [[1], [1]]);
  assert.equal(attempt('reviewNceEffectiveness', d, { review }).error.code, 'effectiveness-qc-reason');
  const qcReason = 'Hai lần QC có lỗi vật liệu độc lập, đã kiểm tra lại kim hút theo biên bản.';
  const submit = { ...review, qcReason, qcFindings };
  assert.equal(attempt('reviewNceEffectiveness', d, { review: { ...submit, qcFindings: [] } }).error.code, 'effectiveness-qc-stale');
  d = write('reviewNceEffectiveness', d, { review: submit });
  assert.equal(n.listNce()[0].overdue_review_days, 0);
  assert.ok(nceHistory(d).some(item => item.detail.includes(qcReason)));
  put(-5, 100); put(-4, 107);
  assert.ok(read(d).missing.some(item => item.code === 'effectiveness-qc-changed'));
  assert.equal(read(d).record.overdue_review_days, 2);
  assert.equal(n.listNce()[0].overdue_review_days, 2);
  assert.equal(attempt('submitNce', d).error.code, 'gate');
  d = write('reviewNceEffectiveness', d, { review: { ...submit, qcReason: 'Đã đối chiếu bổ sung lần thứ ba, loại trừ vấn đề kim hút.', qcFindings: read(d).capa_findings } });
  assert.equal(close(d).record.status, 'closed');
  assert.equal(n.listNceQueue().filter(row => !row.record).length, 3);
});

test('04 · QC bị loại sau ngày đánh giá hiệu lực chặn nộp và duyệt cho tới khi đánh giá lại', t => {
  const { put, read, write, attempt, close, capa, done } = setup(t);
  const later = d => read(d).missing.find(item => item.code === 'effectiveness-qc-later');
  let d = write('reviewNceEffectiveness', done(capa()), { review: { ...review, reviewedAt: day(-6) } });
  put(-5, 100);
  assert.equal(later(d), undefined, 'lần QC đạt sau ngày đánh giá không cần đánh giá lại');
  const pending = write('submitNce', d);
  put(-4, 107);
  assert.ok(later(pending));
  const denied = attempt('approveNce', pending, {}, reviewer);
  assert.equal(denied.error.code, 'gate');
  assert.match(denied.error.message, /sau ngày đánh giá hiệu lực/);
  d = write('returnNce', pending, { note: 'Có vi phạm QC mới, cần đánh giá lại' }, reviewer);
  assert.equal(attempt('submitNce', d).error.code, 'gate');
  const qcFindings = read(d).capa_findings;
  assert.deepEqual(qcFindings.map(r => r.date), [day(-4)]);
  d = write('reviewNceEffectiveness', d, { review: { ...review, qcFindings, qcReason: 'Lỗi vật liệu QC, đã loại trừ kim hút.' } });
  assert.equal(later(d), undefined);
  assert.equal(close(d).record.status, 'closed');
});

test('04 · đối chiếu theo thời gian theo dõi, kết luận chưa hiệu quả không yêu cầu giải trình thành công', t => {
  const { put, write, read, capa, done } = setup(t);
  const d = done(capa());
  put(-8, 107);
  assert.equal(read(d).capa_findings.length, 1);
  const signed = write('reviewNceEffectiveness', d, { review: { ...review, result: 'extend' } });
  assert.ok(signed.missing.some(item => item.code === 'effectiveness-not-effective'));
});

test('12a · chuông Tổng quan và lọc hồ sơ nhận riêng hạn hành động, hôm nay và quá hạn đánh giá', async t => {
  const { n, c, w, write, patch, capa, done } = setup(t);
  const server = await createServer({ configFile: false, root: fileURLToPath(new URL('../renderer', import.meta.url)), logLevel: 'error',
    appType: 'custom', server: { middlewareMode: true, hmr: false, ws: false }, optimizeDeps: { noDiscovery: true, include: [] } });
  t.after(() => server.close());
  const { buildDashboardViewModel, dashboardWork } = await server.ssrLoadModule('/view-models/dashboard-view-model.ts');
  const { useDashboardStore } = await server.ssrLoadModule('/store/dashboard-store.ts');
  const overdue = () => filterNceRecords(n.listNce(), 'overdue', user.userId).length;
  async function bell() {
    globalThis.window = { qcApi: { listTestSummaries: w.listTestSummaries, listNceSummary: () => n.listNceSummary(user), listTests: c.listTests, listPanels: c.listPanels } };
    try { await useDashboardStore.getState().load(day(0)); } finally { delete globalThis.window; }
    const { error, testSummaries, overdueActions } = useDashboardStore.getState();
    assert.equal(error, null);
    return dashboardWork(buildDashboardViewModel(testSummaries, overdueActions, today), []);
  }
  let d = patch(capa(), { effectivenessReviewDue: day(0) });
  assert.equal(overdue(), 1);
  assert.match((await bell()).urgent[0].item.overdueLabel, /Hành động quá hạn 9 ngày/);
  d = done(d);
  assert.equal(overdue(), 0);
  assert.match((await bell()).watch[0].item.overdueLabel, /Đến hạn đánh giá hiệu lực hôm nay/);
  d = patch(d, { effectivenessReviewDue: day(-2) });
  assert.equal(d.record.overdue_days, 0);
  assert.equal(d.record.overdue_review_days, 2);
  assert.equal(overdue(), 1);
  assert.match((await bell()).urgent[0].item.overdueLabel, /Đánh giá hiệu lực quá hạn 2 ngày/);
  d = write('reviewNceEffectiveness', d, { review });
  assert.equal(overdue(), 0);
  assert.equal((await bell()).count, 0);
  d = patch(d, { effectivenessCriteria: 'Bổ sung đối chiếu nhật ký máy hàng ngày' });
  assert.equal(d.record.overdue_review_days, 2);
  assert.equal(overdue(), 1);
  assert.match((await bell()).urgent[0].item.overdueLabel, /Đánh giá hiệu lực quá hạn 2 ngày/);
});

for (const [diff, m1, m2, warning, recurrence] of [[2, 105, 105, true, false], [2, 107, 100, false, true], [90, 105, 105, true, false], [91, 105, 105, false, false]]) {
  test(`12b · hai sự cố cách ${diff} ngày, M1 ${m1} và M2 ${m2} phân biệt cảnh báo với ép CAPA`, t => {
    const { n, put, create, attempt, patch, close, first } = setup(t);
    const old = close(first(-4 - diff));
    put(-4, m1, m2); put(-3, 100);
    const next = create(-4);
    assert.equal(next.recurrence, recurrence);
    assert.deepEqual(next.nearby_incidents.map(item => item.nce_id), warning ? [old.record.nce_id] : []);
    assert.equal(next.capa_triggers.some(item => item.code === 'recurrence'), recurrence);
    const released = patch(releaseWith(n, user, next, run(-3)), low);
    assert.equal(attempt('submitNce', released).ok, !recurrence);
  });
}
