// Những lần QC bị loại trong thời gian theo dõi của cùng xét nghiệm.
// Đối chiếu cả chuỗi gốc, lô đang sử dụng và bằng chứng đã lưu ở hồ sơ khác.
import { latestActionDoneDate } from '../domain/nce/actions';
import type { NceInstrumentScope, NceRecordRow, NceCapaFinding, NceObservation } from '../../shared/qc-api';
import { compareRun, localDateOf, runKeyOf } from '../domain/nce/format';
import type { NceRunOutcome } from '../domain/nce/patient-impact';
import { nceRunMembers } from '../domain/nce/rerun';
import type { NceDossier, NceRunKey, NceRunSnapshot } from '../domain/nce/types';
import { nceRunOutcomes, nceRunOutcomesByLot } from './nce-evaluation';
import type { Db } from './sqlite-like';

/** Một bộ đọc cho một lượt, mỗi xét nghiệm chỉ đánh giá một lần. */
export function createObservationReader(db: Db) {
  const byLot = new Map<string, NceRunOutcome[]>(), currentLots = new Map<string, NceRunOutcome[]>();
  const cached = (cache: typeof byLot, read: (db: Db, testId: string) => NceRunOutcome[]) => (id: string) => {
    const runs = cache.get(id) ?? read(db, id);
    cache.set(id, runs);
    return runs;
  };
  return (dossier: NceDossier, row: NceRecordRow): Pick<NceDossier, 'observation' | 'signedObservation'> => {
    const last = dossier.effectivenessReviews.at(-1);
    return {
      observation: loadObservation(dossier, row, cached(byLot, nceRunOutcomesByLot)),
      // Đánh giá ký trước khi đọc theo lô được đối chiếu thêm bằng cách đọc lúc ký.
      signedObservation: last?.result === 'effective' && !last.qcByLot
        ? loadObservation(dossier, row, cached(currentLots, nceRunOutcomes)) : undefined,
    };
  };
}

function loadObservation(dossier: NceDossier, row: NceRecordRow, outcomes: (testId: string) => readonly NceRunOutcome[]): NceObservation | undefined {
  const from = latestActionDoneDate(dossier.actions);
  if (!from) return;
  const tests = new Map<string, string>();
  if (row.test_id) tests.set(row.test_id, row.test_name);
  if (row.instrument_scope_json) {
    try {
      const scope = JSON.parse(row.instrument_scope_json) as NceInstrumentScope;
      for (const test of scope.tests) tests.set(test.id, test.name);
    } catch { /* Phạm vi hỏng đã bị chặn khi kiểm tra bằng chứng xác minh. */ }
  }
  return { from, tests: [...tests].map(([id, name]) => ({
    id, name, runs: outcomes(id).filter(run => run.date > from)
      .map(run => ({ date: run.date, run_id: run.runId, rejected: run.rejected, complete: run.complete,
        point_ids: (run.marks ?? []).map(m => m.pointId ?? '').sort() })),
  })) };
}

/** Khi đọc danh sách chỉ đánh giá một lần mỗi xét nghiệm và thiết kế lô.
 * Không dùng lại kết quả giữa các lượt đọc vì có thể nhập hoặc huỷ điểm. */
export function createCapaReader(db: Db) {
  const history = new Map<string, NceCapaFinding[]>();
  const current = new Map<string, readonly NceRunOutcome[]>();
  return (dossier: NceDossier, original?: readonly NceRunOutcome[]): NceCapaFinding[] => {
    const { testId, release } = dossier;
    const trigger = dossier.runs.find(r => r.role === 'trigger')?.snapshot;
    if (!testId || !trigger || !release?.rerun || dossier.source !== 'iqc') return [];
    const from = dossier.actions.filter(a => a.kind === 'corrective' && a.status === 'done').map(a => localDateOf(a.doneAt)).sort()[0];
    if (!from) return [];
    const key = JSON.stringify([testId, trigger.design?.length ? trigger.design : trigger.points]);
    let findings = history.get(key);
    if (!findings) {
      const active = current.get(testId) ?? nceRunOutcomes(db, testId);
      current.set(testId, active);
      findings = rejectedRuns(db, testId, active, original ?? nceRunOutcomes(db, testId, [], trigger));
      history.set(key, findings);
    }
    // Ngày hoàn thành không có giờ. Giữ cả các lần cùng ngày để đối chiếu
    // thứ tự thực tế, bỏ chính mốc đã cho hoạt động.
    const rerun = release.rerun;
    return findings.filter(run => {
      const key = { date: run.date, runId: run.run_id };
      return run.date >= from && compareRun(key, trigger) > 0 && compareRun(key, rerun) !== 0;
    });
  };
}

function rejectedRuns(db: Db, testId: string, active: readonly NceRunOutcome[], original: readonly NceRunOutcome[]) {
  const found = new Map<string, NceCapaFinding>();
  function add(run: NceRunKey, id: string, level: number, rules: readonly string[]) {
    const key = runKeyOf(run);
    let item = found.get(key);
    if (!item) {
      item = { date: run.date, run_id: run.runId, point_ids: [], levels: [], rules: [] };
      found.set(key, item);
    }
    if (!item.point_ids.includes(id)) item.point_ids.push(id);
    if (!item.levels.includes(level)) item.levels.push(level);
    for (const rule of rules) if (!item.rules.includes(rule)) item.rules.push(rule);
  }
  for (const run of [...original, ...active]) {
    if (!run.rejected) continue;
    for (const mark of run.marks ?? []) {
      // Không gán vi phạm cho mức đạt chỉ vì cùng lần chạy với mức bị loại.
      if (mark.pointId && mark.violations?.length) add(run, mark.pointId, mark.level, mark.violations);
    }
  }
  const snapshots = db.prepare(`SELECT r.snapshot_json FROM nce_runs r JOIN nce_records n ON n.id=r.nce_record_id
    WHERE r.test_id=? AND r.role<>'rerun' AND n.status<>'cancelled'`).all(testId) as { snapshot_json: string }[];
  const live = new Set((db.prepare('SELECT id FROM qc_points WHERE test_id=? AND voided=0').all(testId) as {id: string}[]).map(row => row.id));
  for (const row of snapshots) {
    let run: NceRunSnapshot;
    try { run = JSON.parse(row.snapshot_json); } catch { continue; }
    if (!Array.isArray(run?.points)) continue;
    for (const point of nceRunMembers(run)) {
      if (!point.voided && point.verdict === 'rej' && live.has(point.pointId)) add(run, point.pointId, point.level, point.rejectRules ?? point.rules);
    }
  }
  for (const item of found.values()) {
    item.point_ids.sort();
    item.levels.sort((a, b) => a - b);
    item.rules.sort();
  }
  return [...found.values()].sort((a, b) => compareRun({ date: a.date, runId: a.run_id }, { date: b.date, runId: b.run_id }));
}
