// Ghi tệp SQLite có thể mở lại bằng chức năng phục hồi của QC Lab.
import { protectionOf, transformBackup, withBackupContent } from './data-protection';
import { randomUUID } from 'node:crypto';
import { existsSync, renameSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { BACKUP_FILE_FORMAT, BACKUP_FILE_FORMAT_VERSION } from '../domain/backup';
import { openExistingDatabase } from './open-database';
import { readSchemaVersion, SCHEMA_VERSION } from './schema';
import type { Db } from './sqlite-like';

/** VACUUM INTO chụp cả dữ liệu đã lưu trong WAL mà không dựng gói trong RAM.
 * Ghi đủ mô tả vào bản chụp và đóng kết nối trước khi đổi sang tên đích.
 * Gọi ngoài transaction của CSDL nguồn. */
export function writeSqliteBackup(db: Db, filePath: string, beforeUpgrade = false): void {
  const key = protectionOf(db);
  const partial = `${filePath}.partial-${randomUUID()}`;
  const wrapped = partial + '.sealed';
  try {
    db.prepare('VACUUM INTO ?').run(partial);
    const copy = openExistingDatabase(partial, { readOnly: false, key });
    try {
      // Giữ phiên bản thực của dữ liệu, kể cả bản chụp ngay trước nâng cấp.
      const version = sourceVersion(copy);
      copy.exec('CREATE TABLE backup_info (key TEXT PRIMARY KEY, value TEXT NOT NULL)');
      const insert = copy.prepare('INSERT INTO backup_info(key,value) VALUES(?,?)');
      insert.run('format', BACKUP_FILE_FORMAT);
      insert.run('formatVersion', String(BACKUP_FILE_FORMAT_VERSION));
      insert.run('schemaVersion', String(version));
      insert.run('createdAt', new Date().toISOString());
      if (beforeUpgrade || key) {
        const checks = copy.prepare('PRAGMA integrity_check').all() as { integrity_check: string }[];
        if (checks.length !== 1 || checks[0].integrity_check !== 'ok' || version !== sourceVersion(db)) {
          throw new Error('Bản sao không khớp phiên bản hoặc không đạt kiểm tra toàn vẹn.');
        }
      }
    } finally {
      copy.close();
    }
    if (key) {
      transformBackup(partial, wrapped, key, false);
      withBackupContent(wrapped, dirname(filePath), key, (_, verified) => {
        if (!verified) throw new Error('Không xác thực được bản sao.');
      });
      renameSync(wrapped, filePath);
    } else renameSync(partial, filePath);
  } finally {
    for (const file of [partial, wrapped]) {
      try { rmSync(file, { force: true }); } catch { /* Giữ lỗi ghi gốc. */ }
    }
  }
}

function sourceVersion(db: Db): number {
  return db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='app_meta'").get() ? readSchemaVersion(db) : 0;
}

/** Chạy trước khi mở kết nối ghi, kể cả lần đầu khởi động sau khi cài tay. */
export function snapshotBeforeUpgrade(filePath: string, key?: Buffer): string | null {
  if (!existsSync(filePath)) return null;
  const source = openExistingDatabase(filePath, { readOnly: true, key });
  try {
    if (!source.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' LIMIT 1").get()) return null;
    const version = sourceVersion(source);
    if (version > SCHEMA_VERSION) throw new Error('Tệp dữ liệu yêu cầu phiên bản QC Lab mới hơn.');
    if (version === SCHEMA_VERSION) return null;
    const output = join(dirname(filePath), `before-migration-v${version}-${Date.now()}-${randomUUID()}.sqlite`);
    writeSqliteBackup(source, output, true);
    return output;
  } catch (error) {
    throw new Error('Đã dừng trước khi nâng cấp dữ liệu. ' + (error instanceof Error ? error.message : 'Không tạo được bản sao an toàn.'));
  } finally {
    source.close();
  }
}

export function writeSafetySnapshot(db: Db, userDataDir: string, filePrefix: string): string {
  const filePath = join(userDataDir, `${filePrefix}-${Date.now()}-${randomUUID()}.sqlite`);
  writeSqliteBackup(db, filePath);
  return filePath;
}
