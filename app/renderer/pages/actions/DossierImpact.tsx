import { discardDossierForm, useDossierForm } from '../../lib/dossier-drafts';
import { useState } from 'react';
import { EmptyState } from '../../components/EmptyState';
import { type FieldErrorMap } from '../../lib/field-error';
import { useNceStore } from '../../store/nce-store';
import { InfoIcon } from '../../components/BtnIcons';
import { patientReviewPrompt } from '../../../main/domain/nce/patient-impact';
import type { NceDecisionRow } from '../../../shared/qc-api';
import { NCE_PATIENT_OUTCOME_LABEL } from '../../../main/domain/nce/labels';
import { nceRunLabel } from '../../../main/domain/nce/presentation';
import { NCE_PATIENT_OUTCOMES, type NcePatientOutcome } from '../../../main/domain/nce/types';
import { uncorrectedPatientImpacts } from '../../../main/domain/nce/tier';
import { useMissingEditor, useDecisionError, type SectionProps } from './useDossierEditor';
import { Field, InlineFieldErrorContext, Section, timeText } from './shared';
import { decisionPayload as payload, type TechnicalPayload } from './decision-data';

interface ImpactPayload { outcome: NcePatientOutcome | ''; description: string; resultCount: number | null; reference: string; notified: string; correctsDecisionId?: string; correctionReason?: string; reviewBasis?: string; heldCount?: number | null; heldHandling?: string; reviewedCount?: number | null }
const IMPACT_CHOICES: Record<NcePatientOutcome, [string, string]> = {
  not_reported: ['Chưa trả kết quả', 'Đã giữ kịp toàn bộ kết quả'],
  reported_no_impact: ['Đã trả kết quả', 'Không ảnh hưởng lâm sàng'],
  reported_corrected: ['Cần sửa báo cáo', 'Đã trả, cần sửa hoặc thông báo'],
  not_applicable: ['Không liên quan', 'Sự cố không liên quan đến kết quả bệnh nhân'],
};
interface ImpactCoverage { lastAccepted: { date: string; runId: string } | null; through: { date: string; runId: string }; runCount: number }

function coverageText(coverage: ImpactCoverage | null | undefined): string {
  if (!coverage?.through) return 'Chưa ghi phạm vi đã rà soát';
  const start = coverage.lastAccepted ? `Sau lần đạt ${nceRunLabel(coverage.lastAccepted)}` : 'Từ lần chạy đầu tiên';
  return `${start} tới lần ${nceRunLabel(coverage.through)}`;
}

function impactTone(outcome: string): 'ok' | 'warn' | 'none' {
  if (outcome === 'reported_corrected') return 'warn';
  if (outcome === 'not_applicable') return 'none';
  return 'ok';
}

const IMPACT_FIELD_ERRORS: FieldErrorMap = {
  'missing-impact-review': 'impReviewBasis', 'missing-held-count': 'impHeldCount', 'missing-held-handling': 'impHeld', 'missing-reviewed-count': 'impReviewed',
  'invalid-outcome': 'impOutcome', 'outcome-not-applicable': 'impOutcome',
  'missing-description': 'impDesc', 'invalid-count': 'impCount', 'missing-count': 'impCount',
  'missing-affected-count': 'impCount', 'missing-reference': 'impRef', 'missing-notified': 'impNotified',
  'invalid-impact-correction': 'impCorrects', 'missing-impact-correction-reason': 'impCorrectionReason',
};

/** Đọc nguyên quyết định và phạm vi đã chụp; không thay bằng khoảng hiện tại. */
function ImpactDecision({ row, numbers }: { row: NceDecisionRow; numbers: ReadonlyMap<string, number> }) {
  const value = payload<ImpactPayload & { coverage?: ImpactCoverage | null }>(row);
  const tone = impactTone(value.outcome ?? '');
  return <li className="nce-impact-decision">
    <div className="nce-impact-decision-head">
      <div><strong>{NCE_PATIENT_OUTCOME_LABEL[value.outcome ?? ''] ?? 'Chưa ghi nhận kết luận'}</strong><span className="nce-impact-decision-meta">#{numbers.get(row.id)} · {row.actor_name} · {timeText(row.decided_at)}</span></div>
      <span className={`tag ${tone}`}>{value.resultCount ?? '—'}{value.reviewedCount != null && `/${value.reviewedCount}`} kết quả</span>
    </div>
    <dl className="nce-impact-decision-details">
      <div><dt>Căn cứ / cách rà soát</dt><dd>{value.description || 'Chưa ghi căn cứ / cách rà soát.'}</dd></div>
      {value.reviewedCount != null && <div><dt>Số kết quả</dt><dd>{value.resultCount} bị ảnh hưởng trên {value.reviewedCount} đã rà soát</dd></div>}
      {value.heldCount != null && <div><dt>Mẫu hoặc kết quả đang giữ</dt><dd>{value.heldCount}</dd></div>}
      {value.heldHandling && <div><dt>Xử lý mẫu và kết quả đang giữ</dt><dd>{value.heldHandling}</dd></div>}
      {value.reviewBasis && <div><dt>Đối chiếu và giải trình</dt><dd>{value.reviewBasis}</dd></div>}
      <div><dt>Phạm vi đã rà soát</dt><dd>{coverageText(value.coverage)}</dd></div>
      {value.reference && <div><dt>Mã tham chiếu</dt><dd>{value.reference}</dd></div>}
      {value.notified && <div><dt>Đã thông báo</dt><dd>{value.notified}</dd></div>}
      {value.correctionReason && <div><dt>Đính chính quyết định #{numbers.get(value.correctsDecisionId ?? '') ?? '—'}</dt><dd>{value.correctionReason}</dd></div>}
    </dl>
  </li>;
}

export function PatientImpactSection(props: SectionProps) {
  const { record, decisions, suspect_window: window_, can } = props.dossier;
  const recordImpact = useNceStore((s) => s.recordPatientImpact);
  const impacts = decisions.filter((d) => d.type === 'patient_impact');
  const numbers = new Map(impacts.map((row, index) => [row.id, index + 1]));
  const correctable = uncorrectedPatientImpacts(impacts.map(row => ({
    ...payload<ImpactPayload>(row), decisionId: row.id, row,
  })));
  const [draftForm, setForm] = useState<ImpactPayload | null>(null);
  const form = can.patient_impact ? draftForm : null;
  const technical = decisions.filter(item => item.type === 'technical_assessment').at(-1);
  const assessment = technical && payload<TechnicalPayload>(technical);
  const reviewPrompt = record.source === 'iqc' ? patientReviewPrompt(form?.outcome ?? '', props.dossier.accepted_before_trigger ?? 0, assessment) : '';
  const reported = form?.outcome === 'reported_no_impact' || form?.outcome === 'reported_corrected';
  const heldRequired = record.source === 'iqc' || !!record.hold_results;
  const countRequired = reported || form?.outcome === 'not_reported' || record.source === 'iqc';
  const changed = useDossierForm(draftForm, 'impact');
  const [scope, setScope] = useState<{ key?: string; runs: string[] }>({ runs: [] });
  const currentScope = { key: props.dossier.impact_scope_key, runs: window_?.runs.map(nceRunLabel) ?? [] };
  const scopeChanged = !!form && scope.key !== currentScope.key;
  const [draftVersion, setDraftVersion] = useState(0);
  const { formRoot, fieldError, errorId, clearFieldError, handleValidationError } = useDecisionError(IMPACT_FIELD_ERRORS);
  const allowUnrelated = record.source !== 'iqc' && (record.source !== 'eqa' || (!!record.cause_status && record.cause_status !== 'undetermined'
    && ['eqa_administrative', 'eqa_program'].includes(record.cause_category)));
  const outcomes = NCE_PATIENT_OUTCOMES.filter(key => allowUnrelated || key !== 'not_applicable');
  const extended = !!window_ && (window_.onset.date !== window_.trigger.date || window_.onset.runId !== window_.trigger.runId);
  const scopeProblems = props.dossier.missing.filter((item) => item.code.startsWith('patient-impact-'));
  function startForm() {
    clearFieldError();
    setScope(currentScope);
    setDraftVersion(record.row_version);
    setForm({ outcome: '', description: '', resultCount: null, reference: '', notified: '' });
  }
  function set<K extends keyof ImpactPayload>(key: K, value: ImpactPayload[K]) {
    clearFieldError();
    setForm((current) => current ? { ...current, [key]: value } : current);
  }
  function chooseOutcome(outcome: NcePatientOutcome) {
    clearFieldError();
    // Số kết quả bị ảnh hưởng và số đã rà soát là hai đại lượng khác nhau.
    setForm(current => current && {
      ...current, outcome, reviewBasis: '',
      ...(outcome === 'reported_corrected' && { correctsDecisionId: '', correctionReason: '' }),
      resultCount: (current.outcome === 'reported_corrected') !== (outcome === 'reported_corrected') ? null : current.resultCount,
      reviewedCount: outcome !== 'reported_corrected' ? null
        : current.outcome === 'reported_corrected' ? current.reviewedCount
        : current.outcome === 'reported_no_impact' ? current.resultCount : null,
    });
  }
  async function save(advance = false) {
    if (!form || scopeChanged) return;
    clearFieldError();
    // Giữ nội dung sửa báo cáo trong bản nháp, chỉ gửi khi chọn kết luận tương ứng.
    const impact = form.outcome === 'reported_corrected' ? form : { ...form, reference: '', notified: '' };
    const ok = await props.run((base) => recordImpact({ ...base, expectedVersion: props.versionFor(draftVersion), impactScopeKey: scope.key, impact }), {
      handleValidationError,
    });
    if (ok) { clearFieldError(); setForm(null); if (advance) props.onContinue?.(); }
  }
  useMissingEditor(props, 'impact', can.patient_impact && !form ? startForm : null);
  return (
    <Section title="Ảnh hưởng kết quả bệnh nhân"
      actions={can.patient_impact && impacts.length > 0 && !form ? <button type="button" className="btn ghost sm" onClick={startForm}>Ghi quyết định mới</button> : null}>
      <div className="nce-impact-layout">
        <div className="nce-impact-scope">
          <div className="nce-impact-heading">
            <h3>{record.status === 'closed' || record.status === 'cancelled' ? 'Phạm vi đã ghi nhận' : 'Phạm vi cần rà soát'}</h3>
            {window_ && <span><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12h5l3-9 4 18 3-9h5" /></svg>{window_.runs.length} lần chạy QC</span>}
          </div>
          {window_ ? (
            <div className="nce-impact-window">
              <span title={window_.last_accepted?.runId || undefined}>{window_.last_accepted ? <>Sau lần QC đạt cuối <strong>{nceRunLabel(window_.last_accepted)}</strong></> : 'Từ lần chạy đầu tiên hiện có'}</span>
              <span aria-hidden="true">→</span>
              <span title={window_.rerun?.runId || undefined}>{window_.rerun ? <>Trước lần QC chạy lại <strong>{nceRunLabel(window_.rerun)}</strong></> : 'Đến khi cho phép hoạt động trở lại'}</span>
            </div>
          ) : <p className="nce-note">Chưa xác định được khoảng nghi ngờ từ dữ liệu QC của hồ sơ.</p>}
          <div className="nce-impact-caution" role="note">
            <InfoIcon />
            <div>
              {extended && window_ && <p>{window_.onset_rules.length ? 'Luật ' + window_.onset_rules.join(', ') : 'Vi phạm'} đếm qua nhiều lần chạy: chuỗi vi phạm bắt đầu từ lần {nceRunLabel(window_.onset)}, nên các lần chạy từng được chấp nhận trong chuỗi cũng thuộc khoảng nghi ngờ.</p>}
              <p>QC chạy lại đạt không tự xác nhận tính hợp lệ của kết quả đã trả.</p>
            </div>
          </div>
        </div>
        {/* Quyết định nằm ngay dưới phạm vi; form ghi mở trong khung này. Chưa
            có quyết định thì chỉ một dòng nhắc, không chiếm nửa khung trống. */}
        <div className="nce-impact-decisions">
          {!form && impacts.length > 0 ? <>
            <h3>Quyết định gần nhất</h3>
            <ol className="nce-impact-decision-list"><ImpactDecision row={impacts.at(-1)!} numbers={numbers} /></ol>
            {impacts.length > 1 && <details className="nce-impact-history">
              <summary>Lịch sử quyết định ({impacts.length - 1})</summary>
              <ol className="nce-impact-decision-list">{impacts.slice(0, -1).reverse().map((row) => <ImpactDecision key={row.id} row={row} numbers={numbers} />)}</ol>
            </details>}
          </> : !form && <EmptyState size="compact" title="Chưa có quyết định" action={can.patient_impact && <button type="button" className="btn ghost" onClick={startForm}>Ghi quyết định</button>}>Ghi kết luận sau khi rà soát các kết quả trong phạm vi trên.</EmptyState>}
          {scopeProblems.length > 0 && <div className="alert warn"><ul className="nce-list">{scopeProblems.map((item) => <li key={item.code}>{item.message}</li>)}</ul></div>}
          {can.edit && !can.patient_impact && <p className="hint-inline">Bạn cần được cấp quyền đánh giá ảnh hưởng bệnh nhân để ghi quyết định. Liên hệ quản trị viên để cấp quyền.</p>}
          {form && <InlineFieldErrorContext.Provider value={fieldError ? { field: fieldError.fields[0], id: errorId, message: fieldError.message } : null}><div className="nce-impact-form" ref={formRoot}>
            {scopeChanged && <div className="alert warn" role="alert">
              Phạm vi hoặc bằng chứng QC đã thay đổi. Rà soát lại trước khi ghi quyết định.
              {currentScope.runs.some(run => !scope.runs.includes(run)) && <p>Thêm lần QC: {currentScope.runs.filter(run => !scope.runs.includes(run)).join(', ')}.</p>}
              {scope.runs.some(run => !currentScope.runs.includes(run)) && <p>Không còn trong phạm vi: {scope.runs.filter(run => !currentScope.runs.includes(run)).join(', ')}.</p>}
              <button type="button" className="btn ghost sm" disabled={props.busy} onClick={() => setScope(currentScope)}>Đã rà soát lại</button>
            </div>}
            {props.versionFor(draftVersion) !== record.row_version && <p className="nce-editor-warning">Hồ sơ đã được cập nhật ở nơi khác</p>}
            <fieldset className="nce-impact-outcome">
              <legend>Kết luận <span className="req" aria-hidden="true">*</span></legend>
              <div className="nce-impact-choices">
                {outcomes.map(outcome => {
                  const [title, detail] = IMPACT_CHOICES[outcome];
                  const selected = form.outcome === outcome;
                  return <label className={selected ? 'choice-card is-selected' : 'choice-card'} key={outcome}>
                    <input type="radio" name="impactOutcome" value={outcome} required
                      id={outcome === (form.outcome || outcomes[0]) ? 'impOutcome' : undefined}
                      checked={selected} onChange={() => chooseOutcome(outcome)} />
                    <span><strong>{title}</strong><small>{detail}</small></span>
                  </label>;
                })}
              </div>
              {fieldError?.fields[0] === 'impOutcome' && <p className="field-error" id={errorId} role="alert">{fieldError.message}</p>}
            </fieldset>
            <div className="nce-impact-form-grid">
              <Field label={form.outcome === 'reported_corrected' ? 'Số kết quả bị ảnh hưởng' : 'Số kết quả đã rà soát'} htmlFor="impCount" required={countRequired}><input id="impCount" aria-required={countRequired} type="number" min={reported ? 1 : 0} step={1} value={form.resultCount ?? ''} onChange={(e) => set('resultCount', e.target.value === '' ? null : Number(e.target.value))} /></Field>
              <Field label="Căn cứ và cách rà soát" htmlFor="impDesc" required>
                <textarea id="impDesc" aria-required="true" aria-describedby="impPrivacy" rows={1} value={form.description} onChange={(e) => set('description', e.target.value)} />
                <p className="nce-impact-privacy" id="impPrivacy">Chỉ ghi mã tham chiếu cần thiết. Không nhập thông tin định danh người bệnh.</p>
              </Field>
            </div>
            {form.outcome === 'not_reported' && <Field label="Số mẫu hoặc kết quả đang giữ" htmlFor="impHeldCount" required={heldRequired}>
              <input id="impHeldCount" aria-required={heldRequired} type="number" min={0} step={1} placeholder="0 nếu không có" value={form.heldCount ?? ''} onChange={e => set('heldCount', e.target.value === '' ? null : Number(e.target.value))} />
            </Field>}
            {form.outcome === 'not_reported' && (!!form.resultCount || !!form.heldCount) && <Field label="Hướng xử lý mẫu và kết quả đang giữ" htmlFor="impHeld" required wide>
              <textarea id="impHeld" aria-required="true" rows={2} maxLength={2000} placeholder="Chạy lại sau khi QC đạt, lấy lại mẫu hoặc huỷ; người thực hiện…"
                value={form.heldHandling ?? ''} onChange={e => set('heldHandling', e.target.value)} />
            </Field>}
            {reviewPrompt && <Field label="Đối chiếu và giải trình" htmlFor="impReviewBasis" required wide>
              <p className="nce-note" id="impReviewHint">{reviewPrompt}</p>
              <textarea id="impReviewBasis" aria-required="true" aria-describedby="impReviewHint" rows={2} maxLength={2000}
                value={form.reviewBasis ?? ''} onChange={e => set('reviewBasis', e.target.value)} />
            </Field>}
            {!!correctable.length && form.outcome && form.outcome !== 'reported_corrected' && <div className="nce-impact-form-grid">
              <Field label="Đính chính quyết định nhập nhầm" htmlFor="impCorrects">
                <select id="impCorrects" value={form.correctsDecisionId ?? ''} onChange={e => { set('correctsDecisionId', e.target.value); set('correctionReason', ''); }}>
                  <option value="">Ghi quyết định mới, giữ yêu cầu CAPA</option>
                  {correctable.map(({ row, reference }) => <option key={row.id} value={row.id}>#{numbers.get(row.id)} · {timeText(row.decided_at)} · {row.actor_name} · {reference}</option>)}
                </select>
              </Field>
              {form.correctsDecisionId && <Field label="Căn cứ đính chính" htmlFor="impCorrectionReason" required>
                <input id="impCorrectionReason" aria-required="true" maxLength={2000} value={form.correctionReason ?? ''} onChange={e => set('correctionReason', e.target.value)} />
                <p className="nce-impact-privacy">Chỉ đính chính khi nhập nhầm. Hoàn tất sửa báo cáo vẫn cần CAPA.</p>
              </Field>}
            </div>}
            {form.outcome === 'reported_corrected' && <div className="nce-impact-form-grid">
              <Field label="Tổng số kết quả đã rà soát" htmlFor="impReviewed" required><input id="impReviewed" aria-required="true" type="number" min={1} step={1} value={form.reviewedCount ?? ''} onChange={(e) => set('reviewedCount', e.target.value === '' ? null : Number(e.target.value))} /></Field>
              <Field label="Mã phiếu sửa báo cáo / tham chiếu" htmlFor="impRef" required><input id="impRef" aria-required="true" value={form.reference} onChange={(e) => set('reference', e.target.value)} /></Field>
              <Field label="Người nhận, thời điểm và kênh thông báo" htmlFor="impNotified" required><input id="impNotified" aria-required="true" value={form.notified} onChange={(e) => set('notified', e.target.value)} /></Field>
            </div>}
            <div className="nce-form-actions nce-editor-actions">
              <button type="button" className="btn ghost sm" disabled={props.pending} onClick={() => void discardDossierForm(changed, () => { clearFieldError(); setForm(null); })}>Huỷ</button>
              <button type="button" className={props.onContinue ? 'btn ghost sm' : 'btn sm'} disabled={props.busy || scopeChanged} onClick={() => void save()}>Ghi quyết định</button>
              {props.onContinue && <button type="button" className="btn" disabled={props.busy || scopeChanged} onClick={() => void save(true)}>Lưu và tiếp tục →</button>}
            </div>
          </div></InlineFieldErrorContext.Provider>}
        </div>
      </div>
    </Section>
  );
}
