import { useLayoutEffect, useRef } from 'react';
import { FormErrorMessage } from '../../components/FormErrorMessage';
import { useNceStore } from '../../store/nce-store';
import { reasonDialog } from '../../state/dialog-store';
import { type FieldErrorMap } from '../../lib/field-error';
import type { NceDossierView } from '../../../shared/qc-api';
import { nceEqaCauseMissing } from '../../../main/domain/nce/gates';
import { NCE_CAUSE_CATEGORY_LABEL, NCE_CAUSE_STATUS_LABEL, NCE_RISK_LEVEL_LABEL, NCE_TIER_LABEL } from '../../../main/domain/nce/labels';
import { nceRiskText } from '../../../main/domain/nce/presentation';
import { matrixLevel } from '../../../main/domain/nce/risk-matrix';
import { dateText, Field, OptionSelect, Section } from './shared';
import { useEditor, useMissingEditor, type SectionProps } from './useDossierEditor';

const TIER_FIELD_ERRORS: FieldErrorMap = {
  'risk-matrix': 'riskL',
  'tier-capa-required': 'tierSel',
  'tier-reason': 'tierReason',
  'invalid-tier': 'tierSel', 'invalid-risk-scale': ['riskS', 'riskP'], 'invalid-risk-level': 'riskL',
};
const CAUSE_FIELD_ERRORS: FieldErrorMap = {
  'invalid-cause-status': 'causeStatus', 'invalid-cause-category': 'causeCat',
};

function RiskScale({ id, label, value, onChange }: { id: string; label: string; value: number; onChange: (value: number) => void }) {
  return <fieldset className="field nce-risk-choice">
    <legend>{label}<span className="req" aria-hidden="true"> *</span></legend>
    <div className="nce-risk-scale">
      {[1, 2, 3, 4, 5].map(n => <label key={n}>
        <input type="radio" name={id + 'Options'} id={(value || 1) === n ? id : undefined}
          value={n} required checked={value === n} onChange={() => onChange(n)} />
        <span>{n}</span>
      </label>)}
    </div>
  </fieldset>;
}

const tierChoices = [
  { value: 'low', label: 'Xử lý nhanh', detail: 'Ghi nhận và xử lý tại chỗ' },
  { value: 'capa', label: 'Điều tra & CAPA', detail: 'Tìm nguyên nhân, theo dõi hiệu lực' },
] as const;

export function useTierRiskEditor(props: SectionProps) {
  const { record } = props.dossier;
  return useEditor(props, 'capa', () => ({
    tier: record.tier, tierReason: record.tier_reason, riskSeverity: record.risk_severity, riskProbability: record.risk_probability,
    riskLevel: record.risk_level, riskBasis: record.risk_basis,
  }), TIER_FIELD_ERRORS);
}

export function TierRiskSection(props: SectionProps & { autoEdit: boolean; editor: ReturnType<typeof useTierRiskEditor> }) {
  const { record, can, capa_triggers: triggers, recurrence } = props.dossier;
  const attachRun = useNceStore(s => s.attachRun);
  async function correctEntry(item: NonNullable<NceDossierView['repeat_reviews']>[number]) {
    const reason = await reasonDialog({ title: 'Đính chính lần QC nhập nhầm', label: 'Căn cứ đính chính', minLength: 10, confirmLabel: 'Đính chính',
      message: `Lần ${item.run.runId} ngày ${dateText(item.run.date)} đã huỷ do nhập nhầm. ${item.reasons.join(' ')} Xác nhận chỉ bỏ tiêu chí QC tiếp tục bị loại cho lần này. Bằng chứng gốc vẫn được lưu.` });
    if (reason) await props.run(base => attachRun({ ...base, expectedVersion: record.row_version, run: item.run, entryCorrection: { fingerprint: item.fingerprint, reason } }));
  }
  const { editor, autoEdit } = props;
  useMissingEditor(props, 'tier', can.edit && !editor.draft ? editor.begin : null);
  const d = can.edit ? editor.draft : null;
  const { begin, changed, stale, cancel } = editor;
  const reasons = useRef({ low: '', capa: '' });
  useLayoutEffect(() => {
    // Biểu mẫu tự mở chưa nhập gì cần theo phiên bản mới nhất của hồ sơ.
    // Khi đã nhập, giữ nguyên bản nháp và cảnh báo xung đột như các bước khác.
    if (d) {
      if (!changed && stale && !props.busy) cancel();
      return;
    }
    reasons.current = { low: '', capa: '' };
    if (autoEdit && can.edit && !props.busy) begin();
  }, [autoEdit, can.edit, props.busy, d, begin, changed, stale, cancel]);
  const matrix = props.dossier.risk_matrix;
  const expected = d && matrixLevel(matrix, d.riskSeverity, d.riskProbability);
  function changeAxis(axis: 'riskSeverity' | 'riskProbability', value: number) {
    if (!d) return;
    const next = { ...d, [axis]: value };
    editor.set(axis, value);
    if (matrix) editor.set('riskLevel', matrixLevel(matrix, next.riskSeverity, next.riskProbability));
  }
  return (
    <Section group="tier" title="Phân tầng và đánh giá nguy cơ" hideHeader={!props.disclosure} actions={editor.actions(can.edit)} disclosure={props.disclosure} headingLevel={props.headingLevel}>
      {props.dossier.repeat_reviews?.map(item => <div key={item.fingerprint} className="alert info">
        {dateText(item.run.date)} · lần {item.run.runId} · {item.levels.map(l => 'M' + l).join(', ')} · {item.corrected ? 'Đã đính chính lỗi nhập liệu' : 'Điểm gây loại đã huỷ do nhập nhầm'}
        {!item.corrected && can.patient_impact && <button type="button" className="btn ghost sm" disabled={props.busy || props.dirtySteps.length > 0} onClick={() => void correctEntry(item)}>Đính chính</button>}
      </div>)}
      {triggers.length > 0 && (
        <div className="alert warn">Phải xử lý theo CAPA đầy đủ vì: {triggers.map((t) => t.message).join('; ')}.</div>
      )}
      {recurrence && !triggers.some((t) => t.code === 'recurrence') && <div className="alert warn">Có hồ sơ cùng xét nghiệm, cùng loại sai số trong cửa sổ theo dõi tái diễn.</div>}
      {!!props.dossier.nearby_incidents?.length && <div className="alert warn">
        {record.source === 'iqc' ? 'Có sự cố cùng xét nghiệm, khác loại sai số trong thời gian theo dõi.' : 'Có hồ sơ cùng nguồn trong thời gian theo dõi.'} Rà soát mối liên quan trước khi phân tầng.
        <ul className="nce-list">{props.dossier.nearby_incidents.map(item =>
          <li key={item.nce_id}>{item.nce_id} · {dateText(item.detected_at)} · {item.error_class === 'recurrence' ? 'Tái diễn' : item.error_class === 'related' ? 'Cần đối chiếu' : item.error_class === 'SE' ? 'Sai số hệ thống' : 'Sai số ngẫu nhiên'}</li>)}</ul>
      </div>}
      {d ? (
        <div className="nce-capa-form" ref={editor.formRoot}>
          <FormErrorMessage rootRef={editor.formRoot} error={editor.fieldError} id={editor.errorId} />
          <div className="nce-risk-heading">
            <h3>Nguy cơ ban đầu</h3>
            <output>Điểm nguy cơ <strong>{d.riskSeverity > 0 && d.riskProbability > 0 && `${d.riskSeverity} × ${d.riskProbability} = `}{nceRiskText(d.riskSeverity, d.riskProbability)}</strong></output>
          </div>
          <div className="nce-form-grid nce-capa-risk-grid nce-risk-initial">
            <RiskScale id="riskS" label="Mức độ nghiêm trọng" value={d.riskSeverity} onChange={v => changeAxis('riskSeverity', v)} />
            <RiskScale id="riskP" label="Khả năng xảy ra" value={d.riskProbability} onChange={v => changeAxis('riskProbability', v)} />
            <Field label="Mức nguy cơ" htmlFor="riskL" required>
              <OptionSelect id="riskL" required value={d.riskLevel} options={NCE_RISK_LEVEL_LABEL} placeholder="Chọn mức" onChange={(v) => editor.set('riskLevel', v as typeof d.riskLevel)} />
              {matrix && expected && <p className="nce-note">{matrix.sopRef} · {NCE_RISK_LEVEL_LABEL[expected]}</p>}
            </Field>
          </div>
          <Field label="Căn cứ phân loại" htmlFor="riskB" required wide><input id="riskB" aria-required="true" placeholder="Mã SOP hoặc ma trận nguy cơ" value={d.riskBasis} onChange={(e) => editor.set('riskBasis', e.target.value)} /></Field>
          <fieldset className="field nce-risk-choice nce-tier-choice">
            <legend>Tầng xử lý<span className="req" aria-hidden="true"> *</span></legend>
            <div className="nce-tier-options">
              {tierChoices.map(choice => <label key={choice.value}>
                <span>{choice.label}<small>{choice.detail}</small></span>
                <input type="radio" name="tierOptions" id={(d.tier || 'low') === choice.value ? 'tierSel' : undefined}
                  value={choice.value} checked={d.tier === choice.value} required onChange={() => {
                    if (d.tier) {
                      reasons.current[d.tier] = d.tierReason;
                      editor.set('tierReason', reasons.current[choice.value]);
                    }
                    editor.set('tier', choice.value);
                  }} />
              </label>)}
            </div>
          </fieldset>
          <Field label="Lý do phân tầng" htmlFor="tierReason" required={d.tier === 'low'} wide>
            <textarea id="tierReason" aria-required={d.tier === 'low'} rows={1} placeholder={d.tier === 'low' ? 'Lý do không cần RCA/CAPA (ít nhất 10 ký tự)' : 'Ghi căn cứ chọn tầng xử lý'} value={d.tierReason} onChange={(e) => editor.set('tierReason', e.target.value)} />
          </Field>
          <div className="nce-form-actions nce-field-wide nce-editor-actions">
            {stale && <span className="nce-editor-warning">Hồ sơ đã được cập nhật ở nơi khác</span>}
            {(changed || !autoEdit) && <button type="button" className="btn ghost sm" disabled={props.pending} onClick={cancel}>Huỷ</button>}
            <button type="button" className="btn" disabled={props.busy || !changed} onClick={() => void editor.save()}>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true"><path d="M4 3h12l5 5v13H3V3zM8 3v6h8V3M8 21v-8h8v8" /></svg>
              Lưu phân tầng
            </button>
          </div>
        </div>
      ) : (
        <div className="nce-capa-record">
          <dl className="nce-capa-overview">
            <div><dt>Tầng xử lý</dt><dd>{NCE_TIER_LABEL[record.tier] ?? 'Chưa phân tầng'}</dd></div>
            <div><dt>Nguy cơ ban đầu</dt><dd>{record.risk_level ? NCE_RISK_LEVEL_LABEL[record.risk_level] : 'Chưa đánh giá'}</dd></div>
            <div><dt>Điểm nguy cơ</dt><dd>
              {record.risk_severity > 0 && record.risk_probability > 0 && <><span>{record.risk_severity} × {record.risk_probability}</span> = </>}
              <strong>{nceRiskText(record.risk_severity, record.risk_probability)}</strong>
            </dd></div>
          </dl>
          <dl className="nce-tier-notes">
            <div><dt>Căn cứ phân loại</dt><dd>{record.risk_basis || <span>Chưa ghi nhận</span>}</dd></div>
            {(record.tier === 'low' || record.tier_reason) && <div><dt>Lý do phân tầng</dt><dd>{record.tier_reason || <span>Chưa ghi nhận</span>}</dd></div>}
          </dl>
        </div>
      )}
    </Section>
  );
}

export function InvestigationSection(props: SectionProps) {
  const { record, can } = props.dossier;
  const causeLabels = Object.fromEntries(Object.entries(NCE_CAUSE_CATEGORY_LABEL).filter(([key]) => !key || (record.source === 'eqa' ? key.startsWith('eqa_') : !key.startsWith('eqa_'))));
  const editor = useEditor(props, record.source === 'eqa' ? 'check' : 'capa', () => ({
    causeStatus: record.cause_status, causeCategory: record.cause_category, causeText: record.cause_text, causeCheckPlan: record.cause_check_plan,
  }), CAUSE_FIELD_ERRORS);
  useMissingEditor(props, 'cause', can.edit && !editor.draft ? editor.begin : null);
  const d = can.edit ? editor.draft : null;
  return (
    <Section group="cause" title={record.source === 'eqa' ? 'Phân loại nguyên nhân ngoại kiểm' : 'Điều tra và nguyên nhân'} actions={editor.actions(can.edit)} disclosure={props.disclosure} headingLevel={props.headingLevel}>
      <div className="nce-capa-guidance" role="note"><p>{record.source === 'eqa' ? 'Đối chiếu báo cáo nhà cung cấp, lỗi hành chính, sáu nhóm kỹ thuật và chương trình/mẫu. Ghi 5 Whys cùng bằng chứng; phân loại nguyên nhân hành chính, kỹ thuật, chương trình/mẫu hoặc chưa xác định kèm kế hoạch theo dõi.' : 'Luật QC chỉ gợi ý kiểu sai số, không chứng minh nguyên nhân. Đối chiếu nhật ký máy, hiệu chuẩn, vật liệu QC và phương pháp; không hiệu chuẩn lại hay đổi Mean chỉ để hết cảnh báo.'}</p></div>
      {d ? (
        <div className="nce-form-grid nce-capa-form" ref={editor.formRoot}>
          <FormErrorMessage rootRef={editor.formRoot} error={editor.fieldError} id={editor.errorId} />
          <Field label="Kết luận nguyên nhân" htmlFor="causeStatus" required={record.tier === 'capa' || record.source === 'eqa'}><OptionSelect id="causeStatus" required={record.tier === 'capa' || record.source === 'eqa'} value={d.causeStatus} options={NCE_CAUSE_STATUS_LABEL} placeholder="— Chưa kết luận —" onChange={(v) => editor.set('causeStatus', v as typeof d.causeStatus)} /></Field>
          {d.causeStatus !== 'undetermined' && <Field label="Nhóm nguyên nhân" htmlFor="causeCat" required={record.tier === 'capa' || record.source === 'eqa'}><OptionSelect id="causeCat" required={record.tier === 'capa' || record.source === 'eqa'} value={d.causeCategory} options={causeLabels} placeholder="— Chọn nhóm —" onChange={(v) => editor.set('causeCategory', v)} /></Field>}
          {d.causeStatus !== 'undetermined'
            ? <Field label="Mô tả nguyên nhân (trực tiếp, góp phần, gốc)" htmlFor="causeText" required={record.tier === 'capa'} wide><textarea id="causeText" aria-required={record.tier === 'capa'} rows={3} value={d.causeText} onChange={(e) => editor.set('causeText', e.target.value)} /></Field>
            : <Field label="Kế hoạch kiểm tra tiếp để xác định nguyên nhân" htmlFor="causePlan" required={record.tier === 'capa'} wide><textarea id="causePlan" aria-required={record.tier === 'capa'} rows={3} value={d.causeCheckPlan} onChange={(e) => editor.set('causeCheckPlan', e.target.value)} /></Field>}
          {editor.formActions(record.source === 'eqa' ? () => {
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
