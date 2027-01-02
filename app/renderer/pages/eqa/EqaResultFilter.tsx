// Hai màn chi tiết dùng chung lựa chọn lọc; phạm vi mới luôn bắt đầu từ tất cả.
import { useState } from 'react';
import { EQA_CLASS_LABEL, eqaCounts, type EqaCounts } from '../../../main/domain/eqa/evaluation';
import type { EqaClassView, EqaResultRow, EqaSeriesView } from '../../../shared/qc-api';
import { ResultFilterButton } from '../../components/ResultFilterButton';
import { eqaResultNotes } from './shared';

export type EqaResultFilterValue = 'all' | 'attention' | EqaClassView;
const RATINGS = ['ok', 'warn', 'rej'] as const;
const ROUND_FILTERS = [...RATINGS, 'all'] as const;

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

type FilterProps = {
  value: EqaResultFilterValue;
  onChange: (value: EqaResultFilterValue) => void;
  totals: EqaCounts;
};

/** Xếp loại chính thức của máy trong đợt, cùng số đếm với dải tổng hợp. */
export function EqaRoundFilters({ value, onChange, totals }: FilterProps) {
  return <div className="dayseg compact eqa-round-filters" role="group" aria-label="Lọc kết quả">
    {ROUND_FILTERS.map(key => (
      <ResultFilterButton key={key} tone={key} active={value === key} onClick={() => onChange(key)}
        label={key === 'all' ? 'Tất cả' : EQA_CLASS_LABEL[key]} count={key === 'all' ? totals.total : totals[key]} />
    ))}
  </div>;
}

export function EqaResultFilter({ value, onChange, label, attentionCount, totals }: FilterProps & {
  label: string; attentionCount: number;
}) {
  return <select className="eqa-series-filter" aria-label={label} value={value}
    title={value === 'attention' ? 'Gồm cảnh báo, kết quả không chấp nhận, tín hiệu chuỗi, vượt TEa hoặc có lưu ý' : undefined}
    onChange={(event) => onChange(event.target.value as EqaResultFilterValue)}>
    <option value="all">Tất cả kết quả ({totals.total})</option>
    <option value="attention">Cần xem ({attentionCount})</option>
    {RATINGS.map((key) => <option key={key} value={key}>{EQA_CLASS_LABEL[key]} ({totals[key]})</option>)}
  </select>;
}
