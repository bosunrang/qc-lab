// Đánh giá Westgard phục vụ hồ sơ NCE: chụp snapshot một lần chạy, liệt kê
// lần chạy bị loại cho hàng chờ, và kết luận từng lần chạy cho khoảng nghi
// ngờ. Tập điểm giống hệt trang Phân tích Westgard (`activeLevels()` trong
// `ipc/westgard-handlers.ts`): mức đang vận hành, điểm chưa huỷ của đúng lô
// đang gán. Kiểm lại bằng chứng đã chốt dùng đúng chuỗi lô lịch sử của nó.
// Mốc cắt đọc từ `nce_cuts`, cộng mốc giả định khi đánh giá rerun.
import type { Db } from './sqlite-like';
import { isTestInActivePanel, listOperationalLevels } from './operational-levels';
import { evaluateInContext } from './run-context';
import { evaluatedPointIds, runSnapshotOf } from './nce-repository';
import type { NceRunRow } from '../../shared/qc-api';
import { ruleResolver, testRuleActionOf } from './westgard-evaluation';
import type { QcCut } from '../domain/qc-cuts';
import { rejectingRules, type CombinedPointFlag } from '../domain/westgard-engine';
import { compareQcPointOrder, compareQcRunKey, qcRunKey } from '../domain/sort-order';
import type { NceRunKey, NceRunPoint, NceRunSnapshot, NceStatus } from '../domain/nce/types';
import { buildNceQueue, type NceQueuePoint, type NceQueueRow } from '../domain/nce/queue';
import { twoOfThreeEvidence, type NceRunMark, type NceRunOutcome, type NceSuspectChain } from '../domain/nce/patient-impact';
import { nceRejectedRunMembers, nceRunMembers } from '../domain/nce/rerun';
import { computeTechnicalPrefill, type NceTechnicalPrefillView } from '../domain/nce/technical-prefill';
import { nceChecklistHints } from '../domain/nce/checklist-hints';
import { operationalTeaResolver } from './operational-tea';
import { teaCriterionText } from '../domain/sigma-tea-core';
import { viDate } from '../domain/local-date';

interface EvalPoint { id: string; date: string; run_id: string; runId: string; level: number; lot: string; val: number; qcMean: number | null; qcSd: number | null; run_context: string; run_level_count: number }

function operationalSets(db: Db, testId: string) {
  const inActivePanel = isTestInActivePanel(db, testId);
  return listOperationalLevels(db, testId).map((level) => {
    const rows = inActivePanel ? db.prepare(`SELECT id,date,run_id,level,lot,val,qc_mean,qc_sd,run_context,run_level_count FROM qc_points
      WHERE test_id=? AND level=? AND voided=0 AND lot=?`).all(testId, level.level, level.lot_no) as
      { id: string; date: string; run_id: string; level: number; lot: string; val: number; qc_mean: number | null; qc_sd: number | null; run_context: string; run_level_count: number }[] : [];
    const pts: EvalPoint[] = rows.map((row) => ({ ...row, runId: row.run_id, qcMean: row.qc_mean, qcSd: row.qc_sd })).sort(compareQcPointOrder);
    return { level: level.level, lot: level.lot_no, mean: level.mean, sd: level.sd, pts };
  });
}

function evaluate(db: Db, testId: string, extraCuts: readonly QcCut[] = []) {
  const sets = operationalSets(db, testId);
  return { sets, byPoint: evaluateInContext(db, testId, sets, sets.length, undefined, extraCuts) };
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
  return designOf(db, testId, reference).map((p) => {
    const rows = db.prepare('SELECT id,date,run_id,level,lot,val,qc_mean,qc_sd,run_context,run_level_count FROM qc_points WHERE test_id=? AND level=? AND lot=? AND voided=0')
      .all(testId, p.level, p.lot) as { id: string; date: string; run_id: string; level: number; lot: string; val: number; qc_mean: number | null; qc_sd: number | null; run_context: string; run_level_count: number }[];
    return { level: p.level, lot: p.lot, key: `${p.level}:${p.lot}`, mean: p.mean, sd: p.sd,
      pts: rows.map((row) => ({ ...row, runId: row.run_id, qcMean: row.qc_mean, qcSd: row.qc_sd })).sort(compareQcPointOrder) };
  });
}

function evaluateReference(db: Db, testId: string, reference: NceRunSnapshot, extraCuts: readonly QcCut[] = []) {
  const sets = referenceSets(db, testId, reference);
  return { sets, byPoint: evaluateInContext(db, testId, sets, new Set(sets.map((s) => s.level)).size, undefined, extraCuts) };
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
  const rows = db.prepare('SELECT id,level,lot,val,voided,qc_mean,qc_sd,run_context,run_level_count FROM qc_points WHERE test_id=? AND date=? AND run_id=? ORDER BY level')
    .all(testId, run.date, run.runId) as { id: string; level: number; lot: string; val: number; voided: number; qc_mean: number | null; qc_sd: number | null; run_context: string; run_level_count: number }[];
  const rules = ruleResolver(db, testId, sets.length);
  const contexts = new Set(reference ? nceRunMembers(reference).map(point => point.runContext).filter(Boolean) : []);
  const snapshot: NceRunSnapshot = {
    testId, date: run.date, runId: run.runId,
    points: rows.map((row) => {
      const inScope = sets.some(s => s.level === row.level && s.lot === row.lot) && (!contexts.size || contexts.has(row.run_context));
      const found = !inScope || row.voided ? undefined : flagById.get(row.id);
      return {
        pointId: row.id, level: row.level, lot: row.lot, voided: !!row.voided, val: row.val,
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

/** Sau khi huỷ hồ sơ, lần hỏng có thể đã rời bảng nhập do dừng Panel
 * hay đổi lô. Dựng lại bằng chứng từ ảnh chụp, bỏ các điểm đã huỷ. */
export function nceFailureSnapshot(db: Db, testId: string, run: NceRunKey): NceRunSnapshot {
  const current = nceRunSnapshot(db, testId, run);
  const prior = db.prepare(`SELECT r.* FROM nce_runs r JOIN nce_records n ON n.id=r.nce_record_id
    WHERE r.test_id=? AND r.date=? AND r.run_id=? AND r.role<>'rerun' AND n.status='cancelled'
    ORDER BY r.attached_at DESC`).all(testId, run.date, run.runId) as unknown as NceRunRow[];
  for (const row of prior) {
    const old = runSnapshotOf(row);
    const live = new Set(current.points.filter(p => !p.voided).map(p => p.pointId));
    const saved = nceRejectedRunMembers(old).filter(({ point }) => live.has(point.pointId));
    const known = new Set(nceRejectedRunMembers(current).map(({ point }) => point.pointId));
    if (!saved.some(({ point }) => !known.has(point.pointId))) continue;
    const byId = new Map(old.points.map(p => [p.pointId, p]));
    current.points = current.points.map(p => !p.voided && byId.has(p.pointId) && p.verdict !== 'rej' ? byId.get(p.pointId)! : p);
    current.design = designOf(db, testId, old);
  }
  return current;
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
  }
  // Đổi lô không được làm biến mất công việc chưa đóng. Snapshot sự kiện là
  // bằng chứng đã ghi nhận; chỉ bổ sung các điểm còn tồn tại, chưa bị huỷ.
  const known = new Set(out.map((p) => p.pointId));
  const pending = db.prepare(`SELECT r.snapshot_json FROM nce_runs r JOIN nce_records n ON n.id=r.nce_record_id
    WHERE r.role<>'rerun' AND n.status<>'closed'`).all() as { snapshot_json: string }[];
  const livePoint = db.prepare('SELECT id FROM qc_points WHERE id=? AND voided=0');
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
  }
  return out;
}

/** Kết luận từng lần chạy của một xét nghiệm (bị loại hay không), kèm luật
 * nổ và luật làm bằng chứng ở từng mức để lần ngược chuỗi vi phạm nhiều lần
 * chạy (`nceSuspectWindow`). Mặc định theo các mức đang vận hành; có
 * `reference` thì theo đúng mức + lô của snapshot đó (khoảng nghi ngờ tính
 * trên lô đang dùng lúc sự cố, không đổi khi thay lô sau này). */
export function nceRunOutcomes(db: Db, testId: string, extraCuts: readonly QcCut[] = [], reference?: NceRunSnapshot): NceRunOutcome[] {
  const { sets, byPoint } = reference ? evaluateReference(db, testId, reference, extraCuts) : evaluate(db, testId, extraCuts);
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
      if (!run.complete && levels.size >= (point.run_level_count || sets.length)) run.complete = true;
      run.marks.push({ level: set.level, rules: [...new Set([...flag.rules, ...flag.supportRules])], twoOfThreeRuns: flag.twoOfThreeRuns });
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
    if (run.role === 'rerun') { reruns.set(run.nce_record_id, key); continue; }
    const group = runsByRecord.get(run.nce_record_id) ?? [];
    group.push({ ...key, pointIds: evaluatedPointIds(run.snapshot_json) });
    runsByRecord.set(run.nce_record_id, group);
  }
  return buildNceQueue(nceRejectedPoints(db), records.map((r) => ({ id: r.id, nceId: r.nce_id, status: r.status, testId: r.test_id,
    runs: runsByRecord.get(r.id) ?? [], rerun: reruns.get(r.id) })));
}

/** Không tách hồ sơ mới để bỏ qua cổng bổ sung lần hỏng xen giữa. */
export function releasedNceContaining(db: Db, testId: string, run: NceRunKey) {
  const rows = db.prepare(`SELECT n.nce_id, n.status, t.date AS start_date, t.run_id AS start_run, r.date AS end_date, r.run_id AS end_run
    FROM nce_records n JOIN nce_runs t ON n.id=t.nce_record_id AND t.role='trigger'
    JOIN nce_runs r ON r.nce_record_id=n.id AND r.role='rerun'
    WHERE n.test_id=? AND n.status IN ('released','pending_approval')`).all(testId) as
    { nce_id: string; status: NceStatus; start_date: string; start_run: string; end_date: string; end_run: string }[];
  return rows.find(row => compareQcRunKey(qcRunKey({ date: row.start_date, runId: row.start_run }), qcRunKey(run)) < 0
    && compareQcRunKey(qcRunKey(run), qcRunKey({ date: row.end_date, runId: row.end_run })) < 0);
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

const TEA_SOURCE_TEXT: Readonly<Record<string, string>> = { lab: 'hồ sơ TEa của PXN', clia: 'CLIA', eflm: 'EFLM', ricos: 'Ricos' };

/** Số liệu gợi ý cho form "Xác minh kỹ thuật IQC" (`computeTechnicalPrefill`):
 * chọn mức bị loại có |z| lớn nhất trong lần khởi đầu, lấy điểm của đúng mức +
 * lô đó ở giai đoạn ổn định (lần chạy được chấp nhận trước lần đầu chuỗi vi
 * phạm) và giai đoạn sự cố (lần đầu chuỗi vi phạm tới lần khởi đầu), cùng TEa
 * vận hành. Chỉ đọc. */
export function nceTechnicalPrefill(db: Db, testId: string, trigger: NceRunSnapshot, onset: NceRunKey): NceTechnicalPrefillView | null {
  const candidates = trigger.points.filter((point) => !point.voided);
  const rejected = candidates.filter((point) => point.verdict === 'rej');
  const chosen = (rejected.length ? rejected : candidates)
    .reduce<NceRunPoint | null>((best, point) => (!best || Math.abs(point.z ?? 0) > Math.abs(best.z ?? 0) ? point : best), null);
  if (!chosen) return null;
  const outcomes = nceRunOutcomes(db, testId, [], trigger);
  const onsetKey = qcRunKey(onset), triggerKey = qcRunKey(trigger);
  const before = (run: NceRunKey, other: string) => compareQcRunKey(qcRunKey(run), other) < 0;
  const stableRuns = new Set(outcomes.filter((run) => before(run, onsetKey) && !run.rejected && run.complete).map(qcRunKey));
  // Lần khởi đầu dùng giá trị đã chụp trong hồ sơ (bằng chứng lúc sự cố), kể
  // cả khi điểm đó đã bị huỷ sau này; các lần khác của chuỗi đọc từ dữ liệu.
  const evidence = twoOfThreeEvidence(outcomes, trigger, chosen.level, chosen.twoOfThreeRuns);
  const incidentRuns = new Set(outcomes.filter((run) => !before(run, onsetKey) && before(run, triggerKey)
    && (!evidence.size || evidence.has(qcRunKey(run)) || run.marks?.some(mark => mark.level === chosen.level &&
      mark.rules.some(rule => rule !== '2of3-2s' && chosen.rejectRules?.includes(rule))))).map(qcRunKey));
  const rows = (db.prepare('SELECT date,run_id,val,qc_mean,qc_sd FROM qc_points WHERE test_id=? AND level=? AND lot=? AND voided=0')
    .all(testId, chosen.level, chosen.lot) as { date: string; run_id: string; val: number; qc_mean: number | null; qc_sd: number | null }[])
    .sort(compareQcPointOrder);
  const point = (row: typeof rows[number]) => ({ val: row.val, mean: row.qc_mean ?? chosen.mean, sd: row.qc_sd ?? chosen.sd });
  const keyOf = (row: typeof rows[number]) => qcRunKey({ date: row.date, runId: row.run_id });
  const tea = operationalTeaResolver(db)(testId, chosen.mean, chosen.level);
  return computeTechnicalPrefill({
    level: chosen.level, lot: chosen.lot,
    stable: rows.filter((row) => stableRuns.has(keyOf(row))).map(point),
    incident: [...rows.filter((row) => incidentRuns.has(keyOf(row))).map(point), { val: chosen.val, mean: chosen.mean, sd: chosen.sd }],
    target: { mean: chosen.mean, sd: chosen.sd },
    tea: tea?.value ?? null,
    teaSource: tea?.value != null ? `TEa vận hành theo ${TEA_SOURCE_TEXT[tea.source ?? ''] ?? 'nguồn đã chọn'}: ${teaCriterionText(tea)}` : '',
  });
}

/** Gợi ý cho checklist "Kiểm tra nhanh" (`nceChecklistHints`): hạn dùng và
 * ngày bắt đầu dùng của các lô QC trong lần khởi đầu. Chỉ đọc. */
export function nceChecklistHintsOf(db: Db, testId: string, trigger: NceRunSnapshot): Record<string, string> {
  const lotNos = [...new Set(nceRunMembers(trigger).map((point) => point.lot).filter(Boolean))];
  const expOf = db.prepare('SELECT exp FROM qc_lots WHERE lot_no=? ORDER BY exp DESC LIMIT 1');
  const firstUsedOf = db.prepare('SELECT MIN(date) AS first FROM qc_points WHERE test_id=? AND lot=?');
  return nceChecklistHints(trigger.date, lotNos.map((lotNo) => ({
    lotNo,
    exp: (expOf.get(lotNo) as { exp: string } | undefined)?.exp ?? '',
    firstUsed: (firstUsedOf.get(testId, lotNo) as { first: string | null } | undefined)?.first ?? '',
  })));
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
