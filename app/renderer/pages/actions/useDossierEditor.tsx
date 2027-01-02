import { discardDossierForm, useDossierForm } from '../../lib/dossier-drafts';
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { useNceStore } from '../../store/nce-store';
import { confirmDialog, infoDialog, reasonDialog } from '../../state/dialog-store';
import { findFieldControl, type FieldErrorMap, type FormError } from '../../lib/field-error';
import { useFormError } from '../../lib/useFormError';
import type { NceDossierView, NceUserOption } from '../../../shared/qc-api';
import { iqcContainmentMissing } from '../../../main/domain/nce/gates';
import { changedReleaseFindings, checklistLabel } from '../../../main/domain/nce/checklist';
import { dossierEditorPatch } from './dossier-patch';
import { savedChecklist, type MissingTarget, type NceStage } from './workflow';
import type { DossierError } from './dossier-session';
import { dateText, type DossierWrite, type DossierWriteOptions, type SectionDisclosure } from './shared';

export interface SectionProps {
  jump?: MissingTarget;
  versionFor: (draft: number) => number;
  dirtySteps: readonly NceStage[];
  dossier: NceDossierView;
  users: readonly NceUserOption[];
  busy: boolean;
  pending: boolean;
  run: (write: DossierWrite, options?: DossierWriteOptions) => Promise<boolean>;
  onIdentity?: () => void;
  error?: DossierError | null;
  disclosure?: SectionDisclosure;
  headingLevel?: 2 | 3;
  onSaved?: () => void;
  onContinue?: () => void;
}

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
  const { rootRef: formRoot, error: fieldError, errorId, handle: handleValidationError, clear: clearFieldError, set: setFieldError } = useFormError(fieldErrors);
  const set = <K extends keyof T>(key: K, value: T[K]) => {
    clearFieldError();
    setDraft((current) => current && { ...current, [key]: value });
  };
  const save = async (advance = false) => {
    if (!draft || !opened || !values) return;
    clearFieldError();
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
      const findings = changedReleaseFindings(record.source, savedChecklist(record.source, record.checklist_json, !!record.eqa_result_id), patch.checklist, !!record.eqa_result_id);
      if (findings.length) {
        if (!props.dossier.can.patient_impact) {
          await infoDialog('Cần người có quyền cho hoạt động trở lại đánh giá tác động và xác nhận thay đổi bất thường.');
          return;
        }
        const reason = await reasonDialog({
          title: 'Đánh giá lại tác động của bất thường',
          message: `Mục thay đổi: ${findings.map(key => checklistLabel(key, record.source, !!record.eqa_result_id)).join(', ')}. Chỉ xác nhận khi đã rà soát ảnh hưởng đến kết quả bệnh nhân và quyết định cho hoạt động trở lại vẫn phù hợp.`,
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
      handleValidationError,
    })) { clearFieldError(); setDraft(null); props.onSaved?.(); if (advance) props.onContinue?.(); }
  };
  const begin = () => {
    const data = initial();
    clearFieldError(); setOpened(data); setDraft(data);
    setDraftVersion(props.dossier.record.row_version);
  };
  const stale = props.versionFor(draftVersion) !== props.dossier.record.row_version;
  const cancel = () => void discardDossierForm(changed, () => { clearFieldError(); setDraft(null); });
  const buttons = (advance: boolean) => <>
    {stale && <span className="nce-editor-warning">Hồ sơ đã được cập nhật ở nơi khác</span>}
    <button type="button" className="btn ghost sm" disabled={props.pending} onClick={cancel}>Huỷ</button>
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
  return { draft, changed, stale, set, actions, begin, cancel, save, fieldError, formRoot, errorId, formActions };
}

/** Hai biểu mẫu dài dùng lỗi tại ô, cuộn đến đúng vị trí sau khi đã gắn lỗi. */
export function useDecisionError(fieldMap: FieldErrorMap) {
  const { rootRef: formRoot, error: fieldError, errorId, clear: clearFieldError, handle: handleValidationError } = useFormError(fieldMap);
  useEffect(() => {
    const field = fieldError?.fields[0];
    if (formRoot.current && field) findFieldControl(formRoot.current, field)?.scrollIntoView({ block: 'center' });
  }, [fieldError, formRoot]);
  return { formRoot, fieldError, errorId, clearFieldError, handleValidationError };
}
