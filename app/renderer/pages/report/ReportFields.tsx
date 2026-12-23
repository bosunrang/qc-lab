import { useState } from 'react';
import type { ReportForm, ReportFormKind } from '../../../shared/qc-api';
import { REPORT_FORM_LABELS, validateReportTemplate } from '../../../main/domain/report-template-validation';
import { DateField } from '../../components/DateField';
import { AsyncButton } from '../../components/AsyncButton';
import { FormErrorMessage } from '../../components/FormErrorMessage';
import { useFormError } from '../../lib/useFormError';
import { useReportStore } from '../../store/report-store';
import { errorDialog } from '../../state/dialog-store';
import { showToast } from '../../state/toast-store';

/** Ngày trống có chủ đích khác với ngày gõ sai chưa sửa. */
export function ReportDate({ id, label, value, onChange, invalid, onInvalid, error }: {
  id: string; label: string; value: string; onChange: (date: string) => void;
  invalid: boolean; onInvalid: (invalid: boolean) => void; error?: string;
}) {
  const message = invalid ? 'Nhập ngày hợp lệ theo dạng dd/mm/yyyy.' : error;
  const errorId = error && !invalid ? 'report-range-error' : id + '-error';
  return <div className="field">
    <label htmlFor={id}>{label}</label>
    <DateField id={id} value={value} onChange={date => { onInvalid(false); onChange(date); }}
      onInvalidText={() => onInvalid(true)} invalid={!!message} describedBy={message ? errorId : undefined} />
    {message && <p id={errorId} className="field-error" role="alert">{message}</p>}
  </div>;
}

/** Mỗi dòng sở hữu phần sửa của mình. Đồng bộ lại danh sách sau khi lưu
 * một mẫu vẫn giữ các trường đang gõ dở của những mẫu khác. */
export function TemplateFields({ kind, saved, disabled }: { kind: ReportFormKind; saved: ReportForm; disabled: boolean }) {
  const saveTemplate = useReportStore(s => s.saveTemplate);
  const [draft, setDraft] = useState<Partial<ReportForm>>({});
  const [invalidDate, setInvalidDate] = useState(false);
  const form = { ...saved, ...draft };
  const dirty = form.formCode !== saved.formCode || form.version !== saved.version || form.effectiveDate !== saved.effectiveDate;
  const codeId = 'reportFormCode-' + kind, versionId = 'reportFormVersion-' + kind, dateId = 'reportFormDate-' + kind;
  const validation = useFormError({ 'missing-form-code': codeId, 'missing-form-version': versionId, 'invalid-effective-date': dateId });
  function edit(key: keyof ReportForm, value: string) {
    validation.clear();
    setDraft(prev => {
      const next = { ...prev, [key]: value };
      if (value === saved[key]) delete next[key];
      return next;
    });
  }
  async function save() {
    const checked = validateReportTemplate({ kind, ...form });
    if (!checked.ok) { validation.handle(checked); return; }
    const result = await saveTemplate({ kind, ...checked.data.form });
    if (!result.ok) {
      if (!validation.handle(result.error)) await errorDialog(result.error.message);
      return;
    }
    setDraft(prev => Object.fromEntries(Object.entries(prev).filter(([key, value]) => value !== form[key as keyof ReportForm])));
    showToast(`Đã lưu biểu mẫu ${REPORT_FORM_LABELS[kind]}.`);
  }
  return <div className="report-template-fields" ref={validation.rootRef} role="group" aria-label={REPORT_FORM_LABELS[kind]}>
    <div className="report-template-name">{REPORT_FORM_LABELS[kind]}</div>
    <div className="field"><label htmlFor={codeId}>Mã biểu mẫu</label><input id={codeId} value={form.formCode} maxLength={40} onChange={e => edit('formCode', e.target.value)} /></div>
    <div className="field"><label htmlFor={versionId}>Phiên bản</label><input id={versionId} value={form.version} maxLength={20} onChange={e => edit('version', e.target.value)} /></div>
    <ReportDate id={dateId} label="Ngày hiệu lực" value={form.effectiveDate} onChange={date => edit('effectiveDate', date)} invalid={invalidDate} onInvalid={setInvalidDate} />
    <div className="report-template-action"><AsyncButton className="btn teal" onClick={save} disabled={disabled || invalidDate || !dirty} busyLabel="Đang lưu…">Lưu</AsyncButton></div>
    <FormErrorMessage rootRef={validation.rootRef} error={validation.error} id={validation.errorId} />
  </div>;
}
