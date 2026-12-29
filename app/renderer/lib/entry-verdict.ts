import type { QcPointView, TestSummary } from '../../shared/qc-api';

/** Không suy ra Đạt từ giá trị mặc định của điểm chưa được đánh giá. */
export function entryVerdict(point: QcPointView) {
  if ('chartVerdict' in point && point.chartVerdict === 'none') return 'none';
  return point.verdict;
}

/** Điểm từng mức do main sắp theo thứ tự lần chạy. Không lấy lần đạt
 * cũ che lần bị loại mới hơn. Mức chưa nhập được đánh dấu riêng trên hàng. */
export function entryDaySummary(runsByLevel: QcPointView[][]) {
  const latest = runsByLevel.flatMap(runs => runs.slice(-1));
  const pending = latest.filter(p => p.verdict === 'rej' || p.runRejectedBy?.length);
  const evaluated = latest.filter(p => entryVerdict(p) !== 'none');
  const rejected = new Set(evaluated.flatMap(p => p.verdict === 'rej' ? p.rejectRules ?? p.rules : []));
  const warnings = new Set(evaluated.flatMap(p => p.rules.filter(rule => !rejected.has(rule))));
  const incomplete = latest.length !== runsByLevel.length || latest.some(p =>
    p.date !== latest[0].date || p.run_id !== latest[0].run_id || p.run_context !== latest[0].run_context);
  const verdict = !latest.length ? null : pending.length ? 'rej'
    : incomplete ? 'incomplete' : evaluated.some(p => p.verdict === 'warn') ? 'warn'
    : evaluated.length < latest.length || latest.some(p => p.accepted === false) ? 'none' : 'ok';
  return {
    verdict, filled: latest.length, pendingLevels: pending.map(p => 'Mức ' + p.level),
    rejRules: [...rejected], warnRules: [...warnings],
  };
}

const rank = { none: 0, ok: 1, unevaluated: 2, warn: 3, incomplete: 4, rej: 5 };
export type TreeVerdict = keyof typeof rank;

export function treeVerdict(tests: TestSummary[]): TreeVerdict {
  let worst: TreeVerdict = 'none';
  for (const test of tests) {
    const last = test.levels.find(level => level.latest)?.latest;
    if (test.levels.some(level => level.latestRequiresRerun)) return 'rej';
    if (last && test.levels.some(level => !level.latest || level.latest.date !== last.date || level.latest.runId !== last.runId
      || level.latest.runContext !== last.runContext)
      && rank[worst] < rank.incomplete) worst = 'incomplete';
    for (const level of test.levels) {
      if (!level.latest) continue;
      const status = level.latestRunRejectedBy?.length ? 'rej' : Number.isFinite(level.mean) && level.sd != null && Number.isFinite(level.sd) && level.sd > 0
        ? level.latestVerdict : 'unevaluated';
      if (rank[status] > rank[worst]) worst = status;
    }
  }
  return worst;
}
