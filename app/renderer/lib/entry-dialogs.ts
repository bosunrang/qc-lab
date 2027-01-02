// Câu hỏi và lời báo khi ghi một điểm QC, dùng chung cho nhập tay và nhận từ LIS
// để hai đường cùng hỏi và cùng báo kết luận như nhau.
import { confirmDialog, reasonDialog } from '../state/dialog-store';
import { showToast } from '../state/toast-store';
import { describeRunChanges, flipsRejection, RETRO_REASON_MIN } from '../../main/domain/run-conclusion-change';
import { viDate } from '../../main/domain/local-date';
import { qcZText } from './westgard-view';
import type { QcPointView, QcRunConclusionChange } from '../../shared/qc-api';

export function confirmExtremeValue(testName: string, level: number, value: string, deviation: number): Promise<boolean> {
  return confirmDialog(
    `Kiểm tra lại đơn vị, dấu thập phân và mức QC trước khi lưu kết quả ${testName}.`,
    {
      title: 'Giá trị QC vượt ngưỡng ±5 SD', confirmLabel: 'Vẫn lưu', cancelLabel: 'Kiểm tra lại', danger: false,
      qcWarning: { level, value, deviation: qcZText(deviation, 'SD').replace(/SD$/, ' SD') },
    },
  );
}

/** N27: điểm làm đổi trạng thái loại bỏ của lần chạy đã có. Main chưa ghi gì và
 * đã nói rõ lần chạy nào; người dùng ghi lý do rồi mới gửi lại. */
export function askRetroReason(message: string): Promise<string | null> {
  return reasonDialog({
    title: 'Điểm này đổi kết luận lần chạy đã có',
    message,
    label: 'Lý do nhập điểm',
    minLength: RETRO_REASON_MIN,
    confirmLabel: 'Lưu điểm',
    placeholder: 'VD: Bổ sung kết quả chạy ngày 05/10 bị sót, đối chiếu sổ máy…',
  });
}

/** Báo kết luận của điểm vừa lưu. Lần chạy khác đổi kết luận (kể cả chỉ Đạt ↔
 * Cảnh báo) phải hiện ra, không chỉ nằm trong nhật ký. */
export function showPointSaved(point: Pick<QcPointView, 'level' | 'date' | 'verdict' | 'rules'> & { retroChanges: QcRunConclusionChange[] }, lotSuffix = '', prefix = ''): void {
  const rules = point.rules.join(', ');
  const name = `${prefix}${prefix ? 'mức' : 'Mức'} ${point.level}${lotSuffix}`;
  const saved = `Đã lưu ${name} ngày ${viDate(point.date)}.`;
  const retro = point.retroChanges.length ? ` Đổi kết luận lần chạy khác: ${describeRunChanges(point.retroChanges)}.` : '';
  if (point.verdict === 'rej') showToast(`${name} vi phạm${rules ? ` — ${rules}` : ''}${retro}`, 'rej');
  else if (point.verdict === 'warn') showToast(`${name} cảnh báo${rules ? ` — ${rules}` : ''}.${retro}`, 'warn');
  else if (point.retroChanges.some(flipsRejection)) showToast(saved + retro, 'warn');
  else showToast(saved + retro);
}
