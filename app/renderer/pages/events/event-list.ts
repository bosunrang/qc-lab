import type { InstrumentEventRow, Test } from '../../../shared/qc-api';
import { eventScopeText, INSTRUMENT_EVENT_LABEL } from '../../../main/domain/instrument-events';
import { vnDate } from '../../lib/format';
import { normalizeSearch } from '../../lib/useTestSelection';

export interface EventFilters {
  machine: string; kind: string; status: string; from: string; to: string; query: string;
}

// Sự kiện đích danh giữ tên lúc ghi. Sự kiện toàn máy lấy danh mục hiện tại.
export function eventScope(tests: Pick<Test, 'id' | 'name' | 'instrument_id'>[]) {
  const byMachine = new Map<string, InstrumentEventRow['tests']>();
  for (const test of tests) {
    const group = byMachine.get(test.instrument_id) ?? [];
    group.push(test);
    byMachine.set(test.instrument_id, group);
  }
  return (event: InstrumentEventRow) => event.tests.length ? event.tests : byMachine.get(event.instrument_id) ?? [];
}

const searchText = (value: string) => normalizeSearch(value).replace(/\s+/g, ' ');

export function filterEvents(events: InstrumentEventRow[], testsFor: ReturnType<typeof eventScope>, filters: EventFilters) {
  const { machine, kind, status, from, to, query } = filters;
  const needle = searchText(query);
  const names = new Map<string, string>();
  return events.filter(event => {
    if ((machine && event.instrument_id !== machine) || (kind && event.kind !== kind)) return false;
    if ((from && event.event_date < from) || (to && event.event_date > to)) return false;
    if (status && Boolean(event.voided) !== (status === 'voided')) return false;
    if (!needle) return true;
    let scope = eventScopeText(event.tests);
    if (!event.tests.length) {
      const id = event.instrument_id;
      if (!names.has(id)) names.set(id, testsFor(event).map(test => test.name).join(', '));
      scope += ' · ' + names.get(id);
    }
    const text = [event.instrument_name, INSTRUMENT_EVENT_LABEL[event.kind], vnDate(event.event_date), scope,
      event.lot_old, event.lot_new, event.note, event.performed_by, event.void_reason].join(' ');
    return searchText(text).includes(needle);
  });
}
