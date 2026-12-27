// Sao lưu sau khi các trạm đã ghi xong, chỉ phục hồi vào hồ sơ Electron tạm thứ hai.
import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { existsSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { bootstrapAndLogin, launchApp, login } from '../../../app/e2e/helpers.mjs';

// Bản sao giữ nguyên các khoá này. Khi phục hồi, chúng thuộc về máy đích.
const localKeys = new Set([
  'firebaseConfig', 'firebaseEmail', 'firebaseLabCode', 'firebaseLastStatus', 'firebaseConflictPending',
  'firebasePendingRevision', 'firebasePendingMerge', 'lastBackupAt', 'lastBackupBytes', 'lisGatewaySettings',
  'lisGatewayOwner', 'softwareLicense',
]);
const checked = (result, operation) => {
  assert.ok(result?.ok && result.data, operation + ' · ' + result.error?.code);
  return result.data;
};

// Đọc theo khoá chính để không phụ thuộc số thứ tự vật lý sau VACUUM INTO.
// Chỉ giữ dấu vân tay trong bộ nhớ, không in nội dung tài khoản hay nhật ký.
function snapshot(file, stage, auditLimit = Infinity) {
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    db.exec('BEGIN');
    const integrity = db.prepare('PRAGMA integrity_check').all().map(r => r.integrity_check);
    assert.ok(integrity.length === 1 && integrity[0] === 'ok', stage + ' · integrity_check');
    const fk = db.prepare('PRAGMA foreign_key_check').all().length;
    assert.equal(fk, 0, stage + ' · foreign_key_check');
    const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name <> 'backup_info' ORDER BY name")
      .all().map(r => r.name);
    const counts = {}, hashes = {};
    const meta = createHash('sha256'), local = createHash('sha256');
    let rows = 0;
    for (const table of tables) {
      assert.match(table, /^[a-zA-Z0-9_]+$/);
      const quoted = '"' + table + '"';
      const columns = db.prepare('PRAGMA table_info(' + quoted + ')').all();
      const pk = columns.filter(c => c.pk).sort((a, b) => a.pk - b.pk);
      const order = table === 'activity' ? 'seq, id' : (pk.length ? pk : columns).map(c => c.cid + 1).join(',');
      const hash = createHash('sha256');
      let count = 0;
      for (const row of db.prepare('SELECT * FROM ' + quoted + ' ORDER BY ' + order).iterate()) {
        const data = JSON.stringify(row) + '\n';
        // Bản khôi phục nối nhật ký cục bộ vào cuối chuỗi nhật ký nguồn.
        if (table !== 'activity' || count < auditLimit) hash.update(data);
        if (table === 'app_meta') (localKeys.has(row.key) ? local : meta).update(data);
        count++;
      }
      counts[table] = count;
      rows += count;
      hashes[table] = hash.digest('hex');
    }
    db.exec('COMMIT');
    return { tables, rows, counts, hashes, meta: meta.digest('hex'), local: local.digest('hex'),
      sqlite: { integrity: integrity[0], fk } };
  } finally {
    db.close();
  }
}

function compare(original, current, destination) {
  assert.deepEqual(current.tables, original.tables);
  for (const table of original.tables) {
    if (destination && table === 'app_meta') {
      assert.ok(current.meta === original.meta, 'Sai cấu hình được phục hồi');
      assert.ok(current.local === destination.local, 'Sai cấu hình riêng của máy đích');
      continue;
    }
    const extra = destination && table === 'activity' ? destination.counts.activity + 1 : 0;
    assert.equal(current.counts[table], original.counts[table] + extra, 'Số dòng ' + table);
    assert.ok(current.hashes[table] === original.hashes[table], 'Nội dung ' + table);
  }
}

export async function saoLuu({ app, main, call, userDataDir, admin }) {
  const started = performance.now();
  const api = async (page, method, ...args) => checked(await call(page, method, ...args), method);
  const audit = async page => {
    const chain = await api(page, 'verifyActivityChainNow');
    assert.ok(chain.ok);
    assert.equal(chain.unhashed, 0);
    const history = await api(page, 'queryActivity', { page: 1, pageSize: 10 });
    assert.equal(history.total, chain.checked);
    return chain.checked;
  };
  const sourceDb = path.join(userDataDir, 'qclab.sqlite');
  const source = snapshot(sourceDb, 'Máy chủ');
  assert.equal(await audit(main), source.counts.activity);
  const locks = await call(main, 'listPeriodLocks');
  const file = path.join(userDataDir, 'sao-luu-thu-' + randomUUID() + '.sqlite');
  let target;
  try {
    // Giữ và trả lại hộp thoại của máy chủ vì hồ sơ này còn dùng cho kiểm thử khác.
    const oldDialog = await app.evaluateHandle(({ dialog }) => dialog.showSaveDialog);
    let exported;
    try {
      await app.evaluate(({ dialog }, filePath) => {
        dialog.showSaveDialog = async () => ({ canceled: false, filePath });
      }, file);
      exported = await api(main, 'exportBackup');
    } finally {
      await app.evaluate(({ dialog }, original) => { dialog.showSaveDialog = original; }, oldDialog);
      await oldDialog.dispose();
    }
    assert.ok(exported.path === file);
    assert.equal(exported.points, source.counts.qc_points);
    const backup = snapshot(file, 'Tệp sao lưu');
    compare(source, backup);
    // Sự kiện xuất tệp được ghi sau thời điểm chụp dữ liệu.
    const sourceAfter = await audit(main);
    assert.equal(sourceAfter, source.counts.activity + 1);

    target = await launchApp();
    const { page, userDataDir: dir } = target;
    assert.notEqual(realpathSync(dir), realpathSync(userDataDir));
    page.setDefaultTimeout(60000);
    await bootstrapAndLogin(page, { username: 'thuhoiphuc', name: 'Quản trị máy phụ',
      password: randomBytes(19).toString('base64url') });
    const targetDb = path.join(dir, 'qclab.sqlite');
    const initial = snapshot(targetDb, 'Máy phụ trước phục hồi');
    await target.app.evaluate(({ dialog }, filePath) => {
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [filePath] });
    }, file);
    const summary = await api(page, 'chooseBackupFile');
    assert.equal(summary.legacy, false);
    assert.equal(summary.points, exported.points);
    assert.equal(summary.bytes, exported.bytes);
    assert.equal(summary.tables, backup.tables.length);
    assert.equal(summary.rows, backup.rows);
    const restored = await api(page, 'importBackup', { keepAccounts: false });
    assert.equal(restored.signedOut, true);
    assert.ok(existsSync(restored.preRestoreSnapshotPath));
    compare(initial, snapshot(restored.preRestoreSnapshotPath, 'Bản an toàn'), null);
    const result = snapshot(targetDb, 'Máy phụ sau phục hồi', source.counts.activity);
    compare(source, result, initial);
    await page.reload();
    await login(page, { ...admin });
    assert.equal((await call(page, 'currentUser')).id, admin.id);
    assert.deepEqual(await call(page, 'listPeriodLocks'), locks);
    const targetAfter = await audit(page);
    assert.equal(targetAfter, result.counts.activity + 1);
    const c = source.counts;
    const sum = prefix => source.tables.filter(t => t.startsWith(prefix)).reduce((n, t) => n + c[t], 0);
    return {
      bytes: exported.bytes, tables: summary.tables, rows: summary.rows, allTablesMatched: true,
      checked: { qc: c.qc_points, users: c.users, inventoryRows: sum('inventory_'), nce: c.nce_records,
        eqa: c.eqa_results, methodStudies: c.method_studies, reagentTests: c.reagent_tests,
        locks: c.period_locks, monthReviews: c.qc_month_reviews },
      sqlite: { source: source.sqlite, file: backup.sqlite, restored: result.sqlite },
      audit: { original: c.activity, afterExport: sourceAfter, local: initial.counts.activity,
        restored: result.counts.activity, afterLogin: targetAfter, chainValid: true },
      safetySnapshotMatched: true, adminLogin: true, browserErrors: target.errors.length,
      ms: Math.round(performance.now() - started),
    };
  } finally {
    if (target) {
      await target.app.close();
      const dir = realpathSync(target.userDataDir);
      if (path.dirname(dir) === realpathSync(tmpdir()) && /^qclab-e2e-[a-zA-Z0-9]+$/.test(path.basename(dir))
          && dir !== realpathSync(userDataDir)) {
        rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 250 });
      }
    }
    rmSync(file, { force: true });
  }
}
