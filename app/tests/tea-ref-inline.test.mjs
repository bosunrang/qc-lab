import assert from 'node:assert/strict';
import test from 'node:test';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { openDatabase } = require('../../app-dist/main/db/open-database.js');
const { createConfigHandlers } = require('../../app-dist/main/ipc/config-handlers.js');
const { TEA_CATALOG } = require('../../app-dist/main/domain/tea-catalog.js');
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
