import { reagentFiniteCell } from '../../main/domain/reagent-stats';
import { DEFAULT_REAGENT_NAME } from '../../main/domain/reagent-validation';
import type { ReagentComparisonView } from '../../shared/qc-api';

type Rows = ReagentComparisonView['rows'];

export const reagentStates = {
  draft: { label: 'Đang nhập', tone: 'warn' },
  closed: { label: 'Đã chốt', tone: 'ok' },
  cancelled: { label: 'Đã huỷ', tone: 'none' },
};

export function reagentState(row: ReagentComparisonView) {
  return reagentStates[row.review?.state ?? 'draft'];
}

// Chỉ ẩn biểu mẫu trống được cấp sẵn. Hồ sơ đã chốt hoặc huỷ luôn có trong lịch sử.
export function hasComparison(row: ReagentComparisonView) {
  return !!(row.review || row.reagent !== DEFAULT_REAGENT_NAME || row.lot_old || row.lot_new || row.date
    || row.operator || row.unit || row.sample_type !== 'Mẫu bệnh nhân' || row.bias_target !== 6
    || row.alpha !== 0.05 || row.rows.some(pair => pair.some(Boolean)));
}

export function sameRows(a: Rows, b: Rows) {
  return a === b || (a.length === b.length && a.every(([old, fresh], i) => old === b[i][0] && fresh === b[i][1]));
}

export function completePair(pair: Rows[number]) {
  return pair.every(value => reagentFiniteCell(value) !== null);
}

export function validPairCount(rows: Rows, result: ReagentComparisonView['result']) {
  return result?.N ?? rows.filter(completePair).length;
}
