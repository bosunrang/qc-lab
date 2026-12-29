// Chạy riêng sau khi build main. Chỉ làm việc trên hồ sơ tạm một năm.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { seedRealisticDataset } from './helpers/realistic-fixture.mjs';
const require = createRequire(import.meta.url);
const { openDatabase, openExistingDatabase } = require('../../app-dist/main/db/open-database.js');
const { stageProtection, prepareProfile } = require('../../app-dist/main/db/protected-profile.js');
const { createWestgardHandlers } = require('../../app-dist/main/ipc/westgard-handlers.js');
const { createSigmaHandlers } = require('../../app-dist/main/ipc/sigma-handlers.js');
const { createEntryHandlers } = require('../../app-dist/main/ipc/entry-handlers.js');

function observe(db) {
  const month = db.prepare("SELECT strftime('%Y-%m', date('now','localtime','start of month','-1 month')) AS p").get().p;
  const westgard = createWestgardHandlers(db);
  return JSON.parse(JSON.stringify({
    count: db.prepare('SELECT COUNT(*) AS n FROM qc_points').get().n,
    summary: westgard.listTestSummaries(),
    points: createEntryHandlers(db).queryPoints('test-0', 1),
    westgard: westgard.analyzeLevel('test-0', 1),
    sigma: createSigmaHandlers(db).listCohorts('test-0', month, [1, 2, 3]),
  }));
}

test('Một năm QC trước và sau chuyển đổi, máy trạm đọc trong khi ghi trên máy chính', { timeout: 300000 }, t => {
  const dir = mkdtempSync(join(tmpdir(), 'qc-encrypted-year-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const old = openDatabase(join(dir, 'qclab.sqlite'));
  let expected;
  try {
    seedRealisticDataset(old, { tests: 60, days: 365, runsPerDay: 2 });
    assert.equal(old.prepare('SELECT COUNT(DISTINCT date) AS n FROM qc_points').get().n, 365);
    expected = observe(old);
  } finally { old.close(); }
  const seal = { isEncryptionAvailable: () => true, encryptString: v => Buffer.from(v), decryptString: b => b.toString() };
  stageProtection(dir, randomBytes(32), seal);
  const start = performance.now();
  const { dbPath, key } = prepareProfile(dir, seal);
  t.diagnostic(expected.count + ' điểm, chuyển đổi và kiểm tra trong ' + Math.round(performance.now() - start) + ' ms');
  const db = openDatabase(dbPath, key);
  const readers = [];
  try {
    assert.deepEqual(observe(db), expected);
    for (let n = 0; n < 3; n++) {
      const reader = openExistingDatabase(dbPath, { key, readOnly: true });
      readers.push(reader);
      reader.exec('BEGIN');
      assert.equal(reader.prepare('SELECT COUNT(*) AS n FROM qc_points').get().n, expected.count);
    }
    const today = db.prepare("SELECT date('now','localtime') AS d").get().d;
    const result = createEntryHandlers(db).addPoint({ data: { testId: 'test-0', level: 1, date: today, runId: today + '-9', val: expected.summary[0].levels[0].mean } },
      { userId: 'perf', username: 'perf', name: 'Perf', role: 'admin', clientId: 'perf' });
    assert.ok(result.ok, JSON.stringify(result.error));
    for (const reader of readers) {
      assert.equal(reader.prepare('SELECT COUNT(*) AS n FROM qc_points').get().n, expected.count);
      reader.exec('COMMIT');
      assert.equal(reader.prepare('SELECT COUNT(*) AS n FROM qc_points').get().n, expected.count + 1);
    }
  } finally { for (const reader of readers) reader.close(); db.close(); }
});
