import { useCallback, useEffect, useRef, useState } from 'react';
import type { EqaReportView } from '../../../shared/qc-api';
import { useStoreInvalidation } from '../../lib/useStoreInvalidation';
import { useEqaRead } from './useEqaRead';
import { useEqaReportScope, type useEqaScope } from './useEqaScope';

type Scope = ReturnType<typeof useEqaScope>;

export function reportName(scope: Scope, id: string) {
  if (!id) return 'Phiếu tổng hợp';
  const machine = scope.machines.find(m => m.id === id);
  if (!machine) return 'Máy không còn trong phạm vi';
  return /^máy\s/iu.test(machine.name) ? machine.name : 'Máy ' + machine.name;
}

function reviewStatus(report: EqaReportView) {
  if (!report.totals.total) return { label: 'Chưa có kết quả', tone: 'none' };
  const current = report.reviews.filter(r => r.current);
  if (current.some(r => r.kind === (report.scope.roundId ? 'analysis_review' : 'system_review'))) {
    return { label: 'Đã ký', tone: 'ok' };
  }
  if (current.some(r => r.kind === 'preliminary_review')) return { label: 'Đã ký 1/2', tone: 'warn' };
  return report.reviews.length ? { label: 'Cần xem xét lại', tone: 'warn' } : { label: 'Chưa ký', tone: 'none' };
}

export function ReportBadge({ report }: { report: EqaReportView }) {
  const status = reviewStatus(report);
  return <span className={'tag ' + status.tone}>{status.label}</span>;
}

// Đọc riêng trạng thái từng phiếu ở Tổng quan. Không dùng trạng thái công việc của cả đợt
// vì một lần ký tổng hợp có thể tính cho nhiều máy trong bảng công việc.
function RelatedBadge({ scope, roundId, id, revision }: {
  scope: Scope; roundId: string; id: string; revision: string;
}) {
  const { query, scopeKey } = useEqaReportScope(scope, roundId, id);
  const read = useCallback(() => window.qcApi.getEqaReport(query).then(reviewStatus), [query]);
  const view = useEqaRead(scopeKey + revision, read);
  useStoreInvalidation(['eqa_decisions', 'tests', 'instruments'], undefined, view.retry);
  return <span>{view.data?.label ?? (view.error ? 'Chưa tải được' : 'Đang tải…')}</span>;
}

// Danh sách năm có thể có nhiều đợt. Chỉ tải trạng thái khi nút sắp hiện.
export function EqaReportLink({ scope, id, roundId, revision, roundLabel, onOpen }: {
  scope: Scope; id: string; roundId: string; revision: string; roundLabel: string; onOpen: () => void;
}) {
  const button = useRef<HTMLButtonElement>(null);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    if (!button.current) return;
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) {
        setVisible(true);
        observer.disconnect();
      }
    }, { rootMargin: '100px' });
    observer.observe(button.current);
    return () => observer.disconnect();
  }, []);
  return <button ref={button} type="button" className="btn ghost sm eqa-report-link" onClick={onOpen}>
    <span className="sr-only">{reportName(scope, id)} · {roundLabel} · </span>
    {visible ? <RelatedBadge scope={scope} id={id} roundId={roundId} revision={revision} /> : '…'}
    <span aria-hidden="true">→</span>
  </button>;
}
