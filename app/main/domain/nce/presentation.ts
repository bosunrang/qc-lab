// Mô hình hiển thị của trang Khắc phục sự cố (NCE protocol 4). Chỉ dựng dữ
// liệu để vẽ; mọi cổng nghiệp vụ (còn thiếu gì, ai được làm gì) do main tính và
// trả trong `NceDossierView`. Đặt ở `main/domain` (thay vì view-models của
// renderer) vì cần hàm thuần của domain và để test chạy trên bản đã build.
import type { NceDecisionRow, NceDossierView, NceRecordRow, NceRevisionRow, NceRunKeyView, QcPointView } from '../../../shared/qc-api';
import { compareQcRunKey, qcRunKey } from '../sort-order';
import { NCE_DECISION_LABEL, NCE_EFFECTIVENESS_RESULT_LABEL, NCE_PATIENT_OUTCOME_LABEL } from './labels';
import { runLabel } from './format';

/** Chỉ rút gọn mã tự sinh khớp ngày đang hiển thị. Giữ nguyên mã từ máy và mã nhập tay. */
export function nceRunText({ date, runId }: NceRunKeyView): string {
  if (!runId.startsWith(`${date}-`)) return runId;
  const match = /^(\d+)(-chay-lai)?$/.exec(runId.slice(date.length + 1));
  return match ? match[1] + (match[2] ? ' (chạy lại)' : '') : runId;
}

export function nceRunLabel(run: NceRunKeyView): string {
  return runLabel({ date: run.date, runId: nceRunText(run) });
}

export type NceListFilter = 'active' | 'mine' | 'approve' | 'overdue' | 'closed' | 'all';

export const NCE_LIST_FILTERS: readonly [NceListFilter, string][] = [
  ['active', 'Đang xử lý'], ['mine', 'Của tôi'], ['approve', 'Chờ duyệt'], ['overdue', 'Quá hạn'], ['closed', 'Đã đóng'], ['all', 'Tất cả'],
];

const ACTIVE: ReadonlySet<NceRecordRow['status']> = new Set(['open', 'released', 'pending_approval']);

/** Lọc danh sách hồ sơ theo thẻ lọc; `userId` là người đang đăng nhập. */
export function filterNceRecords(records: readonly NceRecordRow[], filter: NceListFilter, userId: string): NceRecordRow[] {
  switch (filter) {
    case 'active': return records.filter((r) => ACTIVE.has(r.status));
    case 'mine': return records.filter((r) => ACTIVE.has(r.status) && (r.owner_user_id === userId || r.reported_by_user_id === userId));
    case 'approve': return records.filter((r) => r.status === 'pending_approval');
    case 'overdue': return records.filter((r) => ACTIVE.has(r.status) && (r.overdue_days > 0 || r.overdue_actions > 0));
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

export interface NceHistoryItem { at: string; actor: string; title: string; detail: string; kind: 'decision' | 'revision' }

const FIELD_LABEL: Readonly<Record<string, string>> = {
  description: 'mô tả', correction: 'xử lý tức thời', holdResults: 'giữ kết quả', phase: 'giai đoạn', ownerUserId: 'người phụ trách', dueDate: 'hạn',
  containmentNote: 'phạm vi, kiểm soát và thông báo', occurredNote: 'diễn biến và mốc thời gian',
  tier: 'tầng xử lý', tierReason: 'lý do tầng', riskSeverity: 'mức độ nghiêm trọng', riskProbability: 'khả năng xảy ra', riskLevel: 'mức nguy cơ', riskBasis: 'căn cứ nguy cơ',
  checklist: 'checklist', causeStatus: 'kết luận nguyên nhân', causeCategory: 'nhóm nguyên nhân', causeText: 'nguyên nhân', causeCheckPlan: 'kế hoạch kiểm tra nguyên nhân',
  effectivenessCriteria: 'tiêu chí hiệu lực', effectivenessReviewDue: 'ngày dự kiến đánh giá hiệu lực',
};

function decisionDetail(row: NceDecisionRow): string {
  const p = parse(row.payload_json);
  switch (row.type) {
    case 'patient_impact': return NCE_PATIENT_OUTCOME_LABEL[String(p.outcome)] ?? String(p.outcome ?? '');
    case 'effectiveness': return `${NCE_EFFECTIVENESS_RESULT_LABEL[String(p.result)] ?? p.result} · ${String(p.evidence ?? '')}`;
    case 'release': {
      const rerun = p.rerun as { date?: string; runId?: string } | null;
      return [rerun?.date ? `rerun ${nceRunLabel({ date: rerun.date, runId: rerun.runId ?? '' })}` : p.notApplicable ? 'không phải dừng dịch vụ' : '', String(p.reason ?? '')].filter(Boolean).join(' · ');
    }
    case 'return': return String(p.note ?? '');
    case 'cancel': return String(p.reason ?? '');
    case 'approve': return [p.usedException ? `ngoại lệ phân tách theo ${p.sopRef}` : '', String(p.note ?? '')].filter(Boolean).join(' · ');
    default: return '';
  }
}

function revisionDetail(row: NceRevisionRow): string {
  const changes = parse(row.changes_json);
  if (Array.isArray(changes.detectedAt) && typeof changes.detectedAt[0] === 'string' && typeof changes.detectedAt[1] === 'string') {
    const dates = changes.detectedAt as string[];
    const reason = Array.isArray(changes.dateCorrectionReason) ? changes.dateCorrectionReason[1] : '';
    return `Ngày phát hiện: ${nceRunLabel({ date: dates[0], runId: '' })} → ${nceRunLabel({ date: dates[1], runId: '' })} · Căn cứ: ${String(reason ?? '')}`;
  }
  return Object.keys(changes).map((key) => {
    if (key === 'ownerName' && Array.isArray(changes.ownerName)) return `bàn giao hồ sơ ${changes.ownerName.join(' → ')}`;
    if (key.startsWith('action:') && Array.isArray(changes[key])) {
      const [prior, next] = changes[key] as { ownerUserId?: string; ownerName?: string }[];
      if (prior?.ownerUserId && next?.ownerUserId && prior.ownerUserId !== next.ownerUserId) {
        return `bàn giao hành động ${prior.ownerName || prior.ownerUserId} → ${next.ownerName || next.ownerUserId}`;
      }
    }
    if (key === 'supplements') return `bổ sung bằng chứng cho hồ sơ ${String(changes[key])}`;
    if (key === 'confirmContainment') return 'xác nhận lại phạm vi kiểm soát sau khi cho hoạt động trở lại';
    if (key === 'legacy') return 'chuyển từ hồ sơ phiên bản cũ';
    if (key.startsWith('action:')) return key.endsWith(':done') ? 'hoàn thành hành động' : key.endsWith(':cancel') ? 'huỷ hành động' : Array.isArray(changes[key]) && (changes[key] as unknown[])[0] === null ? 'thêm hành động' : 'sửa hành động';
    return `sửa ${FIELD_LABEL[key] ?? key}`;
  }).join(', ');
}

/** Lịch sử hồ sơ: quyết định và lần sửa nội dung, mới nhất lên trước. */
export function nceHistory(dossier: Pick<NceDossierView, 'decisions' | 'revisions'>): NceHistoryItem[] {
  return [
    ...dossier.decisions.map((row): NceHistoryItem => ({ at: row.decided_at, actor: row.actor_name, title: NCE_DECISION_LABEL[row.type] ?? row.type, detail: decisionDetail(row), kind: 'decision' })),
    ...dossier.revisions.map((row): NceHistoryItem => ({ at: row.at, actor: row.actor_name, title: 'Cập nhật hồ sơ', detail: revisionDetail(row), kind: 'revision' })),
  ].sort((a, b) => b.at.localeCompare(a.at));
}

/** Điểm nguy cơ hiển thị: `—` khi chưa chấm đủ hai trục. */
export function nceRiskText(severity: number, probability: number): string {
  return severity >= 1 && probability >= 1 ? String(severity * probability) : '—';
}
