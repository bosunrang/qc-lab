// Sao lưu tự động hằng ngày: đọc/ghi lịch, chọn thư mục, chạy ngay và chạy khi
// đến hạn. Phần tạo tệp nằm ở tiến trình phụ (`db/auto-backup-file.ts`).
import { protectionOf } from '../db/data-protection';
import { randomBytes, randomUUID } from 'node:crypto';
import { rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { AutoBackupStatus } from '../../shared/qc-api';
import { backupErrorMessage, type AutoBackupRunner } from '../db/auto-backup-file';
import type { Db } from '../db/sqlite-like';
import {
  autoBackupDue, autoBackupFileName, autoBackupPrefix, parseAutoBackupConfig, validHour, validKeep, type AutoBackupConfig,
} from '../domain/auto-backup';
import { isoLocalDate } from '../domain/local-date';
import { sha256Hex } from '../domain/sha256';
import { type Actor, type IpcResult, requireAdmin } from './shared';
import { writeCommand, writeCommandAsync, type WriteTx } from './write-command';

/** Người thực hiện của lần chạy theo lịch: không gắn với tài khoản nào. */
const SCHEDULE_ACTOR: Actor = { userId: '', username: 'auto-backup', name: 'Sao lưu tự động', role: 'admin', clientId: 'app-desktop' };
const RETRY_MS = 30 * 60 * 1000;

interface AutoBackupState { lastAt: string | null; lastPath: string; lastBytes: number; failedAt: string | null; failure: string }

export interface AutoBackupDeps {
  dbPath: string;
  userDataDir: string;
  hostName: string;
  /** Mã máy của Windows; rỗng khi không đọc được. */
  machineCode: string;
  run: AutoBackupRunner;
  now?: () => Date;
}

/** Định danh nguồn suy từ máy và thư mục dữ liệu, không lưu trong CSDL: phục
 * hồi hay chép dữ liệu sang máy khác thì máy đó tự có định danh riêng. Không đọc
 * được mã máy thì dùng số ngẫu nhiên cho lần mở này: vẫn sao lưu, và không nhận
 * tệp nào của lần mở trước để dọn. */
export function autoBackupSourceId(machineCode: string, userDataDir: string): string {
  return machineCode ? sha256Hex(JSON.stringify(['qclab-auto-backup', machineCode, resolve(userDataDir).toLowerCase()])).slice(0, 12)
    : randomBytes(6).toString('hex');
}

export function createAutoBackupHandlers(db: Db, deps: AutoBackupDeps) {
  const now = deps.now ?? (() => new Date());
  const prefix = autoBackupPrefix(deps.hostName, autoBackupSourceId(deps.machineCode, deps.userDataDir));
  let running = false;
  let retryAfter = 0;

  function readMeta(key: string): unknown {
    const row = db.prepare('SELECT value FROM app_meta WHERE key=?').get(key) as { value: string } | undefined;
    if (!row) return null;
    try { return JSON.parse(row.value); } catch { return null; }
  }
  function setMeta(key: string, value: string): void {
    db.prepare('INSERT INTO app_meta(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(key, value);
  }
  const config = () => parseAutoBackupConfig(readMeta('autoBackup'));
  const state = (): AutoBackupState => ({ lastAt: null, lastPath: '', lastBytes: 0, failedAt: null, failure: '', ...(readMeta('autoBackupState') as Partial<AutoBackupState> | null) });
  const folderOf = ({ folder }: AutoBackupConfig) => folder || join(deps.userDataDir, 'auto-backup');

  function status(): AutoBackupStatus {
    const current = config();
    return { ...current, folder: folderOf(current), ...state() };
  }

  function getAutoBackup(actor: Actor): IpcResult<AutoBackupStatus> {
    return requireAdmin(actor) ?? { ok: true, data: status() };
  }

  function saveConfig(tx: WriteTx, next: AutoBackupConfig): void {
    setMeta('autoBackup', JSON.stringify(next));
    tx.audit('Đổi lịch sao lưu tự động', next.enabled
      ? `Mỗi ngày lúc ${next.hour} giờ, giữ ${next.keep} bản, tại ${folderOf(next)}` : 'Tắt sao lưu tự động', '');
    tx.changed(['app_meta']);
    // Đổi lịch hoặc thư mục thì thử lại ngay, không chờ hết hạn của lần lỗi trước.
    retryAfter = 0;
  }

  const saveAutoBackup = writeCommand(db, 'saveAutoBackup', 'admin', (w, input: { data: { enabled?: unknown; hour?: unknown; keep?: unknown } }): IpcResult<AutoBackupStatus> => {
    const { enabled, hour, keep } = input?.data ?? {};
    if (typeof enabled !== 'boolean' || !validHour(hour) || !validKeep(keep)) {
      return { ok: false, error: { code: 'invalid-schedule', message: 'Lịch sao lưu không hợp lệ.' } };
    }
    const current = config();
    if (current.enabled === enabled && current.hour === hour && current.keep === keep) return w.noChange(status());
    w.commit((tx) => saveConfig(tx, { ...current, enabled, hour, keep }));
    return { ok: true, data: status() };
  });

  /** `folder` do hộp thoại của main trả về, renderer không truyền đường dẫn. */
  const setAutoBackupFolder = writeCommand(db, 'setAutoBackupFolder', 'admin', (w, folder: string): IpcResult<AutoBackupStatus> => {
    const current = config();
    if (folderOf(current) === folder) return w.noChange(status());
    const probe = join(folder, `.qclab-ghi-thu-${randomUUID()}`);
    try {
      writeFileSync(probe, '');
      rmSync(probe, { force: true });
    } catch (error) {
      return { ok: false, error: { code: 'folder-unwritable', message: backupErrorMessage(error) } };
    }
    w.commit((tx) => saveConfig(tx, { ...current, folder }));
    return { ok: true, data: status() };
  });

  const runAutoBackup = writeCommandAsync(db, 'runAutoBackup', 'admin', async (w): Promise<IpcResult<AutoBackupStatus>> => {
    if (running) return { ok: false, error: { code: 'busy', message: 'Đang sao lưu. Hãy chờ lần này xong.' } };
    const at = now();
    const current = config();
    running = true;
    const result = await deps.run({
      dbPath: deps.dbPath, protectionKey: protectionOf(db), workDir: join(deps.userDataDir, 'auto-backup-work'), folder: folderOf(current),
      prefix, fileName: autoBackupFileName(prefix, at), keep: current.keep,
    }).finally(() => { running = false; });
    const before = state();
    if (!result.ok) {
      retryAfter = at.getTime() + RETRY_MS;
      const failed: IpcResult<never> = { ok: false, error: { code: 'backup-failed', message: result.message } };
      // Lỗi lặp lại trong ngày chỉ ghi nhật ký một lần; trạng thái đã nói rõ lỗi.
      if (before.failure === result.message && before.failedAt && isoLocalDate(new Date(before.failedAt)) === isoLocalDate(at)) return failed;
      w.commit((tx) => {
        setMeta('autoBackupState', JSON.stringify({ ...before, failedAt: at.toISOString(), failure: result.message }));
        tx.audit('Sao lưu tự động lỗi', `${result.message} Thư mục: ${folderOf(current)}`, '');
        tx.changed(['app_meta']);
      });
      return failed;
    }
    retryAfter = 0;
    // Bản sao đã có trên đĩa nên vẫn ghi mốc mới, kèm lời báo để người dùng sửa giờ máy.
    const clock = result.aheadName
      ? `Đã tạo bản sao nhưng giờ máy đang sớm hơn bản gần nhất (${result.aheadName}). Hãy kiểm tra ngày giờ của máy. Nếu giờ đã đúng, chuyển tệp này sang thư mục khác.` : '';
    w.commit((tx) => {
      setMeta('autoBackupState', JSON.stringify({ lastAt: at.toISOString(), lastPath: result.path, lastBytes: result.bytes, failedAt: clock ? at.toISOString() : null, failure: clock }));
      setMeta('lastBackupAt', at.toISOString());
      setMeta('lastBackupBytes', String(result.bytes));
      tx.audit('Sao lưu tự động', `Bản sao ${(result.bytes / 1024 / 1024).toFixed(1)} MB tại ${result.path}${deps.machineCode ? '' : '. Chưa đọc được mã máy nên không dọn bản của lần mở trước.'}${clock ? `. ${clock}` : ''}`, '');
      tx.changed(['app_meta']);
    });
    return clock ? { ok: false, error: { code: 'clock-behind', message: clock } } : { ok: true, data: status() };
  });

  /** Gọi định kỳ từ main. Trả `null` khi chưa đến hạn. Máy chưa có tài khoản
   * nào thì chưa có gì để sao lưu. */
  async function runIfDue(): Promise<IpcResult<AutoBackupStatus> | null> {
    const at = now();
    if (running || at.getTime() < retryAfter || !autoBackupDue(config(), state().lastAt, at)) return null;
    if (!db.prepare('SELECT 1 FROM users LIMIT 1').get()) return null;
    return runAutoBackup(SCHEDULE_ACTOR);
  }

  return { getAutoBackup, saveAutoBackup, setAutoBackupFolder, runAutoBackup, runIfDue };
}

export type AutoBackupHandlers = ReturnType<typeof createAutoBackupHandlers>;
