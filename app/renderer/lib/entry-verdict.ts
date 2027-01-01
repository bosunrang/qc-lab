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

const CUSUM_TREND: Record<string, string> = {
  'CUSUM +h': 'lệch cao dần', 'CUSUM −h': 'lệch thấp dần', 'CUSUM ±h': 'lệch cả hai hướng',
};

/** Giải thích nhãn Cảnh báo ở danh mục khi lần chạy mới nhất đạt ngưỡng
 * CUSUM. Bảng nhập chỉ ghi luật Westgard nên tự nó không cho thấy lý do. */
export function cusumNotice(test: TestSummary | undefined): string {
  const trends = (test?.levels ?? []).flatMap(level => {
    const signal = level.latestRules.find(rule => Object.hasOwn(CUSUM_TREND, rule));
    return signal ? [`Mức ${level.level} ${CUSUM_TREND[signal]}`] : [];
  });
  return trends.length ? `Cảnh báo CUSUM: ${trends.join(', ')}. Tín hiệu này không tự loại điểm QC; xem biểu đồ ở Phân tích Westgard.` : '';
}

const rank = { ok: 0, none: 1, unevaluated: 2, warn: 3, incomplete: 4, rej: 5 };
/** `none`: hôm nay chưa chạy. */
export type TreeVerdict = keyof typeof rank;

/** Nhãn của danh mục Nhập QC theo ngày máy chủ. Chưa có điểm hôm nay thì không
 * mượn kết luận Đạt của ngày trước, nhưng vẫn giữ lần bị loại, cảnh báo và mức
 * thiếu Mean/SD để không che việc cần xử lý. */
export function treeVerdict(tests: TestSummary[], today: string): TreeVerdict {
  let worst: TreeVerdict = tests.length ? 'ok' : 'none', started = false;
  const raise = (status: TreeVerdict) => { if (rank[status] > rank[worst]) worst = status; };
  for (const test of tests) {
    if (test.levels.some(level => level.latestRequiresRerun)) return 'rej';
    const ranToday = test.levels.some(level => level.latest?.date === today);
    if (ranToday) {
      started = true;
      const last = test.levels.find(level => level.latest)?.latest;
      if (test.levels.some(level => level.latest?.date !== last?.date || level.latest?.runId !== last?.runId
        || level.latest?.runContext !== last?.runContext)) raise('incomplete');
    } else raise('none');
    for (const level of test.levels) {
      if (!level.latest) continue;
      raise(level.latestRunRejectedBy?.length ? 'rej' : Number.isFinite(level.mean) && level.sd != null && Number.isFinite(level.sd) && level.sd > 0
        ? level.latestVerdict : 'unevaluated');
    }
  }
  // Nhóm đã bắt đầu nhưng còn xét nghiệm chưa chạy, cùng cách gọi với thẻ máy ở Tổng quan.
  return worst === 'none' && started ? 'incomplete' : worst;
}
