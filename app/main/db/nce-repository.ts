// Đọc/ghi các bảng `nce_*` và dựng hồ sơ dạng miền (`NceDossier`) cho các
// cổng ở `domain/nce/`. Handler (`ipc/nce-handlers.ts`, `ipc/entry-handlers.ts`)
// gọi các hàm ghi ở đây BÊN TRONG `w.commit()`; tệp này không tự mở transaction.
import type { Db } from './sqlite-like';
import { uid } from '../domain/text-utils';
import type { NceActionRow, NceDecisionRow, NceDossierView, NceRecordRow, NceRevisionRow, NceRunRow, NceTechnicalAssessmentInput } from '../../shared/qc-api';
import type {
  NceAction, NceChecklistItem, NceDossier, NceEffectivenessReview, NcePatientImpact, NceRelease, NceRunRole, NceRunSnapshot,
  NceTechnicalAssessment,
} from '../domain/nce/types';
import { nearbyIncidents, nceErrorClass } from '../domain/nce/tier';
import { nceContentRevision } from '../domain/nce/permissions';
import { nceActionOverdueDays, nceRecordOverdueDays } from '../domain/nce/overdue';
import { nceEffectivenessMissing } from '../domain/nce/gates';
import type { NceEditable, NceEditableField } from '../domain/nce/update';
import { prepareNceConfig, type NceConfig } from '../domain/nce/config';

/** Người thực hiện — cùng hình dạng phần cần dùng của `Actor` ở tầng IPC. */
export interface NceActorRef { userId: string; username: string; name: string }

type RecordColumns = Omit<NceRecordRow, 'test_name' | 'owner_name' | 'overdue_days' | 'next_step' | 'open_actions' | 'overdue_actions'
  | 'overdue_action_days' | 'overdue_review_days' | 'review_due_today'>;

function parseJson<T>(json: string, fallback: T): T {
  try { const value = JSON.parse(json || ''); return value && typeof value === 'object' ? value as T : fallback; } catch { return fallback; }
}

const NEXT_STEP: Readonly<Record<string, NceRecordRow['next_step']>> = { open: 'release', released: 'submit', pending_approval: 'approve' };

export function nceUserNames(db: Db): Map<string, string> {
  const rows = db.prepare('SELECT id, name, username FROM users').all() as { id: string; name: string; username: string }[];
  return new Map(rows.map((row) => [row.id, row.name || row.username]));
}

export function nceOwnerName(db: Db, id: string): string {
  const user = db.prepare("SELECT COALESCE(NULLIF(name,''),username) AS name FROM users WHERE id=?").get(id) as { name: string } | undefined;
  return user?.name ?? '';
}

function assignedName(row: { owner_name_snapshot: string; owner_user_id: string }, users: Map<string, string>): string {
  return row.owner_name_snapshot || users.get(row.owner_user_id) || (row.owner_user_id ? `Mã ${row.owner_user_id} · cần đối chiếu` : '');
}

function testNames(db: Db): Map<string, string> {
  return new Map((db.prepare('SELECT id, name FROM tests').all() as { id: string; name: string }[]).map((row) => [row.id, row.name]));
}

/** Danh sách hồ sơ kèm trường tính; mới nhất lên trước. */
export function listNceRows(db: Db, today: string, readFindings?: (dossier: NceDossier) => NceDossier['capaFindings'],
  readObservation?: (dossier: NceDossier, row: NceRecordRow) => Pick<NceDossier, 'observation' | 'signedObservation'>): NceRecordRow[] {
  const users = nceUserNames(db), tests = testNames(db);
  const actions = db.prepare("SELECT nce_record_id, owner_user_id, status, due_date FROM nce_actions WHERE status='open'").all() as { nce_record_id: string; owner_user_id: string; status: 'open'; due_date: string }[];
  const openByRecord = new Map<string, { open: number; overdue: number; days: number; owners: string[] }>();
  for (const action of actions) {
    const count = openByRecord.get(action.nce_record_id) ?? { open: 0, overdue: 0, days: 0, owners: [] };
    count.open++;
    if (!count.owners.includes(action.owner_user_id)) count.owners.push(action.owner_user_id);
    const days = nceActionOverdueDays({ status: action.status, dueDate: action.due_date }, today);
    if (days > 0) count.overdue++;
    count.days = Math.max(count.days, days);
    openByRecord.set(action.nce_record_id, count);
  }
  const due = `JOIN nce_records r ON r.id=d.nce_record_id WHERE r.status NOT IN ('closed','cancelled')
    AND r.effectiveness_review_due<>'' AND r.effectiveness_review_due<=?`;
  const reviews = db.prepare(`SELECT d.* FROM nce_decisions d ${due}
    AND d.type IN ('effectiveness','release') ORDER BY d.decided_at, d.rowid`).all(today) as unknown as NceDecisionRow[];
  const lastReview = new Map(reviews.filter(d => d.type === 'effectiveness').map(d => [d.nce_record_id, d.payload_json]));
  const rows = db.prepare('SELECT * FROM nce_records ORDER BY created_at DESC, id DESC').all() as unknown as RecordColumns[];
  const suspended = suspendedNceIds(db);
  const result = rows.map((row) => decorate(suspended.has(row.id) ? { ...row, status: 'open', suspended: true } : row, users, tests, openByRecord.get(row.id), today, lastReview.get(row.id)));
  // Chỉ kiểm lại kết luận "hiệu quả" đã đến hạn. Đọc theo lô để tránh
  // tải lại từng hồ sơ khi mở Tổng quan hoặc chuyển thẻ.
  const signed = result.filter(r => lastReview.has(r.id) && !r.overdue_review_days && !r.review_due_today);
  if (signed.length && readFindings) {
    const byRecord = <T extends { nce_record_id: string }>(items: T[]) => {
      const map = new Map<string, T[]>();
      for (const item of items) {
        const group = map.get(item.nce_record_id) ?? [];
        group.push(item);
        map.set(item.nce_record_id, group);
      }
      return map;
    };
    const runs = byRecord(db.prepare(`SELECT d.* FROM nce_runs d ${due}`).all(today) as unknown as NceRunRow[]);
    const tasks = byRecord(db.prepare(`SELECT d.* FROM nce_actions d ${due}`).all(today) as unknown as NceActionRow[]);
    const revisions = byRecord(db.prepare(`SELECT d.nce_record_id,d.changes_json FROM nce_revisions d ${due}`).all(today) as unknown as NceRevisionRow[]);
    const decisions = byRecord(reviews);
    const { riskMatrix } = readNceConfig(db);
    for (const row of signed) {
      const dossier = toDossier(row, runs.get(row.id) ?? [], tasks.get(row.id) ?? [], decisions.get(row.id) ?? [], false);
      dossier.riskMatrix = riskMatrix;
      dossier.lateEvidenceCount = dossier.runs.filter(r => r.snapshot.lateEvidence).length;
      for (const rev of revisions.get(row.id) ?? []) countReviewChanges(dossier, parseJson(rev.changes_json, {}));
      dossier.capaFindings = readFindings(dossier);
      Object.assign(dossier, readObservation?.(dossier, row));
      remindStaleReview(row, dossier, today);
    }
  }
  return result;
}

function countReviewChanges(dossier: NceDossier, changes: { eqaTest?: unknown; scopeTests?: unknown; triggerEvidence?: unknown; serviceSuspension?: unknown }) {
  if (Object.keys(changes).some(key => key.startsWith('action:') && key.endsWith(':amend'))) {
    dossier.actionCorrectionCount = (dossier.actionCorrectionCount ?? 0) + 1;
  }
  if (changes.triggerEvidence || changes.serviceSuspension || changes.eqaTest || changes.scopeTests) dossier.lateEvidenceCount = (dossier.lateEvidenceCount ?? 0) + 1;
}

/** Đã kết luận hiệu quả nhưng căn cứ không còn khớp thì phải đánh giá lại. */
export function remindStaleReview(row: NceRecordRow, dossier: NceDossier, today: string) {
  const due = row.effectiveness_review_due;
  if (!due || due > today || dossier.effectivenessReviews.at(-1)?.result !== 'effective' || !nceEffectivenessMissing(dossier).length) return;
  row.overdue_review_days = nceRecordOverdueDays({ status: row.status, dueDate: due }, today);
  row.review_due_today = due === today;
}

/** Danh sách, hàng chờ và cấu hình dùng cùng trạng thái kể cả với hồ sơ
 * trước đây không tự tạm dừng khi có kết luận bất lợi sau quyết định. */
export function suspendedNceIds(db: Db): Set<string> {
  const prior = db.prepare(`SELECT d.nce_record_id, d.type, CASE WHEN d.type='technical_assessment' THEN d.payload_json ELSE '' END AS payload_json, r.status FROM nce_decisions d
    JOIN nce_records r ON r.id=d.nce_record_id WHERE d.type IN ('technical_assessment','release')
      AND r.source='iqc' AND r.status IN ('open','released') ORDER BY d.decided_at, d.rowid`).all() as unknown as (NceDecisionRow & { status: 'open' | 'released' })[];
  const byId = new Map<string, typeof prior>();
  for (const d of prior) {
    const list = byId.get(d.nce_record_id) ?? [];
    list.push(d);
    byId.set(d.nce_record_id, list);
  }
  const stopped = new Set<string>();
  for (const [id, decisions] of byId) if (serviceSuspended(decisions[0].status, decisions)) stopped.add(id);
  return stopped;
}

/** Hồ sơ cũ có kết luận bất lợi sau lần cho chạy lại cũng cần quyết
 * định mới. Khi đọc không sửa dữ liệu hay dời mốc đã ghi trước đó. */
function serviceSuspended(status: NceRecordRow['status'], decisions: readonly NceDecisionRow[]): boolean {
  if (status !== 'open' && status !== 'released') return false;
  let released = false, stopped = false;
  for (const d of decisions) {
    if (d.type === 'release') { released = true; stopped = false; }
    if (released && d.type === 'technical_assessment') {
      const { controlStatus } = parseJson<{ controlStatus?: string }>(d.payload_json, {});
      if (controlStatus === 'uncontrolled' || controlStatus === 'insufficient') stopped = true;
    }
  }
  return released && (stopped || status === 'open');
}

function decorate(row: RecordColumns, users: Map<string, string>, tests: Map<string, string>, counts: { owners?: string[]; open: number; overdue: number; days: number } | undefined, today: string, lastReview?: string): NceRecordRow {
  // Không dùng hạn đánh giá để thay đổi hạn xử lý chung của hồ sơ.
  const pending = row.status !== 'closed' && row.status !== 'cancelled'
    && !!row.effectiveness_review_due && parseJson<{ result?: string }>(lastReview || '{}', {}).result !== 'effective';
  return {
    ...row,
    test_name: row.test_id ? tests.get(row.test_id) ?? '(đã xoá)' : '',
    owner_name: assignedName(row, users),
    overdue_days: nceRecordOverdueDays({ status: row.status, dueDate: row.due_date }, today),
    next_step: NEXT_STEP[row.status] ?? null,
    open_action_owner_ids: counts?.owners ?? [],
    open_actions: row.status === 'cancelled' ? 0 : counts?.open ?? 0,
    overdue_actions: row.status === 'cancelled' ? 0 : counts?.overdue ?? 0,
    overdue_action_days: row.status === 'cancelled' ? 0 : counts?.days ?? 0,
    overdue_review_days: pending ? nceRecordOverdueDays({ status: row.status, dueDate: row.effectiveness_review_due }, today) : 0,
    review_due_today: pending && row.effectiveness_review_due === today,
  };
}

export interface NceLoaded {
  manualDueDate: boolean;
  reviewedEntries?: Set<string>;
  repeatReviews?: NceDossierView['repeat_reviews'];
  nearbyIncidents?: NceDossierView['nearby_incidents'];
  rerunConfirmation?: { actor_name: string; at: string; reason: string; snapshot: NceRunSnapshot };
  technicalDraft: NceDossierView['technical_draft'];
  row: NceRecordRow; runs: NceRunRow[]; actions: NceActionRow[]; decisions: NceDecisionRow[]; revisions: NceRevisionRow[];
  dossier: NceDossier;
}

export function loadNce(db: Db, id: string, today: string, recurrenceWindowDays: number): NceLoaded | null {
  const base = db.prepare('SELECT * FROM nce_records WHERE id=?').get(id) as unknown as RecordColumns | undefined;
  if (!base) return null;
  const users = nceUserNames(db), tests = testNames(db);
  const runs = db.prepare('SELECT * FROM nce_runs WHERE nce_record_id=? ORDER BY date, run_id').all(id) as unknown as NceRunRow[];
  const actions = (db.prepare('SELECT * FROM nce_actions WHERE nce_record_id=? ORDER BY created_at, id').all(id) as unknown as Omit<NceActionRow, 'owner_name' | 'overdue_days'>[])
    .map((action) => ({ ...action, owner_name: assignedName(action, users), overdue_days: base.status === 'cancelled' ? 0 : nceActionOverdueDays({ status: action.status, dueDate: action.due_date }, today) }));
  const decisions = db.prepare('SELECT * FROM nce_decisions WHERE nce_record_id=? ORDER BY decided_at, rowid').all(id) as unknown as NceDecisionRow[];
  const revisions = db.prepare('SELECT * FROM nce_revisions WHERE nce_record_id=? ORDER BY at, rowid').all(id) as unknown as NceRevisionRow[];
  const counts = { owners: [...new Set(actions.filter(a => a.status === 'open').map(a => a.owner_user_id))], open: actions.filter((a) => a.status === 'open').length, overdue: actions.filter((a) => a.overdue_days > 0).length,
    days: actions.reduce((days, action) => Math.max(days, action.overdue_days), 0) };
  const suspended = base.source === 'iqc' && serviceSuspended(base.status, decisions);
  const row = decorate(suspended ? { ...base, status: 'open', suspended: true } : base, users, tests, counts, today, decisions.filter(d => d.type === 'effectiveness').at(-1)?.payload_json);
  const { recurrence, nearby } = recurrenceOf(db, row, runs, recurrenceWindowDays);
  const dossier = toDossier(row, runs, actions, decisions, recurrence);
  dossier.lateEvidenceCount = dossier.runs.filter(r => r.snapshot.lateEvidence).length;
  let manualDueDate = false;
  let technicalDraft: NceLoaded['technicalDraft'] = null;
  let rerunConfirmation: NceLoaded['rerunConfirmation'];
  const confirmers: string[] = [];
  // Lần bị loại gắn bổ sung có người ghi riêng trong nce_runs, kể cả
  // khi bằng chứng sau đó được người khác đính chính.
  const evidenceConfirmers = runs.filter(run => run.role === 'repeat_reject').map(run => run.attached_by_user_id);
  const reviewedEntries = new Set<string>();
  const checklistConfirmers: string[] = [];
  const capaCorrectors: string[] = [];
  const previousOwners = new Set<string>();
  const contentAuthors = new Set<string>();
  const previousActionOwners = new Set<string>();
  const liveActions = new Set(actions.filter(a => a.status !== 'cancelled').map(a => 'action:' + a.id));
  for (const r of revisions) {
    const changes = parseJson<{ dueDateSource?: [unknown, string]; dueDate?: unknown; confirmContainment?: unknown; confirmChecklist?: unknown; technicalDraft?: [unknown, NceTechnicalAssessmentInput | null];
      confirmCapaCorrection?: [null, string]; tier?: [string, string];
      ownerUserId?: [string, string];
      serviceSuspension?: [unknown, { after?: { date: string; runId: string } }];
      instrumentEvidence?: unknown;
      repeatCorrection?: [null, { fingerprint: string; date: string; runId: string }];
      triggerEvidence?: unknown; rerunEvidence?: [NceRunSnapshot, NceRunSnapshot]; rerunReason?: [null, string] }>(r.changes_json, {});
    // Với hồ sơ cũ, ưu tiên giữ hạn có lịch sử thay đổi mà chưa lưu nguồn.
    if (changes.dueDateSource || changes.dueDate) manualDueDate = changes.dueDateSource?.[1] !== 'auto';
    if (changes.instrumentEvidence) evidenceConfirmers.push(r.actor_user_id);
    const correction = changes.repeatCorrection?.[1];
    if (correction?.fingerprint) {
      reviewedEntries.add(correction.fingerprint);
      evidenceConfirmers.push(r.actor_user_id);
      if (row.status === 'closed') {
        const saved = dossier.runs.find(run => run.role === 'repeat_reject' && run.snapshot.date === correction.date && run.snapshot.runId === correction.runId);
        if (saved) saved.snapshot.correctedEntry = true;
      }
    }
    if (changes.ownerUserId?.[0]) previousOwners.add(changes.ownerUserId[0]);
    if (nceContentRevision(changes)) contentAuthors.add(r.actor_user_id);
    for (const [key, pair] of Object.entries(changes as Record<string, unknown>)) {
      if (!liveActions.has(key) || !Array.isArray(pair)) continue;
      const [before, after] = pair as ({ ownerUserId?: string } | null)[];
      if (before?.ownerUserId && before.ownerUserId !== after?.ownerUserId) previousActionOwners.add(before.ownerUserId);
    }
    countReviewChanges(dossier, changes);
    if (changes.triggerEvidence || changes.rerunEvidence) evidenceConfirmers.push(r.actor_user_id);
    if (row.suspended && changes.serviceSuspension?.[1]?.after) dossier.suspendedAfter = changes.serviceSuspension[1].after;
    if (Array.isArray(changes.rerunEvidence?.[1]?.points)) {
      // Chỉ đối chiếu theo lần xác nhận gần nhất. Ảnh gốc trong nce_runs
      // và quyết định cho hoạt động trở lại vẫn nguyên vẹn để tra cứu.
      const signed = dossier.runs.find(run => run.role === 'rerun' && run.snapshot.date === changes.rerunEvidence?.[1].date && run.snapshot.runId === changes.rerunEvidence[1].runId);
      if (signed && signed.snapshot.date === dossier.release?.rerun?.date && signed.snapshot.runId === dossier.release.rerun.runId) {
        signed.snapshot = changes.rerunEvidence[1];
        rerunConfirmation = { actor_name: r.actor_name, at: r.at, reason: changes.rerunReason?.[1] ?? '', snapshot: signed.snapshot };
      }
    }
    if (changes.confirmContainment) confirmers.push(r.actor_user_id);
    if (changes.confirmChecklist) checklistConfirmers.push(r.actor_user_id);
    if (changes.confirmCapaCorrection) capaCorrectors.push(r.actor_user_id);
    if (changes.tier?.[0] === 'capa') dossier.unconfirmedCapaDowngrade = !changes.confirmCapaCorrection;
    if (changes.technicalDraft) {
      const assessment = changes.technicalDraft[1];
      technicalDraft = assessment ? { assessment, actor_name: r.actor_name, at: r.at } : null;
    }
  }
  dossier.containmentConfirmers = confirmers;
  dossier.evidenceConfirmers = evidenceConfirmers;
  dossier.checklistConfirmers = checklistConfirmers;
  dossier.capaCorrectors = capaCorrectors;
  dossier.previousOwners = [...previousOwners];
  dossier.contentAuthors = [...contentAuthors];
  dossier.previousActionOwners = [...previousActionOwners];
  dossier.technicalDraftPending = !!technicalDraft;
  return { row, runs, actions, decisions, revisions, dossier, manualDueDate, technicalDraft, rerunConfirmation, nearbyIncidents: nearby, reviewedEntries };
}

// Chỉ tự phân tầng khi trùng phạm vi và có căn cứ nhận diện cụ thể.
// Cùng máy hoặc xét nghiệm nhưng chưa đủ căn cứ chỉ là gợi ý đối chiếu.
function relatedIncidents(db: Db, row: RecordColumns, days: number) {
  // "Khác" không chỉ ra nguyên nhân nên không dùng để nhận hoặc loại tái diễn.
  const causeOf = (r: RecordColumns) => r.cause_category === 'other' ? '' : r.cause_category;
  const normalize = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');
  const scopeOf = (r: RecordColumns) => {
    const scope = parseJson<Partial<import('../../shared/qc-api').NceInstrumentScope>>(r.instrument_scope_json ?? '', {});
    const tests = new Set([r.test_id, ...(Array.isArray(scope.tests) ? scope.tests.map(t => t?.id) : [])].filter(Boolean));
    return { tests, machine: scope.instrument_id, lot: normalize(String(scope.lot_no ?? '')) };
  };
  const current = scopeOf(row);
  const nearby: { nce_id: string; detected_at: string; error_class: string }[] = [];
  let recurrence = false;
  const records = db.prepare(`SELECT nce_id, detected_at, test_id, instrument_scope_json, description, cause_category
    FROM nce_records WHERE source=? AND id<>? AND status<>'cancelled'
      AND detected_at BETWEEN date(?, ?) AND ? ORDER BY detected_at DESC, nce_id DESC`)
    .all(row.source, row.id, row.detected_at, '-' + days + ' days', row.detected_at) as unknown as RecordColumns[];
  for (const other of records) {
    const prior = scopeOf(other);
    const common = [...current.tests].some(id => prior.tests.has(id));
    const sameMachine = current.machine && current.machine === prior.machine;
    const sameLot = current.lot && current.lot === prior.lot;
    const sameText = normalize(row.description) === normalize(other.description);
    const cause = causeOf(row), priorCause = causeOf(other);
    const sameCause = cause && cause === priorCause;
    if (!common && !sameMachine && !sameLot && !(sameText && !current.tests.size && !prior.tests.size && !current.machine && !prior.machine)) continue;
    const conflicting = (current.lot && prior.lot && !sameLot) || (cause && priorCause && !sameCause);
    const match = !conflicting && (common || sameLot || (sameMachine && row.source === 'instrument')) && (sameText || sameCause);
    if (match) recurrence = true;
    nearby.push({ nce_id: other.nce_id, detected_at: other.detected_at, error_class: match ? 'recurrence' : 'related' });
  }
  return { recurrence, nearby };
}

function recurrenceOf(db: Db, row: RecordColumns, runs: readonly NceRunRow[], windowDays: number) {
  if (row.source !== 'iqc') return relatedIncidents(db, row, windowDays);
  if (!row.test_id) return { recurrence: false, nearby: [] };
  // Hai hồ sơ cùng lần khởi đầu là bằng chứng bổ sung cho một sự cố.
  // Các lần chạy khác vẫn được đối chiếu, kể cả khi cùng ngày phát hiện.
  const trigger = runs.find(run => run.role === 'trigger');
  const others = db.prepare(`SELECT id, nce_id, test_id, source, error_class, detected_at, status FROM nce_records n
    WHERE n.source='iqc' AND n.test_id=? AND n.id<>? AND NOT EXISTS (
      SELECT 1 FROM nce_runs r WHERE r.nce_record_id=n.id AND r.role='trigger'
        AND r.test_id=n.test_id AND r.date=? AND r.run_id=?
    ) ORDER BY detected_at DESC, nce_id DESC`).all(row.test_id, row.id, trigger?.date ?? null, trigger?.run_id ?? null) as
    { id: string; nce_id: string; test_id: string; source: NceDossier['source']; error_class: string; detected_at: string; status: string }[];
  const errorClass = row.error_class || nceErrorClass(runs.map((run) => ({ role: run.role, snapshot: parseJson<NceRunSnapshot>(run.snapshot_json, emptySnapshot(run)) })));
  const recent = nearbyIncidents(
    { id: row.id, testId: row.test_id, source: row.source, errorClass, detectedDate: row.detected_at, cancelled: false },
    others.map((o) => ({ id: o.id, code: o.nce_id, testId: o.test_id, source: o.source, errorClass: o.error_class, detectedDate: o.detected_at, cancelled: o.status === 'cancelled' })),
    windowDays,
  );
  return {
    recurrence: recent.some(o => o.errorClass === errorClass),
    nearby: recent.filter(o => o.errorClass !== errorClass).map(o => ({ nce_id: o.code, detected_at: o.detectedDate, error_class: o.errorClass })),
  };
}

function emptySnapshot(run: Pick<NceRunRow, 'test_id' | 'date' | 'run_id'>): NceRunSnapshot {
  return { testId: run.test_id, date: run.date, runId: run.run_id, points: [] };
}

export function runSnapshotOf(run: NceRunRow): NceRunSnapshot {
  const snapshot = parseJson<Partial<NceRunSnapshot>>(run.snapshot_json, {});
  return { testId: run.test_id, date: run.date, runId: run.run_id, points: Array.isArray(snapshot.points) ? snapshot.points : [],
    supplementalPointIds: Array.isArray(snapshot.supplementalPointIds) ? snapshot.supplementalPointIds : undefined,
    design: Array.isArray(snapshot.design) ? snapshot.design : undefined, lateEvidence: snapshot.lateEvidence === true };
}

/** Dựng hồ sơ dạng miền từ các dòng đã đọc. */
export function toDossier(row: RecordColumns, runs: readonly NceRunRow[], actions: readonly NceActionRow[], decisions: readonly NceDecisionRow[], recurrence: boolean): NceDossier {
  const of = <T>(type: NceDecisionRow['type']) => decisions.filter((d) => d.type === type).map((d) => ({ decision: d, payload: parseJson<T>(d.payload_json, {} as T) }));
  const patientImpacts: NcePatientImpact[] = of<Omit<NcePatientImpact, 'decidedAt' | 'actorUserId'>>('patient_impact')
    .map(({ decision, payload }) => ({ ...payload, decisionId: decision.id, decidedAt: decision.decided_at, actorUserId: decision.actor_user_id }));
  const technicalAssessments: NceTechnicalAssessment[] = of<Omit<NceTechnicalAssessment, 'decidedAt' | 'actorUserId'>>('technical_assessment')
    .map(({ decision, payload }) => ({ ...payload, decisionId: decision.id, decidedAt: decision.decided_at, actorUserId: decision.actor_user_id }));
  const releases = of<Omit<NceRelease, 'decidedAt' | 'actorUserId'>>('release');
  const lastRelease = releases.at(-1);
  const release: NceRelease | null = lastRelease ? { ...lastRelease.payload, decidedAt: lastRelease.decision.decided_at, actorUserId: lastRelease.decision.actor_user_id } : null;
  const effectivenessReviews: NceEffectivenessReview[] = of<Omit<NceEffectivenessReview, 'reviewerUserId'>>('effectiveness')
    .map(({ decision, payload }) => ({ ...payload, reviewerUserId: decision.actor_user_id, decidedAt: decision.decided_at }));
  return {
    status: row.status, source: row.source, testId: row.test_id, eqaLinked: !!row.eqa_result_id,
    reportedByUserId: row.reported_by_user_id, ownerUserId: row.owner_user_id, detectedAt: row.detected_at, dueDate: row.due_date,
    description: row.description, correction: row.correction, holdResults: row.hold_results === null ? null : !!row.hold_results,
    containmentNote: row.containment_note, occurredNote: row.occurred_note,
    tier: row.tier, tierReason: row.tier_reason,
    riskSeverity: row.risk_severity, riskProbability: row.risk_probability, riskLevel: row.risk_level, riskBasis: row.risk_basis,
    checklist: parseJson<Record<string, NceChecklistItem>>(row.checklist_json, {}),
    causeStatus: row.cause_status, causeCategory: row.cause_category as NceDossier['causeCategory'], causeText: row.cause_text, causeCheckPlan: row.cause_check_plan,
    effectivenessCriteria: row.effectiveness_criteria, effectivenessReviewDue: row.effectiveness_review_due,
    runs: runs.map((run) => ({ role: run.role as NceRunRole, snapshot: runSnapshotOf(run) })),
    actions: actions.map((a): NceAction => ({
      id: a.id, kind: a.kind, description: a.description, ownerUserId: a.owner_user_id, dueDate: a.due_date, createdAt: a.created_at,
      status: a.status, doneAt: a.done_at, doneByUserId: a.done_by_user_id, evidence: a.evidence, cancelReason: a.cancel_reason,
    })),
    patientImpacts, technicalAssessments, release, effectivenessReviews, recurrence,
    previousSubmitters: decisions.filter(d => d.type === 'submit').map(d => d.actor_user_id),
    previousReleasers: releases.map(r => r.decision.actor_user_id),
  };
}

/** Trường sửa được của hồ sơ (dạng miền) — để so chênh lệch khi ghi lịch sử. */
export function editableOf(dossier: NceDossier, phase: NceRecordRow['phase']): NceEditable {
  return {
    description: dossier.description, correction: dossier.correction, holdResults: dossier.holdResults, phase,
    containmentNote: dossier.containmentNote, occurredNote: dossier.occurredNote,
    ownerUserId: dossier.ownerUserId, dueDate: dossier.dueDate, tier: dossier.tier, tierReason: dossier.tierReason,
    riskSeverity: dossier.riskSeverity, riskProbability: dossier.riskProbability, riskLevel: dossier.riskLevel, riskBasis: dossier.riskBasis,
    checklist: dossier.checklist, causeStatus: dossier.causeStatus, causeCategory: dossier.causeCategory, causeText: dossier.causeText,
    causeCheckPlan: dossier.causeCheckPlan, effectivenessCriteria: dossier.effectivenessCriteria, effectivenessReviewDue: dossier.effectivenessReviewDue,
  };
}

const COLUMN_OF: Readonly<Record<NceEditableField, keyof RecordColumns>> = {
  description: 'description', correction: 'correction', holdResults: 'hold_results', phase: 'phase', ownerUserId: 'owner_user_id', dueDate: 'due_date',
  containmentNote: 'containment_note', occurredNote: 'occurred_note',
  tier: 'tier', tierReason: 'tier_reason', riskSeverity: 'risk_severity', riskProbability: 'risk_probability', riskLevel: 'risk_level', riskBasis: 'risk_basis',
  checklist: 'checklist_json', causeStatus: 'cause_status', causeCategory: 'cause_category', causeText: 'cause_text', causeCheckPlan: 'cause_check_plan',
  effectivenessCriteria: 'effectiveness_criteria', effectivenessReviewDue: 'effectiveness_review_due',
};

/** Đổi các trường miền đã kiểm sang giá trị cột SQLite. */
export function columnsOfPatch(patch: Partial<NceEditable>): Record<string, string | number | null> {
  const out: Record<string, string | number | null> = {};
  for (const [key, value] of Object.entries(patch) as [NceEditableField, unknown][]) {
    const column = COLUMN_OF[key];
    out[column] = key === 'checklist' ? JSON.stringify(value) : key === 'holdResults' ? (value === null ? null : value ? 1 : 0) : value as string | number;
  }
  return out;
}

/** Cập nhật bản ghi chính và tăng `row_version` — chỉ khi phiên bản khớp. Trả
 * `false` nếu bản ghi đã bị người khác sửa (khoá lạc quan). */
export function updateNceRecord(db: Db, id: string, expectedVersion: number, now: string, columns: Record<string, string | number | null> = {}): boolean {
  const names = Object.keys(columns);
  const sets = [...names.map((name) => `${name}=?`), 'row_version=row_version+1', 'updated_at=?'].join(', ');
  const result = db.prepare(`UPDATE nce_records SET ${sets} WHERE id=? AND row_version=?`).run(...names.map((name) => columns[name]), now, id, expectedVersion);
  return Number(result.changes) === 1;
}

export function insertNceDecision(db: Db, recordId: string, type: NceDecisionRow['type'], payload: unknown, actor: NceActorRef, at: string): void {
  db.prepare('INSERT INTO nce_decisions(id,nce_record_id,type,payload_json,actor_user_id,actor_name,decided_at) VALUES (?,?,?,?,?,?,?)')
    .run(uid(), recordId, type, JSON.stringify(payload ?? {}), actor.userId, actor.name || actor.username, at);
}

export function insertNceRevision(db: Db, recordId: string, changes: Record<string, unknown>, actor: NceActorRef, at: string): void {
  db.prepare('INSERT INTO nce_revisions(id,nce_record_id,actor_user_id,actor_name,at,changes_json) VALUES (?,?,?,?,?,?)')
    .run(uid(), recordId, actor.userId, actor.name || actor.username, at, JSON.stringify(changes));
}

export function insertNceRun(db: Db, recordId: string, role: NceRunRole, snapshot: NceRunSnapshot, actor: NceActorRef, at: string): void {
  db.prepare(`INSERT INTO nce_runs(id,nce_record_id,test_id,date,run_id,role,snapshot_json,attached_at,attached_by_user_id,attached_by_name)
    VALUES (?,?,?,?,?,?,?,?,?,?)`).run(uid(), recordId, snapshot.testId, snapshot.date, snapshot.runId, role, JSON.stringify(snapshot), at, actor.userId, actor.name || actor.username);
}

/** Bổ sung điểm nhập muộn, giữ nguyên ảnh trước mỗi lần bổ sung để đối chiếu. */
export function extendNceTrigger(db: Db, recordId: string, original: NceRunSnapshot, additions: NceRunSnapshot['points'], actor: NceActorRef, at: string): void {
  const byId = new Map(original.points.map(p => [p.pointId, p]));
  for (const point of additions) byId.set(point.pointId, point);
  const next: NceRunSnapshot = { ...original, points: [...byId.values()].sort((a, b) => a.level - b.level) };
  if (original.supplementalPointIds) next.supplementalPointIds = [...new Set([...original.supplementalPointIds, ...additions.map(p => p.pointId)])];
  insertNceRevision(db, recordId, { triggerEvidence: [original, next] }, actor, at);
  db.prepare("UPDATE nce_runs SET snapshot_json=? WHERE nce_record_id=? AND role='trigger'").run(JSON.stringify(next), recordId);
}

export interface NceNewRecord {
  id: string; nceId: string; source: NceDossier['source']; phase: NceRecordRow['phase']; testId: string | null;
  detectedAt: string; description: string; correction: string; holdResults: boolean | null;
  ownerUserId: string; dueDate: string; errorClass: string; checklistJson: string;
}

export function insertNceRecord(db: Db, record: NceNewRecord, actor: NceActorRef, now: string): void {
  db.prepare(`INSERT INTO nce_records(id,nce_id,source,phase,test_id,detected_at,description,correction,hold_results,status,checklist_json,
      owner_user_id,owner_name_snapshot,due_date,reported_by_user_id,reported_by_name,error_class,created_at,updated_at,row_version,protocol_version)
    VALUES (?,?,?,?,?,?,?,?,?,'open',?,?,?,?,?,?,?,?,?,1,4)`)
    .run(record.id, record.nceId, record.source, record.phase, record.testId, record.detectedAt, record.description, record.correction,
      record.holdResults === null ? null : record.holdResults ? 1 : 0, record.checklistJson, record.ownerUserId, nceOwnerName(db, record.ownerUserId), record.dueDate,
      actor.userId, actor.name || actor.username, record.errorClass, now, now);
}

/** Hồ sơ chưa đóng, chưa huỷ đang chứa một lần chạy (bất kỳ vai trò nào trừ rerun). */
export function openRecordOfRun(db: Db, point: { id: string; test_id: string; date: string; run_id: string; run_context: string; level: number; lot: string }) {
  const records = (db.prepare(`SELECT n.nce_id, n.status, n.row_version, r.* FROM nce_runs r JOIN nce_records n ON n.id=r.nce_record_id
    WHERE r.test_id=? AND r.date=? AND r.run_id=? AND r.role<>'rerun' AND n.status NOT IN ('cancelled','closed')
    ORDER BY n.created_at DESC`).all(point.test_id, point.date, point.run_id) as unknown as (NceRunRow & { nce_id: string; status: string; row_version: number })[])
    .map(row => ({ id: row.nce_record_id, nce_id: row.nce_id, status: row.status, row_version: row.row_version, role: row.role,
      evaluated: evaluatedPointIds(row.snapshot_json), snapshot: runSnapshotOf(row) }));
  const groupOf = (p: { level: number; lot: string }) => (db.prepare('SELECT group_id FROM qc_lots WHERE level=? AND lot_no=?')
    .get(p.level, p.lot) as { group_id: string | null } | undefined)?.group_id || '';
  const group = point.run_context ? '' : groupOf(point);
  // Mức nhập sau khi lập hồ sơ chưa có trong ảnh chụp nhưng vẫn thuộc
  // cùng lần chạy nếu trùng nhóm lô. Lô song song trùng mã thì khác nhóm.
  const sameRun = (p: NceRunSnapshot['points'][number]) => point.run_context ? p.runContext === point.run_context
    : !p.runContext && !!group && groupOf(p) === group;
  return records.find(record => record.evaluated?.has(point.id))
    ?? records.find(record => record.snapshot.points.some(p => record.evaluated?.has(p.pointId) && sameRun(p)))
    // Hồ sơ đời cũ không lưu danh sách điểm, chỉ đối chiếu được theo lần chạy.
    ?? records.find(record => !record.evaluated);
}

/** Chỉ hồ sơ cũ không có danh sách điểm mới đối chiếu theo khoá lần chạy. */
export function evaluatedPointIds(json: string): Set<string> | null {
  const snapshot = parseJson<Partial<NceRunSnapshot> & { legacy?: boolean }>(json, {});
  return !snapshot.legacy && Array.isArray(snapshot.points) && snapshot.points.length
    ? new Set(snapshot.points.filter(point => ['ok', 'warn', 'rej'].includes(point?.verdict)).map(point => point.pointId))
    : null;
}

/** Không lấy hồ sơ đã đóng để che điểm nhập sau lần ký. */
export function recordOfRun(db: Db, testId: string, date: string, runId: string, rejectedIds: readonly string[] = [], requireEvidence = false): { id: string; nce_id: string; status: string } | undefined {
  const records = db.prepare(`SELECT n.id, n.nce_id, n.status, r.snapshot_json FROM nce_runs r JOIN nce_records n ON n.id=r.nce_record_id
    WHERE r.test_id=? AND r.date=? AND r.run_id=? AND r.role<>'rerun' AND n.status<>'cancelled'
    ORDER BY n.status='closed', n.created_at DESC`).all(testId, date, runId) as { id: string; nce_id: string; status: string; snapshot_json: string }[];
  const remaining = new Set(rejectedIds);
  for (const { snapshot_json, ...record } of records) {
    if ((!requireEvidence && record.status !== 'closed') || !remaining.size) return record;
    const covered = evaluatedPointIds(snapshot_json);
    if (!covered) return record;
    for (const id of covered) remaining.delete(id);
    if (!remaining.size) return record;
  }
  return undefined;
}

/** Id điểm của lần chạy bị loại đã được xử lý trọn vẹn (Sigma, D-11). */
export function nceResolvedPointIds(db: Db, testId: string): string[] {
  const rows = db.prepare(`SELECT p.id, r.id AS nce_run_id, r.snapshot_json FROM qc_points p
    JOIN nce_runs r ON r.test_id=p.test_id AND r.date=p.date AND r.run_id=p.run_id
    JOIN nce_records n ON n.id=r.nce_record_id
    WHERE p.test_id=? AND r.role<>'rerun' AND n.status='closed' AND n.qc_resolved=1
    ORDER BY p.id`).all(testId) as { id: string; nce_run_id: string; snapshot_json: string }[];
  const byRun = new Map<string, Set<string> | null>();
  const resolved = new Set<string>();
  for (const row of rows) {
    if (!byRun.has(row.nce_run_id)) {
      // Ảnh chụp có cả lô song song trùng ngày/mã lần chạy, nhưng những điểm
      // ngoài nhóm vận hành mang kết luận `none`. Giữ mọi mức đã đánh giá
      // trong nhóm bị loại. Hồ sơ cũ chưa chụp đủ kết luận vẫn theo khoá lần chạy.
      byRun.set(row.nce_run_id, evaluatedPointIds(row.snapshot_json));
    }
    const evaluatedIds = byRun.get(row.nce_run_id);
    if (evaluatedIds === null || evaluatedIds?.has(row.id)) resolved.add(row.id);
  }
  return [...resolved];
}

/** Cấu hình NCE ở `app_meta` (giá trị hỏng rơi về mặc định). */
export function readNceConfig(db: Db): NceConfig {
  const row = db.prepare("SELECT value FROM app_meta WHERE key='nceConfig'").get() as { value: string } | undefined;
  try { return prepareNceConfig(row ? JSON.parse(row.value) : null); } catch { return prepareNceConfig(null); }
}
