import test from 'node:test';
import assert from 'node:assert/strict';
import { openDatabase } from '../../app-dist/main/db/open-database.js';
import { createReagentHandlers } from '../../app-dist/main/ipc/reagent-handlers.js';

test('F07 · dựng lại cặp số trước sửa và đọc được cả hai lần đổi ngưỡng', t => {
  const db = openDatabase(':memory:');
  t.after(() => db.close());
  const actor = {userId:'a', username:'a', name:'Quản trị', role:'admin', clientId:'test'};
  const api = createReagentHandlers(db);
  const create = () => api.createComparison({data:{name:'Glucose', lotOld:'A', lotNew:'B', biasTarget:3}},actor).data;
  let row = create();
  const other = create();
  const ref = () => ({id:row.id, expectedVersion:row.edit_version});
  const first = [['1.10','2.2'],['3','4']];
  row = api.saveRows({...ref(),rows:first},actor).data;
  const stale = ref();
  const next = [['1.10','2.25']];
  row = api.saveRows({...ref(),rows:next},actor).data;
  assert.equal(api.saveRows({...stale,rows:first},actor).ok,false);
  assert.equal(api.saveRows({...ref(),rows:next},actor).ok,true);
  for (const biasTarget of [30,3]) row = api.saveMetadata({...ref(), data:{biasTarget}},actor).data;
  const logs = db.prepare("SELECT detail FROM activity WHERE type LIKE 'Sửa %so sánh hoá chất' ORDER BY seq").all();
  assert.equal(logs.length,4);
  for (const {detail} of logs) {
    assert.ok(detail.includes(row.id));
    assert.ok(!detail.includes(other.id));
  }
  assert.match(logs[1].detail,/Cặp 1.*2\.2.*2\.25/);
  assert.match(logs[1].detail,/Cặp 2.*3.*4.*null/);
  assert.match(logs[2].detail,/Bias.*3 → 30/);
  assert.match(logs[3].detail,/Bias.*30 → 3/);
  assert.ok(logs[1].detail.includes(stale.expectedVersion));
});
