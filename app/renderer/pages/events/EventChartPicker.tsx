import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { eventChartEnd } from '../../../main/domain/instrument-events';
import type { InstrumentEventRow } from '../../../shared/qc-api';
import { EmptyState } from '../../components/EmptyState';
import { LoadNotice } from '../../components/LoadNotice';
import { Modal } from '../../components/Modal';
import { SearchSelect } from '../../components/SearchSelect';
import { vnDate } from '../../lib/format';
import { useCatalog } from '../../lib/useCatalog';
import { useManageStore } from '../../store/manage-store';
import { useWestgardStore } from '../../store/westgard-store';
import { createOperationalCatalog } from '../entry/operational';

/** Chỉ nạp danh mục QC khi mở biểu đồ. Dùng đúng danh sách của cây Nhập QC. */
export function EventChartPicker({ event, today, onClose }: { event: InstrumentEventRow; today: string; onClose: () => void }) {
  const navigate = useNavigate();
  const catalog = useCatalog(['tests', 'panels', 'lots', 'lotGroups', 'summaries']);
  const tests = useManageStore(s => s.tests);
  const panels = useManageStore(s => s.panels);
  const lots = useManageStore(s => s.lots);
  const groups = useManageStore(s => s.lotGroups);
  const summaries = useWestgardStore(s => s.summaries);
  const [selected, setSelected] = useState('');
  const active = createOperationalCatalog(tests, panels, lots, groups);
  const options = active.orderedSummaries(summaries)
    .filter(item => event.tests.length ? event.tests.some(test => test.id === item.testId) : active.machineKeyOf(item) === event.instrument_id)
    .map(item => ({ value: item.testId, label: item.testName, keywords: item.testAbbreviation }));
  const testId = options.length === 1 ? options[0].value : options.find(item => item.value === selected)?.value ?? '';
  return <Modal title="Xem biểu đồ QC" guardUnsaved={false} onClose={onClose}
    subtitle={<span className="hint">{event.instrument_name} · {vnDate(event.event_date)}</span>}
    footer={<><button type="button" className="btn ghost" onClick={onClose}>Huỷ</button>
      <button type="button" className="btn teal" disabled={!testId || catalog.state !== 'ready' || !!catalog.error}
        onClick={() => navigate('/entry', { state: { testId, chartDate: eventChartEnd(event.event_date, today) } })}>Xem biểu đồ</button></>}>
    {catalog.state !== 'ready' || catalog.error
      ? <LoadNotice state={catalog.error ? 'error' : 'loading'} what="xét nghiệm" error={catalog.error} onRetry={catalog.retry} />
      : !options.length ? <EmptyState size="compact">Không có xét nghiệm đang chạy QC trong phạm vi sự kiện này.</EmptyState>
      : <div className="field">
        <label htmlFor="event-chart-test">Xét nghiệm</label>
        {options.length === 1 ? <input id="event-chart-test" value={options[0].label} readOnly />
          : <SearchSelect id="event-chart-test" ariaLabel="Xét nghiệm" value={testId} options={options} onChange={setSelected} clearOnEdit />}
      </div>}
  </Modal>;
}
