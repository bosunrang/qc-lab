import type { CountDraft, InventoryCount, InventoryCountRow, InventoryData, InventoryLine, InventoryLineDraft, InventoryVoucher } from '../../shared/qc-api';
import { checkCountLock, checkStock, countLocks, stockAmount, stockLedger } from '../domain/inventory';
import { uid } from '../domain/text-utils';
import type { Db } from './sqlite-like';

type Ledger = Omit<InventoryData,'counts'>;

function directRows(data: Ledger, voucher: InventoryVoucher, lines: InventoryLine[], input: InventoryLineDraft[]) {
  const lots = new Map(data.lots.map(l => [l.id,l]));
  const items = new Map(data.items.map(i => [i.id,i]));
  return lines.map(l => {
    const lot = lots.get(l.lot_id)!;
    const item = items.get(lot.item_id)!;
    const actual = stockAmount(input[l.position-1].quantity,item.decimals,true);
    return {lot_id:lot.id,item_name:l.item_name,lot:lot.lot,expiry:l.expiry_snapshot ?? lot.expiry,unit:item.unit,
      book:actual-l.delta,actual,note:voucher.note};
  });
}

export function recordDirectCount(db: Db, data: Ledger, v: InventoryVoucher, lines: InventoryLine[], input: InventoryLineDraft[]) {
  const rows = directRows(data,v,lines,input);
  db.prepare(`INSERT INTO inventory_counts(id,day,created_by,created_at,updated_by,updated_at,lines_json,voucher_id)
    VALUES(?,?,?,?,?,?,?,?)`).run(v.id,v.day,v.actor,v.created_at,v.actor,v.created_at,JSON.stringify(rows),v.id);
}

export function readCounts(db: Db, data: Ledger): InventoryCount[] {
  const rows = db.prepare('SELECT id,day,created_by,created_at,updated_by,updated_at,voucher_id,row_version,lines_json,cancelled_by,cancelled_at,cancel_reason FROM inventory_counts ORDER BY updated_at DESC').all();
  const counts: InventoryCount[] = rows.map(({lines_json,...record}) => ({...record,rows:JSON.parse(lines_json)} as InventoryCount));
  // Phiếu cũ ghi số đếm trong lệnh gốc. Không suy ngược từ số dư hiện tại vì lịch sử có thể đã thay đổi.
  const linked = new Set(counts.map(c => c.voucher_id));
  const legacy = data.vouchers.filter(v => v.kind === 'count' && !linked.has(v.id));
  if (!legacy.length) return counts;
  const command = db.prepare('SELECT content FROM inventory_commands WHERE result=?');
  for (const v of legacy) {
    const saved = command.get(JSON.stringify(v.id));
    const draft = saved && JSON.parse(saved.content);
    if (draft?.kind !== 'count') continue;
    const lines = directRows(data,v,data.lines.filter(l => l.voucher_id === v.id),draft.lines);
    counts.push({id:v.id,day:v.day,voucher_id:v.id,created_at:v.created_at,created_by:v.actor,
      updated_at:v.created_at,updated_by:v.actor,cancelled_by:'',cancelled_at:'',cancel_reason:'',row_version:1,rows:lines});
  }
  return counts;
}

export function saveCountDraft(db: Db, data: InventoryData, draft: CountDraft, actor: string) {
  const old = data.counts.find(c => c.id === draft.id);
  checkStock(!draft.id || (old && !old.voucher_id && !old.cancelled_at), 'Chỉ có thể sửa phiếu kiểm kê đang lưu nháp.');
  checkStock(!old || old.day === draft.day, 'Không được đổi ngày của phiếu đã lưu nháp. Hãy lập phiếu mới.');
  const lots = new Map(stockLedger(data,'',draft.day).lots.map(l => [l.id,l]));
  const locks = countLocks(data);
  const rows: InventoryCountRow[] = draft.rows.map(r => {
    const lot = lots.get(r.lotId);
    checkStock(lot,'Lô không có trong sổ tại ngày kiểm kê. Hãy chọn lại lô.');
    checkCountLock(locks,lot.id,draft.day);
    return {lot_id:lot.id, item_name:lot.item.name, unit:lot.item.unit, lot:lot.lot, expiry:lot.expiry,
      book:lot.end, actual:r.quantity.trim() ? stockAmount(r.quantity,lot.item.decimals,true) : null, note:r.note.trim()};
  });
  const now = new Date().toISOString();
  const id = old?.id ?? uid();
  if (old) {
    db.prepare(`UPDATE inventory_counts SET updated_by=?,updated_at=?,lines_json=?,row_version=row_version+1 WHERE id=?`)
      .run(actor,now,JSON.stringify(rows),id);
  } else {
    db.prepare(`INSERT INTO inventory_counts(id,day,created_by,created_at,updated_by,updated_at,lines_json)
      VALUES(?,?,?,?,?,?,?)`).run(id,draft.day,actor,now,actor,now,JSON.stringify(rows));
  }
  return id;
}

