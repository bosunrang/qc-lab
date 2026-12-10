import { useId, useState } from 'react';
import type { MethodLevelPlan, MethodPlan, MethodQuickValueType } from '../../../shared/qc-api';
import { blankEp15Level, EP15_MAX_LEVELS, EP15_MIN_LEVELS } from '../../../main/domain/ep15';
import { DateField } from '../../components/DateField';
import { QuickValuePicker } from '../../components/QuickValuePicker';
import { ReagentToolIcon } from '../../components/ReagentToolIcon';
import { MethodPanel, MethodText } from './method-ui';

const methodFields = [
  ['scope', 'Phạm vi sử dụng'], ['specimen', 'Loại mẫu'], ['principle', 'Nguyên lý'],
  ['reagent', 'Hệ thuốc thử'], ['reagentLot', 'Lô thuốc thử'], ['calibration', 'Hiệu chuẩn'],
  ['ifu', 'Tài liệu nhà sản xuất · phiên bản'], ['sop', 'SOP · phiên bản'],
] as const;
const materialFields = [
  ['sampleCode', 'Mã mẫu'], ['material', 'Vật liệu'], ['lot', 'Lô vật liệu'], ['supplier', 'Nhà cung cấp'],
] as const;

// Xét nghiệm không có đơn vị (pH) chỉ ghi nhãn, không thêm cặp ngoặc rỗng.
const withUnit = (label: string, unit: string) => unit ? label + ' (' + unit + ')' : label;

const quickActions = (type: MethodQuickValueType) => ({
  loadItems: () => window.qcApi.listMethodQuickValues({ type }),
  addItem: (value: string) => window.qcApi.addMethodQuickValue({ type, value }),
  removeItem: (_index: number, value: string) => window.qcApi.removeMethodQuickValue({ type, value }),
});
const fieldActions = { specimen: quickActions('specimen'), principle: quickActions('principle'), reagent: quickActions('reagent') };

function MethodQuickField({ type, label, value, disabled, onChange }: {
  type: MethodQuickValueType; label: string; value: string; disabled: boolean; onChange: (value: string) => void;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const pickerLabel = label.toLocaleLowerCase('vi');
  return <div className="field">
    <label htmlFor={id}>{label}</label>
    <div className="method-quick-control">
      <input id={id} value={value} maxLength={500} disabled={disabled} onChange={(event) => onChange(event.target.value)} />
      <button type="button" className="btn ghost method-quick-button" disabled={disabled}
        title={'Chọn nhanh ' + pickerLabel} aria-label={'Chọn nhanh ' + pickerLabel} onClick={() => setOpen(true)}><ReagentToolIcon type="sample" /></button>
    </div>
    {open && !disabled && <QuickValuePicker label={pickerLabel} {...fieldActions[type]}
      onClose={() => setOpen(false)} onPick={(next) => { onChange(next); setOpen(false); }} />}
  </div>;
}

function FormGroup({ title, children }: { title: string; children: React.ReactNode }) {
  return <fieldset className="method-form-group"><legend>{title}</legend>{children}</fieldset>;
}

function LevelPlan({ level, index, unit, disabled, onChange, onRemove }: {
  level: MethodLevelPlan; index: number; unit: string; disabled: boolean;
  onChange: (level: MethodLevelPlan) => void; onRemove?: () => void;
}) {
  const suffix = level.claimKind === 'sd' ? unit || 'SD' : '%CV';
  const peer = level.uncertaintyKind === 'peer';
  const patch = (key: keyof MethodLevelPlan, value: string) => onChange({ ...level, [key]: value });
  return <MethodPanel title={'Mức ' + (index + 1) + ' · Vật liệu và tiêu chí'}
    tools={onRemove && <button type="button" className="btn ghost sm" disabled={disabled} onClick={onRemove}>Bỏ mức {index + 1}</button>}>
    <div className="method-form-groups">
      <FormGroup title="Vật liệu QC">
        <div className="method-fields method-fields-four">
          {materialFields.map(([key, label]) => <MethodText key={key} label={label} value={level[key]} disabled={disabled} onChange={(value) => patch(key, value)} />)}
        </div>
      </FormGroup>
      <FormGroup title="Độ chụm">
        <div className="method-fields method-fields-four">
          <label className="field"><span>Dạng tuyên bố độ chụm</span><select value={level.claimKind} disabled={disabled} onChange={(e) => patch('claimKind', e.target.value)}>
            <option value="sd">{withUnit('SD', unit)}</option><option value="cv">CV (%)</option></select></label>
          <MethodText label={'Độ lặp lại (' + suffix + ')'} value={level.repeatClaim} disabled={disabled} numeric onChange={(value) => patch('repeatClaim', value)} />
          <MethodText label={'Độ chụm (' + suffix + ')'} value={level.labClaim} disabled={disabled} numeric onChange={(value) => patch('labClaim', value)} />
          <MethodText label="Nguồn tuyên bố độ chụm" value={level.precisionSource} disabled={disabled} onChange={(value) => patch('precisionSource', value)} />
        </div>
        {level.claimKind === 'cv' && <p className="hint method-form-hint">CV dùng đơn vị %, ví dụ nhập 1 tương ứng 1%.</p>}
      </FormGroup>
      <FormGroup title="Giá trị ấn định và Bias">
        <div className="method-fields method-fields-four">
          <MethodText label={withUnit('Giá trị ấn định', unit)} value={level.target} disabled={disabled} numeric onChange={(value) => patch('target', value)} />
          <MethodText label="Nguồn giá trị ấn định · mã chứng chỉ" value={level.targetSource} disabled={disabled} onChange={(value) => patch('targetSource', value)} />
          <label className="field"><span>Bất định giá trị ấn định</span><select value={level.uncertaintyKind} disabled={disabled} onChange={(e) => patch('uncertaintyKind', e.target.value)}>
            <option value="standard">Vật liệu chuẩn · chuẩn (u)</option>
            <option value="expanded">Vật liệu chuẩn · mở rộng (U)</option>
            <option value="peer">Nhóm đồng đẳng hoặc ngoại kiểm · SD nhóm</option>
            <option value="unsupported">Nguồn khác hoặc chưa đủ thông tin</option>
          </select></label>
          {level.uncertaintyKind !== 'unsupported' && <MethodText label={withUnit(peer ? 'SD nhóm' : 'Bất định', unit)} value={level.uncertainty} disabled={disabled} numeric onChange={(value) => patch('uncertainty', value)} />}
          {level.uncertaintyKind === 'expanded' && <MethodText label="Hệ số phủ k" value={level.coverage} disabled={disabled} numeric onChange={(value) => patch('coverage', value)} />}
          {peer && <MethodText label="Số phòng xét nghiệm trong nhóm" value={level.peerCount ?? ''} disabled={disabled} numeric onChange={(value) => patch('peerCount', value)} />}
        </div>
        <div className="method-fields method-fields-three method-bias-fields">
          <label className="field"><span>Dạng giới hạn Bias</span><select value={level.biasKind} disabled={disabled} onChange={(e) => patch('biasKind', e.target.value)}>
            <option value="absolute">{unit ? 'Theo đơn vị ' + unit : 'Theo đơn vị gốc'}</option><option value="percent">Phần trăm</option></select></label>
          <MethodText label={withUnit('Bias cho phép', level.biasKind === 'percent' ? '%' : unit)} value={level.biasLimit} disabled={disabled} numeric onChange={(value) => patch('biasLimit', value)} />
          <MethodText label="Nguồn giới hạn Bias" value={level.biasSource} disabled={disabled} onChange={(value) => patch('biasSource', value)} />
        </div>
      </FormGroup>
    </div>
  </MethodPanel>;
}

export function MethodPlanForm({ plan, unit, disabled, onChange, actions }: {
  plan: MethodPlan; unit: string; disabled: boolean; onChange: (plan: MethodPlan) => void; actions?: React.ReactNode;
}) {
  const setLevels = (levels: MethodLevelPlan[]) => onChange({ ...plan, levels });
  const count = plan.levels.length;
  return <>
    <MethodPanel title="Phương pháp và phạm vi" tools={actions}>
      <div className="method-form-groups">
        {['Phạm vi và phương pháp', 'Thuốc thử và hiệu chuẩn', 'Tài liệu và thời gian'].map((title, index) => <FormGroup title={title} key={title}>
          <div className="method-fields method-fields-three">
            {methodFields.slice(index * 3, index * 3 + 3).map(([key, label]) => key === 'specimen' || key === 'principle' || key === 'reagent'
              ? <MethodQuickField key={key} type={key} label={label} value={plan[key]} disabled={disabled} onChange={(value) => onChange({ ...plan, [key]: value })} />
              : <MethodText key={key} label={label} value={plan[key]} disabled={disabled} onChange={(value) => onChange({ ...plan, [key]: value })} />)}
            {index === 2 && <DateField label="Ngày bắt đầu dự kiến" value={plan.plannedDate} disabled={disabled} onChange={(plannedDate) => onChange({ ...plan, plannedDate })} />}
          </div>
        </FormGroup>)}
      </div>
      <label className="method-check"><input type="checkbox" checked={plan.statisticalException} disabled={disabled} onChange={(e) => onChange({ ...plan, statisticalException: e.target.checked })} />
        SOP cho phép xem xét Bias có ý nghĩa thống kê nhưng còn trong giới hạn cho phép
      </label>
      {!disabled && count < EP15_MAX_LEVELS && <div className="method-toolbar">
        <button type="button" className="btn ghost sm" onClick={() => setLevels([...plan.levels, blankEp15Level()])}>+ Thêm mức {count + 1}</button>
      </div>}
    </MethodPanel>
    {plan.levels.map((level, index) => <LevelPlan key={index} level={level} index={index} unit={unit} disabled={disabled}
      onRemove={!disabled && index === count - 1 && count > EP15_MIN_LEVELS ? () => setLevels(plan.levels.slice(0, -1)) : undefined}
      onChange={(next) => setLevels(plan.levels.map((entry, i) => i === index ? next : entry))} />)}
  </>;
}
