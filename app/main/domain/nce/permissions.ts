// Quyền nghiệp vụ của hồ sơ NCE (D-09, kế hoạch mục 6). Main gọi các hàm này
// trong cổng quyền của `writeCommand()`; renderer chỉ dùng để ẩn/hiện nút.
//
// - Ghi nội dung hồ sơ: mọi tài khoản có quyền ghi (`canWriteRole`).
// - Cho chạy lại: capability `nce.release`.
// - Duyệt, trả lại: capability `nce.approve`; người duyệt phải độc lập.
// Quản trị viên mặc nhiên có cả hai capability.
import { canWriteRole, roleOf } from '../page-roles';
import { uncorrectedPatientImpacts } from './tier';
import type { NceCapability, NceDossier } from './types';
import { isOneOf, NCE_CAPABILITIES } from './types';

export interface NceActorLike { userId: string; role: string; capabilities?: readonly string[] }

export type NceDecision = { ok: true } | { ok: false; code: string; message: string };

const ALLOW: NceDecision = { ok: true };

/** Đọc `users.capabilities_json`; mã lạ bị bỏ, JSON hỏng coi như không có quyền. */
export function parseNceCapabilities(json: unknown): NceCapability[] {
  try {
    const raw = typeof json === 'string' ? JSON.parse(json || '[]') : json;
    return Array.isArray(raw) ? [...new Set(raw.filter((value): value is NceCapability => isOneOf(NCE_CAPABILITIES, value)))] : [];
  } catch { return []; }
}

export function hasNceCapability(actor: NceActorLike, capability: NceCapability): boolean {
  if (roleOf(actor.role) === 'admin') return true;
  return canWriteRole(actor.role) && (actor.capabilities ?? []).includes(capability);
}

export function canWriteNce(actor: NceActorLike): NceDecision {
  return canWriteRole(actor.role) ? ALLOW : { ok: false, code: 'forbidden', message: 'Bạn không có quyền sửa hồ sơ NCE.' };
}

export function canReleaseNce(actor: NceActorLike): NceDecision {
  return hasNceCapability(actor, 'nce.release') ? ALLOW
    : { ok: false, code: 'forbidden-release', message: 'Bạn chưa được cấp quyền cho phép hoạt động trở lại (nce.release).' };
}

/** Nộp duyệt là việc của người phụ trách hoặc người báo cáo. */
export function canSubmitNce(actor: NceActorLike, dossier: Pick<NceDossier, 'ownerUserId' | 'reportedByUserId'>): NceDecision {
  const denied = canWriteNce(actor); if (!denied.ok) return denied;
  return actor.userId === dossier.ownerUserId || actor.userId === dossier.reportedByUserId ? ALLOW
    : { ok: false, code: 'forbidden-submit', message: 'Chỉ người phụ trách hoặc người báo cáo được nộp duyệt hồ sơ.' };
}

/** Huỷ (chỉ khi còn `open`): người báo cáo, người phụ trách hoặc người có quyền duyệt. */
export function canCancelNce(actor: NceActorLike, dossier: NceDossier): NceDecision {
  const denied = canWriteNce(actor); if (!denied.ok) return denied;
  const approver = hasNceCapability(actor, 'nce.approve');
  if (!approver && actor.userId !== dossier.ownerUserId && actor.userId !== dossier.reportedByUserId) {
    return { ok: false, code: 'forbidden-cancel', message: 'Chỉ người báo cáo, người phụ trách hoặc người duyệt được huỷ hồ sơ.' };
  }
  if (dossier.release) return { ok: false, code: 'cancel-after-release', message: 'Không thể huỷ hồ sơ từng cho phép hoạt động trở lại.' };
  if (uncorrectedPatientImpacts(dossier.patientImpacts).length) {
    return { ok: false, code: 'cancel-patient-impact', message: 'Không thể huỷ hồ sơ có kết quả đã trả bị ảnh hưởng. Tiếp tục xử lý CAPA hoặc đính chính quyết định nếu đã nhập nhầm.' };
  }
  // Hồ sơ gắn kết quả ngoại kiểm được tự xếp CAPA ngay khi lập. Khi chưa ghi
  // gì, tầng này chưa phải nghĩa vụ do người đánh giá đặt ra: người có quyền
  // duyệt vẫn huỷ được hồ sơ lập nhầm và kết quả đó lập lại được hồ sơ khác.
  const autoCapa = !!dossier.eqaLinked && !dossier.causeStatus && !dossier.patientImpacts.length
    && !dossier.technicalAssessments.length && dossier.actions.every(a => a.status === 'cancelled');
  if ((dossier.tier === 'capa' && !autoCapa) || dossier.unconfirmedCapaDowngrade || dossier.effectivenessReviews.length
    || dossier.actions.some(a => a.status === 'done') || (dossier.riskLevel && dossier.riskLevel !== 'low')) {
    return { ok: false, code: 'cancel-capa', message: 'Không thể huỷ hồ sơ còn nghĩa vụ CAPA hoặc đã có hành động hoàn thành. Rà soát và xử lý các nội dung đã ghi.' };
  }
  if (!approver && (dossier.patientImpacts.length || dossier.technicalAssessments.length || dossier.actions.some(a => a.status === 'open')
    || dossier.causeStatus === 'undetermined' || dossier.actionCorrectionCount
    || dossier.runs.some(r => r.role === 'repeat_reject') || dossier.source === 'eqa' || dossier.recurrence)) {
    return { ok: false, code: 'cancel-needs-approval', message: 'Hồ sơ đã có nội dung cần đối chiếu. Chỉ người có quyền duyệt mới được huỷ khi xác định lập nhầm.' };
  }
  return ALLOW;
}

/** Bàn giao cho người khác và đổi hạn thuần tuý không phải quyết định chuyên môn. */
const PROFESSIONAL_FIELDS = new Set([
  'eqaTest', 'scopeTests', 'description', 'correction', 'holdResults', 'phase', 'containmentNote', 'occurredNote', 'detectedAt', 'checklist', 'technicalDraft',
  'tier', 'tierReason', 'riskSeverity', 'riskProbability', 'riskLevel', 'riskBasis', 'causeStatus', 'causeCategory',
  'causeText', 'causeCheckPlan', 'effectivenessCriteria',
]);
export function nceContentRevision(changes: Record<string, unknown>): boolean {
  return Object.entries(changes).some(([key, pair]) => {
    if (PROFESSIONAL_FIELDS.has(key)) return true;
    if (!key.startsWith('action:') || !Array.isArray(pair)) return false;
    const [before, after] = pair;
    return !before || !after || key.endsWith(':amend') || before.kind !== after.kind || before.description !== after.description;
  });
}

export function canReturnNce(actor: NceActorLike): NceDecision {
  return hasNceCapability(actor, 'nce.approve') ? ALLOW
    : { ok: false, code: 'forbidden-approve', message: 'Bạn chưa được cấp quyền duyệt hồ sơ NCE (nce.approve).' };
}

/** Những vai trò của một người trong hồ sơ làm họ mất tính độc lập khi duyệt. */
type NceParticipants = Pick<NceDossier, 'reportedByUserId' | 'ownerUserId' | 'release' | 'actions' | 'technicalAssessments' | 'evidenceConfirmers'
  | 'patientImpacts' | 'effectivenessReviews' | 'containmentConfirmers' | 'checklistConfirmers' | 'previousSubmitters' | 'capaCorrectors'
  | 'previousOwners' | 'previousActionOwners' | 'contentAuthors' | 'previousReleasers'>;

export function nceParticipantRoles(userId: string, dossier: NceParticipants): string[] {
  if (!userId) return [];
  const roles: string[] = [];
  if (dossier.reportedByUserId === userId) roles.push('người báo cáo');
  if (dossier.ownerUserId === userId) roles.push('người phụ trách');
  else if (dossier.previousOwners?.includes(userId)) roles.push('người từng phụ trách hồ sơ');
  if (dossier.contentAuthors?.includes(userId)) roles.push('người ghi nội dung chuyên môn');
  if (dossier.previousSubmitters?.includes(userId)) roles.push('người đã nộp duyệt');
  if (dossier.release?.actorUserId === userId || dossier.previousReleasers?.includes(userId)) roles.push('người cho chạy lại');
  if (dossier.evidenceConfirmers?.includes(userId)) roles.push('người bổ sung hoặc xác nhận lại bằng chứng QC');
  if (dossier.containmentConfirmers?.includes(userId)) roles.push('người xác nhận lại phạm vi kiểm soát');
  if (dossier.checklistConfirmers?.includes(userId)) roles.push('người xác nhận lại kiểm tra nhanh');
  if (dossier.capaCorrectors?.includes(userId)) roles.push('người đính chính phân tầng CAPA');
  if (dossier.actions.some((action) => action.status === 'done' && action.doneByUserId === userId)) roles.push('người hoàn thành hành động');
  // Người khác có thể bấm ghi hoàn thành hộ, nên xét cả người được giao.
  else if (dossier.actions.some((action) => action.status !== 'cancelled' && action.ownerUserId === userId)) roles.push('người được giao hành động');
  else if (dossier.previousActionOwners?.includes(userId)) roles.push('người từng được giao hành động');
  if (dossier.technicalAssessments.some((assessment) => assessment.actorUserId === userId)) roles.push('người xác minh kỹ thuật');
  if (dossier.patientImpacts.some((impact) => impact.actorUserId === userId)) roles.push('người đánh giá ảnh hưởng bệnh nhân');
  if (dossier.effectivenessReviews.some((review) => review.reviewerUserId === userId)) roles.push('người đánh giá hiệu lực');
  return roles;
}

/** Ngoại lệ phân tách nhiệm vụ cho đơn vị ít người — mặc định tắt; bật phải
 * có mã SOP (cấu hình `app_meta`). */
export interface NceSeparationException { enabled: boolean; sopRef: string }

export type NceApprovalDecision = { ok: true; usedException: boolean; conflicts: string[] } | { ok: false; code: string; message: string };

export function canApproveNce(
  actor: NceActorLike,
  dossier: NceParticipants,
  exception: NceSeparationException = { enabled: false, sopRef: '' },
): NceApprovalDecision {
  const denied = canReturnNce(actor); if (!denied.ok) return denied;
  const conflicts = nceParticipantRoles(actor.userId, dossier);
  if (!conflicts.length) return { ok: true, usedException: false, conflicts };
  if (exception.enabled && exception.sopRef.trim()) return { ok: true, usedException: true, conflicts };
  return { ok: false, code: 'not-independent', message: `Người duyệt phải độc lập; bạn là ${conflicts.join(', ')} của hồ sơ này.` };
}
