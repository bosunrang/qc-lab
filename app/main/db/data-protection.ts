import { createCipheriv, createDecipheriv, hkdfSync, randomBytes, randomUUID } from 'node:crypto';
import { closeSync, fsyncSync, fstatSync, openSync, readSync, rmSync, writeSync } from 'node:fs';
import { join } from 'node:path';
import type { Db } from './sqlite-like';

// Không lưu khoá trong app_meta, văn bản SQL, nhật ký hoặc renderer.
const roots = new WeakMap<Db, Buffer>();
export function bindProtection(db: Db, root: Buffer) { roots.set(db, root); }
export function protectionOf(db: Db) { return roots.get(db); }

export function derive(root: Uint8Array, scope: string, salt: Buffer = Buffer.alloc(0)): Buffer {
  if (root.length !== 32) throw new Error('Khoá khôi phục không hợp lệ.');
  return Buffer.from(hkdfSync('sha256', root, salt, 'QC Lab v1/' + scope, 32));
}

const marker = Buffer.from('QCLAB-BACKUP-01\n');
const tagBytes = 16;
const saltBytes = 32;
const ivBytes = 12;
const prefixSize = marker.length + saltBytes + ivBytes;
const invalid = 'Bản sao được bảo vệ không hợp lệ hoặc khoá khôi phục không khớp.';
function header() { return Buffer.concat([marker, randomBytes(saltBytes + ivBytes)]); }
function dataKey(root: Uint8Array, prefix: Buffer, scope: string) {
  return derive(root, scope, prefix.subarray(marker.length, marker.length + saltBytes));
}

export function protectCloud(data: string, root: Uint8Array): string {
  const prefix = header();
  const cipher = createCipheriv('aes-256-gcm', dataKey(root, prefix, 'firebase'), prefix.subarray(-ivBytes));
  cipher.setAAD(prefix);
  return Buffer.concat([prefix, cipher.update(data, 'utf8'), cipher.final(), cipher.getAuthTag()]).toString('base64');
}

export function readCloud(text: string, root: Uint8Array): string {
  const bytes = Buffer.from(text, 'base64');
  const prefix = bytes.subarray(0, prefixSize);
  if (!prefix.subarray(0, marker.length).equals(marker) || bytes.length <= prefixSize + tagBytes) throw new Error(invalid);
  const decoder = createDecipheriv('aes-256-gcm', dataKey(root, prefix, 'firebase'), prefix.subarray(-ivBytes));
  decoder.setAAD(prefix);
  decoder.setAuthTag(bytes.subarray(-tagBytes));
  return Buffer.concat([decoder.update(bytes.subarray(prefixSize, -tagBytes)), decoder.final()]).toString('utf8');
}

function readBlock(fd: number, length: number, pos: number) {
  const chunk = Buffer.allocUnsafe(length);
  let offset = 0;
  while (offset < length) {
    const size = readSync(fd, chunk, offset, length - offset, pos + offset);
    if (!size) throw new Error(invalid);
    offset += size;
  }
  return chunk;
}

function writeBlock(fd: number, block: Buffer) {
  for (let start = 0; start < block.length;) {
    const written = writeSync(fd, block, start, block.length - start);
    if (!written) throw new Error('Không ghi được bản sao được bảo vệ.');
    start += written;
  }
}

/** Tệp bên trong luôn là SQLite đã mã hoá. Lớp ngoài dùng khoá riêng từng
 * bản sao và xác thực cả tệp trước khi cho SQLite mở. */
export function transformBackup(input: string, output: string, root: Uint8Array, unpack: boolean) {
  const src = openSync(input, 'r');
  try {
    const end = fstatSync(src).size - (unpack ? tagBytes : 0);
    const prefix = unpack ? readBlock(src, prefixSize, 0) : header();
    if (!prefix.subarray(0, marker.length).equals(marker) || end <= prefixSize) throw new Error(invalid);
    const key = dataKey(root, prefix, 'backup');
    const iv = prefix.subarray(-ivBytes);
    const encoder = unpack ? null : createCipheriv('aes-256-gcm', key, iv);
    const codec = encoder ?? createDecipheriv('aes-256-gcm', key, iv).setAuthTag(readBlock(src, tagBytes, end));
    codec.setAAD(prefix);
    const dest = openSync(output, 'wx', 0o600);
    let done = false;
    try {
      if (encoder) writeBlock(dest, prefix);
      for (let pos = unpack ? prefixSize : 0; pos < end;) {
        const block = readBlock(src, Math.min(end - pos, 1024 * 1024), pos);
        writeBlock(dest, codec.update(block));
        pos += block.length;
      }
      writeBlock(dest, codec.final());
      if (encoder) writeBlock(dest, encoder.getAuthTag());
      fsyncSync(dest);
      done = true;
    } finally {
      closeSync(dest);
      if (!done) rmSync(output, { force: true });
    }
  } finally { closeSync(src); }
}

export function withBackupContent<T>(path: string, dir: string, root: Buffer | undefined,
  work: (inner: string, key?: Buffer) => T): T {
  const source = openSync(path, 'r');
  let protectedFile: boolean;
  try {
    protectedFile = fstatSync(source).size >= marker.length && readBlock(source, marker.length, 0).equals(marker);
  } finally { closeSync(source); }
  if (!protectedFile) return work(path);
  if (!root) throw new Error('Bản sao đã mã hoá. Hãy bật bảo vệ bằng khoá khôi phục tương ứng trên máy chính.');
  const inner = join(dir, 'qc-restore-' + randomUUID() + '.tmp');
  try { transformBackup(path, inner, root, true); } catch { throw new Error(invalid); }
  try { return work(inner, root); } finally { rmSync(inner, { force: true }); }
}
