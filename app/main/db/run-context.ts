import type { Db } from './sqlite-like';
import { evaluateQcSetsWithRules, ruleResolver } from './westgard-evaluation';
import { countOperationalLevels } from './operational-levels';
import type { QcCut } from '../domain/qc-cuts';
import type { CombinedPointFlag, MultiLevelSet, QcPointLike } from '../domain/westgard-engine';
import { compareQcPointOrder, qcRunKey } from '../domain/sort-order';
import { changedRunConclusions, runConclusions, type RunConclusion } from '../domain/run-conclusion-change';

/** Bổ sung mức vào lần đang nhập dở vẫn dùng thiết kế ban đầu. Khi thay
 * một lô đã có hoặc đổi luồng, không ghép lại chỉ vì trùng ngày và mã. */
export function contextForEntry(db: Db, testId: string, date: string, runId: string,
  stream: 'main' | 'parallel', lots: (string | null)[], levelCount: number) {
  const context = JSON.stringify([stream, ...lots]);
  const prior = db.prepare(`SELECT run_context,run_level_count FROM qc_points WHERE test_id=? AND date=? AND run_id=?
    AND run_context<>'' ORDER BY entry_seq`).all(testId, date, runId) as { run_context: string; run_level_count: number }[];
  const same = prior.find(row => row.run_context === context) ?? prior.find(row => {
    try {
      const [source, ...members] = JSON.parse(row.run_context) as string[];
      return source === stream && members.length > 0 && members.length < lots.length && members.every(id => lots.includes(id));
    } catch { return false; }
  });
  return { context: same?.run_context ?? context, count: same?.run_level_count || levelCount };
}

interface StoredRunPoint extends QcPointLike {
  id: string; level: number; lot: string; date: string; run_id: string; runId: string;
  run_context: string; run_level_count: number; val: number; qcMean: number | null; qcSd: number | null;
}

/** Chuỗi riêng theo mức và lô. Chỉ dùng khi cần cả lô đã rời bảng nhập.
 * Một lô còn dùng giữ nguyên chuỗi trong mức qua lần đổi lô của mức khác.
 * Luật liên mức chỉ ghép những điểm mang cùng nhóm lúc nhập. */
function storedSets(db: Db, testId: string, cutoff?: string) {
  const rows = db.prepare(`SELECT p.id,p.level,p.lot,p.date,p.run_id,p.val,p.qc_mean,p.qc_sd,p.run_context,p.run_level_count,
      tl.mean,tl.sd,l.group_id
    FROM qc_points p
    LEFT JOIN qc_lots l ON l.id=(SELECT q.id FROM qc_lots q WHERE q.level=p.level AND q.lot_no=p.lot LIMIT 1)
    LEFT JOIN test_levels tl ON tl.test_id=p.test_id AND tl.level=p.level AND tl.qc_lot_id=l.id
    WHERE p.test_id=? AND p.voided=0${cutoff ? ' AND p.date<=?' : ''}`)
    .all(testId, ...(cutoff ? [cutoff] : [])) as (Omit<StoredRunPoint, 'qcMean' | 'qcSd' | 'runId'> & {
      qc_mean: number | null; qc_sd: number | null; group_id: string | null; mean: number | null; sd: number | null;
    })[];
  const grouped = new Map<string, MultiLevelSet<StoredRunPoint> & { pts: StoredRunPoint[] }>();
  for (const row of rows) {
    const key = JSON.stringify([row.level, row.lot]);
    let set = grouped.get(key);
    if (!set) {
      set = { key, level: row.level, mean: row.mean ?? row.qc_mean, sd: row.sd ?? row.qc_sd, pts: [] };
      grouped.set(key, set);
    }
    // Với dữ liệu chưa có dấu luồng, giới hạn so sánh hồi tố trong nhóm
    // lô cũ, không coi mọi mã lần trùng nhau trong CSDL là một lần chạy.
    set.pts.push({ ...row, runId: row.run_id, qcMean: row.qc_mean, qcSd: row.qc_sd,
      run_context: row.run_context || 'legacy:' + (row.group_id || key) });
  }
  for (const set of grouped.values()) set.pts.sort(compareQcPointOrder);
  return [...grouped.values()];
}

/** Chốt các mức làm loại cho từng điểm TRƯỚC khi lọc bớt mức đã thay lô.
 * Hai lần chạy trùng ngày và mã ở hai luồng có thể có kết luận trái nhau. */
export function markRuns<T extends QcPointLike & { id: string }>(db: Db, testId: string, sets: readonly MultiLevelSet<T>[], byPoint: Map<T, CombinedPointFlag>) {
  const rejected = new Map<string, number[]>();
  const key = (point: T) => JSON.stringify([point.run_context || '', qcRunKey(point)]);
  for (const set of sets) for (const point of set.pts) {
    if (byPoint.get(point)?.level !== 'rej') continue;
    const run = key(point), levels = rejected.get(run) ?? [];
    if (!levels.includes(set.level)) levels.push(set.level);
    rejected.set(run, levels);
  }
  // Huỷ do sự cố phân tích chỉ bỏ giá trị khỏi chuỗi, không phục hồi
  // các mức còn lại của lần chạy phải làm lại.
  const voids = db.prepare(`SELECT p.date,p.run_id,p.run_context,p.level,p.lot,l.group_id FROM qc_points p
    LEFT JOIN qc_lots l ON l.level=p.level AND l.lot_no=p.lot
    WHERE p.test_id=? AND p.voided=1 AND p.void_requires_rerun=1`).all(testId) as {
      date: string; run_id: string; run_context: string; level: number; lot: string; group_id: string | null;
    }[];
  for (const row of voids) {
    const context = row.run_context || 'legacy:' + (row.group_id || JSON.stringify([row.level, row.lot]));
    const run = JSON.stringify([context, qcRunKey({ date: row.date, runId: row.run_id })]);
    const levels = rejected.get(run) ?? [];
    if (!levels.includes(row.level)) levels.push(row.level);
    rejected.set(run, levels);
  }
  for (const levels of rejected.values()) levels.sort((a, b) => a - b);
  for (const [point, flag] of byPoint) flag.runRejectedBy = rejected.size ? rejected.get(key(point)) ?? [] : [];
  // Điểm đời cũ đọc trực tiếp có run_context rỗng. Chỉ ghép khi cùng
  // nhóm lô, tránh kéo theo cả lô song song có mã lần trùng.
  if (voids.some(row => !row.run_context)) {
    const members = db.prepare(`SELECT p.id,v.level FROM qc_points v
      JOIN qc_lots source ON source.level=v.level AND source.lot_no=v.lot
      JOIN qc_lots member ON member.group_id=source.group_id AND member.group_id<>''
      JOIN qc_points p ON p.test_id=v.test_id AND p.level=member.level AND p.lot=member.lot_no
        AND p.date=v.date AND p.run_id=v.run_id AND p.voided=0 AND p.run_context=''
      WHERE v.test_id=? AND v.voided=1 AND v.void_requires_rerun=1 AND v.run_context=''`)
      .all(testId) as { id: string; level: number }[];
    const flags = new Map(Array.from(byPoint, ([p, flag]) => [p.id, flag]));
    for (const { id, level } of members) {
      const flag = flags.get(id);
      if (flag && !flag.runRejectedBy?.includes(level)) flag.runRejectedBy = [...(flag.runRejectedBy ?? []), level].sort((a, b) => a - b);
    }
  }
  return byPoint;
}

export function evaluateInContext<T extends QcPointLike & { id: string }>(
  db: Db, testId: string, sets: readonly MultiLevelSet<T>[], levelCount: number, cutoff?: string,
  extraCuts: readonly QcCut[] = [], rules = ruleResolver(db, testId, levelCount),
): Map<T, CombinedPointFlag> {
  const contexts = new Set<string>();
  let visible = 0;
  for (const set of sets) for (const point of set.pts) {
    if (!point.run_context) continue;
    contexts.add(point.run_context);
    visible++;
  }
  // Chỉ đọc chuỗi ẩn khi có điểm thực sự thuộc cùng ngữ cảnh nhưng nằm
  // ngoài các cột hiển thị. Mức được khai báo có thể chưa từng chạy.
  const total = visible && (db.prepare(`SELECT COUNT(*) AS n FROM qc_points
    WHERE test_id=? AND voided=0 AND run_context IN (SELECT value FROM json_each(?))${cutoff ? ' AND date<=?' : ''}`)
    .get(testId, JSON.stringify([...contexts]), ...(cutoff ? [cutoff] : [])) as { n: number }).n;
  if (total <= visible) return markRuns(db, testId, sets, evaluateQcSetsWithRules(db, testId, sets, rules, extraCuts));
  const full = storedSets(db, testId, cutoff);
  const flags = markRuns(db, testId, full, evaluateQcSetsWithRules(db, testId, full, rules, extraCuts));
  const byId = new Map<string, CombinedPointFlag>();
  for (const [point, flag] of flags) byId.set(point.id, flag);
  const out = new Map<T, CombinedPointFlag>();
  for (const set of sets) for (const point of set.pts) {
    const flag = byId.get(point.id);
    if (flag) out.set(point, flag);
  }
  return out;
}

/** Mốc cắt sau sự cố có thể đổi kết luận của điểm đứng trước nó.
 * So sánh từng điểm của mọi lô, tránh để mức bị loại khác che thay đổi. */
export function cutChangesLockedPoint(db: Db, testId: string, cut: QcCut): boolean {
  const locks = new Set((db.prepare('SELECT ym FROM period_locks WHERE ym<=?').all(cut.date.slice(0, 7)) as { ym: string }[]).map(row => row.ym));
  if (!locks.size) return false;
  const sets = storedSets(db, testId);
  const rules = ruleResolver(db, testId, countOperationalLevels(db, testId));
  const before = evaluateQcSetsWithRules(db, testId, sets, rules);
  const after = evaluateQcSetsWithRules(db, testId, sets, rules, [cut]);
  for (const [point, prior] of before) {
    if (!locks.has(point.date.slice(0, 7))) continue;
    const next = after.get(point);
    if (!next || prior.level !== next.level || prior.rules.join('|') !== next.rules.join('|')) return true;
  }
  return false;
}

/** N26–N28. So sánh theo từng luồng, kể cả lô đã chuyển hoặc đang chạy
 * song song. Luật 2of3-2s có thể thay đổi cả lần chạy ngay trước điểm sửa. */
export function watchRunChanges(db: Db, testId: string, date: string, runId: string) {
  const read = () => {
    const sets = storedSets(db, testId);
    const rules = ruleResolver(db, testId, countOperationalLevels(db, testId));
    const flags = evaluateQcSetsWithRules(db, testId, sets, rules);
    const groups = new Map<string, MultiLevelSet<StoredRunPoint>[]>();
    for (const set of sets) {
      const streams = new Map<string, StoredRunPoint[]>();
      for (const point of set.pts) {
        const stream = streams.get(point.run_context) ?? [];
        stream.push(point);
        streams.set(point.run_context, stream);
      }
      for (const [key, pts] of streams) {
        const group = groups.get(key) ?? [];
        group.push({ ...set, pts });
        groups.set(key, group);
      }
    }
    const runs = new Map<string, Map<string, RunConclusion>>();
    for (const [key, group] of groups) runs.set(key, runConclusions(group, flags));
    return runs;
  };
  const before = read(), skip = new Set([qcRunKey({ date, runId })]);
  return () => {
    const after = read();
    return [...before].flatMap(([key, runs]) => changedRunConclusions(runs, after.get(key) ?? new Map(), skip));
  };
}
