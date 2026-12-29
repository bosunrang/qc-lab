// Sổ sự kiện máy: hiệu chuẩn, đổi lô hoá chất, bảo trì và sửa chữa của từng máy.
import { useMemo, useState } from 'react';
import { DateField } from '../components/DateField';
import { EmptyState } from '../components/EmptyState';
import { LoadNotice, RefreshNotice } from '../components/LoadNotice';
import { PageHeader } from '../components/PageHeader';
import { RowActionButton } from '../components/RowActionButton';
import { TableTitle } from '../components/TableTitle';
import { vnDate } from '../lib/format';
import { canUserAccessPage, canWrite } from '../lib/permissions';
import { normalizeSearch } from '../lib/useTestSelection';
import { useBusinessDay } from '../lib/useBusinessDay';
import { useCatalog } from '../lib/useCatalog';
import { useInstrumentEvents } from '../lib/useInstrumentEvents';
import { errorDialog, reasonDialog } from '../state/dialog-store';
import { showToast } from '../state/toast-store';
import { useAuthStore } from '../store/auth-store';
import { useManageStore } from '../store/manage-store';
import { afterRunText, eventLotText, eventScopeText, INSTRUMENT_EVENT_KINDS, INSTRUMENT_EVENT_LABEL } from '../../main/domain/instrument-events';
import type { InstrumentEventRow } from '../../shared/qc-api';
import { updateAuditDateRange } from '../../main/domain/audit-filter';
import { useConfigPagination } from './manage/shared';
import { InstrumentEventModal } from './events/InstrumentEventModal';
import { EventChartPicker } from './events/EventChartPicker';

const KIND_STYLE = { calibration: 'pill info', reagent_lot: 'pill accent', maintenance: 'pill', repair: 'pill amber' };
const ALL_DATES = { from: '', to: '' };

export function InstrumentEventsPage() {
  const catalog = useCatalog(['instruments', 'tests']);
  const instruments = useManageStore((s) => s.instruments);
  const writable = canWrite(useAuthStore((s) => s.user)?.role);
  const canChart = useAuthStore((s) => canUserAccessPage('entry', s.user));
  const { today, clockError, refreshDay } = useBusinessDay();
  const { events, ready, error, reload } = useInstrumentEvents();
  const [machineId, setMachineId] = useState('');
  const [kind, setKind] = useState('');
  const [status, setStatus] = useState('');
  const [query, setQuery] = useState('');
  const [period, setPeriod] = useState('all');
  const [range, setRange] = useState(ALL_DATES);
  const [chart, setChart] = useState<InstrumentEventRow | null>(null);
  const [editing, setEditing] = useState<InstrumentEventRow | 'new' | null>(null);

  // Máy vừa bị gỡ khỏi danh mục thì bộ lọc trở về tất cả máy.
  const machine = instruments.some((item) => item.id === machineId) ? machineId : '';
  const { from, to } = period === 'range' ? range : period === 'today' ? { from: today, to: today }
    : period === 'month' ? { from: today.slice(0, 7) + '-01', to: today } : ALL_DATES;
  const needle = normalizeSearch(query).replace(/\s+/g, ' ');
  const filtered = useMemo(() => events.filter(event => {
    if ((machine && event.instrument_id !== machine) || (kind && event.kind !== kind)) return false;
    if ((from && event.event_date < from) || (to && event.event_date > to)) return false;
    if (status && Boolean(event.voided) !== (status === 'voided')) return false;
    if (!needle) return true;
    const text = [event.instrument_name, INSTRUMENT_EVENT_LABEL[event.kind], vnDate(event.event_date), eventScopeText(event.tests),
      event.lot_old, event.lot_new, event.note, event.performed_by, event.void_reason].join(' ');
    return normalizeSearch(text).replace(/\s+/g, ' ').includes(needle);
  }), [events, machine, kind, from, to, status, needle]);
  const list = useConfigPagination(filtered, 'sự kiện', 'Phân trang sự kiện máy', JSON.stringify([machine, kind, status, from, to, needle]));

  async function voidEvent(event: InstrumentEventRow) {
    const title = `${INSTRUMENT_EVENT_LABEL[event.kind]} · ${event.instrument_name}`;
    const reason = await reasonDialog({
      title: 'Huỷ sự kiện máy', message: `${title}, ngày ${vnDate(event.event_date)}. Sự kiện đã huỷ vẫn còn trong sổ nhưng không hiện trên biểu đồ.`,
      label: 'Lý do huỷ', minLength: 5, confirmLabel: 'Huỷ sự kiện',
    });
    if (reason === null) return;
    const result = await window.qcApi.voidInstrumentEvent({ id: event.id, expectedVersion: event.row_version, reason });
    if (!result.ok) { await errorDialog(result.error.message, { title: 'Chưa huỷ được sự kiện' }); return; }
    showToast('Đã huỷ sự kiện máy.');
  }

  const loadError = catalog.state === 'error' ? catalog.error : error;
  const retry = () => { catalog.retry(); void reload(); };
  const loaded = catalog.state === 'ready' && ready;
  return <>
    <PageHeader title="Sổ sự kiện máy" />
    {clockError && <div className="alert rej" role="alert">{clockError} <button type="button" className="btn ghost sm" onClick={refreshDay}>Thử lại</button></div>}
    {!loaded ? <LoadNotice state={loadError ? 'error' : 'loading'} what="sổ sự kiện máy" error={loadError} onRetry={retry} /> : <>
      <RefreshNotice error={error || catalog.error} what="sổ sự kiện máy" onRetry={retry} />
      <div className="config-shell events-page">
        <section className="config-shell-main" aria-label="Sự kiện máy">
          <div className="rcfg-toolbar events-toolbar">
            <TableTitle>Danh sách sự kiện</TableTitle>
            <input className="search-input" type="search" value={query} onChange={e => setQuery(e.target.value)}
              placeholder="Tìm xét nghiệm, số lô, nội dung, người thực hiện…" aria-label="Tìm sự kiện máy" />
            {writable && <button type="button" className="btn teal" disabled={!today} onClick={() => setEditing('new')}>+ Ghi sự kiện</button>}
          </div>
          <div className="events-filters" role="group" aria-label="Bộ lọc sự kiện máy">
            <select aria-label="Lọc theo máy" value={machine} onChange={(e) => setMachineId(e.target.value)}>
              <option value="">Tất cả máy</option>
              {instruments.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
            <select aria-label="Lọc theo loại sự kiện" value={kind} onChange={(e) => setKind(e.target.value)}>
              <option value="">Tất cả loại sự kiện</option>
              {INSTRUMENT_EVENT_KINDS.map((item) => <option key={item} value={item}>{INSTRUMENT_EVENT_LABEL[item]}</option>)}
            </select>
            <select aria-label="Lọc theo trạng thái" value={status} onChange={e => setStatus(e.target.value)}>
              <option value="">Tất cả trạng thái</option>
              <option value="active">Còn hiệu lực</option>
              <option value="voided">Đã huỷ</option>
            </select>
            <select aria-label="Kỳ xem" value={period} onChange={e => {
              setPeriod(e.target.value);
              if (e.target.value === 'range' && !range.from && !range.to) setRange({ from: today.slice(0, 7) + '-01', to: today });
            }}>
              <option value="all">Tất cả thời gian</option>
              <option value="today" disabled={!today}>Hôm nay</option>
              <option value="month" disabled={!today}>Tháng này</option>
              <option value="range" disabled={!today}>Khoảng ngày</option>
            </select>
            {period === 'range' && <div className="events-dates">
              <DateField ariaLabel="Từ ngày" value={from} onChange={value => setRange(prev => updateAuditDateRange(prev, 'from', value))} />
              <span className="hint">đến</span>
              <DateField ariaLabel="Đến ngày" value={to} onChange={value => setRange(prev => updateAuditDateRange(prev, 'to', value))} />
            </div>}
          </div>
          <div ref={list.scrollRef} className="rcfg-list">
            {!events.length ? <EmptyState title="Chưa có sự kiện máy" />
              : !list.rows.length ? <EmptyState title="Không tìm thấy sự kiện phù hợp">Thử đổi từ khoá tìm kiếm hoặc bộ lọc.</EmptyState>
              : <table className="events-table">
                <thead><tr>
                  <th scope="col">Thời điểm</th><th scope="col">Máy</th><th scope="col">Loại sự kiện</th><th scope="col">Phạm vi</th>
                  <th scope="col">Nội dung</th><th scope="col">Người thực hiện</th>{(writable || canChart) && <th scope="col">Thao tác</th>}
                </tr></thead>
                <tbody>
                  {list.rows.map((event) => {
                    const name = `${INSTRUMENT_EVENT_LABEL[event.kind]} ngày ${vnDate(event.event_date)} của ${event.instrument_name}`;
                    const lot = eventLotText(event);
                    return <tr key={event.id}>
                      <td><b>{vnDate(event.event_date)}</b><div className="hint">{afterRunText(event.after_run)}</div></td>
                      <td>{event.instrument_name}</td>
                      <td><span className={KIND_STYLE[event.kind]}>{INSTRUMENT_EVENT_LABEL[event.kind]}</span>
                        {event.voided === 1 && <div><span className="tag none">Đã huỷ</span></div>}</td>
                      <td>{eventScopeText(event.tests)}</td>
                      <td className="events-content">
                        {lot && <b>{lot}</b>}
                        {event.note && <div>{event.note}</div>}
                        {!lot && !event.note && !event.voided && '—'}
                        {event.voided === 1 && <div className="hint">Lý do huỷ: {event.void_reason}{event.voided_by_name && ` (${event.voided_by_name})`}</div>}
                      </td>
                      <td>{event.performed_by}{event.created_by_name !== event.performed_by && <div className="hint">Người ghi: {event.created_by_name}</div>}</td>
                      {(writable || canChart) && <td>{event.voided ? '—' : <div className="manage-actions">
                        {canChart && <RowActionButton kind="chart" label={`Xem biểu đồ QC · ${name}`} disabled={!today} onClick={() => setChart(event)} />}
                        {writable && <>
                          <RowActionButton kind="edit" label={`Sửa ${name}`} disabled={!today} onClick={() => setEditing(event)} />
                          <RowActionButton kind="delete" label={`Huỷ ${name}`} onClick={() => { void voidEvent(event); }} />
                        </>}
                      </div>}</td>}
                    </tr>;
                  })}
                </tbody>
              </table>}
          </div>
          {list.footer}
        </section>
      </div>
    </>}
    {editing && <InstrumentEventModal event={editing === 'new' ? null : editing} machineId={machine} today={today} onClose={() => setEditing(null)} />}
    {chart && canChart && <EventChartPicker event={chart} today={today} onClose={() => setChart(null)} />}
  </>;
}
