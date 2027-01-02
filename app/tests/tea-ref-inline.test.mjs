import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { createRequire, stripTypeScriptTypes } from 'node:module';

const require = createRequire(import.meta.url);
const { openDatabase } = require('../../app-dist/main/db/open-database.js');
const { createConfigHandlers } = require('../../app-dist/main/ipc/config-handlers.js');
const { TEA_CATALOG } = require('../../app-dist/main/domain/tea-catalog.js');
const { resolveTea } = require('../../app-dist/main/domain/sigma-tea-core.js');
const { createSigmaHandlers } = require('../../app-dist/main/ipc/sigma-handlers.js');
const { addChangeListener } = require('../../app-dist/main/ipc/shared.js');
const actor = { userId: 'tea-admin', username: 'admin', name: 'Quản trị', role: 'admin', clientId: 'test' };
const albumin = TEA_CATALOG.find((item) => item.id === 'qclab-albumin');

test('TEa tham chiếu: lưu số mặc định hoặc cùng giá trị không tạo ghi đè, nhật ký hay thông báo', () => {
  const db = openDatabase(':memory:');
  const events = [];
  const stop = addChangeListener((event) => events.push(event));
  try {
    const api = createConfigHandlers(db);
    const auditCount = () => db.prepare('SELECT COUNT(*) AS n FROM activity').get().n;
    const before = auditCount();
    for (const field of ['clia', 'ricos']) {
      const result = api.setTeaRefValue({ analyteId: albumin.id, field, value: albumin[field].toFixed(4) }, actor);
      assert.equal(result.ok, true);
    }
    assert.equal(api.setTeaRefValue({ analyteId: 'qclab-sodium', field: 'clia', value: '' }, actor).ok, true);
    assert.deepEqual(api.listTeaRefs(), []);
    assert.equal(auditCount(), before);
    assert.deepEqual(events, []);
    const edited = albumin.ricos + 1;
    assert.equal(api.setTeaRefValue({ analyteId: albumin.id, field: 'ricos', value: edited }, actor).ok, true);
    const count = auditCount();
    events.length = 0;
    assert.equal(api.setTeaRefValue({ analyteId: albumin.id, field: 'ricos', value: edited.toFixed(4) }, actor).ok, true);
    assert.equal(auditCount(), count);
    assert.deepEqual(events, []);
    assert.equal(api.setTeaRefValue({ analyteId: albumin.id, field: 'ricos', value: albumin.ricos }, actor).ok, true);
    assert.deepEqual(api.listTeaRefs(), []);
  } finally { stop(); db.close(); }
});

test('TEa tham chiếu: trả một ô về mặc định giữ ghi đè ô còn lại và hồ sơ PXN', () => {
  const db = openDatabase(':memory:');
  try {
    db.prepare('INSERT INTO tea_refs(id,analyte_id,name,clia,ricos,lab,lab_source,sources_json) VALUES(?,?,?,?,?,?,?,?)')
      .run('lab-albumin', albumin.id, albumin.name, albumin.clia + 1, albumin.ricos + 1, 9, 'SOP PXN', '{"reason":"Hồ sơ cần giữ"}');
    const api = createConfigHandlers(db);
    assert.equal(api.setTeaRefValue({ analyteId: albumin.id, field: 'clia', value: albumin.clia }, actor).ok, true);
    const row = api.listTeaRefs()[0];
    assert.equal(row.clia, null);
    assert.equal(row.ricos, albumin.ricos + 1);
    assert.equal(row.lab, 9);
    assert.equal(row.lab_source, 'SOP PXN');
    assert.equal(row.sources_json, '{"reason":"Hồ sơ cần giữ"}');
  } finally { db.close(); }
});

/** Nạp hai tệp renderer dùng cho bảng TEa, thay import bằng bản main đã build. */
function teaTable() {
  const read = name => stripTypeScriptTypes(readFileSync(new URL(`../renderer/lib/${name}.ts`, import.meta.url), 'utf8'))
    .replace(/^import .*$/gm, '').replace(/^export \{.*$/gm, '').replace(/^export /gm, '');
  const scope = { ...require('../../app-dist/main/domain/tea-catalog.js'), ...require('../../app-dist/main/domain/sigma-tea-core.js') };
  return new Function(...Object.keys(scope), `${read('tea-reference-rows')}\n${read('sigma-tea')}\nreturn { teaTableRows, teaReferenceRows, catalogLabRef, testsUsingTeaRef, operationalTeaText };`)(...Object.values(scope));
}
const glucose = TEA_CATALOG.find((item) => item.id === 'qclab-glucose');
const assay = (over = {}) => ({ name: 'Glucose', tea_ref_key: 'qclab-glucose', unit: 'mmol/L', tea: 0, tea_source: '', operational_tea_source: 'ricos', ...over });

test('thêm chất TEa: chặn trùng tên, viết tắt, tên khác của danh mục và báo số sai', () => {
  const db = openDatabase(':memory:');
  try {
    const api = createConfigHandlers(db);
    const add = input => api.addTeaAnalyte(input, actor);
    const alias = TEA_CATALOG.find(item => item.aliases?.length);
    for (const name of ['Glucose', ' glucose ', 'GLUCÔSE', glucose.abbr.toLowerCase(), `${glucose.name} (${glucose.abbr})`]) {
      const result = add({ name, ricos: '20' });
      assert.equal(result.error?.code, 'duplicate', name);
      assert.ok(result.error.message.includes(`${glucose.name} (${glucose.abbr})`), result.error.message);
    }
    if (alias) assert.equal(add({ name: alias.aliases[0] }).error?.code, 'duplicate', alias.aliases[0]);
    for (const [input, code] of [[{ clia: '-5' }, 'invalid-clia'], [{ ricos: 'abc' }, 'invalid-ricos'], [{ cliaAbsolute: '0' }, 'invalid-clia-absolute']]) {
      assert.equal(add({ name: 'Chất riêng', ...input }).error?.code, code);
    }
    assert.deepEqual(api.listTeaRefs(), []);
    assert.equal(add({ name: 'Đường huyết mao mạch', abbreviation: 'DHMM', ricos: '6.5' }).ok, true);
    const again = add({ name: 'duong huyet mao mach' });
    assert.equal(again.error?.code, 'duplicate');
    assert.match(again.error.message, /Đường huyết mao mạch/);
  } finally { db.close(); }
});

test('dòng TEa trùng tên đã lỡ tạo: app dùng đúng số bảng đang hiện, dòng thừa xoá được', () => {
  const table = teaTable();
  const row = (over) => ({ id: 'dup', analyte_id: 'glucose', name: 'Glucose', lab: null, lab_source: '', clia: null, ricos: null, lab_level_defaults: [], ...over });
  for (const dup of [row({ ricos: 20 }), row({ analyte_id: 'glu', name: glucose.abbr, ricos: 20 })]) {
    assert.ok(table.teaTableRows([dup]).some(item => item.id === 'dup'), 'dòng trùng phải hiện để xoá được');
    assert.equal(resolveTea(assay(), [dup], TEA_CATALOG, 'ricos').value, glucose.ricos);
    assert.equal(resolveTea(assay({ tea_ref_key: '' }), [dup], TEA_CATALOG, 'ricos').value, glucose.ricos);
    // Xét nghiệm đã liên kết đúng dòng tự thêm thì dùng số của dòng đó.
    assert.equal(resolveTea(assay({ tea_ref_key: dup.analyte_id }), [dup], TEA_CATALOG, 'ricos').value, 20);
    const edited = { ...row({ id: 'own', analyte_id: glucose.id, ricos: 7 }) };
    for (const refs of [[dup, edited], [edited, dup]]) assert.equal(resolveTea(assay(), refs, TEA_CATALOG, 'ricos').value, 7);
  }
  const lab = row({ lab: 9, lab_source: 'SOP' }), own = row({ id: 'own', analyte_id: glucose.id, lab: 5, lab_source: 'SOP' });
  for (const refs of [[lab], [lab, own], [own, lab]]) {
    assert.equal(table.catalogLabRef(glucose, refs).lab, resolveTea(assay(), refs, TEA_CATALOG, 'lab').value, 'bảng và phép tính đọc cùng hồ sơ');
  }
  assert.equal(table.catalogLabRef(glucose, [lab, own]).id, 'own');
  assert.equal(table.teaReferenceRows([lab]).some(item => item.id === 'dup'), false, 'danh sách chọn hoá chất không lặp tên');
});

test('xoá chất TEa tự thêm: nêu đúng xét nghiệm đổi TEa', () => {
  const { testsUsingTeaRef } = teaTable();
  const custom = { id: 'c', analyte_id: 'chat-rieng', name: 'Chất riêng', lab: 8, lab_source: 'SOP', clia: null, ricos: 12 };
  const tests = [assay({ name: 'Chất riêng', tea_ref_key: 'chat-rieng', operational_tea_source: '' }),
    assay({ name: 'Theo Ricos', tea_ref_key: 'chat-rieng' }), assay()];
  assert.deepEqual(testsUsingTeaRef(tests, [custom], 'c'), ['Chất riêng', 'Theo Ricos']);
});

test('form xét nghiệm không ghi đè nguồn TEa vừa đổi ở Six Sigma', () => {
  const db = openDatabase(':memory:');
  try {
    const config = createConfigHandlers(db), sigma = createSigmaHandlers(db);
    const instrumentId = config.saveInstrument({ data: { name: 'Máy A' } }, actor).data.id;
    const data = { name: 'Glucose', instrumentId, unit: 'mmol/L', teaRefKey: 'qclab-glucose', operationalTeaSource: 'clia' };
    const { id } = config.saveTest({ data }, actor).data;
    const opened = config.listTests()[0].tea_version;
    assert.equal(sigma.saveTeaConfig({ testId: id, source: 'ricos', expectedVersion: opened }, actor).ok, true);
    const source = () => config.listTests()[0].operational_tea_source || config.listTests()[0].tea_source;
    const stale = config.saveTest({ id, data: { ...data, reagent: 'R2', expectedTeaVersion: opened } }, actor);
    assert.equal(stale.error?.code, 'stale');
    assert.equal(source(), 'ricos');
    assert.equal(config.listTests()[0].reagent, '');
    assert.equal(config.saveTest({ id, data: { ...data, operationalTeaSource: 'ricos', reagent: 'R2', expectedTeaVersion: config.listTests()[0].tea_version } }, actor).ok, true);
    assert.equal(source(), 'ricos');
  } finally { db.close(); }
});
