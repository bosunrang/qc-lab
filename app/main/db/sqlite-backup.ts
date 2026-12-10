// Ghi tệp SQLite có thể mở lại bằng chức năng phục hồi của QC Lab.
import { randomUUID } from 'node:crypto';
import { renameSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { BACKUP_FILE_FORMAT, BACKUP_FILE_FORMAT_VERSION } from '../domain/backup';
import { openExistingDatabase } from './open-database';
import { SCHEMA_VERSION } from './schema';
import type { Db } from './sqlite-like';

/** VACUUM INTO chụp cả dữ liệu đã lưu trong WAL mà không dựng gói trong RAM.
 * Ghi đủ mô tả vào bản chụp và đóng kết nối trước khi đổi sang tên đích.
 * Gọi ngoài transaction của CSDL nguồn. */
export function writeSqliteBackup(db: Db, filePath: string): void {
  const partial = `${filePath}.partial-${randomUUID()}`;
  try {
    db.prepare('VACUUM INTO ?').run(partial);
    const copy = openExistingDatabase(partial, { readOnly: false });
    try {
      copy.exec('CREATE TABLE backup_info (key TEXT PRIMARY KEY, value TEXT NOT NULL)');
      const insert = copy.prepare('INSERT INTO backup_info(key,value) VALUES(?,?)');
      insert.run('format', BACKUP_FILE_FORMAT);
      insert.run('formatVersion', String(BACKUP_FILE_FORMAT_VERSION));
      insert.run('schemaVersion', String(SCHEMA_VERSION));
      insert.run('createdAt', new Date().toISOString());
    } finally {
      copy.close();
    }
    renameSync(partial, filePath);
  } catch (error) {
    try { rmSync(partial, { force: true }); } catch { /* Giữ lỗi ghi gốc. */ }
    throw error;
  }
}

export function writeSafetySnapshot(db: Db, userDataDir: string, filePrefix: string): string {
  const filePath = join(userDataDir, `${filePrefix}-${Date.now()}-${randomUUID()}.sqlite`);
  writeSqliteBackup(db, filePath);
  return filePath;
}
