import type { EqaCorrectiveRow, EqaResultRow } from '../../../shared/qc-api';
import { EQA_SIGNAL_LABEL } from './series';

/** Thẻ công việc ở Tổng quan và bộ lọc Khắc phục dùng cùng cách phân loại. */
export function eqaCorrectiveStatus({ record, required }: Pick<EqaCorrectiveRow, 'record' | 'required'>) {
  if (record) return record.status === 'closed' ? 'closed' : 'ongoing';
  return required ? 'required' : 'warning';
}

/** Tín hiệu cần nhìn qua nhiều đợt. Điểm J đạt ngưỡng chỉ nhờ một kết quả
 * |z| ≥ 3 trong đợt thì chưa phải xu hướng (N-07): kết quả đó vẫn bắt buộc điều
 * tra vì không được chấp nhận, các mẫu khác của đợt thì không.
 * Phiếu ký trước 02/01/2027 chưa lưu `j_single` nên suy từ điểm J của chính mẫu. */
export function eqaChainSignals({ class: cls, trend }: Pick<EqaResultRow, 'class' | 'trend'>) {
  const single = trend?.j_single ?? (cls === 'rej' && !!trend && Math.abs(trend.j) <= 8);
  return (trend?.signals ?? []).filter((s): s is Exclude<typeof s, 'reject'> => s !== 'reject' && !(s === 'j_score' && single));
}

/** Tín hiệu hiện trên bảng và biểu đồ. Kết quả bị loại giữ đủ tín hiệu N-07;
 * mẫu khác của đợt không mang nhãn điểm J do riêng kết quả đó gây ra. */
export function eqaShownSignals(result: Pick<EqaResultRow, 'class' | 'trend'>) {
  return result.class === 'rej' ? result.trend?.signals ?? [] : eqaChainSignals(result);
}

/** Một hồ sơ NCE cần có: kết quả đứng tên hồ sơ và các mẫu cùng xét nghiệm
 * được xem xét chung trong hồ sơ đó. */
export interface EqaCaseGroup { lead: EqaResultRow; covers: EqaResultRow[] }

/** Chia các kết quả bắt buộc điều tra của MỘT đợt thành hồ sơ cần lập (N-09).
 * Kết quả không chấp nhận luôn có hồ sơ riêng. Tín hiệu qua nhiều đợt là vấn đề
 * của xét nghiệm trên máy đó, không phải của từng mẫu: các mẫu còn lại đi chung
 * một hồ sơ, hoặc đi cùng hồ sơ của mẫu bị loại đã mang chính tín hiệu chuỗi.
 * Hồ sơ đã lập riêng cho từng mẫu trước đây vẫn giữ nguyên. */
export function eqaCaseGroups(results: readonly EqaResultRow[], hasRecord: (result: EqaResultRow) => boolean): EqaCaseGroup[] {
  const byTest = new Map<string, EqaResultRow[]>();
  for (const r of results) {
    if (!eqaInvestigationReasons(r).required) continue;
    const list = byTest.get(r.test_id);
    if (list) list.push(r); else byTest.set(r.test_id, [r]);
  }
  return [...byTest.values()].flatMap(list => {
    const groups: EqaCaseGroup[] = list.filter(r => r.class === 'rej' || hasRecord(r)).map(lead => ({ lead, covers: [] }));
    const rest = list.filter(r => r.class !== 'rej' && !hasRecord(r))
      .sort((a, b) => Math.abs(b.z_official) - Math.abs(a.z_official) || a.sample.localeCompare(b.sample, 'vi'));
    if (!rest.length) return groups;
    const chain = groups.filter(({ lead }) => !!lead.trend?.unsuccessful || eqaChainSignals(lead).length > 0);
    const shared = chain.find(({ lead }) => hasRecord(lead)) ?? chain[0];
    if (shared) shared.covers = rest;
    else groups.push({ lead: rest[0], covers: rest.slice(1) });
    return groups;
  });
}

export function eqaInvestigationReasons(result: EqaResultRow): { required: boolean; reasons: string[] } {
  const reasons: string[] = [];
  if (result.class === 'rej') reasons.push('Kết quả không chấp nhận');
  if (result.trend?.unsuccessful) reasons.push('Không thành công qua các đợt');
  for (const signal of eqaChainSignals(result)) reasons.push(EQA_SIGNAL_LABEL[signal]);
  const required = reasons.length > 0;
  if (!required && result.class === 'warn') reasons.push('Cảnh báo đơn lẻ · xem xét trước khi quyết định điều tra');
  return { required, reasons };
}
