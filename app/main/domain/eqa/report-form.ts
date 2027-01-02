// Mô hình trình bày dùng chung cho phiếu trên màn hình, PDF và Word.
// Chỉ dùng kết luận và tín hiệu main đã trả; không suy nguyên nhân hay tự ký.
import type { EqaReportReview, EqaReportView, EqaReviewAssessment, EqaReviewDraft } from '../../../shared/qc-api';
import { EQA_CLASS_LABEL, eqaRoundZ } from './evaluation';
import { eqaChainSignals } from './investigation';
import { eqaSourceSummary } from './report-source';

export const EQA_PAPER_LIMITS = { conclusion: 500, communication: 250, warningNote: 250, carReference: 80 } as const;
export const EQA_ASSESSMENT_LABELS = { pending: 'Chưa kết luận', appropriate: 'Phù hợp', not_appropriate: 'Không phù hợp' } as const;
export const EQA_CAR_LABELS = { pending: 'Chưa ghi nhận đề xuất CAR', not_required: 'Không đề xuất CAR', proposed: 'Đề xuất CAR', recorded: 'Đã ghi nhận hồ sơ CAR / NCE' } as const;
const plain = (text: string | undefined) => (text || '').replace(/\s+/g, ' ').trim();
export const usesCarReference = (decision: unknown) => decision === 'recorded' || decision === 'proposed';
export function eqaPaperDate(value: string): string {
  if (value.includes('T') && Number.isFinite(Date.parse(value))) return new Date(value).toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' });
  return /^\d{4}-\d{2}-\d{2}/.test(value) ? `${value.slice(8, 10)}/${value.slice(5, 7)}/${value.slice(0, 4)}` : 'Chưa ghi nhận';
}
/** z trên phiếu luôn hai chữ số, kể cả khi QC Lab tự tính vì báo cáo thiếu z. */
export const eqaPaperZ = (z: number) => eqaRoundZ(z).toFixed(2);
/** Báo cáo không in ngày phát hành thì chỉ có ngày tạo tệp, không được ghi lẫn. */
export const eqaIssueDate = (source: { report_date: string; date_from_file?: boolean }) => source.date_from_file && source.report_date
  ? `Chưa ghi trên báo cáo (tệp tạo ngày ${eqaPaperDate(source.report_date)})` : eqaPaperDate(source.report_date);
export interface EqaPaperStage { conclusion: string; assessment: EqaReviewAssessment; reviewer: string; date: string; signed: boolean }
function stage(review: EqaReportReview | undefined, draft?: EqaReviewDraft): EqaPaperStage {
  if (draft) return { conclusion: plain(draft.conclusion) || 'Chưa nhập nhận xét.', assessment: draft.assessment || 'pending', reviewer: 'Bản nháp chưa ký', date: '—', signed: false };
  return { conclusion: plain(review?.conclusion) || 'Chưa ghi nhận kết luận trên dữ liệu hiện hành.',
    assessment: review?.assessment || 'pending', reviewer: review?.actor_name || 'Chưa ký xem xét',
    date: review ? eqaPaperDate(review.decided_at) : '—', signed: !!review };
}

export function eqaPaperModel(report: EqaReportView, drafts: readonly EqaReviewDraft[] = []) {
  const current = report.reviews.filter((r) => r.current);
  const preliminary = current.find((r) => r.kind === 'preliminary_review');
  const preliminaryDraft = drafts.find((d) => d.kind === 'preliminary_review');
  const analysis = preliminaryDraft ? undefined : current.find((r) => r.kind === (report.scope.roundId ? 'analysis_review' : 'system_review'));
  const latest = current[0];
  const analysisDraft = drafts.find((d) => d.kind === (report.scope.roundId ? 'analysis_review' : 'system_review'));
  const activeDraft = drafts.at(-1);
  const carDecision = (activeDraft ? activeDraft.carDecision : latest?.car_decision) || 'pending';
  const receipt = activeDraft ? activeDraft.receivedDate : current.find((r) => r.received_date)?.received_date || '';
  const rows = report.rounds.flatMap((r) => r.results.map((result) => ({ ...result, period: r.round.round })));
  const source = report.scope.roundId && report.rounds[0] ? eqaSourceSummary(report.rounds[0], report.scope.instrumentId) : null;
  const instruments = [...new Set(rows.map((r) => r.instrument_name))];
  const chainSignal = rows.some((r) => r.trend?.unsuccessful || eqaChainSignals(r).length > 0);
  // `enough` tính tới từng đợt. Phiếu năm xét ở đợt mới nhất của mỗi xét nghiệm,
  // nếu không các đợt đầu chuỗi luôn làm phiếu ghi chưa đủ số đợt.
  const latestByTest = new Map(rows.map((r) => [r.test_id, r]));
  const enough = rows.length > 0 && [...(report.scope.roundId ? rows : latestByTest.values())].every((r) => r.trend?.enough);
  const t = report.totals;
  const warning = activeDraft ? (t.warn ? activeDraft.warningNote : '') : current.find((r) => r.warning_note)?.warning_note || '';
  // Nêu tên kết quả nặng nhất trước để dòng rút gọn không che kết quả bị loại.
  const exceptions = rows.filter((r) => r.class !== 'ok')
    .sort((a, b) => Number(b.class === 'rej') - Number(a.class === 'rej') || Math.abs(b.z_official) - Math.abs(a.z_official));
  const named = exceptions.slice(0, 2).map((r) => `${r.test_name}${instruments.length > 1 ? ` / ${r.instrument_name}` : ''}${report.scope.roundId ? '' : ` / ${r.period}`}${r.sample ? ` / ${r.sample}` : ''}: z=${eqaPaperZ(r.z_official)} (${EQA_CLASS_LABEL[r.class]})`).join('; ');
  // Chỉ liệt kê ngắn các ngoại lệ; phiếu luôn ghi rõ khi còn kết quả khác.
  const attention = !exceptions.length ? 'Không có kết quả cảnh báo hoặc không chấp nhận theo nhà cung cấp.'
    : named.length <= 200 ? `${named}${exceptions.length > 2 ? `; còn ${exceptions.length - 2} kết quả khác cần rà soát.` : '.'}`
    : `${exceptions.length} kết quả cần rà soát. Đối chiếu chi tiết theo mã báo cáo gốc và dữ liệu tại Tổng quan.`;
  return {
    title: report.scope.roundId ? 'PHIẾU XEM XÉT KẾT QUẢ NGOẠI KIỂM' : 'PHIẾU XEM XÉT HỆ THỐNG NGOẠI KIỂM',
    period: report.scope.roundId ? `${report.rounds[0]?.round.round || '—'} / ${report.scope.year}` : `${report.rounds.length} đợt / ${report.scope.year}`,
    instruments: report.scope.instrumentId ? instruments[0] || 'Chưa có kết quả' : `Tất cả máy (${instruments.length})${instruments.length === 1 ? ` · ${instruments[0]}` : ''}`,
    reportCode: report.scope.roundId ? source?.report_code || 'Chưa ghi nhận' : `${report.rounds.length} báo cáo đợt`,
    reportDate: report.scope.roundId ? source?.multipleDates ? 'Nhiều ngày báo cáo' : eqaIssueDate(source ?? { report_date: '' }) : `Năm ${report.scope.year}`,
    receivedDate: eqaPaperDate(receipt),
    totals: `${t.total} kết quả: ${t.ok} chấp nhận, ${t.warn} cảnh báo, ${t.rej} không chấp nhận.`,
    attention,
    trend: chainSignal ? 'Có tín hiệu chuỗi cần xác minh; đối chiếu diễn biến tại Tổng quan.' : enough ? 'Không ghi nhận tín hiệu chuỗi trong phạm vi xem xét.' : 'Chưa đủ số đợt để kết luận xu hướng.',
    coverage: report.scope.roundId ? '' : `${report.coverage.missing.length} xét nghiệm đang hoạt động chưa có ngoại kiểm trong cửa sổ 12 tháng; phương pháp thay thế lưu trong hồ sơ xem xét.`,
    // Phiếu cả năm không có bước sơ khởi: thay bằng tình trạng ký của từng đợt.
    signedRounds: report.unsigned_rounds ? `${report.rounds.length - report.unsigned_rounds.length}/${report.rounds.length} đợt đã ký đủ sơ khởi và phân tích.` : '',
    preliminary: stage(preliminary, preliminaryDraft), analysis: stage(analysis, analysisDraft), warning: plain(warning),
    communication: plain(activeDraft ? activeDraft.communication : latest?.communication) || 'Chưa ghi nhận nội dung truyền đạt.',
    communicationDate: eqaPaperDate((activeDraft ? activeDraft.communicationDate : latest?.communication_date) || ''),
    carLabel: EQA_CAR_LABELS[carDecision], carReference: usesCarReference(carDecision) && (activeDraft ? activeDraft.carReference : latest?.car_reference) || '—',
    requiresInvestigation: report.requires_investigation,
    nextReviewDate: (activeDraft ? activeDraft.nextReviewDate : latest?.next_review_date) ? eqaPaperDate((activeDraft ? activeDraft.nextReviewDate : latest?.next_review_date)!) : '',
    isDraft: drafts.length > 0,
    canExport: !!report.scope.roundId || [preliminaryDraft ? undefined : preliminary, analysisDraft ? undefined : analysis].filter((r): r is EqaReportReview => !!r).every((r) =>
      plain(r.conclusion).length <= EQA_PAPER_LIMITS.conclusion && plain(r.communication).length <= EQA_PAPER_LIMITS.communication
      && plain(r.warning_note).length <= EQA_PAPER_LIMITS.warningNote && (!usesCarReference(r.car_decision) || (r.car_reference || '').length <= EQA_PAPER_LIMITS.carReference))
      && drafts.every((d) => plain(d.conclusion).length <= EQA_PAPER_LIMITS.conclusion && plain(d.communication).length <= EQA_PAPER_LIMITS.communication
        && plain(d.warningNote).length <= EQA_PAPER_LIMITS.warningNote && (!usesCarReference(d.carDecision) || (d.carReference || '').length <= EQA_PAPER_LIMITS.carReference)),
  };
}

export function assertCompactEqaPaper(report: EqaReportView, drafts: readonly EqaReviewDraft[] = []) {
  const model = eqaPaperModel(report, drafts);
  if (!model.canExport) throw new Error('Nội dung quá dài cho phiếu một trang. Rút gọn bản nháp hoặc ghi một lần xem xét mới ngắn gọn; hồ sơ cũ vẫn được giữ nguyên trong lịch sử.');
  return model;
}
