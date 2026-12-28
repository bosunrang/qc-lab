// Số liệu gợi ý cho bước "Xác minh kỹ thuật IQC" (D-18, D-20), tính từ dữ
// liệu QC mà app đã có — đánh giá giao diện 09/11/2026: trước đây người dùng
// phải gõ tay đơn vị, TEa, nguồn TEa, Bias ổn định, Bias lúc sự cố, SD, nguồn
// SD, độ phân tán và cỡ mẫu, trong khi chính app đang dùng các số đó để đánh
// giá Westgard và Sigma.
//
// Khi ghi tự động, đối chiếu lại số điểm và độ phân tán. Các đại lượng dùng đơn vị %
// so với Mean đích (Bias% = (giá trị − Mean)/Mean × 100, SD tính thành CV%),
// để TEa%, Bias% và CV% cùng đơn vị như công thức ΔSEcrit, SEobs, ΔREcrit.
//
// Định nghĩa:
// - Giai đoạn ổn định: tối đa `STABLE_POINTS` điểm gần nhất của đúng mức + lô,
//   thuộc lần chạy được chấp nhận trước lần đầu của chuỗi vi phạm (D-22).
// - Đủ STABLE_POINTS mới điền Bias nền. Trung bình của nhóm ít điểm hơn
//   chỉ để tham khảo, không dùng tự động khi tính ngưỡng.
// - Bias lúc sự cố: trung bình Bias% các điểm từ lần đầu chuỗi vi phạm tới
//   lần khởi đầu.
// - SD: CV% quan sát của giai đoạn ổn định khi đủ 20 điểm (CLSI C24); thiếu
//   thì dùng CV% của Mean/SD đích lúc sự cố và ghi rõ nguồn.
// - Cỡ mẫu và SD mẫu của Bias% dùng cùng nhóm điểm sự cố, tối thiểu hai điểm.
import type { NceTechnicalPrefillView } from '../../../shared/qc-api';
import { sha256Hex } from '../sha256';
import { viDate } from '../local-date';

export type { NceTechnicalPrefillView };

export const STABLE_POINTS = 20;

/** Dữ liệu chỉ xác định điều kiện thiếu điểm. Việc lô mới có thuộc SOP
 * thay thế hay không phải được người phụ trách xác nhận riêng. */
export function canReviewNewLot(p: NceTechnicalPrefillView | null): p is NceTechnicalPrefillView {
  return !!p?.evidenceKey && !p.triggerVoided && !!p.lot?.trim() && p.stableBias == null
    && Number.isInteger(p.stableCount) && p.stableCount >= 0 && p.stableCount < STABLE_POINTS;
}

export function newLotContext(p: NceTechnicalPrefillView): string {
  return `Mức ${p.level} · Lô ${p.lot} · ${p.stableCount}/${STABLE_POINTS} điểm QC nền`;
}

export interface PrefillPoint { val: number; mean: number | null; sd: number | null }

export function biasPercent(point: PrefillPoint): number | null {
  if (point.mean == null || !Number.isFinite(point.mean) || point.mean === 0 || !Number.isFinite(point.val)) return null;
  const bias = (point.val - point.mean) * 100 / Math.abs(point.mean);
  return Number.isFinite(bias) ? bias : null;
}

function average(values: readonly number[]): number | null {
  return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
}

function sampleSd(values: readonly number[]): number | null {
  if (values.length < 2) return null;
  const mean = average(values)!;
  return Math.sqrt(values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / (values.length - 1));
}

/** Sai số tổng có thể gặp lúc sự cố (%), để so với TEa. Dùng chung khi chọn
 * mức QC và khi tính tín hiệu.
 * - Hỗn hợp: |Bias sự cố| cộng 1,65 lần phần lớn hơn giữa SD và độ phân tán.
 * - Hai vế còn lại đo từ Bias ổn định, giữ tín hiệu khớp với cặp
 *   SEobs/ΔSEcrit và REobs/ΔREcrit đang hiển thị (D-20). */
export function incidentTotalError(v: { stableBias: number | null; incidentBias: number; sd: number; observedDispersion: number | null }): number {
  const stable = v.stableBias ?? 0, dispersion = v.observedDispersion ?? 0;
  return Math.max(
    Math.abs(v.incidentBias) + 1.65 * Math.max(v.sd, dispersion),
    Math.abs(stable) + Math.abs(v.incidentBias - stable) + 1.65 * v.sd,
    Math.abs(stable) + 1.65 * dispersion,
  );
}

/** Lưu ý về độ tin cậy của số liệu, không chặn ghi. Mốc 20 điểm dùng chung với
 * SD nền. Chưa có Bias ổn định thì chỉ xét TEa với SD. */
export function technicalCautions(v: {
  tea?: number | null; sd?: number | null; stableBias?: number | null; sampleCount?: number | null; incidentBiasCount?: number | null;
}): string[] {
  const cautions: string[] = [];
  if (v.tea != null && v.tea > 0 && v.sd != null && v.sd > 0
    && v.tea - Math.abs(v.stableBias ?? 0) - 1.65 * v.sd <= 4 * Number.EPSILON * v.tea) {
    cautions.push('ΔSEcrit không lớn hơn 0: phương pháp chưa đạt TEa ngay cả khi ổn định, nên mọi sự cố đều vượt ngưỡng. Kiểm tra lại TEa và SD.');
  }
  if (v.incidentBiasCount === 1) cautions.push('Bias lúc sự cố là độ lệch của 1 điểm QC, chưa phải ước lượng Bias.');
  if (v.sampleCount != null && v.sampleCount >= 2 && v.sampleCount < STABLE_POINTS) {
    cautions.push(`Độ phân tán tính từ ${v.sampleCount} điểm, dưới ${STABLE_POINTS} điểm nên độ tin cậy thấp.`);
  }
  return cautions;
}

/** Tỷ lệ sai số tổng trên TEa. Thiếu số liệu thì trả null, không suy đoán. */
export function teaUsage(p: NceTechnicalPrefillView): number | null {
  if (p.tea == null || p.tea <= 0 || p.sd == null || p.incidentBias == null) return null;
  return incidentTotalError({ ...p, sd: p.sd, incidentBias: p.incidentBias }) / p.tea;
}

/** Tính lại trên máy chính khi ghi và kiểm duyệt. Chỉ dùng nhóm xác minh
 * cho độ phân tán, không thay Bias của chuỗi gây sự cố. */
export function verificationGroup(p: NceTechnicalPrefillView | null, from?: string, to?: string) {
  if (!p?.verificationPoints || p.triggerVoided || p.sampleCount != null) return null;
  const first = p.verificationPoints.findIndex(point => point.id === from);
  const last = p.verificationPoints.findIndex(point => point.id === to);
  if (first < 0 || last <= first) return null;
  const points = p.verificationPoints.slice(first, last + 1);
  const sd = sampleSd(points.map(point => point.bias));
  if (sd == null || !Number.isFinite(sd)) return null;
  const label = (v: typeof points[number]) => `${viDate(v.date)} lần ${v.runId || '—'}`;
  const end = points.at(-1)!;
  return { sampleCount: points.length, observedDispersion: sd, ids: points.map(v => v.id),
    verificationFrom: points[0].id, verificationTo: end.id,
    verificationEnd: { date: end.date, runId: end.runId }, verificationKey: sha256Hex(JSON.stringify(points)),
    dispersionSource: `QC xác minh · M${p.level} · Lô ${p.lot} · ${label(points[0])} đến ${label(end)} · SD của Bias% từ ${points.length} điểm` };
}

export function computeTechnicalPrefill(input: {
  level: number; lot: string;
  /** Điểm của giai đoạn ổn định, cũ → mới (hàm tự lấy `STABLE_POINTS` điểm cuối). */
  stable: readonly PrefillPoint[];
  /** Điểm từ lần đầu chuỗi vi phạm tới lần khởi đầu. */
  incident: readonly PrefillPoint[];
  /** Mean/SD đích của mức lúc sự cố (điểm khởi đầu). */
  target: { mean: number | null; sd: number | null };
  tea: number | null; teaSource: string;
}): NceTechnicalPrefillView {
  const notes: string[] = [];
  const stablePoints = input.stable.slice(-STABLE_POINTS);
  const stableBiases = stablePoints.map(biasPercent).filter((value): value is number => value != null);
  const incidentBiases = input.incident.map(biasPercent).filter((value): value is number => value != null);
  const enoughBaseline = stableBiases.length === STABLE_POINTS;
  const baseline = average(stableBiases);
  const stableBias = enoughBaseline ? baseline : null;
  const provisionalBias = enoughBaseline ? null : baseline;
  const incidentBias = average(incidentBiases);

  let sd: number | null = null, sdSource = '';
  const observedCv = enoughBaseline ? sampleSd(stableBiases) : null;
  if (observedCv != null && observedCv > 0) {
    sd = observedCv;
    sdSource = `CV% quan sát của ${stableBiases.length} điểm được chấp nhận trước sự cố (mức ${input.level}, lô ${input.lot})`;
  } else if (input.target.mean != null && input.target.sd != null && input.target.mean !== 0 && input.target.sd > 0) {
    sd = input.target.sd / Math.abs(input.target.mean) * 100;
    sdSource = `CV% của Mean/SD đích mức ${input.level}, lô ${input.lot} (Mean ${input.target.mean}, SD ${input.target.sd})`;
    notes.push(stableBiases.length < STABLE_POINTS
      ? `Chưa đủ ${STABLE_POINTS} điểm QC ổn định, đang dùng SD đích.`
      : 'SD quan sát bằng 0, đang dùng SD đích.');
  } else {
    notes.push('Chưa có Mean/SD đích hợp lệ để tính SD.');
  }

  const incidentSd = sampleSd(incidentBiases);
  if (incidentSd == null) notes.push(`Có ${incidentBiases.length} điểm QC hợp lệ trong chuỗi sự cố. Cần ít nhất 2 điểm để tính độ phân tán.`);
  if (provisionalBias != null) notes.push(`Có ${stableBiases.length}/${STABLE_POINTS} điểm QC nền. Bias tạm tính chỉ để tham khảo. Nếu là lô mới, có thể chọn đánh giá theo SOP thay thế.`);
  else if (stableBias == null) notes.push('Chưa có dữ liệu tính Bias ổn định.');
  if (input.tea == null) notes.push('Chưa thiết lập TEa vận hành.');

  return {
    level: input.level, lot: input.lot, unit: '%',
    tea: input.tea, teaSource: input.tea == null ? '' : input.teaSource,
    // Giá trị điền sẵn cũng là đầu vào tính ngưỡng, chỉ rút gọn khi hiển thị.
    stableBias, provisionalBias, incidentBias, sd,
    sdSource,
    observedDispersion: incidentSd,
    sampleCount: incidentSd == null ? null : incidentBiases.length,
    stableCount: stableBiases.length,
    incidentCount: incidentBiases.length,
    notes,
  };
}
