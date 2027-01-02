// Đánh giá Westgard phục vụ hồ sơ NCE: chụp snapshot một lần chạy, liệt kê
// lần chạy bị loại cho hàng chờ, và kết luận từng lần chạy cho khoảng nghi
// ngờ. Tập điểm giống hệt trang Phân tích Westgard (`activeLevels()` trong
// `ipc/westgard-handlers.ts`): mức đang vận hành, điểm chưa huỷ của đúng lô
// đang gán. Kiểm lại bằng chứng đã chốt dùng đúng chuỗi lô lịch sử của nó.
// Mốc cắt đọc từ `nce_cuts`, cộng mốc giả định khi đánh giá rerun.
import type { Db } from './sqlite-like';
import { isTestInActivePanel, listOperationalLevels } from './operational-levels';
import { evaluateInContext, evaluateStored } from './run-context';
import { createHistoricalWestgard } from './historical-westgard';
import { evaluatedPointIds, recordOfRun, runSnapshotOf } from './nce-repository';
import { suspendedNceIds } from './nce-repository';
import type { EqaNceEvidence, NceRunRow } from '../../shared/qc-api';
import { ruleResolver, testRuleActionOf } from './westgard-evaluation';
import type { QcCut } from '../domain/qc-cuts';
import { rejectingRules, type CombinedPointFlag } from '../domain/westgard-engine';
import { compareQcPointOrder, compareQcRunKey, qcRunKey } from '../domain/sort-order';
import type { NceRunKey, NceRunPoint, NceRunSnapshot, NceStatus } from '../domain/nce/types';
import { buildNceQueue, type NceQueuePoint, type NceQueueRow } from '../domain/nce/queue';
import type { NceRunMark, NceRunOutcome, NceSuspectChain } from '../domain/nce/patient-impact';
import { nceRejectedRunMembers, nceRunMembers } from '../domain/nce/rerun';
import { computeTechnicalPrefill, STABLE_POINTS, teaUsage, type NceTechnicalPrefillView } from '../domain/nce/technical-prefill';
import { sha256Hex } from '../domain/sha256';
import { nceChecklistHints } from '../domain/nce/checklist-hints';
import { capturePointTea } from './operational-tea';
import type { MeanSdHistoryEntry } from '../domain/manage-validation';
import { biasPercent } from '../domain/nce/technical-prefill';
import { viDate } from '../domain/local-date';

interface EvalPoint { id: string; date: string; run_id: string; runId: string; level: number; lot: string; val: number; qcMean: number | null; qcSd: number | null; run_context: string; run_level_count: number }

function lotPoints(db: Db, testId: string, level: number, lot: string): EvalPoint[] {
  const rows = db.prepare(`SELECT id,date,run_id,level,lot,val,qc_mean,qc_sd,run_context,run_level_count FROM qc_points
    WHERE test_id=? AND level=? AND voided=0 AND lot=?`).all(testId, level, lot) as
    { id: string; date: string; run_id: string; level: number; lot: string; val: number; qc_mean: number | null; qc_sd: number | null; run_context: string; run_level_count: number }[];
  return rows.map((row) => ({ ...row, runId: row.run_id, qcMean: row.qc_mean, qcSd: row.qc_sd })).sort(compareQcPointOrder);
}

function operationalSets(db: Db, testId: string) {
  const inActivePanel = isTestInActivePanel(db, testId);
  return listOperationalLevels(db, testId).map((level) => ({ level: level.level, lot: level.lot_no, mean: level.mean, sd: level.sd,
    pts: inActivePanel ? lotPoints(db, testId, level.level, level.lot_no) : [] }));
}

function evaluate(db: Db, testId: string, extraCuts: readonly QcCut[] = []) {
  const sets = operationalSets(db, testId);
  return { sets, byPoint: evaluateInContext(db, testId, sets, sets.length, undefined, extraCuts), levelCount: sets.length };
}

/** Chuỗi QC theo lô đang dùng tại thời điểm chạy. Lô đã thay vẫn được tính,
 * lô chạy song song chờ chuyển thì không. Chưa đổi lô thì trùng `evaluate()`. */
function evaluateByLot(db: Db, testId: string) {
  const keyOf = (p: { level: number; lot: string }) => JSON.stringify([p.level, p.lot]);
  const operating = new Set(isTestInActivePanel(db, testId)
    ? listOperationalLevels(db, testId).map(l => keyOf({ level: l.level, lot: l.lot_no })) : []);
  const series = db.prepare(`SELECT DISTINCT level,lot,substr(run_context,1,11)='["parallel"' AS parallel
    FROM qc_points WHERE test_id=? AND voided=0`).all(testId) as { level: number; lot: string; parallel: number }[];
  if (series.every(s => operating.has(keyOf(s)) !== !!s.parallel)) return evaluate(db, testId);
  const lotId = db.prepare('SELECT id FROM qc_lots WHERE level=? AND lot_no=? LIMIT 1');
  const { lotMeanSd } = createHistoricalWestgard(db);
  const { sets, byPoint, levelCount } = evaluateStored(db, testId, (level, lot) => {
    const row = lotId.get(level, lot) as { id: string } | undefined;
    return row ? lotMeanSd(testId, level, row.id) : null;
  });
  // Điểm nhập trước khi có dấu luồng: nhận ra lô song song qua hồ sơ chuyển lô chưa duyệt.
  const trial = new Set((db.prepare(`SELECT l.level,l.lot_no AS lot FROM lot_transitions t JOIN qc_lots l ON l.id=t.to_lot_id
    WHERE t.status<>'accepted'`).all() as { level: number; lot: string }[]).map(keyOf).filter(key => !operating.has(key)));
  return { levelCount, byPoint, sets: sets.map(set => ({ ...set, pts: set.pts.filter(p =>
    !p.run_context.startsWith('["parallel"') && !(p.run_context.startsWith('legacy:') && trial.has(keyOf(p)))) })) };
}

type DesignLevel = NonNullable<NceRunSnapshot['design']>[number];

/** D-22. Khôi phục cả lô chưa nhập điểm từ danh sách lô lúc chạy.
 * Với dữ liệu cũ chưa lưu ngữ cảnh, chỉ bổ sung từ cấu hình còn khớp. */
function designOf(db: Db, testId: string, reference: NceRunSnapshot): DesignLevel[] {
  if (reference.design?.length) return [...reference.design];
  const members = nceRunMembers(reference);
  const design = new Map(members.map(({ level, lot, mean, sd }) => [level, { level, lot, mean, sd }]));
  const anchor = members.find(p => p.verdict === 'rej') ?? members.find(p => p.verdict !== 'none');
  if (!anchor) return [...design.values()];
  const context = anchor.runContext || (db.prepare('SELECT run_context FROM qc_points WHERE id=?').get(anchor.pointId) as { run_context: string } | undefined)?.run_context;
  if (context) {
    let ids: unknown;
    try { ids = JSON.parse(context); } catch { ids = []; }
    if (Array.isArray(ids)) for (const id of ids.slice(1)) {
      if (typeof id !== 'string') continue;
      const level = db.prepare(`SELECT l.level, l.lot_no AS lot, t.mean, t.sd FROM qc_lots l
        LEFT JOIN test_levels t ON t.test_id=? AND t.level=l.level AND t.qc_lot_id=l.id WHERE l.id=?`).get(testId, id) as DesignLevel | undefined;
      if (level && !design.has(level.level)) design.set(level.level, level);
    }
  } else {
    const current = listOperationalLevels(db, testId);
    if (members.every(p => current.some(l => l.level === p.level && l.lot_no === p.lot))) {
      for (const l of current) if (!design.has(l.level)) design.set(l.level, { level: l.level, lot: l.lot_no, mean: l.mean, sd: l.sd });
    }
  }
  return [...design.values()];
}

/** Chuỗi điểm theo đúng mức + lô đã chụp trong một snapshot (không theo lô
 * đang gán hiện tại, có thể đã đổi sau sự cố). */
function referenceSets(db: Db, testId: string, reference: NceRunSnapshot) {
  return designOf(db, testId, reference).map((p) => ({ level: p.level, lot: p.lot, key: `${p.level}:${p.lot}`, mean: p.mean, sd: p.sd,
    pts: lotPoints(db, testId, p.level, p.lot) }));
}

function evaluateReference(db: Db, testId: string, reference: NceRunSnapshot, extraCuts: readonly QcCut[] = []) {
  const sets = referenceSets(db, testId, reference);
  return { sets, byPoint: evaluateInContext(db, testId, sets, new Set(sets.map((s) => s.level)).size, undefined, extraCuts), levelCount: sets.length };
}

function verdictOf(flag: CombinedPointFlag | undefined): NceRunPoint['verdict'] {
  return flag && Number.isFinite(flag.z) ? flag.level : 'none';
}

/** Snapshot MỌI điểm của một lần chạy (mọi mức, kể cả đã huỷ hay khác lô).
 * Điểm ngoài tập đang vận hành mang kết luận `none`. `extraCuts` để đánh giá
 * lần rerun trong giai đoạn mới (D-04). */
export function nceRunSnapshot(db: Db, testId: string, run: NceRunKey, extraCuts: readonly QcCut[] = [], reference?: NceRunSnapshot): NceRunSnapshot {
  // Khi kiểm lại bằng chứng đã cho chạy lại, dùng đúng chuỗi lô đã chốt,
  // không dùng lô hiện hành có thể đã đổi. Vẫn đọc giá trị/điểm huỷ hiện tại
  // và tính lại bằng engine chung, không tin verdict đã lưu trong snapshot.
  const { sets, byPoint } = reference ? evaluateReference(db, testId, reference, extraCuts) : evaluate(db, testId, extraCuts);
  const flagById = new Map<string, { flag: CombinedPointFlag; mean: number | null; sd: number | null }>();
  for (const set of sets) for (const point of set.pts) {
    const flag = byPoint.get(point);
    if (flag) flagById.set(point.id, { flag, mean: point.qcMean ?? set.mean, sd: point.qcSd ?? set.sd });
  }
  const rows = db.prepare('SELECT id,level,lot,val,voided,void_requires_rerun,qc_mean,qc_sd,run_context,run_level_count,tea_snapshot_json FROM qc_points WHERE test_id=? AND date=? AND run_id=? ORDER BY level')
    .all(testId, run.date, run.runId) as { id: string; level: number; lot: string; val: number; voided: number; void_requires_rerun: number; qc_mean: number | null; qc_sd: number | null; run_context: string; run_level_count: number; tea_snapshot_json: string }[];
  const rules = ruleResolver(db, testId, sets.length);
  const contexts = new Set(reference ? nceRunMembers(reference).map(point => point.runContext).filter(Boolean) : []);
  const snapshot: NceRunSnapshot = {
    testId, date: run.date, runId: run.runId,
    points: rows.map((row) => {
      const inScope = sets.some(s => s.level === row.level && s.lot === row.lot) && (!contexts.size || contexts.has(row.run_context));
      const found = !inScope || row.voided ? undefined : flagById.get(row.id);
      return {
        pointId: row.id, level: row.level, lot: row.lot, voided: !!row.voided, val: row.val,
        ...(row.voided && row.void_requires_rerun ? { voidRequiresRerun: true } : {}),
        teaSnapshot: readPointTea(row.tea_snapshot_json),
        runContext: row.run_context, inScope, twoOfThreeRuns: found?.flag.twoOfThreeRuns,
        mean: found?.mean ?? row.qc_mean, sd: found?.sd ?? row.qc_sd,
        z: found && Number.isFinite(found.flag.z) ? found.flag.z : null,
        verdict: verdictOf(found?.flag), rules: found ? [...found.flag.rules] : [],
        rejectRules: found ? rejectingRules(found.flag.rules, rules.at({ ...run, run_context: row.run_context, run_level_count: row.run_level_count }).actionOf) : [],
      };
    }),
  };
  snapshot.design = designOf(db, testId, snapshot);
  return snapshot;
}

/** Chỉ nhận điểm bị loại trực tiếp hoặc theo lần chạy trong cùng nhóm lô.
 * Phân biệt điểm đã có trong lần khởi đầu với mức chỉ mới cấu hình. */
export function nceTriggerAdditions(db: Db, trigger: NceRunSnapshot): NceRunPoint[] {
  const current = nceRunSnapshot(db, trigger.testId, trigger, [], trigger);
  const known = new Set(nceRunMembers(trigger).filter(p => !p.voided && p.verdict !== 'none').map(p => p.pointId));
  return nceRejectedRunMembers(current).map(({ point }) => point).filter(p => !known.has(p.pointId));
}

/** D-04. Đổi lô cùng mức vẫn được phép, nhưng không được gỡ hẳn
 * mức đã đo khi sự cố chưa có lần xác minh đạt. */
export function nceRequiringLevel(db: Db, testId: string, level: number): string | null {
  const rows = db.prepare(`SELECT n.nce_id, n.status, r.* FROM nce_records n JOIN nce_runs r ON n.id=r.nce_record_id
    WHERE n.test_id=? AND n.status IN ('open','released') AND n.source='iqc' AND r.role='trigger'`).all(testId) as unknown as (NceRunRow & { nce_id: string; status: string })[];
  const suspended = rows.some(r => r.status === 'released') ? suspendedNceIds(db) : null;
  for (const row of rows) {
    if (row.status !== 'open' && !suspended?.has(row.nce_record_id)) continue;
    const trigger = runSnapshotOf(row);
    if (nceRunMembers(trigger).some(p => p.level === level) || nceTriggerAdditions(db, trigger).some(p => p.level === level)) return row.nce_id;
  }
  return null;
}

/** Chỉ đính chính lần hỏng thêm nếu mọi điểm gây loại thực sự đã huỷ
 * do nhập nhầm, đồng thời dữ liệu thay thế không còn vi phạm. */
export function nceRepeatEntryError(db: Db, saved: NceRunSnapshot) {
  const rejected = nceRunMembers(saved).filter(p => !p.voided && p.verdict === 'rej');
  if (!rejected.length) return null;
  const lookup = db.prepare(`SELECT id, void_reason AS reason FROM qc_points WHERE id=? AND test_id=? AND date=? AND run_id=?
    AND voided=1 AND void_kind='data-entry'`);
  const voids = rejected.map(p => lookup.get(p.pointId, saved.testId, saved.date, saved.runId) as { id: string; reason: string } | undefined);
  if (!voids.every(v => !!v)) return null;
  const live = nceRunMembers(nceRunSnapshot(db, saved.testId, saved, [], saved)).filter(p => !p.voided);
  if (live.some(p => p.verdict === 'rej' || p.verdict === 'none')) return null;
  const basis = { voids, replacements: live.map(p => ({ id: p.pointId, level: p.level, val: p.val, lot: p.lot })) };
  return { ...basis, fingerprint: sha256Hex(JSON.stringify(basis)) };
}

/** So sánh theo ID để phát hiện cả khi chỉ một phần lần chạy đổi
 * kết luận sau khi bắt đầu chuỗi mới (D-03, D-15). */
export function nceCutEffects(db: Db, testId: string, cut: NceRunKey) {
  const before = evaluate(db, testId), after = evaluate(db, testId, [cut]);
  const current = new Map(after.sets.flatMap(s => s.pts.map(p => [p.id, after.byPoint.get(p)] as const)));
  return before.sets.flatMap(s => s.pts.flatMap(point => {
    const previous = before.byPoint.get(point), next = current.get(point.id);
    if (!previous || (previous.level !== 'rej' && !previous.runRejectedBy?.length) || next?.level === 'rej' || next?.runRejectedBy?.length) return [];
    const owner = recordOfRun(db, testId, point.date, point.run_id, [point.id], true);
    return [{ date: point.date, runId: point.run_id, level: s.level, lot: point.lot, pointId: point.id, val: point.val,
      before: previous.level, rules: previous.rules, rejectedBy: previous.runRejectedBy, after: verdictOf(next), afterRules: next?.rules,
      recordId: owner?.id, nceId: owner?.nce_id }];
  }));
}

/** Sau khi huỷ hồ sơ, lần hỏng có thể đã rời bảng nhập do dừng Panel
 * hay đổi lô. Dựng lại bằng chứng từ ảnh chụp, bỏ các điểm huỷ do nhập sai.
 * Điểm huỷ vì sự cố phân tích vẫn là lần hỏng phải xử lý. */
export function nceFailureSnapshot(db: Db, testId: string, run: NceRunKey): NceRunSnapshot {
  let current = nceRunSnapshot(db, testId, run);
  const backfilled = backfilledRun(db, testId, run);
  if (backfilled && nceRejectedRunMembers(current).every(({ point }) => point.runContext === backfilled.points[0].runContext)) {
    current = nceRunSnapshot(db, testId, run, [], backfilled);
  }
  const prior = db.prepare(`SELECT r.* FROM nce_runs r JOIN nce_records n ON n.id=r.nce_record_id
    WHERE r.test_id=? AND r.date=? AND r.run_id=? AND r.role<>'rerun' AND n.status='cancelled'
    ORDER BY r.attached_at DESC`).all(testId, run.date, run.runId) as unknown as NceRunRow[];
  for (const row of prior) {
    const old = runSnapshotOf(row);
    const live = new Set(current.points.filter(p => !p.voided).map(p => p.pointId));
    const saved = nceRejectedRunMembers(old).filter(({ point }) => live.has(point.pointId));
    const known = new Set(nceRejectedRunMembers(current).map(({ point }) => point.pointId));
    const byId = new Map(nceRunMembers(old).filter(p => !p.voided).map(p => [p.pointId, p]));
    const voided = current.points.some(p => p.voided && p.voidRequiresRerun && byId.has(p.pointId));
    if (!voided && !saved.some(({ point }) => !known.has(point.pointId))) continue;
    current.points = current.points.map(p => {
      const before = byId.get(p.pointId);
      if (!before || p.verdict === 'rej') return p;
      return !p.voided ? before : p.voidRequiresRerun ? { ...before, voidRequiresRerun: true } : p;
    });
    current.design = designOf(db, testId, old);
  }
  // Điểm trước phiên bản 28 chỉ có thể chốt theo cấu hình lúc lập hồ sơ.
  for (const point of current.points) {
    if (!point.teaSnapshot && !point.voided) point.teaSnapshot = capturePointTea(db, testId, point.mean, point.level);
  }
  return current;
}

/** Chuỗi của các lô đã thay có điểm nhập bù SAU khi đổi lô. Lần chạy bị loại
 * trước lúc đổi đã qua cổng `assertNoLostRejectedRuns`, còn điểm nhập bù thì
 * chưa ai tiếp nhận nên phải tự đưa vào hàng chờ. `from` là ngày sớm nhất có
 * điểm nhập bù: điểm đó cũng có thể làm lần sau của lô cũ thành bị loại. */
function backfilledSets(db: Db, testId: string) {
  if (!isTestInActivePanel(db, testId)) return [];
  const levels = db.prepare("SELECT level,qc_lot_id,mean_sd_history_json FROM test_levels WHERE test_id=? AND mean_sd_history_json<>'[]'").all(testId) as
    { level: number; qc_lot_id: string | null; mean_sd_history_json: string }[];
  return levels.flatMap((row) => {
    let history: MeanSdHistoryEntry[];
    try { history = JSON.parse(row.mean_sd_history_json); } catch { return []; }
    if (!Array.isArray(history)) return [];
    const replaced = new Map(history.filter((item) => item?.at && item.qcLotId && item.qcLotId !== row.qc_lot_id).map((item) => [item.qcLotId, item]));
    return [...replaced.values()].flatMap((item) => {
      const lot = (db.prepare('SELECT lot_no FROM qc_lots WHERE id=?').get(item.qcLotId) as { lot_no: string } | undefined)?.lot_no;
      if (!lot) return [];
      const { first } = db.prepare(`SELECT MIN(date) AS first FROM qc_points WHERE test_id=? AND level=? AND lot=? AND voided=0
        AND CASE WHEN json_valid(tea_snapshot_json) THEN json_extract(tea_snapshot_json,'$.capturedAt') END>=?`).get(testId, row.level, lot, item.at) as { first: string | null };
      return first ? [{ level: row.level, lot, key: `${row.level}:${lot}`, mean: item.mean, sd: item.sd, from: first, pts: lotPoints(db, testId, row.level, lot) }] : [];
    });
  });
}

/** Lần chạy của lô cũ được nhập bù: dựng bằng chứng theo nhóm lô lúc chạy, vì
 * các lô đang dùng không chứa nó. */
function backfilledRun(db: Db, testId: string, run: NceRunKey): NceRunSnapshot | undefined {
  const points = backfilledSets(db, testId).flatMap((set) => set.pts.filter((p) => p.date === run.date && p.run_id === run.runId));
  const context = points[0]?.run_context;
  if (!context) return undefined;
  return { testId, date: run.date, runId: run.runId, points: points.filter((p) => p.run_context === context).map((p) => ({
    pointId: p.id, level: p.level, lot: p.lot, val: p.val, voided: false, runContext: context, inScope: true,
    mean: p.qcMean, sd: p.qcSd, z: null, verdict: 'rej', rules: [],
  })) };
}

/** Điểm bị loại của các xét nghiệm đang hoạt động, cho hàng chờ NCE. */
export function nceRejectedPoints(db: Db): NceQueuePoint[] {
  const tests = db.prepare('SELECT id FROM tests WHERE active<>0').all() as { id: string }[];
  const out: NceQueuePoint[] = [];
  for (const test of tests) {
    const { sets, byPoint } = evaluate(db, test.id);
    for (const set of sets) for (const point of set.pts) {
      const flag = byPoint.get(point);
      if (!flag || (flag.level !== 'rej' && !flag.runRejectedBy?.length)) continue;
      out.push({ pointId: point.id, testId: test.id, level: set.level, lot: point.lot, date: point.date, runId: point.run_id,
        verdict: flag.level, rules: [...flag.rules], runRejectedBy: flag.runRejectedBy });
    }
    const old = backfilledSets(db, test.id);
    if (!old.length) continue;
    const flags = evaluateInContext(db, test.id, old, sets.length);
    for (const set of old) for (const point of set.pts) {
      const flag = flags.get(point);
      if (point.date < set.from || !flag || (flag.level !== 'rej' && !flag.runRejectedBy?.length)) continue;
      out.push({ pointId: point.id, testId: test.id, level: set.level, lot: point.lot, date: point.date, runId: point.run_id,
        verdict: flag.level, rules: [...flag.rules], runRejectedBy: flag.runRejectedBy });
    }
  }
  // Đổi lô không được làm biến mất công việc chưa đóng. Snapshot sự kiện là
  // bằng chứng đã ghi nhận; chỉ bổ sung các điểm còn tồn tại, chưa bị huỷ.
  const known = new Set(out.map((p) => p.pointId));
  const pending = db.prepare(`SELECT r.snapshot_json, n.status FROM nce_runs r JOIN nce_records n ON n.id=r.nce_record_id
    WHERE r.role<>'rerun' AND n.status<>'closed'`).all() as { snapshot_json: string; status: NceStatus }[];
  const livePoint = db.prepare('SELECT id FROM qc_points WHERE id=? AND voided=0');
  const failedPoint = db.prepare('SELECT id FROM qc_points WHERE id=? AND voided=1 AND void_requires_rerun=1');
  for (const row of pending) {
    let snapshot: NceRunSnapshot;
    try { snapshot = JSON.parse(row.snapshot_json) as NceRunSnapshot; } catch { continue; }
    if (!Array.isArray(snapshot?.points)) continue;
    for (const { point: p, runRejectedBy } of nceRejectedRunMembers(snapshot)) {
      if (known.has(p.pointId)) continue;
      const live = livePoint.get(p.pointId);
      if (!live) continue;
      out.push({ pointId: p.pointId, testId: snapshot.testId, level: p.level, lot: p.lot, date: snapshot.date, runId: snapshot.runId,
        verdict: p.verdict, rules: [...p.rules], runRejectedBy });
      known.add(p.pointId);
    }
    // Huỷ hồ sơ không xoá yêu cầu chạy lại của điểm đã huỷ vì sự cố phân tích,
    // kể cả điểm không vi phạm Westgard.
    if (row.status === 'cancelled') for (const p of nceRunMembers(snapshot)) {
      if (p.voided || known.has(p.pointId) || !failedPoint.get(p.pointId)) continue;
      out.push({ pointId: p.pointId, testId: snapshot.testId, level: p.level, lot: p.lot, date: snapshot.date, runId: snapshot.runId, verdict: 'rej', rules: [...p.rules] });
      known.add(p.pointId);
    }
  }
  return out;
}

/** Kết luận từng lần chạy của một xét nghiệm (bị loại hay không), kèm luật
 * nổ và luật làm bằng chứng ở từng mức để lần ngược chuỗi vi phạm nhiều lần
 * chạy (`nceSuspectWindow`). Mặc định theo các mức đang vận hành; có
 * `reference` thì theo đúng mức + lô của snapshot đó (khoảng nghi ngờ tính
 * trên lô đang dùng lúc sự cố, không đổi khi thay lô sau này). */
export function nceRunOutcomes(db: Db, testId: string, extraCuts: readonly QcCut[] = [], reference?: NceRunSnapshot): NceRunOutcome[] {
  return outcomesOf(reference ? evaluateReference(db, testId, reference, extraCuts) : evaluate(db, testId, extraCuts));
}

/** Kết luận từng lần chạy theo đúng lô lúc chạy, không đổi khi thay lô sau này. */
export function nceRunOutcomesByLot(db: Db, testId: string): NceRunOutcome[] { return outcomesOf(evaluateByLot(db, testId)); }

/** Nội kiểm trong ngày chạy mẫu ngoại kiểm. `currentLots` giữ cách đọc trước
 * 02/01/2027 (chỉ lô đang gán), để đối chiếu căn cứ của đánh giá đã ký. */
export function eqaDayRuns(db: Db, testId: string, date: string, currentLots = false): EqaNceEvidence['iqc_runs'] {
  const evaluation = currentLots ? evaluate(db, testId) : evaluateByLot(db, testId);
  const flags = new Map<string, CombinedPointFlag | undefined>();
  for (const set of evaluation.sets) for (const point of set.pts) if (point.date === date) flags.set(point.id, evaluation.byPoint.get(point));
  const points = db.prepare('SELECT id,level,lot,val,voided FROM qc_points WHERE test_id=? AND date=? AND run_id=? ORDER BY level');
  return outcomesOf(evaluation).filter(run => run.date === date).map(run => ({ date, run_id: run.runId, complete: run.complete,
    points: (points.all(testId, date, run.runId) as { id: string; level: number; lot: string; val: number; voided: number }[])
      // Điểm của lô song song cùng mã lần chạy không phải QC của phòng hôm đó.
      .filter(p => currentLots || p.voided || flags.has(p.id)).map(p => {
        const flag = flags.get(p.id);
        return { level: p.level, lot: p.lot, value: p.val, z: flag && Number.isFinite(flag.z) ? flag.z : null, verdict: verdictOf(flag),
          rules: flag ? [...flag.rules] : [], voided: !!p.voided };
      }) }));
}

function outcomesOf({ sets, byPoint, levelCount }: { sets: readonly { level: number; pts: readonly EvalPoint[] }[]; byPoint: ReadonlyMap<EvalPoint, CombinedPointFlag>; levelCount: number }): NceRunOutcome[] {
  const runs = new Map<string, NceRunOutcome & { marks: NceRunMark[]; rejectedPointIds: string[] }>();
  // Sau chuyển lô, M1 của lần chạy song song có thể trùng ngày và mã với
  // M2 của lần chính. Chỉ coi là mốc đủ mức khi một luồng tự đủ các mức.
  const assessed = new Map<string, Map<string, Set<number>>>();
  for (const set of sets) for (const point of set.pts) {
    const key = qcRunKey(point);
    const run = runs.get(key) ?? { date: point.date, runId: point.run_id, rejected: false, complete: false, marks: [], rejectedPointIds: [] };
    const flag = byPoint.get(point);
    if (flag?.level === 'rej' || flag?.runRejectedBy?.length) {
      run.rejected = true;
      run.rejectedPointIds.push(point.id);
    }
    if (flag && Number.isFinite(flag.z)) {
      const contexts = assessed.get(key) ?? new Map<string, Set<number>>();
      const levels = contexts.get(point.run_context) ?? new Set<number>();
      levels.add(set.level);
      contexts.set(point.run_context, levels);
      assessed.set(key, contexts);
      if (!run.complete && levels.size >= (point.run_level_count || levelCount)) run.complete = true;
      run.marks.push({ level: set.level, pointId: point.id, evidenceRuns: flag.evidenceRuns, violations: flag.level === 'rej' ? flag.rules : [],
        rules: [...new Set([...flag.rules, ...flag.supportRules])], twoOfThreeRuns: flag.twoOfThreeRuns });
    }
    runs.set(key, run);
  }
  return [...runs.values()];
}

/** Khi kiểm lại, giữ các lần hỏng theo lô khởi đầu và xét cả điểm mới
 * nhập vào lô đang vận hành nếu đơn vị đã đổi lô sau khi lập hồ sơ. */
export function nceOtherFailures(db: Db, testId: string, trigger: NceRunSnapshot, rerun: NceRunKey, alreadyCut: boolean) {
  const outcomes = nceRunOutcomes(db, testId, alreadyCut ? [] : [rerun], alreadyCut ? trigger : undefined);
  if (alreadyCut) {
    const design = designOf(db, testId, trigger);
    const active = listOperationalLevels(db, testId);
    if (active.some(l => !design.some(p => p.level === l.level && p.lot === l.lot_no))) outcomes.push(...nceRunOutcomes(db, testId));
  }
  const failures = new Map<string, NceRunOutcome>();
  for (const row of outcomes) {
    const key = qcRunKey(row);
    if (!row.rejected || compareQcRunKey(key, qcRunKey(trigger)) <= 0 || (alreadyCut && compareQcRunKey(key, qcRunKey(rerun)) >= 0)) continue;
    const previous = failures.get(key);
    failures.set(key, previous ? { ...row, rejectedPointIds: [...new Set([...(previous.rejectedPointIds ?? []), ...(row.rejectedPointIds ?? [])])] } : row);
  }
  return [...failures.values()].sort((a, b) => compareQcRunKey(qcRunKey(a), qcRunKey(b)));
}

/** Luật LOẠI BỎ (theo hành động có hiệu lực tại lần chạy khởi đầu — GV2) của
 * các điểm bị loại trong lần chạy đó, và các mức mang luật đó. Luật chỉ cảnh
 * báo không kéo dài khoảng nghi ngờ. */
export function nceSuspectChain(db: Db, testId: string, trigger: NceRunSnapshot): NceSuspectChain {
  const actionOf = testRuleActionOf(db, testId, { date: trigger.date, runId: trigger.runId });
  const rules = new Set<string>(), levels = new Set<number>();
  const twoOfThree: { level: number; runs: readonly string[] }[] = [];
  for (const point of trigger.points) {
    if (point.voided || point.verdict !== 'rej') continue;
    const rejecting = point.rejectRules ?? rejectingRules(point.rules, actionOf);
    if (rejecting.includes('2of3-2s')) twoOfThree.push({ level: point.level, runs: point.twoOfThreeRuns ?? [] });
    rejecting.forEach((rule) => rules.add(rule));
    if (rejecting.length) levels.add(point.level);
  }
  return { rules: [...rules].sort(), levels: [...levels].sort((a, b) => a - b), twoOfThree };
}

/** Lần chạy QC mới nhất đang có của xét nghiệm (mọi mức, chưa huỷ). */
export function nceLatestRun(db: Db, testId: string): NceRunKey | null {
  const rows = db.prepare('SELECT DISTINCT date, run_id FROM qc_points WHERE test_id=? AND voided=0').all(testId) as { date: string; run_id: string }[];
  const keys = rows.map((row) => ({ date: row.date, runId: row.run_id }));
  return keys.sort((a, b) => compareQcPointOrder({ date: a.date, run_id: a.runId }, { date: b.date, run_id: b.runId })).at(-1) ?? null;
}

/** Các mức đang vận hành — mức phải có trong lần chạy xác minh của hồ sơ không phải IQC. */
export function nceOperationalLevels(db: Db, testId: string): number[] {
  return listOperationalLevels(db, testId).map((level) => level.level);
}

/** Hàng chờ NCE theo lần chạy (D-01, D-14): lần chạy bị loại chưa thuộc hồ sơ
 * đã đóng. Dùng chung cho trang NCE và cổng khoá kỳ (GV4). */
export function nceQueueRows(db: Db): NceQueueRow[] {
  const records = db.prepare('SELECT id, nce_id, status, test_id FROM nce_records WHERE test_id IS NOT NULL').all() as { id: string; nce_id: string; status: NceStatus; test_id: string }[];
  const runs = db.prepare('SELECT nce_record_id, date, run_id, role, snapshot_json FROM nce_runs').all() as unknown as NceRunRow[];
  const runsByRecord = new Map<string, (NceRunKey & { pointIds: Set<string> | null })[]>();
  const reruns = new Map<string, NceRunKey>();
  for (const run of runs) {
    const key = { date: run.date, runId: run.run_id };
    if (run.role === 'rerun') {
      const previous = reruns.get(run.nce_record_id);
      if (!previous || compareQcRunKey(qcRunKey(previous), qcRunKey(key)) < 0) reruns.set(run.nce_record_id, key);
      continue;
    }
    const group = runsByRecord.get(run.nce_record_id) ?? [];
    group.push({ ...key, pointIds: evaluatedPointIds(run.snapshot_json) });
    runsByRecord.set(run.nce_record_id, group);
  }
  const suspended = records.some(r => r.status === 'released') ? suspendedNceIds(db) : null;
  return buildNceQueue(nceRejectedPoints(db), records.map((r) => ({ id: r.id, nceId: r.nce_id, status: suspended?.has(r.id) ? 'open' : r.status, testId: r.test_id,
    runs: runsByRecord.get(r.id) ?? [], rerun: reruns.get(r.id) })));
}

/** Không tách hồ sơ mới để bỏ qua cổng bổ sung lần hỏng xen giữa. */
export function activeNceContaining(db: Db, testId: string, run: NceRunKey) {
  const rows = db.prepare(`SELECT n.id, n.nce_id, n.row_version, n.status, t.date AS start_date, t.run_id AS start_run, r.date AS end_date, r.run_id AS end_run
    FROM nce_records n JOIN nce_runs t ON n.id=t.nce_record_id AND t.role='trigger'
    LEFT JOIN nce_runs r ON r.nce_record_id=n.id AND r.role='rerun'
    WHERE n.test_id=? AND n.source='iqc' AND n.status IN ('open','released','pending_approval') ORDER BY t.date DESC, n.created_at DESC`).all(testId) as
    { id: string; nce_id: string; row_version: number; status: NceStatus; start_date: string; start_run: string; end_date: string; end_run: string }[];
  const suspended = rows.some(row => row.status === 'released') ? suspendedNceIds(db) : null;
  return rows.find(row => compareQcRunKey(qcRunKey({ date: row.start_date, runId: row.start_run }), qcRunKey(run)) < 0
    && (row.status === 'open' || suspended?.has(row.id) || compareQcRunKey(qcRunKey(run), qcRunKey({ date: row.end_date, runId: row.end_run })) < 0));
}

/** Lần chạy bị loại CHƯA thuộc hồ sơ NCE nào — việc chưa được tiếp nhận —
 * theo khoá xét nghiệm + lần chạy. */
export function unrecordedRejectedRuns(db: Db): Map<string, NceQueueRow> {
  return new Map(nceQueueRows(db).filter((row) => !row.record).map((row) => [`${row.testId}\u0001${qcRunKey(row)}`, row]));
}

/** Thay đổi danh mục làm lần chạy bị loại chưa lập hồ sơ biến khỏi hàng chờ. */
export class LostRejectedRunsError extends Error {
  readonly code = 'pending-rejected-runs';
}

/** R03 (rà soát 10/11/2026): tắt Panel QC, ngừng dùng hay đổi máy của xét
 * nghiệm đưa xét nghiệm ra khỏi vận hành, nên lần chạy bị loại của nó rời hàng
 * chờ NCE. Lần chạy đã có hồ sơ được giữ qua snapshot; lần chạy CHƯA có hồ sơ
 * thì biến mất mà chưa ai tiếp nhận (ISO 15189:2022 7.5). Gọi trong giao dịch,
 * sau khi ghi: còn lần chạy nào của `before` mất khỏi hàng chờ thì ném lỗi để
 * huỷ cả lần lưu. Hồ sơ NCE lập từ hàng chờ cần xét nghiệm còn vận hành, nên
 * phải lập hồ sơ trước rồi mới ngừng. */
export function assertNoLostRejectedRuns(db: Db, before: ReadonlyMap<string, NceQueueRow>, action: string): void {
  if (!before.size) return;
  const after = unrecordedRejectedRuns(db);
  const lost = [...before].filter(([key]) => !after.has(key)).map(([, row]) => row);
  if (!lost.length) return;
  const nameOf = db.prepare("SELECT COALESCE(NULLIF(display_name,''), name) AS name FROM tests WHERE id=?");
  const shown = lost.slice(0, 5).map((row) => `${(nameOf.get(row.testId) as { name: string } | undefined)?.name ?? row.testId} ${viDate(row.date)} lần ${row.runId || '(không mã)'}`);
  const more = lost.length > shown.length ? `; … (+${lost.length - shown.length})` : '';
  throw new LostRejectedRunsError(`${action} sẽ làm ${lost.length} lần chạy bị loại chưa lập hồ sơ NCE rời khỏi hàng chờ (${shown.join('; ')}${more}). Lập hồ sơ NCE cho các lần chạy này trước.`);
}

function readPointTea(json: string): NceRunPoint['teaSnapshot'] {
  if (!json) return undefined;
  try {
    const data = JSON.parse(json);
    if (data && (data.tea === null || (Number.isFinite(data.tea) && data.tea > 0)) && typeof data.teaSource === 'string') return data;
  } catch { /* Dữ liệu nhập từ bản sao lỗi cần xác minh có nguồn. */ }
  return { tea: null, teaSource: '' };
}

interface SignedTea { tea: number | null; teaSource: string; evidenceKey?: string; prefillTea?: { tea: number | null; teaSource: string } }

/** Số liệu gợi ý cho form "Xác minh kỹ thuật IQC" (`computeTechnicalPrefill`):
 * chọn mức bị loại có sai số tổng chiếm nhiều TEa nhất trong lần khởi đầu (mỗi
 * mức có TEa, SD riêng nên |z| lớn nhất chưa chắc là mức nguy cơ nhất). Có mức
 * thiếu số liệu để so thì chọn theo |z|. Lấy điểm của đúng mức + lô đó ở giai
 * đoạn ổn định (lần chạy được chấp nhận trước lần đầu chuỗi vi phạm) và giai
 * đoạn sự cố (lần đầu chuỗi vi phạm tới lần khởi đầu), cùng TEa vận hành. Chỉ
 * đọc. */
export function nceTechnicalPrefill(db: Db, testId: string, trigger: NceRunSnapshot, onset: NceRunKey,
  outcomes: readonly NceRunOutcome[] = nceRunOutcomes(db, testId, [], trigger),
  signed?: SignedTea): NceTechnicalPrefillView | null {
  const candidates = nceRunMembers(trigger).filter(point => !point.voided && point.verdict !== 'none'
    && (!trigger.supplementalPointIds || trigger.supplementalPointIds.includes(point.pointId)));
  const rejected = candidates.filter((point) => point.verdict === 'rej');
  const byZ = [...(rejected.length ? rejected : candidates)].sort((a, b) => Math.abs(b.z ?? 0) - Math.abs(a.z ?? 0));
  if (!byZ.length) return null;
  const options = byZ.map(point => levelPrefill(db, testId, trigger, onset, outcomes, point, signed));
  const usages = options.map(teaUsage);
  if (usages.some(usage => usage == null)) return options[0];
  return options[usages.indexOf(Math.max(...usages as number[]))];
}

/** Số liệu gợi ý của một mức trong lần khởi đầu. */
function levelPrefill(db: Db, testId: string, trigger: NceRunSnapshot, onset: NceRunKey, outcomes: readonly NceRunOutcome[],
  chosen: NceRunPoint, signed?: SignedTea): NceTechnicalPrefillView {
  const onsetKey = qcRunKey(onset), triggerKey = qcRunKey(trigger);
  const before = (run: NceRunKey, other: string) => compareQcRunKey(qcRunKey(run), other) < 0;
  const stableRuns = new Set(outcomes.filter((run) => before(run, onsetKey) && !run.rejected && run.complete).map(qcRunKey));
  // Lần khởi đầu dùng giá trị đã chụp trong hồ sơ (bằng chứng lúc sự cố), kể
  // cả khi điểm đó đã bị huỷ sau này; các lần khác của chuỗi đọc từ dữ liệu.
  // Phạm vi rà soát bệnh nhân thường rộng hơn tập điểm của luật đang xác minh.
  const mark = outcomes.find(run => qcRunKey(run) === triggerKey)?.marks?.find(m => m.pointId === chosen.pointId);
  const incidentRuns = new Set((chosen.rejectRules ?? chosen.rules).flatMap(rule => mark?.evidenceRuns?.[rule] ?? []));
  const rows = (db.prepare('SELECT id,date,run_id,val,qc_mean,qc_sd,run_context FROM qc_points WHERE test_id=? AND level=? AND lot=? AND voided=0')
    .all(testId, chosen.level, chosen.lot) as { id: string; date: string; run_id: string; val: number; qc_mean: number | null; qc_sd: number | null; run_context: string }[])
    .sort(compareQcPointOrder);
  const point = (row: typeof rows[number]) => ({ id: row.id, val: row.val, mean: row.qc_mean ?? chosen.mean, sd: row.qc_sd ?? chosen.sd });
  const keyOf = (row: typeof rows[number]) => qcRunKey({ date: row.date, runId: row.run_id });
  const tea: NonNullable<NceRunPoint['teaSnapshot']> = chosen.teaSnapshot ?? capturePointTea(db, testId, chosen.mean, chosen.level);
  const stable = rows.filter(row => stableRuns.has(keyOf(row))).slice(-STABLE_POINTS).map(point);
  const incident = [...rows.filter(row => incidentRuns.has(keyOf(row))).map(point),
    { id: chosen.pointId, val: chosen.val, mean: chosen.mean, sd: chosen.sd }];
  const triggerVoided = !rows.some(row => row.id === chosen.pointId);
  const basis = {
    level: chosen.level, lot: chosen.lot, stable, incident, triggerVoided,
    target: { mean: chosen.mean, sd: chosen.sd },
    tea: tea.tea, teaSource: tea.teaSource,
  };
  // Hồ sơ trước phiên bản 28 không có TEa trên điểm. Chỉ khôi phục TEa
  // từ bản ký nếu toàn bộ căn cứ (kể cả mã điểm, mức, lô) khớp khoá đã lưu.
  if (!chosen.teaSnapshot && signed?.evidenceKey) {
    const saved = signed.prefillTea ?? signed;
    const historical = { ...basis, tea: saved.tea, teaSource: saved.teaSource };
    if (sha256Hex(JSON.stringify(historical)) === signed.evidenceKey) {
      basis.tea = saved.tea;
      basis.teaSource = saved.teaSource;
    }
  }
  const result = computeTechnicalPrefill(basis);
  if (!chosen.teaSnapshot?.capturedAt) result.notes.push('Điểm cũ thiếu TEa tại thời điểm nhập. Đối chiếu tiêu chuẩn có hiệu lực khi xảy ra sự cố.');
  // Không ghép hai mức hoặc hai giai đoạn có đích khác nhau. Giữ cả kết quả
  // lệch để người xác minh nhìn thấy đầy đủ nhóm đã chọn.
  const verificationPoints: NonNullable<NceTechnicalPrefillView['verificationPoints']> = [];
  if (result.sampleCount == null && !triggerVoided) for (const row of rows) {
    if (compareQcRunKey(keyOf(row), triggerKey) <= 0) continue;
    if (row.qc_mean !== chosen.mean || row.qc_sd !== chosen.sd || row.run_context !== (chosen.runContext ?? '')) break;
    const bias = biasPercent(point(row));
    if (bias == null || !Number.isFinite(bias)) break;
    verificationPoints.push({ id: row.id, date: row.date, runId: row.run_id, bias });
  }
  if (triggerVoided) result.notes.push('Điểm khởi đầu đã huỷ. Số liệu lúc sự cố chỉ dùng để đối chiếu, cần nguồn xác minh khác.');
  return { ...result, triggerVoided, teaCapturedAt: tea.capturedAt, verificationPoints, evidenceKey: sha256Hex(JSON.stringify(basis)),
    evidencePointIds: [...stable, ...incident].map(p => p.id) };
}

/** Gợi ý cho checklist "Kiểm tra nhanh" (`nceChecklistHints`): hạn dùng và
 * ngày bắt đầu dùng của các lô QC trong lần khởi đầu. Chỉ đọc. */
export function nceChecklistHintsOf(db: Db, testId: string, trigger: NceRunSnapshot): Record<string, string> {
  // Mã lô chỉ duy nhất trong một mức. Không suy hạn từ lô trùng số ở mức khác.
  const lots = new Map(nceRunMembers(trigger).map(p => [`${p.level}:${p.lot}`, p]));
  const expOf = db.prepare('SELECT exp FROM qc_lots WHERE lot_no=? AND level=? LIMIT 2');
  const firstUsedOf = db.prepare('SELECT MIN(date) AS first FROM qc_points WHERE test_id=? AND level=? AND lot=? AND voided=0 AND date<=?');
  const members = [...lots.values()];
  return nceChecklistHints(trigger.date, members.map(({ level, lot }) => {
    const rows = expOf.all(lot, level) as { exp: string }[];
    const first = firstUsedOf.get(testId, level, lot, trigger.date) as { first: string | null };
    const ambiguous = !lot || rows.length !== 1;
    const lotNo = ambiguous || members.some(p => p.lot === lot && p.level !== level)
      ? `${lot || 'chưa ghi số'} (M${level})` : lot;
    return { lotNo, exp: rows[0]?.exp ?? '', firstUsed: first.first ?? '', ambiguous };
  }));
}

/** Các điểm của lần chạy khởi đầu đã huỷ (mốc "Huỷ điểm QC" trên dòng thời
 * gian hồ sơ), kèm tên người huỷ nếu tài khoản còn. */
export function nceRunVoids(db: Db, testId: string, run: NceRunKey): { level: number; at: string; by: string }[] {
  const rows = db.prepare(`SELECT p.level, p.voided_at, COALESCE(NULLIF(u.name,''), p.voided_by) AS by_name
    FROM qc_points p LEFT JOIN users u ON u.username=p.voided_by
    WHERE p.test_id=? AND p.date=? AND p.run_id=? AND p.voided=1 AND p.voided_at<>'' ORDER BY p.voided_at, p.level`)
    .all(testId, run.date, run.runId) as { level: number; voided_at: string; by_name: string }[];
  return rows.map((row) => ({ level: row.level, at: row.voided_at, by: row.by_name }));
}

/** Tên xét nghiệm và tên máy cho bản nháp phạm vi kiểm soát. */
export function nceTestScope(db: Db, testId: string): { testName: string; instrumentName: string } {
  const row = db.prepare(`SELECT COALESCE(NULLIF(t.display_name,''), t.name) AS test_name, COALESCE(i.name,'') AS instrument_name
    FROM tests t LEFT JOIN instruments i ON i.id=t.instrument_id WHERE t.id=?`).get(testId) as { test_name: string; instrument_name: string } | undefined;
  return { testName: row?.test_name ?? '', instrumentName: row?.instrument_name ?? '' };
}
