import { useEffect, useMemo } from 'react';
import type { Instrument, TestSummary } from '../../shared/qc-api';
import { useQcSelection } from '../lib/useQcSelection';

interface MachineFilterProps {
  options: Instrument[];
  value: string;
  onChange: (id: string) => void;
}

// Danh mục Sigma dùng tên cột SQLite, Westgard và báo cáo dùng bản tóm tắt.
type MachineItem = { instrument_id: string } | TestSummary;
const machineIdOf = (item: MachineItem) => 'instrument_id' in item ? item.instrument_id : item.instrumentId;

/** Ba thẻ dùng chung mã máy, mỗi thẻ chỉ liệt kê máy có xét nghiệm trong phạm vi của mình. */
export function useMachineFilter<T extends MachineItem>(instruments: Instrument[], items: T[]) {
  const { machineId: requestedId, setMachineId: onChange } = useQcSelection();
  const options = useMemo(() => {
    const ids = new Set(items.map(machineIdOf));
    return instruments.filter(machine => ids.has(machine.id));
  }, [instruments, items]);
  // Sigma lấy xét nghiệm đầu danh mục. Với bản tóm tắt, ưu tiên xét nghiệm có mức QC.
  const preferred = items.find(item => 'instrument_id' in item || item.levels.length);
  const preferredId = preferred && machineIdOf(preferred);
  const selected = options.find(machine => machine.id === requestedId)
    ?? options.find(machine => machine.id === preferredId) ?? options[0];
  const value = selected?.id ?? '';
  // Nhớ cả máy mặc định ở thẻ mở đầu tiên. Nếu thẻ khác thiếu máy đó,
  // chỉ dùng máy thay thế tại thẻ này, giữ lựa chọn chung khi quay lại.
  useEffect(() => {
    if (!requestedId && value) onChange(value);
  }, [requestedId, value, onChange]);
  const filtered = useMemo(() => value ? items.filter(item => machineIdOf(item) === value) : [], [items, value]);
  return { machineFilter: { options, value, onChange }, filtered, instrumentName: selected?.name ?? '' };
}

export function MachineFilter({ id, options, value, onChange }: MachineFilterProps & { id: string }) {
  return (
    <div className="field">
      <label htmlFor={id}>Máy xét nghiệm</label>
      <select id={id} value={value} disabled={!options.length} onChange={event => onChange(event.target.value)}>
        {!options.length && <option value="">Chưa có máy xét nghiệm</option>}
        {options.map(machine => <option key={machine.id} value={machine.id}>{machine.name}</option>)}
      </select>
    </div>
  );
}
