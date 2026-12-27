// Nhãn và màu thẻ trạng thái hồ sơ NCE cho renderer. Nhãn gốc nằm ở
// `main/domain/nce/labels.ts` (dùng chung với phụ lục báo cáo).
import type { NceRecordRow } from '../../shared/qc-api';
import { NCE_STATUS_LABEL } from '../../main/domain/nce/labels';

type Tone = 'ok' | 'warn' | 'rej' | 'none';

const TONE: Readonly<Record<NceRecordRow['status'], Tone>> = {
  open: 'warn', released: 'warn', pending_approval: 'warn', closed: 'ok', cancelled: 'none',
};

export function nceStatusBadge(record: Pick<NceRecordRow, 'status' | 'suspended'>): { label: string; tone: Tone } {
  if (record.suspended) return { label: 'Tạm dừng lại', tone: 'rej' };
  return { label: NCE_STATUS_LABEL[record.status] ?? record.status, tone: TONE[record.status] ?? 'none' };
}
