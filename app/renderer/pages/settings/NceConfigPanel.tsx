// Cấu hình hồ sơ NCE (kế hoạch mục 3): hạn mặc định theo tầng, cửa sổ phát
// hiện tái diễn và ngoại lệ phân tách nhiệm vụ. Các số mặc định là tạm thời,
// chờ phòng xét nghiệm chốt theo SOP; main kiểm lại mọi giá trị khi lưu.
import { useEffect, useState } from 'react';
import { useStoreInvalidation } from '../../lib/useStoreInvalidation';
import { errorDialog } from '../../state/dialog-store';
import { showToast } from '../../state/toast-store';
import type { NceConfigView } from '../../../shared/qc-api';
import { NCE_RISK_LEVEL_LABEL } from '../../../main/domain/nce/labels';
import { NCE_RISK_LEVELS } from '../../../main/domain/nce/types';

const AXES = [1, 2, 3, 4, 5];

export function NceConfigPanel() {
  const [config, setConfig] = useState<NceConfigView | null>(null);
  const [saving, setSaving] = useState(false);
  const load = async () => setConfig(await window.qcApi.getNceConfig());
  useEffect(() => { void load(); }, []);
  useStoreInvalidation(['app_meta'], undefined, () => { void load(); });
  if (!config) return null;
  const set = (patch: Partial<NceConfigView>) => setConfig({ ...config, ...patch });
  const matrix = config.riskMatrix;

  async function save() {
    if (!config) return;
    setSaving(true);
    const result = await window.qcApi.saveNceConfig({ data: config });
    setSaving(false);
    if (!result.ok) { await errorDialog(result.error.message); return; }
    setConfig(result.data);
    showToast('Đã lưu cấu hình hồ sơ NCE.');
  }

  return (
    <div className="panel">
      <h2 className="panel-title">Hồ sơ sự không phù hợp (NCE)</h2>
      <p className="settings-nce-note">Giá trị mặc định là tạm thời; hãy đặt theo SOP đã được phòng xét nghiệm phê duyệt.</p>
      <div className="settings-nce-fields">
        <div className="field"><label htmlFor="nceDueLow">Hạn xử lý nhanh (ngày)</label><input id="nceDueLow" type="number" min={1} max={365} value={config.dueDays.low} onChange={(e) => set({ dueDays: { ...config.dueDays, low: Number(e.target.value) } })} /></div>
        <div className="field"><label htmlFor="nceDueCapa">Hạn CAPA đầy đủ (ngày)</label><input id="nceDueCapa" type="number" min={1} max={365} value={config.dueDays.capa} onChange={(e) => set({ dueDays: { ...config.dueDays, capa: Number(e.target.value) } })} /></div>
        <div className="field"><label htmlFor="nceRecurrence">Cửa sổ phát hiện tái diễn (ngày)</label><input id="nceRecurrence" type="number" min={1} max={365} value={config.recurrenceWindowDays} onChange={(e) => set({ recurrenceWindowDays: Number(e.target.value) })} /></div>
        <div className="field settings-nce-wide">
          <label htmlFor="nceMatrix"><input id="nceMatrix" type="checkbox" checked={!!matrix}
            onChange={e => set({ riskMatrix: e.target.checked ? { sopRef: '', levels: Array(25).fill('') } : null })} />
            Phân loại nguy cơ ban đầu và còn lại theo ma trận SOP</label>
        </div>
        {matrix && <>
          <div className="field settings-nce-wide">
            <label htmlFor="nceMatrixRef">Mã và phiên bản SOP của ma trận</label>
            <input id="nceMatrixRef" value={matrix.sopRef} maxLength={120} aria-required="true"
              onChange={e => set({ riskMatrix: { ...matrix, sopRef: e.target.value } })} />
          </div>
          <div className="settings-nce-wide settings-nce-matrix">
            <table aria-label="Ma trận phân loại nguy cơ">
              <thead><tr><th scope="col">Mức độ</th>{AXES.map(p => <th key={p} scope="col">Khả năng {p}</th>)}</tr></thead>
              <tbody>{AXES.map(s => <tr key={s}>
                <th scope="row">{s}</th>
                {AXES.map(p => {
                  const index = (s - 1) * 5 + p - 1;
                  return <td key={p}><select value={matrix.levels[index]} aria-label={`Mức độ ${s}, khả năng ${p}`} aria-required="true"
                    onChange={e => {
                      const levels = [...matrix.levels];
                      levels[index] = e.target.value;
                      set({ riskMatrix: { ...matrix, levels } });
                    }}>
                    <option value="">Chọn mức</option>
                    {NCE_RISK_LEVELS.map(level => <option key={level} value={level} disabled={index === 24 && level === 'low'}>{NCE_RISK_LEVEL_LABEL[level]}</option>)}
                  </select></td>;
                })}
              </tr>)}</tbody>
            </table>
          </div>
        </>}
        <div className="field settings-nce-wide">
          <label htmlFor="nceSep"><input id="nceSep" type="checkbox" checked={config.separationException.enabled} onChange={(e) => set({ separationException: { ...config.separationException, enabled: e.target.checked } })} /> Cho phép người đã tham gia hồ sơ tự duyệt (đơn vị ít người, phải có SOP)</label>
        </div>
        {config.separationException.enabled && (
          <div className="field settings-nce-wide"><label htmlFor="nceSop">Mã SOP cho phép ngoại lệ</label><input id="nceSop" value={config.separationException.sopRef} onChange={(e) => set({ separationException: { ...config.separationException, sopRef: e.target.value } })} /></div>
        )}
      </div>
      <div className="settings-panel-actions"><button type="button" className="btn teal" disabled={saving} onClick={() => void save()}>Lưu cấu hình NCE</button></div>
    </div>
  );
}
