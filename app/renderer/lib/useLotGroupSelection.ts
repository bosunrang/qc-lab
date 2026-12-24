import { useEffect } from 'react';
import type { IqcReportLotGroup } from '../../shared/qc-api';
import { useQcSelection } from './useQcSelection';

// Các xét nghiệm có thể dùng số mức khác nhau trong cùng nhóm. Phân biệt
// lô đang chạy, song song và lịch sử ngay cả khi chúng cùng mã nhóm.
export function matchLotGroup(options: IqcReportLotGroup[], wanted: IqcReportLotGroup) {
  return options.find(option => option.id === wanted.id)
    ?? (wanted.group && options.find(option => option.kind === wanted.kind && option.group?.id === wanted.group?.id));
}

export function useLotGroupSelection(machineId: string, testId: string, options?: IqcReportLotGroup[]) {
  const shared = useQcSelection();
  const sameMachine = machineId === shared.machineId;
  const wanted = testId && sameMachine ? shared.lotGroup : undefined;
  const matched = wanted && options && matchLotGroup(options, wanted);
  const { clearMissingLotGroup } = shared;
  // Chỉ bỏ lựa chọn sau khi đọc thành công danh sách của xét nghiệm mới.
  useEffect(() => {
    if (options && wanted && !matched) clearMissingLotGroup(testId, wanted);
  }, [options, wanted, matched, testId, clearMissingLotGroup]);

  function select(id: string) {
    const option = options?.find(item => item.id === id);
    if (testId && option) shared.selectLotGroup(machineId, testId, option);
  }
  const reportAllLots = sameMachine && shared.testId === testId && shared.reportAllLots;
  return {
    wanted, matched, reportAllLots, select,
    reportBatch: sameMachine && !testId ? shared.reportBatch : undefined,
    selectReportBatch: shared.selectReportBatch,
  };
}
