// Danh sách xét nghiệm và kết quả Westgard của các nhóm lô đã dừng hoặc lưu trữ.
import { useEffect, useMemo, useState } from 'react';
import { useStoreInvalidation } from '../../lib/useStoreInvalidation';
import { normalizeSearch } from '../../lib/useTestSelection';
import type { Instrument, LotGroup, QcLot, Test } from '../../../shared/qc-api';
import { useMachineFilter } from '../../components/MachineFilter';

const loadTests = () => window.qcApi.listArchivedGroupTests();
const loadBlocks = ({ testId, groupId }: { testId: string; groupId: string }) =>
  window.qcApi.listArchivedBlocks(testId, groupId);

// Mỗi lượt nạp có một yêu cầu riêng. Khi đổi nhóm, đổi xét nghiệm hoặc mở
// lại thẻ, không hiển thị phản hồi cũ dưới tiêu đề mới.
function useArchiveRows<R extends object, T>(request: R | null, load: (request: R) => Promise<T[]>, message: string) {
  const [result, setResult] = useState<{ request: R; rows: T[]; error: string }>();
  useEffect(() => {
    if (!request) return;
    let live = true;
    load(request).then(rows => {
      if (live) setResult({ request, rows, error: '' });
    }).catch(() => {
      if (live) setResult({ request, rows: [], error: message });
    });
    return () => { live = false; };
  }, [request, load, message]);
  const current = result?.request === request ? result : undefined;
  return { rows: current?.rows, loading: !!request && !current, error: current?.error };
}

export function useArchivedWestgard({ active, lotGroups, lots, tests, instruments }: {
  /** Tab đang mở; tab đóng thì không nạp lại khi dữ liệu đổi. */
  active: boolean;
  lotGroups: LotGroup[];
  lots: QcLot[];
  tests: Test[];
  instruments: Instrument[];
}) {
  const [requestedGroup, setArchivedGroupId] = useState('');
  const [archivedTestId, setArchivedTestId] = useState('');
  const [archivedQuery, setArchivedQuery] = useState('');
  const [archivedRefresh, setArchivedRefresh] = useState(0);
  const retry = () => setArchivedRefresh(revision => revision + 1);

  const archivedGroups = useMemo(
    () => lotGroups.filter((g) => g.active === 0 || g.status === 'stopped'),
    [lotGroups],
  );
  // Chỉ nạp danh sách khi mở tab hoặc khi lịch sử thay đổi. Đổi máy và tìm
  // nhanh đều lọc tại chỗ, chỉ yêu cầu phân tích cho cặp nhóm – xét nghiệm đã chọn.
  const hasGroups = archivedGroups.length > 0;
  const groupRequest = useMemo(() => active && hasGroups ? { revision: archivedRefresh } : null,
    [active, hasGroups, archivedRefresh]);
  const { rows, loading: archivedTestsLoading, error: testsError } =
    useArchiveRows(groupRequest, loadTests, 'Không tải được xét nghiệm của nhóm lô.');
  const entries = useMemo(() => {
    if (!rows) return [];
    const catalog = new Map(tests.map((test, order) => [test.id, { test, order }]));
    const names = new Map(instruments.map(machine => [machine.id, machine.name]));
    return rows.map(item => {
      const record = catalog.get(item.id);
      const instrumentId = record?.test.instrument_id;
      const machine = instrumentId && names.get(instrumentId);
      const label = machine ? `${item.label} · ${machine}` : item.label;
      return { ...item, instrumentId, label, search: normalizeSearch(label), order: record?.order ?? Number.MAX_SAFE_INTEGER };
    }).sort((a, b) => a.order - b.order || a.label.localeCompare(b.label, 'vi'));
  }, [rows, tests, instruments]);

  const { machineFilter, filtered } = useMachineFilter(instruments, entries);
  const testsByGroup = useMemo(() => {
    const groups = new Map<string, typeof entries>();
    for (const item of filtered) {
      const items = groups.get(item.group_id) ?? [];
      items.push(item);
      groups.set(item.group_id, items);
    }
    return groups;
  }, [filtered]);
  const lotNumbers = useMemo(() => new Map(lots.map(lot => [lot.id, normalizeSearch(lot.lot_no)])), [lots]);

  // Khi tìm theo số lô hoặc tên nhóm, giữ các xét nghiệm của máy trong nhóm
  // khớp. Tìm theo tên xét nghiệm cũng có thể đưa người dùng sang nhóm khác.
  const needle = normalizeSearch(archivedQuery);
  const matches = useMemo(() => {
    return archivedGroups.flatMap(group => {
      const items = testsByGroup.get(group.id) ?? [];
      if (machineFilter.value && !items.length) return [];
      const groupMatches = !needle || normalizeSearch(group.name).includes(needle)
        || group.lotIds.some(id => lotNumbers.get(id)?.includes(needle));
      const options = groupMatches ? items : items.filter(item => item.search.includes(needle));
      return groupMatches || options.length ? [{ group, options, total: items.length }] : [];
    });
  }, [archivedGroups, machineFilter.value, testsByGroup, lotNumbers, needle]);
  const current = matches.find(item => item.group.id === requestedGroup) ?? matches[0];
  const archivedGroupOptions = matches.map(item => item.group);
  const archivedGroupId = current?.group.id ?? '';
  const archivedStatusLabel = current?.group.active === 0 ? 'Đã lưu trữ' : 'Đã dừng';
  const archivedTestOptions = current?.options ?? [];
  const selected = archivedTestOptions.some(test => test.id === archivedTestId)
    ? archivedTestId : archivedTestOptions[0]?.id ?? '';

  // Giữ đúng nhóm và xét nghiệm đang xem khi người dùng bỏ bộ lọc.
  useEffect(() => {
    if (archivedTestsLoading || !active || testsError) return;
    if (archivedGroupId) setArchivedGroupId(archivedGroupId);
    if (selected) setArchivedTestId(selected);
  }, [active, archivedTestsLoading, testsError, archivedGroupId, selected]);

  const request = useMemo(() => groupRequest && selected ? { groupId: archivedGroupId, testId: selected } : null,
    [groupRequest, archivedGroupId, selected]);
  const { rows: archivedBlocks = [], loading: archivedBlocksLoading, error: blocksError } =
    useArchiveRows(request, loadBlocks, 'Không tải được phân tích của nhóm lô.');

  // Tab lưu trữ không dùng `analysisByLevel`, nên phải có nhịp nạp lại riêng
  // khi điểm QC, lô hoặc Mean/SD của xét nghiệm đang xem vừa thay đổi.
  useStoreInvalidation(['tests', 'test_levels', 'qc_points', 'qc_lots', 'lot_groups', 'nce_cuts', 'app_meta', 'qc_panels', 'qc_panel_tests', 'lot_transitions'], undefined, () => {
    if (active) retry();
  });

  const archivedDecimals = tests.find((t) => t.id === selected)?.decimal_places ?? 2;
  return {
    archivedGroups, archivedGroupOptions, archivedGroupId, setArchivedGroupId,
    archivedQuery, setArchivedQuery,
    machineFilter, error: testsError || blocksError, retry,
    archivedTestCount: current?.total ?? 0, archivedTestOptions, archivedTestId: selected, setArchivedTestId,
    archivedBlocks, archivedTestsLoading, archivedBlocksLoading, archivedStatusLabel, archivedDecimals,
  };
}

export type ArchivedWestgardState = ReturnType<typeof useArchivedWestgard>;
