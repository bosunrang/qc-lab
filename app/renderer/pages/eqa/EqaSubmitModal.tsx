// Hộp ghi nhận nộp kết quả theo từng máy của một đợt. Máy đã có trong báo
// cáo của trung tâm coi như đã nộp nên không cần tích.
import { useState } from 'react';
import { useEqaStore } from '../../store/eqa-store';
import { Modal } from '../../components/Modal';
import { DateField } from '../../components/DateField';
import { useAsyncAction } from '../../components/AsyncButton';
import { errorDialog } from '../../state/dialog-store';
import { showToast } from '../../state/toast-store';
import { usePageDay } from '../../lib/useBusinessDay';
import { vnDate } from '../../lib/format';
import type { EqaScheduleRow } from '../../../shared/qc-api';

export function EqaSubmitModal({ row, onClose }: { row: EqaScheduleRow; onClose: () => void }) {
  const markSubmitted = useEqaStore((s) => s.markSubmitted);
  const today = usePageDay();
  // Lịch không khai máy có một dấu nộp cho cả đợt.
  const [items] = useState(() => row.instruments.length ? row.instruments : [{ instrument_id: '', instrument_name: 'Cả đợt', reported: false,
    submitted_at: row.submitted_at, submitted_by: row.submitted_by, submitted_date: row.submitted_date }]);
  // Mã máy → ngày nộp; máy không có trong danh sách là chưa nộp.
  const [days, setDays] = useState<ReadonlyMap<string, string>>(() => new Map(items.length === 1 && !items[0].submitted_at && !items[0].reported
    ? [[items[0].instrument_id, today]] : items.filter((m) => m.submitted_at).map((m) => [m.instrument_id, m.submitted_date])));
  function change(id: string, day: string | null) {
    setDays((prev) => { const next = new Map(prev); if (day === null) next.delete(id); else next.set(id, day); return next; });
  }

  async function save() {
    const changes = items.filter(m => !m.reported && (days.get(m.instrument_id) ?? null) !== (m.submitted_at ? m.submitted_date : null))
      .map(m => ({ instrumentId: m.instrument_id, submitted: days.has(m.instrument_id), submittedDate: days.get(m.instrument_id), expectedSubmittedAt: m.submitted_at }));
    if (!changes.length) { onClose(); return; }
    const result = await markSubmitted(row, changes);
    if (!result.ok) {
      await errorDialog(result.error.message);
      if (result.error.code === 'stale') { await useEqaStore.getState().load(); onClose(); }
      return;
    }
    showToast(`Đã lưu tình trạng nộp ${row.program_name} ${row.round}/${row.year}.`);
    onClose();
  }
  const saving = useAsyncAction(save);

  return (
    <Modal busy={saving.busy} title="Ghi nhận nộp" onClose={onClose} size="sm"
      footer={(requestClose) => <><button type="button" className="btn ghost" onClick={requestClose}>Huỷ</button><button type="button" className="btn teal" disabled={saving.busy} onClick={() => void saving.run()}>{saving.busy ? 'Đang lưu…' : 'Lưu'}</button></>}>
      <p className="eqa-submit-head"><b className="eqa-strong">{row.program_name} · {row.round}/{row.year}</b><span className="eqa-sub">Hạn nộp {vnDate(row.due_date)}</span></p>
      <div className="eqa-machine-picker" role="group" aria-label="Máy đã nộp kết quả">
        {items.map((m) => {
          const day = days.get(m.instrument_id);
          return <div key={m.instrument_id} className="eqa-submit-machine">
            <label className="choice-card">
              <input type="checkbox" checked={m.reported || day !== undefined} disabled={m.reported}
                onChange={(e) => change(m.instrument_id, e.target.checked ? m.submitted_date || today : null)} />
              <span><b>{m.instrument_name}</b><small>{m.reported ? 'Đã có trong báo cáo của trung tâm'
                : m.submitted_at ? `Nộp ${vnDate(m.submitted_date)}${m.submitted_by ? ` · ${m.submitted_by}` : ''}` : 'Chưa nộp'}</small></span>
            </label>
            {!m.reported && day !== undefined && <DateField label="Ngày nộp" ariaLabel={`Ngày nộp của ${m.instrument_name}`} value={day} onChange={(value) => change(m.instrument_id, value)} />}
          </div>;
        })}
      </div>
    </Modal>
  );
}
