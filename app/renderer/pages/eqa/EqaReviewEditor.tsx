import { useRef, useState } from 'react';
import type { EqaCarDecision, EqaCoverageAlternative, EqaReportReview, EqaReportView, EqaReviewAssessment, EqaReviewDraft, EqaReviewKind } from '../../../shared/qc-api';
import { EQA_ASSESSMENT_LABELS, EQA_CAR_LABELS, EQA_PAPER_LIMITS, usesCarReference } from '../../../main/domain/eqa/report-form';
import { useFormError } from '../../lib/useFormError';
import { eqaReviewDateNotice } from '../../../main/domain/eqa/report-source';
import { ALTERNATIVE_FIELDS, ALTERNATIVE_KEYS, ALTERNATIVE_LIMIT, parseEqaReview, validAlternative } from '../../../main/domain/eqa/review-input';
import { usePageDay } from '../../lib/useBusinessDay';
import { FormErrorMessage } from '../../components/FormErrorMessage';
import { DateField } from '../../components/DateField';
import { RowActionIcon } from '../../components/RowActionButton';
import { confirmDialog, errorDialog } from '../../state/dialog-store';
import { showToast } from '../../state/toast-store';
import { numText } from './shared';

const CAR_OPTIONS: Record<EqaCarDecision, string> = {
  pending: 'Chưa ghi nhận', not_required: 'Không đề xuất', proposed: 'Đề xuất CAR', recorded: 'Đã lập hồ sơ',
};

const PHASES = [
  { kind: 'preliminary_review', label: 'Sơ khởi' },
  { kind: 'analysis_review', label: 'Phân tích' },
] as const;

function CoverageFields({ missing, byTest, onChange }: {
  missing: EqaReportView['coverage']['missing'];
  byTest: ReadonlyMap<string, EqaCoverageAlternative>;
  onChange: (alternatives: EqaCoverageAlternative[]) => void;
}) {
  function update(testId: string, field: keyof typeof ALTERNATIVE_FIELDS, value: string) {
    const current = byTest.get(testId) ?? { testId, method: '', reason: '', result: '' };
    const next = { ...current, [field]: value };
    const entries = new Map(byTest);
    if (ALTERNATIVE_KEYS.some(key => next[key])) entries.set(testId, next);
    else entries.delete(testId);
    onChange([...entries.values()]);
  }
  return missing.map(({ test_id, test_name, instrument_name }) => (
    <fieldset key={test_id} className="eqa-coverage-fields">
      <legend>{test_name} · {instrument_name}</legend>
      {ALTERNATIVE_KEYS.map(field => {
        const name = `${field}-${test_id}`;
        return <div className="field" key={name}>
          <label htmlFor={name}>{ALTERNATIVE_FIELDS[field]}</label>
          <input id={name} name={name} maxLength={ALTERNATIVE_LIMIT} value={byTest.get(test_id)?.[field] ?? ''}
            onChange={e => update(test_id, field, e.target.value)} />
        </div>;
      })}
    </fieldset>
  ));
}

function warningSummary(report: EqaReportView) {
  const count = report.totals.warn;
  const row = count === 1 && report.scope.roundId
    ? report.rounds[0]?.results.find(r => r.class === 'warn') : undefined;
  if (!row) return count + ' cảnh báo';
  return row.test_name + ' · z = ' + (row.z_official > 0 ? '+' : '') + numText(row.z_official);
}

export function EqaReviewEditor({ label, report, draft, signed, dirty, stale, canSign, busy, pendingPreliminary, readOnly = false, onChange, onKind, onBusy, onSaved, onReset, onRefresh }: {
  label: string; report: EqaReportView; draft: EqaReviewDraft; dirty: boolean; stale: boolean; canSign: boolean; busy: boolean;
  readOnly?: boolean; pendingPreliminary: boolean; signed?: EqaReportReview;
  onChange: (patch: Partial<EqaReviewDraft>) => void; onKind: (kind: EqaReviewKind) => void;
  onBusy: (busy: boolean) => void; onSaved: () => void; onReset: () => Promise<boolean>; onRefresh: () => void;
}) {
  const today = usePageDay();
  const signing = useRef(false);
  const [editingId, setEditingId] = useState('');
  const [showAppointment, setShowAppointment] = useState(false);
  const annual = draft.kind === 'system_review';
  const signedKinds = new Set(report.reviews.filter(r => r.current).map(r => r.kind));
  const preliminary = draft.kind === 'preliminary_review';
  const appointmentVisible = annual || showAppointment || !!draft.nextReviewDate;
  const summary = !readOnly && !dirty && signed && signed.id !== editingId;
  const signLabel = annual ? 'Ký phiếu hệ thống' : preliminary ? 'Ký sơ khởi' : 'Ký phân tích';
  const byTest = new Map(draft.alternatives.map(entry => [entry.testId, entry]));
  const map: Record<string, string> = {
    conclusion: 'conclusion', communication: 'communication', warningNote: 'warningNote', assessment: 'assessment',
    receivedDate: 'receivedDate', nextReviewDate: 'nextReviewDate', communicationDate: 'communicationDate',
    carDecision: 'carDecision', carReference: 'carReference',
  };
  if (annual) {
    for (const { test_id } of report.coverage.missing) {
      const entry = byTest.get(test_id);
      const field = ALTERNATIVE_KEYS.find(key => !validAlternative(entry?.[key]));
      if (field) map[`alternative-${test_id}`] = `${field}-${test_id}`;
    }
  }
  const { rootRef, error, errorId, handle, clear } = useFormError(map);
  const needsPreliminary = draft.kind === 'analysis_review' && (pendingPreliminary || !signedKinds.has('preliminary_review'));
  const fieldsDisabled = readOnly || busy || !canSign;
  const update = (patch: Partial<EqaReviewDraft>) => { if (!readOnly) { onChange(patch); clear(); } };

  async function sign() {
    if (readOnly || busy || signing.current || stale || !canSign || needsPreliminary) return;
    const checked = parseEqaReview(report, draft, today);
    if (!checked.ok) {
      if (!handle(checked.error)) await errorDialog(checked.error.message);
      return;
    }
    signing.current = true; onBusy(true); clear();
    try {
      // Ngày tạo tệp chỉ là căn cứ tham khảo, người ký quyết định ngày nhận thật.
      const notice = report.scope.roundId && report.rounds.length === 1 ? eqaReviewDateNotice(report.rounds[0], draft.receivedDate) : null;
      const period = report.scope.roundId ? report.rounds[0].round.round + ' / ' + report.scope.year : 'Cả năm ' + report.scope.year;
      const step = draft.kind === 'system_review' ? 'Xem xét hệ thống' : draft.kind === 'analysis_review' ? 'Phân tích' : 'Sơ khởi';
      const context = [label, period, step, report.program_name].join(' · ');
      if (!notice && !await confirmDialog(context, { title: signLabel + '?', confirmLabel: 'Xác nhận ký', danger: false })) return;
      if (notice && !await confirmDialog(context + '\n' + notice, { title: 'Kiểm tra ngày nhận báo cáo', confirmLabel: 'Ký với ngày này', cancelLabel: 'Sửa ngày', danger: false })) return;
      const result = await window.qcApi.reviewEqaReport({ data: draft });
      if (!result.ok) {
        if (result.error.code === 'stale') onRefresh();
        if (!handle(result.error)) await errorDialog(result.error.message);
        return;
      }
      showToast('Đã ghi xem xét báo cáo ngoại kiểm.'); onSaved();
    } catch (e) { await errorDialog(e instanceof Error ? e.message : 'Không ghi được xem xét.'); }
    finally { signing.current = false; onBusy(false); }
  }

  return <>
    <div className="eqa-report-editor-body">
      {report.scope.roundId ? <div className="dayseg eqa-review-phases" role="group" aria-label="Phần xem xét">
        {PHASES.map(({ kind, label }) => (
          <button key={kind} type="button" className={draft.kind === kind ? 'on' : ''} aria-pressed={draft.kind === kind} aria-description={signedKinds.has(kind) ? 'Đã ký' : undefined}
            disabled={busy || readOnly} onClick={() => onKind(kind)}>
            {label}{signedKinds.has(kind) && <span aria-hidden="true"> ✓</span>}
          </button>
        ))}
      </div> : <p className="eqa-note">Xem xét hệ thống cả năm</p>}
      {readOnly && <p className="eqa-note">Đang xem thông tin phiếu đã lưu. Trở về bản đang sửa để tiếp tục nhập.</p>}
      {!readOnly && !canSign && <p className="eqa-note">Bạn có thể xem phiếu. Cần quyền duyệt hồ sơ để sửa và ký xem xét.</p>}
      {!readOnly && needsPreliminary && <p className="eqa-note">Ký xem xét sơ khởi trước khi ký phân tích. Nội dung đang nhập vẫn được giữ.</p>}
      {summary ? <div className="eqa-signed-summary">
        <div><b>{signed.actor_name}</b> · {new Date(signed.decided_at).toLocaleDateString('vi-VN')}
          <p>{EQA_ASSESSMENT_LABELS[signed.assessment]}</p></div>
        <div><b>{draft.kind === 'preliminary_review' ? 'Nhận xét sơ khởi' : 'Nhận định và hướng xử lý'}</b>
          <p>{signed.conclusion}</p></div>
      </div> : <div ref={rootRef} className="eqa-review-form">
        <fieldset className="eqa-review-fields" disabled={fieldsDisabled}>
          <div className={annual ? undefined : 'eqa-review-pair'}>
            {!annual && <DateField name="receivedDate" label="Ngày nhận báo cáo" disabled={fieldsDisabled}
              value={draft.receivedDate} onChange={(receivedDate) => update({ receivedDate })} />}
            <div className="field">
              <label htmlFor="eqa-review-assessment">Đánh giá</label>
              <select id="eqa-review-assessment" name="assessment" value={draft.assessment}
                onChange={(e) => update({ assessment: e.target.value as EqaReviewAssessment })}>
                {Object.entries(EQA_ASSESSMENT_LABELS).map(([key, text]) => <option key={key} value={key}>{text}</option>)}
              </select>
            </div>
          </div>
          <div className="field">
            <label className="eqa-review-label" htmlFor="eqa-review-conclusion">
              {preliminary ? 'Nhận xét sơ khởi' : 'Nhận định và hướng xử lý'}
              <span className="eqa-note" aria-hidden="true">{draft.conclusion.length}/{EQA_PAPER_LIMITS.conclusion}</span>
            </label>
            <textarea id="eqa-review-conclusion" name="conclusion" rows={3} maxLength={EQA_PAPER_LIMITS.conclusion}
              placeholder={fieldsDisabled ? undefined : preliminary ? 'Ghi nhận xét sau khi đối chiếu báo cáo…' : 'Ghi nhận xu hướng, kết luận và hướng xử lý…'}
              value={draft.conclusion} onChange={(e) => update({ conclusion: e.target.value })} />
          </div>
          {report.totals.warn > 0 && <div className="field eqa-review-section">
            <label className="eqa-review-label" htmlFor="eqa-review-warning">
              Xử lý cảnh báo
              <span className="eqa-review-warning">{warningSummary(report)}</span>
            </label>
            <textarea id="eqa-review-warning" name="warningNote" rows={2} maxLength={EQA_PAPER_LIMITS.warningNote}
              placeholder={fieldsDisabled ? undefined : 'Cách xử lý hoặc lý do không điều tra…'}
              value={draft.warningNote} onChange={(e) => update({ warningNote: e.target.value })} />
          </div>}
          <div className="field eqa-review-section">
            {!annual && !readOnly && canSign && <button type="button" className="eqa-review-link eqa-appointment-toggle"
              aria-controls="eqa-appointment" aria-expanded={appointmentVisible} disabled={busy || !!draft.nextReviewDate}
              hidden={!!draft.nextReviewDate} onClick={() => setShowAppointment(v => !v)}>
              {appointmentVisible ? 'Ẩn ngày hẹn' : 'Hẹn xem xét'}
            </button>}
            <label htmlFor="eqa-review-communication">Truyền đạt cho nhân viên</label>
            <textarea id="eqa-review-communication" name="communication" rows={2} maxLength={EQA_PAPER_LIMITS.communication}
              placeholder={fieldsDisabled ? undefined : 'Nội dung trao đổi và người nhận…'}
              value={draft.communication} onChange={(e) => update({ communication: e.target.value })} />
          </div>
          <div className="eqa-review-pair">
            <DateField name="communicationDate" label="Ngày truyền đạt" disabled={fieldsDisabled}
              value={draft.communicationDate || ''} onChange={(communicationDate) => update({ communicationDate })} />
            <div className="field">
              <label htmlFor="eqa-review-car">Đề xuất CAR</label>
              <select id="eqa-review-car" name="carDecision" value={draft.carDecision}
                title={EQA_CAR_LABELS[draft.carDecision || 'pending']}
                onChange={(e) => update({ carDecision: e.target.value as EqaCarDecision,
                  ...(!usesCarReference(e.target.value) && { carReference: '' }) })}>
                {Object.entries(CAR_OPTIONS).map(([key, text]) => <option key={key} value={key}>{text}</option>)}
              </select>
            </div>
          </div>
          {usesCarReference(draft.carDecision) && <div className="field">
            <label htmlFor="eqa-review-car-reference">Mã hồ sơ CAR / NCE{draft.carDecision === 'proposed' ? ' (nếu có)' : ''}</label>
            <input id="eqa-review-car-reference" name="carReference" maxLength={EQA_PAPER_LIMITS.carReference}
              value={draft.carReference || ''} onChange={(e) => update({ carReference: e.target.value })} />
          </div>}
          <div id="eqa-appointment" hidden={!appointmentVisible}>
            <DateField name="nextReviewDate" label={annual ? 'Ngày hẹn xem xét tiếp theo' : 'Ngày hẹn xem xét tiếp theo (nếu có)'}
              disabled={fieldsDisabled} value={draft.nextReviewDate} onChange={(nextReviewDate) => update({ nextReviewDate })} />
          </div>
          {annual && <CoverageFields missing={report.coverage.missing} byTest={byTest}
            onChange={alternatives => update({ alternatives })} />}
        </fieldset>
        <FormErrorMessage rootRef={rootRef} error={error} id={errorId} />
      </div>}
    </div>
    {!readOnly && canSign && <div className="eqa-editor-footer">
      {summary ? <button type="button" className="btn ghost" disabled={busy} onClick={() => setEditingId(signed.id)}>Chỉnh sửa</button> : <>
        <button type="button" className="btn ghost" disabled={busy || (!dirty && !signed)}
          onClick={async () => {
            if (dirty && !await onReset()) return;
            setEditingId('');
            setShowAppointment(false);
            clear();
          }}>Bỏ thay đổi</button>
        <button type="button" className="btn teal" disabled={busy || stale || needsPreliminary} onClick={() => void sign()}>
          <RowActionIcon kind="edit" />
          {signing.current ? 'Đang ký…' : signLabel}
        </button>
      </>}
    </div>}
  </>;
}
