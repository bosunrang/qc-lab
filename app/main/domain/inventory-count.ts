import type { InventoryCount, InventoryData } from '../../shared/qc-api';
import { checkCountLock, checkStock, countLocks, InventoryError, movementBalances, stockLedger, stockText, validDay } from './inventory';

// Giao diện và máy chủ cùng đối chiếu bản nháp với sổ tại ngày kiểm kê.
export function checkedCountLines(data: InventoryData, count: InventoryCount) {
  checkStock(!count.voucher_id && !count.cancelled_at && validDay(count.day) && count.day <= data.today && count.rows.length,
    'Phiếu kiểm kê không còn ở trạng thái có thể chốt.');
  const lots = new Map(stockLedger(data,'',count.day).lots.map(l => [l.id,l]));
  const locks = countLocks(data);
  const seen = new Set<string>();
  return count.rows.map((r,i) => {
    const lot = lots.get(r.lot_id);
    const label = `Dòng ${i+1} · ${r.item_name} · Lô ${r.lot || '—'} · `;
    checkStock(!seen.has(r.lot_id),label + 'Lô bị lặp trong phiếu kiểm kê.');
    seen.add(r.lot_id);
    checkCountLock(locks,r.lot_id,count.day);
    checkStock(lot && lot.end === r.book && lot.item.name === r.item_name && lot.item.unit === r.unit &&
      lot.lot === r.lot && lot.expiry === r.expiry,label + 'Sổ kho đã thay đổi. Hãy đối chiếu và lưu nháp lại.');
    checkStock(r.actual !== null,label + 'Chưa nhập số thực đếm.');
    checkStock(Number.isSafeInteger(r.actual) && r.actual >= 0 && r.actual < 1e12 &&
      r.actual % (10 ** (3-lot.item.decimals)) === 0,label + 'Số thực đếm không hợp lệ.');
    const delta = r.actual - r.book;
    const note = stockText(r.note,'Giải trình',false,500);
    checkStock(!delta || note,label + 'Cần giải trình chênh lệch.');
    return {position:i+1,lot_id:r.lot_id,item_name:r.item_name,delta};
  });
}

export function checkUndoCount(locks: ReturnType<typeof countLocks>, lotId: string, voucherId: string) {
  checkStock(locks.get(lotId)?.id === voucherId,'Cần huỷ chốt kiểm kê mới hơn của lô này trước.');
}

/** Chốt sẽ khoá nháp cũ. Nếu có chênh lệch, các nháp sau cùng lô
 * cũng phải cập nhật lại số dư sổ trước khi chốt. */
export function affectedCountDrafts(data: InventoryData, count: InventoryCount) {
  const lots = new Map(count.rows.map(r => [r.lot_id, r.actual !== r.book]));
  return data.counts.filter(c => c.id !== count.id && !c.voucher_id && !c.cancelled_at &&
    c.rows.some(r => lots.has(r.lot_id) && (c.day <= count.day || lots.get(r.lot_id))));
}

// Báo trước khi xác nhận. Máy chủ vẫn tính lại toàn bộ sổ trong giao dịch ghi.
export function countIssue(data: InventoryData, count: InventoryCount) {
  try {
    const voucherId = count.voucher_id;
    const lines = voucherId ? data.lines.filter(l => l.voucher_id === voucherId) : checkedCountLines(data,count);
    if (voucherId) {
      const locks = countLocks(data);
      for (const line of lines) checkUndoCount(locks,line.lot_id,voucherId);
    }
    const decreases = lines.filter(l => voucherId ? l.delta > 0 : l.delta < 0);
    if (decreases.length) {
      const balances = movementBalances(stockLedger(data,'',data.today),count.day);
      for (const line of decreases) {
        const balance = balances.get(line.lot_id);
        checkStock(balance && balance.minimum >= Math.abs(line.delta),
          line.item_name + ' không đủ tồn cho giao dịch sau ngày kiểm kê. Hãy kiểm tra thẻ kho.');
      }
    }
    return '';
  } catch (error) {
    if (error instanceof InventoryError) return error.message;
    throw error;
  }
}
