import { useEffect, useState } from 'react';
import type { IqcReportLotGroup, TestSummary } from '../../../shared/qc-api';
import { useStoreInvalidation } from '../../lib/useStoreInvalidation';
import { useLotGroupSelection } from '../../lib/useLotGroupSelection';

const allLots: IqcReportLotGroup = { id: 'all', kind: 'all', label: 'Tất cả các lô' };

function defaultIqcLotGroup(options: IqcReportLotGroup[]) {
  return options.find(option => option.kind === 'current') ?? options.find(option => option.kind === 'all');
}

type MachineGroup = {
  id: string;
  label: string;
  scopes: Map<string, IqcReportLotGroup>;
};

async function loadMachineGroups(testIds: string[]) {
  const lists = await window.qcApi.listIqcReportLotGroupsBatch(testIds);
  const groups = new Map<string, MachineGroup>();
  const defaults = new Map<string, IqcReportLotGroup>();
  for (const [index, options] of lists.entries()) {
    const testId = testIds[index];
    const preferred = defaultIqcLotGroup(options);
    if (preferred) defaults.set(testId, preferred);
    for (const option of options) {
      if (option.kind === 'all') continue;
      // Mỗi xét nghiệm có thể chỉ dùng một phần số lô trong nhóm. Giữ mã phạm vi
      // gốc để máy chủ lọc cả điểm và phụ lục NCE theo đúng xét nghiệm.
      const id = option.group ? JSON.stringify([option.kind, option.group.id]) : option.id;
      const group = groups.get(id) ?? { id, label: option.label, scopes: new Map<string, IqcReportLotGroup>() };
      if (group.label !== option.label && option.group) group.label = option.group.label;
      group.scopes.set(testId, option);
      groups.set(id, group);
    }
  }
  return { groups: [...groups.values()], defaults };
}

export function useIqcLotGroup(machineId: string, testId: string, scopeKey: string, tests: TestSummary[]) {
  // Danh mục có thể nạp lại nhiều lần khi mở trang. Chỉ đổi yêu cầu khi mã
  // hoặc thứ tự xét nghiệm thay đổi, hoặc khi có thông báo dữ liệu lô mới.
  const machineTests = !testId && scopeKey && tests.length ? JSON.stringify(tests.map(t => t.testId)) : undefined;
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState<{
    testId: string; machineTests?: string; revision: number;
    options: IqcReportLotGroup[]; batch?: Awaited<ReturnType<typeof loadMachineGroups>>; error: boolean;
  }>();
  const retry = () => setRevision(value => value + 1);
  useStoreInvalidation(['qc_points', 'test_levels', 'qc_lots', 'lot_groups', 'lot_transitions', 'qc_panel_tests'], testId, retry);
  useEffect(() => {
    if (!testId && !machineTests) return;
    let live = true;
    async function load() {
      const source = { testId, machineTests, revision };
      try {
        const options = testId ? await window.qcApi.listIqcReportLotGroups(testId) : [];
        const batch = machineTests ? await loadMachineGroups(JSON.parse(machineTests)) : undefined;
        if (live) setResult({ ...source, options, batch, error: false });
      } catch {
        if (live) setResult({ ...source, options: [], error: true });
      }
    }
    void load();
    return () => { live = false; };
  }, [testId, machineTests, revision]);

  // Không dùng lại nhóm của máy hoặc xét nghiệm trước trong lúc chờ máy chủ.
  const current = result?.testId === testId && result.machineTests === machineTests && result.revision === revision ? result : undefined;
  const options = current?.options ?? [];
  const shared = useLotGroupSelection(machineId, testId, current?.error ? undefined : current?.options);
  const chosenId = shared.reportBatch?.scopeKey === scopeKey ? shared.reportBatch.id : '';
  const selectBatch = (id: string) => shared.selectReportBatch(scopeKey, id);
  const selected = shared.reportAllLots ? allLots : shared.matched ?? defaultIqcLotGroup(options);
  const batch = current?.batch;
  const groups = batch?.groups ?? [];
  const machineGroup = groups.find(group => group.id === chosenId);
  const exportTests = tests.filter(test => testId
    ? test.testId === testId
    : !machineGroup || machineGroup.scopes.has(test.testId));
  function scopeFor(id: string) {
    if (testId) return selected;
    if (machineGroup) return machineGroup.scopes.get(id);
    if (chosenId === allLots.id) return allLots;
    return batch?.defaults.get(id);
  }

  const loading = !!(testId || machineTests) && !current;
  const error = current?.error;
  const batchId = machineGroup?.id ?? (chosenId === allLots.id ? allLots.id : 'default');
  const choices = testId ? options : [
    { id: 'default', label: 'Nhóm mặc định của từng xét nghiệm' },
    ...groups.map(({ id, label, scopes }) => ({
      id, label: scopes.size < tests.length ? `${label} · ${scopes.size}/${tests.length} XN` : label,
    })),
    allLots,
  ];
  return {
    selected, exportTests, scopeFor, select: testId ? shared.select : selectBatch, retry, error,
    disabled: loading || !!error || (!!testId && !selected),
    label: testId ? selected?.label : machineGroup?.label ?? choices.find(choice => choice.id === batchId)?.label,
    value: testId ? selected?.id ?? '' : batchId,
    options: choices,
  };
}
