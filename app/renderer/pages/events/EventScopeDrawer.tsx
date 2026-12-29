import { useState } from 'react';
import { INSTRUMENT_EVENT_LABEL } from '../../../main/domain/instrument-events';
import type { InstrumentEventRow } from '../../../shared/qc-api';
import { EmptyState } from '../../components/EmptyState';
import { LoadNotice } from '../../components/LoadNotice';
import { Modal } from '../../components/Modal';
import { RowActionIcon } from '../../components/RowActionButton';
import { vnDate } from '../../lib/format';
import { filterSearchOptions, type SearchSelectOption } from '../../lib/search-options';
import type { CatalogStatus } from '../../lib/useCatalog';

type Props = {
  event: InstrumentEventRow;
  onClose: () => void;
} & ({ chart?: undefined; tests: InstrumentEventRow['tests'] } | {
  chart: { catalog: CatalogStatus; options: SearchSelectOption[]; available: Set<string>; open: (id: string) => void };
});

/** Hai khung cùng hiển thị phạm vi sự kiện. Chỉ khung biểu đồ có thao tác theo từng dòng. */
export function EventScopeDrawer(props: Props) {
  const { event, onClose, chart } = props;
  const [query, setQuery] = useState('');
  const options = props.chart ? props.chart.options : props.tests.map(test => ({ value: test.id, label: test.name }));
  const searchable = chart && options.length > 10;
  const visible = searchable ? filterSearchOptions(options, query) : options;
  const catalog = chart?.catalog;
  return <Modal title={chart ? 'Xem biểu đồ QC' : 'Phạm vi sự kiện'} placement="right" className="event-drawer" guardUnsaved={false} onClose={onClose}
    subtitle={<span className="hint">{event.instrument_name} · {INSTRUMENT_EVENT_LABEL[event.kind]} · {vnDate(event.event_date)}</span>}
    footer={<button type="button" className="btn ghost" onClick={onClose}>Đóng</button>}>
    {catalog && (catalog.state !== 'ready' || catalog.error)
      ? <LoadNotice state={catalog.error ? 'error' : 'loading'} what="xét nghiệm" error={catalog.error} onRetry={catalog.retry} />
      : <div className="event-scope-view">
      <div className="event-chart-summary">
        <span className="hint" role="status">
          {!chart && (event.tests.length ? 'Khi ghi sự kiện · ' : 'Toàn máy hiện tại · ')}
          {visible.length !== options.length && `${visible.length}/`}{options.length} xét nghiệm
        </span>
        {searchable && <input type="search" aria-label="Tìm xét nghiệm" placeholder="Tìm xét nghiệm…"
          value={query} onChange={e => setQuery(e.target.value)} />}
      </div>
      <div className="event-scope-table">
        <table className={chart && 'event-chart-table'} aria-label={chart ? 'Xét nghiệm xem biểu đồ QC' : 'Xét nghiệm trong phạm vi sự kiện'}>
          <thead><tr><th scope="col">STT</th><th scope="col">Xét nghiệm</th>{chart && <th scope="col">Thao tác</th>}</tr></thead>
          <tbody>{visible.map((test, index) => <tr key={test.value}>
            <td>{index + 1}</td><td>{test.label}</td>
            {chart && <td>{chart.available.has(test.value)
              ? <button type="button" className="btn ghost sm" aria-label={`Xem biểu đồ ${test.label}`}
                  onClick={() => chart.open(test.value)}>
                  <RowActionIcon kind="chart" />Xem biểu đồ
                </button>
              : <span className="hint">Không có trong Nhập QC</span>}
            </td>}
          </tr>)}</tbody>
        </table>
        {!visible.length && <EmptyState size="compact">{options.length ? 'Không tìm thấy xét nghiệm phù hợp.' : 'Máy chưa có xét nghiệm.'}</EmptyState>}
      </div>
    </div>}
  </Modal>;
}
