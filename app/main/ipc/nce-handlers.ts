// IPC handler cho hồ sơ NCE protocol 4 (docs/Nghiệp vụ/NCE-REDESIGN-2026-10-12.md).
// Nghiệp vụ (trạng thái, cổng, quyền, rerun) nằm ở `domain/nce/`; đọc/ghi
// bảng ở `db/nce-repository.ts`; đánh giá Westgard cho snapshot lần chạy ở
// `db/nce-evaluation.ts`. Tệp này chỉ ghép các bước theo khuôn
// `writeCommand()`: quyền → kiểm dữ liệu → commit (ghi + nhật ký + báo đổi).
//
// Mọi lệnh sửa một hồ sơ gửi `expectedVersion`; lệch `row_version` thì trả
// `stale` thay vì ghi đè thay đổi của người khác (sửa R-09).
import { dataVersion, type Db } from '../db/sqlite-like';
import { observationAt } from '../domain/nce/observation';
import { createCapaReader, createObservationReader } from '../db/nce-capa';
import { remindStaleReview } from '../db/nce-repository';
import { createEqaHandlers } from './eqa-handlers';
import { eqaNceSourceKey } from './eqa-corrective-reader';
import { readEqaRecordLinks } from '../db/eqa-record-links';
import { EQA_SOURCE_TYPES, slotKey, sourceIndex } from '../domain/eqa/report-source';
import { sha256Hex } from '../domain/sha256';
import { validateCompletionCorrection } from '../domain/nce/actions';
import { riskClassificationProblem, validateRiskMatrix } from '../domain/nce/risk-matrix';
import type {
  EqaNceEvidence, NceConfigView, NceDossierView, NceInstrumentEvent, NceQueueRowView, NceRecordRow, NceReleasePreview, NceSummaryRow, NceUserOption,
} from '../../shared/qc-api';
import { cleanId, uid } from '../domain/text-utils';
import { isoLocalDate, viDate } from '../domain/local-date';
import { canUserAccessPage, canWriteRole, roleOf } from '../domain/page-roles';
import { pagePermsOf } from './access-gate';
import type { NceDossier, NceMissing, NceRunKey, NceRunSnapshot } from '../domain/nce/types';
import { canDoNceOperation, nextNceStatus, type NceEditOperation, type NceTransition } from '../domain/nce/state';
import { changedReleaseFindings } from '../domain/nce/checklist';
import {
  canApproveNce, canCancelNce, canReleaseNce, canReturnNce, canSubmitNce, canWriteNce, parseNceCapabilities, type NceActorLike,
} from '../domain/nce/permissions';
import { iqcContainmentMissing, nceApproveMissing, nceClassificationMissing, nceEffectivenessMissing, nceNextStep, nceReleaseMissing, nceSubmitMissing, validateNceCreate, validateNceReleaseInput } from '../domain/nce/gates';
import { checkNceRerun, nceRejectedRunMembers, nceRerunChanges, nceRunMembers, nceSignedLevels, nceTriggerMissing, type NceRerunResult } from '../domain/nce/rerun';
import { canReviewNewLot, newLotContext, verificationGroup } from '../domain/nce/technical-prefill';
import { localMinute, verifyRepairLog } from '../domain/nce/repair-log';
import { checkInstrument, instrumentScope, needsTestScope, parseScope, verifiedOn } from '../db/nce-instrument';
import { ncePatientImpactCoverage, ncePatientImpactCoverageMissing, nceSuspectWindow, validateNcePatientImpact, type NceSuspectWindow } from '../domain/nce/patient-impact';
import { validateNceTechnicalAssessment, validateTechnicalDraft } from '../domain/nce/technical-assessment';
import { nceCapaTriggers, nceErrorClass, validateImpactCorrection } from '../domain/nce/tier';
import { nceEffectivenessBasis, validateNceActionCancel, validateNceActionCompletion, validateNceActionDraft, validateNceEffectivenessReview } from '../domain/nce/actions';
import { emptyChecklist, eqaDetectionProblem, nceFieldChanges, prepareNcePatch, prepareNceDetectedAtCorrection } from '../domain/nce/update';
import { defaultNceDueDate, prepareNceConfig, type NceConfig } from '../domain/nce/config';
import { compareRun, runLabel, textLength } from '../domain/nce/format';
import { nextNceId } from '../db/nce-ids';
import { isDateInLockedPeriod } from '../db/period-locks';
import {
  columnsOfPatch, editableOf, extendNceTrigger, insertNceDecision, insertNceRecord, insertNceRevision, insertNceRun, listNceRows, loadNce,
  nceOwnerName, readNceConfig, recordOfRun, updateNceRecord, type NceLoaded,
} from '../db/nce-repository';
import { nceCutEffects, nceFailureSnapshot, nceLatestRun, nceOperationalLevels, nceOtherFailures, nceQueueRows, nceRunOutcomes, nceRunSnapshot, nceSuspectChain, nceTechnicalPrefill, nceChecklistHintsOf, nceRunVoids, nceTestScope, nceTriggerAdditions, activeNceContaining } from '../db/nce-evaluation';
import { canAssignTests } from '../domain/nce/presentation';
import { eventAfterIncident, instrumentEventHints, type IncidentAnchor } from '../domain/instrument-events';
import { eventsForIncident, runOrdinalInDay } from '../db/instrument-events';
import { nceTimeline, type NceTimelineEntry } from '../domain/nce/timeline';
import { eqaDayRuns, nceRepeatEntryError } from '../db/nce-evaluation';
import { nceContainmentDraft } from '../domain/nce/containment-draft';
import { type Actor, type IpcResult, nowIso } from './shared';
import { checkEditVersion, writeCommand, type WriteSteps, type WriteTx } from './write-command';

const fail = <T>(code: string, message: string): IpcResult<T> => ({ ok: false, error: { code, message } });
const objectInput = (value: unknown): Record<string, unknown> => value && typeof value === 'object' ? value as Record<string, unknown> : {};
const missingText = (missing: readonly NceMissing[]) => missing.map((item) => item.message.replace(/\.$/, '')).join('; ');
const previewPoints = (points: NceRunSnapshot['points']): NceReleasePreview['points'] =>
  points.map(p => ({ level: p.level, lot: p.lot, val: p.val, z: p.z, verdict: p.verdict, rules: [...p.rules], voided: p.voided }));
const evidenceFingerprint = (value: unknown) => sha256Hex(JSON.stringify(value));
const additionsProblem = (points: NceRunSnapshot['points']): NceMissing => ({
  code: 'rerun-trigger-additions',
  message: `Lần khởi đầu có thêm ${points.map(p => `M${p.level} (lô ${p.lot})`).join(', ')} bị loại. Bổ sung bằng chứng ở bước cho hoạt động trở lại và đánh giá lại. Nếu đang chờ duyệt, trả hồ sơ trước.`,
});

function runKeyInput(value: unknown): NceRunKey | null {
  const run = objectInput(value);
  const date = String(run.date ?? '').trim();
  return /^\d{4}-\d{2}-\d{2}$/.test(date) ? { date, runId: String(run.runId ?? '').trim() } : null;
}

export function createNceHandlers(db: Db) {
  const eqa = createEqaHandlers(db);
  const config = (): NceConfig => readNceConfig(db);

  /** Quyền NCE của người thực hiện đọc từ CSDL mỗi lần, để cấp/thu quyền có
   * hiệu lực ngay, kể cả với máy trạm LAN. */
  function actorLike(actor: Actor): NceActorLike {
    const row = db.prepare('SELECT capabilities_json FROM users WHERE id=?').get(actor.userId) as { capabilities_json: string } | undefined;
    return { userId: actor.userId, role: actor.role, capabilities: parseNceCapabilities(row?.capabilities_json) };
  }

  // Mỗi lần đọc hoặc ghi đều dựng đối tượng hồ sơ mới. Trong chính lần đọc
  // đó, dùng chung một kết quả Westgard cho khoảng nghi ngờ và dữ liệu nền.
  const evaluated = new WeakMap<NceDossier, ReturnType<typeof nceRunOutcomes>>();
  function outcomesOf(dossier: NceDossier, trigger: NceRunSnapshot) {
    const existing = evaluated.get(dossier);
    if (existing) return existing;
    const runs = nceRunOutcomes(db, trigger.testId, [], trigger);
    evaluated.set(dossier, runs);
    return runs;
  }

  function load(id: string): NceLoaded | null {
    const settings = config();
    const loaded = loadNce(db, id, isoLocalDate(), settings.recurrenceWindowDays);
    if (!loaded || ['closed', 'cancelled'].includes(loaded.row.status)) return loaded;
    const { dossier } = loaded;
    dossier.riskMatrix = settings.riskMatrix;
    const latest = dossier.technicalAssessments.at(-1);
    const trigger = dossier.runs.find(run => run.role === 'trigger')?.snapshot;
    if (dossier.source === 'iqc' && trigger) {
      // Đính chính không xoá lần hỏng gốc. Khi dữ liệu thay đổi, phải
      // kiểm lại để không dùng đính chính cũ che một vi phạm thật.
      loaded.repeatReviews = dossier.runs.flatMap(({ role, snapshot }) => {
        if (role !== 'repeat_reject') return [];
        const entry = nceRepeatEntryError(db, snapshot);
        if (!entry) return [];
        snapshot.correctedEntry = loaded.reviewedEntries?.has(entry.fingerprint) ?? false;
        return [{ run: { date: snapshot.date, runId: snapshot.runId }, fingerprint: entry.fingerprint, corrected: snapshot.correctedEntry,
          levels: nceRunMembers(snapshot).filter(p => !p.voided && p.verdict === 'rej').map(p => p.level),
          reasons: entry.voids.map(v => v.reason).filter(Boolean) }];
      });
      const window = suspectOf(dossier);
      const outcomes = outcomesOf(dossier, trigger);
      // Chỉ xét lần QC trước khi phát hiện vi phạm, không đếm lần xác minh chạy lại.
      dossier.acceptedBeforeTrigger = outcomes.filter(run => run.complete && !run.rejected
        && compareRun(run, trigger) < 0 && (!window?.lastAccepted || compareRun(run, window.lastAccepted) > 0))
        .map(({ date, runId }) => ({ date, runId }));
      // Hồ sơ cũ có thể đã bị tách, hoặc lần hỏng sớm hơn được nhập hồi cứu.
      // Lần hỏng nằm trong cùng khoảng vẫn là căn cứ CAPA dù đã có hồ sơ riêng.
      dossier.linkedRepeat = outcomes.some(run => {
        if (!run.rejected || compareRun(run, trigger) <= 0 || (window?.rerun && compareRun(run, window.rerun) >= 0)) return false;
        const owner = recordOfRun(db, trigger.testId, run.date, run.runId, run.rejectedPointIds);
        return !!owner && owner.id !== loaded.row.id;
      });
      dossier.capaFindings = createCapaReader(db)(dossier, outcomes);
    }
    Object.assign(dossier, createObservationReader(db)(dossier, loaded.row));
    dossier.verifiedOn = verifiedOn(loaded);
    remindStaleReview(loaded.row, dossier, isoLocalDate());
    // Kiểm ở máy chính cả khi nộp và duyệt. Thay đổi điểm QC không tăng
    // phiên bản của hồ sơ NCE nên không thể chỉ so row_version.
    if (dossier.source === 'iqc' && latest && (latest.metricMode === 'new_lot' || (latest.metricMode === 'calculated' && !latest.independentMetrics))) {
      const window = suspectOf(dossier);
      const current = window && technicalPrefillOf(dossier, window.onset);
      // Bản cũ có thể đã tự điền Bias từ một điểm. Giữ bản ký và chỉ yêu cầu
      // đối chiếu ở hồ sơ còn xử lý khi chưa có căn cứ nhập riêng.
      dossier.technicalBiasUnverified = latest.metricMode === 'calculated' && current?.stableBias == null && (latest.biasSource?.trim().length ?? 0) < 5;
      dossier.technicalBasisChanged = !latest.evidenceKey || latest.evidenceKey !== current?.evidenceKey
        || (latest.metricMode === 'new_lot' && (!canReviewNewLot(current) || latest.newLotContext !== newLotContext(current)))
        || (latest.dispersionMode === 'verification' && (!latest.verificationKey ||
          latest.verificationKey !== verificationGroup(current, latest.verificationFrom, latest.verificationTo)?.verificationKey));
    }
    return loaded;
  }

  /** Khoảng nghi ngờ của hồ sơ IQC trên dữ liệu QC hiện tại của đúng các lô
   * trong lần khởi đầu, kết thúc ở lần rerun đã chốt hoặc lần ứng viên
   * `rerun`; `null` khi không có lần khởi đầu. */
  function suspectOf(dossier: NceDossier, rerun: NceRunKey | null = dossier.status === 'open' ? null : dossier.release?.rerun ?? null): NceSuspectWindow | null {
    const trigger = dossier.runs.find((run) => run.role === 'trigger')?.snapshot;
    if (!trigger || !dossier.testId) return null;
    return nceSuspectWindow(outcomesOf(dossier, trigger), trigger, rerun, nceSuspectChain(db, dossier.testId, trigger));
  }

  function impactScopeKey(dossier: NceDossier, window: NceSuspectWindow | null) {
    const trigger = failureSnapshots(dossier).trigger;
    if (!window || !trigger || !dossier.testId || dossier.source !== 'iqc') return undefined;
    const outcomes = outcomesOf(dossier, trigger).filter(run =>
      (!window.lastAccepted || compareRun(run, window.lastAccepted) >= 0) && (!window.rerun || compareRun(run, window.rerun) <= 0));
    return evidenceFingerprint({ window, outcomes, latest: window.rerun ?? nceLatestRun(db, dossier.testId),
      technical: dossier.technicalAssessments.at(-1)?.decisionId });
  }

  /** Phần đã lưu cùng quyết định đóng hoặc huỷ hồ sơ. Hồ sơ cũ có thể thiếu. */
  function closingSnapshot({ decisions }: NceLoaded): { suspectWindow?: NceSuspectWindow | null; instrumentEvents?: NceInstrumentEvent[] } {
    const decision = decisions.find(d => d.type === 'approve' || d.type === 'cancel');
    try { return (decision && JSON.parse(decision.payload_json)) ?? {}; } catch { return {}; }
  }

  // Hồ sơ cũ chỉ có phạm vi đã ký ở quyết định ảnh hưởng. Không tính lại
  // từ điểm QC hiện tại vì có thể đã nhập hồi cứu sau ngày đóng.
  function archivedWindow(loaded: NceLoaded): NceSuspectWindow | null {
    const { dossier } = loaded, saved = closingSnapshot(loaded).suspectWindow;
    if (saved !== undefined) return saved;
    const coverage = dossier.patientImpacts.at(-1)?.coverage;
    const trigger = failureSnapshots(dossier).trigger;
    if (!trigger || !coverage?.reviewedRuns) return null;
    const rerun = dossier.release?.rerun ?? null;
    return { lastAccepted: coverage.lastAccepted, onset: coverage.onset, onsetRules: [],
      trigger: { date: trigger.date, runId: trigger.runId }, rerun,
      runs: coverage.reviewedRuns.filter(run => !rerun || compareRun(run, rerun) < 0) };
  }

  // Đọc dữ liệu

  function view(loaded: NceLoaded, actor: Actor): NceDossierView {
    const { row, dossier, rerunConfirmation } = loaded, who = actorLike(actor);
    const archived = row.status === 'closed' || row.status === 'cancelled';
    const suspect = archived ? archivedWindow(loaded) : suspectOf(dossier);
    const approval = row.status === 'pending_approval' ? canApproveNce(who, dossier, config().separationException) : null;
    const cancellation = row.status === 'open' ? canCancelNce(who, dossier) : null;
    const editable = row.status === 'open' || row.status === 'released';
    // Hồ sơ đã đóng giữ danh sách lúc duyệt, không đổi theo sổ về sau.
    const events = archived ? closingSnapshot(loaded).instrumentEvents ?? [] : incidentEvents(loaded);
    const trigger = failureSnapshots(dossier).trigger;
    const review = row.status === 'released' || row.status === 'pending_approval' ? releaseReview(dossier) : null;
    const additions = review?.additions ?? (row.status === 'open' && trigger ? nceTriggerAdditions(db, trigger) : []);
    const next = nceNextStep(dossier, null, suspect, review?.result).missing;
    const equipment = checkInstrument(db, loaded);
    if (equipment) equipment.view.can_confirm = row.status === 'released' && !equipment.view.confirmed
      && !!equipment.view.fingerprint && canReleaseNce(who).ok;
    if (trigger && row.status === 'open') {
      const active = new Set(nceOperationalLevels(db, trigger.testId));
      const inactive = [...new Set(nceRunMembers(trigger).map(p => p.level).filter(level => !active.has(level)))];
      if (inactive.length) next.push({ code: 'rerun-inactive-level',
        message: `Mức đã đo lúc xảy ra sự cố đang ngừng vận hành (${inactive.map(l => 'M' + l).join(', ')}). Gán lại lô cùng mức trong Cấu hình chung → Mean/SD, kiểm tra nhóm lô và chạy QC đủ mức.` });
    }
    return {
      record: row, runs: loaded.runs, actions: loaded.actions, decisions: loaded.decisions, revisions: loaded.revisions,
      classification_missing: row.status === 'open' ? nceClassificationMissing(dossier) : undefined,
      impact_scope_key: editable ? impactScopeKey(dossier, suspect) : undefined,
      accepted_before_trigger: dossier.acceptedBeforeTrigger?.length,
      repeat_reviews: loaded.repeatReviews,
      suspended_after: row.suspended ? dossier.suspendedAfter ?? dossier.release?.rerun ?? undefined : undefined,
      observation: dossier.observation, capa_findings: dossier.capaFindings,
      nearby_incidents: loaded.nearbyIncidents,
      instrument_review: equipment?.view,
      missing: [...next, ...(row.status === 'open' && additions.length ? [additionsProblem(additions)] : []), ...eqaClosureMissing(loaded), ...(equipment?.missing ?? [])], capa_triggers: nceCapaTriggers(dossier), recurrence: dossier.recurrence,
      trigger_additions: trigger && additions.length ? { run: { date: trigger.date, runId: trigger.runId }, points: previewPoints(additions), fingerprint: evidenceFingerprint(additions) } : undefined,
      rerun_review: review?.changes.length ? { points: previewPoints(nceRunMembers(review.snapshot)), fingerprint: evidenceFingerprint(review.snapshot),
        can_confirm: row.status === 'released' && canReleaseNce(who).ok && review.result.problems.length === 1 } : undefined,
      rerun_confirmation: rerunConfirmation && { actor_name: rerunConfirmation.actor_name, at: rerunConfirmation.at,
        reason: rerunConfirmation.reason, points: previewPoints(nceRunMembers(rerunConfirmation.snapshot)) },
      eqa_followup: eqaFollowup(loaded),
      suspect_window: suspect ? {
        last_accepted: suspect.lastAccepted, onset: suspect.onset, onset_rules: suspect.onsetRules,
        trigger: { date: suspect.trigger.date, runId: suspect.trigger.runId },
        rerun: suspect.rerun, runs: suspect.runs,
      } : null,
      can: {
        edit: editable && canWriteNce(who).ok,
        release: row.status === 'open' && canReleaseNce(who).ok,
        // Quyết định ảnh hưởng bệnh nhân là quyết định chuyên môn: cùng thẩm
        // quyền với cho phép hoạt động trở lại.
        patient_impact: editable && canReleaseNce(who).ok,
        submit: row.status === 'released' && canSubmitNce(who, dossier).ok,
        approve: !!approval?.ok,
        return: row.status === 'pending_approval' && canReturnNce(who).ok,
        cancel: !!cancellation?.ok,
        correct_action: editable && canReleaseNce(who).ok,
        review_effectiveness: row.status === 'released' && canWriteNce(who).ok,
      },
      approve_block: approval && !approval.ok ? approval.message : '',
      risk_matrix: dossier.riskMatrix ?? null,
      cancel_block: cancellation && !cancellation.ok && cancellation.code !== 'forbidden-cancel' ? cancellation.message : '',
      // Gợi ý số liệu chỉ cần khi còn ghi được đánh giá kỹ thuật (hồ sơ IQC
      // chưa nộp duyệt); chỉ đọc, không đổi cổng nào.
      technical_draft: loaded.technicalDraft,
      technical_prefill: editable && dossier.source === 'iqc' && dossier.testId && suspect
        ? technicalPrefillOf(dossier, suspect.onset) : null,
      checklist_hints: editable ? checklistHintsOf(loaded, events) : {},
      instrument_events: events,
      timeline: timelineOf(loaded, suspect),
      containment_draft: editable && dossier.source === 'iqc' ? containmentDraftOf(dossier, suspect) : '',
    };
  }

  /** Dòng thời gian dựng từ dữ liệu đã lưu, thay việc gõ lại các mốc. */
  function timelineOf(loaded: NceLoaded, suspect: NceSuspectWindow | null): NceTimelineEntry[] {
    const { row, dossier } = loaded;
    const trigger = dossier.runs.find((run) => run.role === 'trigger')?.snapshot ?? null;
    const rerun = dossier.release?.rerun ?? null;
    return nceTimeline({
      detectedAt: row.detected_at, createdAt: row.created_at, reportedBy: row.reported_by_name,
      onset: suspect?.onset ?? null, onsetRules: suspect?.onsetRules ?? [],
      trigger: trigger && { date: trigger.date, runId: trigger.runId },
      repeats: dossier.runs.filter((run) => run.role === 'repeat_reject').map((run) => ({ date: run.snapshot.date, runId: run.snapshot.runId })),
      voids: trigger && dossier.testId ? nceRunVoids(db, dossier.testId, trigger) : [],
      rerun: rerun && { date: rerun.date, runId: rerun.runId },
      decisions: loaded.decisions.map((d) => ({ id: d.id, type: d.type, at: d.decided_at, actor: d.actor_name })),
      actionsDone: loaded.actions.filter((a) => a.status === 'done').map((a) => ({ description: a.description, at: a.done_at, by: a.done_by_name })),
    });
  }

  function containmentDraftOf(dossier: NceDossier, suspect: NceSuspectWindow | null): string {
    const trigger = dossier.runs.find((run) => run.role === 'trigger')?.snapshot;
    if (!trigger || !dossier.testId) return '';
    const lots = new Map<number, string>();
    for (const point of nceRunMembers(trigger)) if (!lots.has(point.level)) lots.set(point.level, point.lot);
    return nceContainmentDraft({
      ...nceTestScope(db, dossier.testId), lots: [...lots].map(([level, lot]) => ({ level, lot })),
      lastAccepted: suspect?.lastAccepted ?? null, onset: suspect?.onset ?? null, trigger: { date: trigger.date, runId: trigger.runId },
    });
  }

  /** Ngày để đối chiếu sự kiện máy: lần chạy khởi đầu của nội kiểm, ngày chạy
   * mẫu của ngoại kiểm, còn lại là ngày phát hiện. */
  function incidentAnchor(row: NceLoaded['row'], dossier: NceDossier): IncidentAnchor {
    if (row.eqa_result_id) {
      try {
        const date = (JSON.parse(row.eqa_snapshot_json) as Partial<EqaNceEvidence>).run_date;
        if (date) return { date, eqaRun: true, runOrdinal: null };
      } catch { /* Căn cứ cũ không đọc được: dùng ngày phát hiện. */ }
    }
    const run = dossier.runs.find((item) => item.role === 'trigger')?.snapshot;
    return { date: run?.date ?? row.detected_at, eqaRun: false, runOrdinal: run && dossier.testId ? runOrdinalInDay(db, dossier.testId, run) : null };
  }

  function incidentEvents({ row, dossier }: NceLoaded): NceInstrumentEvent[] {
    const anchor = incidentAnchor(row, dossier);
    return eventsForIncident(db, anchor, dossier.testId, parseScope(row.instrument_scope_json))
      .map((event) => ({ ...event, after_incident: eventAfterIncident(anchor, event) }));
  }

  function checklistHintsOf({ row, dossier }: NceLoaded, events: NceInstrumentEvent[]): Record<string, string> {
    const trigger = dossier.runs.find((run) => run.role === 'trigger')?.snapshot;
    const hints = trigger && dossier.testId ? nceChecklistHintsOf(db, dossier.testId, trigger) : {};
    for (const [key, text] of Object.entries(instrumentEventHints(incidentAnchor(row, dossier), events))) hints[key] = hints[key] ? `${hints[key]} ${text}` : text;
    return hints;
  }

  function technicalPrefillOf(dossier: NceDossier, onset: NceRunKey) {
    const trigger = dossier.runs.find((run) => run.role === 'trigger')?.snapshot;
    return trigger && dossier.testId ? nceTechnicalPrefill(db, dossier.testId, trigger, onset, outcomesOf(dossier, trigger), dossier.technicalAssessments.at(-1)) : null;
  }

  function getNce(id: unknown, actor: Actor): NceDossierView | null {
    const loaded = load(cleanId(id));
    return loaded ? view(loaded, actor) : null;
  }

  type EqaFollowup = NonNullable<NceDossierView['eqa_followup']>;
  function eqaReviewTooEarly(reviewedAt: string, followup: EqaFollowup): boolean {
    return !!followup.evidence && (reviewedAt < followup.evidence.run_date
      || !!followup.sample_reports?.some(r => reviewedAt < r.report_date));
  }

  function eqaFollowup(loaded: NceLoaded, legacyReportDate?: string, currentLots = false): EqaFollowup | null {
    if (!loaded.row.eqa_result_id) return null;
    let source: import('../../shared/qc-api').EqaNceEvidence;
    try { source = JSON.parse(loaded.row.eqa_snapshot_json); } catch { return { evidence: null, missing: ['Thiếu căn cứ ngoại kiểm đã lưu.'], fingerprint: '' }; }
    if (!source?.round?.id || !source?.result?.test_id) return { evidence: null, missing: ['Căn cứ ngoại kiểm đã lưu không hợp lệ.'], fingerprint: '' };
    const missing: string[] = [];
    const rounds = eqa.listEqaRounds().filter(r => r.status === 'open' && r.program_id === source.round.program_id
      && (r.year > source.round.year || r.year === source.round.year && r.round_no > source.round.round_no)).sort((a, b) => a.year - b.year || a.round_no - b.round_no);
    const completed = loaded.actions.filter(a => a.status === 'done').map(a => a.done_at.slice(0, 10)).sort().at(-1);
    const candidates = rounds.map(r => eqa.getEqaRound(r.id)!).filter(r => r.results.some(p => p.test_id === source.result.test_id));
    // Đợt đã chạy trước khi hoàn tất hành động không thể chứng minh hiệu lực;
    // đợt thiếu ngày vẫn cần bổ sung, không tự bỏ qua để chọn một đợt đạt.
    const next = candidates.find(r => {
      if (!completed) return true;
      try { const date = eqa.getEqaCorrectiveEvidence({ resultId: r.results.find(p => p.test_id === source.result.test_id)!.id }).run_date; return !date || date > completed; }
      catch { return true; }
    }) || candidates.at(-1);
    let evidence: typeof source | null = null;
    const samples = next?.results.filter(r => r.test_id === source.result.test_id) ?? [];
    const sampleReports: NonNullable<EqaFollowup['sample_reports']> = [];
    const dateChecks: string[] = [];
    if (!next) missing.push('Chưa có kết quả ở đợt ngoại kiểm kế tiếp của xét nghiệm.');
    else {
      // Một đợt có thể ghép nhiều báo cáo, mỗi mẫu có ngày phát hành riêng.
      const index = sourceIndex(next.decisions.filter(d => EQA_SOURCE_TYPES.includes(d.type)));
      for (const r of samples) {
        const report = index.slots.get(slotKey(r.instrument_id, r.sample)) ?? index.machines.get(r.instrument_id);
        sampleReports.push({ sample: r.sample, report_date: report?.reportDate ?? next.round.report_date,
          ...(report?.reportDateFromFile && { from_file: true }) });
      }
      if (samples.some(r => r.class !== 'ok' || r.trend?.unsuccessful || r.trend?.signals.length)) missing.push('Đợt ngoại kiểm kế tiếp chưa chấp nhận toàn bộ mẫu hoặc còn tín hiệu chuỗi.');
      try { evidence = eqa.getEqaCorrectiveEvidence({ resultId: samples[0].id }); }
      catch { missing.push('Ngày chạy của đợt kế tiếp chưa hợp lệ. Kiểm tra Lịch ngoại kiểm.'); }
      if (evidence?.run_date && currentLots) evidence.iqc_runs = eqaDayRuns(db, source.result.test_id, evidence.run_date, true);
      if (evidence) {
        if (!evidence.run_date) missing.push('Ghi ngày chạy mẫu thực tế của đợt kế tiếp trong Lịch ngoại kiểm.');
        else for (const report of sampleReports) {
          const sample = report.sample || 'không có mã';
          if (!report.report_date) dateChecks.push(`Mẫu ${sample} thiếu ngày phát hành.`);
          else if (report.report_date < evidence.run_date) {
            // Chỉ ngày phát hành thật mới khẳng định mâu thuẫn với ngày chạy.
            if (report.from_file) dateChecks.push(`Ngày tạo tệp của mẫu ${sample} trước ngày chạy mẫu. Kiểm tra ngày phát hành thực tế.`);
            else missing.push(`Ngày phát hành báo cáo mẫu ${sample} trước ngày chạy mẫu. Kiểm tra báo cáo và Lịch ngoại kiểm.`);
          }
        }
        if (!completed) missing.push('Chưa có hành động đã hoàn thành để đối chiếu hiệu lực.');
        else if (evidence.run_date && evidence.run_date <= completed) missing.push('Cần mẫu của đợt kế tiếp chạy sau ngày hoàn thành hành động.');
        const points = evidence.iqc_runs.flatMap(r => r.points).filter(p => !p.voided);
        if (!evidence.iqc_runs.length || evidence.iqc_runs.some(r => !r.complete) || !points.length || points.some(p => p.verdict !== 'ok')) missing.push('Nội kiểm cùng ngày chạy đợt kế tiếp chưa đủ mức, chưa có dữ liệu hoặc còn tín hiệu.');
      }
    }
    // Băm nội dung kết quả (khoá nguồn), không băm mã dòng hay phiên bản đợt:
    // bổ sung máy khác vào đợt kế tiếp sinh lại mã dòng và tăng phiên bản, còn
    // `trend.enough`/TEa đổi theo dữ liệu ngoài; cả hai không đổi bằng chứng hiệu lực (N-13).
    const basis: unknown[] = [evidence && { source: eqaNceSourceKey(evidence), run_date: evidence.run_date, iqc: evidence.iqc_runs },
      next && samples.map(result => eqaNceSourceKey({ round: next.round, result })), loaded.row.checklist_json, loaded.decisions.filter(d => d.type === 'patient_impact').at(-1)?.payload_json];
    // Quyết định cũ chỉ lưu ngày trên mẫu đầu. Chấp nhận căn cứ cũ khi ngày
    // đó vẫn khớp với toàn bộ mẫu, không sửa lại quyết định đã ghi.
    if (legacyReportDate === undefined || sampleReports.some(r => r.report_date !== legacyReportDate)) {
      basis.push(sampleReports.map(({ sample, report_date }) => ({ sample, report_date })));
    }
    return { evidence, missing, fingerprint: sha256Hex(JSON.stringify(basis)), sample_reports: sampleReports, date_checks: dateChecks };
  }

  function eqaClosureMissing(loaded: NceLoaded): NceMissing[] {
    if (!loaded.row.eqa_result_id || !['released', 'pending_approval'].includes(loaded.row.status)) return [];
    const latest = loaded.decisions.filter(d => d.type === 'effectiveness').at(-1);
    if (!latest) return [];
    const payload = JSON.parse(latest.payload_json) as { result: string; reviewedAt: string; eqa_basis?: string; eqaDateBasis?: string;
      eqa_sample_reports?: EqaFollowup['sample_reports']; eqa_evidence?: EqaFollowup['evidence']; qcByLot?: boolean };
    if (payload.result !== 'effective') return [];
    const problems = (currentLots: boolean): NceMissing[] => {
      const followup = eqaFollowup(loaded, payload.eqa_sample_reports ? undefined : payload.eqa_evidence?.round?.report_date, currentLots)!;
      return [...followup.missing.map(message => ({ code: 'effectiveness-eqa', message })),
        ...(followup.date_checks?.length && textLength(payload.eqaDateBasis) < 10
          ? [{ code: 'effectiveness-eqa-source', message: 'Đánh giá lại hiệu lực và ghi căn cứ đối chiếu ngày phát hành báo cáo ngoại kiểm.' }] : []),
        ...(payload.eqa_basis === followup.fingerprint && !eqaReviewTooEarly(payload.reviewedAt, followup) ? []
          : [{ code: 'effectiveness-eqa-stale', message: 'Bằng chứng ngoại kiểm/nội kiểm, ngày phát hành báo cáo hoặc điều tra đã thay đổi. Cần đánh giá lại hiệu lực.' }])];
    };
    const missing = problems(false);
    // Căn cứ ký trước khi đọc nội kiểm theo lô vẫn hợp lệ nếu còn khớp cách đọc lúc ký.
    return missing.length && !payload.qcByLot && !problems(true).length ? [] : missing;
  }

  function listNce(): NceRecordRow[] { return listNceRows(db, isoLocalDate(), createCapaReader(db), createObservationReader(db)); }

  /** Chỉ chép các trường được phép, để cột thêm về sau không tự lộ ra Tổng quan. */
  function listNceSummary(actor: Actor): NceSummaryRow[] {
    const user = db.prepare('SELECT role,page_perms_json FROM users WHERE id=? AND active=1').get(actor.userId);
    const canOpen = !!user && canUserAccessPage('actions', { role: user.role, pagePerms: pagePermsOf(user.page_perms_json) });
    return listNce().map(r => ({
      id: r.id, nce_id: r.nce_id, test_id: r.test_id, status: r.status, due_date: r.due_date, owner_name: r.owner_name,
      overdue_days: r.overdue_days, overdue_action_days: r.overdue_action_days, overdue_review_days: r.overdue_review_days,
      review_due_today: r.review_due_today, description: canOpen ? r.description : '',
    }));
  }

  function listNceQueue(): NceQueueRowView[] {
    const names = new Map((db.prepare('SELECT id, name FROM tests').all() as { id: string; name: string }[]).map((t) => [t.id, t.name]));
    return nceQueueRows(db)
      .map((row) => ({
        test_id: row.testId, test_name: names.get(row.testId) ?? '', date: row.date, run_id: row.runId,
        rejected_levels: row.rejectedLevels.map((l) => ({ level: l.level, lot: l.lot, rules: [...l.rules], point_id: l.pointId,
          ...(l.runRejectedBy ? { run_rejected_by: [...l.runRejectedBy] } : {}) })),
        record: row.record ? { id: row.record.id, nce_id: row.record.nceId } : null,
        attach_to: row.attachTo ? { id: row.attachTo.id, nce_id: row.attachTo.nceId } : null,
      }));
  }

  /** Tài khoản có thể làm người phụ trách / chịu trách nhiệm hành động. */
  function listNceUsers(): NceUserOption[] {
    const rows = db.prepare("SELECT id, name, username, role, capabilities_json, page_perms_json FROM users WHERE active<>0 ORDER BY name, username").all() as
      { id: string; name: string; username: string; role: string; capabilities_json: string; page_perms_json: string | null }[];
    return rows.filter((row) => canWriteRole(row.role)).map((row) => {
      let pagePerms: unknown;
      try { pagePerms = JSON.parse(row.page_perms_json || 'null'); } catch { pagePerms = null; }
      return {
        id: row.id, name: row.name || row.username, username: row.username, role: roleOf(row.role), capabilities: parseNceCapabilities(row.capabilities_json),
        can_access_actions: canUserAccessPage('actions', { role: row.role, pagePerms }),
      };
    });
  }

  function getNceConfig(): NceConfigView { return config(); }

  function activeWriter(userId: string): boolean {
    const row = db.prepare('SELECT role, active FROM users WHERE id=?').get(userId) as { role: string; active: number } | undefined;
    return !!row && !!row.active && canWriteRole(row.role);
  }

  // Lần chạy rerun hoặc xác minh

  function failureSnapshots(dossier: NceDossier): { trigger: NceRunSnapshot | null; repeats: NceRunSnapshot[] } {
    return {
      trigger: dossier.runs.find((run) => run.role === 'trigger')?.snapshot ?? null,
      repeats: dossier.runs.filter((run) => run.role === 'repeat_reject').map((run) => run.snapshot),
    };
  }

  /** Đánh giá lần chạy ứng viên TRONG GIAI ĐOẠN MỚI (coi chính nó là mốc cắt). */
  function checkCandidate(dossier: NceDossier, run: NceRunKey, lotChangeNote: string, alreadyCut = false) {
    const testId = dossier.testId!;
    const reference = alreadyCut ? dossier.runs.find(r => r.role === 'rerun' && r.snapshot.date === run.date && r.snapshot.runId === run.runId)?.snapshot : undefined;
    const snapshot = nceRunSnapshot(db, testId, run, alreadyCut ? [] : [{ date: run.date, runId: run.runId }], reference);
    const { trigger, repeats } = failureSnapshots(dossier);
    // Lần hỏng chưa được gắn hồ sơ vẫn là bằng chứng không thể bỏ qua khi
    // chọn mốc khôi phục. Khi duyệt lại, không lấy sự kiện SAU release cũ.
    const otherFailures = trigger ? nceOtherFailures(db, testId, trigger, run, alreadyCut) : [];
    const latestOtherFailure = otherFailures.at(-1);
    // Lần hỏng trước ứng viên mà chưa thuộc hồ sơ nào (kể cả hồ sơ này) phải gắn
    // vào hồ sơ trước khi cho chạy lại (D-01).
    const unattachedFailures = dossier.source === 'iqc'
      ? otherFailures.filter((r) => compareRun(r, run) < 0 && !recordOfRun(db, testId, r.date, r.runId, r.rejectedPointIds)).map((r) => ({ date: r.date, runId: r.runId }))
      : [];
    // Chỉ cần khoá lần hỏng cuối để kiểm thứ tự, không đánh giá lại toàn bộ
    // CSDL thêm một lần cho từng lần hỏng. Snapshot này không được lưu.
    const additional: NceRunSnapshot[] = latestOtherFailure ? [{ testId, date: latestOtherFailure.date, runId: latestOtherFailure.runId, points: [] }] : [];
    const result = checkNceRerun({
      testId, trigger: dossier.source === 'iqc' ? trigger : null, repeatRejects: [...repeats, ...additional], candidate: snapshot, lotChangeNote,
      requiredLevels: dossier.source === 'iqc' ? undefined : reference ? nceSignedLevels(reference) : nceOperationalLevels(db, testId),
      notBeforeDate: dossier.detectedAt, unattachedFailures, alreadyCut,
    });
    if (!alreadyCut && dossier.source === 'iqc' && trigger && !trigger.supplementalPointIds?.length) {
      const taken = db.prepare(`SELECT n.nce_id FROM nce_cuts c JOIN nce_records n ON n.id=c.nce_record_id
        WHERE c.test_id=? AND c.date=? AND c.run_id=? AND n.source='iqc' AND n.status<>'cancelled'`).get(testId, run.date, run.runId) as { nce_id: string } | undefined;
      if (taken) result.problems.push({ code: 'rerun-in-use', message: `Lần QC đã dùng để cho hoạt động trở lại ở ${taken.nce_id}. Đối chiếu hồ sơ và chọn lần xác minh khác.` });
    }
    const groupEnd = dossier.technicalAssessments.at(-1)?.verificationEnd;
    if (groupEnd && compareRun(run, groupEnd) < 0) result.problems.push({ code: 'rerun-before-verification',
      message: 'Lần chạy lại không được trước điểm cuối của nhóm xác minh kỹ thuật.' });
    if (!alreadyCut && dossier.status === 'open' && dossier.release?.rerun) {
      const last = dossier.suspendedAfter ?? dossier.release.rerun;
      if (compareRun(run, last) <= 0 || compareRun(run, dossier.release.rerun) <= 0) result.problems.push({
        code: 'rerun-after-suspension', message: `Cần lần QC mới sau khi tạm dừng, sau lần ${runLabel(last)}.`,
      });
    }
    const additions = trigger ? nceTriggerAdditions(db, trigger) : [];
    if (additions.length) result.problems.push(additionsProblem(additions));
    const changes = reference ? nceRerunChanges(reference, snapshot, trigger) : [];
    if (changes.length) result.problems.push({ code: 'rerun-evidence-changed',
      message: `Bằng chứng đã ký thay đổi hoặc bị huỷ ở ${changes.map(p => `M${p.level} (lô ${p.lot}, giá trị ${p.val})`).join(', ')}. Cần kiểm tra và xác nhận lại sau khi đủ mức bắt buộc. Nếu đang chờ duyệt, trả hồ sơ trước.` });
    const absent = alreadyCut ? [] : nceOperationalLevels(db, testId).filter((level) => !nceRunMembers(snapshot).some((p) => p.level === level && !p.voided));
    const warnings = absent.length ? [{ code: 'rerun-operational-levels', message: `Chưa có mức ${absent.map((l) => `M${l}`).join(', ')} so với cấu hình vận hành hiện tại. Cổng hiện hành dùng các mức của lần khởi đầu; phải đối chiếu đủ mức theo SOP trước khi quyết định.` }] : [];
    // D-03 cho phép xét chính lần xác minh IQC trong chuỗi mới. Những
    // lần khác thay đổi kết luận phải được đối chiếu trước khi đặt mốc.
    const effects = alreadyCut ? [] : nceCutEffects(db, testId, run).filter(p => dossier.source !== 'iqc' || compareRun(p, run) !== 0);
    const cutFingerprint = effects.length ? evidenceFingerprint({ run, effects }) : undefined;
    for (const effect of effects) {
      const after = effect.after === 'ok' ? 'đạt' : effect.after === 'warn' ? 'cảnh báo' : 'chưa đánh giá';
      const cause = effect.before === 'rej' ? effect.rules.join(', ') : 'theo lần chạy';
      const change = `IQC ${runLabel(effect)} M${effect.level} lô ${effect.lot} chuyển từ bị loại (${cause}) sang ${after} khi bắt đầu chuỗi mới.`;
      if (dossier.source === 'iqc' && !effect.recordId) warnings.push({ code: `rerun-cut-${effect.pointId}`, message: `${change} Đối chiếu và ghi căn cứ trong hồ sơ này trước khi xác nhận.` });
      else if (!effect.recordId) result.problems.push({ code: 'rerun-unrecorded-failure', message: `${change} Lập hoặc bổ sung hồ sơ IQC cho lần bị loại trước khi xác nhận.` });
      else warnings.push({ code: `rerun-linked-failure-${effect.pointId}`, message: `${change} Đã ghi nhận trong hồ sơ ${effect.nceId}.` });
    }
    result.ok = !result.problems.length;
    const evidenceKey = evidenceFingerprint({ snapshot, warnings, cutFingerprint });
    return { snapshot, result, warnings, additions, changes, effects, cutFingerprint, reference, evidenceKey };
  }

  /** Mốc bắt đầu lại chỉ có thể đổi kết luận từ lần chạy đó trở đi, kể cả ở
   * kỳ khoá nằm sau tháng chứa mốc. Xem trước và cho phép dùng chung. */
  function cutInLockedPeriod(testId: string, run: NceRunKey): string {
    const dates = db.prepare('SELECT DISTINCT date FROM qc_points WHERE test_id=? AND date>=?').all(testId, run.date) as { date: string }[];
    return isDateInLockedPeriod(db, run.date) || dates.some(row => isDateInLockedPeriod(db, row.date))
      ? 'Mốc bắt đầu lại QC ảnh hưởng dữ liệu thuộc kỳ đã khoá. Cần người có thẩm quyền mở khoá và rà soát trước.' : '';
  }

  function previewNceRelease(input: unknown): IpcResult<NceReleasePreview> {
    const data = objectInput(objectInput(input).data);
    const loaded = load(cleanId(data.id));
    if (!loaded) return fail('not-found', 'Không tìm thấy hồ sơ.');
    if (!loaded.dossier.testId) return fail('no-test', 'Hồ sơ không gắn xét nghiệm nên không có lần chạy QC để xác minh.');
    const run = runKeyInput(data.rerun);
    if (!run) return fail('invalid-rerun', 'Chọn lần chạy QC để đánh giá.');
    const { snapshot, result, warnings, cutFingerprint, evidenceKey } = checkCandidate(loaded.dossier, run, String(data.lotChangeNote ?? ''));
    const locked = result.ok && cutInLockedPeriod(loaded.dossier.testId, run);
    if (locked) {
      result.ok = false;
      result.problems.push({ code: 'period-locked', message: locked });
    }
    const impactProblems = ncePatientImpactCoverageMissing(loaded.dossier.patientImpacts.at(-1), suspectOf(loaded.dossier, run));
    return { ok: true, data: {
      ok: result.ok, problems: result.problems, lot_changed_levels: result.lotChangedLevels, warnings, impact_problems: impactProblems,
      points: previewPoints(nceRunMembers(snapshot)), cut_fingerprint: cutFingerprint, evidence_key: evidenceKey,
    } };
  }

  // Khung ghi dùng chung

  // row_version không tăng khi kết nối khác sửa QC. Chặn cả khoảng ngắn
  // từ lúc đọc dữ liệu để kiểm tra đến lúc bắt đầu ghi SQLite.
  type EditableRecord = NceLoaded & { readVersion: number };
  /** Nạp hồ sơ, kiểm phiên bản và (nếu có) thao tác được phép ở trạng thái hiện tại. */
  function open(data: Record<string, unknown>, operation: NceEditOperation | null): { loaded: EditableRecord; version: number } | IpcResult<never> {
    const id = cleanId(data.id);
    if (!id) return fail('missing-id', 'Thiếu mã hồ sơ.');
    const readVersion = dataVersion(db);
    const loaded = load(id);
    if (!loaded) return fail('not-found', 'Không tìm thấy hồ sơ.');
    const version = Number(data.expectedVersion);
    if (!Number.isInteger(version) || version !== loaded.row.row_version) return fail('stale', 'Hồ sơ vừa được người khác cập nhật; hãy tải lại trước khi sửa.');
    if (operation && !canDoNceOperation(loaded.row.status, operation)) return fail('status', 'Trạng thái hiện tại của hồ sơ không cho phép thao tác này.');
    return { loaded: { ...loaded, readVersion }, version };
  }
  const isFailure = (value: unknown): value is IpcResult<never> => !!value && typeof value === 'object' && 'ok' in value;

  /** Ghi phần chung của mọi lệnh sửa: cập nhật bản ghi + tăng phiên bản, nhật
   * ký và lời báo đổi. `extra` ghi các bảng con trong cùng transaction. */
  function commitEdit(w: WriteSteps, loaded: EditableRecord, version: number, audit: [string, string], columns: Record<string, string | number | null>, extra?: (tx: WriteTx, now: string) => void, tables: string[] = ['nce_records']): IpcResult<NceDossierView> {
    const now = nowIso();
    w.commit((tx) => {
      checkEditVersion(String(loaded.readVersion), String(dataVersion(db)));
      if (!updateNceRecord(db, loaded.row.id, version, now, columns)) throw new Error('Hồ sơ vừa được người khác cập nhật.');
      extra?.(tx, now);
      tx.audit(audit[0], `${loaded.row.nce_id}: ${audit[1]}`, loaded.row.test_id || '');
      const testId = typeof columns.test_id === 'string' ? columns.test_id : loaded.row.test_id;
      tx.changed(tables, testId ? [testId] : []);
    });
    return { ok: true, data: view(load(loaded.row.id)!, w.actor) };
  }

  // Tạo hồ sơ

  const createNce = writeCommand(db, 'createNce', 'write', (w, input: unknown): IpcResult<NceDossierView> => {
    const readVersion = dataVersion(db);
    const today = isoLocalDate();
    const raw = objectInput(objectInput(input).data);
    let eqaEvidence: ReturnType<typeof eqa.getEqaCorrectiveEvidence> | null = null;
    if (raw.eqaResultId !== undefined) {
      if (raw.source !== 'eqa') return fail('eqa-source', 'Kết quả ngoại kiểm chỉ gắn vào hồ sơ nguồn ngoại kiểm.');
      try { eqaEvidence = eqa.getEqaCorrectiveEvidence({ resultId: raw.eqaResultId, runDate: raw.eqaRunDate }); }
      catch (error) { return fail('eqa-result', error instanceof Error ? error.message : 'Không đọc được kết quả ngoại kiểm.'); }
      if (raw.expectedEqaFingerprint !== eqaEvidence.fingerprint) return fail('eqa-stale', 'Báo cáo ngoại kiểm đã thay đổi. Tải lại căn cứ trước khi lập hồ sơ.');
      if (!eqaEvidence.reasons.length) return fail('eqa-no-trigger', 'Kết quả này chưa có cảnh báo hoặc tín hiệu cần điều tra.');
      const dateProblem = eqaDetectionProblem(eqaEvidence.run_date, String(raw.detectedAt ?? '').trim());
      if (dateProblem) return fail('eqa-run-date', dateProblem);
      const existing = readEqaRecordLinks(db).linkOf(eqaEvidence.round, eqaEvidence.result);
      if (existing) return fail('eqa-has-record', existing.own
        ? `Kết quả này đã thuộc hồ sơ ${existing.code}. Mở hồ sơ hiện có để tiếp tục xử lý.`
        : `Tín hiệu qua nhiều đợt của mẫu này đã được xem xét chung trong hồ sơ ${existing.code}. Mở hồ sơ hiện có để tiếp tục xử lý.`);
    }
    const checked = validateNceCreate({ ...raw, ...(eqaEvidence ? { testId: eqaEvidence.result.test_id, phase: 'exam' } : {}) }, today);
    if (!checked.ok) return fail(checked.code, checked.message);
    const draft = checked.data;
    const scoped = ['instrument', 'reagent', 'calibration'].includes(draft.source);
    const scope = scoped ? instrumentScope(db, draft.testId, raw.instrumentId, raw.testIds) : null;
    if (scoped) {
      if (!scope) return fail('instrument-scope', 'Chọn đúng máy và các xét nghiệm thuộc cùng máy.');
      draft.testId = scope.tests[0]?.id ?? null;
      if (needsTestScope(draft.source, draft.holdResults) && !draft.testId) {
        return fail('missing-scope', 'Đã dừng/giữ kết quả thì chọn máy và ít nhất một xét nghiệm bị ảnh hưởng.');
      }
      if (draft.source !== 'instrument' && typeof raw.lotNo === 'string' && raw.lotNo.trim()) scope.lot_no = raw.lotNo.trim().slice(0, 120);
    }
    if (!activeWriter(draft.ownerUserId)) return fail('invalid-owner', 'Người phụ trách phải là tài khoản đang hoạt động có quyền ghi.');
    if (draft.testId && !db.prepare('SELECT 1 FROM tests WHERE id=?').get(draft.testId)) return fail('test-not-found', 'Không tìm thấy xét nghiệm.');
    let snapshot: NceRunSnapshot | null = null;
    let supplementOf: string | undefined;
    if (draft.trigger && draft.testId) {
      snapshot = nceFailureSnapshot(db, draft.testId, draft.trigger);
      const missing = nceTriggerMissing(snapshot);
      if (missing.length) return fail(missing[0].code, missing[0].message);
      const owner = recordOfRun(db, draft.testId, draft.trigger.date, draft.trigger.runId, nceRejectedRunMembers(snapshot).map(({ point }) => point.pointId));
      if (owner) return fail('run-has-record', `Lần chạy này đã thuộc hồ sơ ${owner.nce_id}.`);
      supplementOf = recordOfRun(db, draft.testId, draft.trigger.date, draft.trigger.runId)?.nce_id;
      if (supplementOf) {
        const { testId, date, runId } = snapshot;
        snapshot.supplementalPointIds = nceRejectedRunMembers(snapshot).map(({ point }) => point.pointId)
          .filter(id => !recordOfRun(db, testId, date, runId, [id]));
      }
      const prior = activeNceContaining(db, draft.testId, draft.trigger);
      if (prior && !supplementOf) return fail('attach-prior-failure', `Lần QC này thuộc khoảng sự cố của ${prior.nce_id}. ${prior.status === 'pending_approval' ? 'Trả hồ sơ về bước xử lý rồi gắn lần QC từ hàng chờ.' : 'Gắn lần QC từ hàng chờ và đánh giá lại.'}`);
    }
    const id = uid(), now = nowIso(), nceId = nextNceId(db, today);
    const errorClass = snapshot ? nceErrorClass([{ role: 'trigger', snapshot }]) : '';
    w.commit((tx) => {
      checkEditVersion(String(readVersion), String(dataVersion(db)));
      insertNceRecord(db, {
        id, nceId, source: draft.source, phase: draft.phase, testId: draft.testId, detectedAt: draft.detectedAt,
        description: draft.description, correction: draft.correction, holdResults: draft.holdResults,
        ownerUserId: draft.ownerUserId, dueDate: draft.dueDate || defaultNceDueDate(draft.detectedAt, '', config()),
        errorClass, checklistJson: JSON.stringify(emptyChecklist(draft.source, !!eqaEvidence)),
      }, w.actor, now);
      if (eqaEvidence) db.prepare("UPDATE nce_records SET eqa_result_id=?,eqa_source_key=?,eqa_snapshot_json=?,tier='capa',due_date=? WHERE id=?")
        .run(eqaEvidence.result.id, eqaNceSourceKey(eqaEvidence), JSON.stringify(eqaEvidence), draft.dueDate || defaultNceDueDate(draft.detectedAt, 'capa', config()), id);
      if (scope) db.prepare('UPDATE nce_records SET instrument_scope_json=? WHERE id=?').run(JSON.stringify(scope), id);
      if (draft.dueDate) insertNceRevision(db, id, { dueDateSource: [null, 'manual'] }, w.actor, now);
      if (snapshot) insertNceRun(db, id, 'trigger', snapshot, w.actor, now);
      if (supplementOf) insertNceRevision(db, id, { supplements: supplementOf }, w.actor, now);
      tx.audit('Tạo hồ sơ NCE', `Mở hồ sơ ${nceId}${snapshot ? ` · lần chạy ${runLabel(snapshot)}` : ''}`, draft.testId || '');
      tx.changed(['nce_records'], scope ? scope.tests.map(test => test.id) : draft.testId ? [draft.testId] : []);
    });
    return { ok: true, data: view(load(id)!, w.actor) };
  });

  const attachNceRun = writeCommand(db, 'attachNceRun', 'write', (w, input: unknown): IpcResult<NceDossierView> => {
    const data = objectInput(objectInput(input).data);
    const opened = open(data, null); if (isFailure(opened)) return opened;
    const { loaded, version } = opened, { dossier } = loaded;
    if (dossier.source !== 'iqc' || !dossier.testId) return fail('not-iqc', 'Chỉ gắn lần chạy QC vào hồ sơ nội kiểm.');
    const run = runKeyInput(data.run);
    if (!run) return fail('invalid-run', 'Lần chạy không hợp lệ.');
    const late = canDoNceOperation(dossier.status, 'attachPriorFailure');
    if (!canDoNceOperation(dossier.status, 'attachRun') && !late) return fail('status', 'Hồ sơ không còn ở trạng thái cho phép gắn lần chạy.');
    if (late && (!dossier.release?.rerun || compareRun(run, dossier.release.rerun) >= 0)) return fail('run-after-release', 'Chỉ bổ sung lần hỏng trước lần QC xác minh đã chốt.');
    if (data.entryCorrection !== undefined) {
      const allowed = canReleaseNce(actorLike(w.actor)); if (!allowed.ok) return fail(allowed.code, allowed.message);
      const request = objectInput(data.entryCorrection);
      const reason = typeof request.reason === 'string' ? request.reason.trim().slice(0, 2000) : '';
      if (reason.length < 10) return fail('correction-reason', 'Ghi căn cứ đính chính lần QC nhập nhầm (ít nhất 10 ký tự).');
      const repeat = loaded.repeatReviews?.find(p => !p.corrected && p.run.date === run.date && p.run.runId === run.runId);
      if (!repeat || request.fingerprint !== repeat.fingerprint) return fail('stale', 'Không còn đủ căn cứ đính chính lần QC nhập nhầm. Đối chiếu lại các điểm đã huỷ và điểm thay thế.');
      return commitEdit(w, loaded, version, ['Đính chính lần QC nhập nhầm', `${runLabel(run)} · ${reason}`], {},
        (_tx, now) => insertNceRevision(db, loaded.row.id, { repeatCorrection: [null, { ...run, reason, levels: repeat.levels, fingerprint: repeat.fingerprint }] }, w.actor, now));
    }
    const trigger = dossier.runs.find((r) => r.role === 'trigger')?.snapshot;
    if (data.confirmTrigger !== undefined) {
      if (!trigger || compareRun(run, trigger) !== 0) return fail('invalid-run', 'Chỉ bổ sung mức vào đúng lần khởi đầu.');
      const additions = nceTriggerAdditions(db, trigger);
      if (!additions.length || data.confirmTrigger !== evidenceFingerprint(additions)) return fail('stale', 'Bằng chứng QC đã thay đổi. Tải lại hồ sơ để đối chiếu.');
      return commitEdit(w, loaded, version, ['Bổ sung mức vào lần khởi đầu NCE', `${runLabel(run)} · ${additions.map(p => `M${p.level} lô ${p.lot}`).join(', ')}`], {},
        (_tx, now) => extendNceTrigger(db, loaded.row.id, trigger, additions, w.actor, now));
    }
    if (trigger && compareRun(run, trigger) <= 0) return fail('run-before-trigger', 'Chỉ gắn lần chạy bị loại SAU lần chạy khởi đầu.');
    const snapshot = nceFailureSnapshot(db, dossier.testId, run);
    if (late || dossier.technicalAssessments.length || dossier.patientImpacts.length) snapshot.lateEvidence = true;
    const missing = nceTriggerMissing(snapshot);
    if (missing.length) return fail(missing[0].code, missing[0].message);
    const owner = recordOfRun(db, dossier.testId, run.date, run.runId, nceRejectedRunMembers(snapshot).map(({ point }) => point.pointId));
    if (owner) return fail('run-has-record', `Lần chạy này đã thuộc hồ sơ ${owner.nce_id}.`);
    const supplementOf = recordOfRun(db, dossier.testId, run.date, run.runId)?.nce_id;
    return commitEdit(w, loaded, version, ['Gắn lần chạy vào NCE', `lần chạy ${runLabel(run)} bị loại`], {}, (_tx, now) => {
      insertNceRun(db, loaded.row.id, 'repeat_reject', snapshot, w.actor, now);
      if (supplementOf) insertNceRevision(db, loaded.row.id, { supplements: supplementOf }, w.actor, now);
    });
  });

  // Sửa nội dung

  const updateNce = writeCommand(db, 'updateNce', 'write', (w, input: unknown): IpcResult<NceDossierView> => {
    const data = objectInput(objectInput(input).data);
    // Đính chính ngày cần quyền release và không đi chung patch nội dung:
    // không cho máy trạm vượt cổng bằng cách tự gửi trường ngày trong patch.
    if (Object.hasOwn(data, 'detectedAtCorrection')) {
      const permission = canReleaseNce(actorLike(w.actor));
      if (!permission.ok) return fail(permission.code, permission.message);
      const opened = open(data, null); if (isFailure(opened)) return opened;
      const { loaded, version } = opened;
      if (Object.keys(objectInput(data.patch)).length) return fail('mixed-date-correction', 'Đính chính ngày phải được lưu riêng với các sửa đổi nội dung.');
      if (loaded.row.suspended) return fail('status', 'Không đính chính ngày phát hiện sau khi đã cho hoạt động trở lại.');
      const checked = prepareNceDetectedAtCorrection(data.detectedAtCorrection, loaded.dossier, loaded.row.created_at, isoLocalDate());
      if (!checked.ok) return fail(checked.code, checked.message);
      if (loaded.row.eqa_result_id) {
        let runDate: unknown;
        try { runDate = JSON.parse(loaded.row.eqa_snapshot_json)?.run_date; } catch { runDate = null; }
        const dateProblem = eqaDetectionProblem(runDate, checked.data.detectedAt);
        if (dateProblem) return fail('eqa-run-date', dateProblem);
      }
      if (checked.data.detectedAt === loaded.row.detected_at) return w.noChange(view(loaded, w.actor));
      const changes = { detectedAt: [loaded.row.detected_at, checked.data.detectedAt], dateCorrectionReason: [null, checked.data.reason] };
      return commitEdit(w, loaded, version, ['Đính chính ngày phát hiện NCE', `${loaded.row.detected_at} → ${checked.data.detectedAt}; căn cứ: ${checked.data.reason}`], { detected_at: checked.data.detectedAt },
        (_tx, now) => insertNceRevision(db, loaded.row.id, changes, w.actor, now));
    }
    const opened = open(data, 'update'); if (isFailure(opened)) return opened;
    const { loaded, version } = opened;
    if (data.assignTestIds !== undefined) {
      const { row } = loaded;
      if (!canAssignTests(row) || Object.keys(objectInput(data.patch)).length) {
        return fail('assign-scope', 'Chỉ gắn bổ sung cho hồ sơ ngoại kiểm lập tay, thiết bị, hoá chất hoặc hiệu chuẩn chưa có xét nghiệm.');
      }
      // Giữ máy và số lô đã ghi lúc lập, chỉ thêm xét nghiệm thuộc máy đó.
      const prior = parseScope(row.instrument_scope_json);
      const scope = instrumentScope(db, null, prior?.instrument_id || undefined, data.assignTestIds);
      if (!scope?.tests.length || (row.source === 'eqa' && scope.tests.length > 1)) return fail('test-not-found', 'Chọn xét nghiệm cần xác minh thuộc cùng một máy.');
      if (prior?.lot_no) scope.lot_no = prior.lot_no;
      const eqaManual = row.source === 'eqa';
      return commitEdit(w, loaded, version, [eqaManual ? 'Gắn xét nghiệm cho ngoại kiểm' : 'Gắn xét nghiệm bị ảnh hưởng', scope.tests.map(t => t.name).join(', ')],
        { test_id: scope.tests[0].id, ...(eqaManual ? {} : { instrument_scope_json: JSON.stringify(scope) }) },
        (_tx, now) => insertNceRevision(db, row.id, eqaManual ? { eqaTest: [null, scope.tests[0]] } : { scopeTests: [null, scope.tests] }, w.actor, now));
    }
    const patch = prepareNcePatch(data.patch, loaded.dossier);
    if (!patch.ok) return fail(patch.code, patch.message);
    if (patch.data.ownerUserId !== undefined && !activeWriter(patch.data.ownerUserId)) return fail('invalid-owner', 'Người phụ trách phải là tài khoản đang hoạt động có quyền ghi.');
    // Hồ sơ lập với hạn mặc định của tầng xử lý nhanh; chuyển sang CAPA mà hạn
    // chưa được ai sửa thì dời theo hạn CAPA trong Cài đặt. Hạn đã chỉnh tay
    // thì giữ nguyên, và không bao giờ tự rút ngắn hạn.
    const { dossier: current } = loaded;
    if (['riskSeverity', 'riskProbability', 'riskLevel', 'tier'].some(field => Object.hasOwn(patch.data, field))) {
      const next = { ...current, ...patch.data };
      const problem = riskClassificationProblem(current.riskMatrix, next.riskSeverity, next.riskProbability, next.riskLevel);
      if (problem) return fail('risk-matrix', problem);
      if (next.riskSeverity === 5 && next.riskProbability === 5 && next.tier === 'low') {
        return fail('tier-capa-required', 'Điểm nguy cơ tối đa 5 × 5 không được xử lý nhanh. Chọn tầng CAPA.');
      }
    }
    const explicitDue = patch.data.dueDate !== undefined;
    if (patch.data.tier === 'capa' && current.tier !== 'capa' && !explicitDue && !loaded.manualDueDate
      && current.dueDate === defaultNceDueDate(current.detectedAt, current.tier || '', config())) {
      const capaDue = defaultNceDueDate(current.detectedAt, 'capa', config());
      if (capaDue > current.dueDate) patch.data.dueDate = capaDue;
    }
    const changes = nceFieldChanges(editableOf(loaded.dossier, loaded.row.phase), patch.data);
    if (!Object.keys(changes).length) return w.noChange(view(loaded, w.actor));
    const downgrade = !!changes.tier && patch.data.tier !== 'capa';
    const correctCapa = downgrade && current.tier === 'capa' && !current.effectivenessReviews.length;
    if (downgrade && (current.tier === 'capa' || current.effectivenessReviews.length)) {
      if (patch.data.tier !== 'low') return fail('invalid-tier', 'Chọn tầng xử lý thay thế khi chuyển khỏi CAPA.');
      const next = { ...current, ...patch.data };
      if (current.effectivenessReviews.length) {
        const problems = nceEffectivenessMissing(next);
        if (problems.length) return fail('tier-capa-required', problems[0].message);
      }
      const trigger = nceCapaTriggers(next)[0];
      if (trigger) return fail('tier-capa-required', 'Hồ sơ cần CAPA vì ' + trigger.message + '.');
      if (correctCapa) {
        const allowed = canReleaseNce(actorLike(w.actor));
        if (!allowed.ok) return fail(allowed.code, allowed.message);
        if (current.actions.some(a => a.kind === 'corrective' && a.status !== 'cancelled')) {
          return fail('tier-capa-required', 'Đã có hành động khắc phục. Hoàn tất và đánh giá hiệu lực trước khi chuyển tầng.');
        }
        if (textLength(next.tierReason) < 10) return fail('tier-reason', 'Ghi lý do đính chính việc mở nhầm CAPA (ít nhất 10 ký tự).');
        if (data.confirmCapaCorrection !== true) return fail('confirm-capa-correction', 'Cần xác nhận đính chính việc mở nhầm CAPA.');
      }
    }
    const reconfirm = current.source === 'iqc' && current.status === 'released' && !!(changes.holdResults || changes.containmentNote || changes.correction);
    const reviewFindings = current.status === 'released' && !!changes.checklist
      && changedReleaseFindings(current.source, current.checklist, patch.data.checklist, current.eqaLinked).length > 0;
    if (reconfirm || reviewFindings) {
      const allowed = canReleaseNce(actorLike(w.actor));
      if (!allowed.ok) return fail(allowed.code, allowed.message);
    }
    if (reconfirm) {
      const problem = iqcContainmentMissing({ ...current, ...patch.data })[0];
      if (problem) return fail(problem.code, problem.message);
      if (data.confirmContainment !== true) return fail('confirm-containment', 'Xác nhận lại căn cứ dừng, giữ kết quả và xử lý tức thời đã thay đổi.');
    }
    const changedPatch = Object.fromEntries(Object.keys(changes).map((key) => [key, patch.data[key as keyof typeof patch.data]]));
    if (changes.dueDate) changes.dueDateSource = [loaded.manualDueDate ? 'manual' : 'auto', explicitDue ? 'manual' : 'auto'];
    if (reconfirm) changes.confirmContainment = [null, true];
    if (correctCapa) changes.confirmCapaCorrection = [null, patch.data.tierReason ?? current.tierReason];
    if (reviewFindings) {
      const reason = typeof data.confirmChecklist === 'string' ? data.confirmChecklist.trim().slice(0, 2000) : '';
      if (reason.length < 10) return fail('confirm-checklist', 'Đánh giá lại tác động của bất thường và ghi căn cứ tiếp tục hoạt động (ít nhất 10 ký tự).');
      changes.confirmChecklist = [null, reason];
    }
    const columns = columnsOfPatch(changedPatch);
    if (changes.ownerUserId && patch.data.ownerUserId) {
      columns.owner_name_snapshot = nceOwnerName(db, patch.data.ownerUserId);
      changes.ownerName = [loaded.row.owner_name, columns.owner_name_snapshot];
    }
    return commitEdit(w, loaded, version, ['Cập nhật hồ sơ NCE', `sửa ${Object.keys(changes).join(', ')}`], columns,
      (_tx, now) => insertNceRevision(db, loaded.row.id, changes, w.actor, now));
  });

  // Hành động khắc phục

  function actionOf(loaded: NceLoaded, actionId: unknown) {
    return loaded.actions.find((action) => action.id === cleanId(actionId));
  }

  const addNceAction = writeCommand(db, 'addNceAction', 'write', (w, input: unknown): IpcResult<NceDossierView> => {
    const data = objectInput(objectInput(input).data);
    const opened = open(data, 'addAction'); if (isFailure(opened)) return opened;
    const { loaded, version } = opened;
    const draft = validateNceActionDraft(data.action, loaded.dossier.detectedAt);
    if (!draft.ok) return fail(draft.code, draft.message);
    if (!activeWriter(draft.data.ownerUserId)) return fail('invalid-owner', 'Người chịu trách nhiệm phải là tài khoản đang hoạt động có quyền ghi.');
    const actionId = uid();
    return commitEdit(w, loaded, version, ['Thêm hành động NCE', draft.data.description.slice(0, 120)], {}, (_tx, now) => {
      const ownerName = nceOwnerName(db, draft.data.ownerUserId);
      db.prepare(`INSERT INTO nce_actions(id,nce_record_id,kind,description,owner_user_id,owner_name_snapshot,due_date,status,created_at,created_by_user_id)
        VALUES (?,?,?,?,?,?,?,'open',?,?)`).run(actionId, loaded.row.id, draft.data.kind, draft.data.description, draft.data.ownerUserId, ownerName, draft.data.dueDate, now, w.actor.userId);
      insertNceRevision(db, loaded.row.id, { [`action:${actionId}`]: [null, { ...draft.data, ownerName }] }, w.actor, now);
    });
  });

  const updateNceAction = writeCommand(db, 'updateNceAction', 'write', (w, input: unknown): IpcResult<NceDossierView> => {
    const data = objectInput(objectInput(input).data);
    const opened = open(data, 'updateAction'); if (isFailure(opened)) return opened;
    const { loaded, version } = opened;
    const action = actionOf(loaded, data.actionId);
    if (!action) return fail('action-not-found', 'Không tìm thấy hành động.');
    if (action.status !== 'open') return fail('action-not-open', 'Chỉ sửa được hành động chưa hoàn thành.');
    const draft = validateNceActionDraft(data.action, loaded.dossier.detectedAt);
    if (!draft.ok) return fail(draft.code, draft.message);
    if (!activeWriter(draft.data.ownerUserId)) return fail('invalid-owner', 'Người chịu trách nhiệm phải là tài khoản đang hoạt động có quyền ghi.');
    const before = { kind: action.kind, description: action.description, ownerUserId: action.owner_user_id, dueDate: action.due_date };
    if (JSON.stringify(before) === JSON.stringify(draft.data)) return w.noChange(view(loaded, w.actor));
    return commitEdit(w, loaded, version, ['Sửa hành động NCE', draft.data.description.slice(0, 120)], {}, (_tx, now) => {
      const ownerName = action.owner_user_id === draft.data.ownerUserId ? action.owner_name : nceOwnerName(db, draft.data.ownerUserId);
      db.prepare('UPDATE nce_actions SET kind=?, description=?, owner_user_id=?, owner_name_snapshot=?, due_date=? WHERE id=?')
        .run(draft.data.kind, draft.data.description, draft.data.ownerUserId, ownerName, draft.data.dueDate, action.id);
      insertNceRevision(db, loaded.row.id, { [`action:${action.id}`]: [{ ...before, ownerName: action.owner_name }, { ...draft.data, ownerName }] }, w.actor, now);
    });
  });

  const completeNceAction = writeCommand(db, 'completeNceAction', 'write', (w, input: unknown): IpcResult<NceDossierView> => {
    const data = objectInput(objectInput(input).data);
    const opened = open(data, 'completeAction'); if (isFailure(opened)) return opened;
    const { loaded, version } = opened;
    const action = actionOf(loaded, data.actionId);
    if (!action) return fail('action-not-found', 'Không tìm thấy hành động.');
    if (data.correction !== undefined) {
      const authority = canReleaseNce(actorLike(w.actor));
      if (!authority.ok) return fail(authority.code, authority.message);
      const checked = validateCompletionCorrection(action.status, data, loaded.dossier.detectedAt, isoLocalDate());
      if (!checked.ok) return fail(checked.code, checked.message);
      const { completion, reason } = checked.data;
      if (completion && completion.doneAt === action.done_at && completion.evidence === action.evidence) {
        return fail('action-unchanged', 'Ngày và bằng chứng chưa thay đổi.');
      }
      const before = { description: action.description, doneAt: action.done_at, evidence: action.evidence, doneByUserId: action.done_by_user_id, doneByName: action.done_by_name };
      return commitEdit(w, loaded, version, [completion ? 'Đính chính hành động NCE' : 'Mở lại hành động NCE', reason], {}, (_tx, now) => {
        if (completion) {
          db.prepare('UPDATE nce_actions SET done_at=?, evidence=? WHERE id=?').run(completion.doneAt, completion.evidence, action.id);
        } else {
          db.prepare("UPDATE nce_actions SET status='open', done_at='', done_by_user_id='', done_by_name='', evidence='' WHERE id=?").run(action.id);
        }
        insertNceRevision(db, loaded.row.id, { [`action:${action.id}:amend`]: [before, { completion, reason }] }, w.actor, now);
      });
    }
    const done = validateNceActionCompletion({ status: action.status }, data, loaded.dossier.detectedAt, isoLocalDate());
    if (!done.ok) return fail(done.code, done.message);
    return commitEdit(w, loaded, version, ['Hoàn thành hành động NCE', `${action.description.slice(0, 100)} · ${done.data.doneAt}`], {}, (_tx, now) => {
      db.prepare("UPDATE nce_actions SET status='done', done_at=?, done_by_user_id=?, done_by_name=?, evidence=? WHERE id=?")
        .run(done.data.doneAt, w.actor.userId, w.actor.name || w.actor.username, done.data.evidence, action.id);
      insertNceRevision(db, loaded.row.id, { [`action:${action.id}:done`]: [null, done.data] }, w.actor, now);
    });
  });

  const cancelNceAction = writeCommand(db, 'cancelNceAction', 'write', (w, input: unknown): IpcResult<NceDossierView> => {
    const data = objectInput(objectInput(input).data);
    const opened = open(data, 'cancelAction'); if (isFailure(opened)) return opened;
    const { loaded, version } = opened;
    const action = actionOf(loaded, data.actionId);
    if (!action) return fail('action-not-found', 'Không tìm thấy hành động.');
    const checked = validateNceActionCancel({ status: action.status }, data.reason);
    if (!checked.ok) return fail(checked.code, checked.message);
    return commitEdit(w, loaded, version, ['Huỷ hành động NCE', `${action.description.slice(0, 100)} · lý do: ${checked.data.reason}`], {}, (_tx, now) => {
      db.prepare("UPDATE nce_actions SET status='cancelled', cancel_reason=? WHERE id=?").run(checked.data.reason, action.id);
      insertNceRevision(db, loaded.row.id, { [`action:${action.id}:cancel`]: [null, checked.data.reason] }, w.actor, now);
    });
  });

  // Quyết định

  const recordNceTechnicalAssessment = writeCommand(db, 'recordNceTechnicalAssessment', 'write', (w, input: unknown): IpcResult<NceDossierView> => {
    const data = objectInput(objectInput(input).data);
    const opened = open(data, 'recordTechnicalAssessment'); if (isFailure(opened)) return opened;
    const { loaded, version } = opened;
    const previous = loaded.technicalDraft?.assessment ?? null;
    const suspect = suspectOf(loaded.dossier);
    const prefill = suspect ? technicalPrefillOf(loaded.dossier, suspect.onset) : null;
    if (data.draft === true) {
      const draft = validateTechnicalDraft(data.assessment, loaded.dossier.source);
      if (!draft.ok) return fail(draft.code, draft.message);
      // Giữ khoá cũ khi người dùng lưu tiếp nháp đang dở sau khi nguồn đổi.
      draft.data.evidenceKey ||= previous?.evidenceKey || prefill?.evidenceKey;
      return commitEdit(w, loaded, version, ['Lưu nháp xác minh kỹ thuật IQC', 'Chưa ghi đánh giá'], {},
        (_tx, now) => insertNceRevision(db, loaded.row.id, { technicalDraft: [previous, draft.data] }, w.actor, now));
    }
    const assessment = validateNceTechnicalAssessment(data.assessment, loaded.dossier, {
      prefill, errorClass: loaded.row.error_class,
    });
    if (!assessment.ok) return fail(assessment.code, assessment.message);
    // Quyết định cho chạy lại không thể xác nhận trước một bản SOP thay thế mới.
    const reviewAgain = assessment.data.metricMode === 'new_lot' || loaded.dossier.technicalAssessments.at(-1)?.metricMode === 'new_lot';
    const suspend = assessment.data.controlStatus !== 'controlled' || reviewAgain ? transitionTo(loaded, 'suspend') : null;
    const prior = loaded.dossier.release?.rerun;
    if (!suspend && loaded.row.status === 'released' && prior && assessment.data.verificationEnd && compareRun(assessment.data.verificationEnd, prior) > 0) {
      return fail('technical-verification', 'Nhóm xác minh kết thúc sau lần QC đã cho hoạt động trở lại. Chọn lại nhóm dùng làm căn cứ tại thời điểm quyết định.');
    }
    const latest = suspend && loaded.dossier.testId ? nceLatestRun(db, loaded.dossier.testId) : null;
    const after = latest && (!prior || compareRun(latest, prior) > 0) ? latest : prior;
    const lateEvidenceCount = (loaded.dossier.lateEvidenceCount ?? 0) + (suspend ? 1 : 0);
    return commitEdit(w, loaded, version,
      [suspend ? 'Tạm dừng lại sau xác minh kỹ thuật IQC' : 'Xác minh kỹ thuật IQC', `${assessment.data.errorNature} · ${assessment.data.technicalSignal}`],
      suspend ? { status: suspend } : {},
      (_tx, now) => {
        insertNceDecision(db, loaded.row.id, 'technical_assessment', { ...assessment.data, lateEvidenceCount }, w.actor, now);
        if (suspend) insertNceRevision(db, loaded.row.id, { serviceSuspension: [prior, { after, reason: assessment.data.technicalConclusion,
          controlStatus: assessment.data.controlStatus }] }, w.actor, now);
        if (previous) insertNceRevision(db, loaded.row.id, { technicalDraft: [previous, null] }, w.actor, now);
      });
  });

  const recordNcePatientImpact = writeCommand(db, 'recordNcePatientImpact', 'write', (w, input: unknown): IpcResult<NceDossierView> => {
    const data = objectInput(objectInput(input).data);
    const opened = open(data, 'recordPatientImpact'); if (isFailure(opened)) return opened;
    const { loaded, version } = opened;
    const allowed = canReleaseNce(actorLike(w.actor));
    if (!allowed.ok) return fail('forbidden-patient-impact', 'Quyết định ảnh hưởng kết quả bệnh nhân cần người có thẩm quyền (quyền nce.release).');
    const impact = validateNcePatientImpact(data.impact, loaded.dossier.source, loaded.dossier, true);
    if (!impact.ok) return fail(impact.code, impact.message);
    const correction = validateImpactCorrection(objectInput(data.impact), loaded.dossier.patientImpacts);
    if (!correction.ok) return fail(correction.code, correction.message);
    // Main tự chụp phạm vi đã rà soát; không nhận khoảng do client gửi.
    const suspect = suspectOf(loaded.dossier);
    if (data.impactScopeKey !== impactScopeKey(loaded.dossier, suspect)) {
      return fail('impact-scope-changed', 'Phạm vi hoặc bằng chứng QC đã thay đổi. Rà soát lại trước khi ghi quyết định ảnh hưởng bệnh nhân.');
    }
    const coverage = suspect && loaded.dossier.testId ? ncePatientImpactCoverage(suspect, nceLatestRun(db, loaded.dossier.testId)) : null;
    return commitEdit(w, loaded, version, ['Đánh giá ảnh hưởng bệnh nhân NCE', coverage ? `${impact.data.outcome} · tới ${runLabel(coverage.through)}` : impact.data.outcome], {},
      (_tx, now) => insertNceDecision(db, loaded.row.id, 'patient_impact', { ...impact.data, ...correction.data, coverage, lateEvidenceCount: loaded.dossier.lateEvidenceCount }, w.actor, now));
  });

  const reviewNceEffectiveness = writeCommand(db, 'reviewNceEffectiveness', 'write', (w, input: unknown): IpcResult<NceDossierView> => {
    const data = objectInput(objectInput(input).data);
    const opened = open(data, 'reviewEffectiveness'); if (isFailure(opened)) return opened;
    const { loaded, version } = opened;
    const review = validateNceEffectivenessReview(data.review, loaded.dossier, isoLocalDate());
    if (!review.ok) return fail(review.code, review.message);
    const { verifiedOn: verified } = loaded.dossier;
    if (review.data.result === 'effective' && verified && review.data.reviewedAt < verified) {
      return fail('effectiveness-before-verification', loaded.dossier.source === 'iqc' ? 'Ngày kết luận hiệu quả phải từ ngày QC xác minh cho hoạt động trở lại.'
        : `Ngày kết luận hiệu quả phải từ ngày sửa xong và QC xác minh gần nhất (${viDate(verified)}).`);
    }
    if (review.data.result === 'effective' && loaded.dossier.source === 'iqc') {
      const findings = (loaded.dossier.capaFindings ?? []).filter(run => run.date <= review.data.reviewedAt);
      const input = objectInput(data.review);
      const reason = typeof input.qcReason === 'string' ? input.qcReason.trim().slice(0, 2000) : '';
      if (findings.length && reason.length < 10) return fail('effectiveness-qc-reason', 'Đối chiếu các lần QC bị loại với tiêu chí đã đặt và ghi căn cứ kết luận hiệu quả (ít nhất 10 ký tự).');
      if (JSON.stringify(findings) !== JSON.stringify(input.qcFindings ?? [])) {
        return fail('effectiveness-qc-stale', 'Các lần QC cần đối chiếu đã thay đổi. Tải lại hồ sơ trước khi đánh giá.');
      }
      if (findings.length) {
        review.data.qcFindings = findings;
        review.data.qcReason = reason;
      }
    }
    const followup = eqaFollowup(loaded);
    let eqaDateBasis = '';
    if (followup && review.data.result === 'effective') {
      if (followup.missing.length) return fail('effectiveness-eqa', followup.missing.join(' '));
      if (followup.date_checks?.length) {
        const basis = objectInput(data.review).eqaDateBasis;
        eqaDateBasis = typeof basis === 'string' ? basis.trim().slice(0, 2000) : '';
        if (eqaDateBasis.length < 10) return fail('effectiveness-eqa-source', followup.date_checks.join(' ') + ' Ghi căn cứ đối chiếu ngày phát hành thực tế (ít nhất 10 ký tự).');
      }
      if (eqaReviewTooEarly(review.data.reviewedAt, followup)) return fail('effectiveness-eqa-date', 'Ngày đánh giá không được trước ngày chạy mẫu hoặc ngày phát hành báo cáo của bất kỳ mẫu nào ở đợt ngoại kiểm kế tiếp.');
    }
    if (review.data.result === 'effective') {
      const input = objectInput(data.review);
      const observed = observationAt(loaded.dossier.observation, review.data.reviewedAt, loaded.row.effectiveness_review_due);
      if (input.observationKey !== undefined && input.observationKey !== observed.key) return fail('observation-stale', 'Dữ liệu theo dõi đã đổi. Tải lại hồ sơ để đối chiếu.');
      const reason = typeof input.observationReason === 'string' ? input.observationReason.trim().slice(0, 2000) : '';
      if (observed.needsReason && textLength(reason) < 10) return fail('observation-reason', 'Ghi căn cứ theo SOP khi chưa đủ dữ liệu QC, có lần bị loại hoặc đánh giá trước hẹn.');
      review.data.observationKey = observed.key;
      review.data.qcByLot = true;
      review.data.observationGaps = observed.gaps;
      review.data.observationSummary = observed.summary;
      if (observed.needsReason) review.data.observationReason = reason;
    }
    return commitEdit(w, loaded, version, ['Đánh giá hiệu lực NCE', `${review.data.result} · ${review.data.reviewedAt}`], {},
      (_tx, now) => insertNceDecision(db, loaded.row.id, 'effectiveness', { ...review.data, basis: nceEffectivenessBasis(loaded.dossier),
        impactDecisionId: loaded.dossier.patientImpacts.at(-1)?.decisionId,
        ...(eqaDateBasis && { eqaDateBasis }),
        ...(followup ? { eqa_basis: followup.fingerprint, eqa_evidence: followup.evidence, eqa_sample_reports: followup.sample_reports } : {}) }, w.actor, now));
  });

  // Chuyển trạng thái

  function transitionTo(loaded: NceLoaded, transition: NceTransition): string | null {
    return nextNceStatus(loaded.row.status, transition);
  }

  const releaseNce = writeCommand(db, 'releaseNce', 'write', (w, input: unknown): IpcResult<NceDossierView> => {
    const data = objectInput(objectInput(input).data);
    const opened = open(data, null); if (isFailure(opened)) return opened;
    const { loaded, version } = opened, { dossier } = loaded;
    const request = objectInput(data.release);
    const repairProblem = 'Ghi mốc sửa xong và giờ QC cùng ngày theo nhật ký. QC phải sau khi sửa và không ở tương lai.';
    function evidence(view: NonNullable<ReturnType<typeof checkInstrument>>['view']) {
      if (dossier.source !== 'instrument' || !view.checks.length) return {};
      const repairLog = verifyRepairLog(request.repairLog, view.checks, loaded.row.detected_at, localMinute());
      return repairLog ? { repairLog } : null;
    }
    if (request.confirmInstrument !== undefined && dossier.status === 'released') {
      const allowed = canReleaseNce(actorLike(w.actor)); if (!allowed.ok) return fail(allowed.code, allowed.message);
      const reason = typeof request.reason === 'string' ? request.reason.trim().slice(0, 2000) : '';
      if (textLength(reason) < 10) return fail('missing-reason', 'Ghi căn cứ xác minh lại thiết bị.');
      const check = checkInstrument(db, loaded);
      if (!check?.view.fingerprint || check.view.confirmed || request.confirmInstrument !== check.view.fingerprint) {
        return fail('stale', 'Phạm vi hoặc bằng chứng QC đã đổi. Tải lại hồ sơ để đối chiếu.');
      }
      const extra = evidence(check.view);
      if (!extra) return fail('repair-time', repairProblem);
      return commitEdit(w, loaded, version, ['Xác nhận lại phạm vi QC', reason], {},
        (_tx, now) => insertNceRevision(db, loaded.row.id, { instrumentEvidence: [null, { snapshots: check.snapshots, reason, ...extra }] }, w.actor, now));
    }
    if (request.confirmEvidence !== undefined) {
      const allowed = canReleaseNce(actorLike(w.actor)); if (!allowed.ok) return fail(allowed.code, allowed.message);
      if (dossier.status !== 'released') return fail('status', 'Chỉ xác nhận lại bằng chứng khi hồ sơ đã cho hoạt động trở lại và chưa nộp duyệt.');
      const reason = typeof request.reason === 'string' ? request.reason.trim().slice(0, 2000) : '';
      if (textLength(reason) < 10) return fail('missing-reason', 'Ghi căn cứ xác nhận lại bằng chứng (ít nhất 10 ký tự).');
      const review = releaseReview(dossier);
      if (!review?.reference || !review.changes.length || request.confirmEvidence !== evidenceFingerprint(review.snapshot)) return fail('stale', 'Bằng chứng QC đã thay đổi. Tải lại hồ sơ để đối chiếu.');
      const blockers = review.result.problems.filter(p => p.code !== 'rerun-evidence-changed');
      if (blockers.length) return fail('gate', missingText(blockers));
      return commitEdit(w, loaded, version, ['Xác nhận lại bằng chứng QC của NCE', `${runLabel(review.snapshot)} · ${reason}`], {},
        (_tx, now) => insertNceRevision(db, loaded.row.id, { rerunEvidence: [review.reference, review.snapshot], rerunReason: [null, reason] }, w.actor, now));
    }
    const target = transitionTo(loaded, 'release');
    if (!target) return fail('status', 'Chỉ cho chạy lại hồ sơ đang xử lý.');
    const allowed = canReleaseNce(actorLike(w.actor)); if (!allowed.ok) return fail(allowed.code, allowed.message);
    const release = validateNceReleaseInput(data.release, dossier.source);
    if (!release.ok) return fail(release.code, release.message);
    if (release.data.rerun && !dossier.testId) return fail('no-test', 'Hồ sơ không gắn xét nghiệm nên không dùng lần chạy QC xác minh.');
    const candidate = release.data.rerun ? checkCandidate(dossier, release.data.rerun, release.data.lotChangeNote) : null;
    const missing = nceReleaseMissing(dossier, candidate?.result ?? null, suspectOf(dossier, release.data.rerun));
    const technical = dossier.technicalAssessments.at(-1);
    const newLot = dossier.source === 'iqc' && technical?.metricMode === 'new_lot' ? technical : null;
    if (newLot && (!newLot.decisionId || request.confirmNewLotId !== newLot.decisionId)) {
      missing.push({ code: 'new-lot-confirm', message: 'Đối chiếu và xác nhận đã đạt tiêu chí thay thế theo SOP của lô QC mới.' });
    }
    const equipment = checkInstrument(db, loaded);
    const extra = equipment && evidence(equipment.view);
    const exempt = (equipment && !equipment.view.checks.length) || (!equipment && dossier.source === 'eqa' && !release.data.rerun);
    const exemptionBasis = exempt && typeof request.exemptionBasis === 'string' ? request.exemptionBasis.trim().slice(0, 2000) : '';
    if (exempt && textLength(exemptionBasis) < 10) missing.push({ code: 'qc-exemption', message: 'Ghi căn cứ miễn xác minh QC và mã SOP.' });
    if (equipment) {
      if (!extra) missing.push({ code: 'repair-time', message: repairProblem });
      if (equipment.view.checks.length && release.data.notApplicable && dossier.holdResults) missing.push({ code: 'hold', message: 'Đã dừng hoặc giữ kết quả, không thể xác nhận không phải dừng dịch vụ.' });
      missing.push(...equipment.missing);
      if (!equipment.view.fingerprint || request.confirmInstrument !== equipment.view.fingerprint) {
        missing.push({ code: 'instrument-confirm', message: equipment.view.scope.tests.length
          ? 'Đối chiếu và xác nhận lần QC sau xử lý của tất cả xét nghiệm liên quan'
          : 'Xác nhận sự cố không ảnh hưởng phép đo và ghi căn cứ miễn xác minh QC' });
      }
      if (release.data.rerun && compareRun(release.data.rerun, equipment.snapshots[0] ?? { date: '', runId: '' }) !== 0)
        missing.push({ code: 'instrument-latest', message: 'Nếu đặt mốc cắt chuỗi, chọn lần QC xác minh gần nhất của xét nghiệm chính' });
    }
    if (missing.length) return fail('gate', `Chưa đủ điều kiện cho phép hoạt động trở lại: ${missingText(missing)}.`);
    const rerun = release.data.rerun;
    const locked = rerun && dossier.testId && cutInLockedPeriod(dossier.testId, rerun);
    if (locked) return fail('period-locked', locked);
    if (request.confirmCut !== candidate?.cutFingerprint) return fail('stale', 'Cần đối chiếu lại các vi phạm IQC thay đổi khi bắt đầu chuỗi mới.');
    // Thiếu mức so với cấu hình hiện tại vẫn được phép, nhưng phải có căn cứ.
    const missingLevels = !!candidate?.warnings.some(w => w.code === 'rerun-operational-levels');
    const missingLevelReason = missingLevels && typeof request.missingLevelReason === 'string' ? request.missingLevelReason.trim().slice(0, 2000) : '';
    if (missingLevels && missingLevelReason.length < 10) return fail('missing-level-reason', 'Ghi căn cứ theo SOP khi lần chạy lại thiếu mức QC đang vận hành (ít nhất 10 ký tự).');
    const reviewCut = dossier.source === 'iqc' && !!candidate?.effects.length;
    const cutReason = reviewCut && typeof request.cutReason === 'string' ? request.cutReason.trim().slice(0, 2000) : '';
    if (reviewCut && cutReason.length < 10) return fail('cut-reason', 'Ghi căn cứ xử lý các lần QC thay đổi kết luận (ít nhất 10 ký tự).');
    if (candidate && request.evidenceKey !== candidate.evidenceKey) return fail('rerun-preview-changed', 'Bằng chứng QC khác bản xem trước. Kiểm tra lại lần xác minh rồi xác nhận.');
    const cutEffects = candidate?.effects.map(p => p.recordId ? p : { ...p, recordId: loaded.row.id, nceId: loaded.row.nce_id }) ?? [];
    return commitEdit(w, loaded, version,
      ['Cho phép hoạt động trở lại NCE', rerun ? `Chạy lại QC ${runLabel(rerun)} · ${release.data.reason}` : release.data.reason],
      { status: target },
      (_tx, now) => {
        if (candidate) insertNceRun(db, loaded.row.id, 'rerun', candidate.snapshot, w.actor, now);
        insertNceDecision(db, loaded.row.id, 'release', { ...release.data, ...(equipment && { instrumentEvidence: equipment.snapshots, ...extra }), ...(exemptionBasis && { exemptionBasis }),
          ...(newLot && { confirmNewLotId: newLot.decisionId, newLotSop: newLot.newLotSop }),
          lotChangedLevels: candidate?.result.lotChangedLevels ?? [], verificationWarnings: candidate?.warnings ?? [], cutEffects, cutReason,
          ...(missingLevelReason && { missingLevelReason }) }, w.actor, now);
        // Mốc bắt đầu lại chuỗi có hiệu lực ngay khi cho chạy lại (D-03).
        if (rerun && dossier.testId) db.prepare('INSERT INTO nce_cuts(id,nce_record_id,test_id,date,run_id) VALUES (?,?,?,?,?)').run(uid(), loaded.row.id, dossier.testId, rerun.date, rerun.runId);
      },
      rerun ? ['nce_records', 'nce_cuts'] : ['nce_records']);
  });

  const submitNce = writeCommand(db, 'submitNce', 'write', (w, input: unknown): IpcResult<NceDossierView> => {
    const data = objectInput(objectInput(input).data);
    const opened = open(data, null); if (isFailure(opened)) return opened;
    const { loaded, version } = opened;
    const target = transitionTo(loaded, 'submit');
    if (!target) return fail('status', 'Chỉ nộp duyệt hồ sơ đã cho chạy lại.');
    const allowed = canSubmitNce(actorLike(w.actor), loaded.dossier); if (!allowed.ok) return fail(allowed.code, allowed.message);
    const missing = [...nceSubmitMissing(loaded.dossier, suspectOf(loaded.dossier), recheckRelease(loaded.dossier)), ...eqaClosureMissing(loaded), ...(checkInstrument(db, loaded)?.missing ?? [])];
    if (missing.length) return fail('gate', `Hồ sơ chưa đủ điều kiện nộp duyệt: ${missingText(missing)}.`);
    return commitEdit(w, loaded, version, ['Nộp duyệt hồ sơ NCE', 'chờ duyệt'], { status: target },
      (_tx, now) => insertNceDecision(db, loaded.row.id, 'submit', {}, w.actor, now));
  });

  /** Kiểm lại bằng chứng rerun trên dữ liệu hiện tại (điểm có thể đã bị huỷ
   * sau khi cho chạy lại). Mốc cắt đã ghi nên không thêm mốc giả định. */
  function releaseReview(dossier: NceDossier) {
    const rerun = dossier.release?.rerun;
    if (!rerun || !dossier.testId) return null;
    return checkCandidate(dossier, rerun, dossier.release?.lotChangeNote ?? '', true);
  }

  function recheckRelease(dossier: NceDossier): NceRerunResult | null {
    return releaseReview(dossier)?.result ?? null;
  }

  const approveNce = writeCommand(db, 'approveNce', 'write', (w, input: unknown): IpcResult<NceDossierView> => {
    const data = objectInput(objectInput(input).data);
    const opened = open(data, null); if (isFailure(opened)) return opened;
    const { loaded, version } = opened;
    const target = transitionTo(loaded, 'approve');
    if (!target) return fail('status', 'Chỉ duyệt hồ sơ đang chờ duyệt.');
    const exception = config().separationException;
    const allowed = canApproveNce(actorLike(w.actor), loaded.dossier, exception);
    if (!allowed.ok) return fail(allowed.code, allowed.message);
    const missing = [...nceApproveMissing(loaded.dossier, recheckRelease(loaded.dossier), suspectOf(loaded.dossier)), ...eqaClosureMissing(loaded), ...(checkInstrument(db, loaded)?.missing ?? [])];
    if (missing.length) return fail('gate', `Hồ sơ chưa đủ điều kiện đóng: ${missingText(missing)}.`);
    const note = String(data.note ?? '').trim().slice(0, 2000);
    return commitEdit(w, loaded, version, ['Duyệt đóng hồ sơ NCE', allowed.usedException ? `ngoại lệ phân tách theo ${exception.sopRef}` : 'người duyệt độc lập'],
      { status: target, qc_resolved: 1 },
      (_tx, now) => insertNceDecision(db, loaded.row.id, 'approve', { suspectWindow: suspectOf(loaded.dossier), instrumentEvents: incidentEvents(loaded), note, usedException: allowed.usedException, conflicts: allowed.conflicts, sopRef: allowed.usedException ? exception.sopRef : '' }, w.actor, now));
  });

  const returnNce = writeCommand(db, 'returnNce', 'write', (w, input: unknown): IpcResult<NceDossierView> => {
    const data = objectInput(objectInput(input).data);
    const opened = open(data, null); if (isFailure(opened)) return opened;
    const { loaded, version } = opened;
    const target = transitionTo(loaded, 'return');
    if (!target) return fail('status', 'Chỉ trả lại hồ sơ đang chờ duyệt.');
    const allowed = canReturnNce(actorLike(w.actor)); if (!allowed.ok) return fail(allowed.code, allowed.message);
    const note = String(data.note ?? '').trim().slice(0, 2000);
    if (textLength(note) < 10) return fail('missing-note', 'Trả lại phải ghi lý do (ít nhất 10 ký tự).');
    return commitEdit(w, loaded, version, ['Trả lại hồ sơ NCE', note], { status: target },
      (_tx, now) => insertNceDecision(db, loaded.row.id, 'return', { note }, w.actor, now));
  });

  const cancelNce = writeCommand(db, 'cancelNce', 'write', (w, input: unknown): IpcResult<NceDossierView> => {
    const data = objectInput(objectInput(input).data);
    const opened = open(data, null); if (isFailure(opened)) return opened;
    const { loaded, version } = opened;
    const target = transitionTo(loaded, 'cancel');
    if (!target) return fail('status', 'Chỉ huỷ được hồ sơ chưa cho phép hoạt động trở lại.');
    const allowed = canCancelNce(actorLike(w.actor), loaded.dossier); if (!allowed.ok) return fail(allowed.code, allowed.message);
    const reason = String(data.reason ?? '').trim().slice(0, 2000);
    if (textLength(reason) < 10) return fail('missing-reason', 'Huỷ hồ sơ phải ghi lý do (ít nhất 10 ký tự).');
    const openActions = loaded.actions.filter(action => action.status === 'open');
    return commitEdit(w, loaded, version, ['Huỷ hồ sơ NCE', `${reason} · huỷ ${openActions.length} hành động đang mở`], { status: target }, (_tx, now) => {
      if (openActions.length) {
        const note = `Huỷ cùng hồ sơ ${loaded.row.nce_id} · ${reason}`;
        db.prepare("UPDATE nce_actions SET status='cancelled', cancel_reason=? WHERE nce_record_id=? AND status='open'").run(note, loaded.row.id);
        insertNceRevision(db, loaded.row.id, Object.fromEntries(openActions.map(a => [`action:${a.id}:cancel`, [null, note]])), w.actor, now);
      }
      insertNceDecision(db, loaded.row.id, 'cancel', { reason, suspectWindow: suspectOf(loaded.dossier), instrumentEvents: incidentEvents(loaded) }, w.actor, now);
    }, ['nce_records', 'nce_actions']);
  });

  // Cấu hình

  const saveNceConfig = writeCommand(db, 'saveNceConfig', 'admin', (w, input: unknown): IpcResult<NceConfigView> => {
    const raw = objectInput(objectInput(input).data);
    const current = config();
    const matrix = validateRiskMatrix(raw.riskMatrix === undefined ? current.riskMatrix : raw.riskMatrix);
    if (!matrix.ok) return fail(matrix.code, matrix.message);
    const next = prepareNceConfig({ ...current, ...raw, riskMatrix: matrix.data });
    const sep = objectInput(raw.separationException);
    if (sep.enabled === true && !next.separationException.enabled) return fail('missing-sop', 'Bật ngoại lệ phân tách nhiệm vụ phải ghi mã SOP.');
    if (JSON.stringify(current) === JSON.stringify(next)) return w.noChange(next);
    w.commit((tx) => {
      db.prepare("INSERT INTO app_meta(key,value) VALUES('nceConfig',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(JSON.stringify(next));
      tx.audit('Cấu hình NCE', `Hạn xử lý nhanh ${next.dueDays.low} ngày, CAPA ${next.dueDays.capa} ngày · tái diễn ${next.recurrenceWindowDays} ngày · ngoại lệ phân tách ${next.separationException.enabled ? `bật (${next.separationException.sopRef})` : 'tắt'}`);
      if (JSON.stringify(current.riskMatrix) !== JSON.stringify(next.riskMatrix)) {
        tx.audit('Ma trận nguy cơ NCE', JSON.stringify({ before: current.riskMatrix ?? null, after: next.riskMatrix ?? null }));
      }
      tx.changed(['app_meta']);
    });
    return { ok: true, data: next };
  });

  return {
    listNce, listNceSummary, listNceQueue, getNce, listNceUsers, getNceConfig, previewNceRelease,
    createNce, attachNceRun, updateNce, addNceAction, updateNceAction, completeNceAction, cancelNceAction,
    recordNceTechnicalAssessment, recordNcePatientImpact, releaseNce, reviewNceEffectiveness, submitNce, approveNce, returnNce, cancelNce, saveNceConfig,
  };
}

export type NceHandlers = ReturnType<typeof createNceHandlers>;
