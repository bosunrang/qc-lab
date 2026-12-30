// Handler cài đặt tập trung hồ sơ đơn vị, biểu mẫu báo cáo, sao lưu, Firebase
// và LIS Gateway. Các luồng ghi đều dùng chung cổng quyền và nhật ký kiểm toán.
import { dbFileBytes } from './db-file-size';
import type { Db } from '../db/sqlite-like';
import { prepareLabProfile, type LabProfileInput } from '../domain/settings-validation';
import { type IpcResult, nowIso } from './shared';
import { writeCommand } from './write-command';
import { createReminderHandlers } from './shift-reminders';
import { DEFAULT_SESSION_LOCK_MINUTES, validLockMinutes } from '../domain/session-lock';
import { readOperationMode, writeOperationMode, type OperationModeState } from '../db/operation-mode';

export interface LabProfile {
  id: number; name: string; dept: string; address: string;
  brand_title: string; brand_sub: string; logo_text: string; logo_data: string;
}
export type LoginBrand = Pick<LabProfile, 'brand_title' | 'brand_sub' | 'logo_text' | 'logo_data'>;

export interface StorageInfo {
  dbFileBytes: number;
  path: string;
  engine: 'SQLite';
  sqliteVersion: string;
  schemaVersion: number;
  storageMode: 'file' | 'memory' | 'browser-preview';
}

export function createSettingsHandlers(db: Db, dbPath: string) {
  function getLabProfile(): LabProfile {
    return db.prepare('SELECT * FROM lab WHERE id=1').get() as unknown as LabProfile;
  }

  /** Nhận diện công khai duy nhất cần có trước đăng nhập. Không trả tên đơn
   * vị, địa chỉ hay bất kỳ cài đặt vận hành nào cho máy trạm chưa có phiên. */
  function getLoginBrand(): LoginBrand {
    const { brand_title, brand_sub, logo_text, logo_data } = getLabProfile();
    return { brand_title, brand_sub, logo_text, logo_data };
  }

  const saveLabProfile = writeCommand(db, 'saveLabProfile', 'admin', (w, input: { data: LabProfileInput }): IpcResult<LabProfile> => {
    const existing = getLabProfile();
    const { name, dept, address, brandTitle, brandSub, logoText, logoData } = prepareLabProfile(input.data, {
      logoText: existing.logo_text, logoData: existing.logo_data,
    });
    w.commit((tx) => {
      db.prepare('UPDATE lab SET name=?,dept=?,address=?,brand_title=?,brand_sub=?,logo_text=?,logo_data=? WHERE id=1')
        .run(name, dept, address, brandTitle, brandSub, logoText, logoData);
      tx.audit('Sửa thông tin phòng xét nghiệm', `Cập nhật hồ sơ "${name || brandTitle}"`, name || brandTitle);
      tx.changed(['lab']);
    });
    return { ok: true, data: getLabProfile() };
  });

  /** Đọc trạng thái trực tiếp từ chính kết nối SQLite thay vì để renderer
   * ghi cứng tên engine/schema. Bản Electron dùng file SQLite trên đĩa;
   * bản preview dùng sql.js/WASM và lưu ảnh database trong IndexedDB;
   * `:memory:` chỉ dành cho test. */
  function getStorageInfo(): StorageInfo {
    const versionRow = db.prepare('SELECT sqlite_version() AS sqlite_version').get() as { sqlite_version?: unknown } | undefined;
    const schemaRow = db.prepare("SELECT value FROM app_meta WHERE key='schemaVersion'").get() as { value?: unknown } | undefined;
    const sqliteVersion = String(versionRow?.sqlite_version ?? '').trim();
    const parsedSchemaVersion = Number(schemaRow?.value);
    if (!sqliteVersion) throw new Error('Kết nối dữ liệu hiện tại không trả về phiên bản SQLite.');
    return {
      dbFileBytes: dbFileBytes(dbPath),
      path: dbPath,
      engine: 'SQLite',
      sqliteVersion,
      schemaVersion: Number.isFinite(parsedSchemaVersion) ? parsedSchemaVersion : 0,
      storageMode: dbPath === ':memory:'
        ? 'memory'
        : dbPath.startsWith('IndexedDB:') ? 'browser-preview' : 'file',
    };
  }

  /** Bật chế độ vận hành (`db/operation-mode.ts`) — một chiều, không có thao
   * tác tắt. Renderer xác thực lại mật khẩu trước khi gọi, như các thao tác
   * không hoàn tác khác. Chặn "Xoá sạch dữ liệu thử" ở `backup-handlers.ts`. */
  const enableOperationMode = writeCommand(db, 'enableOperationMode', 'admin', (w): IpcResult<OperationModeState> => {
    const current = readOperationMode(db);
    if (current) return w.noChange(current);
    const state: OperationModeState = { enabledAt: nowIso(), enabledBy: w.actor.name || w.actor.username };
    w.commit((tx) => {
      writeOperationMode(db, state);
      tx.audit('Bật chế độ vận hành', 'Từ nay không còn "Xoá sạch dữ liệu thử"; dữ liệu QC chỉ thay đổi qua các quy trình có nhật ký. Không thể tắt chế độ này.', '');
      tx.changed(['app_meta']);
    });
    return { ok: true, data: state };
  });

  const readLockMinutes = db.prepare("SELECT value FROM app_meta WHERE key='sessionLockMinutes'");
  /** Số phút không thao tác thì khoá phiên; dùng chung cho máy chính và máy trạm. */
  function getSessionLockMinutes(): number {
    const row = readLockMinutes.get() as { value: string } | undefined;
    const minutes = row ? Number(row.value) : NaN;
    return validLockMinutes(minutes) ? minutes : DEFAULT_SESSION_LOCK_MINUTES;
  }

  const saveSessionLock = writeCommand(db, 'saveSessionLock', 'admin', (w, input: { data: { minutes?: unknown } }): IpcResult<{ minutes: number }> => {
    const minutes = input?.data?.minutes;
    if (!validLockMinutes(minutes)) return { ok: false, error: { code: 'invalid-minutes', message: 'Thời gian tự khoá không hợp lệ.' } };
    const before = getSessionLockMinutes();
    if (before === minutes) return w.noChange({ minutes });
    const label = (value: number) => (value ? `${value} phút` : 'không tự khoá');
    w.commit((tx) => {
      db.prepare("INSERT INTO app_meta(key,value) VALUES('sessionLockMinutes',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(String(minutes));
      tx.audit('Đổi thời gian tự khoá phiên', `${label(before)} → ${label(minutes)}`, '');
      tx.changed(['app_meta']);
    });
    return { ok: true, data: { minutes } };
  });

  return { ...createReminderHandlers(db), getLabProfile, getLoginBrand, saveLabProfile, getStorageInfo, enableOperationMode, getSessionLockMinutes, saveSessionLock };
}

export type SettingsHandlers = ReturnType<typeof createSettingsHandlers>;

