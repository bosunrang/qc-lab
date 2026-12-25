import type { LisQueueRecord } from '../../shared/qc-api';

/** Giữ nguyên giờ của máy chính để máy trạm ở múi giờ khác cũng duyệt
 * đúng phép đo và đúng ngày nhập QC. */
export function lisDetails(record: LisQueueRecord): string {
  const { message, source, destination } = record;
  return [
    `${record.measuredLocal || message.measuredAt || 'Thiếu giờ đo'} · ${message.unit || 'Thiếu đơn vị'}`,
    `Máy ${message.analyzerId} · ${message.testCode} · ${message.qcLevel} · Lô ${message.qcLotCode || '—'}`,
    destination ? `Đích ${destination.instrumentName} · ${destination.testName}` : '',
    source ? `Nguồn ${source.sourceId} · Mã gốc ${source.messageId}` : '',
    `Gateway ${message.messageId}`,
    message.runId ? `Lần chạy ${message.runId}` : 'Thiếu mã lần chạy. Đối chiếu trước khi dùng lần mặc định trong ngày.',
  ].filter(Boolean).join('\n');
}
