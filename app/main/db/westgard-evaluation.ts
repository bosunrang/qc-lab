import type { Db } from './sqlite-like';
import { combinedWestgardByPoint, pointTarget, type CombinedPointFlag, type MultiLevelSet, type QcPointLike, type RuleFunctions } from '../domain/westgard-engine';
import { errorTypeDetail, ERROR_CLASS_LABEL } from '../domain/westgard-rules';
import type { LevelAnalysis } from '../../shared/qc-api';
import { makeIsOnLayered, makeRuleActionLayered, makeScopeOf } from '../domain/rule-config';
import type { QcCut } from '../domain/qc-cuts';
import { countOperationalLevels } from './operational-levels';
import { ruleConfigVersions, ruleVersionIndexOf, runEntrySnapshots, type RuleConfigVersion } from './rule-config-history';

type AnalysisPoint = LevelAnalysis['points'][number];

/** Hai đường đọc lô dùng chung kết luận. markRuns đã xác định các mức gây
 * loại theo ngữ cảnh lần chạy trước khi lọc các lô không còn hiển thị. */
export function analysisPoint(
  row: QcPointLike & Pick<AnalysisPoint, 'id' | 'date' | 'runId' | 'val'>,
  target: { mean: number | null; sd: number | null } | undefined,
  flag: CombinedPointFlag, accepted: boolean, cusumSignal: AnalysisPoint['cusumSignal'] = null,
): AnalysisPoint {
  const { id, date, runId, val, run_context: runContext } = row;
  if (!target || !Number.isFinite(flag.z)) {
    return { id, date, runId, runContext, val, z: NaN, verdict: 'none', rules: [], supportRules: [], accepted: false,
      runRejected: false, targetMean: null, targetSd: null, cusumSignal: null, errorType: '—', errorDesc: '' };
  }
  const { mean, sd } = pointTarget(row, target.mean, target.sd);
  const { rules, supportRules, runRejectedBy = [] } = flag;
  const detail = cusumSignal
    ? { type: ERROR_CLASS_LABEL.SE, desc: 'Xu hướng CUSUM đạt ngưỡng quyết định, cần rà soát nguyên nhân hệ thống.' }
    : errorTypeDetail(rules);
  return { id, date, runId, runContext, val, z: flag.z, verdict: flag.level, rules, supportRules, accepted,
    runRejected: runRejectedBy.length > 0, runRejectedBy, targetMean: mean, targetSd: sd,
    cusumSignal, errorType: detail.type, errorDesc: detail.desc };
}

/** Mốc bắt đầu lại chuỗi của một xét nghiệm (`domain/qc-cuts.ts`). Mốc được
 * ghi khi cho phép hoạt động trở lại một hồ sơ NCE (lần chạy rerun), hoặc do
 * migration chuyển từ hồ sơ phiên bản cũ đã duyệt và hiệu quả (mốc theo ngày).
 * Hồ sơ đã cho chạy lại không huỷ được, nên mốc không bị gỡ ngược. */
export function qcCuts(db: Db, testId: string): QcCut[] {
  const rows = db.prepare('SELECT date, run_id FROM nce_cuts WHERE test_id=? ORDER BY date, run_id').all(testId) as { date: string; run_id: string | null }[];
  return rows.map((row) => ({ date: row.date, runId: row.run_id }));
}

function ruleFunctions(version: RuleConfigVersion, levelCount: number): RuleFunctions {
  const on = makeIsOnLayered(version.globalRules, version.actions, levelCount);
  const scope = makeScopeOf(version.scopes, levelCount);
  return {
    levelCount,
    actionOf: makeRuleActionLayered(version.globalRules, version.actions, levelCount),
    within: (rule) => on(rule) && ['within', 'both'].includes(scope(rule)),
    across: (rule) => on(rule) && ['across', 'both'].includes(scope(rule)),
  };
}

type RunLike = Pick<QcPointLike, 'date' | 'runId' | 'run_context' | 'run_level_count'>;

/** Cấu hình luật theo LẦN CHẠY của một xét nghiệm (GV2, không hồi tố — xem
 * `db/rule-config-history.ts`): `at(run)` trả các hàm luật đang hiệu lực lúc
 * lần chạy đó được nhập. Số mức đã chốt quyết định luật mặc định dù chưa
 * nhập đủ điểm. Dữ liệu cũ chưa có số mức thì dùng cấu hình của tập đọc. */
export function ruleResolver(db: Db, testId: string, levelCount: number) {
  const versions = ruleConfigVersions(db, testId);
  const cache = versions.map(() => new Map<number, RuleFunctions>());
  const get = (index: number, count: number) => {
    let fns = cache[index].get(count);
    if (!fns) {
      fns = ruleFunctions(versions[index], count);
      cache[index].set(count, fns);
    }
    return fns;
  };
  let snapshots: ReturnType<typeof runEntrySnapshots> | undefined;
  const at = (run: RunLike) => {
    // Không quét lại bảng điểm khi chưa đổi cấu hình và đã có số mức
    // trên dòng. Giá trị 0 dùng cho tập đánh giá thử chưa chốt số mức.
    const snapshot = versions.length > 1 || run.run_level_count == null
      ? (snapshots ??= runEntrySnapshots(db, testId))(run) : undefined;
    const count = run.run_level_count ?? snapshot?.levelCount ?? 0;
    const index = versions.length > 1 ? ruleVersionIndexOf(versions, snapshot?.seq) : 0;
    return get(index, Number.isInteger(count) && count > 0 ? count : levelCount);
  };
  return { at, latest: get(versions.length - 1, levelCount) };
}

/** Hành động của từng luật cho một xét nghiệm (mặc định chung + ghi đè) tại
 * một lần chạy — cùng phép phân giải mà `evaluateQcSets()` dùng để kết luận
 * loại bỏ. Không truyền `run` thì lấy cấu hình hiện hành. */
export function testRuleActionOf(db: Db, testId: string, run?: RunLike & { date: string; runId: string }) {
  // Luật bật sẵn phụ thuộc số mức đang vận hành (WG-26), cùng số mức mà
  // `activeEvaluationOf()` dùng để kết luận.
  const rules = ruleResolver(db, testId, countOperationalLevels(db, testId));
  return (run ? rules.at(run) : rules.latest).actionOf;
}

/** `extraCuts`: mốc giả định chưa ghi, để đánh giá lần rerun ứng viên TRONG
 * giai đoạn mới trước khi cho chạy lại (D-04).
 *
 * Quét trọn chuỗi theo thứ tự ngày, lần chạy và mức. Kết luận và dấu bằng
 * chứng đều theo bộ luật của điểm kích hoạt, kể cả khi điểm trước thuộc
 * phiên bản khác hoặc một mức tạm nghỉ. Không cắt riêng lịch sử từng mức
 * ở mốc đổi luật vì thứ tự nhập có thể khác thứ tự ngày. */
export function evaluateQcSets<T extends QcPointLike>(db: Db, testId: string, sets: readonly MultiLevelSet<T>[], levelCount?: number, extraCuts: readonly QcCut[] = []): Map<T, CombinedPointFlag> {
  const configuredLevelCount = Number.isInteger(levelCount) && levelCount! > 0 ? levelCount! : new Set(sets.map(set => set.level)).size;
  return evaluateQcSetsWithRules(db, testId, sets, ruleResolver(db, testId, configuredLevelCount), extraCuts);
}

/** Như `evaluateQcSets()` với bộ phân giải luật nơi gọi đã dựng (và còn
 * dùng tiếp), để không đọc lại thứ tự nhập của cả xét nghiệm hai lần. */
export function evaluateQcSetsWithRules<T extends QcPointLike>(db: Db, testId: string, sets: readonly MultiLevelSet<T>[], rules: ReturnType<typeof ruleResolver>, extraCuts: readonly QcCut[] = []): Map<T, CombinedPointFlag> {
  const cuts = [...qcCuts(db, testId), ...extraCuts];
  // Một lần phân giải cho mỗi điểm. Giữ đường quét nhanh khi cả chuỗi
  // có cùng bộ luật, kể cả lúc xem lại một lô cũ.
  const byPoint = new Map<T, RuleFunctions>();
  let first: RuleFunctions | undefined;
  for (const set of sets) for (const point of set.pts) {
    const fns = rules.at(point);
    first ??= fns;
    if (fns !== first) byPoint.set(point, fns);
  }
  const fns = first ?? rules.latest;
  return combinedWestgardByPoint(sets, fns.within, fns.across, fns.actionOf, cuts, byPoint.size ? point => byPoint.get(point) ?? fns : undefined, fns.levelCount);
}
