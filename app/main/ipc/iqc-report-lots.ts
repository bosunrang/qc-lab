import type { IqcReportLotGroup, ReportPointRow } from '../../shared/qc-api';
import type { Db } from '../db/sqlite-like';
import { listOperationalLevels } from '../db/operational-levels';
import { parallelLotTargets } from './parallel-columns';
import { qcRunKey } from '../domain/sort-order';

type Lot = { id: string; level: number; lot_no: string; group_id: string | null };
const lotKey = (level: number, lot: string) => JSON.stringify([level, lot]);
const runKey = (p: { date: string; run_id: string }) => qcRunKey({ date: p.date, runId: p.run_id });
const pointKey = (p: Pick<ReportPointRow, 'level' | 'lot'>) => lotKey(p.level, p.lot);

/** Tra cả mức đã thay lô, điểm đã huỷ và thành viên chụp lúc lưu trữ.
 * Không lấy lô dự kiến chưa từng dùng chỉ vì nó có trong danh mục. */
export function iqcLotScopes(db: Db, testId: string) {
  const current = new Set(listOperationalLevels(db, testId).map(level => level.qc_lot_id));
  const parallel = new Set(parallelLotTargets(db, testId).map(({ row }) => row.lot_id));
  // Tách danh sách mức/lô đúng một lần, tránh quét lại điểm cho từng lô trong kho.
  const lots = db.prepare(`WITH seen AS MATERIALIZED (
      SELECT level,lot FROM qc_points WHERE test_id=? AND voided=0
      UNION SELECT level,lot FROM qc_points INDEXED BY idx_qc_points_voided WHERE test_id=? AND voided=1
    ), used AS (
      SELECT qc_lot_id AS id FROM test_levels WHERE test_id=?
      UNION SELECT json_extract(h.value,'$.qcLotId') FROM test_levels t
        JOIN json_each(CASE WHEN json_valid(t.mean_sd_history_json) THEN t.mean_sd_history_json END) h
        WHERE t.test_id=? AND h.type='object'
      UNION SELECT l.id FROM seen p
        JOIN qc_lots l ON l.level=p.level AND l.lot_no=p.lot
    )
    SELECT id,level,lot_no,group_id FROM qc_lots
    WHERE id IN (SELECT id FROM used) OR id IN (SELECT value FROM json_each(?))
    ORDER BY level,lot_no`).all(testId, testId, testId, testId, JSON.stringify([...parallel])) as Lot[];
  const groups = db.prepare('SELECT id,name,active,status,archived_lot_ids_json FROM lot_groups ORDER BY rowid DESC').all() as
    { id: string; name: string; active: number; status: string; archived_lot_ids_json: string }[];
  const scopes: { option: IqcReportLotGroup; keys: Set<string>; members: Lot[] }[] = [];
  function add(kind: 'current' | 'parallel' | 'history', name: string, status: string, members: Lot[], groupId = '') {
    if (!members.length) return;
    const numbers = members.map(l => l.lot_no).join(' / ');
    const title = name && name.replace(/\s/g, '') !== numbers.replace(/\s/g, '') ? `${name} · ${numbers}` : numbers;
    const id = JSON.stringify([kind, groupId, ...members.map(l => l.id)]);
    const option: IqcReportLotGroup = { id, kind, label: `${title} (${status})` };
    if (groupId) option.group = { id: groupId, label: `${name} (${status})` };
    scopes.push({ option, members, keys: new Set(members.map(l => lotKey(l.level, l.lot_no))) });
  }
  for (const group of groups) {
    const live = lots.filter(l => l.group_id === group.id);
    add('current', group.name, 'Đang vận hành', live.filter(l => current.has(l.id)), group.id);
    add('parallel', group.name, 'Chạy song song', live.filter(l => parallel.has(l.id)), group.id);
    const historical = live.filter(l => !current.has(l.id) && !parallel.has(l.id));
    if (group.archived_lot_ids_json) {
      try {
        const ids: unknown = JSON.parse(group.archived_lot_ids_json);
        if (Array.isArray(ids)) for (const lot of lots) {
          if (ids.includes(lot.id) && !historical.includes(lot)) historical.push(lot);
        }
      } catch { /* Giữ các thành viên còn liên kết trực tiếp. */ }
    }
    historical.sort((a, b) => a.level - b.level);
    add('history', group.name, !group.active ? 'Đã lưu trữ' : group.status === 'stopped' ? 'Đã dừng' : 'Lô cũ', historical, group.id);
  }
  // Lô ứng viên có thể chưa được ghép vào nhóm khi đang thẩm định.
  const loose = lots.filter(l => !l.group_id);
  add('parallel', '', 'Chạy song song', loose.filter(l => parallel.has(l.id)));
  for (const lot of loose) if (!parallel.has(lot.id)) add('history', '', 'Lô cũ', [lot]);
  const order = { current: 0, parallel: 1, history: 2, all: 3 };
  return scopes.sort((a, b) => order[a.option.kind] - order[b.option.kind]);
}

export function filterIqcLots<T extends Pick<ReportPointRow, 'level' | 'lot' | 'date' | 'run_id'>>(points: T[], scopes: ReturnType<typeof iqcLotScopes>, id: string) {
  const chosen = scopes.find(scope => scope.option.id === id);
  if (!chosen) throw new Error('Nhóm lô QC đã thay đổi. Vui lòng chọn lại nhóm lô.');
  let selected = points.filter(point => chosen.keys.has(pointKey(point)));
  // Khi chỉ thay một mức, lô giữ nguyên thuộc cả hai nhóm. Phân biệt theo
  // lô đi cùng trong chính lần chạy đó, không ghép theo ngày hoặc theo mức.
  for (const other of scopes) {
    if (other === chosen || ![...chosen.keys].some(key => other.keys.has(key))) continue;
    const otherRuns = new Set(points.filter(p => other.keys.has(pointKey(p)) && !chosen.keys.has(pointKey(p))).map(runKey));
    if (!otherRuns.size) continue;
    const ownRuns = new Set(selected.filter(p => !other.keys.has(pointKey(p))).map(runKey));
    selected = selected.filter(p => !otherRuns.has(runKey(p)) || ownRuns.has(runKey(p)));
  }
  return selected;
}

/** Một mã lần chạy có thể được dùng đồng thời cho lô chính và lô song song.
 * Ưu tiên điểm trong hồ sơ NCE, chỉ dò mã lần chạy khi hồ sơ cũ thiếu ảnh chụp. */
export function iqcRunMatcher(points: ReportPointRow[], allPoints: ReportPointRow[]) {
  const ids = new Set(points.map(p => p.id));
  const outside = new Set(allPoints.filter(p => !ids.has(p.id)).map(runKey));
  const runs = new Map<string, Set<string>>();
  for (const p of points) {
    const key = runKey(p);
    if (!runs.has(key)) runs.set(key, new Set());
    runs.get(key)!.add(pointKey(p));
  }
  return (row: { date: string; run_id: string; snapshot_json: string }) => {
    const keys = runs.get(runKey(row));
    if (!keys) return false;
    try {
      const snapshot = JSON.parse(row.snapshot_json);
      if (Array.isArray(snapshot?.points) && snapshot.points.length) {
        return snapshot.points.some((p: { pointId?: string; level: number; lot: string; verdict?: string }) =>
          p && p.verdict !== 'none' && (p.pointId ? ids.has(p.pointId) : keys.has(lotKey(p.level, p.lot))));
      }
    } catch { /* Dùng lần chạy đã liên kết khi không đọc được ảnh chụp. */ }
    // Khi trùng lần chạy mà không có điểm đối chiếu, chỉ đưa vào báo cáo tất cả các lô.
    return !outside.has(runKey(row));
  };
}
