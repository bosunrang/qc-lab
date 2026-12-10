import assert from 'node:assert/strict';
import test from 'node:test';
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { sodiumPlan, sodiumRuns, sodiumWorkbookRows } from './fixtures/ep15-sodium.mjs';

const require = createRequire(import.meta.url);
const { Workbook } = require('exceljs');
const { calculateEp15, ep15ChiSquare, ep15Student, blankEp15Runs } = require('../../app-dist/main/domain/ep15.js');
const { parseEp15Plan, parseEp15Runs } = require('../../app-dist/main/domain/ep15-input.js');
const { EP15_SHEET, EP15_HEADERS, parseEp15Workbook } = require('../../app-dist/main/domain/ep15-workbook.js');
const { openDatabase } = require('../../app-dist/main/db/open-database.js');
const { applySchema, readSchemaVersion, SCHEMA_VERSION } = require('../../app-dist/main/db/schema.js');
const { recordsLostByRestore, dumpAllTables, replaceAllTables } = require('../../app-dist/main/db/table-io.js');
const { createMethodHandlers } = require('../../app-dist/main/ipc/method-handlers.js');
const { createReportHandlers } = require('../../app-dist/main/ipc/report-handlers.js');

const near = (value, expected) => assert.ok(Math.abs(value - expected) < 1e-7, `${value} ≠ ${expected}`);
const must = (result) => {
  assert.equal(result.ok, true, result.error?.message);
  return result.data;
};

test('EP15 chốt đủ thông tin biểu mẫu lúc ký và giữ nguyên bản ký cũ khi đổi cấu hình, sao lưu', async () => {
  const db = openDatabase(':memory:');
  try {
    db.exec(`INSERT INTO instruments(id,name) VALUES ('form-machine','Máy kiểm thử biểu mẫu');
      INSERT INTO tests(id,name,instrument_id,unit) VALUES ('form-na','Sodium (Na)','form-machine','mmol/L');
      INSERT INTO users(id,username,name,role) VALUES ('form-admin','form-admin','Quản trị thử nghiệm','admin');`);
    const actor = { userId: 'form-admin', username: 'form-admin', name: 'Quản trị thử nghiệm', role: 'admin', clientId: 'test' };
    const api = createMethodHandlers(db);
    const reports = createReportHandlers(db);
    const first = { formCode: 'BM-TD-01', version: '2.0', effectiveDate: '2026-10-01' };
    const atSigning = { formCode: 'BM-TD-02', version: '2.1', effectiveDate: '2026-11-01' };
    const later = { formCode: 'BM-TD-03', version: '3.0', effectiveDate: '2026-11-25' };
    const configure = (form) => must(reports.saveReportTemplateSettings({ data: { kind: 'method', ...form } }, actor));
    configure(first);
    let view = must(await api.save({ action: 'create', testId: 'form-na' }, actor));
    const id = view.study.id;
    const save = async (command) => { view = must(await api.save({ ...command, id, rowVersion: view.study.row_version }, actor)); };
    assert.deepEqual(view.form, first);
    await save({ action: 'freeze', plan: sodiumPlan });
    await save({ action: 'submit', runs: sodiumRuns, reason: 'Dữ liệu mô phỏng chạy trước ngày chốt kế hoạch' });
    const rowVersion = view.study.row_version;
    configure(atSigning);
    view = api.get(id);
    assert.equal(view.study.row_version, rowVersion, 'đổi cấu hình không sửa hồ sơ đang mở');
    assert.deepEqual(view.form, atSigning);
    await save({ action: 'sign', review: { decision: 'pass', rationale: 'Đối chiếu dữ liệu mô phỏng', action: '', nceRef: '' } });
    assert.deepEqual(view.signed.form, atSigning);
    assert.deepEqual(view.form, atSigning);
    assert.equal(view.signed.template, 'BM-TD-02 v2.1');
    const signedJson = db.prepare('SELECT signed_json FROM method_studies WHERE id=?').get(id).signed_json;
    configure(later);
    assert.deepEqual(api.get(id).form, atSigning);
    assert.equal(db.prepare('SELECT signed_json FROM method_studies WHERE id=?').get(id).signed_json, signedJson);
    assert.deepEqual(must(await api.save({ action: 'create', testId: 'form-na' }, actor)).form, later);
    const restored = openDatabase(':memory:');
    try {
      replaceAllTables(restored, { kind: 'json', data: dumpAllTables(db) });
      assert.deepEqual(createMethodHandlers(restored).get(id).form, atSigning);
      assert.deepEqual(createMethodHandlers(restored).get(id).signed, view.signed);
    } finally { restored.close(); }
    // Thông tin biểu mẫu nằm trong dấu vân tay, không thể sửa sau ký mà không bị phát hiện.
    const tampered = JSON.parse(signedJson);
    tampered.form.effectiveDate = '2026-12-01';
    db.prepare('UPDATE method_studies SET signed_json=? WHERE id=?').run(JSON.stringify(tampered), id);
    assert.throws(() => api.get(id), /Dấu vân tay/);
    // Mô phỏng đúng cấu trúc bản ký trước khi có trường form, không đưa cấu hình hiện hành vào bản cũ.
    const legacyContent = JSON.parse(signedJson);
    delete legacyContent.form;
    delete legacyContent.fingerprint;
    legacyContent.template = 'QC-EP15 v1.0';
    const legacy = { ...legacyContent, fingerprint: createHash('sha256').update(JSON.stringify(legacyContent)).digest('hex') };
    const legacyJson = JSON.stringify(legacy);
    db.prepare('UPDATE method_studies SET signed_json=? WHERE id=?').run(legacyJson, id);
    const old = api.get(id);
    assert.deepEqual(old.form, { formCode: 'QC-EP15', version: '1.0', effectiveDate: '' });
    assert.deepEqual(old.signed, legacy);
    assert.equal(db.prepare('SELECT signed_json FROM method_studies WHERE id=?').get(id).signed_json, legacyJson);
    configure({ formCode: 'BM-TD-MOI', version: '4', effectiveDate: '2026-12-01' });
    assert.deepEqual(api.get(id).form, old.form);
    assert.equal(api.get(id).signed.fingerprint, legacy.fingerprint);
  } finally { db.close(); }
});

async function xlsx(rows) {
  const workbook = new Workbook();
  const sheet = workbook.addWorksheet(EP15_SHEET);
  sheet.addRow(EP15_HEADERS);
  sheet.addRows(rows);
  return Buffer.from(await workbook.xlsx.writeBuffer()).toString('base64');
}

test('nâng cấp EP15 từ bản xem trước schema 18 giữ hồ sơ và cho phép ghi tiếp lịch sử', async () => {
  const db = openDatabase(':memory:');
  try {
    db.exec(`INSERT INTO instruments(id,name) VALUES ('na-migration','Máy Natri thử');
      INSERT INTO tests(id,name,instrument_id,unit) VALUES ('na-migration','Natri','na-migration','mmol/L');`);
    const actor = { userId: 'ktv-migration', username: 'ktv', name: 'KTV thử', clientId: 't', role: 'technician' };
    const api = createMethodHandlers(db);
    const draft = must(await api.save({ action: 'create', testId: 'na-migration' }, actor));
    db.exec(`ALTER TABLE method_study_events DROP COLUMN actor_id;
      UPDATE app_meta SET value='18' WHERE key='schemaVersion';`);

    applySchema(db);
    applySchema(db);

    const id = draft.study.id;
    assert.equal(readSchemaVersion(db), SCHEMA_VERSION);
    assert.deepEqual(api.get(id), draft);
    const saved = must(await api.save({ action: 'save-plan', id, rowVersion: draft.study.row_version, plan: sodiumPlan }, actor));
    assert.equal(saved.events.length, 2);
    assert.deepEqual(
      db.prepare('SELECT actor_id FROM method_study_events WHERE study_id=? ORDER BY seq').all(id).map((event) => event.actor_id),
      ['', actor.userId],
    );
  } finally {
    db.close();
  }
});

test('EP15 Natri: ANOVA, UVL theo hai mức và khoảng xác minh theo bộ số độc lập', () => {
  // Phân vị và khoảng xác minh đối chiếu độc lập bằng SciPy cho thiết kế này.
  near(ep15ChiSquare(0.975, 20), 34.16960690283833);
  near(ep15Student(0.9875, 4), 3.4954059325164417);
  near(ep15Student(0.9875, Infinity), 2.241402727604947);
  const result = calculateEp15(parseEp15Plan(sodiumPlan, true), sodiumRuns, true);
  assert.equal(result.decision, 'pass');
  const [first, second] = result.levels;
  near(first.mean, 140);
  near(first.msWithin, .625);
  near(first.betweenVariance, 2.375);
  near(first.sdRepeat, Math.sqrt(.625));
  near(first.sdLab, Math.sqrt(3));
  near(first.repeat.uvl, .9149619495473782);
  near(first.lab.df, 5.814125758764944);
  near(first.lab.uvl, 2.340336779879308);
  assert.equal(first.repeat.decision, 'uvl');
  assert.equal(first.lab.decision, 'uvl');
  near(first.bias, .5);
  near(first.biasPercent, 100 * .5 / 139.5);
  near(first.biasInterval.halfWidth, 2.39076012596066);
  near(first.biasInterval.df, 4.6656);
  near(first.biasInterval.seMean, Math.sqrt(.5));
  near(second.repeat.observed, 100 * first.sdRepeat / 152);
  near(second.biasInterval.seTarget, .2);
  near(second.biasInterval.halfWidth, first.biasInterval.halfWidth);
  near(second.biasLimit, 151.4 * .02);
});

test('EP15 tách vượt UVL, Bias ý nghĩa thống kê, thiếu độ nhạy, ngoại lai và QC không đạt', () => {
  const plan = structuredClone(sodiumPlan);
  plan.levels[0].target = '137';
  plan.levels[0].biasLimit = '4';
  let result = calculateEp15(plan, sodiumRuns, true);
  assert.equal(result.levels[0].biasInterval.detected, true);
  assert.equal(result.decision, 'inconclusive');
  plan.statisticalException = true;
  assert.equal(calculateEp15(plan, sodiumRuns, true).needsRationale, true);
  assert.equal(calculateEp15(plan, sodiumRuns, true).decision, 'pass');
  plan.levels[0].biasLimit = '2';
  assert.equal(calculateEp15(plan, sodiumRuns, true).decision, 'fail');
  plan.levels[0].target = '140';
  result = calculateEp15(plan, sodiumRuns, true);
  // Khoảng xác minh rộng hơn giới hạn chỉ cảnh báo; EP15-A3 vẫn xác minh được độ chệch.
  assert.equal(result.levels[0].biasInterval.sensitive, false);
  assert.equal(result.levels[0].biasInterval.detected, false);
  assert.equal(result.decision, 'pass');
  plan.levels[0].repeatClaim = '0.2';
  assert.equal(calculateEp15(plan, sodiumRuns, true).levels[0].repeat.decision, 'fail');
  plan.levels[0].uncertaintyKind = 'unsupported';
  assert.equal(calculateEp15(plan, sodiumRuns, true).levels[0].biasInterval, null);
  const runs = structuredClone(sodiumRuns);
  runs[0].values[0][0] = '250';
  assert.deepEqual(calculateEp15(sodiumPlan, runs, true).levels[0].flaggedRuns, [1]);
  assert.equal(calculateEp15(sodiumPlan, runs, true).decision, 'inconclusive');
  runs[0].qc = 'fail';
  assert.equal(calculateEp15(sodiumPlan, runs, true).validRuns, 4);
  assert.deepEqual(calculateEp15(sodiumPlan, runs, true).levels, []);
  const flatBetween = sodiumRuns.map((run) => ({ ...run, values: structuredClone(sodiumRuns[0].values) }));
  assert.equal(calculateEp15(sodiumPlan, flatBetween, true).levels[0].truncatedBetween, true);
  runs[1].date = runs[0].date;
  assert.throws(() => parseEp15Runs(runs, 2), /trùng/);
  const flat = sodiumRuns.map((run) => ({ ...run, values: [['140', '140', '140', '140', '140'], run.values[1]] }));
  assert.equal(calculateEp15(sodiumPlan, flat, true).decision, 'inconclusive');
});

test('EP15 1.1: nhóm đồng đẳng, ba mức, số âm, CV và phiên trước ngày chốt', () => {
  // Đối chiếu bằng tích phân Simpson độc lập (thư viện chuẩn Python), khớp SciPy ở các ca cũ.
  const peer = structuredClone(sodiumPlan);
  Object.assign(peer.levels[0], { uncertaintyKind: 'peer', uncertainty: '0,6', peerCount: '9' });
  const parsedPeer = parseEp15Plan(peer, true);
  assert.equal(parsedPeer.levels[0].peerCount, '9');
  let level = calculateEp15(parsedPeer, sodiumRuns, true).levels[0];
  near(level.biasInterval.seTarget, .2);
  near(level.biasInterval.df, 4.650717703349282);
  near(level.biasInterval.halfWidth, 2.3939991650621995);
  assert.throws(() => parseEp15Plan({ ...peer, levels: [{ ...peer.levels[0], peerCount: '1' }, peer.levels[1]] }, true), /số phòng/);

  const three = structuredClone(sodiumPlan);
  three.levels.push({ ...structuredClone(sodiumPlan.levels[0]), sampleCode: 'NA-3', lot: 'LOT-NA-3', target: '161' });
  const threeRuns = sodiumRuns.map((run, index) => ({
    ...run, values: [...run.values, [-1, -0.5, 0, 0.5, 1].map((offset) => String(160 + index + offset))],
  }));
  const result = calculateEp15(parseEp15Plan(three, true), threeRuns, true);
  assert.equal(result.levels.length, 3);
  level = result.levels[2];
  near(level.repeat.uvl, .9352596031164481);
  near(level.biasInterval.halfWidth, 2.6815176172299715);
  assert.equal(result.decision, 'pass');
  assert.throws(() => parseEp15Plan({ ...three, levels: [...three.levels, three.levels[0]] }, true), /2 hoặc 3 mức/);
  assert.throws(() => parseEp15Runs(sodiumRuns, 3), /3 mức/);
  assert.equal(blankEp15Runs(3)[0].values.length, 3);

  // Kiềm dư (BE) có giá trị âm và giá trị ấn định gần 0, dùng SD và Bias tuyệt đối.
  const be = structuredClone(sodiumPlan);
  be.levels = [
    { ...be.levels[0], sampleCode: 'BE-1', target: '−2,2', claimKind: 'sd', biasKind: 'absolute', biasLimit: '1,5' },
    { ...be.levels[0], sampleCode: 'BE-2', target: '3,1', claimKind: 'sd', biasKind: 'absolute', biasLimit: '1,5' },
  ];
  const beRuns = sodiumRuns.map((run, index) => ({
    ...run, values: [-4 + index, 1 + index].map((center) => [-1, -0.5, 0, 0.5, 1].map((offset) => String(center + offset).replace('.', ','))),
  }));
  assert.deepEqual(parseEp15Runs(beRuns, 2), beRuns);
  const beResult = calculateEp15(parseEp15Plan(be, true), beRuns, true);
  near(beResult.levels[0].mean, -2);
  near(beResult.levels[0].bias, .2);
  near(beResult.levels[0].biasPercent, 100 * .2 / -2.2);
  assert.equal(beResult.levels[0].cvRepeat, null);
  assert.equal(beResult.levels[0].biasInterval.sensitive, false);
  assert.equal(beResult.decision, 'pass');
  be.levels[0].claimKind = 'cv';
  assert.throws(() => parseEp15Plan(be, true), /CV và Bias theo phần trăm/);
  be.levels[0] = { ...be.levels[0], claimKind: 'sd', target: '0' };
  assert.equal(calculateEp15(parseEp15Plan(be, true), beRuns, true).levels[0].biasPercent, null);

  const early = calculateEp15(sodiumPlan, sodiumRuns, true, '2025-06-03');
  assert.deepEqual(early.notices, ['Phiên 1, 2 chạy trước ngày chốt kế hoạch 03/06/2025.']);
  assert.equal(early.decision, 'pass');
  assert.deepEqual(calculateEp15(sodiumPlan, sodiumRuns, true, '2025-06-01').notices, []);
});

test('Excel EP15 chỉ đọc đúng mẫu, vật liệu, đơn vị và số đo tĩnh', async () => {
  assert.deepEqual(await parseEp15Workbook(await xlsx(sodiumWorkbookRows()), sodiumPlan, 'mmol/L'), sodiumRuns);
  const rows = sodiumWorkbookRows();
  const first = rows[0];
  const wrongUnit = rows.map((row, index) => index ? row : [...row.slice(0, 6), 'mol/L', ...row.slice(7)]);
  await assert.rejects(parseEp15Workbook(await xlsx(wrongUnit), sodiumPlan, 'mmol/L'), /Dòng 2.*Đơn vị/);
  const formula = rows.map((row, index) => index ? row : [...row.slice(0, 5), { formula: '1+1', result: 2 }, ...row.slice(6)]);
  await assert.rejects(parseEp15Workbook(await xlsx(formula), sodiumPlan, 'mmol/L'), /Dòng 2.*giá trị tĩnh/);
  await assert.rejects(parseEp15Workbook(await xlsx([...rows, first]), sodiumPlan, 'mmol/L'), /Dòng 52.*Trùng/);
  await assert.rejects(parseEp15Workbook('aGVsbG8=', sodiumPlan, 'mmol/L'), /XLSX/);
});

test('EP15 chọn xét nghiệm tham chiếu và máy riêng, kể cả khi chưa cấu hình nội kiểm', async () => {
  const db = openDatabase(':memory:');
  try {
    db.exec(`INSERT INTO instruments(id,name,active) VALUES ('ready','Máy A',1), ('another','Máy B',1), ('inactive','Máy ngừng',0);
      INSERT INTO tests(id,name,instrument_id,unit,tea_ref_key,method,reagent) VALUES
        ('na','Tên Natri nội bộ','another','mmol/L','qclab-sodium','ISE','Thuốc thử A');
      INSERT INTO tea_refs(id,analyte_id,name,abbreviation,unit,section) VALUES
        ('tea-local','custom-assay','Xét nghiệm bổ sung','XNBS','U/L','Hoá sinh');`);
    const api = createMethodHandlers(db);
    const actor = { userId: 'operator', username: 'operator', name: 'KTV', clientId: 't', role: 'technician' };
    const { assays, instruments } = api.list();
    assert.deepEqual(instruments.map((machine) => machine.id), ['ready', 'another']);
    assert.equal(assays.find((assay) => assay.tea_ref_key === 'custom-assay')?.name, 'Xét nghiệm bổ sung (XNBS)');
    const create = (teaRefKey, instrumentId, unit) => api.save({ action: 'create', teaRefKey, instrumentId, unit }, actor);
    assert.equal((await create('unknown', 'ready')).error.code, 'invalid');
    assert.equal((await create('qclab-sodium', 'inactive')).error.code, 'invalid');
    assert.equal((await create('qclab-sodium', 'ready', 42)).error.code, 'invalid');
    const newStudy = must(await create('qclab-sodium', 'ready'));
    assert.equal(newStudy.study.test_name, 'Sodium (Na)');
    assert.equal(newStudy.study.instrument_name, 'Máy A');
    assert.equal(newStudy.study.unit, 'mmol/L');
    assert.equal(newStudy.study.test_id, '');
    assert.equal(newStudy.plan.principle, '');
    const linked = must(await create('qclab-sodium', 'another'));
    assert.equal(linked.study.test_id, 'na');
    assert.equal(linked.plan.principle, 'ISE');
    assert.equal(linked.plan.reagent, 'Thuốc thử A');
    assert.equal(must(await create('custom-assay', 'ready', 'IU/L')).study.unit, 'IU/L');
    assert.equal(must(await create('qclab-blood-gas-ph', 'ready')).study.unit, '');
    assert.equal(db.prepare('SELECT COUNT(*) AS count FROM tests').get().count, 1);
  } finally { db.close(); }
});

test('EP15 lưu đúng bản ký, dữ liệu gốc, lý do sửa, quyền duyệt và lần nhập lặp', async () => {
  const db = openDatabase(':memory:');
  try {
    db.exec(`INSERT INTO instruments(id,name) VALUES ('na-analyzer','Máy Natri mô phỏng');
      INSERT INTO tests(id,name,instrument_id,unit) VALUES
        ('na','Sodium (Na)','na-analyzer','mmol/L'), ('k','Potassium (K)','na-analyzer','mmol/L'), ('ph','pH','na-analyzer','');
      INSERT INTO users(id,username,name,role,capabilities_json) VALUES
        ('operator','operator','KTV','technician','[]'), ('approver','approver','Người duyệt','technician','["method.approve"]'),
        ('reader','reader','Người đọc','viewer','[]');
      UPDATE lab SET name='Đơn vị tại thời điểm ký' WHERE id=1;`);
    const tech = { userId: 'operator', username: 'operator', name: 'KTV', clientId: 't', role: 'technician' };
    const reviewer = { ...tech, username: 'approver', userId: 'approver', name: 'Người duyệt' };
    const viewer = { ...tech, username: 'reader', userId: 'reader', role: 'viewer' };
    const api = createMethodHandlers(db);
    const empty = dumpAllTables(db);
    assert.deepEqual(api.list().candidates.map((item) => item.id), ['k', 'na', 'ph']);
    assert.deepEqual(api.list().policy, { approvePlan: false, independentSigner: false });
    assert.equal((await api.save({ action: 'create', testId: 'missing' }, tech)).error.code, 'invalid');
    assert.equal(must(await api.save({ action: 'create', testId: 'ph' }, tech)).study.unit, '');
    assert.equal((await api.save({ action: 'create', testId: 'na' }, viewer)).error.code, 'forbidden');
    let view = must(await api.save({ action: 'create', testId: 'na' }, tech));
    const id = view.study.id;
    const call = (action, payload = {}, actor = tech) => api.save({ id, rowVersion: view.study.row_version, action, ...payload }, actor);
    const pdf = Buffer.from('%PDF-1.7\n%%EOF\n').toString('base64');
    view = must(await call('attach', { name: 'chung-chi.pdf', content: pdf, reason: 'Chứng chỉ mô phỏng v1' }));
    const certificate = view.events.at(-1);
    assert.equal(must(api.getEvidence({ id, eventId: certificate.id })).content, pdf);
    assert.equal(must(await call('attach', { name: 'chung-chi.pdf', content: pdf, reason: 'Chứng chỉ mô phỏng v1' })).study.row_version, 2);
    assert.equal((await call('freeze', { plan: view.plan })).error.code, 'invalid');
    // Quy định SOP đặt ở cấp phòng; nội dung kế hoạch do người lập gửi không tắt được.
    const rules = { approvePlan: true, independentSigner: true };
    assert.equal((await api.savePolicy({ policy: rules }, tech)).error.code, 'forbidden');
    assert.deepEqual(must(await api.savePolicy({ policy: rules }, reviewer)), rules);
    assert.deepEqual(api.list().policy, rules);
    const unlockedPlan = { ...sodiumPlan, approvePlan: false, independentReviewer: false };
    assert.equal((await call('freeze', { plan: unlockedPlan })).error.code, 'forbidden');
    view = must(await call('freeze', { plan: unlockedPlan }, reviewer));
    assert.equal(view.study.status, 'collecting');
    assert.equal(view.plan.approvePlan, true);
    assert.equal(view.plan.independentReviewer, true);
    assert.equal((await call('save-plan', { plan: sodiumPlan })).error.code, 'state');
    assert.equal((await call('save-runs', { rowVersion: 1, runs: sodiumRuns })).error.code, 'stale');
    const content = await xlsx(sodiumWorkbookRows());
    assert.equal(must(await api.preview({ id, content }, tech)).added, 5);
    view = must(await call('import', { name: 'na.xlsx', content }));
    assert.equal(view.study.valid_runs, 5);
    const version = view.study.row_version;
    assert.equal(must(await call('import', { name: 'na.xlsx', content })).study.row_version, version);
    const event = view.events.find((entry) => entry.source?.name === 'na.xlsx');
    assert.equal(event.source.hash, createHash('sha256').update(Buffer.from(content, 'base64')).digest('hex'));
    assert.equal(must(api.getEvidence({ id, eventId: event.id })).content, content);
    // Số đo mô phỏng chạy năm 2025, trước ngày chốt kế hoạch hôm nay: bắt buộc giải trình.
    assert.equal(view.calculation.notices.length, 1);
    assert.equal((await call('submit', { runs: sodiumRuns })).error.code, 'reason');
    view = must(await call('submit', { runs: sodiumRuns, reason: 'Nhập lại số liệu mô phỏng đã chạy' }));
    const sign = { decision: 'pass', rationale: 'Đối chiếu hồ sơ chuẩn mô phỏng', action: '', nceRef: '' };
    assert.equal((await call('sign', { review: sign })).error.code, 'forbidden');
    db.prepare("UPDATE users SET capabilities_json='[\"method.approve\"]' WHERE id=?").run(tech.userId);
    assert.equal((await call('sign', { review: sign })).error.code, 'independence');
    view = must(await call('return', { reason: 'Rà lại ngày chạy' }, reviewer));
    const revised = structuredClone(sodiumRuns);
    revised[0].values[0][0] = '137.1';
    assert.equal((await call('save-runs', { runs: revised })).error.code, 'reason');
    view = must(await call('save-runs', { runs: revised, reason: 'Đối chiếu phiếu máy mô phỏng' }));
    assert.deepEqual(view.events.at(-1).previous_runs, sodiumRuns);
    view = must(await call('submit', { runs: revised, reason: 'Nhập lại số liệu mô phỏng đã chạy' }));
    view = must(await call('sign', { review: sign }, reviewer));
    assert.equal(view.study.status, 'signed');
    assert.equal(view.signed.signer, 'Người duyệt');
    assert.equal(view.signed.identity.name, 'Đơn vị tại thời điểm ký');
    assert.equal(view.signed.fingerprint.length, 64);
    const signed = view.signed;
    db.exec('UPDATE lab SET name=\'Tên mới\' WHERE id=1');
    view = must(await call('release', { effectiveDate: '2025-06-15', evidence: 'SOP và hồ sơ mô phỏng' }, reviewer));
    assert.deepEqual(view.signed, signed);
    assert.equal(view.release.by, reviewer.name);
    const next = must(await call('revise', { reason: 'Đổi lô thuốc thử' }));
    assert.equal(next.study.revision, 2);
    assert.equal(next.study.previous_id, id);
    assert.deepEqual(next.runs, blankEp15Runs());
    assert.equal((await call('revise', { reason: 'Phiên bản không còn mới nhất' })).error.code, 'state');
    assert.deepEqual(api.get(id).signed, signed);
    assert.ok(recordsLostByRestore(db, { kind: 'json', data: empty }).some((loss) => loss.table === 'method_studies'));
    const restored = openDatabase(':memory:');
    try {
      replaceAllTables(restored, { kind: 'json', data: dumpAllTables(db) });
      const afterRestore = createMethodHandlers(restored);
      assert.deepEqual(afterRestore.get(id).signed, signed);
      assert.equal(must(afterRestore.getEvidence({ id, eventId: event.id })).content, content);
    } finally {
      restored.close();
    }
    assert.equal(db.prepare('SELECT COUNT(*) AS count FROM qc_points').get().count, 0);
  } finally {
    db.close();
  }
});
