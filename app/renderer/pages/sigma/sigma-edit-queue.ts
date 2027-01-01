import type { SigmaPeriodView } from '../../../shared/qc-api';

/** `false` khi người dùng tự dừng; `'rejected'` khi lưu không thành và còn giữ số vừa nhập. */
export type SigmaEditResult = SigmaPeriodView | boolean | 'rejected';
type Commit = (period: SigmaPeriodView) => Promise<SigmaEditResult>;

/** Kết quả ghi dùng TEa lịch sử. Chỉ dùng biên nhận để đối chiếu phiên bản,
 * rồi lấy kết quả tính theo TEa vận hành từ danh sách đã tải lại. */
export function periodAfterEdit(selected: SigmaPeriodView, result: SigmaEditResult, periods: SigmaPeriodView[]) {
  if (!result || result === 'rejected') return;
  const receipt = result === true ? selected : result;
  if (receipt.id !== selected.id || receipt.testId !== selected.testId) return;
  return periods.find(p => p.id === selected.id && p.testId === selected.testId && p.revision === receipt.revision);
}

/** Mỗi cửa sổ có một hàng đợi riêng. Ô nhận tiêu điểm giữ cả phiên bản
 * đang thấy và biên nhận của lần lưu trước, dù lúc rời ô đã tải lại bảng.
 * Không lấy phiên bản mới nhất từ kho vì có thể đó là sửa đổi từ máy khác. */
export function createSigmaEditQueue() {
  const pending = new Map<string, Promise<{ period: SigmaPeriodView; revisions: Set<string>; result: SigmaEditResult }>>();
  return (snapshot: SigmaPeriodView) => {
    const previous = pending.get(snapshot.id);
    return async (commit: Commit) => {
      const saving = (async () => {
        const saved = await previous;
        const base = saved?.revisions.has(snapshot.revision) ? saved
          : { period: snapshot, revisions: new Set([snapshot.revision]) };
        const result = await commit(base.period);
        if (typeof result !== 'object') return { ...base, result };
        base.revisions.add(result.revision);
        return { period: result, revisions: base.revisions, result };
      })();
      pending.set(snapshot.id, saving);
      try {
        return (await saving).result;
      } finally {
        if (pending.get(snapshot.id) === saving) pending.delete(snapshot.id);
      }
    };
  };
}
