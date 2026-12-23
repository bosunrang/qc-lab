import { useMemo, useState } from 'react';
import type { Instrument } from '../../shared/qc-api';

interface MachineFilterProps {
  options: Instrument[];
  value: string;
  onChange: (id: string) => void;
}

// Danh mục xét nghiệm dùng tên cột SQLite, còn tóm tắt Westgard dùng instrumentId.
type MachineItem = { instrument_id: string } | { instrumentId?: string };
const machineIdOf = (item: MachineItem) => 'instrument_id' in item ? item.instrument_id : item.instrumentId;

/** Mỗi thẻ giữ lựa chọn riêng. Chỉ đưa vào danh sách các máy có xét nghiệm
 * trong phạm vi của thẻ, kể cả máy chỉ còn dữ liệu lịch sử. */
export function useMachineFilter<T extends MachineItem>(instruments: Instrument[], items: T[]) {
  const [requestedId, onChange] = useState('');
  const options = useMemo(() => {
    const ids = new Set(items.map(machineIdOf));
    return instruments.filter(machine => ids.has(machine.id));
  }, [instruments, items]);
  const value = options.some(machine => machine.id === requestedId) ? requestedId : '';
  const filtered = useMemo(() => value ? items.filter(item => machineIdOf(item) === value) : items, [items, value]);
  return { machineFilter: { options, value, onChange }, filtered };
}

export function MachineFilter({ id, options, value, onChange }: MachineFilterProps & { id: string }) {
  return (
    <div className="field">
      <label htmlFor={id}>Máy xét nghiệm</label>
      <select id={id} value={value} disabled={!options.length} onChange={event => onChange(event.target.value)}>
        <option value="">Tất cả máy</option>
        {options.map(machine => <option key={machine.id} value={machine.id}>{machine.name}</option>)}
      </select>
    </div>
  );
}
