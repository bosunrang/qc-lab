import type { MethodLevelPlan, MethodPlan } from '../../../shared/qc-api';
import { DateField } from '../../components/DateField';
import { MethodPanel, MethodText } from './method-ui';

const methodFields = [
  ['scope', 'Phạm vi sử dụng'], ['specimen', 'Loại mẫu'], ['principle', 'Nguyên lý'],
  ['reagent', 'Hệ thuốc thử'], ['reagentLot', 'Lô thuốc thử'], ['calibration', 'Hiệu chuẩn'],
  ['ifu', 'Tài liệu nhà sản xuất · phiên bản'], ['sop', 'SOP · phiên bản'],
] as const;
const materialFields = [
  ['sampleCode', 'Mã mẫu'], ['material', 'Vật liệu'], ['lot', 'Lô vật liệu'], ['supplier', 'Nhà cung cấp'],
] as const;

function LevelPlan({ level, index, unit, disabled, onChange }: {
  level: MethodLevelPlan; index: number; unit: string; disabled: boolean; onChange: (level: MethodLevelPlan) => void;
}) {
  const suffix = level.claimKind === 'sd' ? unit : '%CV';
  const patch = (key: keyof MethodLevelPlan, value: string) => onChange({ ...level, [key]: value });
  return <MethodPanel title={'Mức ' + (index + 1) + ' · Vật liệu và tiêu chí'}>
    <div className="method-fields">
      {materialFields.map(([key, label]) => <MethodText key={key} label={label} value={level[key]} disabled={disabled} onChange={(value) => patch(key, value)} />)}
      <label className="field"><span>Dạng tuyên bố độ chụm</span><select value={level.claimKind} disabled={disabled} onChange={(e) => patch('claimKind', e.target.value)}>
        <option value="sd">SD ({unit})</option><option value="cv">CV (%)</option></select></label>
      <MethodText label={'Lặp lại (' + suffix + ')'} value={level.repeatClaim} disabled={disabled} numeric onChange={(value) => patch('repeatClaim', value)} />
      <MethodText label={'Trong phòng (' + suffix + ')'} value={level.labClaim} disabled={disabled} numeric onChange={(value) => patch('labClaim', value)} />
      <MethodText label="Nguồn tuyên bố độ chụm" value={level.precisionSource} disabled={disabled} onChange={(value) => patch('precisionSource', value)} />
      <MethodText label={'Giá trị ấn định (' + unit + ')'} value={level.target} disabled={disabled} numeric onChange={(value) => patch('target', value)} />
      <MethodText label="Nguồn giá trị ấn định · mã chứng chỉ" value={level.targetSource} disabled={disabled} onChange={(value) => patch('targetSource', value)} />
      <label className="field"><span>Bất định giá trị ấn định</span><select value={level.uncertaintyKind} disabled={disabled} onChange={(e) => patch('uncertaintyKind', e.target.value)}>
        <option value="standard">Vật liệu chuẩn · chuẩn (u)</option>
        <option value="expanded">Vật liệu chuẩn · mở rộng (U)</option>
        <option value="unsupported">Nguồn khác hoặc chưa đủ thông tin</option>
      </select></label>
      {level.uncertaintyKind !== 'unsupported' && <MethodText label={'Bất định (' + unit + ')'} value={level.uncertainty} disabled={disabled} numeric onChange={(value) => patch('uncertainty', value)} />}
      {level.uncertaintyKind === 'expanded' && <MethodText label="Hệ số phủ k" value={level.coverage} disabled={disabled} numeric onChange={(value) => patch('coverage', value)} />}
      <label className="field"><span>Dạng giới hạn Bias</span><select value={level.biasKind} disabled={disabled} onChange={(e) => patch('biasKind', e.target.value)}>
        <option value="absolute">Theo đơn vị {unit}</option><option value="percent">Phần trăm</option></select></label>
      <MethodText label={'Bias cho phép (' + (level.biasKind === 'percent' ? '%' : unit) + ')'} value={level.biasLimit} disabled={disabled} numeric onChange={(value) => patch('biasLimit', value)} />
      <MethodText label="Nguồn giới hạn Bias" value={level.biasSource} disabled={disabled} onChange={(value) => patch('biasSource', value)} />
    </div>
  </MethodPanel>;
}

export function MethodPlanForm({ plan, unit, disabled, onChange, actions }: {
  plan: MethodPlan; unit: string; disabled: boolean; onChange: (plan: MethodPlan) => void; actions?: React.ReactNode;
}) {
  return <>
    <MethodPanel title="Phương pháp và phạm vi" tools={actions}>
      <div className="method-fields">
        {methodFields.map(([key, label]) => <MethodText key={key} label={label} value={plan[key]} disabled={disabled} onChange={(value) => onChange({ ...plan, [key]: value })} />)}
        <DateField label="Ngày bắt đầu dự kiến" value={plan.plannedDate} disabled={disabled} onChange={(plannedDate) => onChange({ ...plan, plannedDate })} />
      </div>
      <label className="method-check"><input type="checkbox" checked={plan.statisticalException} disabled={disabled} onChange={(e) => onChange({ ...plan, statisticalException: e.target.checked })} />
        SOP cho phép xem xét Bias có ý nghĩa thống kê nhưng còn trong giới hạn cho phép
      </label>
      <label className="method-check"><input type="checkbox" checked={plan.approvePlan} disabled={disabled} onChange={(e) => onChange({ ...plan, approvePlan: e.target.checked })} />
        SOP yêu cầu người có quyền duyệt chốt kế hoạch
      </label>
      <label className="method-check"><input type="checkbox" checked={plan.independentReviewer} disabled={disabled} onChange={(e) => onChange({ ...plan, independentReviewer: e.target.checked })} />
        SOP yêu cầu người ký độc lập với người lập và người nhập số đo
      </label>
    </MethodPanel>
    {plan.levels.map((level, index) => <LevelPlan key={index} level={level} index={index} unit={unit} disabled={disabled} onChange={(next) => {
      const levels: MethodPlan['levels'] = [...plan.levels];
      levels[index] = next;
      onChange({ ...plan, levels });
    }} />)}
  </>;
}
