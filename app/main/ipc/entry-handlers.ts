// IPC handler cho module Entry (nhập/huỷ điểm QC). Lô đang vận hành được đánh
// giá đa mức; lô mới trong chuyển tiếp được đánh giá riêng từng mức và không
// làm thay đổi verdict chính cho tới khi hồ sơ được chấp nhận.
import { dataVersion, type Db } from '../db/sqlite-like';
import { countOperationalLevels, OPERATIONAL_LOT_GROUP_SQL } from '../db/operational-levels';
import { contextForEntry, mainRunLots, watchRunChanges } from '../db/run-context';
// Các kiểu dữ liệu trả về lấy từ HỢP ĐỒNG dùng chung thay vì khai lại: bản khai
// cũ ở đây dùng `voided: number` trong khi hợp đồng khai `0 | 1`, và renderer
// tin theo hợp đồng — hai khai báo song song cùng tên là đúng loại drift mà
// đợt 2026-09-10 đi gỡ.
import type { QcPointView, HistoryQcPointView, VoidedQcPointView, VoidPointAssessment, ParallelEntryColumn, PreviousLotSeries, EntryWindowRequest, EntryWindow, EntryCumulativeStats, ArchivedBlock } from '../../shared/qc-api';
import type { NceRunSnapshot } from '../domain/nce/types';

export type { QcPointView, HistoryQcPointView, ParallelEntryColumn, PreviousLotSeries };
import { uid } from '../domain/text-utils';
import { QC_NOTE_LIMIT, validateQcPointInput, validateVoidInput, rejectedRunVoidReasonError, REJECTED_RUN_VOID_REASON_MIN, type QcPointInput, type VoidPointInput } from '../domain/entry-validation';
import { westgardByPoint, acceptedRunPoints, rejectingRules, rejectedLevelsByRun, pointZ, type RuleVerdict } from '../domain/westgard-engine';
import type { MachineQcPoint } from '../../shared/qc-api';
import { evaluateRangeCandidate, needsStabilityReview, rangeDeviations, rangeEvidence, validateRangeReason } from '../domain/range-workflow';
import type { RangeCandidateView, ApplyRangeChange, RangeChange } from '../../shared/qc-api';
import { sha256Hex } from '../domain/sha256';
import { qcEpochOf } from '../domain/qc-cuts';
import { appendMeanSdHistory, meanSdOnDate, replacedLotOnDate } from '../domain/manage-validation';
import { ymOfDate } from '../domain/period-lock-validation';
import { isDateInLockedPeriod } from '../db/period-locks';
import { compareQcPointOrder, qcRunKey } from '../domain/sort-order';
import { isoLocalDate, validLocalDate, viDate } from '../domain/local-date';
import { observedStats } from '../domain/observed-stats';
import { initialsFromName } from '../domain/name-initials';
import { nextNceId } from '../db/nce-ids';
import { extendNceTrigger, insertNceRecord, insertNceRun, openRecordOfRun, readNceConfig, recordOfRun, updateNceRecord } from '../db/nce-repository';
import { activeNceContaining, nceRunSnapshot } from '../db/nce-evaluation';
import { nceErrorClass } from '../domain/nce/tier';
import { nceRejectedRunMembers } from '../domain/nce/rerun';
import { WG_RULE_BY_ID } from '../domain/westgard-rules';
import { qcCuts, testRuleActionOf } from '../db/westgard-evaluation';
import { emptyChecklist } from '../domain/nce/update';
import { defaultNceDueDate } from '../domain/nce/config';
import { type IpcResult, nowIso, requireQcConfig } from './shared';
import { checkEditVersion, writeCommand, type WriteSteps, type WriteTx } from './write-command';
import { previousLotsOf } from './previous-lot-cache';
import { listPreviousLotMetadata, previousLotPoints, type LineagePoint } from '../db/lot-lineage';
import { createHistoricalWestgard } from '../db/historical-westgard';
import { historicalPointEvaluations } from './historical-evaluation';
import { activeEvaluationOf, type ActivePoint } from './active-evaluation';
import { pointEvaluationsOf } from './point-evaluations';
import { capturePointTea, operationalTeaResolver } from '../db/operational-tea';
import { listParallelColumns as listParallelColumnsOf, parallelLotTargets, pointsForLot as pointsForLotOf } from './parallel-columns';
import { describeRunChanges, flipsRejection, retroChangeError, type QcRunConclusionChange } from '../domain/run-conclusion-change';

/** Huỷ toàn bộ giao dịch nếu dữ liệu đọc lại khi ghi không còn phù hợp. */
class EntryWriteBlocked extends Error {
  readonly error: { code: string; message: string };
  constructor(error: { code: string; message: string }) {
    super(error.code);
    this.error = error;
  }
}

const staleRange = { ok: false, error: { code: 'range-stale', message: 'Dữ liệu lập dải đã thay đổi. Hãy tải lại và đối chiếu trước khi xác nhận.' } } as const;

function cumulativeStats<T extends { val: number; date: string }>(
  points: readonly T[], to: string, accepted: (point: T) => boolean,
): EntryCumulativeStats {
  const recorded = points.filter(point => point.date <= to);
  const used = recorded.filter(accepted);
  const { n, mean, sd, cv } = observedStats(used);
  return { recorded: recorded.length, excluded: recorded.length - used.length, n, mean, sd, cv };
}

function previousPointViews(points: readonly LineagePoint[], block?: ArchivedBlock): QcPointView[] {
  const flags = new Map(block?.analysis.points.map(point => [point.id, point]));
  return points.map(point => {
    const flag = flags.get(point.id);
    return {
      ...point, verdict: flag?.verdict || 'none', rules: flag?.rules || [],
      accepted: flag?.accepted ?? false, runRejectedBy: flag?.runRejectedBy || [],
    };
  }) as unknown as QcPointView[];
}

export function createEntryHandlers(db: Db, options: {
  /** Tác vụ nội bộ ghi dấu vết nguồn trong chính transaction của điểm QC.
   * Không nhận callback này qua IPC hoặc dữ liệu từ renderer. */
  onPointAdded?: (pointId: string, tx: WriteTx) => void;
  /** Chặn trước khi ghi, trên đúng Mean/SD sẽ chốt vào điểm. */
  beforePointAdded?: (point: { val: number; mean: number | null; sd: number | null }) => { code: string; message: string; deviation?: number } | null;
} = {}) {


  /** Kỳ báo cáo (YYYY-MM) đã khoá chặn thêm/huỷ điểm QC có ngày rơi vào kỳ
   * đó — trên tất cả xét nghiệm, không phải theo từng xét nghiệm riêng. */
  const isPeriodLocked = (date: string): boolean => isDateInLockedPeriod(db, date);

  /** Cổng nhập QC: xét nghiệm còn hoạt động, thuộc một Panel QC đang hoạt động,
   * và chính mức đang nhập phải gắn với lô thuộc
   * nhóm còn vận hành (`active!==false`, không `stopped`/`planned`). Giữ cổng
   * này trong main để mọi nguồn ghi, kể cả LIS hay lời gọi IPC trực tiếp,
   * không thể lách điều kiện mà renderer dùng để dựng cây Nhập QC. */
  function canEnterQcForLevel(testId: string, qcLotId: string | null): boolean {
    if (!qcLotId) return false;
    const testReady = db.prepare(`SELECT 1
      FROM tests t
      WHERE t.id=? AND t.active<>0
        AND EXISTS (
          SELECT 1 FROM qc_panel_tests qpt
          JOIN qc_panels qp ON qp.id=qpt.panel_id
          WHERE qpt.test_id=t.id AND qp.active<>0
        )`).get(testId);
    if (!testReady) return false;
    return !!db.prepare(`SELECT 1
      FROM qc_lots ql
      JOIN lot_groups lg ON lg.id=ql.group_id
      WHERE ql.id=? AND ${OPERATIONAL_LOT_GROUP_SQL}`).get(qcLotId);
  }

  /** Một nguồn dữ liệu duy nhất cho Nhập QC: chỉ điểm chưa huỷ thuộc đúng lô
   * đang gán của từng mức, sắp lần chạy theo số tự nhiên, rồi ghép luật
   *
   * Tập mức lấy từ `db/operational-levels.ts` — cùng tập mà trang Phân tích
   * Westgard dùng, để hai màn hình luôn đánh giá trên cùng một tập dữ liệu.
   * Phần tính nằm ở `ipc/active-evaluation.ts`, dùng chung trong một lượt nạp. */
  function activeEvaluation(testId: string) {
    const { levels, byPoint, rules } = activeEvaluationOf(db, testId);
    // Hàm luật theo LẦN CHẠY (GV2, không hồi tố): `rulesAt(point)` là cấu hình
    // có hiệu lực tại lần chạy của điểm, cùng phép phân giải `evaluateQcSets()`
    // dùng. Lộ ra cho cột "Vi phạm loại bỏ" và nhánh dựng lại verdict của điểm
    // lô đã chuyển tiếp trong `voidPoint()`.
    return { levels, byPoint, rulesAt: rules.at };
  }

  // Phần đọc và đánh giá cột lô song song nằm ở `ipc/parallel-columns.ts`,
  // dùng chung với cổng chấp nhận lô mới.
  const pointsForLot = (testId: string, level: number, lot: string) => pointsForLotOf(db, testId, level, lot);
  const listParallelColumns = (testId: string): ParallelEntryColumn[] => listParallelColumnsOf(db, testId);

  /** Các lô cũ nằm trên đúng chuỗi chuyển tiếp đã CHẤP NHẬN dẫn tới lô đang
   * vận hành. Không liệt kê mọi lô cùng nhóm vì chúng có thể chưa từng được
   * dùng cho xét nghiệm này. Mean/SD lấy từ lịch sử cấu hình; snapshot trên
   * điểm là fallback cho dữ liệu đã nhập trước khi lịch sử được hoàn thiện. */
  function listPreviousLotSeries(testId: string): PreviousLotSeries[] {
    const { series: previous, blocks } = previousLotsOf(db, testId);
    return previous.map(({ points, ...series }) => {
      const block = blocks.find(item => item.lotId === series.lotId && item.level === series.level);
      return { ...series, points: previousPointViews(points, block) };
    });
  }

  /** Chỉ đọc các mức đang vận hành. Dùng cùng phép chuẩn hoá với Levey-Jennings,
   * không quét lại toàn bộ lịch sử Westgard của từng xét nghiệm khi đổi ngày. */
  function getMachineQcDay(instrumentId: string, date: string): MachineQcPoint[] {
    if (typeof instrumentId !== 'string' || !instrumentId || typeof date !== 'string' || !validLocalDate(date)) {
      throw new Error('Máy hoặc ngày QC không hợp lệ.');
    }
    const rows = db.prepare(`
      SELECT p.test_id,p.run_id,p.level,p.val,p.qc_mean,p.qc_sd,tl.mean,tl.sd
      FROM tests t JOIN test_levels tl ON tl.test_id=t.id
      JOIN qc_lots ql ON ql.id=tl.qc_lot_id
      JOIN lot_groups lg ON lg.id=ql.group_id
      JOIN qc_points p ON p.test_id=t.id AND p.level=tl.level AND p.lot=ql.lot_no
      WHERE t.instrument_id=? AND t.active<>0 AND p.date=? AND p.voided=0
        AND ${OPERATIONAL_LOT_GROUP_SQL}
        AND EXISTS (SELECT 1 FROM qc_panel_tests pt JOIN qc_panels panel ON panel.id=pt.panel_id
          WHERE pt.test_id=t.id AND panel.active<>0)
      ORDER BY t.rowid,p.level,p.entry_seq,p.rowid
    `).all(instrumentId, date) as (Omit<MachineQcPoint, 'z'> & {
      val: number; qc_mean: number | null; qc_sd: number | null; mean: number | null; sd: number | null;
    })[];
    return rows.map(({ val, qc_mean, qc_sd, mean, sd, ...point }) => {
      const z = mean != null && sd != null && sd > 0
        ? pointZ({ val, qcMean: qc_mean, qcSd: qc_sd }, mean, sd) : NaN;
      return { ...point, z: Number.isFinite(z) ? z : null };
    });
  }

  function getEntryWindow(testId: string, request: EntryWindowRequest): EntryWindow {
    const worksheetFrom = validLocalDate(request?.worksheetFrom);
    const worksheetTo = validLocalDate(request?.worksheetTo);
    const chartFrom = request?.chartFrom === '' ? '' : validLocalDate(request?.chartFrom);
    const chartTo = request?.chartTo === '' ? '\uffff' : validLocalDate(request?.chartTo);
    if (!worksheetFrom || !worksheetTo || worksheetFrom > worksheetTo || (!chartFrom && request?.chartFrom !== '') || !chartTo || chartFrom > chartTo) {
      throw new Error('Khoảng ngày xem nội kiểm không hợp lệ.');
    }
    const inWorksheet = (date: string) => date >= worksheetFrom && date <= worksheetTo;
    const inChart = (date: string) => date >= chartFrom && date <= chartTo;
    const inView = (point: { date: string }) => inWorksheet(point.date) || inChart(point.date);

    // Westgard vẫn đọc đủ chuỗi và tất cả mức. Cắt theo ngày khi dựng dữ
    // liệu gửi đi, để mốc đầu khoảng xem vẫn có bằng chứng từ các ngày trước.
    const active = activeEvaluation(testId);
    const accepted = acceptedRunPoints(active.byPoint);
    const rejectedBy = rejectedLevelsByRun(active.levels, active.byPoint);
    const current: EntryWindow['current'] = {};
    for (const level of active.levels) {
      const hasTarget = level.mean != null && level.sd != null;
      const points = level.pts.filter(inView).map(point => {
        const row = pointView(point, active, accepted, rejectedBy);
        const z = active.byPoint.get(point)?.z;
        return { ...row, chartZ: hasTarget && z !== undefined && Number.isFinite(z) ? z : null, chartVerdict: hasTarget ? row.verdict : 'none' as const };
      });
      current[level.level] = { points, cumulative: cumulativeStats(level.pts, chartTo, point => accepted.has(point)) };
    }
    const parallelColumns = listParallelColumns(testId).map(column => ({
      ...column, points: column.points.filter(inView),
      cumulative: cumulativeStats(column.points, chartTo, point => point.accepted !== false),
    }));

    // Chỉ đánh giá nhóm lô cũ có điểm trong tháng bảng nhập hoặc lô người
    // dùng mở trên biểu đồ. Nhãn lô vẫn có sẵn để mở ở bất kỳ khoảng nào.
    const previous = listPreviousLotMetadata(db, testId).map(lot => {
      const selected = request.previousLots?.[lot.level] === lot.lotId;
      const worksheet = previousLotPoints(db, testId, lot.level, lot.lot, worksheetFrom, worksheetTo);
      if (!selected) return { lot, selected, points: worksheet };
      const chart = previousLotPoints(db, testId, lot.level, lot.lot, chartFrom, chartTo);
      const unique = new Map([...worksheet, ...chart].map(point => [point.id, point]));
      return { lot, selected, points: [...unique.values()].sort(compareQcPointOrder) };
    });
    const blocks = createHistoricalWestgard(db).listPreviousLotBlocks(testId,
      previous.filter(item => item.selected || item.points.length).map(item => item.lot));
    const blocksByLot = new Map(blocks.map(block => [block.lotId, block]));
    const countPoints = db.prepare('SELECT COUNT(*) AS n FROM qc_points WHERE test_id=? AND level=? AND lot=? AND voided=0 AND date<=?');
    const previousLotSeries = previous.map(({ lot, selected, points }) => {
      const block = blocksByLot.get(lot.lotId);
      const result: EntryWindow['previousLotSeries'][number] = { ...lot, points: previousPointViews(points, block) };
      if (selected) {
        result.cumulative = cumulativeStats(block?.analysis.points ?? [], chartTo, point => point.accepted);
        if (!block) {
          const { n } = countPoints.get(testId, lot.level, lot.lot, chartTo) as { n: number };
          result.cumulative.recorded = n;
          result.cumulative.excluded = n;
        }
      }
      return result;
    });
    const dayNotes: Record<string, string[]> = {};
    const notes = db.prepare(`SELECT DISTINCT date,COALESCE(note,'') AS note FROM qc_points
      WHERE test_id=? AND voided=0 AND date BETWEEN ? AND ? ORDER BY date,note`)
      .all(testId, worksheetFrom, worksheetTo) as { date: string; note: string }[];
    for (const row of notes) (dayNotes[row.date] ??= []).push(row.note);
    return { current, parallelColumns, previousLotSeries, dayNotes,
      worksheetVoids: listVoidedPoints(testId, worksheetFrom, worksheetTo),
      voidedPoints: listVoidedPoints(testId, chartFrom, chartTo) };
  }

  /** Dùng chung cách đánh giá với trang Westgard, kể cả phiên bản luật
   * có hiệu lực lúc nhập từng lần chạy. */
  function queryPoints(testId: string, level: number): QcPointView[] {
    return pointViewsOf(activeEvaluation(testId), level);
  }

  function pointViewsOf(active: ReturnType<typeof activeEvaluation>, level: number): QcPointView[] {
    const selected = active.levels.find((item) => item.level === level);
    if (!selected) return [];
    // `accepted`/`runRejectedBy` đi kèm verdict NGAY TỪ ĐÂY. Trước đó chỉ
    // `analyzeLevel()` biết một điểm có vào thống kê hay không, nên thẻ Nhập
    // QC chỉ đọc được verdict riêng của điểm: một mức "Đạt" nằm trong lần
    // chạy đã bị mức khác làm hỏng vẫn hiện xanh và vẫn bị lặng lẽ trừ khỏi
    // n — người dùng thấy 11 chấm mà thống kê nói 9.
    const accepted = acceptedRunPoints(active.byPoint);
    const rejectedBy = rejectedLevelsByRun(active.levels, active.byPoint);
    return selected.pts.map(point => pointView(point, active, accepted, rejectedBy));
  }

  function pointView(point: ActivePoint, active: ReturnType<typeof activeEvaluation>,
    accepted: ReadonlySet<ActivePoint>, rejectedBy: ReadonlyMap<string, number[]>): QcPointView {
    const flag = active.byPoint.get(point) || { level: 'ok' as RuleVerdict, rules: [], runRejectedBy: undefined };
    // Dùng bảng hành động đã phân giải theo thời điểm chạy để nêu đúng luật
    // gây loại. Một điểm có thể đồng thời mang luật cảnh báo và luật loại.
    return {
      ...point, verdict: flag.level, rules: flag.rules,
      rejectRules: rejectingRules(flag.rules, active.rulesAt(point).actionOf),
      accepted: accepted.has(point),
      runRejectedBy: flag.runRejectedBy ?? rejectedBy.get(qcRunKey(point)) ?? [],
    };
  }

  /** Toàn bộ điểm chưa huỷ của một xét nghiệm, không giới hạn ở lô đang
   * vận hành. Trang Lịch sử dữ liệu cần nguồn này để điểm của lô cũ vẫn
   * còn nhìn thấy sau khi chấp nhận chuyển tiếp lô.
   *
   * Kết luận lấy từ cùng nguồn với báo cáo: ghép đủ các mức của lần chạy,
   * giữ ngữ cảnh lô cũ/song song/lưu trữ trước khi chia bảng theo mức/lô. */
  function listHistoryPoints(testId: string): HistoryQcPointView[] {
    // Giữ họ tên lúc nhập. Điểm cũ thiếu họ tên chỉ tra theo mã tài khoản để tránh nhầm khi tên đăng nhập được dùng lại.
    const rows = db.prepare(`SELECT id,test_id,level,date,run_id,lot,val,qc_mean,qc_sd,note,
        COALESCE(NULLIF(NULLIF(TRIM(operator_name), ''), operator_username),
          (SELECT name FROM users WHERE users.id = qc_points.operator_id), operator_name) AS operator_name,
        operator_username,operator_code,voided,void_reason
      FROM qc_points WHERE test_id=? AND voided=0 ORDER BY level,date,run_id`).all(testId) as unknown as Omit<HistoryQcPointView, 'verdict' | 'rules' | 'accepted' | 'run_rejected_by'>[];
    rows.sort((a, b) => a.level - b.level || compareQcPointOrder(a, b));
    const evaluations = pointEvaluationsOf(db, testId, rows);
    return rows.map((point) => {
      const result = evaluations.get(point.id);
      return { ...point, verdict: result?.verdict ?? 'none', rules: result?.rules ?? [],
        accepted: result?.accepted ?? false, run_rejected_by: result?.run_rejected_by ?? [] };
    });
  }

  /** Danh sách audit điểm đã huỷ dùng riêng cho khối tra cứu. Tách endpoint
   * khỏi `queryPoints()` để điểm voided tuyệt đối không lọt lại vào chuỗi
   * Westgard, biểu đồ, thống kê hay quyết định ngày. */
  function listVoidedPoints(testId: string, from = '', to = '\uffff'): VoidedQcPointView[] {
    // Tra tên từ tài khoản để cả điểm đã huỷ trước đây cũng hiện họ tên;
    // giữ nguyên username gốc phục vụ truy vết khi tài khoản không còn.
    return db.prepare(`SELECT p.id,p.test_id,p.level,p.date,p.run_id,p.lot,p.val,p.operator_name,
        p.void_reason,p.void_kind,p.void_requires_rerun,p.voided_at,p.voided_by,
        COALESCE(NULLIF(TRIM(u.name),''),p.voided_by) AS voided_by_name
      FROM qc_points p LEFT JOIN users u ON u.username=p.voided_by
      WHERE p.test_id=? AND p.voided=1 AND p.date BETWEEN ? AND ? ORDER BY p.date,p.run_id`).all(testId, from, to) as unknown as VoidedQcPointView[];
  }

  function rangeCandidate(testId: string, level: number): IpcResult<RangeCandidateView> {
    const test = db.prepare('SELECT id,name,unit,decimal_places FROM tests WHERE id=?').get(testId);
    const config = db.prepare(`SELECT id,mean,sd,low,high,mfg_mean,mfg_sd,applied,qc_lot_id,mean_sd_history_json,mean_sd_effective_from FROM test_levels WHERE test_id=? AND level=?`).get(testId, level) as
      { mean: number | null; sd: number | null; mfg_mean: number | null; mfg_sd: number | null; applied: 'mfg' | 'lab'; qc_lot_id: string | null } | undefined;
    if (!test || !config) return { ok: false, error: { code: 'not-found', message: 'Không tìm thấy mức QC.' } };
    const lotRow = config.qc_lot_id ? db.prepare('SELECT lot_no,opened FROM qc_lots WHERE id=?').get(config.qc_lot_id) as { lot_no: string; opened: string } | undefined : undefined;
    const lot = lotRow?.lot_no || '';
    const active = activeEvaluation(testId), rows = active.levels.find((item) => item.level === level)?.pts || [];
    // Dải PXN bỏ điểm theo LẦN CHẠY bị loại, không theo verdict riêng của
    // mức: một điểm đạt nằm trong lần chạy đã hỏng vì mức khác vi phạm không
    // phải dữ liệu in-control. Dùng `rejectedLevelsByRun()` thay vì
    // `acceptedRunPoints()` để mức CHƯA có Mean/SD (z không hữu hạn nên không
    // điểm nào "được chấp nhận") vẫn lập được dải lần đầu.
    const rejectedRuns = rejectedLevelsByRun(active.levels, active.byPoint);
    const cuts = qcCuts(db, testId);
    const points = rows.map(point => {
      const flag = active.byPoint.get(point);
      return {
        id: point.id, date: point.date, runId: point.runId, val: point.val,
        target: JSON.stringify([point.qcMean, point.qcSd]), epoch: qcEpochOf(point, cuts),
        verdict: flag?.level ?? 'ok', rules: flag?.rules ?? [], z: flag?.z ?? NaN,
        runRejected: (flag?.runRejectedBy?.length ?? rejectedRuns.get(qcRunKey(point))?.length ?? 0) > 0,
      };
    });
    const candidate = evaluateRangeCandidate(points);
    const { n: voided } = db.prepare('SELECT COUNT(*) AS n FROM qc_points WHERE test_id=? AND level=? AND lot=? AND voided=1')
      .get(testId, level, lot) as { n: number };
    const evidence = rangeEvidence(points, active.levels.length, voided);
    // Cổng an toàn sai số hệ thống (D-12): có hồ sơ NCE sai số hệ thống CHƯA
    // ĐÓNG của xét nghiệm, hoặc hồ sơ (kể cả đã đóng) có lần chạy hỏng chứa
    // điểm của đúng mức này trong lô đang dùng. Hồ sơ cũ ở lô khác không còn
    // bật cổng mãi mãi (sửa R-12).
    const nce = db.prepare(`SELECT n.nce_id FROM nce_records n
      WHERE n.test_id=? AND n.error_class='SE' AND n.status<>'cancelled'
        AND (n.status<>'closed' OR EXISTS (
          SELECT 1 FROM nce_runs r JOIN qc_points p ON p.test_id=r.test_id AND p.date=r.date AND p.run_id=r.run_id
          WHERE r.nce_record_id=n.id AND r.role<>'rerun' AND p.level=? AND p.lot=?))
      ORDER BY n.detected_at DESC, n.created_at DESC LIMIT 1`).get(testId, level, lot) as { nce_id: string } | undefined;
    // TEa vận hành của đúng mức (hồ sơ TEa PXN trước), quy đổi giới hạn tuyệt
    // đối tại Mean hiện hành — không đọc `tests.tea`, xem `resolveOperationalTea()`.
    const teaConfig = operationalTeaResolver(db)(testId, config.mean, level);
    const tea = teaConfig?.value ?? null;
    const fingerprint = sha256Hex(JSON.stringify([test, level, config, lotRow, points, evidence, nce?.nce_id, tea, teaConfig?.criterion]));
    return { ok: true, data: {
      fingerprint, evidence,
      testId, level, lot, source: config.applied,
      current: { mean: config.mean, sd: config.sd, cv: config.mean && config.sd != null ? config.sd / Math.abs(config.mean) * 100 : null },
      manufacturer: { mean: config.mfg_mean, sd: config.mfg_sd },
      proposed: candidate ? { n: candidate.n, days: candidate.days, mean: candidate.m, sd: candidate.sd, cv: candidate.cv, rejected: candidate.rejected, warnings: candidate.warnings } : null,
      safety: { needed: !!nce, nceId: nce?.nce_id || null, tea, biasThreshold: tea != null ? tea / 4 : null },
      eligible: !!candidate?.eligible,
      canRevert: config.applied === 'lab' && config.mfg_mean != null && config.mfg_sd != null && config.mfg_sd > 0,
    } };
  }

  // Đọc lại ngay trong transaction, kể cả khi một máy khác vừa ghi sau
  // bước kiểm tra đầu tiên. Sai phiên bản thì huỷ cả ghi, nhật ký và thông báo.
  function commitRange(w: WriteSteps, preview: RangeCandidateView, save: (tx: WriteTx) => void): IpcResult<RangeCandidateView> {
    try {
      w.commit(tx => {
        const latest = rangeCandidate(preview.testId, preview.level);
        if (!latest.ok || latest.data.fingerprint !== preview.fingerprint) throw staleRange;
        save(tx);
      });
    } catch (error) {
      if (error === staleRange) return staleRange;
      throw error;
    }
    return rangeCandidate(preview.testId, preview.level);
  }

  /** Lập dải PXN và hoàn dải NSX đặt lại giới hạn kiểm soát, nên cần quyền
   * `qc.config` (ISO 15189:2022 6.2.3, 7.3.7.2) — trước đây mọi tài khoản ghi
   * đều làm được, kể cả nhập Mean/SD tay tuỳ ý. */
  const applyLabRange = writeCommand(db, 'applyLabRange', requireQcConfig(db), (w, input: { data: ApplyRangeChange }): IpcResult<RangeCandidateView> => {
    const reason = validateRangeReason(input.data?.reason, 10);
    if (!reason) return { ok: false, error: { code: 'reason-too-short', message: 'Cần ghi lý do thiết lập dải tối thiểu 10 ký tự.' } };
    const fresh = rangeCandidate(String(input.data?.testId || ''), Number(input.data?.level));
    if (!fresh.ok) return fresh;
    if (fresh.data.fingerprint !== input.data.expectedFingerprint) return staleRange;
    const proposed = fresh.data.proposed;
    if (!fresh.data.eligible || proposed?.sd == null || !(proposed.sd > 0)) return { ok: false, error: { code: 'not-eligible', message: 'Dữ liệu chưa đủ điều kiện lập dải kiểm soát mới.' } };
    // Hai giá trị phải đi cùng nhau: không cho client đổi lẻ Mean hoặc SD.
    // Cổng này ở main để mọi caller IPC, không chỉ modal, chịu cùng ràng buộc.
    const hasMean = input.data?.mean != null, hasSd = input.data?.sd != null;
    if (hasMean !== hasSd) return { ok: false, error: { code: 'incomplete-manual-range', message: 'Khi chỉnh thủ công phải nhập đủ Mean và SD.' } };
    const manual = hasMean && hasSd;
    const chosenMean = manual ? input.data.mean! : proposed.mean;
    const chosenSd = manual ? input.data.sd! : proposed.sd;
    if (!Number.isFinite(chosenMean) || !Number.isFinite(chosenSd) || chosenSd <= 0 || !Number.isFinite(Math.abs(chosenMean) + 2 * chosenSd)) {
      return { ok: false, error: { code: 'invalid-manual-range', message: 'Mean phải là số hợp lệ và SD phải lớn hơn 0.' } };
    }
    const { evidence } = fresh.data;
    const review = needsStabilityReview(evidence);
    const deviations = rangeDeviations(fresh.data, manual ? { mean: chosenMean, sd: chosenSd } : undefined);
    const justification = validateRangeReason(input.data.justification, 10);
    if (review && input.data.stabilityReviewed !== true) return { ok: false, error: { code: 'review-required', message: 'Cần rà soát tính ổn định của chuỗi QC trước khi đổi dải.' } };
    if (deviations.exceeds && !justification) return { ok: false, error: { code: 'justification-required', message: 'Cần giải trình chênh lệch ít nhất 10 ký tự.' } };
    if (fresh.data.safety.needed) {
      const bias = input.data.bias, threshold = fresh.data.safety.biasThreshold;
      if (input.data.causeConfirmed !== true) return { ok: false, error: { code: 'cause-not-confirmed', message: 'Cần xác nhận đã xử lý nguyên nhân sai số hệ thống trước khi đổi dải.' } };
      if (threshold == null) return { ok: false, error: { code: 'missing-tea', message: 'Xét nghiệm chưa có TEa của PXN để kiểm tra Bias trước khi đổi dải (Cấu hình chung → Bảng TEa tham chiếu).' } };
      if (typeof bias !== 'number' || !Number.isFinite(bias) || Math.abs(bias) > threshold) return { ok: false, error: { code: 'bias-out-of-range', message: `Bias phải nằm trong ±${threshold.toFixed(2)}% (TEa/4).` } };
    }
    const row = db.prepare('SELECT id,mean,sd,low,high,mfg_mean,mfg_sd,applied,qc_lot_id,mean_sd_history_json,mean_sd_effective_from FROM test_levels WHERE test_id=? AND level=?').get(fresh.data.testId, fresh.data.level) as
      { id: string; mean: number | null; sd: number | null; low: number | null; high: number | null; mfg_mean: number | null; mfg_sd: number | null; applied: 'mfg' | 'lab'; qc_lot_id: string | null; mean_sd_history_json: string; mean_sd_effective_from: string };
    const lotRow = row.qc_lot_id ? db.prepare('SELECT lot_no,opened FROM qc_lots WHERE id=?').get(row.qc_lot_id) as { lot_no: string; opened: string } | undefined : undefined;
    const changedAt = nowIso();
    const p = { mean: chosenMean, sd: chosenSd }, history = appendMeanSdHistory(row.mean_sd_history_json, {
      mean: row.mean, sd: row.sd, low: row.low, high: row.high, qcLotId: row.qc_lot_id || '', lot: lotRow?.lot_no || '',
      effectiveFrom: row.mean_sd_effective_from || lotRow?.opened || '', effectiveTo: isoLocalDate(), source: row.applied,
    }, changedAt);
    const mfgMean = row.mfg_mean ?? row.mean, mfgSd = row.mfg_sd ?? row.sd;
    // Nhật ký phải đủ để người xem xét dựng lại quyết định: dải đề xuất từ dữ
    // liệu, mức lệch của Mean/SD tay, và căn cứ của cổng sai số hệ thống.
    // Bias ở cổng là số đo ngoài app (ngoại kiểm, vật liệu chuẩn sau hiệu
    // chuẩn) nên vẫn do người dùng nhập; main ghi thêm Bias đối chiếu tự tính
    // so với Mean nhà sản xuất để người xem xét so được hai con số.
    const r4 = (value: number) => Number(value.toFixed(4));
    const deviation = deviations.adjusted;
    const selection = manual
      ? `chỉnh thủ công (đề xuất Mean ${r4(proposed.mean)}, SD ${r4(proposed.sd)}, n=${proposed.n}${deviation ? `; SD tay gấp ${deviation.sdRatio.toFixed(2)} lần, Mean lệch ${deviation.meanShiftSd.toFixed(2)} SD${deviation.exceeds ? ' — VƯỢT NGƯỠNG CẢNH BÁO' : ''}` : ''})`
      : `dải đề xuất (n=${proposed.n}, ${proposed.days} ngày)`;
    const teaUsed = fresh.data.safety.needed ? operationalTeaResolver(db)(fresh.data.testId, fresh.data.current.mean, fresh.data.level) : null;
    const safety = fresh.data.safety.needed
      ? ` Cổng sai số hệ thống: hồ sơ ${fresh.data.safety.nceId}, Bias nhập ${Number(input.data.bias)}% (ngưỡng ±${fresh.data.safety.biasThreshold?.toFixed(2)}% = TEa ${fresh.data.safety.tea?.toFixed(2)}% / 4, theo ${teaUsed?.criterion || '—'}), đã xác nhận xử lý nguyên nhân.`
      : '';
    const referenceBias = row.mfg_mean != null && row.mfg_mean !== 0
      ? ` Bias đối chiếu so với Mean NSX ${row.mfg_mean}: ${((p.mean - row.mfg_mean) / Math.abs(row.mfg_mean) * 100).toFixed(2)}%.`
      : '';
    const trace = `Lô ${fresh.data.lot}, ${evidence.from} – ${evidence.to}, tổng ${evidence.total}, huỷ ${evidence.voided}, loại ${evidence.excluded}, tính ${evidence.used} trên ${proposed.days} ngày. Đề xuất Mean ${proposed.mean}, SD ${proposed.sd}. Căn cứ ${fresh.data.fingerprint}.`;
    const reviewed = review ? ` Đã rà soát: 7T ${evidence.trendDates.length} ngày, ${evidence.shiftRule} ${evidence.shiftDates.length} ngày, luật hệ thống ${evidence.systematicRules.join(', ') || '—'}, thiếu đích ${evidence.noTarget} điểm, chuỗi dài nhất ${evidence.longestSeries}.` : '';
    return commitRange(w, fresh.data, (tx) => {
      db.prepare(`UPDATE test_levels SET mean=?,sd=?,low=?,high=?,range_k=2,mfg_mean=?,mfg_sd=?,applied='lab',mean_sd_history_json=?,mean_sd_effective_from=? WHERE id=?`)
        .run(p.mean, p.sd, p.mean - 2 * p.sd, p.mean + 2 * p.sd, mfgMean, mfgSd, history, isoLocalDate(), row.id);
      tx.audit('Thiết lập dải QC mới', `Mức ${fresh.data.level}: Mean ${row.mean ?? '—'} → ${p.mean}; SD ${row.sd ?? '—'} → ${p.sd}. Nguồn: ${selection}.${safety}${referenceBias} ${trace}${reviewed}${deviations.exceeds ? ' Giải trình vượt ngưỡng: ' + justification : ''} Lý do: ${reason}`, fresh.data.testId);
      tx.changed(['test_levels'], [fresh.data.testId]);
    });
  });

  const revertManufacturerRange = writeCommand(db, 'revertManufacturerRange', requireQcConfig(db), (w, input: { data: RangeChange }): IpcResult<RangeCandidateView> => {
    const reason = validateRangeReason(input.data?.reason, 5);
    if (!reason) return { ok: false, error: { code: 'reason-too-short', message: 'Cần ghi lý do hoàn dải tối thiểu 5 ký tự.' } };
    const fresh = rangeCandidate(String(input.data?.testId || ''), Number(input.data?.level));
    if (!fresh.ok) return fresh;
    if (fresh.data.fingerprint !== input.data.expectedFingerprint) return staleRange;
    const m = fresh.data.manufacturer.mean, sd = fresh.data.manufacturer.sd;
    if (!fresh.data.canRevert || m == null || sd == null) return { ok: false, error: { code: 'cannot-revert', message: 'Mức QC chưa có dải nhà sản xuất hợp lệ để hoàn lại.' } };
    const row = db.prepare('SELECT id,mean,sd,low,high,applied,qc_lot_id,mean_sd_history_json,mean_sd_effective_from FROM test_levels WHERE test_id=? AND level=?').get(fresh.data.testId, fresh.data.level) as
      { id: string; mean: number | null; sd: number | null; low: number | null; high: number | null; applied: 'mfg' | 'lab'; qc_lot_id: string | null; mean_sd_history_json: string; mean_sd_effective_from: string };
    const lotRow = row.qc_lot_id ? db.prepare('SELECT lot_no,opened FROM qc_lots WHERE id=?').get(row.qc_lot_id) as { lot_no: string; opened: string } | undefined : undefined;
    const changedAt = nowIso();
    const history = appendMeanSdHistory(row.mean_sd_history_json, {
      mean: row.mean, sd: row.sd, low: row.low, high: row.high, qcLotId: row.qc_lot_id || '', lot: lotRow?.lot_no || '',
      effectiveFrom: row.mean_sd_effective_from || lotRow?.opened || '', effectiveTo: isoLocalDate(), source: row.applied,
    }, changedAt);
    return commitRange(w, fresh.data, (tx) => {
      db.prepare(`UPDATE test_levels SET mean=?,sd=?,low=?,high=?,range_k=2,applied='mfg',mean_sd_history_json=?,mean_sd_effective_from=? WHERE id=?`)
        .run(m, sd, m - 2 * sd, m + 2 * sd, history, isoLocalDate(), row.id);
      tx.audit('Hoàn dải QC', `Mức ${fresh.data.level}: hoàn về dải nhà sản xuất, Mean ${row.mean ?? '—'} → ${m}; SD ${row.sd ?? '—'} → ${sd}. Lô ${fresh.data.lot}, căn cứ ${fresh.data.fingerprint}. Lý do: ${reason}`, fresh.data.testId);
      tx.changed(['test_levels'], [fresh.data.testId]);
    });
  });

  const addPoint = writeCommand(db, 'addPoint', 'write', (w, input: { data: QcPointInput }): IpcResult<QcPointView & { retroChanges: QcRunConclusionChange[] }> => {
    const actor = w.actor;
    const knownLevels = (db.prepare('SELECT level FROM test_levels WHERE test_id=?').all(String(input.data.testId || '')) as { level: number }[]).map(r => r.level);
    const result = validateQcPointInput(input.data, knownLevels);
    if (!result.ok) return { ok: false, error: { code: result.code, message: result.message } };
    const { testId, level, date, val, runId, lotNo, note, operatorName, retroReason } = result.data;
    // Đọc lại máy của xét nghiệm lúc ghi, kể cả khi nhận từ LIS hoặc nhập lùi ngày.
    const test = db.prepare(`SELECT t.name, t.decimal_places, i.name AS instrument_name, i.active AS instrument_active
      FROM tests t JOIN instruments i ON i.id=t.instrument_id WHERE t.id=?`).get(testId) as
      { name: string; decimal_places: number; instrument_name: string; instrument_active: number } | undefined;
    if (!test) return { ok: false, error: { code: 'not-found', message: 'Không tìm thấy xét nghiệm.' } };
    if (test.instrument_active !== 1) {
      return { ok: false, error: { code: 'instrument-inactive', message: `Máy “${test.instrument_name}” đã ngừng hoạt động. Không thể nhập thêm kết quả QC.` } };
    }
    if (isPeriodLocked(date)) return { ok: false, error: { code: 'period-locked', message: `Kỳ ${ymOfDate(date)} đã bị khoá, không thể nhập thêm điểm QC.` } };
    // Chốt Mean/SD + số lô ĐANG dùng của mức này ngay lúc nhập, lưu kèm điểm
    // (qc_mean/qc_sd/lot) — westgard-engine.ts's pointTarget() đã sẵn đọc lại
    // 2 cột này làm ưu tiên trước fallbackMean/fallbackSd, nên điểm cũ không
    // bị đổi verdict âm thầm nếu sau này ai sửa lại Mean/SD của mức.
    // Kết quả QC là bản ghi của một lần chạy đã xảy ra (N9).
    const today = isoLocalDate();
    if (date > today) return { ok: false, error: { code: 'future-date', message: `Ngày ${viDate(date)} ở tương lai: chỉ nhập kết quả QC đã chạy (hôm nay ${viDate(today)}).` } };
    const levelRow = db.prepare('SELECT mean, sd, qc_lot_id, mean_sd_effective_from, mean_sd_history_json FROM test_levels WHERE test_id=? AND level=?').get(testId, level) as
      { mean: number | null; sd: number | null; qc_lot_id: string | null; mean_sd_effective_from: string; mean_sd_history_json: string } | undefined;
    if (!canEnterQcForLevel(testId, levelRow?.qc_lot_id ?? null)) {
      return { ok: false, error: { code: 'level-not-operational', message: 'Mức QC chưa thuộc Panel và nhóm lô đang vận hành, không thể nhập QC.' } };
    }
    const lotRow = levelRow?.qc_lot_id ? db.prepare('SELECT lot_no, exp, opened, depleted FROM qc_lots WHERE id=?').get(levelRow.qc_lot_id) as { lot_no: string; exp: string; opened: string; depleted: number } | undefined : undefined;
    const currentLot = lotRow?.lot_no || '';
    const parallel = lotNo && lotNo !== currentLot ? listParallelColumns(testId).find((column) => column.level === level && column.lot === lotNo) : undefined;
    // Nhập bù ngày mà lô cũ còn vận hành: ghi đúng lô đó với Mean/SD của ngày ấy.
    const replaced = lotNo && lotNo !== currentLot && !parallel
      ? replacedLotOnDate(levelRow?.mean_sd_history_json, levelRow?.qc_lot_id || '', date) : null;
    const replacedLot = replaced ? db.prepare('SELECT lot_no,exp,opened FROM qc_lots WHERE id=?').get(replaced.lotId) as { lot_no: string; exp: string; opened: string } | undefined : undefined;
    const old = replaced && replacedLot?.lot_no === lotNo ? { ...replaced, ...replacedLot, depleted: 0 } : null;
    if (lotNo && lotNo !== currentLot && !parallel && !old) {
      return { ok: false, error: { code: 'invalid-parallel-lot', message: `Ngày ${viDate(date)}, lô ${lotNo} không phải lô đang dùng hoặc lô chạy song song của mức ${level}.` } };
    }
    const targetLot = parallel?.lot || old?.lot_no || currentLot;
    // Vật liệu QC quá hạn dùng không còn bảo đảm giá trị đích (N9).
    const material = parallel
      ? db.prepare('SELECT opened,depleted FROM qc_lots WHERE id=?').get(parallel.lotId) as { opened: string; depleted: number } | undefined
      : old ?? lotRow;
    if (material?.depleted) return { ok: false, error: { code: 'depleted-lot', message: `Lô ${targetLot} đã hết dùng, không thể nhập thêm điểm QC.` } };
    const opened = material?.opened;
    if (opened && date < opened) {
      return { ok: false, error: { code: 'lot-not-open', message: `Lô ${targetLot} mở ngày ${viDate(opened)}. Kiểm tra lại ngày chạy và lô QC.` } };
    }
    if (parallel && date < parallel.startDate) {
      return { ok: false, error: { code: 'before-transition', message: `Lô ${targetLot} bắt đầu chạy song song từ ${viDate(parallel.startDate)}.` } };
    }
    const lotExp = parallel ? parallel.exp : (old ?? lotRow)?.exp || '';
    if (lotExp && date > lotExp) {
      return { ok: false, error: { code: 'lot-expired', message: `Lô ${targetLot} hết hạn ngày ${viDate(lotExp)}: không nhập kết quả QC chạy sau hạn dùng.` } };
    }
    // Điểm nhập lùi ngày mang dải hiệu lực của chính ngày chạy (N9).
    const datedTarget = parallel ? null : old ? { mean: old.mean, sd: old.sd, fromHistory: true } : meanSdOnDate(levelRow?.mean_sd_history_json, levelRow?.qc_lot_id || '', date,
      { mean: levelRow?.mean ?? null, sd: levelRow?.sd ?? null, effectiveFrom: levelRow?.mean_sd_effective_from || '' });
    const targetMean = parallel?.mean ?? datedTarget?.mean ?? null;
    const targetSd = parallel?.sd ?? datedTarget?.sd ?? null;
    const expected = input.data.expectedTarget;
    if (expected !== undefined && (expected?.mean !== targetMean || expected?.sd !== targetSd)) {
      return { ok: false, error: { code: 'target-changed', message: 'Mean/SD của ngày chạy đã đổi. Tải lại và kiểm tra giá trị trước khi lưu.' } };
    }
    // Một mức/lô chỉ có MỘT kết quả trong một lần chạy. UI luôn sinh run ID
    // chung đúng quy tắc này, nhưng LIS và mọi lời gọi IPC cũng phải bị chặn
    // tại cổng ghi; nếu không engine liên mức chỉ giữ điểm cuối cùng của mức
    // đó khi nhóm theo run ID.
    const duplicateRun = db.prepare(`SELECT id FROM qc_points
      WHERE test_id=? AND level=? AND lot=? AND date=? AND run_id=? AND voided=0 LIMIT 1`)
      .get(testId, level, targetLot, date, runId) as { id: string } | undefined;
    if (duplicateRun) {
      return { ok: false, error: { code: 'duplicate-run', message: `Mức ${level}, lô ${targetLot || 'đang dùng'} đã có kết quả ở lần chạy ${runId}. Hãy tạo lần chạy bổ sung.` } };
    }
    const held = options.beforePointAdded?.({ val, mean: targetMean, sd: targetSd });
    if (held) return { ok: false, error: held };
    const id = uid();
    let view: (QcPointView & { retroChanges: QcRunConclusionChange[] }) | undefined;
    try {
      view = w.commit((tx) => {
        const readChanges = watchRunChanges(db, testId, date, runId);
        // Mã lần có thể trùng giữa hai luồng. Chốt thành viên khi nhập để
        // đổi lô sau này không ghép hoặc tách các mức của lần chạy cũ.
        const { context, count } = contextForEntry(db, testId, date, runId, parallel ? 'parallel' : 'main',
          parallel ? parallelLotTargets(db, testId).map(c => c.row.lot_id).sort()
            : mainRunLots(db, testId, { date, runId }, { level, lotId: old?.lotId ?? levelRow?.qc_lot_id ?? null, replaced: !!old }), countOperationalLevels(db, testId));
        const blocked = db.prepare(`SELECT 1 FROM qc_points WHERE test_id=? AND date=? AND run_id=?
          AND voided=1 AND void_requires_rerun=1 AND (run_context=? OR (level=? AND lot=?)) LIMIT 1`)
          .get(testId, date, runId, context, level, targetLot);
        if (blocked) throw new EntryWriteBlocked({ code: 'rerun-required', message: 'Lần QC đã huỷ do sự cố. Hãy nhập kết quả vào lần chạy mới.' });
        // Ghi chú dùng chung cho mọi điểm còn hiệu lực của xét nghiệm trong ngày.
        const notes = db.prepare("SELECT DISTINCT COALESCE(note,'') AS note FROM qc_points WHERE test_id=? AND date=? AND voided=0")
          .all(testId, date) as { note: string }[];
        const dayNote = notes[0]?.note || '';
        if (notes.length > 1 || (note && dayNote && note !== dayNote)) {
          throw new EntryWriteBlocked({ code: 'note-conflict', message: 'Ghi chú trong ngày khác nhau. Hãy thống nhất tại ô Ghi chú trước khi thêm điểm.' });
        }
        if (note && !dayNote && notes.length) {
          db.prepare('UPDATE qc_points SET note=? WHERE test_id=? AND date=? AND voided=0').run(note, testId, date);
          tx.audit('Ghi chú QC', `Ngày ${date} · ${note}`, test.name);
        }
        const savedInitials = (db.prepare('SELECT initials FROM users WHERE id=?').get(actor.userId) as { initials: string } | undefined)?.initials || '';
        const operatorCode = operatorName || savedInitials || initialsFromName(actor.name);
        const teaSnapshot = { ...capturePointTea(db, testId, targetMean, level), capturedAt: nowIso() };
        db.prepare(`INSERT INTO qc_points(id,test_id,level,date,run_id,lot,val,value_decimals,qc_mean,qc_sd,note,operator_id,operator_username,operator_name,operator_code,run_context,run_level_count,tea_snapshot_json)
          VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
          .run(id, testId, level, date, runId, targetLot, val, test.decimal_places ?? 2, targetMean, targetSd, note || dayNote, actor.userId, actor.username, operatorName || actor.name, operatorCode, context, count, JSON.stringify(teaSnapshot));
        // N27: luật nhiều lần chạy nhìn lại lần chạy trước, nên điểm nhập lùi
        // ngày đổi được kết luận của lần chạy SAU nó đã có. Lần chạy của chính
        // điểm này bỏ qua: nhập dần từng mức của một lần chạy là bình thường.
        const active = parallel || old ? null : activeEvaluation(testId);
        const retroChanges = readChanges();
        const gate = retroChangeError(retroChanges, isPeriodLocked, retroReason, 'Nhập điểm này', 'retro-reason-required');
        if (gate) throw new EntryWriteBlocked(gate);
        const retroNote = retroChanges.length
          ? ` · Đổi kết luận lần chạy khác: ${describeRunChanges(retroChanges)}${retroReason ? ` · Lý do: ${retroReason}` : ''}`
          : '';
        tx.audit('Nhập QC', `Điểm QC mức ${level}${parallel ? ` · lô song song ${targetLot}` : old ? ` · nhập bù lô cũ ${targetLot}` : ''}, ngày ${date}, giá trị ${val}${datedTarget?.fromHistory ? ` · Mean/SD hiệu lực ngày chạy ${targetMean}/${targetSd}` : ''}${retroNote}`, test.name);
        // Điểm mới chỉ vào đúng `targetLot`: bộ nhớ đệm lô cũ giữ nguyên, trừ khi
        // nhập bù lô cũ (lô chưa có điểm nào thì bộ đệm chưa biết tới nó).
        tx.changed(['qc_points'], [testId], old ? undefined : [targetLot]);
        const pointView = old ? previousPointViews(previousLotPoints(db, testId, level, targetLot, date, date),
          createHistoricalWestgard(db).analyzeLotBlocks(testId, [{ id: old.lotId, lot_no: targetLot, level, target: old }], count)[0]).find((point) => point.id === id)
          : active
          ? pointViewsOf(active, level).find((point) => point.id === id)
          : listParallelColumns(testId).find((column) => column.level === level && column.lot === targetLot)?.points.find((point) => point.id === id);
        if (!pointView) throw new Error('point-view-missing');
        options.onPointAdded?.(id, tx);
        return { ...pointView, retroChanges };
      });
    } catch (error) {
      if (error instanceof EntryWriteBlocked) return { ok: false, error: error.error };
      if (error instanceof Error && error.message === 'point-view-missing') {
        return { ok: false, error: { code: 'point-view-missing', message: 'Không thể dựng kết quả đánh giá nên điểm chưa được lưu.' } };
      }
      throw error;
    }
    return { ok: true, data: view };
  });

  /** Huỷ điểm QC. "kind" (nguyên nhân huỷ) quyết định có tự mở/dùng lại hồ
   * sơ NCE hay không (`voidNceChoice()`). */
  /** Cùng ảnh chụp trước huỷ cho phần xem trước và hồ sơ NCE. Điểm ngoài
   * tập đang vận hành lấy đủ kết luận của chuỗi lô lịch sử hoặc song song,
   * không chỉ bổ sung riêng điểm đang được chọn huỷ. */
  function snapshotBeforeVoid(point: { id: string; test_id: string; date: string; run_id: string }): NceRunSnapshot {
    const snapshot = nceRunSnapshot(db, point.test_id, { date: point.date, runId: point.run_id });
    const selected = snapshot.points.find((p) => p.pointId === point.id)!;
    const runs = db.prepare('SELECT id,run_context,run_level_count FROM qc_points WHERE test_id=? AND date=? AND run_id=?')
      .all(point.test_id, point.date, point.run_id) as { id: string; run_context: string; run_level_count: number }[];
    const context = runs.find(row => row.id === point.id);
    const members = new Set(runs.filter(row => row.run_context === context?.run_context).map(row => row.id));
    const parallelIds = new Set(context?.run_context ? [] : listParallelColumns(point.test_id).flatMap((column) => column.points.map((p) => p.id)));
    const groupOf = (p: { lot: string; level: number }) => (db.prepare('SELECT group_id FROM qc_lots WHERE lot_no=? AND level=?').get(p.lot, p.level) as { group_id: string | null } | undefined)?.group_id;
    const selectedGroup = groupOf(selected);
    // Lô song song đánh giá riêng với lô chính, dù trùng ngày và mã run.
    const sameContext = (p: typeof selected) => context?.run_context ? members.has(p.pointId)
      : parallelIds.has(selected.pointId) ? parallelIds.has(p.pointId)
      : !parallelIds.has(p.pointId) && (selectedGroup ? groupOf(p) === selectedGroup : p.pointId === selected.pointId);
    const rows = snapshot.points.filter((p) => !p.voided && sameContext(p)).map((p) => ({ id: p.pointId, level: p.level, lot: p.lot }));
    const evaluated = pointEvaluationsOf(db, point.test_id, rows);
    const actionOf = testRuleActionOf(db, point.test_id, { ...context, date: point.date, runId: point.run_id });
    return { ...snapshot, points: snapshot.points.map((p) => {
      const result = p.voided ? undefined : evaluated.get(p.pointId);
      return result ? { ...p, inScope: true, verdict: result.verdict, rules: [...result.rules], rejectRules: rejectingRules(result.rules, actionOf), mean: result.target_mean, sd: result.target_sd, z: result.z }
        : { ...p, inScope: sameContext(p), verdict: 'none', rules: [], rejectRules: [] };
    }) };
  }

  function getVoidPointAssessment(pointId: string): IpcResult<VoidPointAssessment> {
    if (typeof pointId !== 'string' || !pointId.trim()) return { ok: false, error: { code: 'missing-point', message: 'Thiếu mã điểm QC.' } };
    const point = db.prepare('SELECT id,test_id,date,run_id,voided FROM qc_points WHERE id=?').get(pointId) as { id: string; test_id: string; date: string; run_id: string; voided: number } | undefined;
    if (!point) return { ok: false, error: { code: 'not-found', message: 'Không tìm thấy điểm QC.' } };
    if (point.voided) return { ok: false, error: { code: 'already-voided', message: 'Điểm QC này đã bị huỷ trước đó.' } };
    const snapshot = snapshotBeforeVoid(point);
    const rejected = snapshot.points.filter((p) => !p.voided && p.verdict === 'rej');
    const errorClass = nceErrorClass([{ role: 'trigger', snapshot }]);
    const rejectedRules = [...new Set(rejected.flatMap((p) => [...(p.rejectRules ?? p.rules)]))];
    const rules = errorClass ? rejectedRules.filter((id) => WG_RULE_BY_ID[id]?.err === errorClass) : rejectedRules;
    const invalidated = snapshot.points.filter(p => p.inScope && p.voided && p.voidRequiresRerun);
    const levels = [...new Set([...rejected, ...invalidated].map(p => p.level))].sort((a, b) => a - b);
    return { ok: true, data: { error_class: errorClass, rules, run_rejected: levels.length > 0, rejected_levels: levels } };
  }

  const voidPoint = writeCommand(db, 'voidPoint', 'write', (w, input: { data: VoidPointInput }): IpcResult<{ id: string; nceId: string | null; reusedAction: boolean; closedNce?: boolean; retroChanges: QcRunConclusionChange[] }> => {
    const actor = w.actor;
    const result = validateVoidInput(input.data);
    if (!result.ok) return { ok: false, error: { code: result.code, message: result.message } };
    const { pointId, reason, kind, openNce } = result.data;
    const readVersion = openNce ? dataVersion(db) : null;
    const point = db.prepare('SELECT id, test_id, level, date, run_id, lot, val, qc_mean, qc_sd, voided, run_context, run_level_count FROM qc_points WHERE id=?').get(pointId) as
      { id: string; test_id: string; level: number; date: string; run_id: string; lot: string; val: number; qc_mean: number | null; qc_sd: number | null; voided: number; run_context: string; run_level_count: number } | undefined;
    if (!point) return { ok: false, error: { code: 'not-found', message: 'Không tìm thấy điểm QC.' } };
    if (point.voided) return { ok: false, error: { code: 'already-voided', message: 'Điểm QC này đã bị huỷ trước đó.' } };
    if (isPeriodLocked(point.date)) return { ok: false, error: { code: 'period-locked', message: `Kỳ ${ymOfDate(point.date)} đã bị khoá, không thể huỷ điểm QC.` } };
    const test = db.prepare('SELECT name, decimal_places FROM tests WHERE id=?').get(point.test_id) as { name: string; decimal_places: number } | undefined;
    // Luật/loại sai số của CHÍNH điểm này — đọc TRƯỚC khi đánh dấu huỷ, vì
    // queryPoints() chỉ tính verdict cho điểm CHƯA huỷ (voided=0).
    const activeBefore = activeEvaluation(point.test_id);
    const currentView = pointViewsOf(activeBefore, point.level).find(p => p.id === pointId);
    const parallelView = listParallelColumns(point.test_id).flatMap((column) => column.points).find((p) => p.id === pointId);
    let view: { verdict: 'ok' | 'warn' | 'rej'; rules: string[]; runRejectedBy?: number[] } | undefined = currentView || parallelView;
    {
      // N31/R05: điểm lô cũ lấy kết luận THEO LẦN CHẠY của đúng chuỗi lô lịch
      // sử (cùng nguồn với tab lô cũ, báo cáo và biên bản tháng), để thấy cả
      // luật liên mức như R4s. Đánh giá riêng một mức bỏ sót các luật đó nên
      // lách được cổng lý do và mất bằng chứng lần chạy bị loại. Cũng kiểm
      // mức còn gán hiện hành nếu mức khác của lần chạy đã đổi lô.
      const archived = historicalPointEvaluations(db, point.test_id, [point]).get(pointId);
      if (archived && archived.verdict !== 'none') view = { verdict: archived.verdict, rules: [...archived.rules], runRejectedBy: archived.runRejectedBy ?? [] };
    }
    if (!view) {
      // Không thuộc chuỗi lô lịch sử nào (hồ sơ chuyển lô vừa kết thúc): đánh
      // giá riêng đúng lô bằng snapshot đã chốt trên điểm.
      const history = pointsForLot(point.test_id, point.level, point.lot);
      const rules = activeEvaluation(point.test_id).rulesAt({ ...point, runId: point.run_id });
      const result = westgardByPoint(history, point.qc_mean, point.qc_sd, rules.within, rules.actionOf);
      const index = history.findIndex((item) => item.id === pointId);
      if (index >= 0) view = { verdict: result.F[index]?.level || 'ok', rules: result.F[index]?.rules || [] };
    }
    // N4: điểm thuộc lần chạy bị loại (chính nó Loại bỏ, hoặc mức khác của lần
    // chạy vi phạm) cần lý do với MỌI loại huỷ, và điểm đã huỷ giữ lại bằng
    // chứng đó — huỷ rồi nhập lại không còn xoá được dấu vết lần chạy bị loại.
    const rejectedLevels = view?.runRejectedBy ?? [];
    const runRejected = view?.verdict === 'rej' || rejectedLevels.length > 0;
    if (runRejected) {
      const reasonError = rejectedRunVoidReasonError(reason);
      if (reasonError) return { ok: false, error: reasonError };
    }
    // Điểm là bằng chứng chạy lại QC của hồ sơ NCE đã cho hoạt động trở lại nhưng chưa đóng:
    // huỷ làm bằng chứng mất hiệu lực, hồ sơ chỉ nộp/duyệt được sau khi nhập
    // lại điểm của đúng lần chạy đó. Bắt ghi lý do như lần chạy bị loại.
    const rerunOf = db.prepare(`SELECT n.nce_id FROM nce_runs r JOIN nce_records n ON n.id=r.nce_record_id
      WHERE r.role='rerun' AND r.test_id=? AND r.date=? AND r.run_id=? AND n.status IN ('released','pending_approval') LIMIT 1`)
      .get(point.test_id, point.date, point.run_id) as { nce_id: string } | undefined;
    if (rerunOf && reason.trim().length < REJECTED_RUN_VOID_REASON_MIN) {
      return { ok: false, error: { code: 'reason-required-rerun-evidence', message: `Điểm này thuộc lần chạy QC xác minh của hồ sơ ${rerunOf.nce_id}. Cần ghi lý do huỷ tối thiểu ${REJECTED_RUN_VOID_REASON_MIN} ký tự. Khi bằng chứng đã ký thay đổi, phải kiểm tra đủ mức bắt buộc và xác nhận lại trước khi nộp hoặc duyệt.` } };
    }
    const rejectionJson = runRejected ? JSON.stringify({ rules: view?.rules ?? [], rejectedLevels }) : '';
    const kindLabel = kind === 'analytical' ? 'Kết quả QC thực tế không hợp lệ' : kind === 'data-entry' ? 'Nhập sai dữ liệu' : '';
    const composedReason = kindLabel ? (reason ? `${kindLabel} — ${reason}` : kindLabel) : reason;
    // Hồ sơ NCE theo LẦN CHẠY (D-01): dùng lại hồ sơ đang xử lý của chính lần
    // chạy này; không có thì chụp lần chạy TRƯỚC khi đánh dấu huỷ để làm lần
    // khởi đầu. Điểm ngoài tập đang vận hành (lô song song/lịch sử) lấy kết
    // luận đã tính ở trên.
    const existingNce = openNce ? openRecordOfRun(db, point) : undefined;
    // Mức nhập sau khi lập hồ sơ: ghi thêm vào lần khởi đầu trước khi huỷ,
    // nếu không thì kết luận của điểm mất khỏi hồ sơ cùng với điểm.
    const additions = existingNce?.role === 'trigger' && existingNce.evaluated && !existingNce.evaluated.has(pointId)
      ? nceRejectedRunMembers(snapshotBeforeVoid(point)).map(({ point: p }) => p).filter(p => !existingNce.evaluated?.has(p.pointId)) : [];
    if (existingNce && additions.length && existingNce.status === 'pending_approval') return { ok: false, error: { code: 'attach-prior-failure',
      message: `Lần QC thuộc hồ sơ ${existingNce.nce_id} đang chờ duyệt. Trả hồ sơ về xử lý trước khi bổ sung bằng chứng.` } };
    // Huỷ do sự cố phân tích cũng phải giữ lần hỏng lặp trong cùng hồ sơ.
    const candidate = openNce && runRejected && !existingNce
      ? activeNceContaining(db, point.test_id, { date: point.date, runId: point.run_id }) : undefined;
    // Cùng ngày và mã nhưng hồ sơ đã lưu bằng chứng thuộc luồng lô khác.
    const prior = candidate && !db.prepare('SELECT 1 FROM nce_runs WHERE nce_record_id=? AND test_id=? AND date=? AND run_id=?')
      .get(candidate.id, point.test_id, point.date, point.run_id) ? candidate : undefined;
    if (prior?.status === 'pending_approval') return { ok: false, error: { code: 'attach-prior-failure',
      message: `Lần QC thuộc hồ sơ ${prior.nce_id} đang chờ duyệt. Trả hồ sơ về xử lý trước khi bổ sung bằng chứng.` } };
    let snapshot: NceRunSnapshot | null = null;
    if (openNce && !existingNce) {
      const taken = snapshotBeforeVoid(point);
      snapshot = { ...taken, points: taken.points.map((p) => p.pointId === pointId && p.verdict === 'none' && view
        ? { ...p, verdict: view.verdict, rules: Array.from(new Set(view.rules)), rejectRules: rejectingRules(view.rules, testRuleActionOf(db, point.test_id, { ...point, runId: point.run_id })) } : p) };
    }
    // Lần chạy đã xử lý xong trong hồ sơ đóng, kể cả điểm này, thì giữ liên kết
    // với hồ sơ đó. Còn điểm bị loại chưa có trong ảnh chụp thì vẫn phải mở hồ sơ.
    const failed = snapshot && !prior ? nceRejectedRunMembers(snapshot).map(({ point: p }) => p.pointId) : [];
    const owner = failed.includes(pointId) ? recordOfRun(db, point.test_id, point.date, point.run_id, failed, true) : undefined;
    const closedNce = owner?.status === 'closed' ? owner : undefined;
    let mutation: { nceId: string | null; reusedAction: boolean; closedNce?: boolean; retroChanges: QcRunConclusionChange[] };
    try {
      mutation = w.commit((tx) => {
        if (readVersion !== null) checkEditVersion(String(readVersion), String(dataVersion(db)));
        const readChanges = watchRunChanges(db, point.test_id, point.date, point.run_id);
        db.prepare('UPDATE qc_points SET voided=1, void_reason=?, void_kind=?, void_requires_rerun=?, voided_at=?, voided_by=?, void_rejection_json=? WHERE id=?')
          .run(composedReason, kind, openNce ? 1 : 0, nowIso(), actor.username, rejectionJson, pointId);
        // N26/N28: điểm bị huỷ có thể là "bằng chứng" của luật nhiều lần chạy ở
        // lần chạy SAU (hoặc huỷ nó nối ra chuỗi 4-1s/10x mới). Đổi trạng thái
        // loại bỏ của lần chạy khác cần lý do như N4 và giữ lại bằng chứng; chạm
        // kỳ đã khoá thì chặn.
        const retroChanges = readChanges();
        const gate = retroChangeError(retroChanges, isPeriodLocked, reason, 'Huỷ điểm này', 'reason-required-retro');
        if (gate) throw new EntryWriteBlocked(gate);
        const affectedRuns = retroChanges.filter(flipsRejection);
        if (affectedRuns.length) {
          // Biên bản tháng đếm điểm huỷ mang bằng chứng loại bỏ qua cột này.
          db.prepare('UPDATE qc_points SET void_rejection_json=? WHERE id=?')
            .run(JSON.stringify({ rules: view?.rules ?? [], rejectedLevels, affectedRuns }), pointId);
        }
        const rejectionNote = runRejected
          ? ` · Thuộc lần chạy ${point.run_id || '(không mã)'} bị loại${view?.rules.length ? ` (luật ${view.rules.join(', ')})` : ''}${rejectedLevels.length ? `, mức vi phạm: ${rejectedLevels.join(', ')}` : ''}`
          : '';
        const retroNote = retroChanges.length ? ` · Đổi kết luận lần chạy khác: ${describeRunChanges(retroChanges)}` : '';
        tx.audit('Huỷ điểm QC', `Điểm QC mức ${point.level}, ngày ${point.date}, giá trị ${point.val} · Lô ${point.lot || '—'} · Lần chạy ${point.run_id || '—'} · Mã điểm ${point.id} · Lý do: ${composedReason}${rejectionNote}${retroNote}`, test ? test.name : '');
        let nceId: string | null = null, reusedAction = false, createdAction = false;
        if (openNce && existingNce) {
          nceId = existingNce.nce_id; reusedAction = true;
          if (additions.length) {
            const now = nowIso();
            if (!updateNceRecord(db, existingNce.id, existingNce.row_version, now)) throw new EntryWriteBlocked({ code: 'stale', message: 'Hồ sơ NCE đã thay đổi. Kiểm tra lại trước khi huỷ điểm.' });
            extendNceTrigger(db, existingNce.id, existingNce.snapshot, additions, actor, now);
            tx.audit('Bổ sung mức vào lần khởi đầu NCE', `${nceId} · lần QC ${point.run_id} ngày ${point.date} · ${additions.map(p => `M${p.level} lô ${p.lot}`).join(', ')}`, test ? test.name : '');
          }
        }
        else if (prior && snapshot) {
          const now = nowIso();
          if (!updateNceRecord(db, prior.id, prior.row_version, now)) throw new EntryWriteBlocked({ code: 'stale', message: 'Hồ sơ NCE đã thay đổi. Kiểm tra lại trước khi huỷ điểm.' });
          insertNceRun(db, prior.id, 'repeat_reject', { ...snapshot, lateEvidence: true }, actor, now);
          nceId = prior.nce_id;
          reusedAction = true;
          tx.audit('Gắn lần chạy vào NCE', `Gắn lần QC ${point.run_id} ngày ${point.date} trước khi huỷ điểm vào ${nceId}`, test ? test.name : '');
        }
        else if (closedNce) {
          tx.audit('Liên kết điểm QC đã huỷ', `${closedNce.nce_id} · lần QC ${point.run_id} ngày ${point.date} · hồ sơ đã đóng`, test ? test.name : '');
          nceId = closedNce.nce_id; reusedAction = true;
        }
        else if (openNce && snapshot) {
          const id = uid(), now = nowIso(), today = isoLocalDate();
          nceId = nextNceId(db, today);
          // "Mô tả sự kiện" ghi điều đã xảy ra, "Xử lý tức thời" ghi việc đã
          // làm — hai trường không lặp cùng một câu (đánh giá giao diện 10/11/2026).
          const valueText = point.val.toFixed(test?.decimal_places ?? 2);
          const runText = `lần chạy ${point.run_id || '(không mã)'} ngày ${viDate(point.date)}`;
          const ruleText = runRejected
            ? `; lần chạy bị loại${view?.rules.length ? ` theo luật ${view.rules.join(', ')}` : ''}${rejectedLevels.length ? `, mức vi phạm: ${rejectedLevels.join(', ')}` : ''}`
            : '';
          const description = `QC mức ${point.level}, ${runText} cho giá trị ${valueText}${ruleText}. Lý do huỷ: ${composedReason.replace(/[.\s]+$/, '')}.`;
          const correction = `Đã huỷ điểm QC mức ${point.level} (giá trị ${valueText}) khỏi thống kê và đánh dấu ${runText} phải chạy lại QC.`;
          // Người huỷ là người phụ trách mặc định, có hạn theo cấu hình — hồ sơ
          // tự mở không còn lọt khỏi cảnh báo quá hạn (sửa R-11). Có giữ kết quả
          // hay không thì chưa biết, phải ghi trước khi cho chạy lại.
          insertNceRecord(db, {
            id, nceId, source: 'iqc', phase: 'exam', testId: point.test_id, detectedAt: today,
            description, correction, holdResults: null,
            ownerUserId: actor.userId, dueDate: defaultNceDueDate(today, '', readNceConfig(db)),
            errorClass: nceErrorClass([{ role: 'trigger', snapshot }]), checklistJson: JSON.stringify(emptyChecklist('iqc')),
          }, actor, now);
          insertNceRun(db, id, 'trigger', snapshot, actor, now);
          tx.audit('Tạo hồ sơ NCE', `Mở hồ sơ ${nceId} từ huỷ điểm QC`, test ? test.name : '');
          createdAction = true;
        }
        tx.changed(createdAction || prior || additions.length ? ['qc_points', 'nce_records'] : ['qc_points'], [point.test_id]);
        return { nceId, reusedAction, ...(closedNce && { closedNce: true }), retroChanges };
      });
    } catch (error) {
      if (error instanceof EntryWriteBlocked) return { ok: false, error: error.error };
      throw error;
    }
    return { ok: true, data: { id: pointId, ...mutation } };
  });

  /** Ghi chú theo ngày (cột "Ghi chú" của bảng nhập QC). Không có bảng riêng;
   * ghi chú nằm ở trường `note` của mọi điểm QC còn hiệu lực trong ngày, nên
   * ngày chưa có điểm nào thì không lưu được (`no-points`). */
  const setDayNote = writeCommand(db, 'setDayNote', 'write', (w, input: { data: { testId: string; date: string; note: string; expectedNote: string; expectedNotes?: string[] } }): IpcResult<{ note: string; updated: number }> => {
    const testId = String(input.data?.testId || '').trim();
    const date = String(input.data?.date || '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return { ok: false, error: { code: 'invalid-date', message: 'Ngày không hợp lệ (định dạng YYYY-MM-DD).' } };
    const test = db.prepare('SELECT name FROM tests WHERE id=?').get(testId) as { name: string } | undefined;
    if (!test) return { ok: false, error: { code: 'not-found', message: 'Không tìm thấy xét nghiệm.' } };
    const note = String(input.data?.note ?? '').trim();
    if (note.length > QC_NOTE_LIMIT) return { ok: false, error: { code: 'note-too-long', message: 'Ghi chú tối đa 1.000 ký tự. Hãy rút gọn nội dung rồi lưu lại.' } };
    const rows = db.prepare('SELECT id, note FROM qc_points WHERE test_id=? AND date=? AND voided=0').all(testId, date) as { id: string; note: string | null }[];
    if (!rows.length) return { ok: false, error: { code: 'no-points', message: 'Ngày này chưa có điểm QC nào để gắn ghi chú.' } };
    // Lưu lại đúng ghi chú đang có (vd chỉ bấm vào ô rồi rời đi) thì không ghi
    // nhật ký, không báo thay đổi.
    if (rows.every((row) => (row.note || '') === note)) return w.noChange({ note, updated: 0 });
    if (isPeriodLocked(date)) return { ok: false, error: { code: 'period-locked', message: `Kỳ ${ymOfDate(date)} đã bị khoá, không thể sửa ghi chú.` } };
    const expected = input.data.expectedNotes ?? [input.data.expectedNote ?? ''];
    const current = new Set(rows.map(row => row.note || ''));
    if (!Array.isArray(expected) || expected.length !== current.size || new Set(expected).size !== current.size || expected.some(value => !current.has(value))) {
      return { ok: false, error: { code: 'stale', message: 'Ghi chú đã thay đổi ở phiên khác. Bản nháp vẫn được giữ trong ô. Sao chép nội dung cần giữ rồi nhấn Esc trong ô để xem lại bản đã lưu.' } };
    }
    w.commit((tx) => {
      const result = db.prepare("UPDATE qc_points SET note=? WHERE test_id=? AND date=? AND voided=0 AND COALESCE(note,'') IN (SELECT value FROM json_each(?))")
        .run(note, testId, date, JSON.stringify(expected));
      // Nếu bất kỳ điểm nào đổi sau khi đọc, hoàn tác cả ngày.
      checkEditVersion(String(rows.length), String(result.changes));
      tx.audit('Ghi chú QC', `Ngày ${date}${note ? ' · ' + note : ' · xoá ghi chú'}`, test.name);
      tx.changed(['qc_points'], [testId]);
    });
    return { ok: true, data: { note, updated: rows.length } };
  });

  return { queryPoints, getEntryWindow, getMachineQcDay, listHistoryPoints, listVoidedPoints, getVoidPointAssessment, listParallelColumns, listPreviousLotSeries, rangeCandidate, applyLabRange, revertManufacturerRange, addPoint, voidPoint, setDayNote };
}

export type EntryHandlers = ReturnType<typeof createEntryHandlers>;

