// Dùng cùng tiêu chí trước khi mở hộp xác nhận và khi ghi quyết định ký.
// Luôn kiểm lại trên dữ liệu và ngày làm việc tại máy chủ.
import type { EqaCoverageAlternative, EqaReportView, EqaReviewDraft, EqaReviewKind, IpcResult } from '../../../shared/qc-api';
import { validLocalDate } from '../local-date';
import { EQA_ASSESSMENT_LABELS, EQA_CAR_LABELS, EQA_PAPER_LIMITS, usesCarReference } from './report-form';
import { eqaReviewDateError } from './report-source';

type ReviewInput = { [K in keyof EqaReviewDraft]?: unknown };
type Review = { draft: EqaReviewDraft; preliminaryId?: string };
const fail = (code: string, message: string): IpcResult<Review> => ({ ok: false, error: { code, message } });
const validDate = (v: unknown): v is string => typeof v === 'string' && !!validLocalDate(v);
const hasChoice = <T extends object>(labels: T, v: unknown): v is keyof T =>
  typeof v === 'string' && Object.hasOwn(labels, v);
const isReviewKind = (kind: unknown): kind is EqaReviewKind =>
  kind === 'system_review' || kind === 'preliminary_review' || kind === 'analysis_review';

/** Nêu vài mục đầu và số mục còn lại, để lời báo vừa hộp thoại. */
const shortList = (items: readonly string[], max = 3, separator = '; ') =>
  items.slice(0, max).join(separator) + (items.length > max ? ` và ${items.length - max} mục khác` : '');

export const ALTERNATIVE_FIELDS = { method: 'Phương pháp thay thế', reason: 'Lý do', result: 'Kết quả' } as const;
export const ALTERNATIVE_KEYS = Object.keys(ALTERNATIVE_FIELDS) as (keyof typeof ALTERNATIVE_FIELDS)[];
export const ALTERNATIVE_LIMIT = 2000;

export function validAlternative(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length >= 3 && value.length <= ALTERNATIVE_LIMIT;
}

export function parseEqaReview(report: EqaReportView, data: ReviewInput, today: string): IpcResult<Review> {
  if (!report.totals.total) return fail('empty', 'Chưa có kết quả ngoại kiểm trong phạm vi đã chọn để xem xét.');
  if (typeof data.expectedFingerprint !== 'string' || data.expectedFingerprint !== report.fingerprint) return fail('stale', 'Dữ liệu đã thay đổi. Tải lại báo cáo trước khi ký.');
  if (data.expectedEvidence !== report.evidence_key) return fail('stale', 'Căn cứ nội kiểm, TEa hoặc hồ sơ khắc phục đã thay đổi. Đối chiếu lại phiếu trước khi ký.');
  const expectedReviewId = report.reviews[0]?.id ?? '';
  if ((data.expectedReviewId ?? '') !== expectedReviewId) return fail('stale', 'Đã có lần ký mới. Đối chiếu lại phiếu trước khi ký.');
  const kind = data.kind;
  if (!isReviewKind(kind) || (!!report.scope.roundId === (kind === 'system_review'))) return fail('kind', 'Loại xem xét không phù hợp với phạm vi báo cáo.');
  // Việc phải làm xong ở nơi khác: báo ngay, không trộn với các ô còn thiếu.
  const preliminaryId = kind === 'analysis_review' ? report.reviews.find(r => r.kind === 'preliminary_review' && r.current)?.id : undefined;
  if (kind === 'analysis_review' && !preliminaryId) return fail('preliminary', 'Cần ký xem xét sơ khởi trên dữ liệu hiện hành trước khi ký phân tích.');
  if (kind === 'system_review' && report.unsigned_rounds?.length) {
    return fail('unsigned-rounds', `Còn ${report.unsigned_rounds.length} đợt chưa ký đủ sơ khởi và phân tích: ${shortList(report.unsigned_rounds)}. Ký các đợt này trước khi ký phiếu hệ thống.`);
  }
  // Mọi kết quả thuộc diện bắt buộc điều tra phải có hồ sơ NCE trước kết luận
  // cuối (N-08, N-09). Bước sơ khởi vẫn ký được trong lúc đang lập hồ sơ.
  const unlinked = report.investigation?.unlinked ?? [];
  if (kind !== 'preliminary_review' && unlinked.length) {
    return fail('investigation', `Còn ${unlinked.length} kết quả bắt buộc điều tra chưa có hồ sơ khắc phục: ${shortList(unlinked)}. Lập hồ sơ ở tab Khắc phục trước khi ký.`);
  }

  // Các ô được kiểm theo thứ tự trên màn hình và báo cùng lúc.
  const issues: { code: string; label: string; message: string }[] = [];
  const issue = (code: string, label: string, message: string) => { issues.push({ code, label, message }); };
  const received = data.receivedDate, communicationDate = data.communicationDate === undefined ? '' : data.communicationDate;
  const communicationValid = communicationDate === '' || (validDate(communicationDate) && communicationDate <= today);
  const dateIssue = report.scope.roundId && validDate(received)
    ? eqaReviewDateError(report.rounds[0], received, communicationValid ? communicationDate as string : '') : null;
  if (report.scope.roundId) {
    if (!validDate(received) || received > today) issue('receivedDate', 'Ngày nhận báo cáo', 'Chọn ngày nhận báo cáo hợp lệ, không sau hôm nay.');
    else if (dateIssue?.code === 'receivedDate') issue('receivedDate', 'Ngày nhận báo cáo', dateIssue.message);
  }
  if (data.assessment !== undefined && !hasChoice(EQA_ASSESSMENT_LABELS, data.assessment)) issue('assessment', 'Đánh giá', 'Chọn kết luận đánh giá hợp lệ.');
  const lengthIssue = (key: 'conclusion' | 'communication', label: string) => {
    const value = data[key];
    if (typeof value !== 'string' || value.trim().length < 10 || value.length > EQA_PAPER_LIMITS[key]) issue(key, label, `${label}: ghi từ 10 đến ${EQA_PAPER_LIMITS[key]} ký tự.`);
  };
  lengthIssue('conclusion', kind === 'preliminary_review' ? 'Nhận xét sơ khởi' : 'Nhận định và hướng xử lý');
  if (typeof data.warningNote !== 'string' || data.warningNote.length > EQA_PAPER_LIMITS.warningNote
    || (report.totals.warn > 0 && data.warningNote.trim().length < 10)) {
    issue('warningNote', 'Xử lý cảnh báo', `Xử lý cảnh báo: ghi cách xử lý hoặc lý do không điều tra (10–${EQA_PAPER_LIMITS.warningNote} ký tự).`);
  }
  lengthIssue('communication', 'Truyền đạt cho nhân viên');
  if (!communicationValid) issue('communicationDate', 'Ngày truyền đạt', 'Ngày truyền đạt phải hợp lệ, không sau hôm nay.');
  else if (dateIssue?.code === 'communicationDate') issue('communicationDate', 'Ngày truyền đạt', dateIssue.message);
  const decision = data.carDecision ?? 'pending';
  const reference = usesCarReference(decision) && data.carReference !== undefined ? data.carReference : '';
  if (!hasChoice(EQA_CAR_LABELS, decision)) issue('carDecision', 'Đề xuất CAR', 'Chọn đề xuất CAR hợp lệ.');
  else if (report.requires_investigation && (decision === 'not_required' || (decision === 'pending' && kind !== 'preliminary_review'))) {
    issue('carDecision', 'Đề xuất CAR', 'Có kết quả hoặc tín hiệu bắt buộc điều tra. Cần đề xuất hoặc ghi nhận hồ sơ CAR / NCE.');
  }
  if (typeof reference !== 'string' || reference.length > EQA_PAPER_LIMITS.carReference) {
    issue('carReference', 'Mã hồ sơ CAR / NCE', `Mã hồ sơ CAR / NCE không quá ${EQA_PAPER_LIMITS.carReference} ký tự.`);
  } else if (decision === 'recorded' && reference.trim().length < 3) issue('carReference', 'Mã hồ sơ CAR / NCE', 'Ghi mã hồ sơ CAR / NCE đã lập.');
  const next = data.nextReviewDate;
  if (next !== '' && (!validDate(next) || next <= today)) issue('nextReviewDate', 'Ngày hẹn xem xét', 'Ngày hẹn xem xét tiếp phải sau hôm nay.');
  else if (kind === 'system_review' && !next) issue('nextReviewDate', 'Ngày hẹn xem xét', 'Chọn ngày hẹn xem xét hệ thống tiếp theo.');
  const alternatives: EqaCoverageAlternative[] = [];
  if (kind === 'system_review') {
    const byTest = new Map<string, Partial<Record<keyof EqaCoverageAlternative, unknown>>>();
    for (const entry of Array.isArray(data.alternatives) ? data.alternatives : []) {
      if (entry && typeof entry.testId === 'string' && !byTest.has(entry.testId)) byTest.set(entry.testId, entry);
    }
    for (const test of report.coverage.missing) {
      const alt = byTest.get(test.test_id);
      if (!alt || !validAlternative(alt.method) || !validAlternative(alt.reason) || !validAlternative(alt.result)) {
        issue(`alternative-${test.test_id}`, `${test.test_name} (${test.instrument_name})`, `Ghi phương pháp, lý do và kết quả thay thế cho ${test.test_name} (${test.instrument_name}).`);
      } else alternatives.push({ testId: test.test_id, method: alt.method.trim(), reason: alt.reason.trim(), result: alt.result.trim() });
    }
  }
  if (issues.length) {
    const [first, ...rest] = issues;
    return fail(first.code, rest.length ? `${first.message} Cần sửa thêm: ${shortList(rest.map(i => i.label), 4, ', ')}.` : first.message);
  }
  const draft: EqaReviewDraft = {
    scope: report.scope, expectedFingerprint: report.fingerprint, expectedReviewId, kind,
    conclusion: String(data.conclusion).trim(), communication: String(data.communication).trim(),
    // Khi báo cáo đính chính không còn cảnh báo, ô xử lý đã ẩn và không thuộc phiếu mới.
    warningNote: report.totals.warn ? String(data.warningNote).trim() : '',
    receivedDate: report.scope.roundId ? String(data.receivedDate) : '', nextReviewDate: String(next),
    assessment: (data.assessment ?? 'pending') as EqaReviewDraft['assessment'], carDecision: decision as EqaReviewDraft['carDecision'],
    carReference: String(reference).trim(), communicationDate: String(communicationDate), alternatives,
  };
  return { ok: true, data: { draft, preliminaryId } };
}
