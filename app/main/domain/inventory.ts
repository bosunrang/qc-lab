import type { InventoryAdminDraft, InventoryData, InventoryLineDraft, InventoryRequest, InventoryVoucher, StockKind } from '../../shared/qc-api';

export const JOURNAL_PAGE_SIZE = 50;

export const stockKinds: Record<StockKind, string> = {
  in: 'Nhập kho', out: 'Xuất kho', dispose: 'Xuất huỷ', opening: 'Tồn đầu', count: 'Kiểm kê', reverse: 'Đảo phiếu', void: 'Huỷ phiếu',
};

// Danh mục nhập từ Excel và biểu mẫu thêm mặt hàng dùng chung dãy mã.
export function itemCodeGenerator(items: InventoryData['items']) {
  const used = new Set(items.map(i => i.code.toUpperCase()));
  let next = 0;
  return () => {
    let code;
    do { code = 'VT-' + String(++next).padStart(5, '0'); } while (used.has(code));
    return code;
  };
}

export function stockDay(now = new Date()) {
  return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

export function validDay(day: string) {
  return typeof day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(day) && Number.isFinite(Date.parse(day))
    && new Date(day).toISOString().slice(0, 10) === day;
}

export function daysLeft(expiry: string, day: string) {
  return expiry ? (Date.parse(expiry) - Date.parse(day)) / 86400000 : null;
}

/** Số dư có thể xuất tại ngày chốt. Hàng ngừng dùng và lô chưa đủ thông tin vẫn nằm trên sổ. */
export function availableStock(lot: { end: number; expiry: string; item: { active: number; track_expiry: number } }, day: string) {
  return lot.item.active && (lot.expiry ? lot.expiry >= day : !lot.item.track_expiry) ? lot.end : 0;
}

export class InventoryError extends Error {
  constructor(message: string, readonly field?: string) {
    super(message);
  }
}

export function checkStock(condition: unknown, message: string, field?: string): asserts condition {
  if (!condition) throw new InventoryError(message, field);
}

export function stockText(value: string, label: string, required = false, max = 250, field?: string) {
  checkStock(typeof value === 'string' && !value.includes('\0') && value.trim().length <= max, `${label} không hợp lệ hoặc dài quá ${max} ký tự.`, field);
  checkStock(!required || value.trim(), `Cần nhập ${label.charAt(0).toLowerCase() + label.slice(1)}.`, field);
  return value.trim();
}

// Tránh cộng dồn sai số số thực khi chia qua nhiều lô. Đơn vị lưu là 1/1000.
export function stockAmount(text: string, decimals: number, allowZero = false) {
  const parts = stockText(text, 'Số lượng', true, 250, 'quantity').replace(',', '.').split('.');
  checkStock(/^\d{1,9}$/.test(parts[0]) && parts.length <= 2 && (parts.length === 1 ||
    (/^\d+$/.test(parts[1]) && parts[1].length <= decimals)), decimals ? `Số lượng tối đa ${decimals} chữ số thập phân.` : 'Số lượng phải là số nguyên.', 'quantity');
  const amount = Number(parts[0]) * 1000 + Number((parts[1] || '').padEnd(3, '0'));
  checkStock(amount > 0 || allowZero, 'Số lượng phải lớn hơn 0.', 'quantity');
  return amount;
}

export function checkRequest(r: InventoryRequest) {
  checkStock(r && typeof r.requestId === 'string' && /^[\w-]{8,100}$/.test(r.requestId)
    && Number.isSafeInteger(r.revision) && r.revision >= 0, 'Thiếu mã lệnh hoặc phiên bản kho.');
}

function validateLine(line: InventoryLineDraft, allowZero = false) {
  checkStock(line && typeof line === 'object', 'Thiếu dòng phiếu.');
  stockText(line.itemId, 'Mặt hàng', true, 250, 'itemId');
  stockText(line.lot, 'Số lô', false, 250, 'lot');
  checkStock(line.expiry === '' || validDay(line.expiry), 'Hạn dùng không hợp lệ.', 'expiry');
  stockAmount(line.quantity, 3, allowZero);
}

export function validateDraft(d: InventoryAdminDraft, today: string) {
  checkStock(d && typeof d === 'object', 'Thiếu dữ liệu kho.');
  switch (d.kind) {
    case 'countDraft': {
      stockText(d.id, 'Mã phiếu kiểm kê');
      checkStock(validDay(d.day) && d.day <= today, 'Ngày kiểm kê không hợp lệ hoặc ở tương lai.', 'day');
      checkStock(Array.isArray(d.rows) && d.rows.length > 0, 'Chọn ít nhất một lô để kiểm kê.');
      const seen = new Set<string>();
      for (const row of d.rows) {
        const lot = stockText(row?.lotId, 'Mã lô', true);
        checkStock(!seen.has(lot), 'Lô bị lặp trong phiếu kiểm kê.');
        seen.add(lot);
        stockText(row.note, 'Giải trình', false, 500);
        if (stockText(row.quantity, 'Thực đếm')) stockAmount(row.quantity, 3, true);
      }
      break;
    }
    case 'closeCount':
      stockText(d.id, 'Mã phiếu kiểm kê', true);
      break;
    case 'deleteItem':
      stockText(d.id, 'ID mặt hàng', true);
      break;
    case 'item':
      stockText(d.id, 'ID');
      stockText(d.name, 'Tên mặt hàng', true, 250, 'name');
      stockText(d.unit, 'Đơn vị tính', true, 250, 'unit');
      stockText(d.category, 'Nhóm', true, 250, 'category');
      if (d.code !== undefined) stockText(d.code, 'Mã nội bộ');
      stockText(d.sourceCode, 'Mã hàng', false, 250, 'sourceCode');
      if (d.supplier !== undefined) stockText(d.supplier, 'Đơn vị cung cấp', false, 250, 'supplier');
      checkStock([0, 1, 2, 3].includes(d.decimals) && [d.active, d.trackLot, d.trackExpiry].every(v => typeof v === 'boolean')
        && (!d.trackExpiry || d.trackLot), 'Cần theo dõi lô khi quản lý hạn dùng.');
      break;
    case 'editMovement': case 'deleteMovement':
      stockText(d.voucherId, 'Phiếu', true);
      stockText(d.lineId, 'Dòng phiếu', true);
      if (d.kind === 'editMovement') {
        checkStock(validDay(d.day) && d.day <= today, 'Ngày phiếu không hợp lệ hoặc ở tương lai.', 'day');
        stockText(d.note, 'Ghi chú', false, 1000, 'note');
        validateLine(d.line);
      }
      break;
    case 'request': case 'reverse':
      stockText(d.voucherId, 'Phiếu', true);
      stockText(d.reason, 'Lý do', true, 1000, 'reason');
      break;
    case 'usage':
      stockText(d.id, 'ID');
      stockText(d.lineId, 'Dòng xuất', true);
      stockAmount(d.quantity, 3);
      stockText(d.operator, 'Người thực hiện', true, 250, 'operator');
      stockText(d.note, 'Ghi chú', false, 1000, 'note');
      stockText(d.evidence, 'Căn cứ kết quả QC', !!stockText(d.result, 'Kết quả QC', false, 250, 'result'), 1000, 'evidence');
      checkStock(validDay(d.opened) && d.opened <= today, 'Ngày mở không hợp lệ hoặc ở tương lai.', 'opened');
      checkStock(d.ended === '' || (validDay(d.ended) && d.ended >= d.opened && d.ended <= today),
        'Ngày kết thúc phải từ ngày mở đến hôm nay.', 'ended');
      break;
    case 'in': case 'out': case 'dispose': case 'opening': case 'count':
      checkStock(validDay(d.day) && d.day <= today, 'Ngày phiếu không hợp lệ hoặc ở tương lai.', 'day');
      stockText(d.number, 'Số phiếu');
      stockText(d.recipient, 'Nơi nhận');
      if (d.kind === 'dispose') stockText(d.note, 'Lý do huỷ', true, 1000, 'note');
      else stockText(d.note, 'Ghi chú hoặc lý do', d.kind === 'count' || d.kind === 'opening', 1000, 'note');
      checkStock(Array.isArray(d.lines) && d.lines.length && d.lines.length <= 200, 'Mỗi phiếu cần từ 1 đến 200 dòng.');
      d.lines.forEach((line, i) => {
        try { validateLine(line, d.kind === 'count'); }
        catch (error) {
          if (error instanceof InventoryError) throw new InventoryError(`Dòng ${i + 1} · ${error.message}`, error.field);
          throw error;
        }
      });
      break;
    default: throw new Error('Loại thao tác không hợp lệ.');
  }
}

export function stockTotals() {
  return { start: 0, incoming: 0, outgoing: 0, disposed: 0, adjustment: 0, end: 0 };
}

export function isStockAdjustment(kind: StockKind) {
  return kind === 'opening' || kind === 'count' || kind === 'reverse';
}

// Mỗi lô chỉ chịu mốc chốt còn hiệu lực gần nhất. Có thể huỷ lần lượt từ mốc mới về trước.
export function countLocks(data: InventoryData) {
  const cancelled = new Set(data.vouchers.map(v => v.reverse_of));
  const counts = new Map(data.vouchers.filter(v => v.kind === 'count' && !cancelled.has(v.id)).map(v => [v.id,v]));
  const locks = new Map<string, InventoryVoucher>();
  if (!counts.size) return locks;
  for (const line of data.lines) {
    const v = counts.get(line.voucher_id);
    if (!v) continue;
    const last = locks.get(line.lot_id);
    if (!last || last.day < v.day || (last.day === v.day && last.seq < v.seq)) locks.set(line.lot_id,v);
  }
  return locks;
}

export function checkCountLock(locks: ReturnType<typeof countLocks>, lotId: string, day: string) {
  const last = locks.get(lotId);
  if (last) checkStock(day > last.day, 'Lô đã chốt kiểm kê ngày ' + last.day.split('-').reverse().join('/') +
    ' theo phiếu ' + last.number + '. Hãy chọn ngày sau mốc chốt hoặc kiểm tra lại phiếu kiểm kê.', 'day');
}

// Ô tồn hiển thị số cuối ngày đã ghi sổ. Để thử thay một dòng, bỏ biến động
// cũ và tìm số dư thấp nhất từ vị trí ghi mới đến hết sổ, kể cả trong ngày.
export function movementBalances(ledger: ReturnType<typeof stockLedger>, day: string, lineId?: string) {
  const balances = new Map(ledger.lots.map(lot => [lot.id, { onHand:0, before:0, running:0, minimum:0, shortBefore:false }]));
  let after = false;
  for (const { voucher, line } of ledger.movements) {
    const balance = balances.get(line.lot_id)!;
    if (voucher.day <= day) balance.onHand += line.delta;
    // Sửa cùng ngày giữ thứ tự gốc. Ghi mới hoặc chuyển ngày đứng cuối ngày được chọn.
    if (voucher.day > day || (voucher.day === day && line.id === lineId)) after = true;
    if (line.id === lineId) continue;
    balance.running += line.delta;
    if (after) balance.minimum = Math.min(balance.minimum, balance.running);
    else {
      // Khi dời ngày nhập, một lần bổ sung hàng sau đó có thể che mất lần âm tồn trước ngày mới.
      if (balance.running < 0) balance.shortBefore = true;
      balance.minimum = balance.before = balance.running;
    }
  }
  return balances;
}

// SQLite trả phiếu theo thứ tự ghi sổ, kể cả khi đọc riêng một trang nhật ký.
export function indexVouchers(rows: InventoryVoucher[]) {
  const vouchers = new Map<string,InventoryVoucher>();
  const order = new Map<string,number>();
  const origins = new Map<string,InventoryVoucher>();
  for (const v of rows) {
    const old = v.replaces_id && vouchers.get(v.replaces_id);
    vouchers.set(v.id,v);
    // Giữ người tạo qua mọi lần sửa, nhưng chỉ giữ vị trí gốc khi cùng ngày.
    if (old) origins.set(v.id,origins.get(old.id) ?? old);
    order.set(v.id,old && old.day === v.day ? order.get(old.id) ?? old.seq : v.seq);
  }
  return { vouchers, origins, order };
}

// Phiếu huỷ triệt tiêu phiếu gốc từ ngày nghiệp vụ. Phiếu đảo có hiệu lực vào ngày đảo.
export function stockLedger(data: InventoryData, from: string, to: string) {
  checkStock(!data.journal, 'Cần đọc đủ lịch sử trước khi tính tồn kho.');
  const items = new Map(data.items.map(i => [i.id, i]));
  const { vouchers, origins, order } = indexVouchers(data.vouchers);
  const voided = new Set(data.vouchers.filter(v => v.kind === 'void').map(v => v.reverse_of));
  const lots = new Map(data.lots.map(l => [l.id, { ...l, ...stockTotals(), item: items.get(l.item_id)!, seen: false }]));
  const entries = data.lines.map(line => ({ line, voucher: vouchers.get(line.voucher_id)!, lot: lots.get(line.lot_id)! }))
    .filter(e => e.voucher.day <= to && e.voucher.kind !== 'void')
    .sort((a, b) => a.voucher.day < b.voucher.day ? -1 : a.voucher.day > b.voucher.day ? 1
      : order.get(a.voucher.id)! - order.get(b.voucher.id)! || a.line.position - b.line.position);
  const movements = [];
  const archived = [];
  for (const e of entries) {
    const { line, voucher, lot } = e;
    if (voided.has(voucher.id)) {
      if (voucher.day >= from) archived.push(e);
      continue;
    }
    lot.seen = true;
    lot.end += line.delta;
    if (!Number.isSafeInteger(lot.end) || lot.end < 0) {
      throw new InventoryError(`${voucher.number} · dòng ${line.position} · ${line.item_name} · lô ${lot.lot || '—'} không đủ tồn ngày ${voucher.day}.`);
    }
    if (voucher.day < from) lot.start += line.delta;
    else {
      // Hàng huỷ tách khỏi xuất sử dụng và chênh lệch kiểm kê để báo cáo nêu rõ nguyên nhân giảm tồn.
      if (isStockAdjustment(voucher.kind)) lot.adjustment += line.delta;
      else if (voucher.kind === 'dispose') lot.disposed -= line.delta;
      else if (line.delta >= 0) lot.incoming += line.delta;
      else lot.outgoing -= line.delta;
      movements.push(e);
    }
  }
  return { lots: [...lots.values()].filter(l => l.seen).sort((a, b) => (a.expiry || 'z').localeCompare(b.expiry || 'z')
    || a.item.name.localeCompare(b.item.name, 'vi') || a.lot.localeCompare(b.lot)), movements, archived, origins };
}
