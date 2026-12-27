// Hành động khắc phục nhiều dòng và đánh giá hiệu lực (D-02, D-08).
// Mỗi hành động có người chịu trách nhiệm là một tài khoản, hạn, và chỉ hoàn
// thành được khi có bằng chứng. Đánh giá hiệu lực là bản ghi riêng, nhiều lần:
// "không hiệu quả" thì bổ sung hành động rồi đánh giá lại trong cùng hồ sơ.
import type { NceAction, NceActionKind, NceDossier, NceEffectivenessReview, NceValidation } from './types';
import { isOneOf, NCE_ACTION_KINDS, NCE_EFFECTIVENESS_RESULTS, NCE_RISK_LEVELS } from './types';
import { cleanDate, localDateOf, textLength } from './format';
import { nceRiskScore } from './tier';
import { riskClassificationProblem } from './risk-matrix';

export const NCE_ACTION_KIND_LABEL: Readonly<Record<NceActionKind, string>> = {
  corrective: 'Hành động khắc phục (loại bỏ nguyên nhân)',
  preventive: 'Phòng ngừa nguy cơ tương tự ở nơi khác',
  system_change: 'Thay đổi hệ thống (SOP, đào tạo, cấu hình)',
};

export interface NceActionDraft { kind: NceActionKind; description: string; ownerUserId: string; dueDate: string }

/** `detectedDate` là ngày phát hiện sự cố: hạn hành động không được trước đó. */
export function validateNceActionDraft(raw: unknown, detectedDate: string): NceValidation<NceActionDraft> {
  const input = raw && typeof raw === 'object' ? raw as Record<string, unknown> : {};
  if (!isOneOf(NCE_ACTION_KINDS, input.kind)) return { ok: false, code: 'invalid-kind', message: 'Chọn loại hành động.' };
  const description = String(input.description ?? '').trim().slice(0, 2000);
  if (description.length < 10) return { ok: false, code: 'missing-description', message: 'Mô tả hành động ít nhất 10 ký tự.' };
  const ownerUserId = String(input.ownerUserId ?? '').trim();
  if (!ownerUserId) return { ok: false, code: 'missing-owner', message: 'Chọn người chịu trách nhiệm hành động.' };
  const dueDate = cleanDate(input.dueDate);
  if (!dueDate) return { ok: false, code: 'invalid-due-date', message: 'Hạn hoàn thành hành động không hợp lệ.' };
  if (dueDate < detectedDate) return { ok: false, code: 'due-before-detected', message: 'Hạn hành động không được trước ngày phát hiện sự cố.' };
  return { ok: true, data: { kind: input.kind, description, ownerUserId, dueDate } };
}

export interface NceActionCompletion { doneAt: string; evidence: string }

export function validateNceActionCompletion(action: Pick<NceAction, 'status'>, raw: unknown, detectedDate: string, today: string): NceValidation<NceActionCompletion> {
  if (action.status !== 'open') return { ok: false, code: 'action-not-open', message: 'Hành động đã hoàn thành hoặc đã huỷ.' };
  return completionData(raw, detectedDate, today);
}

function completionData(raw: unknown, detectedDate: string, today: string): NceValidation<NceActionCompletion> {
  const input = raw && typeof raw === 'object' ? raw as Record<string, unknown> : {};
  const doneAt = cleanDate(input.doneAt);
  if (!doneAt) return { ok: false, code: 'invalid-done-date', message: 'Ngày hoàn thành không hợp lệ.' };
  if (doneAt < detectedDate || doneAt > today) return { ok: false, code: 'invalid-done-order', message: 'Ngày hoàn thành phải từ ngày phát hiện sự cố đến hôm nay.' };
  const evidence = String(input.evidence ?? '').trim().slice(0, 4000);
  if (evidence.length < 5) return { ok: false, code: 'missing-evidence', message: 'Ghi bằng chứng hoàn thành (mã phiếu, tài liệu, kết quả…), ít nhất 5 ký tự.' };
  return { ok: true, data: { doneAt, evidence } };
}

/** Đính chính giữ người thực hiện ban đầu. Ghi nhầm trạng thái thì mở lại
 * để xử lý tiếp, không sửa trực tiếp một hành động đã bị huỷ. */
export function validateCompletionCorrection(
  status: NceAction['status'], input: Record<string, unknown>, detectedDate: string, today: string,
): NceValidation<{ reason: string; completion: NceActionCompletion | null }> {
  if (status !== 'done') return { ok: false, code: 'action-not-done', message: 'Chỉ đính chính được hành động đã hoàn thành.' };
  const raw = input.correction;
  const correction = raw && typeof raw === 'object' ? raw as Record<string, unknown> : {};
  const reason = typeof correction.reason === 'string' ? correction.reason.trim().slice(0, 2000) : '';
  if (reason.length < 10) return { ok: false, code: 'action-correction-reason', message: 'Ghi lý do đính chính hành động (ít nhất 10 ký tự).' };
  if (correction.mode === 'reopen') return { ok: true, data: { reason, completion: null } };
  if (correction.mode !== 'correct') return { ok: false, code: 'action-correction-mode', message: 'Chọn cách đính chính hành động.' };
  const result = completionData(input, detectedDate, today);
  if (!result.ok) return result;
  return { ok: true, data: { reason, completion: result.data } };
}

export function validateNceActionCancel(action: Pick<NceAction, 'status'>, reason: unknown): NceValidation<{ reason: string }> {
  if (action.status !== 'open') return { ok: false, code: 'action-not-open', message: 'Chỉ huỷ được hành động chưa hoàn thành.' };
  const text = String(reason ?? '').trim().slice(0, 2000);
  return text.length < 10 ? { ok: false, code: 'missing-reason', message: 'Huỷ hành động phải ghi lý do (ít nhất 10 ký tự).' } : { ok: true, data: { reason: text } };
}

/** Ngày hoàn thành muộn nhất trong các hành động đã xong; rỗng nếu chưa có. */
export function latestActionDoneDate(actions: readonly Pick<NceAction, 'status' | 'doneAt'>[]): string {
  return actions.filter((action) => action.status === 'done' && action.doneAt).map((action) => localDateOf(action.doneAt)).sort().at(-1) ?? '';
}

export type NceEffectivenessDraft = Omit<NceEffectivenessReview, 'reviewerUserId' | 'basis'>;

/** D-08. So với đúng danh sách hành động đã chụp khi kết luận không
 * hiệu quả. Sửa tiêu chí, ghi thêm nhận xét hoặc huỷ hành động không đủ. */
export function effectivenessFollowupProblem(actions: readonly NceAction[], prior: readonly NceEffectivenessReview[], reviewedAt: string) {
  if (prior.some(review => review.reviewedAt > reviewedAt)) {
    return { code: 'review-before-previous', message: 'Ngày đánh giá mới không được trước lần đánh giá đã ghi. Giữ nguyên lịch sử khi bổ sung bằng chứng.' };
  }
  const failed = [...prior].reverse().find(review => review.result === 'ineffective');
  if (!failed) return null;
  let previous: Set<string> | undefined;
  try {
    const snapshot = JSON.parse(failed.basis);
    if (Array.isArray(snapshot.actions)) previous = new Set(snapshot.actions.map((a: unknown[]) => String(a[0])));
  } catch { /* Bản ghi cũ thiếu căn cứ, cần đối chiếu mốc tạo hành động. */ }
  const added = actions.some(action => action.kind === 'corrective' && action.status === 'done' &&
    (previous ? !previous.has(action.id) : !!failed.decidedAt && !!action.createdAt && action.createdAt > failed.decidedAt) &&
    localDateOf(action.doneAt) >= failed.reviewedAt && localDateOf(action.doneAt) <= reviewedAt);
  return added ? null : { code: 'review-new-action', message: 'Sau kết luận không hiệu quả, cần bổ sung và hoàn thành hành động khắc phục mới trước khi đánh giá lại.' };
}

/** Chốt tiêu chí, nguy cơ và hành động để sửa sau đó không kế thừa hiệu lực cũ. */
export function nceEffectivenessBasis(dossier: Pick<NceDossier, 'effectivenessCriteria' | 'actions' | 'riskSeverity' | 'riskProbability' | 'riskLevel' | 'riskBasis' | 'causeStatus' | 'causeCategory' | 'causeText' | 'causeCheckPlan' | 'lateEvidenceCount' | 'actionCorrectionCount'>): string {
  return JSON.stringify({
    ...(dossier.actionCorrectionCount ? { actionCorrectionCount: dossier.actionCorrectionCount } : {}),
    ...(dossier.lateEvidenceCount ? { lateEvidenceCount: dossier.lateEvidenceCount } : {}),
    criteria: dossier.effectivenessCriteria,
    risk: [dossier.riskSeverity, dossier.riskProbability, dossier.riskLevel, dossier.riskBasis],
    cause: [dossier.causeStatus, dossier.causeCategory, dossier.causeText, dossier.causeCheckPlan],
    actions: [...dossier.actions].sort((a, b) => a.id.localeCompare(b.id)).map((a) => [a.id, a.kind, a.description, a.ownerUserId, a.dueDate, a.status, a.doneAt, a.doneByUserId, a.evidence, a.cancelReason]),
  });
}

/** Điểm và mức phân loại là hai căn cứ độc lập theo ma trận SOP. */
export function residualRiskProblem(
  initial: Pick<NceDossier, 'riskSeverity' | 'riskProbability' | 'riskLevel' | 'riskMatrix'>,
  residual: Pick<NceEffectivenessReview, 'residualSeverity' | 'residualProbability' | 'residualLevel'>,
) {
  const mismatch = riskClassificationProblem(initial.riskMatrix, residual.residualSeverity, residual.residualProbability, residual.residualLevel);
  if (mismatch) return { code: 'residual-matrix', message: mismatch };
  const score = nceRiskScore(initial.riskSeverity, initial.riskProbability);
  if (score && nceRiskScore(residual.residualSeverity, residual.residualProbability) > score) {
    return { code: 'residual-above-initial', message: 'Điểm nguy cơ còn lại cao hơn ban đầu. Rà soát lại trước khi kết luận hiệu quả.' };
  }
  if (initial.riskLevel && residual.residualLevel && NCE_RISK_LEVELS.indexOf(residual.residualLevel) > NCE_RISK_LEVELS.indexOf(initial.riskLevel)) {
    return { code: 'residual-level-above-initial', message: 'Mức nguy cơ còn lại cao hơn ban đầu. Rà soát phân loại theo SOP trước khi kết luận hiệu quả.' };
  }
  return null;
}

/** Kiểm một lần đánh giá hiệu lực mới. Phải có tiêu chí đặt TRƯỚC (D-08,
 * NCE-PLAN bước 7), ít nhất một hành động khắc phục đã xong, và ngày đánh giá
 * không trước ngày hoàn thành hành động cuối. Kết luận "hiệu quả" phải đánh
 * giá lại nguy cơ theo cùng thang và không cao hơn nguy cơ ban đầu. */
export function validateNceEffectivenessReview(
  raw: unknown,
  dossier: Pick<NceDossier, 'effectivenessCriteria' | 'actions' | 'riskSeverity' | 'riskProbability' | 'riskLevel' | 'effectivenessReviews' | 'riskMatrix'>,
  today: string,
): NceValidation<NceEffectivenessDraft> {
  const input = raw && typeof raw === 'object' ? raw as Record<string, unknown> : {};
  if (textLength(dossier.effectivenessCriteria) < 10) return { ok: false, code: 'missing-criteria', message: 'Phải ghi tiêu chí đánh giá hiệu lực trước khi đánh giá.' };
  if (!dossier.actions.some((action) => action.kind === 'corrective' && action.status === 'done')) {
    return { ok: false, code: 'no-done-action', message: 'Chưa có hành động khắc phục nào hoàn thành để đánh giá hiệu lực.' };
  }
  if (!isOneOf(NCE_EFFECTIVENESS_RESULTS, input.result)) return { ok: false, code: 'invalid-result', message: 'Chọn kết luận hiệu lực.' };
  const reviewedAt = cleanDate(input.reviewedAt);
  const lastDone = latestActionDoneDate(dossier.actions);
  if (!reviewedAt || reviewedAt > today) return { ok: false, code: 'invalid-review-date', message: 'Ngày đánh giá không hợp lệ hoặc ở tương lai.' };
  if (reviewedAt < lastDone) return { ok: false, code: 'review-before-action', message: 'Ngày đánh giá không được trước ngày hoàn thành hành động cuối cùng.' };
  const followup = effectivenessFollowupProblem(dossier.actions, dossier.effectivenessReviews ?? [], reviewedAt);
  if (followup) return { ok: false, ...followup };
  const evidence = String(input.evidence ?? '').trim().slice(0, 4000);
  if (evidence.length < 10) return { ok: false, code: 'missing-evidence', message: 'Ghi bằng chứng đánh giá theo tiêu chí đã đặt (ít nhất 10 ký tự).' };
  const residualSeverity = Number(input.residualSeverity) || 0, residualProbability = Number(input.residualProbability) || 0;
  const residualLevel = isOneOf(NCE_RISK_LEVELS, input.residualLevel) ? input.residualLevel : '';
  const residualBasis = String(input.residualBasis ?? '').trim().slice(0, 2000);
  if (input.result === 'effective') {
    const residual = nceRiskScore(residualSeverity, residualProbability);
    if (!residual || !residualLevel || residualBasis.length < 5) return { ok: false, code: 'missing-residual', message: 'Kết luận hiệu quả phải đánh giá nguy cơ còn lại (mức độ, khả năng, phân loại và căn cứ).' };
    const problem = residualRiskProblem(dossier, { residualSeverity, residualProbability, residualLevel });
    if (problem) return { ok: false, ...problem };
  }
  return { ok: true, data: { result: input.result, evidence, reviewedAt, residualSeverity, residualProbability, residualLevel, residualBasis } };
}
