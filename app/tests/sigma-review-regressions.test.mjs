import { teaVersion } from './helpers/tea-config.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import { createRequire, stripTypeScriptTypes } from 'node:module';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { makeOperationalQc } from './helpers/operational-fixture.mjs';
import { readSigmaPageSources } from './helpers/page-source.mjs';
import { createSigmaEditQueue, periodAfterEdit } from '../renderer/pages/sigma/sigma-edit-queue.ts';
import { createPercentCommit, levelsForCohorts } from '../renderer/pages/sigma/sigma-period-changes.ts';
import { checkSigmaRules } from '../renderer/view-models/sigma-rule-check.ts';
import * as helpers from '../renderer/lib/sigma-workflow.ts';
const require = createRequire(import.meta.url);
const { openDatabase } = require('../../app-dist/main/db/open-database.js');
const { applySchema } = require('../../app-dist/main/db/schema.js');
const { createConfigHandlers } = require('../../app-dist/main/ipc/config-handlers.js');
const { createSigmaHandlers } = require('../../app-dist/main/ipc/sigma-handlers.js');
const { uncertaintyBudget } = require('../../app-dist/main/domain/sigma-metrics.js');
const { resolveTea } = require('../../app-dist/main/domain/sigma-tea-core.js');
const actor = { userId: 'reviewer', username: 'reviewer', name: 'Reviewer', role: 'admin', clientId: 'test' };
const page = readSigmaPageSources();
// Hộp thoại MU nằm riêng ở `pages/sigma/MuModal.tsx`; test dựng lại đúng tệp đó.
const muModalSource = readFileSync(new URL('../renderer/pages/sigma/MuModal.tsx', import.meta.url), 'utf8');
function evaluate(source, context = {}) { return vm.runInNewContext(stripTypeScriptTypes(source.replace(/^import .*;\r?$/gm, '').replace(/export /g, '')), context); }
// Thang bậc Sigma dùng chung, bơm vào biểu đồ khi dựng SigmaCharts.tsx đã bỏ import.
const sigmaScale = evaluate(readFileSync(new URL('../renderer/lib/sigma-scale.ts', import.meta.url), 'utf8') + '\n({SIGMA_BOUND_LINES, sigmaLineColor, formatSigma})');
function section(source, start, end) {
  const a = source.indexOf(start), b = source.indexOf(end, a);
  assert.ok(a >= 0 && b > a, start);
  return source.slice(a, b);
}
function scenario(t) {
  const db = openDatabase(':memory:'); t.after(() => db.close());
  const config = createConfigHandlers(db);
  const instrument = config.saveInstrument({ data: { name: 'Machine' } }, actor).data;
  const assay = config.saveTest({ data: { name: 'Sodium (Na)', instrumentId: instrument.id, unit: 'mmol/L' } }, actor).data;
  config.saveTestLevel({ testId: assay.id, data: { level: 1, mean: 140, sd: 2 } }, actor);
  // Mức 2 phải được khai thì `savePeriod()` mới nhận dòng mức 2 (cổng
  // `unknown-level`); các ca SG04/SG06 bên dưới đều dựng hai mức.
  config.saveTestLevel({ testId: assay.id, data: { level: 2, mean: 100, sd: 2 } }, actor);
  const sigma = createSigmaHandlers(db);
  const save = (levels, extra = {}) => sigma.savePeriod({ testId: assay.id, period: '2026-08', teaSource: 'clia', tea: 4 / 140 * 100, levels, ...extra }, actor);
  const insert = db.prepare('INSERT INTO qc_points(id,test_id,level,date,run_id,val,lot,qc_mean,qc_sd,voided) VALUES (?,?,?,?,?,?,?,?,?,0)');
  function seed(lot = 'L1', mean = 100, count = 30) {
    makeOperationalQc(db, { testId: assay.id, instrumentId: instrument.id, assignments: [{ level: 1, lotNo: lot }, { level: 2 }] });
    for (let i = 0; i < count; i++) insert.run(`${lot}-${i}`, assay.id, 1, `2026-08-${String(i % 28 + 1).padStart(2, '0')}`, String(i), mean + (i % 5 - 2) * 0.4, lot, mean, 2);
  }
  return { db, sigma, assay, save, seed };
}

test('SG01: actual Add period sends an enum for each TEa source, with per-level snapshot', async () => {
  const add = section(page, '  async function addPeriod(', '  const header = <>');
  for (const teaSource of ['lab', 'eflm', 'clia', 'ricos']) {
    let payload;
    const fn = evaluate(add + '\naddPeriod', {
      stale: false, teaSource, teaResolution: { criterion: 'Descriptive source, not an enum' }, periods: [], testId: 'A', currentTest: { current: 'A' },
      configuredTea: 4, operationalLevels: [1, 2], teaForLevel: level => 4 / level, targetMeanForLevel: level => 100 * level,
      savePeriod: async (input) => { payload = input; return { ok: true, data: { id: 'A:2026-08' } }; }, setSelectedPeriodId() {},
    });
    assert.equal((await fn('2026-08')).ok, true);
    assert.equal(payload.teaSource, teaSource);
    assert.equal(payload.levels[1].tea, 2);
    assert.equal(payload.createOnly, true);
    assert.equal(payload.expectedRevision, undefined);
  }
});

test('SG01b: sửa kỳ dùng nguồn TEa hiện hành nếu mã snapshot không hợp lệ', async () => {
  const teaLibrary = readFileSync(new URL('../renderer/lib/sigma-tea.ts', import.meta.url), 'utf8');
  const teaSources = section(teaLibrary, 'export const TEA_SOURCES', 'export type ResolvedSigmaTea')
    + section(page, 'export function isKnownTeaSource', '/** DPMO');
  const saveOwned = section(page, '  function saveOwnedPeriod(', '  function periodTeaText(');
  let payload;
  const save = evaluate(teaSources + saveOwned + '\nsaveOwnedPeriod', {
    stale: false, teaSource: 'eflm',
    currentTest: { current: 'A' },
    useSigmaStore: { getState: () => ({ loading: false }) },
    savePeriod: async (input) => { payload = input; return { ok: true }; },
  });
  const selected = { testId: 'A', period: '2026-08', tea: 5, revision: 'ky-da-doc' };
  await save({ ...selected, teaSource: 'nguon-cu' }, []);
  assert.equal(payload.teaSource, 'eflm', 'mã nguồn cũ không được gửi qua ranh giới IPC');
  await save({ ...selected, teaSource: 'clia' }, []);
  assert.equal(payload.teaSource, 'clia', 'snapshot nguồn hợp lệ phải được giữ nguyên');
  await save({ ...selected, tea: null, teaSource: 'clia', savedTea: { tea: 0.73, source: 'ricos' } }, []);
  assert.equal(payload.tea, 0.73, 'sửa CV/Bias trong màn tính hiện hành giữ TEa gốc');
  assert.equal(payload.teaSource, 'ricos', 'nguồn hiện hành không bị ghi đè vào nguồn lịch sử');
  assert.equal(payload.expectedRevision, selected.revision, 'gửi đúng phiên bản kỳ người dùng đã đọc');
});

test('SG01d: chưa tải lại được dữ liệu mới thì không lưu kỳ từ TEa hoặc mức QC cũ', async () => {
  const source = section(page, '  function saveOwnedPeriod(', '  function periodTeaText(') + section(page, '  async function addPeriod(', '  const header = <>');
  let writes = 0;
  const staleView = { ok: false, error: { code: 'stale-sigma-view', message: 'x' } };
  const methods = evaluate(source + '\n({saveOwnedPeriod,addPeriod})', { stale: true, staleView, savePeriod: async () => { writes++; } });
  assert.equal(await methods.saveOwnedPeriod({ testId: 'A' }, []), staleView);
  assert.equal(await methods.addPeriod('2026-08'), staleView);
  assert.equal(writes, 0);
});

test('SG01c: nạp CV theo lô xác nhận rà soát bằng hộp trung tâm và ghi audit', () => {
  const cohort = section(page, 'function CohortModal(', 'function MuModal(');
  assert.match(cohort, /confirmDialog\([\s\S]*title: 'Xác nhận rà soát IQC'[\s\S]*confirmLabel: 'Xác nhận và dùng dữ liệu'/);
  assert.match(cohort, /onSubmit\(selected, true\)/);
  assert.match(page, /onSubmit=\{async \(choices, cohortReviewed\) =>/);
  assert.match(page, /refreshCohort: true, cohortReviewed, cohortFingerprint/);
});

test('S04: hàng đợi chỉ dùng biên nhận của chính cửa sổ và đúng kỳ, kể cả khi chuyển ô liên tục', async () => {
  const begin = createSigmaEditQueue();
  const snap = { id: 'A', revision: 'A1', cv: 2, bias: .5 };
  const first = Promise.withResolvers();
  const saveCv = begin(snap)(() => first.promise);
  const saveBias = begin(snap)(async base => {
    assert.deepEqual(base, { ...snap, revision: 'A2', cv: 2.5 });
    return { ...base, revision: 'A3', bias: 1.5 };
  });
  const third = begin(snap);
  const other = { id: 'B', revision: 'B1' };
  assert.equal(await begin(other)(async base => base), other);
  first.resolve({ ...snap, revision: 'A2', cv: 2.5 });
  await saveCv;
  const saved = await saveBias;
  assert.equal(await third(async base => base), saved);
  const failed = begin(saved)(async () => 'rejected');
  const retry = begin(saved);
  assert.equal(await failed, 'rejected');
  assert.equal(await retry(async base => base), saved, 'không mượn phiên bản mới từ máy khác');
});

test('SG02/11: actual blur handlers preserve unchanged values; switching test rejects stale writes', async t => {
  const { save } = scenario(t);
  const period = save([{ level: 1, cv: 0.57535596, eqaRounds: [{ lab: 102.345, target: 100 }] }]).data;
  period.levels[0].cvSource = 'iqc-cohort';
  let calls = 0, confirmations = 0, accept = false;
  const currentTest = { current: period.testId };
  const saveOwned = evaluate(section(page, '  function saveOwnedPeriod(', '  function periodTeaText(') + '\nsaveOwnedPeriod', {
    stale: false, currentTest, useSigmaStore: { getState: () => ({ loading: false }) },
    savePeriod: async () => { calls++; return { ok: true }; },
  });
  const commit = createPercentCommit(saveOwned, async () => { confirmations++; return accept; }, async () => {});
  assert.equal(await commit('cv', period, 1, period.levels[0].cv.toFixed(2)), true);
  assert.equal(await commit('bias', period, 1, period.levels[0].biasEqa.toFixed(2)), true);
  assert.equal(calls, 0); assert.equal(confirmations, 0);
  assert.equal(await commit('bias', period, 1, '3'), false);
  assert.equal(calls, 0); assert.equal(confirmations, 1);
  accept = true; currentTest.current = 'B';
  assert.equal(await commit('cv', period, 1, '1'), 'rejected', 'lưu không thành vì lý do nào cũng giữ số vừa gõ');
  assert.equal(calls, 0, 'old A payload must never write under B');
});

test('Sigma: bảng và hai bản xuất giữ đủ mức lịch sử, biểu đồ chỉ lấy mức có điểm', () => {
  const a = { levels: [{ level: 3, sigma: { sigma: -1 } }, { level: 1, sigma: null }] };
  const b = { levels: [{ level: 2, sigma: { sigma: 0 } }, { level: 3, sigma: null }] };
  assert.deepEqual(helpers.sigmaLevels([a, b]), [1, 2, 3]);
  assert.deepEqual(helpers.sigmaLevels([a, b], 'chart'), [2, 3]);
  assert.equal(helpers.levelAt(a, 2), undefined);
  assert.equal(helpers.sigmaOf(helpers.levelAt(b, 2)), 0);
  assert.equal(helpers.sigmaOf(helpers.levelAt(a, 3)), -1);
  assert.equal(helpers.formatSigmaPeriod('2026-01'), '01/2026');
});

test('Sigma: MU và báo cáo sau khi lưu phải dùng đúng phiên bản tính theo nguồn TEa vận hành', () => {
  const selected = { id: 'A:2026-10', testId: 'A', revision: 'r1', teaSource: 'clia' };
  const receipt = { ...selected, revision: 'r2', teaSource: 'ricos' };
  const current = { ...receipt, teaSource: 'clia', savedTea: { source: 'ricos' } };
  assert.equal(periodAfterEdit(selected, true, [selected]), selected);
  assert.equal(periodAfterEdit(selected, receipt, [current]), current);
  for (const failed of [false, 'rejected', { ...receipt, id: 'A:2026-11' }, { ...receipt, testId: 'B' }]) {
    assert.equal(periodAfterEdit(selected, failed, [current]), undefined);
  }
  for (const wrong of [selected, { ...current, revision: 'r3' }, { ...current, testId: 'B' }]) {
    assert.equal(periodAfterEdit(selected, receipt, [wrong]), undefined);
  }
});

test('Sigma: thay nguồn và nạp lô theo số mức, giữ căn cứ lịch sử của các mức khác', async () => {
  const level = { level: 3, teaSnapshot: 0.73, tea: 2.86, cv: 1.745, targetMean: 140, cvSource: 'iqc-cohort',
    cohortN: 31, sourceLot: 'L3', eqaRounds: [{ lab: 102, target: 100, eqaResultId: 'e1' }], biasEqa: 2, uCal: 0 };
  const period = { levels: [level, { level: 1, cv: 0.54, eqaRounds: [], teaSnapshot: null, tea: 3 }] };
  const loaded = levelsForCohorts(period, { 1: { cv: 0.62, fingerprint: 'fp', lot: 'L1', n: 42 } }, true);
  assert.equal(loaded[0].cv, 1.745);
  assert.equal(loaded[0].tea, 0.73);
  assert.equal(loaded[0].refreshCohort, undefined);
  assert.equal(loaded[1].cohortFingerprint, 'fp');
  assert.equal(loaded[1].tea, undefined);
  let saved;
  const commit = createPercentCommit(async (_, levels) => { saved = levels; return { ok: true, data: period }; },
    async () => true, assert.fail);
  assert.equal(await commit('cv', period, 3, '2.34'), period);
  assert.equal(saved[0].sourceLot, '');
  assert.equal(saved[0].cvSource, 'manual');
  assert.equal(saved[0].cv, 2.34);
  assert.deepEqual(saved[0].eqaRounds, level.eqaRounds);
  assert.equal(saved[0].uCal, 0);
  assert.equal(await commit('bias', period, 3, '0'), period);
  assert.equal(saved[0].biasEqa, 0);
  assert.deepEqual(saved[0].eqaRounds, []);
  assert.equal(saved[0].replaceEqaWithManual, true);
  assert.equal(saved[0].sourceLot, 'L3');
  assert.equal(level.eqaRounds.length, 1);
  assert.equal(await commit('cv', period, 2, '1'), false);
});

test('SG03: blank EQA is not zero; actual zero stays valid; partial objects cannot use stale bias', t => {
  const { save } = scenario(t);
  for (const row of [{ lab: '', target: '100' }, { lab: '1', target: '' }, { lab: '1', target: '0' }]) {
    const result = helpers.parseEqaDraft([row]);
    assert.equal(result.hasIncompleteRound, true); assert.equal(result.parsedRounds.length, 0);
  }
  const zero = helpers.parseEqaDraft([{ lab: '0', target: '100' }]);
  assert.equal(zero.hasIncompleteRound, false);
  const stored = save([{ level: 1, cv: 1, eqaRounds: zero.parsedRounds }]).data;
  assert.equal(stored.levels[0].biasEqa, -100);
  assert.equal(save([{ level: 1, eqaRounds: [{ lab: '', target: 100, bias: 0 }] }], { expectedRevision: stored.revision }).ok, false);
  assert.equal(save([{ level: 1, eqaRounds: [{ lab: null, target: null, bias: -2 }] }], { expectedRevision: stored.revision }).ok, false);
});

test('SG03c (đổi theo SIGMA-REVIEW-2026-11-17 SB-1): Sigma dùng Bias trung bình có dấu, RMS chỉ cho MU', t => {
  const { save } = scenario(t);
  const result = save([{ level: 1, eqaRounds: [{ lab: 97, target: 100 }, { lab: 95, target: 100 }] }]);
  assert.equal(result.data.levels[0].biasEqa, -4);
  assert.equal(result.data.levels[0].biasMean, -4);
  assert.equal(result.data.levels[0].biasRms, Math.sqrt(17), 'RMS vẫn có cho ngân sách MU');
  assert.match(page, /<th scope="col" title="Bias EQA\/EQC">Bias%<\/th>/);
  const printReport = readFileSync(new URL('../renderer/lib/sigma-print-report.ts', import.meta.url), 'utf8');
  assert.match(printReport, /Bias RMS \(cho MU\)%/);
});

test('SG03b: lỗi nhập Bias dùng thông báo trung tâm, không chen vào phía trên bảng', () => {
  const modal = section(page, 'function BiasModal(', 'function CohortModal(');
  assert.match(modal, /infoDialog\('Nhập ít nhất 1 vòng EQA\/EQC\.', \{ title: 'Chưa thể áp dụng Bias%', type: 'warn' \}\)/);
  assert.match(modal, /errorDialog\(result\.error\?\.message \|\| 'Lỗi không xác định\.', \{ title: 'Không thể áp dụng Bias%' \}\)/);
  assert.doesNotMatch(modal, /field-error|setErr\(/);
});

test('SG04: MDC uses exact same per-level TEa as Sigma', t => {
  const { save } = scenario(t);
  const levels = save([{ level: 1, tea: 2, cv: 1, biasEqa: 0.5 }, { level: 2, tea: 8, cv: 1, biasEqa: 0.5 }], { tea: 4 }).data.levels;
  for (const level of levels) {
    const { cvRatio, biasRatio } = helpers.mdcRatios(level);
    assert.equal((100 - biasRatio) / cvRatio, level.sigma.sigma);
  }
  assert.notEqual(helpers.mdcRatios(levels[0]).cvRatio, helpers.mdcRatios(levels[1]).cvRatio);
});

test('SG05: EFLM survives source switches; old shared value is never migrated as confirmed EFLM', t => {
  const { db, sigma, assay } = scenario(t);
  // Truy vết EFLM cần ngày tra cứu (đánh giá tổng thể 2026-10-31, N8).
  const input = { testId: assay.id, source: 'eflm', tea: 10, eflmRef: 'Certificate', eflmLookupDate: '2026-09-01' };
  assert.equal(sigma.saveTeaConfig({ ...input, expectedVersion: teaVersion(db, assay.id) }, actor).ok, true);
  sigma.saveTeaConfig({ testId: assay.id, expectedVersion: teaVersion(db, assay.id), source: 'clia', tea: 4 / 140 * 100 }, actor);
  const restored = sigma.saveTeaConfig({ testId: assay.id, expectedVersion: teaVersion(db, assay.id), source: 'eflm' }, actor).data;
  assert.equal(restored.eflm_tea, 10); assert.equal(restored.tea, 10);
  assert.equal(resolveTea(restored, [], [], 'eflm').value, 10);
  db.exec('ALTER TABLE tests DROP COLUMN eflm_tea');
  // CSDL cũ chưa có cột `eflm_tea` ghi phiên bản schema 1.
  db.prepare("UPDATE app_meta SET value='1' WHERE key='schemaVersion'").run();
  applySchema(db); applySchema(db);
  const restoredRow = db.prepare('SELECT * FROM tests WHERE id=?').get(assay.id);
  assert.equal(restoredRow.tea, 10); assert.equal(restoredRow.eflm_tea, null);
  assert.equal(resolveTea(restoredRow, [], [], 'eflm').value, null);
});

test('SG06: lot changes rescale saved criterion, independent of current catalog; untouched snapshots freeze', t => {
  const { db, sigma, assay, save, seed } = scenario(t);
  const initial = save([{ level: 1, tea: 4 / 140 * 100, targetMean: 140, cv: 1, biasEqa: 0 }]).data;
  seed('L1', 100);
  db.prepare("INSERT INTO tea_refs(id,name,clia_rule,clia_absolute,clia_absolute_unit) VALUES ('override','Sodium (Na)','absolute',8,'mmol/L')").run();
  const changed = save([{ ...initial.levels[0], cvSource: 'iqc-cohort', sourceLot: 'L1', refreshCohort: true }], { expectedRevision: initial.revision });
  assert.equal(changed.ok, true, changed.error?.message);
  assert.equal(changed.data.levels[0].targetMean, 100);
  assert.equal(changed.data.levels[0].tea, 4, 'original ±4 criterion, not new ±8 or old TEa%');
  const cv = changed.data.levels[0].cv;
  db.prepare('UPDATE qc_points SET val=val+0.2 WHERE id=?').run('L1-0');
  const biasEdit = save([{ ...changed.data.levels[0], biasEqa: 1 }], { expectedRevision: changed.data.revision });
  assert.equal(biasEdit.data.levels[0].cv, cv, 'editing bias does not refresh CV');
  assert.equal(biasEdit.data.levels[0].cohortStale, true);
  assert.equal(sigma.renamePeriod({ id: initial.id, period: '2026-07', expectedRevision: biasEdit.data.revision }, actor).error.code, 'cohort-period-fixed');
  db.prepare('UPDATE test_levels SET mean=200 WHERE test_id=?').run(assay.id);
  assert.equal(sigma.listPeriods(assay.id)[0].levels[0].tea, 4);
});

test('SG07: enough points alone cannot unlock QC; review has attribution and invalidates when IQC changes', t => {
  const { db, sigma, assay, save, seed } = scenario(t); seed();
  let result = save([{ level: 1, cvSource: 'iqc-cohort', sourceLot: 'L1', biasEqa: 0 }]).data;
  assert.equal(result.levels[0].cohortStatus, 'eligible');
  assert.equal(result.levels[0].cohortReviewed, false); assert.equal(result.levels[0].qualityDesign, null);
  const cohort = sigma.listCohorts(assay.id, '2026-08', [1])[0];
  assert.equal(save([{ ...result.levels[0], refreshCohort: true, cohortReviewed: true, cohortFingerprint: 'stale' }], { expectedRevision: result.revision }).error.code, 'cohort-changed');
  result = save([{ ...result.levels[0], refreshCohort: true, cohortReviewed: true, cohortFingerprint: cohort.fingerprint }], { expectedRevision: result.revision }).data;
  assert.equal(result.levels[0].cohortReviewed, true);
  assert.equal(result.levels[0].cohortReviewBy, actor.name);
  assert.ok(result.levels[0].qualityDesign);
  db.prepare('UPDATE qc_points SET val=val+0.1 WHERE id=?').run('L1-1');
  const stale = sigma.listPeriods(assay.id)[0].levels[0];
  assert.equal(stale.cohortStale, true); assert.equal(stale.cohortReviewed, false); assert.equal(stale.qualityDesign, null);
  assert.ok(db.prepare("SELECT detail FROM activity WHERE type='Sửa kỳ Six Sigma'").all().some(row => row.detail.includes('rà soát')));
});

test('SG06b: kỳ tạo lúc chưa có TEa vẫn nạp được CV của lô có Mean khác', t => {
  const { sigma, save, seed } = scenario(t);
  const period = save([{ level: 1, targetMean: 140, cv: 1, biasEqa: 0 }], { teaSource: 'lab', tea: undefined }).data;
  assert.equal(period.levels[0].teaSnapshot, null);
  seed('NEW', 141);
  const result = save([{ level: 1, biasEqa: 0, cvSource: 'iqc-cohort', sourceLot: 'NEW', refreshCohort: true }],
    { teaSource: 'lab', tea: undefined, expectedRevision: period.revision });
  assert.equal(result.ok, true, JSON.stringify(result.error));
  const [level] = sigma.listPeriods(period.testId)[0].levels;
  assert.equal(level.cvSource, 'iqc-cohort');
  assert.equal(level.targetMean, 141);
  assert.equal(level.teaSnapshot, null, 'không tự điền TEa cho kỳ cũ');
});

test('SG06: missing historical criterion is not guessed from the current catalog', t => {
  const { db, save, seed } = scenario(t);
  const period = save([{ level: 1, tea: 3, targetMean: 140, cv: 1, biasEqa: 0 }]).data;
  seed('OLD', 100);
  const result = save([{ ...period.levels[0], cvSource: 'iqc-cohort', sourceLot: 'OLD', refreshCohort: true }], { expectedRevision: period.revision });
  assert.equal(result.ok, false); assert.equal(result.error.code, 'cohort-tea-unresolved');
  const unchanged = JSON.parse(db.prepare('SELECT lv_json FROM sigma_data WHERE id=?').get(period.id).lv_json)[0];
  assert.equal(unchanged.tea, 3); assert.equal(unchanged.targetMean, 140);
});

test('SG07: missing targets cannot be approved by client, shifted series needs explicit human review', t => {
  // Cùng Mean với mức đang vận hành để chỉ kiểm việc thiếu snapshot.
  const { db, sigma, assay, seed } = scenario(t); seed('L1', 140);
  db.prepare('UPDATE qc_points SET qc_sd=NULL WHERE id=?').run('L1-0');
  const c = sigma.listCohorts(assay.id, '2026-08', [1])[0];
  assert.equal(c.status, 'unstable');
  assert.ok(c.issues.some(issue => issue.includes('Thiếu snapshot')));
});

test('Đối chiếu Sigma phân biệt luật tắt, chỉ cảnh báo và luật chưa đọc được', () => {
  const actions = [
    {id:'1-2s',action:'alert'}, {id:'1-3s',action:'reject'},
    {id:'2of3-2s',action:'alert'}, {id:'6x',action:'inactive'},
  ];
  const result = checkSigmaRules(['1-3s','2of3-2s','6x','R4s'],actions);
  assert.deepEqual(result,{reject:['1-3s'],alert:['1-2s','2of3-2s'],missing:['6x'],unknown:['R4s'],warnOnly:['2of3-2s']});
  assert.deepEqual(checkSigmaRules(['1-3s'],actions).missing,[]);
});

test('SG08: common design requires ALL levels; choose worst only after every level passes', () => {
  // Fixture mô phỏng đúng đầu ra của main: `listPeriods()` đặt
  // `qualityDesign = null` cho mức không `eligible` hoặc chưa rà soát (khoá ở
  // SG07 và sigma-cohort-trust). Từ 2026-09-26 renderer đọc kết quả đó thay vì
  // dò lại từng điều kiện (kế hoạch F.4), nên mức mất kiểm soát mang `null`.
  const ready = { cvSource: 'iqc-cohort', cohortStatus: 'eligible', cohortReviewed: true, qualityDesign: {} };
  const levels = [{ ...ready, level: 1, sigma: { sigma: 6 } }, { ...ready, level: 2, sigma: { sigma: 2 }, cohortStatus: 'out-of-control', qualityDesign: null }];
  assert.equal(helpers.governingSigmaLevel({ levels }, [1, 2]), undefined);
  levels[1].cohortStatus = 'eligible'; levels[1].qualityDesign = {};
  assert.equal(helpers.governingSigmaLevel({ levels }, [1, 2]).level, 2);
  for (const active of [[], [1], [1, 2, 3], [1, 3]]) {
    assert.equal(helpers.governingSigmaLevel({ levels }, active), undefined, 'Không gợi ý chung khi kỳ lệch thiết kế đang vận hành');
  }
  levels[1].cohortReviewed = false; levels[1].qualityDesign = null;
  assert.equal(helpers.governingSigmaLevel({ levels }, [1, 2]), undefined);
});

// Hàm xuất MU riêng (sigmaMuExport) đã bỏ vì không còn nơi gọi; bản in PDF kiểm
// riêng việc chỉ hiện U khi đủ thành phần (sigma-print-report.test.mjs).
test('SG09: incomplete MU never reports acceptance or numeric final U', () => {
  const mu = uncertaintyBudget({ cv: 1, bias: 0, tea: 10, target: 100 });
  assert.equal(mu.complete, false); assert.equal(mu.withinTea, null); assert.equal(mu.teaRatio, null);
  assert.match(mu.missing.join(', '), /u\(Cref\).*u\(cal\)/);
  const full = uncertaintyBudget({ cv: 1, bias: 0, uCref: 0, uCal: 0, tea: 10 });
  assert.equal(full.complete, true); assert.equal(full.withinTea, true); assert.equal(full.U, 2);
});

test('SG10: every Sigma write rolls back when audit fails, including rename', t => {
  const { db, sigma, assay, save } = scenario(t);
  const existing = save([{ level: 1, cv: 1, biasEqa: 0 }]).data;
  const before = JSON.stringify(db.prepare('SELECT * FROM sigma_data').all());
  const configBefore = JSON.stringify(db.prepare('SELECT * FROM tests WHERE id=?').get(assay.id));
  db.exec("CREATE TRIGGER review_fail_audit BEFORE INSERT ON activity BEGIN SELECT RAISE(ABORT,'review-audit-fail'); END");
  const writes = [
    () => save([{ level: 1, cv: 2 }], { expectedRevision: existing.revision }),
    () => save([{ level: 1, cv: 2 }], { period: '2026-07' }),
    () => sigma.renamePeriod({ id: existing.id, period: '2026-06', expectedRevision: existing.revision }, actor),
    () => sigma.removePeriod({ data: { id: existing.id, expectedRevision: existing.revision } }, actor),
    () => sigma.saveTeaConfig({ testId: assay.id, expectedVersion: teaVersion(db, assay.id), source: 'eflm', tea: 3 }, actor),
  ];
  for (const write of writes) {
    assert.throws(write, /review-audit-fail/);
    assert.equal(JSON.stringify(db.prepare('SELECT * FROM sigma_data').all()), before);
    assert.equal(JSON.stringify(db.prepare('SELECT * FROM tests WHERE id=?').get(assay.id)), configBefore);
  }
});

test('SG11: delayed and failed requests cannot replace newest test, including refresh after an old write', async () => {
  const source = readFileSync(new URL('../renderer/store/sigma-store.ts', import.meta.url), 'utf8');
  let state, finishSave;
  const pending = {};
  const create = init => state = init(patch => { state = { ...state, ...patch }; }, () => state);
  evaluate(source, { create, window: { qcApi: {
    listTestLevels: async id => { if (id === 'D') throw Error('offline'); return [{ test_id: id }]; },
    listSigmaPeriods: id => new Promise((resolve, reject) => { pending[id] = { resolve, reject }; }),
    saveSigmaPeriod: () => new Promise(resolve => { finishSave = resolve; }),
  } } });
  const a = state.loadPeriods('A'), b = state.loadPeriods('B');
  pending.B.resolve([{ testId: 'B' }]); await b;
  pending.A.resolve([{ testId: 'A' }]); await a;
  assert.equal(state.periods[0].testId, 'B');
  assert.equal(state.levels[0].test_id, 'B');
  const write = state.savePeriod({ testId: 'A', period: '2026-08', tea: 1, teaSource: 'clia', levels: [], expectedRevision: 'ky-da-doc' });
  finishSave({ ok: true }); await write;
  assert.equal(state.testId, 'B'); assert.equal(state.periods[0].testId, 'B');
  const failure = state.loadPeriods('C'); pending.C.reject(new Error('offline')); await failure;
  assert.equal(state.periods.length, 0); assert.ok(state.error);
  const levelsFailure = state.loadPeriods('D'); pending.D.resolve([{ testId: 'D' }]); await levelsFailure;
  assert.ok(state.error); assert.deepEqual([...state.levels], []); assert.equal(state.periods.length, 0);
  const retry = state.loadPeriods('B'); pending.B.resolve([{ testId: 'B' }]); await retry;
  assert.equal(state.error, ''); assert.equal(state.levels[0].test_id, 'B');
  await state.loadPeriods(''); assert.equal(state.testId, ''); assert.equal(state.loading, false);
});

test('SG12 and supplementary: units, draft preview, no clipped trend, and shared export are wired', () => {
  assert.match(page, /u = U\/k/); assert.match(page, /chỉ chia 2 khi k = 2/);
  assert.match(page, /100 × u \/ \|giá trị tham chiếu\|/);
  assert.match(muModalSource, /const bias = level.biasRms \?\? level.biasEqa;/);
  assert.match(muModalSource, /const preview = uncertaintyBudget\(\{ cv: level.cv, bias, uCref, uCal, includeBias/);
  const printReport = readFileSync(new URL('../renderer/lib/sigma-print-report.ts', import.meta.url), 'utf8');
  assert.match(page, /buildSigmaPeriodPrintHtml\(\{/);
  assert.match(printReport, /mu\?\.complete \? number\(mu\.U, 4\) : '—'/);
  assert.match(page, /saveOwnedPeriod\(biasModal.period/); assert.match(page, /saveOwnedPeriod\(muModal.period/);
  const charts = readFileSync(new URL('../renderer/components/SigmaCharts.tsx', import.meta.url), 'utf8');
  assert.match(charts, /mdcSeries\(rows,/);
  assert.doesNotMatch(charts, /Math\.max\(0, Math\.min\(8/);
  assert.match(charts, /formatSigma\(p.sigma\)/);
  assert.match(charts, /<title>\{label\}/);
});

test('new writes freeze resolved TEa; uppercase source behaves like lowercase', t => {
  const { db, sigma, assay, save } = scenario(t);
  const saved = save([{ level: 1, cv: 1, biasEqa: 0 }], { teaSource: 'CLIA' });
  assert.equal(saved.data.teaSource, 'clia');
  assert.equal(saved.data.levels[0].tea, 4 / 140 * 100);
  db.prepare('UPDATE test_levels SET mean=200 WHERE test_id=?').run(assay.id);
  assert.equal(sigma.listPeriods(assay.id)[0].levels[0].tea, 4 / 140 * 100);
});

async function loadSigmaCharts() {
  const { transformWithOxc } = await import('vite');
  const chartColors = await import('../renderer/lib/chart-colors.ts');
  const { levelDash } = await import('../renderer/lib/qc-marker.ts');
  const React = require('react');
  const { renderToStaticMarkup } = require('react-dom/server');
  const source = readFileSync(new URL('../renderer/components/SigmaCharts.tsx', import.meta.url), 'utf8').replace(/^import .*;\r?$/gm, '');
  const transformed = await transformWithOxc(source, 'SigmaCharts.tsx', { jsx: { runtime: 'classic' } });
  const components = vm.runInNewContext(transformed.code.replace(/export /g, '') + '\n({SigmaMdcChart,SigmaTrendChart})', {
    React, useMemo: React.useMemo, useState: React.useState, ...helpers, periodLabel: helpers.formatSigmaPeriod, ...sigmaScale, ...chartColors, ...await import('../renderer/lib/mdc-layout.ts'), levelDash,
  });
  return { components, React, renderToStaticMarkup, levelDash, ...chartColors };
}

test('Sigma và MDC giữ màu, kiểu nét và độ đục với 4–6 mức hoặc khi thiếu mức', async () => {
  const { components, React, renderToStaticMarkup, chartLevelColor, levelDash } = await loadSigmaCharts();
  for (const ids of [[1, 2, 3, 4], [1, 2, 3, 4, 5], [1, 2, 3, 4, 5, 6], [2, 4, 6]]) {
    const periods = [1, 2].map(month => ({
      id: String(month), period: '2026-0' + month, tea: 10,
      levels: ids.map(level => ({ level, tea: 10, cv: level, biasEqa: month, sigma: { tea: 10, sigma: (10 - month) / level } })),
    }));
    for (const chart of Object.values(components)) {
      const svg = renderToStaticMarkup(React.createElement(chart, helpers.sigmaChartData(periods)));
      const groups = [...svg.matchAll(/<g data-qc-level="(\d+)">(.+?)<\/g><\/g>/g)];
      assert.deepEqual(groups.map(m => Number(m[1])), ids);
      for (const [, id, body] of groups) {
        const color = chartLevelColor(Number(id));
        const dash = levelDash(Number(id) - 1).join(' ');
        const strokes = body.match(/<(?:polyline|line) [^>]*>/g);
        assert.equal(strokes.length, 2, 'đường dữ liệu và chú giải');
        for (const stroke of strokes) {
          assert.ok(stroke.includes('stroke="' + color + '"'));
          assert.equal(stroke.match(/stroke-dasharray="([^"]+)"/)?.[1] ?? '', dash);
        }
        const markers = svg;
        const circles = [...markers.matchAll(/<circle [^>]+>/g)].map(m => m[0]).filter(tag => tag.includes('fill="' + color + '"'));
        assert.equal(circles.length, 2);
        for (const tag of circles) assert.doesNotMatch(tag, /opacity="(?!1")/);
        assert.doesNotMatch(body, /opacity="(?!1")/, 'các kỳ trước vẫn giữ tương phản trên nền trắng');
      }
    }
  }
});

test('Biểu đồ Sigma sắp kỳ từ cũ đến mới, bỏ kỳ trống và giữ nguyên lịch sử gốc', () => {
  const data = [
    { period: '2026-11', levels: [{ level: 2, sigma: { sigma: 0 } }] },
    { period: '2026-10', levels: [{ level: 3, sigma: null }] },
    { period: '2026-09', levels: [{ level: 1, sigma: { sigma: -1 } }] },
  ];
  const chart = helpers.sigmaChartData(data);
  assert.deepEqual(chart.rows.map(row => row.period), ['2026-09', '2026-11']);
  assert.deepEqual(chart.levels, [1, 2]);
  assert.deepEqual(data.map(row => row.period), ['2026-11', '2026-10', '2026-09']);
  assert.deepEqual(helpers.sigmaChartData([data[1]]), { rows: [], levels: [] });
});

test('MDC giữ đúng kỳ và mức khi thiếu dữ liệu, không để một tỷ lệ không hữu hạn làm hỏng cả biểu đồ', () => {
  const valid = { level: 3, cv: 1, biasEqa: -2, sigma: { tea: 8, sigma: 6 } };
  const periods = [
    { period: '2026-09', levels: [{ ...valid, level: 1, cv: NaN }] },
    { period: '2026-10', levels: [{ ...valid, level: 1, biasEqa: Infinity }, valid] },
    { period: '2026-11', levels: [{ ...valid, sigma: { tea: Infinity, sigma: 6 } }] },
  ];
  const [first, third] = helpers.mdcSeries(periods, [1, 3]);
  assert.deepEqual(first.points, []);
  assert.deepEqual(third.points, [{ cvRatio: 12.5, biasRatio: 25, period: '2026-10', periodIndex: 1, level: 3, levelData: valid }]);
});

test('actual React SVG: MDC levels have distinct correct positions; trend retains negative and >8 Sigma', async () => {
  const { components, React, renderToStaticMarkup } = await loadSigmaCharts();
  const levels = [2, 8].map((tea, index) => ({ level: index + 1, tea, cv: 1, biasEqa: 0.5, sigma: { tea, sigma: tea - 0.5 } }));
  const mdc = renderToStaticMarkup(React.createElement(components.SigmaMdcChart, helpers.sigmaChartData([{ id: 'p', period: '2026-08', tea: 4, levels }])));
  const x = [...mdc.matchAll(/<circle[^>]*cx="([^"]+)"/g)].map(match => Number(match[1]));
  assert.equal(x.length, 2); assert.equal(x[0], 827.5); assert.equal(x[1], 240.625);
  const periods = [-2, 0, 8, 20].map((sigma, i) => ({ id: `${i}`, period: `2026-0${i + 1}`, levels: [{ level: 1, sigma: { sigma } }] }));
  const trend = renderToStaticMarkup(React.createElement(components.SigmaTrendChart, helpers.sigmaChartData(periods)));
  const y = [...trend.matchAll(/<circle[^>]*cy="([^"]+)"/g)].map(match => Number(match[1]));
  assert.equal(new Set(y).size, 4); assert.match(trend, /Sigma -2\.00/); assert.match(trend, /Sigma 20\.00/);
});

test('actual MU modal renders the edited draft, not stored MU, and marks incomplete budget', async () => {
  const { transformWithOxc } = await import('vite');
  const React = require('react');
  const { renderToStaticMarkup } = require('react-dom/server');
  const transformed = await transformWithOxc(muModalSource.slice(muModalSource.indexOf('function MuModal(')), 'MuModal.tsx', { jsx: { runtime: 'classic' } });
  function render(drafts) {
    const MuModal = vm.runInNewContext(transformed.code + '\nMuModal', {
      React, uncertaintyBudget, useRef: React.useRef, useState: () => [drafts.shift(), () => {}],
      InfoIcon: () => null, ChevronDownIcon: () => null, DecimalInput: () => null,
      Modal: ({ children }) => React.createElement('section', null, children),
      AsyncButton: ({ children }) => React.createElement('button', null, children),
    });
    return renderToStaticMarkup(React.createElement(MuModal, { level: { cv: 1, biasEqa: 0, eqaRounds: [], tea: 10, mu: { U: 2 } } }));
  }
  assert.match(render(['0', '5', false, null]), /10\.198/);
  assert.match(render(['', '', true, null]), /Tạm tính chưa đầy đủ/);
  assert.match(render(['', '', true, null]), /không dùng để kết luận đạt TEa/);
});



test('MDC · sáu mức cùng vị trí có sáu phần màu và một nút mở đủ kết quả', async () => {
  const { components, React, renderToStaticMarkup, chartLevelColor } = await loadSigmaCharts();
  const ids = [1, 2, 3, 4, 5, 6];
  for (const xmax of [100, 200, 300]) {
    const periods = Array.from({ length: 24 }, (_, i) => ({
      period: new Date(Date.UTC(2025, i, 1)).toISOString().slice(0, 7),
      levels: ids.map(level => ({ level, cv: xmax / 100, biasEqa: level % 2 ? .5 : -.5, sigma: { tea: 1, sigma: 50 / xmax } })),
    }));
    const svg = renderToStaticMarkup(React.createElement(components.SigmaMdcChart, helpers.sigmaChartData(periods)));
    assert.deepEqual([...svg.matchAll(/<path [^>]*fill="([^"]+)"/g)].map(m => m[1]), ids.map(chartLevelColor));
    assert.equal(svg.match(/class="sg-mdc-point"/g)?.length, 1);
    assert.match(svg, /Mức 1, 2, 3, 4, 5, 6 · 144 kết quả/);
    const labels = [...svg.matchAll(/<text x="([^"]+)" y="([^"]+)"[^>]*>([2-6])σ<\/text>/g)];
    assert.equal(labels.length, 5);
    for (const [i, a] of labels.entries()) for (const b of labels.slice(i + 1)) {
      assert.ok(Math.abs(a[1] - b[1]) >= 20 || Math.abs(a[2] - b[2]) >= 18);
    }
  }
});

test('Xu hướng 24 kỳ tách nhãn ngưỡng và giữ mọi mức cùng tọa độ, kể cả Sigma âm và rất cao', async () => {
  const { components, React, renderToStaticMarkup, chartLevelColor } = await loadSigmaCharts();
  const periods = Array.from({ length: 24 }, (_, i) => ({
    id: String(i), period: new Date(Date.UTC(2025, i, 1)).toISOString().slice(0, 7),
    levels: [6, 6, 3, 3, -3.5, 65].map((sigma, j) => ({ level: j + 1, sigma: { sigma } })),
  }));
  const svg = renderToStaticMarkup(React.createElement(components.SigmaTrendChart, helpers.sigmaChartData(periods)));
  const titles = [...svg.matchAll(/<title>([^<]+)<\/title>/g)].map(m => m[1]);
  assert.equal(titles.length, 96);
  for (let level = 1; level <= 6; level++) {
    assert.equal(titles.filter(label => label.includes('Mức ' + level + ' · Sigma')).length, 24);
    if (level <= 4) assert.equal(svg.split('fill="' + chartLevelColor(level) + '"').length - 1 >= 24, true);
  }
  const ys = [...svg.matchAll(/<text x="[^"]+" y="([^"]+)"[^>]*>[36]σ<\/text>/g)].map(m => +m[1]);
  assert.equal(ys.length, 2);
  assert.ok(Math.abs(ys[1] - ys[0]) >= 20);
});

test('MDC và xu hướng phân biệt điểm sát ngưỡng cách nhau chưa tới một pixel', async () => {
  const { components, React, renderToStaticMarkup, chartLevelColor } = await loadSigmaCharts();
  const levels = [11.01, 11].map((biasEqa, i) => ({ level: i + 1, cv: 3, biasEqa, sigma: { tea: 20, sigma: (20 - biasEqa) / 3 } }));
  for (const chart of [components.SigmaMdcChart, components.SigmaTrendChart]) {
    const svg = renderToStaticMarkup(React.createElement(chart, helpers.sigmaChartData([{ id: 'p', period: '2026-08', levels }])));
    const ys = [...svg.matchAll(/<circle[^>]*cy="([^"]+)"/g)].map(m => +m[1]);
    assert.equal(ys.length, 2);
    const gap = Math.abs(ys[1] - ys[0]);
    assert.ok(gap > 0 && gap < 1);
    for (const id of [1, 2]) assert.ok(svg.match(/<path [^>]+>/g).some(tag => tag.includes('stroke="' + chartLevelColor(id) + '"')));
    if (chart === components.SigmaMdcChart) assert.equal(svg.match(/Mức 1, 2 · 2 kết quả/g).length, 2);
    else assert.equal(svg.match(/<title>[^<]*Sigma 2\.997[^<]*Sigma 3\.00/g).length, 2);
  }
});
