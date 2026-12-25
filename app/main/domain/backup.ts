import { createHash } from 'node:crypto';

/** Định dạng JSON cũ: vẫn dùng cho gói đồng bộ Firebase và vẫn phục hồi được
 * từ tệp .json đã xuất trước 2026-09-25. */
export const BACKUP_FORMAT = 'qclab-backup';
export const BACKUP_FORMAT_VERSION = 2;
/** Định dạng tệp sao lưu hiện tại: một tệp SQLite (tạo bằng `VACUUM INTO`) có
 * thêm bảng `backup_info` ghi dấu định dạng, phiên bản schema và thời điểm. */
export const BACKUP_FILE_FORMAT = 'qclab-sqlite-backup';
export const BACKUP_FILE_FORMAT_VERSION = 1;

export interface BackupEnvelope {
  format: string;
  formatVersion: number;
  createdAt: string;
  appVersion: string;
  schemaVersion: number;
  checksum: string;
  data: Record<string, Record<string, unknown>[]>;
}

export function computeChecksum(dataJson: string): string {
  return createHash('sha256').update(dataJson, 'utf8').digest('hex');
}

/** Phiên bản 2 chỉ sắp xếp khoá đối tượng. Thứ tự dòng và giá trị null là
 * một phần của dữ liệu. Bản cũ vẫn kiểm tra đúng chuỗi nguyên gốc. */
function backupChecksum(data: BackupEnvelope['data'], version: number): string {
  if (version === 1) return computeChecksum(JSON.stringify(data));
  return computeChecksum(JSON.stringify(data, (_key, value) => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return value;
    const sorted: Record<string, unknown> = Object.create(null);
    for (const key of Object.keys(value).sort()) sorted[key] = value[key];
    return sorted;
  }));
}

export function buildBackupEnvelope(data: Record<string, Record<string, unknown>[]>, schemaVersion: number, appVersion: string, now: string): BackupEnvelope {
  return {
    format: BACKUP_FORMAT,
    formatVersion: BACKUP_FORMAT_VERSION,
    createdAt: now,
    appVersion,
    schemaVersion,
    checksum: backupChecksum(data, BACKUP_FORMAT_VERSION),
    data,
  };
}

export type ValidationResult<T> = { ok: true; data: T } | { ok: false; code: string; message: string };

/** Kiểm tra vỏ bọc + checksum TRƯỚC khi đụng vào nội dung `data` — không xác
 * nhận cấu trúc từng bảng ở đây (đó là việc của handler, đọc theo đúng cột
 * SQLite hiện có qua PRAGMA table_info, không hard-code danh sách cột). */
export function validateBackupEnvelope(raw: unknown, currentSchemaVersion: number): ValidationResult<BackupEnvelope> {
  if (!raw || typeof raw !== 'object') return { ok: false, code: 'invalid-json', message: 'Tệp sao lưu không đúng định dạng JSON.' };
  const env = raw as Partial<BackupEnvelope>;
  if (env.format !== BACKUP_FORMAT) {
    return { ok: false, code: 'wrong-format', message: `File này không đúng định dạng sao lưu được hỗ trợ (format="${String(env.format)}").` };
  }
  if (typeof env.schemaVersion !== 'number' || env.schemaVersion > currentSchemaVersion) {
    return { ok: false, code: 'unsupported-schema', message: 'Bản sao lưu được tạo từ phiên bản mới hơn phần mềm hiện tại, không thể phục hồi.' };
  }
  if (!env.data || typeof env.data !== 'object' || Array.isArray(env.data)) {
    return { ok: false, code: 'missing-data', message: 'Bản sao lưu thiếu dữ liệu.' };
  }
  const version = env.formatVersion ?? 1;
  if (version !== 1 && version !== BACKUP_FORMAT_VERSION) return { ok: false, code: 'unsupported-version', message: 'Phiên bản sao lưu chưa được hỗ trợ.' };
  const checksum = backupChecksum(env.data, version);
  if (checksum !== env.checksum) {
    return { ok: false, code: 'checksum-mismatch', message: 'Checksum SHA-256 không khớp — tệp sao lưu có thể đã bị sửa hoặc hỏng.' };
  }
  return { ok: true, data: env as BackupEnvelope };
}


