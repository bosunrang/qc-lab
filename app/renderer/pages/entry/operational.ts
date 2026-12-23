// Điều kiện "xét nghiệm sẵn sàng nhập" và nhóm lô hiển thị trên cây — dùng
// chung cho cây điều hướng, trạng thái rỗng và việc tự chọn xét nghiệm đầu
// tiên của trang Nhập QC. Đây là lớp hiển thị; cổng thật nằm ở main process
// qua hai hàm `canEnterQcForLevel` và `listOperationalLevels`.
import type { LotGroup, QcLot, QcPanel, Test, TestSummary } from '../../../shared/qc-api';

export interface OperationalCatalog {
  orderedSummaries: (summaries: TestSummary[]) => TestSummary[];
  machineKeyOf: (summary: TestSummary) => string;
  lotGroupOf: (summary: TestSummary) => { key: string; name: string };
}

export function createOperationalCatalog(tests: Test[], panels: QcPanel[], lots: QcLot[], lotGroups: LotGroup[]): OperationalCatalog {
  const testsById = new Map(tests.map((test) => [test.id, test]));
  // Duyệt theo thứ tự Panel QC trong Cấu hình chung. Xét nghiệm thuộc nhiều
  // panel chỉ nhận vị trí ở lần xuất hiện đầu tiên trong các panel đang dùng.
  const positions = new Map<string, number>();
  for (const panel of panels) {
    if (panel.active === 0) continue;
    for (const id of panel.testIds) {
      if (!positions.has(id)) positions.set(id, positions.size);
    }
  }
  const machineKeyOf = (summary: TestSummary) => testsById.get(summary.testId)?.instrument_id || summary.instrumentName;

  /** Nhóm lô có đang hoạt động không: `active!==false && status!=='stopped' &&
   * status!=='planned'`. Nhóm
   * đã dừng/dự kiến, và nhóm "Đã lưu trữ" (`active=0`, do CHẤP NHẬN chuyển
   * tiếp lô tạo ra) đều KHÔNG được tính — lô của các nhóm đó không còn xuất
   * hiện trong cây điều hướng Nhập QC, dù cột `qc_lots.group_id` cũ trong DB
   * vẫn còn trỏ tới chúng. */
  const isOperationalGroup = (group: LotGroup | undefined): boolean =>
    !!group && group.active !== 0 && group.status !== 'stopped' && group.status !== 'planned';

  /** Nhóm lô đang hoạt động mà một lô thuộc về: lô
   * thuộc nhóm đã dừng/dự kiến/lưu trữ trả về `null`, coi như KHÔNG có nhóm,
   * không phải "để tên số lô" như trước — số lô trần chỉ tự sinh khi CHÍNH
   * nhóm đó chưa được đặt tên, không phải khi nhóm không operational. */
  const operationalGroupOfLot = (lotId: string | null | undefined) => {
    if (!lotId) return null;
    const lot = lots.find((l) => l.id === lotId);
    if (!lot?.group_id) return null;
    const group = lotGroups.find((g) => g.id === lot.group_id);
    return isOperationalGroup(group) ? group! : null;
  };

  /** Lấy nhóm lô đang hoạt động của mức QC đầu tiên có gán. */
  const lotGroupOf = (summary: TestSummary): { key: string; name: string } => {
    for (const level of summary.levels) {
      const group = operationalGroupOfLot(level.qcLotId);
      if (group) {
        const nos = group.lotIds.map((id) => lots.find((l) => l.id === id)?.lot_no).filter(Boolean);
        // Một nhóm lô có thể xuất hiện dưới nhiều máy, mỗi nhánh mở độc lập.
        return { key: JSON.stringify([machineKeyOf(summary), group.id]), name: group.name || `Nhóm lô ${nos.join('/')}` };
      }
    }
    return { key: 'none', name: 'Chưa gán nhóm lô' };
  };

  function orderedSummaries(summaries: TestSummary[]) {
    // Giữ thứ tự các nhánh máy và nhóm lô. Chỉ sắp các lá trong cùng nhánh,
    // không thay đổi danh sách chung của Westgard và các màn hình khác.
    const branches = new Map<string, TestSummary[]>();
    for (const summary of summaries) {
      const test = testsById.get(summary.testId);
      if (!test || test.active === 0 || !positions.has(test.id)) continue;
      const group = lotGroupOf(summary);
      if (group.key === 'none') continue;
      const branch = branches.get(group.key) ?? [];
      branch.push(summary);
      branches.set(group.key, branch);
    }
    return Array.from(branches.values()).flatMap(branch =>
      branch.sort((a, b) => positions.get(a.testId)! - positions.get(b.testId)!));
  }

  return { orderedSummaries, machineKeyOf, lotGroupOf };
}
