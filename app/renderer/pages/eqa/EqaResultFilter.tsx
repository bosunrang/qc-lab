// Hai màn chi tiết dùng chung lựa chọn lọc; phạm vi mới luôn bắt đầu từ tất cả.
import { useState } from 'react';
import { EQA_CLASS_LABEL, eqaCounts, type EqaCounts } from '../../../main/domain/eqa/evaluation';
import type { EqaClassView, EqaResultRow, EqaSeriesView } from '../../../shared/qc-api';
import { eqaResultNotes } from './shared';

export type EqaResultFilterValue = 'all' | 'attention' | EqaClassView;
const RATINGS = ['ok', 'warn', 'rej'] as const;

// Ghi nhận phạm vi mới ngay khi đổi để quay lại vẫn bắt đầu từ tất cả.
export function useEqaResultFilter(key: string) {
  const [state, setState] = useState<{ key: string; value: EqaResultFilterValue }>({ key, value: 'all' });
  if (state.key !== key) setState({ key, value: 'all' });
  const value = state.key === key ? state.value : 'all';
  return [value, (value: EqaResultFilterValue) => setState({ key, value })] as const;
}

type Result = EqaResultRow | EqaSeriesView['points'][number];

function resultAttention(row: Result, hasNotes: boolean) {
  const trend = 'trend' in row ? row.trend : row;
  if (row.class === 'rej' || trend?.unsuccessful) return 'rej';
  if (row.class === 'warn' || trend?.signals.length || row.within_tea === false || hasNotes) return 'warn';
  return undefined;
}

/** Đếm một lần cho mỗi kết quả, dù có nhiều lý do cần xem. Nhãn đánh giá
 * chính thức vẫn độc lập với lưu ý nội bộ và tín hiệu của chuỗi. */
export function filterEqaResults<T extends Result>(rows: readonly T[], filter: EqaResultFilterValue) {
  const totals = eqaCounts(rows.map((row) => row.class));
  let attentionCount = 0;
  const results = rows.map((row) => {
    const notes = eqaResultNotes(row);
    const attention = resultAttention(row, notes.length > 0);
    if (attention) attentionCount++;
    return { row, notes, attention };
  }).filter(({ row, attention }) => filter === 'all' || (filter === 'attention' ? !!attention : row.class === filter));
  return { results, attentionCount, totals };
}

export function EqaResultFilter({ value, onChange, label, attentionCount, totals }: {
  value: EqaResultFilterValue; onChange: (value: EqaResultFilterValue) => void; label: string;
  attentionCount: number; totals: EqaCounts;
}) {
  const reviewing = value === 'attention';
  const rating = value === 'all' || reviewing ? '' : value;
  return <div className="dayseg eqa-result-filters" role="group" aria-label="Lọc kết quả">
    <button type="button" className={value === 'all' ? 'on' : ''} aria-pressed={value === 'all'}
      onClick={() => onChange('all')}>Tất cả</button>
    {(attentionCount > 0 || reviewing) && <button type="button" className={reviewing ? 'on' : ''} aria-pressed={reviewing}
      title="Gồm cảnh báo, kết quả không chấp nhận, tín hiệu chuỗi, vượt TEa hoặc có lưu ý"
      onClick={() => onChange('attention')}>
      Cần xem <span className="count warn">{attentionCount}</span>
    </button>}
    <select className={rating ? 'on' : ''} aria-label={label} value={rating}
      onChange={(event) => onChange(event.target.value as EqaClassView)}>
      <option value="" hidden disabled>Đánh giá</option>
      {RATINGS.map((key) => <option key={key} value={key} data-count={totals[key]}>{EQA_CLASS_LABEL[key]}</option>)}
    </select>
  </div>;
}
