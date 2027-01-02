// Hồ sơ NCE đang hiệu lực của từng kết quả ngoại kiểm. Một hồ sơ chỉ bao các mẫu
// đi cùng đã ghi lúc lập: mẫu thêm sau, hoặc về sau mới có tín hiệu, chưa được ai
// xem xét nên vẫn phải lập hồ sơ. Đính chính mẫu đứng tên không làm các mẫu đi
// cùng mất hồ sơ vì mỗi mẫu tra theo khoá nội dung của chính nó.
import type { Db } from './sqlite-like';
import type { EqaRecordLink } from '../domain/eqa/investigation';
import { eqaNceSourceKey, type EqaSourceKeyInput } from '../domain/eqa/source-key';

export type EqaLinkOf = (round: EqaSourceKeyInput['round'], result: EqaSourceKeyInput['result']) => EqaRecordLink | undefined;

export interface EqaRecordLinks {
  /** Tra theo khoá nguồn. */
  links: Map<string, EqaRecordLink>;
  linkOf: EqaLinkOf;
  /** Mã NCE ghi trên phiếu phải là hồ sơ có thật và chưa huỷ. Mã CAR của biểu
   * mẫu giấy bên ngoài không có dạng này nên vẫn ghi được. */
  unknownCode: (reference: string) => string | undefined;
}

export function readEqaRecordLinks(db: Db): EqaRecordLinks {
  const rows = db.prepare(`SELECT id,nce_id,eqa_source_key,
      CASE WHEN json_valid(eqa_snapshot_json) THEN json_extract(eqa_snapshot_json,'$.covered_keys') END AS covered,
      CASE WHEN json_valid(eqa_snapshot_json) THEN json_extract(eqa_snapshot_json,'$.result.class') END AS lead_class
    FROM nce_records WHERE source='eqa' AND status<>'cancelled' AND eqa_source_key<>'' ORDER BY created_at,id`)
    .all() as { id: string; nce_id: string; eqa_source_key: string; covered: string | null; lead_class: string | null }[];
  // Hồ sơ riêng được ưu tiên hơn hồ sơ đi cùng.
  const links = new Map<string, EqaRecordLink>(rows.map(r => [r.eqa_source_key, { id: r.id, code: r.nce_id, own: true, leadRejected: r.lead_class === 'rej' }]));
  for (const r of rows) for (const key of r.covered ? JSON.parse(r.covered) as string[] : []) {
    if (!links.has(key)) links.set(key, { id: r.id, code: r.nce_id, own: false, leadRejected: r.lead_class === 'rej' });
  }
  const find = db.prepare("SELECT 1 FROM nce_records WHERE nce_id=? AND status<>'cancelled'");
  return {
    links,
    linkOf: (round, result) => links.size ? links.get(eqaNceSourceKey({ round, result })) : undefined,
    unknownCode: reference => (reference.toUpperCase().match(/NCE-[A-Z0-9-]+/g) ?? []).find(code => !find.get(code)),
  };
}
