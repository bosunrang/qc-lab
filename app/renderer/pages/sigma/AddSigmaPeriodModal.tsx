// Hộp thoại thêm kỳ Sigma của trang Six Sigma.
import { useRef, useState } from 'react';
import { Modal } from '../../components/Modal';
import { useBusinessDay } from '../../lib/useBusinessDay';
import { vnPeriod } from './shared';
import { AsyncButton } from '../../components/AsyncButton';
import { errorDialog } from '../../state/dialog-store';

export function AddSigmaPeriodModal({ periods, onClose, onSubmit }: {
  periods: string[]; onClose: () => void;
  onSubmit: (period: string) => Promise<{ ok: boolean; error?: { message: string } }>;
}) {
  const { today, clockError, refreshDay } = useBusinessDay();
  // Giữ tháng, năm người dùng đã chọn khi đồng hồ máy chủ sang ngày mới.
  const [choice, setChoice] = useState<string>();
  const period = choice ?? today.slice(0, 7);
  const [year, month] = period.split('-');
  const years = Array.from({ length: 11 }, (_, i) => Number(today.slice(0, 4)) - 5 + i);
  const [error, setError] = useState<string | null>(null);
  const monthRef = useRef<HTMLSelectElement>(null);
  const duplicate = periods.includes(period);

  async function submit() {
    if (!period || clockError) return;
    if (duplicate) { setError(`Kỳ ${vnPeriod(period)} đã tồn tại. Hãy chọn một kỳ khác.`); requestAnimationFrame(() => monthRef.current?.focus()); return; }
    const result = await onSubmit(period);
    if (!result.ok) await errorDialog(result.error?.message || 'Không thể thêm kỳ Sigma.', { title: 'Chưa thêm được kỳ Sigma' });
  }

  return <Modal title="Thêm kỳ Sigma" onClose={onClose} size="sm"
    footer={<><button className="btn ghost" onClick={onClose}>Huỷ</button><AsyncButton className="btn teal" disabled={!period || !!clockError} onClick={submit}>Thêm kỳ</AsyncButton></>}>
    <div className="sg-add-period-form">
      <p className="hint">Chọn trực tiếp kỳ cần nhập, kể cả kỳ trước đó. Kỳ đã tồn tại sẽ không bị ghi đè.</p>
      {clockError ? <div className="alert rej" role="alert">{clockError} <button className="btn ghost sm" onClick={() => void refreshDay()}>Thử lại</button></div>
        : !today ? <p role="status">Đang tải ngày làm việc…</p>
        : <div className="sg-add-period-picker" role="group" aria-label="Kỳ Sigma mới" aria-invalid={!!error || undefined} aria-describedby={error ? 'sigma-period-error' : undefined}>
        <label>Tháng
          <select ref={monthRef} value={month} onChange={(event) => { setChoice(year + '-' + event.target.value); setError(null); }} aria-label="Tháng kỳ mới">
            {Array.from({ length: 12 }, (_, index) => index + 1).map((value) => <option key={value} value={String(value).padStart(2, '0')}>{String(value).padStart(2, '0')}</option>)}
          </select>
        </label>
        <label>Năm
          <select value={year} onChange={(event) => { setChoice(event.target.value + '-' + month); setError(null); }} aria-label="Năm kỳ mới">
            {years.map((value) => <option key={value} value={value}>{value}</option>)}
          </select>
        </label>
        {error && <p id="sigma-period-error" className="field-error" role="alert">{error}</p>}
      </div>}
    </div>
  </Modal>;
}
