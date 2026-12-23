import type { InventoryLine } from '../../../shared/qc-api';

export const newLotLabel = 'Lô mới';

// Giữ nguyên ghi chú cũ nếu người dùng đã tự đánh dấu lô mới.
export function movementNote(line: InventoryLine, note: string) {
  if (!line.is_first_out || /^lô mới(?:$|[ ·,:–-])/iu.test(note)) return note;
  return note ? newLotLabel + ' · ' + note : newLotLabel;
}
