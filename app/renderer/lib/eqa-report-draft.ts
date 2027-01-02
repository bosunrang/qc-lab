// Bản nháp theo người dùng, phạm vi và bước xem xét; không sửa hồ sơ đã ký.
import type { EqaReportScope, EqaReportView, EqaReviewDraft, EqaReviewKind } from '../../shared/qc-api';

export function staleEqaDraft(draft: EqaReviewDraft, report: EqaReportView) {
  return draft.expectedFingerprint !== report.fingerprint || (draft.expectedReviewId ?? '') !== (report.reviews[0]?.id ?? '')
    || (draft.expectedEvidence !== undefined && draft.expectedEvidence !== report.evidence_key);
}

export function eqaReportDraftKey(userId: string, scope: EqaReportScope, kind: EqaReviewKind): string {
  return JSON.stringify([userId, scope.programId, scope.year, scope.roundId || '', scope.instrumentId || '', kind]);
}

/** Hồ sơ NCE đang liên kết với kết quả của phiếu, ghi sẵn để không phải gõ mã.
 * Chỉ dùng khi bước này chưa ký và người xem xét chưa chọn đề xuất khác. */
function linkedCar(report: EqaReportView): Pick<EqaReviewDraft, 'carDecision' | 'carReference'> | undefined {
  const carReference = report.investigation?.reference;
  return carReference ? { carDecision: 'recorded', carReference } : undefined;
}

export function initialEqaReportDraft(report: EqaReportView, kind: EqaReviewKind): EqaReviewDraft {
  const current = report.reviews.filter((r) => r.current);
  const previous = current.find((r) => r.kind === kind);
  const common = current[0];
  return {
    scope: report.scope, expectedFingerprint: report.fingerprint, expectedEvidence: report.evidence_key, expectedReviewId: report.reviews[0]?.id ?? '', kind,
    conclusion: previous?.conclusion || '', assessment: previous?.assessment || 'pending',
    receivedDate: current.find((r) => r.received_date)?.received_date || '',
    warningNote: previous?.warning_note || common?.warning_note || '',
    communication: common?.communication || '', communicationDate: common?.communication_date || '',
    carDecision: common?.car_decision || 'pending', carReference: common?.car_reference || '',
    ...(!previous && (common?.car_decision || 'pending') === 'pending' && linkedCar(report)),
    nextReviewDate: common?.next_review_date || '',
    alternatives: (previous?.alternatives || []).map((a) => ({ ...a })),
  };
}

/** Đối chiếu xong chỉ chuyển các trường còn áp dụng sang căn cứ mới.
 * Các lần ký cũ vẫn lấy nguyên nội dung từ bản chụp. */
export function rebaseEqaReportDraft(draft: EqaReviewDraft, report: EqaReportView): EqaReviewDraft {
  const missing = new Set(report.coverage.missing.map(t => t.test_id));
  return {
    ...draft, expectedFingerprint: report.fingerprint, expectedEvidence: report.evidence_key,
    expectedReviewId: report.reviews[0]?.id ?? '',
    warningNote: report.totals.warn ? draft.warningNote : '',
    ...((draft.carDecision || 'pending') === 'pending' && linkedCar(report)),
    alternatives: draft.kind === 'system_review' ? draft.alternatives.filter(a => missing.has(a.testId)) : [],
  };
}

export function sameEqaReportDraft(a: EqaReviewDraft, b: EqaReviewDraft): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}
