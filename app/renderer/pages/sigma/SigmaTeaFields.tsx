import { useRef } from 'react';
import { QC_CONFIG_DENIED_MESSAGE } from '../../../main/domain/capabilities';
import type { Test } from '../../../shared/qc-api';
import { DateField } from '../../components/DateField';
import { TEA_SOURCES, type SigmaTeaSource } from '../../lib/sigma-tea';
import { isKnownTeaSource } from './shared';
import { DecimalInput } from '../../components/DecimalInput';

export interface TeaConfigPatch {
  source?: SigmaTeaSource;
  tea?: string;
  eflmAnalyte?: string;
  eflmAps?: string;
  eflmLookupDate?: string;
  eflmRef?: string;
}

interface SigmaTeaFieldsProps {
  test: Test;
  source: SigmaTeaSource;
  valueText: string;
  writable: boolean;
  editable: boolean;
  saving: boolean;
  onSave: (patch: TeaConfigPatch, version?: string) => Promise<void>;
}

/** Chỉ gửi trường vừa sửa. Các ô nhập EFLM giữ bản nháp đến khi rời ô. */
export function SigmaTeaFields({ test, source, valueText, writable, editable, saving, onSave }: SigmaTeaFieldsProps) {
  const version = useRef(test.tea_version);
  const startEdit = () => { version.current = test.tea_version; };
  const disabled = !editable || saving;
  const isEflm = source === 'eflm';
  const valueLabel = source === 'clia' ? 'Tiêu chí CLIA' : 'TEa% tham chiếu';
  const eflmTea = String(test.eflm_tea ?? '');
  const analyte = test.eflm_analyte || test.name;
  const lookupDate = test.eflm_lookup_date || '';
  const reference = test.eflm_ref || '';

  return <>
    <div className="sg-setup-fields">
      <div className="field sg-tea-source">
        <label htmlFor="sg-tea-source">Nguồn TEa vận hành {writable && !editable &&
          <span className="hint" title={QC_CONFIG_DENIED_MESSAGE}>(cần quyền cấu hình tiêu chí QC)</span>}
        </label>
        <select id="sg-tea-source" aria-label="Nguồn TEa vận hành" disabled={disabled} value={source}
          onChange={({ currentTarget: { value } }) => { if (isKnownTeaSource(value)) void onSave({ source: value }); }}>
          {TEA_SOURCES.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
        </select>
      </div>
      <div className="field sg-tea-input" title={isEflm ? undefined : valueText}>
        <label htmlFor="sg-tea-value">{valueLabel}</label>
        {isEflm ? <DecimalInput id="sg-tea-value" key={source + ':' + eflmTea}
          aria-label={valueLabel} defaultValue={eflmTea} disabled={disabled} placeholder="Chưa có"
          onFocus={startEdit}
          onBlur={({ currentTarget }) => {
            if (currentTarget.value !== eflmTea) void onSave({ tea: currentTarget.value }, version.current);
          }} />
          : <input id="sg-tea-value" key={source} type="text" aria-label={valueLabel} defaultValue={valueText} disabled readOnly />}
      </div>
    </div>
    {isEflm && <div className="sg-eflm-box">
      <div className="field sg-eflm-field">
        <label htmlFor="sg-eflm-analyte">Xét nghiệm trên EFLM</label>
        <input id="sg-eflm-analyte" key={analyte} disabled={disabled} defaultValue={analyte} placeholder="VD: Glucose"
          onFocus={startEdit}
          onBlur={({ currentTarget: { value } }) => {
            if (value.trim() !== analyte.trim()) void onSave({ eflmAnalyte: value }, version.current);
          }} />
      </div>
      <div className="field sg-eflm-field">
        <label htmlFor="sg-eflm-aps">Mức APS</label>
        <select id="sg-eflm-aps" disabled={disabled} value={test.eflm_aps || 'desirable'}
          onChange={e => void onSave({ eflmAps: e.currentTarget.value })}>
          <option value="minimum">minimum</option>
          <option value="desirable">desirable</option>
          <option value="optimum">optimum</option>
        </select>
      </div>
      <div className="field sg-eflm-field" onFocusCapture={startEdit}>
        <label htmlFor="sg-eflm-lookup-date">Ngày tra cứu</label>
        <DateField id="sg-eflm-lookup-date" value={lookupDate} disabled={disabled}
          onChange={value => { if (value !== lookupDate) void onSave({ eflmLookupDate: value }, version.current); }} />
      </div>
      <div className="field sg-eflm-field">
        <label htmlFor="sg-eflm-ref">Link/tài liệu EFLM</label>
        <input id="sg-eflm-ref" key={reference} disabled={disabled} defaultValue={reference}
          placeholder="biologicalvariation.eu / bản in PDF"
          onFocus={startEdit}
          onBlur={({ currentTarget: { value } }) => {
            if (value.trim() !== reference.trim()) void onSave({ eflmRef: value }, version.current);
          }} />
      </div>
    </div>}
  </>;
}
