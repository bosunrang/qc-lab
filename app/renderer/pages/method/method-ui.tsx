import type { ReactNode } from 'react';
import type { MethodDecision, MethodStatus } from '../../../shared/qc-api';

export const methodStatus: Record<MethodStatus, string> = {
  draft: 'Nháp kế hoạch', collecting: 'Đang thực hiện', review: 'Chờ xem xét', signed: 'Đã ký', cancelled: 'Đã huỷ',
};
export const methodDecision: Record<MethodDecision, string> = {
  pass: 'Đạt phạm vi đánh giá', fail: 'Không đạt', inconclusive: 'Chưa kết luận',
};
const dates = new Intl.DateTimeFormat('vi-VN', { dateStyle: 'short', timeStyle: 'short' });
const numbers = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 4 });
export const methodNumber = (value: number | null | undefined) => value == null ? '—' : numbers.format(value);
export const methodDay = (value: string) => value ? value.slice(0, 10).split('-').reverse().join('/') : '—';
export const methodTime = (value: string) => dates.format(new Date(value));

export function MethodStatusTag({ status }: { status: MethodStatus }) {
  const tone = status === 'signed' ? 'ok' : status === 'review' ? 'warn' : status === 'cancelled' ? 'rej' : 'none';
  return <span className={'tag ' + tone}>{methodStatus[status]}</span>;
}

export function MethodDecisionTag({ decision }: { decision: MethodDecision }) {
  return <span className={'tag ' + (decision === 'pass' ? 'ok' : decision === 'fail' ? 'rej' : 'warn')}>{methodDecision[decision]}</span>;
}

export function MethodPanel({ title, tools, children }: { title: string; tools?: ReactNode; children: ReactNode }) {
  return <section className="panel method-panel">
    <div className="panel-head"><h2>{title}</h2>{tools}</div>
    <div className="method-panel-body">{children}</div>
  </section>;
}

export function MethodText({ label, value, onChange, disabled, numeric, multiline, maxLength = 500 }: {
  label: string; value: string; onChange?: (value: string) => void; disabled?: boolean; numeric?: boolean; multiline?: boolean; maxLength?: number;
}) {
  return <label className="field"><span>{label}</span>
    {multiline
      ? <textarea value={value} onChange={(event) => onChange?.(event.target.value)} disabled={disabled} rows={3} maxLength={maxLength} />
      : <input value={value} onChange={(event) => onChange?.(event.target.value)} disabled={disabled} inputMode={numeric ? 'decimal' : undefined} maxLength={numeric ? 24 : maxLength} />}
  </label>;
}
