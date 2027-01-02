import { createQcRunLabel } from '../../lib/format';
import { indexVoidedPoints } from '../../lib/qc-point-rows';
import { compareQcPointOrder, qcRunKey } from '../../../main/domain/sort-order';
import type { QcPointView, VoidedQcPointView } from '../../../shared/qc-api';
import type { DisplayColumn } from './columns';

type Run = { key: string; date: string; run_id: string };

/** Ghép hàng chỉ để hiển thị. Kết luận và thống kê vẫn thuộc từng mức, lô. */
export function groupPointRuns(columns: DisplayColumn[], voidedPoints: VoidedQcPointView[]) {
  const voidedFor = indexVoidedPoints(voidedPoints);
  const runs = new Map<string, Run>();
  function addRun({ date, run_id }: Pick<Run, 'date' | 'run_id'>) {
    const key = qcRunKey({ date, runId: run_id });
    if (!runs.has(key)) runs.set(key, { key, date, run_id });
    return key;
  }

  const cards = columns.map(column => {
    // null là điểm đã huỷ, không có khoá là mức chưa nhập trong lần chạy.
    const points = new Map<string, QcPointView | null>();
    for (const point of column.points) points.set(addRun(point), point);
    const count = points.size;
    for (const point of voidedFor(column)) {
      const key = addRun(point);
      // Nếu đã nhập lại đúng lần chạy, giữ kết quả mới và chỉ liệt kê bản huỷ ở lịch sử.
      if (!points.has(key)) points.set(key, null);
    }
    return { column, points, count };
  });

  // Mới nhất trước, để điểm vừa nhập nằm ở dòng đầu trang 1.
  const ordered = [...runs.values()].sort((a, b) => compareQcPointOrder(b, a))
    .map(({ key, date, run_id }) => ({ key, date, runId: run_id }));
  const runLabel = createQcRunLabel(ordered);
  const rows = ordered.map(run => ({ ...run, ...runLabel(run) }));
  return { cards, rows };
}
