import { useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { eventChartEnd } from '../../../main/domain/instrument-events';
import type { InstrumentEventRow } from '../../../shared/qc-api';
import type { SearchSelectOption } from '../../lib/search-options';
import { EventScopeDrawer } from './EventScopeDrawer';
import { useCatalog } from '../../lib/useCatalog';
import { useManageStore } from '../../store/manage-store';
import { useWestgardStore } from '../../store/westgard-store';
import { createOperationalCatalog } from '../entry/operational';

/** Hiện đủ phạm vi sự kiện, chỉ mở biểu đồ cho xét nghiệm trên cây Nhập QC. */
export function EventChartPicker({ event, scope, today, onClose }: {
  event: InstrumentEventRow; scope: InstrumentEventRow['tests']; today: string; onClose: () => void;
}) {
  const navigate = useNavigate();
  const catalog = useCatalog(['panels', 'lots', 'lotGroups', 'summaries']);
  const tests = useManageStore(s => s.tests);
  const panels = useManageStore(s => s.panels);
  const lots = useManageStore(s => s.lots);
  const groups = useManageStore(s => s.lotGroups);
  const summaries = useWestgardStore(s => s.summaries);
  const { options, available } = useMemo(() => {
    const active = createOperationalCatalog(tests, panels, lots, groups);
    const ids = new Set(scope.map(test => test.id));
    const options: SearchSelectOption[] = active.orderedSummaries(summaries)
      .filter(item => ids.has(item.testId))
      .map(item => ({ value: item.testId, label: item.testName, keywords: item.testAbbreviation }));
    const available = new Set(options.map(item => item.value));
    // Giữ thứ tự trên cây QC rồi bổ sung xét nghiệm chưa có biểu đồ ở cuối.
    for (const test of scope) {
      if (!available.has(test.id)) options.push({ value: test.id, label: test.name });
    }
    return { options, available };
  }, [scope, tests, panels, lots, groups, summaries]);
  function openChart(testId: string) {
    navigate('/entry', { state: { testId, chartDate: eventChartEnd(event.event_date, today) } });
  }

  return <EventScopeDrawer event={event} onClose={onClose} chart={{ catalog, options, available, open: openChart }} />;
}
