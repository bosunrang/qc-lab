// Gói dữ liệu đẩy lên Firebase — dùng chung cho tiến trình phụ đẩy dữ liệu
// (`firebase-push-worker.ts`) và đường chạy tại chỗ (test, CSDL trong bộ nhớ).
// Firebase chỉ để sao lưu (kế hoạch kiến trúc B): một máy đẩy toàn bộ CSDL
// thành một backup có checksum, bọc trong vỏ RTDB `_format/_ts/_client`.
import { protectCloud, readCloud } from '../db/data-protection';
import type { Db } from '../db/sqlite-like';
import { SCHEMA_VERSION } from '../db/schema';
import { dumpAllTables } from '../db/table-io';
import { buildBackupEnvelope, type BackupEnvelope } from '../domain/backup';
import { cloudBackupData } from '../domain/cloud-backup';

export interface FirebasePayload { _format: 'qclab-firebase'; _ts: number; _client: string; backup: BackupEnvelope; }

/** RTDB có thể lược bỏ null và mảng rỗng. Lưu nguyên JSON theo từng khối
 * nhỏ hơn giới hạn một chuỗi, không để RTDB diễn giải từng cột SQLite. */
export function encodeFirebasePayload(payload: FirebasePayload, key?: Uint8Array): string {
  const json = key ? protectCloud(JSON.stringify(payload), key) : JSON.stringify(payload.backup);
  const chunks: string[] = [];
  for (let start = 0; start < json.length;) {
    let end = Math.min(start + 1024 * 1024, json.length);
    // Không cắt đôi một ký tự Unicode nằm đúng ranh giới hai khối.
    if (end < json.length && /[\ud800-\udbff]/.test(json[end - 1])) end--;
    chunks.push(json.slice(start, end));
    start = end;
  }
  if (key) return JSON.stringify({ _format: payload._format, _version: 3, chunks });
  return JSON.stringify({ _format: payload._format, _ts: payload._ts, _client: payload._client, _version: 2, chunks });
}

export function decodeFirebasePayload(value: unknown, key?: Uint8Array): unknown {
  const row = value as { _format?: unknown; _version?: unknown; chunks?: unknown };
  if (row?._format !== 'qclab-firebase' || row._version === undefined) return value;
  if ((row._version !== 2 && row._version !== 3) || !Array.isArray(row.chunks) || !row.chunks.every(chunk => typeof chunk === 'string')) return {};
  try {
    const { chunks, ...header } = row;
    if (row._version === 3) return key ? JSON.parse(readCloud(chunks.join(''), key)) : {};
    return { ...header, backup: JSON.parse(chunks.join('')) };
  }
  catch { return {}; }
}

/** Giới hạn cỡ MỘT lần ghi qua REST của Firebase Realtime Database. */
export const FIREBASE_MAX_WRITE_BYTES = 256 * 1024 * 1024;
/** Vượt tỉ lệ này thì cảnh báo trước khi chạm giới hạn. */
export const FIREBASE_WARN_RATIO = 0.8;

export function buildFirebasePayload(db: Db, now: Date = new Date()): FirebasePayload {
  return {
    _format: 'qclab-firebase', _ts: now.getTime(), _client: 'qclab-desktop',
    // Bỏ khoá riêng của máy (token LIS, kết nối Firebase) trước khi rời máy (GV6).
    backup: buildBackupEnvelope(cloudBackupData(dumpAllTables(db)), SCHEMA_VERSION, 'app', now.toISOString()),
  };
}

export type SizeVerdict = { kind: 'ok' | 'warn'; bytes: number; ratio: number } | { kind: 'too-large'; bytes: number; ratio: number };

export function sizeVerdict(bytes: number): SizeVerdict {
  const ratio = bytes / FIREBASE_MAX_WRITE_BYTES;
  if (bytes > FIREBASE_MAX_WRITE_BYTES) return { kind: 'too-large', bytes, ratio };
  return { kind: ratio >= FIREBASE_WARN_RATIO ? 'warn' : 'ok', bytes, ratio };
}

export interface PushRequest {
  dbPath: string;
  protectionKey?: Uint8Array;
  /** URL ghi của RTDB (đã kèm token), do main dựng; `null` = chỉ dựng và đo. */
  uploadUrl: string | null;
  ifMatch?: string;
  /** Mốc `_ts` của gói, do main đặt để nhớ trước khi gửi. */
  ts: number;
}
export type PushResponse =
  | { ok: true; bytes: number; ts: number; checksum: string; ratio: number }
  | { ok: false; code: 'too-large' | 'build-failed' | 'upload-failed'; message: string; bytes?: number; ratio?: number };
export type PushRunner = (request: PushRequest) => Promise<PushResponse>;

export function formatMb(bytes: number): string {
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}
