import { useEffect, useMemo, useReducer, useState } from 'react';
import type { IqcReportLotGroup, WestgardLotScope } from '../../../shared/qc-api';
import { matchLotGroup, useLotGroupSelection } from '../../lib/useLotGroupSelection';

type ScopeRequest = { testId: string; wanted?: IqcReportLotGroup; revision: number };

export function useWestgardLotScope(machineId: string, testId: string) {
  const [revision, refresh] = useReducer((value: number) => value + 1, 0);
  const [result, setResult] = useState<{ request: ScopeRequest; data: WestgardLotScope | null }>();
  const options = result?.request.testId === testId ? result.data?.options : undefined;
  const { wanted, matched, select } = useLotGroupSelection(machineId, testId, options);
  const request = useMemo(() => ({ testId, wanted, revision }), [testId, wanted, revision]);
  useEffect(() => {
    if (!testId) return;
    let live = true;
    async function load() {
      let data = await window.qcApi.getWestgardLotScope(testId, wanted?.id ?? '');
      // Nếu các mức khác nhau, dùng mã phạm vi của chính xét nghiệm đích.
      if (live && wanted && data.selectedId !== wanted.id) {
        const target = matchLotGroup(data.options, wanted);
        if (target && target.id !== data.selectedId) {
          data = await window.qcApi.getWestgardLotScope(testId, target.id);
        }
      }
      if (live) setResult({ request, data });
    }
    void load().catch(() => {
      if (live) setResult({ request, data: null });
    });
    return () => { live = false; };
  }, [request, testId, wanted]);

  // Chỉ giữ danh sách để có thể đổi nhóm tiếp khi đang tải. Không dùng lại
  // điểm hay số lô của lựa chọn cũ cho bảng và báo cáo mới.
  const sameGroup = result?.request.testId === testId && result.request.wanted === wanted;
  const data = sameGroup ? result.data : undefined;
  const selected = data?.options.find(item => item.id === data.selectedId);
  return { data, options: options ?? [], selected, value: data?.selectedId ?? matched?.id ?? '', select, refresh,
    error: data === null, loading: !!testId && request !== result?.request };
}
