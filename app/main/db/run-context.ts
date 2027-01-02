import type { Db } from './sqlite-like';
import { evaluateQcSetsWithRules, ruleResolver } from './westgard-evaluation';
import { countOperationalLevels, listOperationalLevels } from './operational-levels';
import { replacedLotOnDate } from '../domain/manage-validation';
import type { QcCut } from '../domain/qc-cuts';
import type { CombinedPointFlag, MultiLevelSet, QcPointLike } from '../domain/westgard-engine';
import { compareQcPointOrder, compareQcRunKey, qcRunKey } from '../domain/sort-order';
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

/** Lô của từng mức đang vận hành trong một lần chạy chính, để nhập bù ngày cũ
 * vẫn ghép đúng các mức đã chạy cùng nhau. `target` là mức và lô đang nhập. */
export function mainRunLots(db: Db, testId: string, run: { date: string; runId: string }, target: { level: number; lotId: string | null; replaced: boolean }): (string | null)[] {
  const levels = listOperationalLevels(db, testId);
  const historyOf = db.prepare('SELECT mean_sd_history_json FROM test_levels WHERE test_id=? AND level=?');
  const current = levels.map(row => row.level === target.level ? target.lotId : row.qc_lot_id);
  let past = target.replaced, ownLotReplaced = false;
  const dated = levels.map((row, index) => {
    const { mean_sd_history_json } = historyOf.get(testId, row.level) as { mean_sd_history_json: string };
    const old = replacedLotOnDate(mean_sd_history_json, row.qc_lot_id || '', run.date);
    if (row.level === target.level) { ownLotReplaced = !!old; return current[index]; }
    if (old && run.date < old.replacedOn) past = true;
    return old?.lotId ?? row.qc_lot_id;
  });
  // Người nhập đã chọn lô mới cho ngày trước khi đổi: cả lần chạy theo lô mới.
  if (ownLotReplaced && !target.replaced) return current;
  const used = new Set((db.prepare("SELECT DISTINCT run_context FROM qc_points WHERE test_id=? AND date=? AND run_id=? AND run_context<>''")
    .all(testId, run.date, run.runId) as { run_context: string }[]).map(row => row.run_context));
  const has = (lots: (string | null)[]) => used.has(JSON.stringify(['main', ...lots]));
  if (has(dated) !== has(current)) return has(dated) ? dated : current;
  return past ? dated : current;
}

interface StoredRunPoint extends QcPointLike {
  id: string; level: number; lot: string; date: string; run_id: string; runId: string;
  run_context: string; run_level_count: number; val: number; qcMean: number | null; qcSd: number | null;
}

/** Nhóm lô của từng điểm nhập trước khi có dấu luồng (run_context rỗng). Sau khi
 * chuyển lô, lô cũ rời sang nhóm lưu trữ còn lô giữ lại ở nhóm đang dùng, nên
 * không thể ghép theo group_id hiện tại: cùng một lần chạy sẽ bị tách và mất
 * vi phạm liên mức. Mỗi lần chạy chọn nhóm (đang dùng hoặc ảnh chụp lưu trữ)
 * gom được nhiều mức nhất, rồi tới nhóm mà lô đó vừa dùng ở lần trước. Lô chạy
 * song song thường chưa vào nhóm nào, nên các lô ứng viên được ghép với nhau. */
function legacyContexts(db: Db, testId: string): Map<string, string> {
  const rows = db.prepare(`SELECT p.id,p.level,p.lot,p.date,p.run_id,l.id AS lot_id,l.group_id,tl.id IS NOT NULL AS operating
    FROM qc_points p
    LEFT JOIN qc_lots l ON l.id=(SELECT q.id FROM qc_lots q WHERE q.level=p.level AND q.lot_no=p.lot LIMIT 1)
    LEFT JOIN test_levels tl ON tl.test_id=p.test_id AND tl.level=p.level AND tl.qc_lot_id=l.id
    WHERE p.test_id=? AND p.run_context='' ORDER BY p.entry_seq`).all(testId) as {
      id: string; level: number; lot: string; date: string; run_id: string; lot_id: string | null; group_id: string | null; operating: number;
    }[];
  const out = new Map<string, string>();
  if (!rows.length) return out;
  const archives = (db.prepare("SELECT id,archived_lot_ids_json FROM lot_groups WHERE archived_lot_ids_json<>'' ORDER BY rowid").all() as
    { id: string; archived_lot_ids_json: string }[]).flatMap(group => {
    try {
      const ids: unknown = JSON.parse(group.archived_lot_ids_json);
      return Array.isArray(ids) ? [{ id: group.id, lots: new Set(ids) }] : [];
    } catch { return []; }
  });
  const order = new Map(archives.map((group, index) => [group.id, index]));
  const candidates = new Set((db.prepare('SELECT DISTINCT to_lot_id AS id FROM lot_transitions').all() as { id: string }[]).map(row => row.id));
  const groupCache = new Map<string, string[]>();
  const groupsOf = (row: typeof rows[number]) => {
    if (!row.lot_id) return [];
    let ids = groupCache.get(row.lot_id);
    if (!ids) {
      ids = [...new Set([...archives.filter(group => group.lots.has(row.lot_id)).map(group => group.id), row.group_id || '',
        candidates.has(row.lot_id) ? 'parallel' : ''])].filter(Boolean);
      groupCache.set(row.lot_id, ids);
    }
    return ids;
  };
  const runs = new Map<string, typeof rows>();
  for (const row of rows) {
    const key = qcRunKey({ date: row.date, runId: row.run_id }), run = runs.get(key);
    if (run) run.push(row); else runs.set(key, [row]);
  }
  const lastGroup = new Map<string, string>();
  for (const key of [...runs.keys()].sort(compareQcRunKey)) {
    let rest = runs.get(key)!;
    while (rest.length) {
      let best: { id: string; lots: Set<string>; sticky: number } | undefined;
      for (const id of new Set(rest.flatMap(groupsOf))) {
        // Một nhóm có thể chứa hai lô cùng mức. Mỗi lần chạy chỉ ghép một lô
        // mỗi mức, ưu tiên lô đang vận hành.
        const byLevel = new Map<number, typeof rest[number]>();
        for (const row of rest) {
          const chosen = byLevel.get(row.level);
          if (groupsOf(row).includes(id) && (!chosen || (row.operating && !chosen.operating))) byLevel.set(row.level, row);
        }
        const lots = new Set([...byLevel.values()].map(row => row.lot_id!));
        const sticky = [...lots].filter(lot => lastGroup.get(lot) === id).length;
        if (!best || lots.size > best.lots.size || (lots.size === best.lots.size && (sticky > best.sticky
          || (sticky === best.sticky && (order.get(id) ?? Infinity) < (order.get(best.id) ?? Infinity))))) best = { id, lots, sticky };
      }
      if (!best) {
        for (const row of rest) out.set(row.id, 'legacy:' + JSON.stringify([row.level, row.lot]));
        break;
      }
      const { id, lots } = best;
      for (const row of rest) if (row.lot_id && lots.has(row.lot_id)) { out.set(row.id, 'legacy:' + id); lastGroup.set(row.lot_id, id); }
      rest = rest.filter(row => !row.lot_id || !lots.has(row.lot_id));
    }
  }
  return out;
}

/** Chuỗi riêng theo mức và lô. Chỉ dùng khi cần cả lô đã rời bảng nhập.
 * Một lô còn dùng giữ nguyên chuỗi trong mức qua lần đổi lô của mức khác.
 * Luật liên mức chỉ ghép những điểm mang cùng nhóm lúc nhập. */
function storedSets(db: Db, testId: string, cutoff?: string) {
  const rows = db.prepare(`SELECT p.id,p.level,p.lot,p.date,p.run_id,p.val,p.qc_mean,p.qc_sd,p.run_context,p.run_level_count,
      tl.mean,tl.sd
    FROM qc_points p
    LEFT JOIN qc_lots l ON l.id=(SELECT q.id FROM qc_lots q WHERE q.level=p.level AND q.lot_no=p.lot LIMIT 1)
    LEFT JOIN test_levels tl ON tl.test_id=p.test_id AND tl.level=p.level AND tl.qc_lot_id=l.id
    WHERE p.test_id=? AND p.voided=0${cutoff ? ' AND p.date<=?' : ''}`)
    .all(testId, ...(cutoff ? [cutoff] : [])) as (Omit<StoredRunPoint, 'qcMean' | 'qcSd' | 'runId'> & {
      qc_mean: number | null; qc_sd: number | null; mean: number | null; sd: number | null;
    })[];
  const legacy = rows.some(row => !row.run_context) ? legacyContexts(db, testId) : undefined;
  const grouped = new Map<string, MultiLevelSet<StoredRunPoint> & { pts: StoredRunPoint[] }>();
  for (const row of rows) {
    const key = JSON.stringify([row.level, row.lot]);
    let set = grouped.get(key);
    if (!set) {
      set = { key, level: row.level, mean: row.mean ?? row.qc_mean, sd: row.sd ?? row.qc_sd, pts: [] };
      grouped.set(key, set);
    }
    // Với dữ liệu chưa có dấu luồng, giới hạn so sánh hồi tố trong nhóm
    // lô lúc đó, không coi mọi mã lần trùng nhau trong CSDL là một lần chạy.
    set.pts.push({ ...row, runId: row.run_id, qcMean: row.qc_mean, qcSd: row.qc_sd,
      run_context: row.run_context || legacy!.get(row.id)! });
  }
  for (const set of grouped.values()) set.pts.sort(compareQcPointOrder);
  return [...grouped.values()];
}

/** Đánh giá mọi chuỗi còn điểm, kể cả lô đã thay. `targetOf` tra Mean/SD cho
 * lô cũ có điểm chưa lưu ảnh chụp dải. */
export function evaluateStored(db: Db, testId: string, targetOf: (level: number, lot: string) => { mean: number; sd: number } | null) {
  const sets = storedSets(db, testId);
  for (const set of sets) {
    if (set.mean != null && set.sd != null) continue;
    const target = targetOf(set.level, set.pts[0].lot);
    if (target) ({ mean: set.mean, sd: set.sd } = target);
  }
  const levelCount = countOperationalLevels(db, testId) || new Set(sets.map(set => set.level)).size;
  const byPoint = markRuns(db, testId, sets, evaluateQcSetsWithRules(db, testId, sets, ruleResolver(db, testId, levelCount)));
  return { sets, byPoint, levelCount };
}

/** Chốt các mức làm loại cho từng điểm TRƯỚC khi lọc bớt mức đã thay lô.
 * Hai lần chạy trùng ngày và mã ở hai luồng có thể có kết luận trái nhau. */
export function markRuns<T extends QcPointLike & { id: string }>(db: Db, testId: string, sets: readonly MultiLevelSet<T>[], byPoint: Map<T, CombinedPointFlag>) {
  const rejected = new Map<string, number[]>();
  // Huỷ do sự cố phân tích chỉ bỏ giá trị khỏi chuỗi, không phục hồi
  // các mức còn lại của lần chạy phải làm lại.
  const voids = db.prepare(`SELECT id,date,run_id,run_context,level FROM qc_points
    WHERE test_id=? AND voided=1 AND void_requires_rerun=1`).all(testId) as {
      id: string; date: string; run_id: string; run_context: string; level: number;
    }[];
  const legacy = voids.some(row => !row.run_context) || sets.some(set => set.pts.some(point => !point.run_context))
    ? legacyContexts(db, testId) : undefined;
  const key = (point: T) => JSON.stringify([point.run_context || legacy?.get(point.id) || '', qcRunKey(point)]);
  for (const set of sets) for (const point of set.pts) {
    if (byPoint.get(point)?.level !== 'rej') continue;
    const run = key(point), levels = rejected.get(run) ?? [];
    if (!levels.includes(set.level)) levels.push(set.level);
    rejected.set(run, levels);
  }
  for (const row of voids) {
    const context = row.run_context || legacy!.get(row.id)!;
    const run = JSON.stringify([context, qcRunKey({ date: row.date, runId: row.run_id })]);
    const levels = rejected.get(run) ?? [];
    if (!levels.includes(row.level)) levels.push(row.level);
    rejected.set(run, levels);
  }
  for (const levels of rejected.values()) levels.sort((a, b) => a - b);
  for (const [point, flag] of byPoint) flag.runRejectedBy = rejected.size ? rejected.get(key(point)) ?? [] : [];
  return byPoint;
}

export function evaluateInContext<T extends QcPointLike & { id: string }>(
  db: Db, testId: string, sets: readonly MultiLevelSet<T>[], levelCount: number, cutoff?: string,
  extraCuts: readonly QcCut[] = [], rules = ruleResolver(db, testId, levelCount),
): Map<T, CombinedPointFlag> {
  const contexts = new Set<string>();
  let visible = 0;
  for (const set of sets) for (const point of set.pts) {
    contexts.add(point.run_context || '');
    visible++;
  }
  // Chỉ đọc chuỗi ẩn khi có điểm thực sự thuộc cùng ngữ cảnh nhưng nằm
  // ngoài các cột hiển thị. Mức được khai báo có thể chưa từng chạy. Điểm
  // đời cũ (ngữ cảnh rỗng) cũng đi đường này, để nhập thêm một điểm mới
  // không đổi cách ghép các lần chạy trước đó.
  const total = visible && (db.prepare(`SELECT COUNT(*) AS n FROM qc_points
    WHERE test_id=? AND voided=0 AND run_context IN (SELECT value FROM json_each(?))${cutoff ? ' AND date<=?' : ''}`)
    .get(testId, JSON.stringify([...contexts]), ...(cutoff ? [cutoff] : [])) as { n: number }).n;
  if (total <= visible) return markRuns(db, testId, sets, evaluateQcSetsWithRules(db, testId, sets, rules, extraCuts));
  const full = storedSets(db, testId, cutoff);
  // Điểm đời cũ có thể thiếu ảnh chụp Mean/SD. Nơi gọi đã tra dải của đúng lô
  // (kể cả từ lịch sử), chuỗi đầy đủ chỉ biết dải của lô đang gán.
  const targets = new Map<string, MultiLevelSet<T>>();
  for (const set of sets) for (const point of set.pts) targets.set(point.id, set);
  for (const set of full) {
    const known = set.pts.find(point => targets.has(point.id));
    if (known) ({ mean: set.mean, sd: set.sd } = targets.get(known.id)!);
  }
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

/** N26–N28. So sánh theo từng luồng, kể cả lô đã chuyển
 * hoặc đang chạy song song. */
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
