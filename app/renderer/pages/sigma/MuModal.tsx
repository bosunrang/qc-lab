// Hộp thoại ngân sách độ không đảm bảo đo (MU) của trang Six Sigma.
import { useRef, useState } from 'react';
import { Modal } from '../../components/Modal';
import { uncertaintyBudget } from '../../../main/domain/sigma-metrics';
import type { SigmaLevelResult } from '../../../shared/qc-api';
import { AsyncButton } from '../../components/AsyncButton';
import { ChevronDownIcon, InfoIcon } from '../../components/BtnIcons';
import { errorDialog } from '../../state/dialog-store';

export function MuModal({ level, onClose, onSubmit }: {
  level: SigmaLevelResult; onClose: () => void;
  onSubmit: (uCref: number | undefined, uCal: number | undefined, muBiasMode: 'include' | 'exclude') => Promise<{ ok: boolean; error?: { message: string } }>;
}) {
  const crefInput = useRef<HTMLInputElement>(null);
  const calInput = useRef<HTMLInputElement>(null);
  const [uCref, setUCref] = useState(level.uCref != null ? String(level.uCref) : '');
  const [uCal, setUCal] = useState(level.uCal != null ? String(level.uCal) : '');
  const [includeBias, setIncludeBias] = useState(level.muBiasMode ? level.muBiasMode !== 'exclude' : level.mu?.includeBias !== false);
  const [showHelp, setShowHelp] = useState(false);
  const [invalid, setInvalid] = useState<string | null>(null);
  const bias = level.biasRms ?? level.biasEqa;
  const preview = uncertaintyBudget({ cv: level.cv, bias, uCref, uCal, includeBias, tea: level.tea, target: level.targetMean });
  const totals = invalid ? null : preview;
  const biasText = !includeBias ? 'Không tính' : invalid === 'mu-ucref' ? '—' : preview?.uBias?.toFixed(3) ?? 'Chưa có';

  function previewMessage() {
    if (invalid) return `Nhập số hợp lệ từ 0 trở lên cho ${invalid === 'mu-ucref' ? 'u(Cref)' : 'u(cal)'}.`;
    if (!preview) return 'Cần CV IQC lớn hơn 0 để tính MU.';
    if (!preview.complete) return `Tạm tính chưa đầy đủ · Thiếu ${preview.missing.join(' và ')} — không dùng để kết luận đạt TEa.`;
    return includeBias ? 'Đã đủ thành phần để tính MU.' : 'Không tính u(bias). Cần có căn cứ hiệu chỉnh và phê duyệt.';
  }

  function checkInputs() {
    const firstInvalid = [crefInput.current, calInput.current].find(input => input && !input.validity.valid);
    setInvalid(firstInvalid?.id ?? null);
  }

  function toggleBias(checked: boolean) {
    // Tránh khoá ô đang nhập dở, vì trình duyệt sẽ bỏ qua kiểm tra ô đã khoá khi lưu.
    if (!checked && crefInput.current && !crefInput.current.reportValidity()) return;
    setIncludeBias(checked);
  }

  // Khi cửa sổ hẹp, nguồn dữ liệu nằm ngay dưới tên thành phần.
  function componentCells(name: string, source: string, inputId?: string) {
    return <>
      <td>{inputId ? <label htmlFor={inputId}>{name}</label> : name}<small>{source}</small></td>
      <td>{source}</td>
    </>;
  }

  async function submit() {
    // Giá trị nhập dở cũng có value rỗng. Chỉ một ô thật sự trống mới được xoá dữ liệu.
    for (const input of [crefInput.current, calInput.current]) {
      if (input && !input.reportValidity()) return;
    }
    const result = await onSubmit(uCref === '' ? undefined : Number(uCref), uCal === '' ? undefined : Number(uCal), includeBias ? 'include' : 'exclude');
    if (!result.ok) await errorDialog(result.error?.message || 'Lỗi không xác định.', { title: 'Không thể áp dụng ngân sách MU' });
  }

  return (
    <Modal title="Ngân sách độ không đảm bảo đo (MU)" onClose={onClose} size="lg" placement="right" className="sg-data-drawer"
      footer={<><button className="btn ghost" onClick={onClose}>Huỷ</button><AsyncButton className="btn teal" onClick={submit}>Áp dụng ngân sách MU</AsyncButton></>}>
      <div className="sg-mu-budget">
        <table className="sg-mu-detail-table" aria-label="Thành phần ngân sách MU">
          <thead><tr><th>Thành phần</th><th>Nguồn dữ liệu</th><th className="num">Giá trị (%)</th></tr></thead>
          <tbody>
            <tr>
              {componentCells('u(Rw)', 'CV từ IQC')}
              <td className="num">{level.cv?.toFixed(3) ?? 'Chưa có'}</td>
            </tr>
            <tr>
              {componentCells('Bias quan sát', level.eqaRounds.length ? 'RMS các vòng EQA' : 'Nhập tay')}
              <td className="num">{bias != null ? Math.abs(bias).toFixed(3) : 'Chưa có'}</td>
            </tr>
            <tr>
              {componentCells('u(Cref)', 'Báo cáo EQA / chứng chỉ CRM', 'mu-ucref')}
              <td><input id="mu-ucref" ref={crefInput} type="number" min="0" step="any" placeholder="Nhập giá trị"
                aria-label="u(Cref) (%)" aria-invalid={invalid === 'mu-ucref'} disabled={!includeBias}
                value={uCref} onChange={e => setUCref(e.target.value)} onInput={checkInputs} /></td>
            </tr>
            <tr>
              {componentCells('u(bias)', 'Từ Bias và u(Cref)')}
              <td className="num">{biasText}</td>
            </tr>
            <tr>
              {componentCells('u(cal)', 'Chứng chỉ hiệu chuẩn (CoA)', 'mu-ucal')}
              <td><input id="mu-ucal" ref={calInput} type="number" min="0" step="any" placeholder="Nhập giá trị"
                aria-label="u(cal) (%)" aria-invalid={invalid === 'mu-ucal'}
                value={uCal} onChange={e => setUCal(e.target.value)} onInput={checkInputs} /></td>
            </tr>
          </tbody>
        </table>
        <div className="sg-mu-tools">
          <label className="sg-mu-bias-toggle">
            <input type="checkbox" checked={includeBias} onChange={e => toggleBias(e.target.checked)} />
            Đưa u(bias) vào ngân sách
          </label>
          <button type="button" className="sg-mu-help-toggle" aria-expanded={showHelp} aria-controls="mu-help" onClick={() => setShowHelp(!showHelp)}>
            <InfoIcon />Hướng dẫn nhập liệu<ChevronDownIcon />
          </button>
        </div>
        <ul className="sg-mu-help" id="mu-help" hidden={!showHelp}>
          <li>Nhập độ không đảm bảo chuẩn theo %. Để trống nếu chưa đánh giá. Chỉ nhập 0 khi đã xác định giá trị bằng 0.</li>
          <li>Nếu chứng chỉ cho độ không đảm bảo mở rộng U, tính u = U/k với hệ số phủ k trên chứng chỉ và chỉ chia 2 khi k = 2. Nếu u ở đơn vị nồng độ, đổi u% = 100 × u / |giá trị tham chiếu|. Áp dụng cho cả u(Cref) và u(cal). Không chia lại nếu tài liệu đã cho u chuẩn.</li>
          <li>u(bias) = √(bias² + u(Cref)²). Không suy u(Cref) từ độ phân tán các vòng bias{level.biasSem != null ? ` (SEM hiện ${level.biasSem.toFixed(3)}%, chỉ tham khảo)` : ''}.</li>
          <li>Người phụ trách phải phê duyệt mô hình có hoặc không cộng bias. Khi bỏ bias, cần có bằng chứng xử lý hoặc hiệu chỉnh và tránh tính trùng thành phần.</li>
        </ul>
        <div className="sg-mu-preview" aria-live="polite">
          <div className="sg-mu-results">
            <div>Độ không đảm bảo tổng hợp <b>u<sub>c</sub></b><strong>{totals ? totals.uc.toFixed(3) + '%' : '—'}</strong></div>
            <div>Độ không đảm bảo mở rộng <b>U (k = 2)</b><strong>{totals ? totals.U.toFixed(3) + '%' : '—'}</strong></div>
          </div>
          <div className={totals?.complete ? 'sg-mu-complete' : 'sg-mu-incomplete'}>
            <InfoIcon />{previewMessage()}
          </div>
        </div>
      </div>
    </Modal>
  );
}
