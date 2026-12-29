// Sự kiện máy gần sự cố, lấy từ Sổ sự kiện máy để đối chiếu khi rà soát
// nguyên nhân. Chỉ đọc: ghi và sửa ở Sổ sự kiện máy.
import type { NceInstrumentEvent } from '../../../shared/qc-api';
import { afterRunText, eventLotText, INSTRUMENT_EVENT_LABEL } from '../../../main/domain/instrument-events';
import { dateText } from './shared';

export function MachineEvents({ events }: { events: readonly NceInstrumentEvent[] }) {
  if (!events.length) return null;
  return <div className="nce-machine-events" role="region" aria-label="Sự kiện máy gần sự cố" tabIndex={0}>
    <table className="nce-table">
      <thead><tr><th scope="col">Ngày</th><th scope="col">Sự kiện máy</th><th scope="col">Máy</th><th scope="col">Nội dung</th><th scope="col">Người thực hiện</th></tr></thead>
      <tbody>{events.map((event) => <tr key={event.id}>
        <td>{dateText(event.event_date)}<div className="hint">{afterRunText(event.after_run)}</div>
          {event.after_incident && <span className="tag none">Sau sự cố</span>}</td>
        <td>{INSTRUMENT_EVENT_LABEL[event.kind]}</td>
        <td>{event.instrument_name}</td>
        <td>{[eventLotText(event), event.note].filter(Boolean).join(' · ') || '—'}</td>
        <td>{event.performed_by}</td>
      </tr>)}</tbody>
    </table>
  </div>;
}
