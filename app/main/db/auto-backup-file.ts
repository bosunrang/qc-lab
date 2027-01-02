// Tạo một bản sao lưu tự động trên đĩa. Chạy trong tiến trình phụ
// (`auto-backup-worker.ts`); tách riêng để test gọi thẳng bằng Node.
import { withBackupContent } from './data-protection';
import { createHash, randomBytes } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { copyFile, mkdir, readdir, rename, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { abandonedPartials, autoBackupsToRemove, backupAheadOf } from '../domain/auto-backup';
import { openExistingDatabase } from './open-database';
import { writeSqliteBackup } from './sqlite-backup';

export interface AutoBackupRequest {
  dbPath: string;
  protectionKey?: Uint8Array;
  /** Thư mục tạm riêng của sao lưu tự động, bị xoá sạch trước và sau khi chạy. */
  workDir: string;
  folder: string;
  prefix: string;
  fileName: string;
  keep: number;
}
export type AutoBackupResponse = { ok: true; path: string; bytes: number; aheadName?: string } | { ok: false; message: string };
export type AutoBackupRunner = (request: AutoBackupRequest) => Promise<AutoBackupResponse>;

async function digest(filePath: string): Promise<string> {
  const hash = createHash('sha256');
  await pipeline(createReadStream(filePath), hash);
  return hash.digest('hex');
}

/** Lỗi hệ thống tệp thường gặp, viết thành việc người dùng xử lý được. */
export function backupErrorMessage(error: unknown): string {
  const code = (error as { code?: unknown } | null)?.code;
  if (code === 'ENOSPC') return 'Ổ đĩa đã đầy.';
  if (code === 'ENOENT' || code === 'ENOTDIR') return 'Không tìm thấy thư mục hoặc ổ đĩa lưu bản sao.';
  if (code === 'EACCES' || code === 'EPERM' || code === 'EROFS') return 'Không có quyền ghi vào thư mục lưu bản sao.';
  return error instanceof Error ? error.message : String(error);
}

/** Chụp CSDL ra thư mục tạm trên máy, kiểm tra toàn vẹn, chép sang thư mục đích
 * và so mã băm rồi mới đổi sang tên thật. Bản cũ chỉ bị dọn SAU khi bản mới đã
 * nằm đúng chỗ, nên một lần chạy hỏng không làm giảm số bản đang có. */
export async function createAutoBackupFile(request: AutoBackupRequest): Promise<AutoBackupResponse> {
  const { dbPath, workDir, folder, prefix, fileName, keep } = request;
  const key = request.protectionKey && Buffer.from(request.protectionKey);
  const target = join(folder, fileName);
  const partial = `${target}.${randomBytes(4).toString('hex')}.partial`;
  try {
    await rm(workDir, { recursive: true, force: true });
    await mkdir(workDir, { recursive: true });
    const local = join(workDir, fileName);
    const source = openExistingDatabase(dbPath, { readOnly: true, key });
    try { writeSqliteBackup(source, local); } finally { source.close(); }
    withBackupContent(local, workDir, key, (inner, innerKey) => {
      if (key && !innerKey) throw new Error('Bản sao tự động chưa được mã hoá.');
      const copy = openExistingDatabase(inner, { readOnly: true, key: innerKey });
      try {
        const rows = copy.prepare('PRAGMA integrity_check').all() as { integrity_check: string }[];
        if (rows.length !== 1 || rows[0].integrity_check !== 'ok') throw new Error('Bản sao không vượt qua kiểm tra toàn vẹn của SQLite.');
      } finally { copy.close(); }
    });

    await mkdir(folder, { recursive: true });
    for (const name of abandonedPartials(await readdir(folder), prefix)) await rm(join(folder, name), { force: true });
    await copyFile(local, partial);
    if (await digest(partial) !== await digest(local)) return { ok: false, message: 'Tệp chép sang thư mục lưu bản sao không khớp bản gốc.' };
    await rename(partial, target);
    const names = await readdir(folder);
    // Không dọn được bản cũ (đang mở ở nơi khác) không làm hỏng bản mới.
    for (const name of autoBackupsToRemove(names, prefix, keep, fileName)) await rm(join(folder, name), { force: true }).catch(() => {});
    // Đọc lại sau khi dọn: chỉ báo thành công khi tệp vừa tạo còn nằm trên đĩa.
    const { size } = await stat(target);
    return { ok: true, path: target, bytes: size, aheadName: backupAheadOf(names, prefix, fileName) ?? undefined };
  } catch (error) {
    return { ok: false, message: backupErrorMessage(error) };
  } finally {
    await rm(partial, { force: true }).catch(() => {});
    await rm(workDir, { recursive: true, force: true }).catch(() => {});
  }
}
