import type { EqaReportView, EqaReviewStage } from '../../../shared/qc-api';
import { eqaReviewStage } from '../../../main/domain/eqa/overview';
import type { useEqaScope } from './useEqaScope';

type Scope = ReturnType<typeof useEqaScope>;

export function reportName(scope: Scope, id: string) {
  if (!id) return 'Phiếu tổng hợp';
  const machine = scope.machines.find(m => m.id === id);
  if (!machine) return 'Máy không còn trong phạm vi';
  return /^máy\s/iu.test(machine.name) ? machine.name : 'Máy ' + machine.name;
}

export const reviewLabels = {
  pending: { label: 'Chưa ký', tone: 'none' },
  preliminary: { label: 'Đã ký 1/2', tone: 'warn' },
  signed: { label: 'Đã ký', tone: 'ok' },
  stale: { label: 'Cần xem xét lại', tone: 'warn' },
} satisfies Record<EqaReviewStage, { label: string; tone: string }>;

/** Một trạng thái cho cả phiếu, dùng ở khung soạn và khung xem trước. */
export function ReportBadge({ report, draft }: { report: EqaReportView; draft: boolean }) {
  const status = draft ? { label: 'Bản nháp · chưa ký', tone: 'warn' }
    : report.live_evidence_changed ? { label: 'Căn cứ đã thay đổi', tone: 'warn' }
    : report.totals.total ? reviewLabels[eqaReviewStage(report.reviews, !report.scope.roundId)]
    : { label: 'Chưa có kết quả', tone: 'none' };
  return <span className={'tag ' + status.tone}>{status.label}</span>;
}
