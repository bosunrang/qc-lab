import type { ActivityEntry } from '../../shared/qc-api';
import { auditEntryHash } from '../domain/audit-chain';
import { uid } from '../domain/text-utils';
import type { SqliteLike } from './sqlite-like';

/** Ánh xạ duy nhất từ cột SQLite sang dữ liệu chuỗi nhật ký; dùng chung cho
 * đọc nhật ký và kiểm tra bản sao lưu để không bỏ sót trường khi phục hồi. */
export function rowToAuditEntry(row: Record<string, unknown>): ActivityEntry {
  return {
    id: String(row.id ?? ''), seq: Number(row.seq ?? 0), ts: String(row.ts ?? ''),
    user: String(row.user ?? ''), username: String(row.username ?? ''),
    userId: String(row.user_id ?? ''), role: String(row.role ?? ''), type: String(row.type ?? ''),
    detail: String(row.detail ?? ''), target: String(row.target ?? ''),
    clientId: String(row.client_id ?? ''), prevHash: String(row.prev_hash ?? ''), hash: String(row.hash ?? ''),
  };
}

/** Nối một dòng vào cuối chuỗi nhật ký, trong giao dịch của nơi gọi. Handler
 * ghi qua `tx.audit()`; chỉ bước nâng cấp CSDL gọi thẳng hàm này. */
export function insertAudit(
  db: SqliteLike, actor: { userId: string; username: string; name: string; role: string; clientId: string },
  type: string, detail: string, target = '',
): void {
  const row = db.prepare('SELECT hash FROM activity ORDER BY seq DESC LIMIT 1').get() as { hash: string } | undefined;
  const seqRow = db.prepare('SELECT COALESCE(MAX(seq),0) as maxSeq FROM activity').get() as { maxSeq: number };
  const entry = {
    id: uid(), seq: seqRow.maxSeq + 1, ts: new Date().toISOString(), user: actor.name, username: actor.username,
    userId: actor.userId, role: actor.role, type, detail, target, clientId: actor.clientId,
    prevHash: row ? row.hash : '', hash: '',
  };
  entry.hash = auditEntryHash(entry);
  db.prepare(`INSERT INTO activity(id,seq,ts,user,username,user_id,role,type,detail,target,client_id,prev_hash,hash)
    VALUES (@id,@seq,@ts,@user,@username,@userId,@role,@type,@detail,@target,@clientId,@prevHash,@hash)`)
    .run({
      id: entry.id, seq: entry.seq, ts: entry.ts, user: entry.user, username: entry.username,
      userId: entry.userId, role: entry.role, type: entry.type, detail: entry.detail, target: entry.target,
      clientId: entry.clientId, prevHash: entry.prevHash, hash: entry.hash,
    });
}
