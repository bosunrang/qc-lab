// Mã lần chạy là khoá thứ tự chung của bảng nhập, biểu đồ, Westgard và NCE.
// LIS được gửi mã tuỳ ý, nên mã "57" có thể đứng trước lần nhập tay
// "2026-12-20-1" dù đo sau. Khi mã gốc xếp sai so với giờ đo, lưu mã có thêm
// vị trí và giờ đo. Mã gốc vẫn nằm nguyên trong `lis_imports.record_json`.
import type { Db } from './sqlite-like';
import { isoLocalDate } from '../domain/local-date';
import { compareRunId } from '../domain/sort-order';

interface Row { run_id: string; captured: string | null; measured: string | null; source_run: string | null }

/** Giờ đo của bản tin LIS, hoặc giờ nhập của điểm nhập tay. Lần nhập bù khác
 * ngày không cho biết giờ đo, nên trả null và xếp theo thứ tự nhận. */
function timeOf(row: Row, date: string): number | null {
  if (row.measured) { const time = Date.parse(row.measured); return Number.isFinite(time) ? time : null; }
  const captured = new Date(row.captured || NaN);
  return Number.isFinite(captured.getTime()) && isoLocalDate(captured) === date ? captured.getTime() : null;
}

export function lisRunId(db: Db, point: { testId: string; date: string; runId: string }, measuredAt: string): string {
  const raw = point.runId || `${point.date}-1`;
  const rows = db.prepare(`SELECT p.run_id,
      CASE WHEN json_valid(p.tea_snapshot_json) THEN json_extract(p.tea_snapshot_json,'$.capturedAt') END AS captured,
      CASE WHEN json_valid(i.record_json) THEN json_extract(i.record_json,'$.message.measuredAt') END AS measured,
      CASE WHEN json_valid(i.record_json) THEN COALESCE(json_extract(i.record_json,'$.message.runId'),'') END AS source_run
    FROM qc_points p LEFT JOIN lis_imports i ON i.point_id=p.id
    WHERE p.test_id=? AND p.date=? ORDER BY p.entry_seq,p.rowid`).all(point.testId, point.date) as Row[];
  // Các mức của cùng một lần đo phải về cùng mã đã lưu, kể cả khi điểm
  // trước đó của lần này đã huỷ.
  const same = rows.find(row => row.source_run !== null && (row.source_run.trim() || `${point.date}-1`) === raw);
  if (same) return same.run_id;
  const measured = new Date(measuredAt), at = measured.getTime();
  if (!Number.isFinite(at) || rows.some(row => row.run_id === raw)) return raw;

  const runs = new Map<string, { time: number | null; lis: boolean }>();
  for (const row of rows) {
    const time = timeOf(row, point.date), lis = !!row.measured, prior = runs.get(row.run_id);
    // Giờ đo từ LIS chính xác hơn giờ gõ tay của mức bổ sung cùng lần.
    if (!prior || (lis && !prior.lis)) runs.set(row.run_id, { time, lis });
    else if (lis === prior.lis && time !== null && (prior.time === null || time < prior.time)) prior.time = time;
  }
  const before: string[] = [], after: string[] = [];
  for (const [id, { time }] of runs) {
    if (time === null || time < at) before.push(id);
    else if (time > at) after.push(id);
  }
  const fits = (id: string) => before.every(other => compareRunId(other, id) < 0) && after.every(other => compareRunId(id, other) < 0);
  if (fits(raw)) return raw;

  const clock = [measured.getHours(), measured.getMinutes(), measured.getSeconds()].map(n => String(n).padStart(2, '0')).join('');
  const last = before.sort(compareRunId).at(-1);
  const place = (base: string) => `${base}~${clock}~${raw}`;
  if (!last) { const first = place('0'); return fits(first) ? first : raw; }
  // Dùng lại gốc của mã đã xếp để nhiều lần liên tiếp không nối dài mãi.
  const short = place(last.replace(/~\d{6}~.*$/, ''));
  return fits(short) ? short : place(last);
}
