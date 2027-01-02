// Quản lý khoá kỳ và truy vấn điểm QC theo nhóm lô, khoảng ngày.
// Renderer dùng chung dữ liệu báo cáo ngày để dựng bảng Excel và mẫu in PDF.
import type { Db } from '../db/sqlite-like';
import { cleanId, uid } from '../domain/text-utils';
import { isValidYm, validateLockPeriod, validateUnlockPeriod, type LockPeriodInput, type UnlockPeriodInput } from '../domain/period-lock-validation';
import { isPeriodLocked as isLocked } from '../db/period-locks';
import { nceQueueRows } from '../db/nce-evaluation';
import { sha256Hex } from '../domain/sha256';
import { periodOpenItems, periodOpenItemsText, type PeriodReviewState } from '../domain/period-review';
import { compareQcPointOrder } from '../domain/sort-order';
import {
  REVIEW_CONCLUSIONS, REVIEW_CONCLUSION_LABELS, isReviewNceOpen, reviewDataFingerprint, reviewPointTotals,
  reviewSnapshotKey, summarizeReviewGroup, validateReviewSignature, type ReviewPoint, type ReviewPointStatus,
} from '../domain/monthly-review';
import { isoLocalDate, validLocalDate } from '../domain/local-date';
import { pointEvaluationsOf } from './point-evaluations';
import { filterIqcLots, iqcLotScopes, iqcRunMatcher } from './iqc-report-lots';
import { REPORT_FORM_KINDS, REPORT_FORM_LABELS, validateReportTemplate, type ReportTemplateInput } from '../domain/report-template-validation';
import { readReportTemplateSettings, REPORT_TEMPLATE_META_KEY } from '../db/report-templates';
import { type IpcResult, nowIso, requireQcConfig } from './shared';
import { writeCommand } from './write-command';
import { latestRead } from './latest-read';
// Kiểu hàng báo cáo lấy từ HỢP ĐỒNG dùng chung thay vì khai lại ở đây — bản
// trước có hai khai báo song song cùng tên và bản ở đây thiếu cột `lot`.
import type { PeriodLockRow, QcApi, ReportNceRow, QcMonthlyReview, QcMonthlyReviewData, QcMonthlyReviewNce, QcMonthlyReviewPrintIdentity, QcMonthlyReviewRow, QcMonthlyReviewSignature, QcMonthlyReviewSignedCopy, ReportPointRow, ReportTemplateSettings } from '../../shared/qc-api';

export type { PeriodLockRow, ReportPointRow, ReportTemplateSettings };


const REVIEW_PRINT_SNAPSHOT_VERSION = 1;
const recordOf = (value: unknown) => value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;
const isCount = (value: unknown) => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;

function isMonthlyReviewRow(value: unknown): value is QcMonthlyReviewRow {
  const row = recordOf(value);
  if (!row || typeof row.decimal_places !== 'number' || !isCount(row.decimal_places) || row.decimal_places > 99
    || !isCount(row.level) || typeof row.target_changed !== 'boolean') return false;
  return ['test_id', 'test_name', 'instrument_name', 'unit', 'lot'].every((key) => typeof row[key] === 'string')
    && ['n', 'accepted', 'rejected', 'unevaluated', 'voided', 'voided_rejected'].every((key) => isCount(row[key]))
    && ['mean', 'sd', 'cv', 'target_mean', 'target_sd', 'target_cv', 'shift_sd', 'bias_pct']
      .every((key) => row[key] === null || Number.isFinite(row[key]));
}

function isMonthlyReviewNce(value: unknown): value is QcMonthlyReviewNce {
  const row = recordOf(value);
  return !!row && (row.instrument_name === undefined || typeof row.instrument_name === 'string')
    && ['nce_id', 'test_name', 'status', 'error_class', 'detected_at'].every((key) => typeof row[key] === 'string');
}

function isMachineSummaries(value: unknown): value is NonNullable<QcMonthlyReviewData['machine_summaries']> {
  return Array.isArray(value) && value.every(item => {
    const row = recordOf(item);
    return row && typeof row.instrument_name === 'string' && isCount(row.rejected_runs) && typeof row.open_items === 'string';
  });
}

function readReviewPrintIdentity(value: unknown): QcMonthlyReviewPrintIdentity | null {
  const snapshot = recordOf(value);
  const identity = recordOf(snapshot?.identity);
  if (snapshot?.version !== REVIEW_PRINT_SNAPSHOT_VERSION || !identity) return null;
  const { labName, labDept, labAddress, logoData } = identity;
  if (typeof labName !== 'string' || typeof labDept !== 'string' || typeof labAddress !== 'string' || typeof logoData !== 'string') return null;
  const form = recordOf(identity.form);
  if (typeof form?.formCode !== 'string' || typeof form.version !== 'string' || typeof form.effectiveDate !== 'string') return null;
  // Mẫu đã ký giữ nguyên chuỗi được chụp, kể cả khi quy tắc nhập mẫu đổi.
  return { labName, labDept, labAddress, logoData, form: { formCode: form.formCode, version: form.version, effectiveDate: form.effectiveDate } };
}

function readSignedReviewSummary(summaryJson: string, ym: string): Omit<QcMonthlyReviewSignedCopy, 'signature'> | null {
  let summary: Record<string, unknown> | null;
  try { summary = recordOf(JSON.parse(summaryJson)); } catch { return null; }
  if (!summary || summary.ym !== ym) return null;
  const { rows, nce, open_items } = summary;
  const totals = recordOf(summary.totals);
  if (!Array.isArray(rows) || !rows.every(isMonthlyReviewRow) || !Array.isArray(nce) || !nce.every(isMonthlyReviewNce)
    || typeof open_items !== 'string' || !totals
    || !['points', 'accepted', 'rejected', 'rejected_runs', 'voided', 'voided_rejected', 'nce', 'nce_open'].every((key) => isCount(totals[key]))) return null;

  // Bản ký cũ chưa lưu nhận diện. Có trường nhưng không đọc được là ảnh
  // chụp hỏng, không lấy hồ sơ hay mẫu hiện hành để thay thế.
  const hasPrintSnapshot = Object.hasOwn(summary, 'print_snapshot');
  const identity = hasPrintSnapshot ? readReviewPrintIdentity(summary.print_snapshot) : null;
  if (hasPrintSnapshot && !identity) return null;
  const { pending_runs } = summary;
  if (pending_runs !== undefined && (!Array.isArray(pending_runs) || !pending_runs.every(item => {
    const run = recordOf(item);
    return run && ['test_id', 'test_name', 'instrument_id', 'instrument_name', 'date', 'run_id'].every(key => typeof run[key] === 'string');
  }))) return null;
  const data = { ym, rows, nce, ...(pending_runs ? { pending_runs } : {}), totals: totals as QcMonthlyReviewData['totals'], open_items };
  const { machine_summaries } = summary;
  if (machine_summaries === undefined) return { data, identity };
  return isMachineSummaries(machine_summaries) ? { data: { ...data, machine_summaries }, identity } : null;
}

function storedInstrumentScope(json: string) {
  if (!json) return null;
  try {
    const value = JSON.parse(json) as import('../../shared/qc-api').NceInstrumentScope;
    return Array.isArray(value?.tests) && value.tests.every(test => typeof test?.id === 'string') ? value : null;
  } catch { return null; }
}

export function createReportHandlers(db: Db) {
  function getReportTemplateSettings(): ReportTemplateSettings {
    return readReportTemplateSettings(db);
  }

  const saveReportTemplateSettings = writeCommand(db, 'saveReportTemplateSettings', 'admin', (w, input: { data: ReportTemplateInput }): IpcResult<ReportTemplateSettings> => {
    const result = validateReportTemplate(input.data);
    if (!result.ok) return { ok: false, error: { code: result.code, message: result.message } };
    const { kind, form } = result.data;
    const current = getReportTemplateSettings();
    const normalizeCode = (code: string) => code.trim().normalize('NFC').toUpperCase();
    const duplicate = REPORT_FORM_KINDS.find(key => key !== kind && normalizeCode(current[key].formCode) === normalizeCode(form.formCode));
    if (duplicate) {
      return { ok: false, error: { code: 'duplicate-form-code', message: `Mã này đang được dùng cho biểu mẫu “${REPORT_FORM_LABELS[duplicate]}”.` } };
    }
    const before = current[kind];
    if (before.formCode === form.formCode && before.version === form.version && before.effectiveDate === form.effectiveDate) return w.noChange(current);
    const next = { ...current, [kind]: form };
    try {
      w.commit((tx) => {
        db.prepare('INSERT INTO app_meta(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value')
          .run(REPORT_TEMPLATE_META_KEY, JSON.stringify(next));
        const effective = form.effectiveDate ? ` · hiệu lực ${form.effectiveDate}` : '';
        tx.audit(`Sửa biểu mẫu ${REPORT_FORM_LABELS[kind]}`, `Mã ${form.formCode} · phiên bản ${form.version}${effective}`, form.formCode);
        tx.changed(['report_templates']);
      });
    } catch (error) {
      return { ok: false, error: { code: 'save-report-template-failed', message: error instanceof Error ? error.message : 'Không lưu được biểu mẫu báo cáo.' } };
    }
    return { ok: true, data: next };
  });

  function listPeriodLocks(): PeriodLockRow[] {
    return db.prepare('SELECT * FROM period_locks ORDER BY ym DESC').all() as unknown as PeriodLockRow[];
  }

  const isPeriodLocked = (ym: string): boolean => isLocked(db, ym);

  /** Lần ký cuối của tháng còn khớp số liệu `current` không (R04 rà soát
   * 10/11/2026): chữ ký xác nhận đúng số liệu lúc ký, đã lưu trong
   * `summary_json`. Số liệu đổi sau đó thì chữ ký không còn dùng để khoá kỳ. */
  function reviewState(ym: string, current: { rows: readonly QcMonthlyReviewRow[]; totals: { rejected_runs: number } }): PeriodReviewState {
    const latest = db.prepare('SELECT id FROM qc_month_reviews WHERE ym=? ORDER BY reviewed_at DESC, rowid DESC LIMIT 1').get(ym) as { id: string } | undefined;
    if (!latest) return 'missing';
    const copy = getQcMonthlyReviewSignedCopy(ym, latest.id);
    return copy.ok && reviewDataFingerprint(copy.data.data) === reviewDataFingerprint(current) ? 'current' : 'stale';
  }

  /** Chỉ dùng ngày phát hiện khi không có lần chạy gốc hoặc lần bị loại tiếp theo. */
  function inReportRange(row: { run_dates: string | null; detected_at: string }, from: string, to: string) {
    const dates = row.run_dates?.split(',') ?? [row.detected_at];
    return dates.some(date => (!from || date >= from) && (!to || date <= to));
  }

  /** Số liệu biên bản xem xét QC của tháng `ym` (GV4 mục 2). */
  function monthlyReviewData(ym: string) {
    const from = ym + '-01';
    const last = new Date(from + 'T00:00:00Z');
    last.setUTCMonth(last.getUTCMonth() + 1, 0);
    const to = last.toISOString().slice(0, 10);
    const tests = new Map((db.prepare(`SELECT t.id, t.rowid AS creation_order, COALESCE(t.instrument_id,'') AS instrument_id, COALESCE(i.serial,'') AS instrument_serial, COALESCE(NULLIF(t.display_name,''), t.name) AS name, t.unit, t.decimal_places, COALESCE(i.name,'') AS instrument_name
      FROM tests t LEFT JOIN instruments i ON i.id=t.instrument_id`).all() as { id: string; creation_order: number; instrument_id: string; instrument_serial: string; name: string; unit: string; decimal_places: number; instrument_name: string }[]).map((t) => [t.id, t]));
    const points = db.prepare(`SELECT id, test_id, level, date, run_id, run_context, lot, val, value_decimals, qc_mean, qc_sd FROM qc_points
      WHERE voided=0 AND date>=? AND date<=?`).all(from, to) as
      { id: string; test_id: string; level: number; date: string; run_id: string; run_context: string; value_decimals: number; lot: string; val: number; qc_mean: number | null; qc_sd: number | null }[];
    points.sort(compareQcPointOrder);
    const groups = new Map<string, { testId: string; level: number; lot: string; points: ReviewPoint[]; precision?: number; voided: number; voidedRejected: number }>();
    const groupOf = (testId: string, level: number, lot: string) => {
      const key = `${testId}\u0000${level}\u0000${lot}`;
      let group = groups.get(key);
      if (!group) { group = { testId, level, lot, points: [], voided: 0, voidedRejected: 0 }; groups.set(key, group); }
      return group;
    };
    // Các máy cùng tên vẫn cần phân biệt được trên bản in và danh sách việc tồn.
    const instrumentNames = new Map<string, Set<string>>();
    const serialOwners = new Map<string, string | null>();
    for (const { instrument_name, instrument_id, instrument_serial } of tests.values()) {
      const owner = serialOwners.get(instrument_serial);
      serialOwners.set(instrument_serial, owner === undefined || owner === instrument_id ? instrument_id : null);
      const ids = instrumentNames.get(instrument_name) ?? new Set<string>();
      ids.add(instrument_id);
      instrumentNames.set(instrument_name, ids);
    }
    const machineOf = (testId: string) => {
      const test = tests.get(testId);
      if (!test) return '';
      const { instrument_name: name, instrument_id: id, instrument_serial: serial } = test;
      if ((instrumentNames.get(name)?.size ?? 0) < 2) return name;
      return `${name} (${serial && serialOwners.get(serial) === id ? serial : id})`;
    };
    const machineIdOf = (testId: string) => tests.get(testId)?.instrument_id ?? '';
    const serialOf = (testId: string) => tests.get(testId)?.instrument_serial ?? '';
    const rejectedByMachine = new Map<string, number>();
    const rowsByTest = new Map<string, typeof points>();
    for (const point of points) {
      const list = rowsByTest.get(point.test_id);
      if (list) list.push(point); else rowsByTest.set(point.test_id, [point]);
    }
    for (const [testId, testPoints] of rowsByTest) {
      const evaluations = pointEvaluationsOf(db, testId, testPoints);
      // Các mức bị loại cùng lần chạy của một xét nghiệm chỉ tính một lần.
      const rejectedRuns = new Set<string>();
      for (const point of testPoints) {
        const evaluation = evaluations.get(point.id);
        const status: ReviewPointStatus = !evaluation || evaluation.verdict === 'none' ? 'unevaluated' : evaluation.accepted ? 'accepted' : 'rejected';
        if (status === 'rejected') rejectedRuns.add(JSON.stringify([point.date, point.run_id, point.run_context]));
        const group = groupOf(testId, point.level, point.lot);
        group.precision = Math.max(group.precision ?? 0, Math.min(6, point.value_decimals));
        group.points.push({ date: point.date, val: point.val, qcMean: point.qc_mean, qcSd: point.qc_sd, status });
      }
      const machine = machineIdOf(testId);
      rejectedByMachine.set(machine, (rejectedByMachine.get(machine) ?? 0) + rejectedRuns.size);
    }
    const voided = db.prepare(`SELECT test_id, level, lot, COUNT(*) AS n, SUM(CASE WHEN void_rejection_json<>'' THEN 1 ELSE 0 END) AS rejected
      FROM qc_points WHERE voided=1 AND date>=? AND date<=? GROUP BY test_id, level, lot`).all(from, to) as { test_id: string; level: number; lot: string; n: number; rejected: number }[];
    for (const row of voided) {
      const group = groupOf(row.test_id, row.level, row.lot);
      group.voided = Number(row.n); group.voidedRejected = Number(row.rejected) || 0;
    }
    const rows: QcMonthlyReviewRow[] = [...groups.values()].map((group) => {
      const test = tests.get(group.testId);
      const stats = summarizeReviewGroup(group.points);
      return {
        instrument_id: machineIdOf(group.testId), instrument_serial: test?.instrument_serial ?? '',
        test_id: group.testId, test_name: test?.name || group.testId, instrument_name: machineOf(group.testId), unit: test?.unit || '',
        decimal_places: group.precision ?? Number(test?.decimal_places ?? 2), level: group.level, lot: group.lot,
        n: stats.n, accepted: stats.accepted, rejected: stats.rejected, unevaluated: stats.unevaluated,
        mean: stats.mean, sd: stats.sd, cv: stats.cv, target_mean: stats.targetMean, target_sd: stats.targetSd, target_cv: stats.targetCv,
        target_changed: stats.targetChanged, shift_sd: stats.shiftSd, bias_pct: stats.biasPct,
        voided: group.voided, voided_rejected: group.voidedRejected,
      };
    });
    // Cùng thứ tự tạo với danh mục xét nghiệm, không đổi vị trí khi đổi tên
    // hoặc nhập lại QC; vẫn giữ liền nhóm máy, mức và lô để gộp ô khi hiển thị.
    rows.sort((a, b) => a.instrument_name.localeCompare(b.instrument_name, 'vi')
      || (tests.get(a.test_id)?.creation_order ?? Number.MAX_SAFE_INTEGER) - (tests.get(b.test_id)?.creation_order ?? Number.MAX_SAFE_INTEGER)
      || a.test_id.localeCompare(b.test_id) || a.level - b.level || a.lot.localeCompare(b.lot));
    const records = db.prepare(`SELECT n.nce_id, n.test_id, n.instrument_scope_json, n.status, n.error_class, n.detected_at, COALESCE(NULLIF(t.display_name,''), t.name, '') AS test_name,
        GROUP_CONCAT(r.date) AS run_dates
      FROM nce_records n LEFT JOIN tests t ON t.id=n.test_id LEFT JOIN nce_runs r ON r.nce_record_id=n.id AND r.role<>'rerun'
      GROUP BY n.id ORDER BY n.detected_at, n.nce_id`).all() as (QcMonthlyReviewNce & { test_id: string; instrument_scope_json: string; run_dates: string | null })[];
    const nce = records.filter(row => inReportRange(row, from, to))
      .map(({ run_dates: _runDates, test_id, instrument_scope_json, ...row }) => {
        const scope = storedInstrumentScope(instrument_scope_json);
        const machine = scope?.instrument_id || machineIdOf(test_id);
        const unchanged = machine === machineIdOf(test_id);
        return { ...row, test_name: scope?.tests.map(t => t.name).join(', ') || row.test_name,
          instrument_id: machine, instrument_serial: unchanged ? serialOf(test_id) : '',
          instrument_name: unchanged ? machineOf(test_id) : scope?.instrument_name ?? '' };
      });
    const open = periodOpenItems(ym, nceQueueRows(db), records
      .filter(isReviewNceOpen)
      .map(row => ({ nceId: row.nce_id, detectedAt: row.detected_at, runDates: row.run_dates?.split(',') ?? [] })));
    const testName = (id: string) => tests.get(id)?.name || id;
    const name = (id: string) => [machineOf(id), testName(id)].filter(Boolean).join(' · ');
    const nceMachine = new Map(nce.map(row => [row.nce_id, row.instrument_id]));
    const machines = new Map<string, string>();
    for (const row of rows) machines.set(machineIdOf(row.test_id), row.test_id);
    for (const run of open.unreviewedRuns) machines.set(machineIdOf(run.testId), run.testId);
    const machineEvidence = new Map(nce.map(row => [row.instrument_id, row]));
    for (const row of nce) if (!machines.has(row.instrument_id)) machines.set(row.instrument_id, '');
    const machine_summaries = [...machines].map(([instrument_id, testId]) => ({
      instrument_name: testId ? machineOf(testId) : machineEvidence.get(instrument_id)?.instrument_name ?? '', instrument_id,
      instrument_serial: testId ? serialOf(testId) : machineEvidence.get(instrument_id)?.instrument_serial ?? '',
      rejected_runs: rejectedByMachine.get(instrument_id) ?? 0,
      open_items: periodOpenItemsText({
        ...open,
        unreviewedRuns: open.unreviewedRuns.filter(run => machineIdOf(run.testId) === instrument_id),
        openNceIds: open.openNceIds.filter(id => nceMachine.get(id) === instrument_id),
      }, name),
    }));
    const data: QcMonthlyReviewData = {
      ym, rows, nce, machine_summaries,
      pending_runs: open.unreviewedRuns.map(({ testId, date, runId }) => ({
        test_id: testId, test_name: testName(testId), instrument_id: machineIdOf(testId), instrument_name: machineOf(testId), date, run_id: runId,
      })),
      totals: {
        ...reviewPointTotals(rows),
        rejected_runs: machine_summaries.reduce((sum, row) => sum + row.rejected_runs, 0),
        nce: nce.length, nce_open: open.openNceIds.length,
      },
      open_items: periodOpenItemsText(open, name),
    };
    return { data, open, name, tests };
  }

  const signaturesOf = (ym: string) => db.prepare(`SELECT id, ym, conclusion, note, reviewer_name, reviewer_username, reviewed_at
    FROM qc_month_reviews WHERE ym=? ORDER BY reviewed_at, rowid`).all(ym) as unknown as QcMonthlyReviewSignature[];

  // Chỉ dùng khi xem. Ký và khoá kỳ luôn tính trực tiếp trong giao dịch.
  const reviewRead = latestRead<QcMonthlyReview>(db);
  function getQcMonthlyReview(rawYm: unknown): QcMonthlyReview {
    if (!isValidYm(rawYm)) throw new Error('Kỳ biên bản không hợp lệ.');
    const ym = rawYm;
    return structuredClone(reviewRead(ym, () => {
      const { data, open, name } = monthlyReviewData(ym);
      const unreviewed_runs = periodOpenItemsText({ ...open, openNceIds: [] }, name);
      return { ...data, unreviewed_runs, signatures: signaturesOf(ym), signature_stale: reviewState(ym, data) === 'stale' };
    }));
  }

  function getQcMonthlyReviewSignedCopy(ym: unknown, signatureId: unknown): IpcResult<QcMonthlyReviewSignedCopy> {
    if (!isValidYm(ym)) {
      return { ok: false, error: { code: 'invalid-period', message: 'Kỳ biên bản phải là một tháng hợp lệ theo định dạng YYYY-MM.' } };
    }
    if (typeof signatureId !== 'string' || !signatureId || cleanId(signatureId) !== signatureId) {
      return { ok: false, error: { code: 'invalid-signature-id', message: 'Mã lần ký biên bản không hợp lệ.' } };
    }
    const row = db.prepare(`SELECT id, ym, conclusion, note, reviewer_name, reviewer_username, reviewed_at, summary_json
      FROM qc_month_reviews WHERE ym=? AND id=?`).get(ym, signatureId) as (QcMonthlyReviewSignature & { summary_json: string }) | undefined;
    if (!row) return { ok: false, error: { code: 'signed-copy-not-found', message: 'Không tìm thấy lần ký của kỳ biên bản này.' } };
    const { summary_json, ...signature } = row;
    const signed = readSignedReviewSummary(summary_json, ym);
    if (!signed || !REVIEW_CONCLUSIONS.includes(signature.conclusion) || !Number.isFinite(Date.parse(signature.reviewed_at))) {
      return { ok: false, error: { code: 'signed-copy-corrupt', message: 'Bản đã ký bị hỏng hoặc có định dạng chưa được hỗ trợ.' } };
    }
    return { ok: true, data: { ...signed, signature } };
  }

  /** Ký xem xét tháng: người có `qc.config` (ISO 15189:2022 6.2.3, 7.3.7.2).
   * Lưu kèm ảnh chụp số liệu lúc ký; ký lại thì thêm một lần ký mới. */
  const signQcMonthlyReview = writeCommand(db, 'signQcMonthlyReview', requireQcConfig(db), (w, input: Parameters<QcApi['signQcMonthlyReview']>[0]): IpcResult<QcMonthlyReviewSignature> => {
    const result = validateReviewSignature(input.data ?? {}, isoLocalDate());
    if (!result.ok) return { ok: false, error: { code: result.code, message: result.message } };
    const { ym, conclusion, note } = result.data;
    const id = uid();
    const changed = new Error('Biên bản đã thay đổi. Hãy tải lại số liệu và xem xét trước khi ký.');
    try {
      w.commit((tx) => {
        const { data: summary } = monthlyReviewData(ym);
        const expected = input.data.expectedReview;
        if (expected !== reviewSnapshotKey(summary, signaturesOf(ym).at(-1)?.id)) throw changed;
        const at = nowIso();
        const reviewer = (db.prepare('SELECT name FROM users WHERE id=?').get(w.actor.userId) as { name: string } | undefined)?.name || w.actor.name || w.actor.username;
        const lab = db.prepare('SELECT name, dept, address, logo_data FROM lab WHERE id=1').get() as { name: string; dept: string; address: string; logo_data: string } | undefined;
        const identity: QcMonthlyReviewPrintIdentity = {
          labName: lab?.name ?? '', labDept: lab?.dept ?? '', labAddress: lab?.address ?? '', logoData: lab?.logo_data ?? '',
          form: getReportTemplateSettings().review,
        };
        const print_snapshot = { version: REVIEW_PRINT_SNAPSHOT_VERSION, identity };
        // Giữ số liệu ở gốc để kiểm tra chữ ký trước khi khoá kỳ như trước.
        db.prepare(`INSERT INTO qc_month_reviews(id,ym,conclusion,note,reviewer_user_id,reviewer_username,reviewer_name,reviewed_at,summary_json)
          VALUES (?,?,?,?,?,?,?,?,?)`).run(id, ym, conclusion, note, w.actor.userId, w.actor.username, reviewer, at, JSON.stringify({ ...summary, print_snapshot }));
        const t = summary.totals;
        tx.audit('Ký biên bản xem xét QC', `Kỳ ${ym}: ${REVIEW_CONCLUSION_LABELS[conclusion]}${note ? ` — ${note}` : ''} · ${t.points} kết quả, ${t.rejected_runs} lần chạy bị loại, ${t.voided} điểm huỷ, ${t.nce_open}/${t.nce} hồ sơ NCE chưa đóng${summary.open_items ? ` · Còn tồn: ${summary.open_items}` : ''}`, ym);
        tx.changed(['qc_month_reviews']);
      });
    } catch (error) {
      if (error !== changed) throw error;
      return { ok: false, error: { code: 'review-changed', message: changed.message } };
    }
    return { ok: true, data: signaturesOf(ym).find((row) => row.id === id)! };
  });

  const lockPeriod = writeCommand(db, 'lockPeriod', 'admin', (w, input: { data: LockPeriodInput }): IpcResult<PeriodLockRow> => {
    const actor = w.actor;
    const result = validateLockPeriod(input.data, isoLocalDate());
    if (!result.ok) return { ok: false, error: { code: result.code, message: result.message } };
    const { ym, note, acknowledge } = result.data;
    if (isPeriodLocked(ym)) return { ok: false, error: { code: 'already-locked', message: `Kỳ ${ym} đã được khoá trước đó.` } };
    // GV4 mục 3: kỳ còn lần chạy bị loại chưa có hồ sơ NCE, hồ sơ chưa đóng
    // hoặc chưa có biên bản xem xét tháng thì phải xác nhận mới khoá, và danh
    // sách đó vào nhật ký.
    const id = uid();
    const prompt = new Error('Cần kiểm tra lại việc còn tồn');
    let message = '';
    let reviewKey = '';
    try {
      w.commit(tx => {
        const { data, open, name } = monthlyReviewData(ym);
        const state = reviewState(ym, data);
        const items = { ...open, reviewMissing: state === 'missing', reviewStale: state === 'stale' };
        const openText = periodOpenItemsText(items, name, true);
        // Bao gồm cả phần danh sách sau năm dòng đầu và lần ký mới nhất.
        reviewKey = sha256Hex(JSON.stringify([actor.userId, note, items, reviewSnapshotKey(data, signaturesOf(ym).at(-1)?.id)]));
        if ((openText && !acknowledge) || (acknowledge && input.data.reviewKey !== reviewKey)) {
          message = (acknowledge ? 'Dữ liệu đã thay đổi. ' : '') + (openText
            ? 'Kỳ ' + ym + ' còn việc chưa xem xét: ' + openText + '. Vẫn khoá thì danh sách này được ghi vào nhật ký.'
            : 'Hãy kiểm tra lại kỳ trước khi khoá.');
          throw prompt;
        }
        db.prepare('INSERT INTO period_locks(id,ym,locked_at,locked_by,note) VALUES (?,?,?,?,?)').run(id, ym, nowIso(), actor.username, note);
        tx.audit('Khoá kỳ báo cáo', 'Khoá kỳ ' + ym + (note ? ': ' + note : '') + (openText ? ' · Khoá khi còn: ' + openText : ''), ym);
        tx.changed(['period_locks']);
      });
    } catch (error) {
      if (error !== prompt) throw error;
      return { ok: false, error: { code: 'period-open-items', message, reviewKey } };
    }
    return { ok: true, data: db.prepare('SELECT * FROM period_locks WHERE id=?').get(id) as unknown as PeriodLockRow };
  });

  const unlockPeriod = writeCommand(db, 'unlockPeriod', 'admin', (w, input: { data: UnlockPeriodInput }): IpcResult<{ ym: string }> => {
    const result = validateUnlockPeriod(input.data);
    if (!result.ok) return { ok: false, error: { code: result.code, message: result.message } };
    const { ym, note } = result.data;
    if (!isPeriodLocked(ym)) return { ok: false, error: { code: 'not-locked', message: `Kỳ ${ym} chưa bị khoá.` } };
    w.commit((tx) => {
      db.prepare('DELETE FROM period_locks WHERE ym=?').run(ym);
      tx.audit('Mở khoá kỳ báo cáo', `Mở khoá kỳ ${ym}: ${note}`, ym);
      tx.changed(['period_locks']);
    });
    return { ok: true, data: { ym } };
  });

  /** Điểm QC của 1 xét nghiệm (mọi mức, MỌI lô) trong khoảng ngày.
   *
   * Trả cả điểm ĐÃ HUỶ kèm `void_reason` — báo cáo là hồ sơ, dấu vết huỷ phải
   * còn trong đó, không lọc đi.
   *
   * Kết luận lấy từ chuỗi đánh giá đầy đủ dùng chung với tab Lịch sử dữ liệu,
   * rồi mới giới hạn khoảng ngày hiển thị, để không mất luật nhiều lần chạy. */

  function queryReport(input: { testId?: unknown; from?: unknown; to?: unknown }): ReportPointRow[] {
    const testId = String(input.testId || '');
    const from = String(input.from || '');
    const to = String(input.to || '');
    if (!testId) return [];
    // Liệt kê ĐÚNG các cột hợp đồng khai, không `SELECT *`: hàng báo cáo đi
    // thẳng ra tệp xuất nên không được mang theo cột không ai kiểm.
    let sql = `SELECT id,test_id,level,date,run_id,lot,val,note,operator_name,voided,void_reason,qc_mean AS target_mean,qc_sd AS target_sd
      FROM qc_points WHERE test_id=?`;
    const params: (string | number)[] = [testId];
    if (from) { sql += ' AND date>=?'; params.push(from); }
    if (to) { sql += ' AND date<=?'; params.push(to); }
    sql += ' ORDER BY date, level, run_id';
    const rows = db.prepare(sql).all(...params) as unknown as Omit<ReportPointRow, 'z' | 'verdict' | 'rules' | 'accepted' | 'run_rejected_by'>[];
    const evaluation = pointEvaluationsOf(db, testId, rows.filter((point) => !point.voided));
    return rows.map<ReportPointRow>((point) => ({ ...point, z: null, verdict: 'none', rules: [], accepted: false, run_rejected_by: [],
      ...(!point.voided ? evaluation.get(point.id) : undefined) }));
  }

  function listIqcReportLotGroups(testId: string) {
    if (!testId || typeof testId !== 'string') return [];
    const options = iqcLotScopes(db, testId).map(scope => scope.option);
    options.push({ id: 'all', kind: 'all', label: 'Tất cả các lô' });
    return options;
  }

  /** Một lượt IPC cho cả Panel, giữ thứ tự và phạm vi riêng của từng xét nghiệm. */
  function listIqcReportLotGroupsBatch(testIds: string[]) {
    if (!Array.isArray(testIds) || testIds.some(id => typeof id !== 'string' || !id)
      || new Set(testIds).size !== testIds.length) throw new Error('Danh sách xét nghiệm không hợp lệ.');
    return testIds.map(listIqcReportLotGroups);
  }

  /** Lấy điểm và đúng các cột phụ lục trong cùng một lượt đọc. */
  function queryIqcReport(input: Parameters<QcApi['queryIqcReport']>[0]) {
    const { testId, from, to, withNce, lotGroupId = 'all' } = input;
    if (typeof testId !== 'string' || !testId || typeof from !== 'string' || typeof to !== 'string'
      || (from && !validLocalDate(from)) || (to && !validLocalDate(to)) || (from && to && from > to)) {
      throw new Error('Xét nghiệm hoặc khoảng ngày báo cáo không hợp lệ.');
    }
    const rows = queryReport(input).sort(compareQcPointOrder);
    const points = lotGroupId === 'all' ? rows : filterIqcLots(rows, iqcLotScopes(db, testId), lotGroupId);
    const other = (nce: number) => lotGroupId === 'all' ? {} : { other_lots: { points: rows.length - points.length, nce } };
    if (!withNce) return { points, nce: null, ...other(0) };
    const matches = lotGroupId === 'all' ? null : iqcRunMatcher(points, rows);
    const records = db.prepare(`SELECT n.id,n.test_id,n.instrument_scope_json,n.nce_id,n.detected_at,n.source,n.description,n.error_class,n.tier,n.due_date,n.status,
        r.date,r.run_id,${matches ? 'r.snapshot_json' : "'' AS snapshot_json"}
      FROM nce_records n LEFT JOIN nce_runs r ON r.nce_record_id=n.id AND r.role<>'rerun'
      WHERE n.test_id=? OR n.instrument_scope_json<>'' ORDER BY n.detected_at,n.nce_id`).all(testId) as
      (ReportNceRow & { id: string; test_id: string; instrument_scope_json: string; date: string | null; run_id: string; snapshot_json: string })[];
    const nce = new Map<string, ReportNceRow>();
    const inRange = new Set<string>();
    for (const { id, test_id, instrument_scope_json, date, run_id, snapshot_json, ...record } of records) {
      if (test_id !== testId && !storedInstrumentScope(instrument_scope_json)?.tests.some(t => t.id === testId)) continue;
      if (nce.has(id) || !inReportRange({ run_dates: date, detected_at: record.detected_at }, from, to)) continue;
      inRange.add(id);
      if (matches && (!date || !matches({ date, run_id, snapshot_json }))) continue;
      nce.set(id, record);
    }
    return { points, nce: [...nce.values()], ...other(inRange.size - nce.size) };
  }

  return { listIqcReportLotGroups, listIqcReportLotGroupsBatch, queryIqcReport, getReportTemplateSettings, saveReportTemplateSettings, listPeriodLocks, isPeriodLocked, lockPeriod, unlockPeriod, queryReport, getQcMonthlyReview, getQcMonthlyReviewSignedCopy, signQcMonthlyReview };
}

export type ReportHandlers = ReturnType<typeof createReportHandlers>;


