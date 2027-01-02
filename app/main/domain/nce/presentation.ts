// Mô hình hiển thị của trang Khắc phục sự cố (NCE protocol 4). Chỉ dựng dữ
// liệu để vẽ; mọi cổng nghiệp vụ (còn thiếu gì, ai được làm gì) do main tính và
// trả trong `NceDossierView`. Đặt ở `main/domain` (thay vì view-models của
// renderer) vì cần hàm thuần của domain và để test chạy trên bản đã build.
import type { NceDecisionRow, NceDossierView, NceRecordRow, NceRevisionRow, NceRunKeyView, QcPointView } from '../../../shared/qc-api';
import { compareQcRunKey, qcRunKey } from '../sort-order';
import { isoLocalDate } from '../local-date';
import {
  NCE_CONTROL_LABEL, NCE_DECISION_LABEL, NCE_EFFECTIVENESS_RESULT_LABEL, NCE_MEAN_RESET_LABEL,
  NCE_PATIENT_OUTCOME_LABEL, NCE_TECHNICAL_ERROR_LABEL, NCE_TECHNICAL_SIGNAL_LABEL,
} from './labels';
import { runLabel } from './format';
import { noMetrics } from './technical-assessment';

/** Chỉ rút gọn mã tự sinh khớp ngày đang hiển thị. Giữ nguyên mã từ máy và mã nhập tay. */
export function nceRunText({ date, runId }: NceRunKeyView): string {
  if (!runId.startsWith(`${date}-`)) return runId;
  const match = /^(\d+)(-chay-lai)?$/.exec(runId.slice(date.length + 1));
  return match ? match[1] + (match[2] ? ' (chạy lại)' : '') : runId;
}

export function nceRunLabel(run: NceRunKeyView): string {
  return runLabel({ date: run.date, runId: nceRunText(run) });
}

/** Hồ sơ lập khi chưa chọn xét nghiệm được gắn bổ sung một lần. Ngoại kiểm có
 * liên kết và nội kiểm luôn lấy xét nghiệm từ kết quả gốc. */
export function canAssignTests(record: Pick<NceRecordRow, 'source' | 'test_id' | 'eqa_result_id'>): boolean {
  return ['eqa', 'instrument', 'reagent', 'calibration'].includes(record.source) && !record.test_id && !record.eqa_result_id;
}

export type NceListFilter = 'active' | 'mine' | 'approve' | 'overdue' | 'closed' | 'all';

export const NCE_LIST_FILTERS: readonly [NceListFilter, string][] = [
  ['all', 'Tất cả'], ['active', 'Đang xử lý'], ['mine', 'Của tôi'], ['approve', 'Chờ duyệt'], ['overdue', 'Quá hạn'], ['closed', 'Đã đóng'],
];

const ACTIVE: ReadonlySet<NceRecordRow['status']> = new Set(['open', 'released', 'pending_approval']);

/** Lọc danh sách hồ sơ theo lựa chọn của người đang đăng nhập (`userId`). */
export function filterNceRecords(records: readonly NceRecordRow[], filter: NceListFilter, userId: string): NceRecordRow[] {
  switch (filter) {
    case 'active': return records.filter((r) => ACTIVE.has(r.status));
    case 'mine': return records.filter((r) => ACTIVE.has(r.status) && (r.owner_user_id === userId || r.reported_by_user_id === userId || r.open_action_owner_ids?.includes(userId)));
    case 'approve': return records.filter((r) => r.status === 'pending_approval');
    case 'overdue': return records.filter((r) => ACTIVE.has(r.status) && (r.overdue_days > 0 || r.overdue_actions > 0 || (r.overdue_review_days ?? 0) > 0));
    case 'closed': return records.filter((r) => r.status === 'closed' || r.status === 'cancelled');
    default: return [...records];
  }
}

export function nceFilterCounts(records: readonly NceRecordRow[], userId: string): Record<NceListFilter, number> {
  return Object.fromEntries(NCE_LIST_FILTERS.map(([key]) => [key, filterNceRecords(records, key, userId).length])) as Record<NceListFilter, number>;
}

export interface NceRunOption extends NceRunKeyView {
  key: string;
  label: string;
  /** Mức có điểm (chưa huỷ) trong lần chạy. */
  levels: number[];
}

export interface NceRunChoice extends NceRunOption { exclusionReasons: string[] }

/** Lần chạy có thể làm rerun/xác minh: từ ngày phát hiện và sau lần hỏng
 * muộn nhất của hồ sơ, mới nhất lên trước. Main vẫn
 * kiểm đầy đủ khi đánh giá thử và khi cho chạy lại. */
export function nceRerunOptions(points: readonly Pick<QcPointView, 'date' | 'run_id' | 'level' | 'voided'>[], failures: readonly NceRunKeyView[], notBeforeDate: string): NceRunOption[] {
  return nceRerunChoices(points, failures, notBeforeDate).filter((run) => !run.exclusionReasons.length).map(({ exclusionReasons: _reasons, ...option }) => option);
}

/** Giữ cả các lần không được chọn để giải thích bộ lọc, không tự kết luận QC đạt. */
export function nceRerunChoices(points: readonly Pick<QcPointView, 'date' | 'run_id' | 'level' | 'voided'>[], failures: readonly NceRunKeyView[], notBeforeDate: string): NceRunChoice[] {
  const latest = failures.map((run) => qcRunKey(run)).sort(compareQcRunKey).at(-1);
  const byRun = new Map<string, NceRunKeyView & { levels: number[] }>();
  for (const point of points) {
    const run = { date: point.date, runId: point.run_id };
    const key = qcRunKey(run);
    let group = byRun.get(key);
    if (!group) {
      group = { ...run, levels: [] };
      byRun.set(key, group);
    }
    if (!point.voided && !group.levels.includes(point.level)) group.levels.push(point.level);
  }
  const detected = runLabel({ date: notBeforeDate, runId: '' });
  return Array.from(byRun, ([key, run]) => {
    // Mã nhập tay có thể trùng nhãn rút gọn của một lần chạy khác cùng ngày.
    const short = { date: run.date, runId: nceRunText(run) };
    const label = runLabel(byRun.has(qcRunKey(short)) ? run : short);
    const exclusionReasons: string[] = [];
    if (run.date < notBeforeDate) exclusionReasons.push(`Trước ngày phát hiện ${detected}`);
    if (latest && compareQcRunKey(key, latest) <= 0) exclusionReasons.push('Không sau lần chạy bị loại gần nhất đã gắn hồ sơ');
    if (!run.levels.length) exclusionReasons.push('Tất cả điểm của lần chạy đã huỷ');
    return { ...run, key, label, levels: run.levels.sort((a, b) => a - b), exclusionReasons };
  }).sort((a, b) => compareQcRunKey(b.key, a.key));
}

export type NceStepState = 'done' | 'current' | 'todo';
export interface NceStepView { key: string; label: string; state: NceStepState }

const STEP_ORDER = ['open', 'released', 'pending_approval', 'closed'] as const;
const STEP_LABEL: Record<(typeof STEP_ORDER)[number], string> = {
  open: 'Ghi nhận và kiểm soát', released: 'Cho phép hoạt động trở lại', pending_approval: 'Điều tra, CAPA và nộp duyệt', closed: 'Duyệt đóng hồ sơ',
};

/** Thanh bước theo trạng thái. Bước "hiện tại" là việc phải làm tiếp; hồ sơ đã
 * huỷ không có bước hiện tại. */
export function nceSteps(status: NceRecordRow['status']): NceStepView[] {
  // Trạng thái → chỉ số bước đang phải làm: đang xử lý thì làm bước cho chạy
  // lại; đã cho chạy lại thì làm điều tra/CAPA rồi nộp; chờ duyệt thì duyệt.
  const currentIndex = status === 'open' ? 1 : status === 'released' ? 2 : status === 'pending_approval' ? 3 : status === 'closed' ? 4 : -1;
  return STEP_ORDER.map((key, index) => ({
    key, label: STEP_LABEL[key],
    state: status === 'cancelled' ? 'todo' : index < currentIndex ? 'done' : index === currentIndex ? 'current' : 'todo',
  }));
}

function parse(json: string): Record<string, unknown> {
  try { const value = JSON.parse(json || '{}'); return value && typeof value === 'object' ? value as Record<string, unknown> : {}; } catch { return {}; }
}

/** Mốc mới trước, lần QC chỉ biết ngày nằm cuối nhóm, không gán giờ giả.
 * Các lần chạy bổ sung chưa có trên dòng thời gian vẫn về đúng ngày. */
export function nceReviewTimeline({ timeline, runs }: Pick<NceDossierView, 'timeline' | 'runs'>) {
  const remaining = new Set(runs);
  const byKey = new Map<string, typeof runs[number]>();
  for (const run of runs) {
    const key = qcRunKey({ date: run.date, runId: run.run_id });
    if (!byKey.has(key)) byKey.set(key, run);
  }
  let last = { day: '', time: 0 };
  const rows = timeline.map((entry, index) => {
    const key = entry.run;
    const run = key && byKey.get(qcRunKey(key));
    if (run) remaining.delete(run);
    const time = entry.dateOnly ? NaN : Date.parse(entry.at);
    const day = Number.isFinite(time) ? isoLocalDate(new Date(time)) : entry.at.slice(0, 10);
    if (Number.isFinite(time)) last = { day, time };
    // Dòng thời gian đã xếp mốc chỉ biết ngày sau một mốc có giờ thì giữ thứ tự đó.
    return { entry, run, day, index, time: last.day === day ? last.time : Number.MIN_SAFE_INTEGER };
  });
  for (const run of remaining) {
    rows.push({ entry: { at: run.date, dateOnly: true, label: '', detail: '', run: { date: run.date, runId: run.run_id } },
      run, day: run.date, index: rows.length, time: Number.MIN_SAFE_INTEGER });
  }
  return rows.sort((a, b) => b.day.localeCompare(a.day) || b.time - a.time || b.index - a.index);
}

export interface NceHistoryItem {
  decisionId?: string;
  at: string; actor: string; title: string; detail: string; kind: 'decision' | 'revision';
  fields?: [string, string][];
}

// Đối chiếu nguyên bản lưu trong từng quyết định, không lấy số liệu hiện tại.
const TECHNICAL_FIELDS: readonly [string, string, Readonly<Record<string, string>>?][] = [
  ['controlStatus', 'Tình trạng kiểm soát', NCE_CONTROL_LABEL], ['technicalConclusion', 'Kết luận kỹ thuật'],
  ['errorNature', 'Bản chất sai số', NCE_TECHNICAL_ERROR_LABEL], ['classificationReason', 'Căn cứ phân loại'],
  ['verificationMethod', 'Phương pháp xác minh'], ['correctiveEvidence', 'Xử lý và bằng chứng'],
  ['metricMode', 'Đánh giá định lượng', { calculated: 'Tính ngưỡng TEa / Bias / SD', new_lot: 'Lô mới chưa thiết lập được Bias nền', not_applicable: 'Không áp dụng' }],
  ['newLotContext', 'Lô và số điểm nền'], ['newLotSop', 'SOP và phiên bản'],
  ['newLotCriteria', 'Tiêu chí thay thế'], ['newLotEvidence', 'Kết quả đối chiếu và bằng chứng'],
  ['metricReason', 'Lý do không áp dụng'], ['unit', 'Đơn vị'], ['tea', 'TEa / APS'], ['teaSource', 'Nguồn TEa / APS và phiên bản'],
  ['stableBias', 'Bias ổn định trước sự cố'], ['incidentBias', 'Bias lúc sự cố'], ['postCorrectionBias', 'Bias sau khắc phục'],
  ['stableBiasCount', 'Số điểm QC nền tính Bias'], ['incidentBiasCount', 'Số điểm tính Bias lúc sự cố'], ['biasSource', 'Nguồn Bias'], ['sd', 'SD nội bộ'], ['sdSource', 'Nguồn và khoảng dữ liệu SD'],
  ['sampleCount', 'Cỡ dữ liệu xác minh'], ['observedDispersion', 'Độ phân tán quan sát'],
  ['dispersionMode', 'Cách lấy dữ liệu xác minh', { automatic: 'Tự động', verification: 'Nhóm QC xác minh', external: 'Nguồn khác' }],
  ['dispersionSource', 'Nguồn dữ liệu xác minh'], ['evidencePointIds', 'Mã điểm QC làm căn cứ'],
  ['deltaSeCrit', 'ΔSE giới hạn'], ['deltaReCrit', 'ΔRE giới hạn'], ['seObs', 'SE quan sát'], ['reObs', 'RE quan sát'],
  ['technicalSignal', 'Tín hiệu kỹ thuật', NCE_TECHNICAL_SIGNAL_LABEL],
  ['meanResetDecision', 'Quyết định về Mean/SD', NCE_MEAN_RESET_LABEL], ['meanResetReason', 'Lý do về Mean/SD'],
  ['meanResetEvidence', 'Bằng chứng về Mean/SD'],
];

function technicalVersion(value: Record<string, unknown>, previous?: Record<string, unknown>) {
  const fields: [string, string][] = [];
  for (const [key, label, labels] of TECHNICAL_FIELDS) {
    const display = (raw: unknown) => {
      const text = Array.isArray(raw) ? raw.join(', ') : String(raw ?? '').trim();
      return labels?.[text] ?? text;
    };
    // Bản cũ có thể còn số liệu của các ô ẩn khi chọn không áp dụng.
    const metric = Object.hasOwn(noMetrics, key);
    const before = display(metric && previous?.metricMode === 'not_applicable' ? null : previous?.[key]);
    const after = display(metric && value.metricMode === 'not_applicable' ? null : value[key]);
    if (!before && !after) continue;
    fields.push([label, previous && before !== after ? `${before || '—'} → ${after || '—'}` : after]);
  }
  const detail = String(value.technicalConclusion || value.verificationMethod || 'Chưa ghi kết luận kỹ thuật.');
  return { detail, fields };
}

const FIELD_LABEL: Readonly<Record<string, string>> = {
  description: 'mô tả', correction: 'xử lý tức thời', holdResults: 'giữ kết quả', phase: 'giai đoạn', ownerUserId: 'người phụ trách', dueDate: 'hạn',
  eqaTest: 'xét nghiệm ngoại kiểm', scopeTests: 'xét nghiệm bị ảnh hưởng', containmentNote: 'phạm vi, kiểm soát và thông báo', occurredNote: 'diễn biến và mốc thời gian',
  tier: 'tầng xử lý', tierReason: 'lý do tầng', riskSeverity: 'mức độ nghiêm trọng', riskProbability: 'khả năng xảy ra', riskLevel: 'mức nguy cơ', riskBasis: 'căn cứ nguy cơ',
  checklist: 'checklist', causeStatus: 'kết luận nguyên nhân', causeCategory: 'nhóm nguyên nhân', causeText: 'nguyên nhân', causeCheckPlan: 'kế hoạch kiểm tra nguyên nhân',
  effectivenessCriteria: 'tiêu chí hiệu lực', effectivenessReviewDue: 'ngày dự kiến đánh giá hiệu lực',
};

function decisionDetail(row: NceDecisionRow): string {
  const p = parse(row.payload_json);
  switch (row.type) {
    case 'patient_impact': return [NCE_PATIENT_OUTCOME_LABEL[String(p.outcome)] ?? String(p.outcome ?? ''),
      p.reviewedCount != null ? `${p.resultCount} bị ảnh hưởng trên ${p.reviewedCount} kết quả đã rà soát` : '',
      p.heldCount != null ? `Đang giữ: ${p.heldCount}` : '',
      p.heldHandling ? `Xử lý mẫu và kết quả đang giữ: ${p.heldHandling}` : ''].filter(Boolean).join(' · ');
    case 'effectiveness': return [NCE_EFFECTIVENESS_RESULT_LABEL[String(p.result)] ?? p.result, p.evidence, p.qcReason, p.observationSummary, p.observationReason].filter(Boolean).join(' · ');
    case 'release': {
      const rerun = p.rerun as { date?: string; runId?: string } | null;
      return [rerun?.date ? `Chạy lại QC ${nceRunLabel({ date: rerun.date, runId: rerun.runId ?? '' })}` : p.notApplicable ? 'không phải dừng dịch vụ' : '', String(p.reason ?? ''),
        p.exemptionBasis ? `Miễn QC: ${p.exemptionBasis}` : '',
        Array.isArray(p.instrumentEvidence) ? instrumentEvidenceText(p.instrumentEvidence) : '',
        p.confirmNewLotId ? `Đã xác nhận đạt tiêu chí lô mới theo ${p.newLotSop}` : '',
        p.missingLevelReason ? `Căn cứ chấp nhận thiếu mức QC: ${p.missingLevelReason}` : '',
        p.cutReason ? `Đối chiếu thay đổi kết luận QC: ${p.cutReason}` : ''].filter(Boolean).join(' · ');
    }
    case 'return': return String(p.note ?? '');
    case 'cancel': return String(p.reason ?? '');
    case 'approve': return [p.usedException ? `ngoại lệ phân tách theo ${p.sopRef}` : '', Array.isArray(p.conflicts) ? p.conflicts.join(', ') : '', String(p.note ?? '')].filter(Boolean).join(' · ');
    default: return '';
  }
}

function instrumentEvidenceText(snapshots: { date: string; runId: string; testName?: string }[]): string {
  if (!snapshots.length) return 'Đã xác nhận không ảnh hưởng phép đo';
  return snapshots.map(s => [s.testName, nceRunLabel(s)].filter(Boolean).join(' · ')).join(', ');
}

function revisionDetail(row: NceRevisionRow): string {
  const changes = parse(row.changes_json);
  if (Array.isArray(changes.instrumentEvidence)) {
    const current = changes.instrumentEvidence[1];
    return ['Xác nhận lại phạm vi thiết bị', instrumentEvidenceText(current?.snapshots ?? []), current?.reason].filter(Boolean).join(' · ');
  }
  if (Array.isArray(changes.serviceSuspension)) return `Tạm dừng hoạt động sau xác minh kỹ thuật · ${changes.serviceSuspension[1]?.reason ?? ''}`;
  if (Array.isArray(changes.repeatCorrection) && changes.repeatCorrection[1]?.date) {
    const correction = changes.repeatCorrection[1];
    return `Đính chính lần QC nhập nhầm · ${nceRunLabel(correction)} · ${correction.reason}`;
  }
  if (Array.isArray(changes.triggerEvidence) || Array.isArray(changes.rerunEvidence)) {
    const trigger = Array.isArray(changes.triggerEvidence);
    const snapshots = (trigger ? changes.triggerEvidence : changes.rerunEvidence) as { points?: { level: number; lot: string; val: number; voided: boolean; inScope?: boolean }[] }[];
    const levels = snapshots.map(s => s?.points?.filter(p => !p.voided && p.inScope !== false).map(p => `M${p.level} lô ${p.lot} (${p.val})`).join(', ') || '—');
    return [trigger ? 'Bổ sung mức vào lần khởi đầu' : 'Xác nhận lại bằng chứng QC', levels.join(' → '), Array.isArray(changes.rerunReason) ? changes.rerunReason[1] : ''].filter(Boolean).join(' · ');
  }
  if (Array.isArray(changes.detectedAt) && typeof changes.detectedAt[0] === 'string' && typeof changes.detectedAt[1] === 'string') {
    const dates = changes.detectedAt as string[];
    const reason = Array.isArray(changes.dateCorrectionReason) ? changes.dateCorrectionReason[1] : '';
    return `Ngày phát hiện: ${nceRunLabel({ date: dates[0], runId: '' })} → ${nceRunLabel({ date: dates[1], runId: '' })} · Căn cứ: ${String(reason ?? '')}`;
  }
  return Object.keys(changes).map((key) => {
    if (key === 'dueDateSource' && Array.isArray(changes.dueDateSource)) return changes.dueDateSource[1] === 'manual' ? 'hạn tự chọn' : 'hạn theo cấu hình';
    if (key === 'ownerName' && Array.isArray(changes.ownerName)) return `bàn giao hồ sơ ${changes.ownerName.join(' → ')}`;
    if (key.startsWith('action:') && key.endsWith(':amend') && Array.isArray(changes[key])) {
      const [before, after] = changes[key] as [{ description: string; doneAt: string; evidence: string; doneByName: string },
        { completion: { doneAt: string; evidence: string } | null; reason: string }];
      const next = after?.completion;
      return [next ? 'Đính chính hoàn thành hành động' : 'Mở lại hành động', before?.description,
        `${before?.doneByName || '—'} · ${before?.doneAt} · ${before?.evidence}`,
        next && `→ ${next.doneAt} · ${next.evidence}`, after?.reason].filter(Boolean).join(' · ');
    }
    if (key.startsWith('action:') && Array.isArray(changes[key])) {
      const [prior, next] = changes[key] as { ownerUserId?: string; ownerName?: string }[];
      if (prior?.ownerUserId && next?.ownerUserId && prior.ownerUserId !== next.ownerUserId) {
        return `bàn giao hành động ${prior.ownerName || prior.ownerUserId} → ${next.ownerName || next.ownerUserId}`;
      }
    }
    if (key === 'supplements') return `bổ sung bằng chứng cho hồ sơ ${String(changes[key])}`;
    if (key === 'confirmContainment') return 'xác nhận lại phạm vi kiểm soát sau khi cho hoạt động trở lại';
    if (key === 'confirmChecklist') return ['xác nhận lại kiểm tra nhanh', Array.isArray(changes[key]) ? changes[key][1] : ''].filter(Boolean).join(' · ');
    if (key === 'confirmCapaCorrection') return ['đính chính việc mở nhầm CAPA', Array.isArray(changes[key]) ? changes[key][1] : ''].filter(Boolean).join(' · ');
    if (key === 'technicalDraft') return 'cập nhật bản nháp xác minh kỹ thuật';
    if (key === 'legacy') return 'chuyển từ hồ sơ phiên bản cũ';
    if (key.startsWith('action:')) return key.endsWith(':done') ? 'hoàn thành hành động' : key.endsWith(':cancel') ? 'huỷ hành động' : Array.isArray(changes[key]) && (changes[key] as unknown[])[0] === null ? 'thêm hành động' : 'sửa hành động';
    return `sửa ${FIELD_LABEL[key] ?? key}`;
  }).join(', ');
}

/** Phân biệt người hoàn thành ban đầu với người đính chính dữ liệu đang hiển thị. */
export function actionCompletionCorrections(revisions: readonly NceRevisionRow[]) {
  const latest = new Map<string, NceRevisionRow>();
  for (const revision of revisions) {
    for (const [key, pair] of Object.entries(parse(revision.changes_json))) {
      if (!key.startsWith('action:') || !Array.isArray(pair)) continue;
      if (key.endsWith(':done')) latest.delete(key.slice(7, -5));
      if (key.endsWith(':amend')) {
        const id = key.slice(7, -6);
        if (pair[1]?.completion) latest.set(id, revision);
        else latest.delete(id);
      }
    }
  }
  return latest;
}

/** Lịch sử hồ sơ: quyết định và lần sửa nội dung, mới nhất lên trước. */
export function nceHistory(dossier: Pick<NceDossierView, 'decisions' | 'revisions'>): NceHistoryItem[] {
  let priorAssessment: Record<string, unknown> | undefined;
  let version = 0;
  let submissions = 0;
  const impacts = new Map<string, number>();
  return [
    ...dossier.decisions.map((row): NceHistoryItem => {
      const entry = { decisionId: row.id, at: row.decided_at, actor: row.actor_name, title: NCE_DECISION_LABEL[row.type] ?? row.type, kind: 'decision' as const };
      if (row.type === 'submit') return { ...entry, detail: `Lần nộp duyệt thứ ${++submissions}` };
      if (row.type === 'technical_assessment') {
        const value = parse(row.payload_json);
        const snapshot = technicalVersion(value, priorAssessment);
        priorAssessment = value;
        return { ...entry, title: `${entry.title} · Bản chính thức ${++version}`, ...snapshot };
      }
      if (row.type === 'patient_impact') {
        const value = parse(row.payload_json);
        const original = impacts.get(String(value.correctsDecisionId));
        impacts.set(row.id, impacts.size + 1);
        const correction = original ? `Đính chính quyết định #${original} · ${value.correctionReason}` : '';
        return { ...entry, detail: [`#${impacts.size}`, decisionDetail(row), value.reviewBasis, correction].filter(Boolean).join(' · ') };
      }
      return { ...entry, detail: decisionDetail(row) };
    }),
    ...dossier.revisions.map((row): NceHistoryItem => {
      const entry = { at: row.at, actor: row.actor_name, kind: 'revision' as const };
      const pair = parse(row.changes_json).technicalDraft;
      if (Array.isArray(pair) && pair.length === 2) {
        const [before, after] = pair;
        const title = !after ? 'Kết thúc bản nháp xác minh kỹ thuật' : before ? 'Cập nhật bản nháp xác minh kỹ thuật' : 'Lưu nháp xác minh kỹ thuật';
        return { ...entry, title, ...technicalVersion(after ?? before ?? {}, after && before || undefined) };
      }
      return { ...entry, title: 'Cập nhật hồ sơ', detail: revisionDetail(row) };
    }),
  ].sort((a, b) => b.at.localeCompare(a.at));
}

/** Điểm nguy cơ hiển thị: `—` khi chưa chấm đủ hai trục. */
export function nceRiskText(severity: number, probability: number): string {
  return severity >= 1 && probability >= 1 ? String(severity * probability) : '—';
}
