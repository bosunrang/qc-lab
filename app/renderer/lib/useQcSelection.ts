import { useCallback, useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import type { IqcReportLotGroup } from '../../shared/qc-api';

interface QcSelection {
  machineId: string;
  testId: string;
  lotGroup?: IqcReportLotGroup;
  // Hai lựa chọn “Tất cả” của báo cáo giữ nguyên xét nghiệm và nhóm lô đang phân tích.
  reportAll: boolean;
  reportAllLots?: boolean;
  reportBatch?: { scopeKey: string; id: string };
}

const initialSelection: QcSelection = { machineId: '', testId: '', reportAll: true };

/** Sống cùng phiên đăng nhập, bên ngoài vùng nội dung được tạo lại khi đổi thẻ. */
export function useQcSelectionState() {
  const [selection, setSelection] = useState(initialSelection);
  const setMachineId = useCallback((machineId: string) => {
    setSelection({ ...initialSelection, machineId });
  }, []);

  const selectTest = useCallback((machineId: string, testId: string, implicit = false) => {
    setSelection(previous => {
      const sameMachine = previous.machineId === machineId;
      if (implicit) return sameMachine && !previous.testId ? { ...previous, testId } : previous;
      if (sameMachine && !testId) {
        return { ...previous, reportAll: true, reportAllLots: false, reportBatch: undefined };
      }
      return { machineId, testId, reportAll: !testId, lotGroup: sameMachine ? previous.lotGroup : undefined };
    });
  }, []);

  const selectLotGroup = useCallback((machineId: string, testId: string, group: IqcReportLotGroup) => {
    setSelection(previous => {
      const reportAllLots = group.kind === 'all';
      const lastGroup = previous.machineId === machineId ? previous.lotGroup : undefined;
      return { machineId, testId, reportAll: false, reportAllLots, lotGroup: reportAllLots ? lastGroup : group };
    });
  }, []);

  const selectReportBatch = useCallback((scopeKey: string, id: string) => {
    setSelection(previous => ({ ...previous, reportBatch: { scopeKey, id } }));
  }, []);

  const clearMissingLotGroup = useCallback((testId: string, group: IqcReportLotGroup) => {
    // Phản hồi về muộn không được xoá lựa chọn mới.
    setSelection(previous => previous.testId === testId && previous.lotGroup === group
      ? { ...previous, lotGroup: undefined } : previous);
  }, []);

  return { ...selection, setMachineId, selectTest, selectLotGroup, selectReportBatch, clearMissingLotGroup };
}

export function useQcSelection() {
  return useOutletContext<ReturnType<typeof useQcSelectionState>>();
}
