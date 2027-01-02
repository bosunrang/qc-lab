// Ngày lô cũ còn vận hành thì kết quả gõ vào cột lô đang dùng có thể thuộc lô
// cũ. Tệp này xác định khi nào phải hỏi, và lần chạy của kết quả nếu là lô cũ.
import { replacedLotOnDate } from '../../main/domain/manage-validation';
import { viDate } from '../../main/domain/local-date';
import { sharedRunIdFor } from './entry-run-id';
import type { PreviousLotSeries, QcLot, QcPointView, TestLevel, VoidedQcPointView } from '../../shared/qc-api';
import type { EntryColumn } from '../pages/entry/columns';

export interface EntryLotContext {
  levels: readonly TestLevel[]; lots: readonly QcLot[]; columns: readonly EntryColumn[];
  previousLotSeries: readonly PreviousLotSeries[]; voids: readonly VoidedQcPointView[];
}

const onDate = (points: readonly QcPointView[], date: string) => points.filter((point) => !point.voided && point.date === date);

/** Lô cũ cần hỏi khi ghi vào cột lô đang dùng, `null` nếu không có gì để nhầm.
 * Trong chính ngày đổi lô chỉ hỏi khi có thể là lần chạy trước lúc đổi. */
export function oldLotToAsk({ levels, lots, columns, previousLotSeries }: EntryLotContext, column: EntryColumn, date: string) {
  const level = column.parallel ? undefined : levels.find((item) => item.level === column.level);
  const replaced = level && replacedLotOnDate(level.mean_sd_history_json, level.qc_lot_id || '', date);
  const lotNo = replaced && lots.find((lot) => lot.id === replaced.lotId)?.lot_no;
  if (!replaced || !lotNo) return null;
  if (date === replaced.replacedOn) {
    const series = previousLotSeries.find((item) => item.level === column.level && item.lotId === replaced.lotId);
    // Mức không đổi lô có điểm trong ngày không cho biết lô mới đã chạy.
    const newLotRan = columns.some((item) => !item.parallel && onDate(item.points, date).length
      && levels.some((row) => row.level === item.level && replacedLotOnDate(row.mean_sd_history_json, row.qc_lot_id || '', date)));
    if (!series || onDate(column.points, date).length || (newLotRan && !onDate(series.points, date).length)) return null;
  }
  const opened = lots.find((lot) => lot.id === level.qc_lot_id)?.opened || '';
  return {
    lotNo, mean: replaced.mean, sd: replaced.sd,
    /** Lô đang dùng chưa mở vào ngày này nên không thể là lô của kết quả. */
    onlyOld: !!opened && date < opened,
    message: (date < replaced.replacedOn
      ? `Ngày ${viDate(date)}, mức ${column.level} còn dùng lô ${lotNo} (đổi lô ngày ${viDate(replaced.replacedOn)}).`
      : `Mức ${column.level} ngưng dùng lô ${lotNo} trong ngày ${viDate(date)}.`) + ' Kết quả này chạy bằng lô nào?',
  };
}

/** Ghép kết quả lô cũ với các mức đã chạy trong ngày theo lô vận hành lúc đó. */
export function oldLotRunId({ levels, lots, columns, previousLotSeries, voids }: EntryLotContext, level: number, date: string, requested: string): string {
  const day = levels.map((item) => {
    const old = replacedLotOnDate(item.mean_sd_history_json, item.qc_lot_id || '', date);
    const current = columns.find((row) => !row.parallel && row.level === item.level);
    const series = old ? previousLotSeries.find((row) => row.level === item.level && row.lotId === old.lotId) : current;
    return { level: item.level, lot: old ? lots.find((row) => row.id === old.lotId)?.lot_no : current?.lot, runs: onDate(series?.points ?? [], date).map((point) => point.run_id) };
  });
  const voided = voids.filter((point) => point.date === date && day.some((row) => row.level === point.level && row.lot === point.lot));
  return sharedRunIdFor(date, requested, day.find((row) => row.level === level)?.runs ?? [],
    [...day.flatMap((row) => row.runs), ...voided.map((point) => point.run_id)], voided.filter((point) => point.void_requires_rerun).map((point) => point.run_id));
}
