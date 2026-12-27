import { discardDossierForm, useDossierForm } from '../../lib/dossier-drafts';
// Các phần NỘI DUNG của hồ sơ, sửa qua `updateNce` (main ghi lịch sử từng
// trường): ghi nhận và xử lý tức thời, phân tầng và nguy cơ, điều tra và
// nguyên nhân. Mỗi phần có chế độ xem và chế độ sửa riêng.
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { DateField } from '../../components/DateField';
import { FormErrorMessage } from '../../components/FormErrorMessage';
import { useNceStore } from '../../store/nce-store';
import { confirmDialog, infoDialog, reasonDialog } from '../../state/dialog-store';
import { controlValue, findFieldControl, formErrorFrom, pickField, type FieldErrorMap, type FormError } from '../../lib/field-error';
import { useInvalidField } from '../../lib/useInvalidField';
import type { NceDossierView, NceUserOption } from '../../../shared/qc-api';
import { iqcContainmentMissing, nceEqaCauseMissing } from '../../../main/domain/nce/gates';
import { changedReleaseFindings, checklistKeys, checklistLabel, checklistMissing, prepareChecklist } from '../../../main/domain/nce/checklist';
import {
  NCE_CAUSE_CATEGORY_LABEL, NCE_CAUSE_STATUS_LABEL, NCE_PHASE_LABEL, NCE_RISK_LEVEL_LABEL, NCE_TIER_LABEL,
} from '../../../main/domain/nce/labels';
import { nceRiskText } from '../../../main/domain/nce/presentation';
import { matrixLevel } from '../../../main/domain/nce/risk-matrix';
import { containmentDraftIncomplete, NCE_DRAFT_BLANK } from '../../../main/domain/nce/containment-draft';
import { dossierEditorPatch } from './dossier-patch';
import { useDetectedAtCorrection } from './DetectedAtCorrection';
import { QcRunItem } from './DossierTimeline';
import { checkCounts, type MissingTarget, type NceStage } from './workflow';
import type { DossierError } from './dossier-session';
import { dateText, timeText, Field, OptionSelect, ScaleSelect, Section, UserSelect, type DossierWrite, type DossierWriteOptions, type SectionDisclosure } from './shared';

export interface SectionProps { jump?: MissingTarget; versionFor: (draft: number) => number; dirtySteps: readonly NceStage[]; dossier: NceDossierView; users: readonly NceUserOption[]; busy: boolean; pending: boolean; run: (write: DossierWrite, options?: DossierWriteOptions) => Promise<boolean>; onIdentity?: () => void; error?: DossierError | null; disclosure?: SectionDisclosure; headingLevel?: 2 | 3; onSaved?: () => void; onContinue?: () => void }

// Chỉ mở một lần cho mỗi lần bấm. Không ghi đè bản nháp đã có.
export function useMissingEditor(props: SectionProps, name: MissingTarget['editor'], start: (() => void) | null) {
  const seen = useRef<MissingTarget | undefined>(undefined);
  useLayoutEffect(() => {
    if (!props.jump || props.jump.editor !== name || seen.current === props.jump) return;
    seen.current = props.jump;
    if (!props.busy) start?.();
  }, [props.jump, name, props.busy, start]);
}

type Patch = Record<string, unknown>;

const IDENTITY_FIELD_ERRORS: FieldErrorMap = {
  'hold-iqc': 'idHold', 'containment': 'idContainment', 'containment-blank': 'idContainment',
  'missing-description': 'idDesc', 'missing-correction': 'idCorr', 'invalid-hold': 'idHold',
  'invalid-phase': 'idPhase', 'missing-owner': 'idOwner',
  'invalid-due-date': 'idDue', 'due-before-detected': 'idDue',
};
const TIER_FIELD_ERRORS: FieldErrorMap = {
  'risk-matrix': 'riskL',
  'tier-capa-required': 'tierSel',
  'tier-reason': 'tierReason',
  'invalid-tier': 'tierSel', 'invalid-risk-scale': ['riskS', 'riskP'], 'invalid-risk-level': 'riskL',
};
const CAUSE_FIELD_ERRORS: FieldErrorMap = {
  'invalid-cause-status': 'causeStatus', 'invalid-cause-category': 'causeCat',
};

/** Khung xem/sửa dùng chung: nút "Sửa" mở bản nháp, "Lưu" gửi đúng các trường của phần đó. */
export function useEditor<T extends Patch>(props: SectionProps, stage: NceStage, initial: () => T, fieldErrors: FieldErrorMap = {}) {
  const update = useNceStore((s) => s.update);
  const [values, setDraft] = useState<T | null>(null);
  const [opened, setOpened] = useState<T | null>(null);
  const changed = useDossierForm(values, stage);
  const [draftVersion, setDraftVersion] = useState(0);
  // Khi chính người dùng vừa lưu bước khác, chỉ giữ các ô họ đã chỉnh.
  // Ví dụ chuyển sang CAPA có thể tự gia hạn hồ sơ trong lúc bước 1 đang mở.
  const draft = values && opened && props.versionFor(draftVersion) !== draftVersion
    ? { ...initial(), ...Object.fromEntries(Object.entries(values).filter(([key, value]) => !Object.is(opened[key], value))) }
    : values;
  const [fieldError, setFieldError] = useState<FormError | null>(null);
  const formRoot = useRef<HTMLDivElement>(null);
  const errorId = useInvalidField(formRoot, fieldError);
  const set = <K extends keyof T>(key: K, value: T[K]) => {
    setFieldError(null);
    setDraft((current) => current && { ...current, [key]: value });
  };
  const save = async (advance = false) => {
    if (!draft || !opened || !values) return;
    setFieldError(null);
    const { record } = props.dossier;
    const { patch, dueConflict } = dossierEditorPatch(opened, values, record.due_date);
    if (dueConflict && !await confirmDialog(`Hạn hoàn thành hiện tại là ${dateText(record.due_date)}. Bạn muốn thay bằng ${dateText(String(patch.dueDate))} trong bản nháp?`, {
      title: 'Hạn hoàn thành đã thay đổi', confirmLabel: 'Dùng hạn trong bản nháp', cancelAsBack: true, danger: false,
    })) return;
    const confirmContainment = stage === 'identity' && record.source === 'iqc' && record.status === 'released'
      && (('holdResults' in patch && patch.holdResults !== !!record.hold_results)
        || ('containmentNote' in patch && patch.containmentNote !== record.containment_note)
        || ('correction' in patch && patch.correction !== record.correction));
    if (confirmContainment) {
      const problem = iqcContainmentMissing({ holdResults: draft.holdResults === true, containmentNote: String(draft.containmentNote ?? '') })[0];
      if (problem) { setFieldError({ fields: [problem.code === 'hold-iqc' ? 'idHold' : 'idContainment'], message: problem.message }); return; }
      if (!(await confirmDialog('Căn cứ xử lý tức thời hoặc phạm vi giữ kết quả đã thay đổi sau khi cho hoạt động trở lại. Bạn xác nhận quyết định vẫn phù hợp với nội dung mới?', { title: 'Xác nhận lại phạm vi kiểm soát', confirmLabel: 'Xác nhận và lưu', cancelAsBack: true, danger: false }))) return;
    }
    let confirmChecklist: string | undefined;
    if (stage === 'check' && record.status === 'released' && patch.checklist) {
      const findings = changedReleaseFindings(record.source, parseChecklist(record.checklist_json), patch.checklist);
      if (findings.length) {
        if (!props.dossier.can.patient_impact) {
          await infoDialog('Cần người có quyền cho hoạt động trở lại đánh giá tác động và xác nhận thay đổi bất thường.');
          return;
        }
        const reason = await reasonDialog({
          title: 'Đánh giá lại tác động của bất thường',
          message: `Mục thay đổi: ${findings.map(key => checklistLabel(key, record.source)).join(', ')}. Chỉ xác nhận khi đã rà soát ảnh hưởng đến kết quả bệnh nhân và quyết định cho hoạt động trở lại vẫn phù hợp.`,
          label: 'Căn cứ tiếp tục hoạt động', minLength: 10, confirmLabel: 'Xác nhận và lưu',
        });
        if (!reason) return;
        confirmChecklist = reason;
      }
    }
    const confirmCapaCorrection = record.tier === 'capa' && patch.tier === 'low'
      && !props.dossier.decisions.some(row => row.type === 'effectiveness');
    if (confirmCapaCorrection) {
      if (!props.dossier.can.patient_impact) {
        await infoDialog('Cần người có quyền cho hoạt động trở lại xác nhận việc mở nhầm CAPA.');
        return;
      }
      if (props.dossier.actions.some(a => a.kind === 'corrective' && a.status !== 'cancelled')) {
        setFieldError({ fields: ['tierSel'], message: 'Đã có hành động khắc phục. Hoàn tất và đánh giá hiệu lực trước khi chuyển tầng.' });
        return;
      }
      const reason = String(draft.tierReason ?? '').trim();
      if (reason.length < 10) {
        setFieldError({ fields: ['tierReason'], message: 'Ghi lý do đính chính việc mở nhầm CAPA (ít nhất 10 ký tự).' });
        return;
      }
      if (!await confirmDialog(`Xác nhận CAPA đã mở nhầm và chuyển sang xử lý nhanh? Lý do được lưu trong lịch sử hồ sơ.\n\n${reason}`,
        { title: 'Đính chính phân tầng CAPA', confirmLabel: 'Xác nhận đính chính', cancelAsBack: true, danger: false })) return;
    }
    // Phiên bản thuộc BẢN NHÁP, không lấy phiên bản vừa được tự nạp lại:
    // người khác sửa trong lúc mở form thì main phải trả `stale`.
    if (await props.run((base) => update({ ...base, expectedVersion: props.versionFor(draftVersion), patch, confirmContainment, confirmChecklist, confirmCapaCorrection }), {
      handleValidationError: (error) => {
        const root = formRoot.current;
        if (!root || root.closest('.nce-stage[hidden]')) return false;
        const mapped = formErrorFrom(error, fieldErrors);
        const field = pickField(mapped.fields, (name) => {
          const control = findFieldControl(root, name);
          return control ? controlValue(control) : null;
        });
        if (!field) return false;
        setFieldError({ message: mapped.message, fields: [field] });
        return true;
      },
    })) { setFieldError(null); setDraft(null); props.onSaved?.(); if (advance) props.onContinue?.(); }
  };
  const begin = () => {
    const data = initial();
    setFieldError(null); setOpened(data); setDraft(data);
    setDraftVersion(props.dossier.record.row_version);
  };
  const buttons = (advance: boolean) => <>
    {props.versionFor(draftVersion) !== props.dossier.record.row_version && <span className="nce-editor-warning">Hồ sơ đã được cập nhật ở nơi khác</span>}
    <button type="button" className="btn ghost sm" disabled={props.pending} onClick={() => void discardDossierForm(changed, () => { setFieldError(null); setDraft(null); })}>Huỷ</button>
    <button type="button" className={advance ? 'btn ghost sm' : 'btn sm'} disabled={props.busy} onClick={() => void save()}>Lưu</button>
  </>;
  const actions = (canEdit: boolean): ReactNode => canEdit && !draft
    ? <button type="button" className="btn ghost sm" disabled={props.busy} onClick={begin}>Sửa</button>
    : null;
  const formActions = (validate?: () => FormError | undefined) => draft && props.dossier.can.edit &&
    <div className="nce-form-actions nce-field-wide nce-editor-actions">
      {buttons(!!validate && !!props.onContinue)}
      {validate && props.onContinue && <button type="button" className="btn" disabled={props.busy} onClick={() => {
        const problem = validate();
        if (problem) setFieldError(problem);
        else void save(true);
      }}>Lưu và tiếp tục →</button>}
    </div>;
  return { draft, set, actions, begin, fieldError, formRoot, errorId, formActions };
}

const CHECK_STATUS_LABEL: Record<string, string> = { ok: 'Đạt', abnormal: 'Bất thường', na: 'Không áp dụng' };

export function IdentitySection(props: SectionProps) {
  const { record, runs, can, containment_draft: containmentDraft } = props.dossier;
  const incidentRuns = runs.filter((run) => run.role !== 'rerun');
  const editor = useEditor(props, 'identity', () => ({
    description: record.description, correction: record.correction, holdResults: record.hold_results === null ? null : !!record.hold_results,
    containmentNote: record.containment_note,
    phase: record.phase, ownerUserId: record.owner_user_id, dueDate: record.due_date,
  }), IDENTITY_FIELD_ERRORS);
  useMissingEditor(props, 'identity', can.edit && !editor.draft ? editor.begin : null);
  const d = can.edit ? editor.draft : null;
  const focusContainment = useRef(false);
  const correction = useDetectedAtCorrection(props);
  const containmentMissing = props.dossier.missing.some((item) => item.code === 'containment' || item.code === 'containment-blank');
  function validateIdentity() {
    if (!d) return;
    if (d.holdResults === null) return { fields: ['idHold'], message: 'Ghi rõ có dừng hoặc giữ kết quả liên quan hay không.' };
    if (record.source === 'iqc') {
      const problem = iqcContainmentMissing(d)[0];
      if (problem) return { fields: [problem.code === 'hold-iqc' ? 'idHold' : 'idContainment'], message: problem.message };
    }
  }
  return (
    <Section title="Ghi nhận và xử lý tức thời" actions={editor.actions(can.edit)}>
      {/* Ghi nhận chỉ giữ bằng chứng gây sự cố; diễn biến và quyết định về
          sau được xem trong dòng thời gian tổng thể ở Phê duyệt & lịch sử. */}
      {incidentRuns.length > 0 && <section className="nce-timeline" aria-label="Bằng chứng QC của sự cố">
        <details className="nce-timeline-disclosure" open>
          <summary><span>Bằng chứng QC của sự cố ({incidentRuns.length})</span><span className="nce-timeline-chevron" aria-hidden="true"><svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round"><path d="m4 6 4 4 4-4" /></svg></span></summary>
          <div className="nce-timeline-content">
            <ol>
              {incidentRuns.map((run) => (
                <QcRunItem key={run.id} run={run} label={run.role === 'trigger' ? 'Lần chạy QC bị loại' : undefined} />
              ))}
            </ol>
          </div>
        </details>
      </section>}
      {d ? (
        <div className="nce-form-grid nce-identity-form" ref={editor.formRoot}>
          <FormErrorMessage rootRef={editor.formRoot} error={editor.fieldError} id={editor.errorId} />
          <Field label="Mô tả sự kiện" htmlFor="idDesc" required wide><textarea id="idDesc" aria-required="true" rows={3} value={d.description} onChange={(e) => editor.set('description', e.target.value)} /></Field>
          <Field label="Xử lý tức thời đã thực hiện" htmlFor="idCorr" required wide><textarea id="idCorr" aria-required="true" rows={2} value={d.correction} onChange={(e) => editor.set('correction', e.target.value)} /></Field>
          <Field label="Phạm vi kiểm soát và thông báo" htmlFor="idContainment" required={record.source === 'iqc'} wide>
            <textarea id="idContainment" aria-required={record.source === 'iqc'} ref={(element) => {
              // Nút bổ sung mở đúng bản nháp hiện hành và đưa con trỏ tới mục thiếu.
              if (element && focusContainment.current) {
                focusContainment.current = false;
                element.scrollIntoView({ block: 'center' });
                element.focus({ preventScroll: true });
              }
            }} rows={4} placeholder="Xét nghiệm/máy/lô/ca bị ảnh hưởng; đã giữ kết quả từ lúc nào; đã báo cho ai, khi nào. Nếu không dừng/giữ, ghi căn cứ và người quyết định." value={d.containmentNote} onChange={(e) => editor.set('containmentNote', e.target.value)} />
            {/* Bản nháp từ dữ liệu app biết; người làm chỉ bổ sung các chỗ [cần ghi]. */}
            {!d.containmentNote.trim() && containmentDraft && <div className="nce-field-assist"><button type="button" className="btn ghost sm" onClick={() => editor.set('containmentNote', containmentDraft)}>Điền sẵn từ dữ liệu</button><span>Xét nghiệm, máy, lô QC và khoảng nghi ngờ; bạn bổ sung đã giữ kết quả từ lúc nào và đã báo cho ai.</span></div>}
            {containmentDraftIncomplete(d.containmentNote) && <p className="nce-field-assist is-warning" role="status">
              {d.containmentNote.includes(NCE_DRAFT_BLANK) ? `Còn chỗ ${NCE_DRAFT_BLANK} cần bổ sung trước khi cho hoạt động trở lại.` : 'Bổ sung thời điểm giữ kết quả và người đã được thông báo hoặc ghi rõ căn cứ theo SOP.'}
            </p>}
          </Field>
          <Field label="Dừng/giữ kết quả liên quan" htmlFor="idHold" required>
            <select id="idHold" aria-required="true" value={d.holdResults === null ? '' : d.holdResults ? 'yes' : 'no'} onChange={(e) => editor.set('holdResults', e.target.value === 'yes')}>
              {d.holdResults === null && <option value="">— Chưa xác định —</option>}
              <option value="yes">Có — đã dừng/giữ</option><option value="no">{record.source === 'iqc' ? 'Chưa dừng/giữ' : 'Không cần'}</option>
            </select>
          </Field>
          <Field label="Giai đoạn quá trình" htmlFor="idPhase" required><OptionSelect id="idPhase" required value={d.phase} options={NCE_PHASE_LABEL} onChange={(v) => editor.set('phase', v as typeof d.phase)} /></Field>
          <Field label="Người phụ trách" htmlFor="idOwner" required><UserSelect id="idOwner" required value={d.ownerUserId} users={props.users} onChange={(v) => editor.set('ownerUserId', v)} /></Field>
          <DateField required label="Hạn hoàn thành" id="idDue" value={d.dueDate} onChange={(v) => editor.set('dueDate', v)} />
          {editor.formActions(validateIdentity)}
        </div>
      ) : (
        <div className="nce-identity-view">
          <dl className="nce-identity-status" aria-label="Thông tin ghi nhận">
            <div><dt>Giai đoạn</dt><dd>{NCE_PHASE_LABEL[record.phase] ?? record.phase}</dd></div>
            <div><dt>Người báo cáo</dt><dd>{record.reported_by_name || '—'}</dd></div>
            <div><dt>Ngày phát hiện</dt><dd className="nce-detected-value"><time dateTime={record.detected_at}>{dateText(record.detected_at)}</time>{correction.button}</dd></div>
            <div><dt>Ngày lập hồ sơ</dt><dd><time dateTime={record.created_at}>{timeText(record.created_at)}</time></dd></div>
          </dl>
          <dl className="nce-identity-details">
            <div className="nce-identity-row"><dt>Xử lý tức thời</dt><dd>{record.correction || <span className="nce-identity-empty">Chưa ghi nhận xử lý tức thời.</span>}</dd></div>
            <div className={`nce-identity-row${containmentMissing ? ' nce-identity-heading' : ''}`}>
              <dt>Phạm vi &amp; thông báo</dt>
              <dd><div className="nce-identity-scope"><div>{record.containment_note || <span className="nce-identity-empty">Chưa bổ sung phạm vi kiểm soát và thông báo.</span>}{containmentMissing && <small className="nce-identity-required">Cần bổ sung trước khi cho hoạt động trở lại.</small>}</div>{containmentMissing && can.edit && <button type="button" className="btn ghost sm" aria-label="Bổ sung phạm vi kiểm soát và thông báo" disabled={props.busy} onClick={() => { focusContainment.current = true; editor.begin(); }}>Bổ sung →</button>}</div></dd>
            </div>
            {record.occurred_note && <div className="nce-identity-row"><dt>Ghi thêm về diễn biến</dt><dd>{record.occurred_note}</dd></div>}
          </dl>
        </div>
      )}
      {correction.form}
    </Section>
  );
}

export function TierRiskSection(props: SectionProps) {
  const { record, can, capa_triggers: triggers, recurrence } = props.dossier;
  const attachRun = useNceStore(s => s.attachRun);
  async function correctEntry(item: NonNullable<NceDossierView['repeat_reviews']>[number]) {
    const reason = await reasonDialog({ title: 'Đính chính lần QC nhập nhầm', label: 'Căn cứ đính chính', minLength: 10, confirmLabel: 'Đính chính',
      message: `Lần ${item.run.runId} ngày ${dateText(item.run.date)} đã huỷ do nhập nhầm. ${item.reasons.join(' ')} Xác nhận chỉ bỏ tiêu chí QC tiếp tục bị loại cho lần này. Bằng chứng gốc vẫn được lưu.` });
    if (reason) await props.run(base => attachRun({ ...base, expectedVersion: record.row_version, run: item.run, entryCorrection: { fingerprint: item.fingerprint, reason } }));
  }
  const editor = useEditor(props, 'capa', () => ({
    tier: record.tier, tierReason: record.tier_reason, riskSeverity: record.risk_severity, riskProbability: record.risk_probability,
    riskLevel: record.risk_level, riskBasis: record.risk_basis,
  }), TIER_FIELD_ERRORS);
  useMissingEditor(props, 'tier', can.edit && !editor.draft ? editor.begin : null);
  const d = can.edit ? editor.draft : null;
  const matrix = props.dossier.risk_matrix;
  const expected = d && matrixLevel(matrix, d.riskSeverity, d.riskProbability);
  function changeAxis(axis: 'riskSeverity' | 'riskProbability', value: number) {
    if (!d) return;
    const next = { ...d, [axis]: value };
    editor.set(axis, value);
    if (matrix) editor.set('riskLevel', matrixLevel(matrix, next.riskSeverity, next.riskProbability));
  }
  return (
    <Section group="tier" title="Phân tầng và đánh giá nguy cơ" actions={editor.actions(can.edit)} disclosure={props.disclosure} headingLevel={props.headingLevel}>
      {props.dossier.repeat_reviews?.map(item => <div key={item.fingerprint} className="alert info">
        {dateText(item.run.date)} · lần {item.run.runId} · {item.levels.map(l => 'M' + l).join(', ')} · {item.corrected ? 'Đã đính chính lỗi nhập liệu' : 'Điểm gây loại đã huỷ do nhập nhầm'}
        {!item.corrected && can.patient_impact && <button type="button" className="btn ghost sm" disabled={props.busy || props.dirtySteps.length > 0} onClick={() => void correctEntry(item)}>Đính chính</button>}
      </div>)}
      {triggers.length > 0 && (
        <div className="alert warn">Phải xử lý theo CAPA đầy đủ vì: {triggers.map((t) => t.message).join('; ')}.</div>
      )}
      {recurrence && !triggers.some((t) => t.code === 'recurrence') && <div className="alert warn">Có hồ sơ cùng xét nghiệm, cùng loại sai số trong cửa sổ theo dõi tái diễn.</div>}
      {!!props.dossier.nearby_incidents?.length && <div className="alert warn">
        Có sự cố cùng xét nghiệm, khác loại sai số trong thời gian theo dõi. Rà soát mối liên quan trước khi phân tầng.
        <ul className="nce-list">{props.dossier.nearby_incidents.map(item =>
          <li key={item.nce_id}>{item.nce_id} · {dateText(item.detected_at)} · {item.error_class === 'SE' ? 'Sai số hệ thống' : 'Sai số ngẫu nhiên'}</li>)}</ul>
      </div>}
      {d ? (
        <div className="nce-capa-form" ref={editor.formRoot}>
          <FormErrorMessage rootRef={editor.formRoot} error={editor.fieldError} id={editor.errorId} />
          <Field label="Tầng xử lý" htmlFor="tierSel" required><OptionSelect id="tierSel" required value={d.tier} options={NCE_TIER_LABEL} placeholder="— Chưa phân tầng —" onChange={(v) => editor.set('tier', v as typeof d.tier)} /></Field>
          {d.tier === 'low' && <Field label="Lý do không cần RCA/CAPA" htmlFor="tierReason" required wide><textarea id="tierReason" aria-required="true" rows={2} value={d.tierReason} onChange={(e) => editor.set('tierReason', e.target.value)} /></Field>}
          <div className="nce-form-grid nce-capa-risk-grid">
          <Field label="Mức độ nghiêm trọng (1–5)" htmlFor="riskS" required><ScaleSelect id="riskS" required value={d.riskSeverity} onChange={(v) => changeAxis('riskSeverity', v)} /></Field>
          <Field label="Khả năng xảy ra (1–5)" htmlFor="riskP" required><ScaleSelect id="riskP" required value={d.riskProbability} onChange={(v) => changeAxis('riskProbability', v)} /></Field>
          <Field label={`Phân loại theo SOP (điểm ${nceRiskText(d.riskSeverity, d.riskProbability)})`} htmlFor="riskL" required>
            <OptionSelect id="riskL" required value={d.riskLevel} options={NCE_RISK_LEVEL_LABEL} placeholder="— Chưa phân loại —" onChange={(v) => editor.set('riskLevel', v as typeof d.riskLevel)} />
            {matrix && expected && <p className="nce-note">{matrix.sopRef} · {NCE_RISK_LEVEL_LABEL[expected]}</p>}
          </Field>
          </div>
          <Field label="Căn cứ phân loại (mã SOP, bảng ma trận)" htmlFor="riskB" required wide><input id="riskB" aria-required="true" value={d.riskBasis} onChange={(e) => editor.set('riskBasis', e.target.value)} /></Field>
          {editor.formActions()}
        </div>
      ) : (
        <div className="nce-capa-record">
          <dl className="nce-capa-overview">
            <div><dt>Tầng xử lý</dt><dd>{NCE_TIER_LABEL[record.tier] ?? 'Chưa phân tầng'}</dd></div>
            <div><dt>Nguy cơ ban đầu</dt><dd>{record.risk_level ? NCE_RISK_LEVEL_LABEL[record.risk_level] : 'Chưa đánh giá'}</dd></div>
            <div><dt>Điểm nguy cơ</dt><dd>{nceRiskText(record.risk_severity, record.risk_probability)}{record.risk_severity > 0 && record.risk_probability > 0 && <small>{record.risk_severity} × {record.risk_probability}</small>}</dd></div>
          </dl>
          <dl className="nce-capa-details">
            <div><dt>Căn cứ phân loại</dt><dd>{record.risk_basis || 'Chưa ghi nhận căn cứ, mã SOP hoặc bảng ma trận.'}</dd></div>
            {record.tier === 'low' && <div><dt>Lý do không cần RCA/CAPA</dt><dd>{record.tier_reason || 'Chưa ghi nhận lý do.'}</dd></div>}
          </dl>
        </div>
      )}
    </Section>
  );
}

function parseChecklist(json: string): Record<string, { status: string; note: string }> {
  try { return JSON.parse(json || '{}'); } catch { return {}; }
}

export function QuickCheckSection(props: SectionProps & { onChecks: (counts: ReturnType<typeof checkCounts> | null) => void }) {
  const { record, can } = props.dossier;
  const eqaLinked = !!record.eqa_result_id;
  const labels: Record<string, string> = eqaLinked ? { ok: 'Đã loại trừ', abnormal: 'Nghi ngờ', root: 'Nguyên nhân gốc', na: 'Không áp dụng' } : CHECK_STATUS_LABEL;
  const keys = checklistKeys(record.source, eqaLinked);
  const editor = useEditor(props, 'check', () => ({
    checklist: Object.fromEntries(keys.map((key) => [key, parseChecklist(record.checklist_json)[key] ?? { status: '', note: '' }])),
  }));
  useMissingEditor(props, 'check', can.edit && !editor.draft ? editor.begin : null);
  const d = can.edit ? editor.draft : null;
  const [filter, setFilter] = useState<'all' | 'remaining' | 'abnormal'>('all');
  // Giữ mục vừa chọn khi cần nhập bằng chứng, kể cả khi không còn thuộc bộ lọc.
  const [pinned, setPinned] = useState('');
  useLayoutEffect(() => {
    if (props.jump?.checkKey || editor.fieldError) { setFilter('all'); setPinned(''); }
  }, [props.jump, editor.fieldError]);
  function validateChecks() {
    if (!d) return;
    const checks = prepareChecklist(record.source, d.checklist, eqaLinked);
    const problem = checklistMissing(record.source, checks, eqaLinked)[0];
    if (!problem) return;
    setFilter('all');
    const note = problem.code.startsWith('check-note-');
    const key = problem.code.slice(note ? 'check-note-'.length : 'check-'.length);
    return { fields: [`nce-${note ? 'note' : 'choice'}-${key}`], message: problem.message };
  }
  const checklist = d?.checklist ?? parseChecklist(record.checklist_json);
  const setCheck = (key: string, field: 'status' | 'note', value: string) => d && editor.set('checklist', { ...d.checklist, [key]: { ...d.checklist[key], [field]: value } });
  const { assessed, notes, abnormal } = checkCounts(record, checklist);
  const editing = !!d;
  const { onChecks } = props;
  useLayoutEffect(() => {
    onChecks(editing ? { assessed, notes, abnormal } : null);
  }, [editing, assessed, notes, abnormal, onChecks]);
  const remaining = keys.filter((key) => !labels[checklist[key]?.status]);
  const flagged = eqaLinked ? keys.filter(key => ['abnormal', 'root'].includes(checklist[key]?.status)) : [];
  const visibleKeys = !eqaLinked || filter === 'all' ? keys : keys.filter(key =>
    (editing && key === pinned) || (filter === 'remaining' ? remaining : flagged).includes(key));
  const hints = props.dossier.checklist_hints ?? {};
  // Chỉ đánh dấu Đạt cho mục CHƯA đánh giá; mục đã chọn Bất thường/Không áp
  // dụng giữ nguyên. Mục có lời nhắc từ dữ liệu cũng bỏ qua để người rà soát
  // tự xem trước khi kết luận.
  const quickOk = eqaLinked ? [] : remaining.filter((key) => !hints[key]);
  const markRemainingOk = () => d && editor.set('checklist', { ...d.checklist, ...Object.fromEntries(quickOk.map((key) => [key, { ...d.checklist[key], status: 'ok' }])) });
  return (
    <Section title={eqaLinked ? 'Rà soát nguyên nhân ngoại kiểm' : 'Kiểm tra nhanh các yếu tố thường gặp'} actions={keys.length ? editor.actions(can.edit) : null}>
      {!keys.length && <p className="hint-inline">Nguồn này chưa có checklist định sẵn. Ghi nội dung kiểm tra phù hợp ở phần xử lý tức thời và điều tra nguyên nhân.</p>}
      {keys.length > 0 && (
        <>
          {/* Danh sách gọn (đánh giá giao diện 09/11/2026): mỗi mục một dòng,
              kết quả chọn bằng ba nút; ô bằng chứng chỉ hiện khi Bất thường /
              Không áp dụng (cổng chỉ bắt buộc bằng chứng cho hai trạng thái
              đó) hoặc khi mục đã có ghi chú. */}
          <div className="nce-checklist-summary">
            <p className="nce-checklist-total">{assessed}/{keys.length} mục đã đánh giá</p>
            {notes > 0 && <span className="tag warn">Thiếu bằng chứng {notes}</span>}
            {abnormal > 0 && <span className="tag rej">{abnormal} {eqaLinked ? 'nghi ngờ' : 'bất thường'}</span>}
            {d && quickOk.length > 0 && <button type="button" className="btn ghost sm nce-checklist-all-ok" onClick={markRemainingOk}>
              Đánh dấu {quickOk.length === remaining.length ? `${quickOk.length} mục còn lại` : `${quickOk.length} mục không có lời nhắc`} là Đạt
            </button>}
          </div>
          {eqaLinked && <div className="nce-filters" role="group" aria-label="Lọc mục kiểm tra">
            {([['all', 'Tất cả', keys.length], ['remaining', 'Chưa đánh giá', remaining.length],
              ['abnormal', 'Nghi ngờ / nguyên nhân gốc', flagged.length]] as const).map(([value, text, count]) =>
              <button type="button" key={value} className={filter === value ? 'on' : ''} aria-pressed={filter === value}
                onClick={() => { setFilter(value); setPinned(''); }}>{text} <span className="count">{count}</span></button>)}
          </div>}
          <div className="nce-checklist-fields" ref={editor.formRoot}>
          <FormErrorMessage rootRef={editor.formRoot} error={editor.fieldError} id={editor.errorId} />
          {!visibleKeys.length && <p className="nce-note" role="status">Không có mục phù hợp với bộ lọc.</p>}
          <ul className="nce-checklist-list" hidden={!visibleKeys.length} aria-label="Danh sách kiểm tra nhanh">
            {visibleKeys.map((key) => {
              const item = checklist[key] ?? { status: '', note: '' };
              const label = checklistLabel(key, record.source, eqaLinked);
              // Chỉ tách phần mô tả để trình bày; nhãn chuẩn của nghiệp vụ
              // vẫn được giữ nguyên cho API, báo cáo và tên truy cập ô nhập.
              const parts = /^(.+?) \((.+)\)$/.exec(label);
              const detail = parts?.[2];
              const detailText = detail ? detail.charAt(0).toLocaleUpperCase('vi') + detail.slice(1) : '';
              const tone = item.status === 'ok' ? 'ok' : item.status === 'abnormal' ? 'rej' : item.status === 'na' ? 'warn' : 'none';
              const needsNote = eqaLinked || item.status === 'abnormal' || item.status === 'na';
              return (
                <li data-check-key={key} className={`nce-checklist-row is-${item.status || 'empty'}`} key={key}>
                  <div className="nce-checklist-row-main">
                    <div className="nce-checklist-text">
                      <span className="nce-checklist-title">{parts?.[1] ?? label}</span>
                      {detailText && <span className="nce-checklist-detail">{detailText}</span>}
                      {hints[key] && <span className="nce-checklist-hint">{hints[key]}</span>}
                    </div>
                    {d
                      ? <div className="dayseg nce-checklist-choice" role="group" aria-label={`Kết quả: ${label}`}>
                        {Object.entries(labels).map(([value, text]) => (
                          <button type="button" key={value} id={value === 'ok' ? `nce-choice-${key}` : undefined} className={item.status === value ? 'on' : ''} aria-pressed={item.status === value}
                            onClick={() => {
                              if (eqaLinked) setPinned(key);
                              setCheck(key, 'status', value);
                            }}>{text}</button>
                        ))}
                      </div>
                      : <span className={`tag ${tone}`}>{labels[item.status] ?? 'Chưa đánh giá'}</span>}
                  </div>
                  {d
                    ? (needsNote || item.note) && <textarea id={`nce-note-${key}`} className="nce-checklist-note-input" aria-required={needsNote} aria-label={`Bằng chứng: ${label}`} rows={2} maxLength={2000}
                      placeholder={item.status === 'abnormal' ? 'Bắt buộc: ghi phát hiện và xử lý đã làm…' : item.status === 'na' ? 'Bắt buộc: ghi lý do không áp dụng…' : 'Nhật ký, mã phiếu hoặc ghi chú…'}
                      value={item.note} onChange={(e) => setCheck(key, 'note', e.target.value)} />
                    : item.note
                      ? <p className="nce-checklist-evidence">{item.note}</p>
                      : needsNote && <p className="nce-checklist-required">Chưa ghi bằng chứng / lý do</p>}
                </li>
              );
            })}
          </ul>
          </div>
          {editor.formActions(validateChecks)}
        </>
      )}
    </Section>
  );
}

export function InvestigationSection(props: SectionProps) {
  const { record, can } = props.dossier;
  const causeLabels = Object.fromEntries(Object.entries(NCE_CAUSE_CATEGORY_LABEL).filter(([key]) => !key || (record.eqa_result_id ? key.startsWith('eqa_') : !key.startsWith('eqa_'))));
  const editor = useEditor(props, record.eqa_result_id ? 'check' : 'capa', () => ({
    causeStatus: record.cause_status, causeCategory: record.cause_category, causeText: record.cause_text, causeCheckPlan: record.cause_check_plan,
  }), CAUSE_FIELD_ERRORS);
  useMissingEditor(props, 'cause', can.edit && !editor.draft ? editor.begin : null);
  const d = can.edit ? editor.draft : null;
  return (
    <Section group="cause" title={record.eqa_result_id ? 'Phân loại nguyên nhân ngoại kiểm' : 'Điều tra và nguyên nhân'} actions={editor.actions(can.edit)} disclosure={props.disclosure} headingLevel={props.headingLevel}>
      <div className="nce-capa-guidance" role="note"><p>{record.eqa_result_id ? 'Đối chiếu báo cáo nhà cung cấp, lỗi hành chính, sáu nhóm kỹ thuật và chương trình/mẫu. Ghi 5 Whys cùng bằng chứng; phân loại nguyên nhân hành chính, kỹ thuật, chương trình/mẫu hoặc chưa xác định kèm kế hoạch theo dõi.' : 'Luật QC chỉ gợi ý kiểu sai số, không chứng minh nguyên nhân. Đối chiếu nhật ký máy, hiệu chuẩn, vật liệu QC và phương pháp; không hiệu chuẩn lại hay đổi Mean chỉ để hết cảnh báo.'}</p></div>
      {d ? (
        <div className="nce-form-grid nce-capa-form" ref={editor.formRoot}>
          <FormErrorMessage rootRef={editor.formRoot} error={editor.fieldError} id={editor.errorId} />
          <Field label="Kết luận nguyên nhân" htmlFor="causeStatus" required={record.tier === 'capa' || !!record.eqa_result_id}><OptionSelect id="causeStatus" required={record.tier === 'capa' || !!record.eqa_result_id} value={d.causeStatus} options={NCE_CAUSE_STATUS_LABEL} placeholder="— Chưa kết luận —" onChange={(v) => editor.set('causeStatus', v as typeof d.causeStatus)} /></Field>
          {d.causeStatus !== 'undetermined' && <Field label="Nhóm nguyên nhân" htmlFor="causeCat" required={record.tier === 'capa' || !!record.eqa_result_id}><OptionSelect id="causeCat" required={record.tier === 'capa' || !!record.eqa_result_id} value={d.causeCategory} options={causeLabels} placeholder="— Chọn nhóm —" onChange={(v) => editor.set('causeCategory', v)} /></Field>}
          {d.causeStatus !== 'undetermined'
            ? <Field label="Mô tả nguyên nhân (trực tiếp, góp phần, gốc)" htmlFor="causeText" required={record.tier === 'capa'} wide><textarea id="causeText" aria-required={record.tier === 'capa'} rows={3} value={d.causeText} onChange={(e) => editor.set('causeText', e.target.value)} /></Field>
            : <Field label="Kế hoạch kiểm tra tiếp để xác định nguyên nhân" htmlFor="causePlan" required={record.tier === 'capa'} wide><textarea id="causePlan" aria-required={record.tier === 'capa'} rows={3} value={d.causeCheckPlan} onChange={(e) => editor.set('causeCheckPlan', e.target.value)} /></Field>}
          {editor.formActions(record.eqa_result_id ? () => {
            const problem = nceEqaCauseMissing(d)[0];
            if (problem) return { fields: [problem.code === 'cause-eqa-status' ? 'causeStatus' : 'causeCat'], message: problem.message };
          } : undefined)}
        </div>
      ) : (
        <dl className="nce-capa-details">
          <div><dt>Kết luận nguyên nhân</dt><dd>{NCE_CAUSE_STATUS_LABEL[record.cause_status] || 'Chưa kết luận'}</dd></div>
          {record.cause_status !== 'undetermined' && <div><dt>Nhóm nguyên nhân</dt><dd>{NCE_CAUSE_CATEGORY_LABEL[record.cause_category] || 'Chưa ghi nhận'}</dd></div>}
          <div><dt>{record.cause_status === 'undetermined' ? 'Kế hoạch kiểm tra tiếp' : 'Mô tả nguyên nhân'}</dt><dd>{record.cause_status === 'undetermined' ? record.cause_check_plan || 'Chưa ghi kế hoạch xác định nguyên nhân.' : record.cause_text || 'Chưa ghi nhận mô tả nguyên nhân.'}</dd></div>
        </dl>
      )}
    </Section>
  );
}
