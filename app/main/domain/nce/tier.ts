// Phân tầng hồ sơ và nguy cơ (D-06, D-07).
//
// Nguy cơ = mức độ nghiêm trọng × khả năng xảy ra, mỗi trục 1–5 (ISO 22367:2020
// định nghĩa nguy cơ là kết hợp xác suất xảy ra tác hại và mức độ nghiêm trọng).
// Mức nguy cơ (thấp/trung bình/cao/nghiêm trọng) do người đánh giá chọn theo
// ma trận trong SOP và ghi căn cứ; app không tự đặt ngưỡng điểm vì chuẩn không
// quy định ngưỡng.
import { errorClass } from '../westgard-rules';
import type { NceDossier, NceMissing, NcePatientImpact, NceRunSnapshot, NceSource, NceValidation } from './types';
import { textLength } from './format';

export function nceRiskScore(severity: number, probability: number): number {
  const valid = (n: number) => Number.isInteger(n) && n >= 1 && n <= 5;
  return valid(severity) && valid(probability) ? severity * probability : 0;
}

/** Chỉ đính chính một quyết định nhập nhầm mới gỡ căn cứ tương ứng.
 * Việc hoàn thành sửa báo cáo không xoá sự kiện đã ảnh hưởng bệnh nhân. */
export function uncorrectedPatientImpacts<T extends { decisionId?: string; outcome?: string; correctsDecisionId?: string; correctionReason?: string }>(impacts: readonly T[]): T[] {
  const pending = new Set<T>();
  for (const impact of impacts) {
    if (impact.outcome === 'reported_corrected') pending.add(impact);
    else if (impact.correctsDecisionId && textLength(impact.correctionReason) >= 10) {
      for (const previous of pending) if (previous.decisionId === impact.correctsDecisionId) pending.delete(previous);
    }
  }
  return [...pending];
}

export function validateImpactCorrection(
  input: Record<string, unknown>, previous: readonly NcePatientImpact[],
): NceValidation<Pick<NcePatientImpact, 'correctsDecisionId' | 'correctionReason'>> {
  if (!input.correctsDecisionId && !input.correctionReason) return { ok: true, data: {} };
  const correctsDecisionId = input.correctsDecisionId;
  if (typeof correctsDecisionId !== 'string' || !correctsDecisionId || input.outcome === 'reported_corrected'
    || !uncorrectedPatientImpacts(previous).some(p => p.decisionId === correctsDecisionId)) {
    return { ok: false, code: 'invalid-impact-correction', message: 'Chọn quyết định ghi nhầm có kết quả bị ảnh hưởng và chưa được đính chính trong hồ sơ này.' };
  }
  const correctionReason = typeof input.correctionReason === 'string' ? input.correctionReason.trim().slice(0, 2000) : '';
  if (correctionReason.length < 10) return { ok: false, code: 'missing-impact-correction-reason', message: 'Ghi căn cứ đính chính quyết định nhập nhầm (ít nhất 10 ký tự).' };
  return { ok: true, data: { correctsDecisionId, correctionReason } };
}

/** Lý do bắt buộc tầng `capa`. Rỗng thì được chọn `low` (kèm lý do). */
type NceTierEvidence = Pick<NceDossier, 'linkedRepeat' | 'riskLevel' | 'patientImpacts' | 'runs' | 'causeStatus' | 'source' | 'recurrence' | 'effectivenessReviews'>;

export function nceCapaTriggers(dossier: NceTierEvidence): NceMissing[] {
  const triggers: NceMissing[] = [];
  if (dossier.riskLevel && dossier.riskLevel !== 'low') triggers.push({ code: 'risk', message: 'mức nguy cơ ban đầu từ trung bình trở lên' });
  if (uncorrectedPatientImpacts(dossier.patientImpacts).length) triggers.push({ code: 'patient', message: 'kết quả bệnh nhân đã trả bị ảnh hưởng' });
  if (dossier.linkedRepeat || dossier.runs.some((run) => run.role === 'repeat_reject' && !run.snapshot?.correctedEntry)) triggers.push({ code: 'repeat', message: 'QC tiếp tục bị loại sau xử lý tức thời' });
  if (dossier.causeStatus === 'undetermined') triggers.push({ code: 'cause', message: 'chưa xác định được nguyên nhân' });
  if (dossier.source === 'eqa') triggers.push({ code: 'eqa', message: 'ngoại kiểm không đạt' });
  if (dossier.recurrence) triggers.push({ code: 'recurrence', message: 'sự cố tái diễn trong cửa sổ theo dõi' });
  if (dossier.effectivenessReviews?.some(review => review.result === 'ineffective') && dossier.effectivenessReviews.at(-1)?.result !== 'effective') {
    triggers.push({ code: 'ineffective', message: 'kết luận không hiệu quả chưa được khắc phục và đánh giá lại' });
  } else if (dossier.effectivenessReviews?.at(-1)?.result === 'extend') {
    triggers.push({ code: 'extend', message: 'chưa đánh giá lại sau yêu cầu theo dõi thêm' });
  }
  return triggers;
}

/** Tầng đã chọn có hợp với các tiêu chí kích hoạt không. */
export function nceTierMissing(dossier: NceTierEvidence & Pick<NceDossier, 'tier' | 'tierReason'>): NceMissing[] {
  if (!dossier.tier) return [{ code: 'tier', message: 'Chưa phân tầng hồ sơ (xử lý nhanh hay CAPA).' }];
  if (dossier.tier === 'capa') return [];
  const triggers = nceCapaTriggers(dossier);
  if (triggers.length) return [{ code: 'tier-capa-required', message: `Hồ sơ phải xử lý theo CAPA vì ${triggers.map((t) => t.message).join('; ')}.` }];
  return textLength(dossier.tierReason) < 10 ? [{ code: 'tier-reason', message: 'Chọn xử lý nhanh phải ghi lý do không cần RCA/CAPA (ít nhất 10 ký tự).' }] : [];
}

/** Loại sai số (SE/RE) của một hồ sơ, đọc từ luật của các điểm bị LOẠI trong
 * lần chạy khởi đầu (luật cảnh báo đi kèm không quyết định loại sai số). */
export function nceErrorClass(runs: readonly { role: string; snapshot: NceRunSnapshot }[]): 'SE' | 'RE' | '' {
  const trigger = runs.find((run) => run.role === 'trigger');
  if (!trigger) return '';
  const ids = trigger.snapshot.supplementalPointIds;
  return errorClass(trigger.snapshot.points.filter(point => !point.voided && point.verdict === 'rej'
    && (!ids || ids.includes(point.pointId))).flatMap(point => [...(point.rejectRules ?? point.rules)]));
}

export interface NceRecurrenceCandidate { id: string; testId: string | null; source: NceSource; errorClass: string; detectedDate: string; cancelled: boolean }

export function nearbyIncidents<T extends NceRecurrenceCandidate>(current: NceRecurrenceCandidate, others: readonly T[], windowDays: number): T[] {
  if (!current.testId || !current.errorClass) return [];
  const end = Date.parse(`${current.detectedDate}T00:00:00Z`);
  const start = end - windowDays * 86400000;
  return others.filter(other => {
    if (other.id === current.id || other.cancelled || other.testId !== current.testId || !other.errorClass) return false;
    const at = Date.parse(`${other.detectedDate}T00:00:00Z`);
    return Number.isFinite(at) && at >= start && at <= end;
  });
}

/** Có hồ sơ khác (không huỷ) cùng xét nghiệm, cùng loại sai số, phát hiện
 * trong `windowDays` ngày trước hồ sơ đang xét. Thiếu xét nghiệm hoặc loại sai
 * số thì không kết luận tái diễn (không đoán). */
export function nceIsRecurrence(current: NceRecurrenceCandidate, others: readonly NceRecurrenceCandidate[], windowDays: number): boolean {
  return nearbyIncidents(current, others, windowDays).some(other => other.errorClass === current.errorClass);
}
