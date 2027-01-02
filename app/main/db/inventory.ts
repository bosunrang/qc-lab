import type { InventoryAdminDraft, InventoryData, InventoryDraft, InventoryItem, InventoryLine, InventoryLineDraft, InventoryLot, InventoryUsage, InventoryVoucher } from '../../shared/qc-api';
import { catalogNames, checkCountLock, checkStock, countLocks, exactItemName, expiryDependencies, InventoryError, itemCodeGenerator, itemNameKey, stockAmount, stockDay, stockLedger } from '../domain/inventory';
import { checkedCountLines, checkUndoCount } from '../domain/inventory-count';
import { readCounts, recordDirectCount, saveCountDraft } from './inventory-counts';
import { lotKey } from '../domain/lot-code';
import { uid } from '../domain/text-utils';
import type { Db } from './sqlite-like';

export function inventoryRevision(db: Db): number {
  return db.prepare('SELECT COALESCE(MAX(seq),0) AS revision FROM inventory_commands').get().revision;
}

export const voucherColumns = `id,seq,number,day,kind,recipient,note,actor,created_at,reverse_of,replaces_id,correction,correction_result,
  row_version,source_id,source_row,batch_id,source_name`;

export function readCatalogItems(db: Db): Pick<InventoryData,'revision' | 'items' | 'aliases'> {
  return {
    revision: inventoryRevision(db),
    items: db.prepare('SELECT * FROM inventory_items ORDER BY name').all(),
    aliases: db.prepare('SELECT name,item_id FROM inventory_aliases').all(),
  };
}

export function readStockCatalog(db: Db) {
  return {
    ...readCatalogItems(db),
    today: stockDay(),
    lots: db.prepare('SELECT * FROM inventory_lots').all(),
  };
}

export function readInventory(db: Db): InventoryData {
  const data = {
    ...readStockCatalog(db),
    vouchers: db.prepare(`SELECT ${voucherColumns} FROM inventory_vouchers ORDER BY seq`).all(),
    lines: db.prepare('SELECT * FROM inventory_lines ORDER BY voucher_id,position').all(),
    usages: db.prepare('SELECT * FROM inventory_usages ORDER BY opened DESC,id').all(),
  };
  return { ...data, counts: readCounts(db,data) };
}

export function insertItem(db: Db, i: InventoryItem) {
  db.prepare(`INSERT INTO inventory_items(id,code,name,source_code,category,unit,supplier,track_lot,track_expiry,decimals,active)
    VALUES(?,?,?,?,?,?,?,?,?,?,?)`).run(i.id, i.code, i.name, i.source_code, i.category, i.unit, i.supplier, i.track_lot, i.track_expiry, i.decimals, i.active);
}

function insertAlias(db: Db, itemId: string, name: string) {
  db.prepare('INSERT INTO inventory_aliases(id,item_id,name) VALUES(?,?,?)').run(uid(), itemId, name);
}

function insertLot(db: Db, lot: InventoryLot) {
  db.prepare('INSERT INTO inventory_lots(id,item_id,lot,expiry) VALUES(?,?,?,?)').run(lot.id, lot.item_id, lot.lot, lot.expiry);
}

function insertVoucher(db: Db, v: InventoryVoucher, lines: InventoryLine[]) {
  db.prepare(`INSERT INTO inventory_vouchers(id,seq,number,day,kind,recipient,note,actor,created_at,reverse_of,replaces_id)
    VALUES(?,?,?,?,?,?,?,?,?,?,?)`).run(v.id, v.seq, v.number, v.day, v.kind, v.recipient, v.note, v.actor,
    v.created_at, v.reverse_of, v.replaces_id);
  const add = db.prepare('INSERT INTO inventory_lines(id,voucher_id,position,lot_id,item_name,delta,expiry_snapshot) VALUES(?,?,?,?,?,?,?)');
  for (const l of lines) add.run(l.id, l.voucher_id, l.position, l.lot_id, l.item_name, l.delta, l.expiry_snapshot ?? null);
}

function saveItem(db: Db, data: InventoryData, d: Extract<InventoryDraft, { kind: 'item' }>) {
  const old = data.items.find(i => i.id === d.id);
  checkStock(!d.id || old, 'Mặt hàng không tồn tại.');
  const code = old?.code || d.code?.trim() || itemCodeGenerator(data.items)();
  const name = exactItemName(d.name);
  const i: InventoryItem = { id: old?.id || uid(), code, name: old && exactItemName(old.name) === name ? old.name : name, source_code: d.sourceCode.trim(),
    category: d.category.trim(), unit: d.unit.trim().normalize('NFC'), supplier: d.supplier?.trim() ?? old?.supplier ?? '',
    track_lot: +d.trackLot, track_expiry: +d.trackExpiry,
    decimals: d.decimals, active: +d.active, row_version: 1 };
  checkStock(!data.items.some(a => a.id !== i.id && a.code.toUpperCase() === i.code.toUpperCase()), 'Mã nội bộ đã có trong danh mục.');
  const names = catalogNames(data);
  // Hai mặt hàng đã trùng tên từ trước vẫn sửa được mục khác và cách viết của mình.
  const renamed = !old || itemNameKey(old.name) !== itemNameKey(name);
  const conflicts = (names.get(itemNameKey(name)) ?? []).filter(a => a.id !== i.id
    && (renamed || (i.name !== old.name && exactItemName(a.name) === name)));
  checkStock(!conflicts.length, 'Tên mặt hàng đã có trong danh mục. Kiểm tra mã ' + conflicts.map(a => a.code).join(', ') + '.', 'name');
  if (!old) insertItem(db, i);
  else {
    if (data.lots.some(l => l.item_id === i.id)) {
      checkStock(i.unit === old.unit.normalize('NFC') && i.track_lot === old.track_lot && i.track_expiry === old.track_expiry && i.decimals === old.decimals,
        'Đã phát sinh phiếu, cần giữ đơn vị, độ chính xác và cách theo dõi lô, hạn.');
    }
    const previous = itemNameKey(old.name);
    if (renamed && !data.aliases.some(a => itemNameKey(a.name) === previous)
      && names.get(previous)?.length === 1) insertAlias(db, i.id, exactItemName(old.name));
    db.prepare(`UPDATE inventory_items SET code=?,name=?,source_code=?,category=?,unit=?,supplier=?,track_lot=?,track_expiry=?,
      decimals=?,active=?,row_version=row_version+1 WHERE id=?`).run(i.code,i.name,i.source_code,i.category,i.unit,i.supplier,i.track_lot,i.track_expiry,i.decimals,i.active,i.id);
  }
  return i.id;
}

function saveUsage(db: Db, data: InventoryData, d: Extract<InventoryDraft, { kind: 'usage' }>) {
  const line = data.lines.find(l => l.id === d.lineId);
  const v = data.vouchers.find(a => a.id === line?.voucher_id);
  checkStock(line && v?.kind === 'out' && !data.vouchers.some(a => a.reverse_of === v.id), 'Chọn dòng xuất chưa đảo.');
  checkStock(!d.id || data.usages.some(u => u.id === d.id && u.line_id === line.id), 'Không tìm thấy bản ghi sử dụng.');
  const lot = data.lots.find(l => l.id === line.lot_id)!;
  const item = data.items.find(i => i.id === lot.item_id)!;
  const amount = stockAmount(d.quantity, item.decimals);
  const used = data.usages.filter(u => u.line_id === line.id && u.id !== d.id).reduce((s, u) => s + u.amount, 0);
  checkStock(amount + used <= -line.delta, 'Tổng số lượng mở vượt số lượng đã xuất.', 'quantity');
  checkStock(d.opened >= v.day && (!lot.expiry || d.opened <= lot.expiry), 'Ngày mở phải từ ngày xuất đến hạn dùng.', 'opened');
  const u: InventoryUsage = { id: d.id || uid(), line_id: line.id, amount, opened: d.opened, ended: d.ended, operator: d.operator.trim(),
    result: d.result.trim(), evidence: d.evidence.trim(), note: d.note.trim(), row_version: 1 };
  db.prepare(`INSERT INTO inventory_usages(id,line_id,amount,opened,ended,operator,result,evidence,note)
    VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET amount=excluded.amount,opened=excluded.opened,ended=excluded.ended,
    operator=excluded.operator,result=excluded.result,evidence=excluded.evidence,note=excluded.note,row_version=row_version+1`)
    .run(u.id,u.line_id,u.amount,u.opened,u.ended,u.operator,u.result,u.evidence,u.note);
  return u.id;
}

function newVoucher(seq: number, actor: string, day: string, kind: InventoryVoucher['kind']): InventoryVoucher {
  const prefix = { in: 'NK', out: 'XK', dispose: 'XH', opening: 'TD', count: 'KK', reverse: 'DP', void: 'HP' }[kind];
  return { id: uid(), seq, actor, day, kind, number: `${prefix}-${String(seq).padStart(6, '0')}`, note: '', recipient: '',
    created_at: new Date().toISOString(), reverse_of: null, replaces_id:null, correction: '', correction_result: '', row_version: 1, source_id: null, source_row: 0, source_name: '', batch_id: '' };
}

/** Không thay hạn các lô có chứng từ khác còn hiệu lực. Chụp lại hạn trước
 * khi sửa cả cho các dòng lịch sử tạo từ phiên bản chưa có ảnh chụp. */
function correctExpiry(db: Db, data: InventoryData, line: InventoryLineDraft, note: string, editedLineId?: string) {
  const lot = data.lots.find(l => l.item_id === line.itemId && l.lot === line.lot.trim());
  if (!lot || lot.expiry === line.expiry) return false;
  const dependencies = expiryDependencies(data, lot.id, editedLineId);
  checkStock(!dependencies.length, 'Không thể đổi hạn lô ' + lot.lot + ' đang có hạn ' + lot.expiry + '. Cần đối chiếu ' + dependencies.join(', ') + '.', 'expiry');
  checkStock((line.expiryReason || note).trim(), 'Hãy nhập lý do sửa hạn dùng.', 'expiry');
  db.prepare('UPDATE inventory_lines SET expiry_snapshot=? WHERE lot_id=? AND expiry_snapshot IS NULL').run(lot.expiry, lot.id);
  for (const old of data.lines) if (old.lot_id === lot.id) old.expiry_snapshot ??= lot.expiry;
  db.prepare('UPDATE inventory_lots SET expiry=? WHERE id=?').run(line.expiry, lot.id);
  lot.expiry = line.expiry;
  return true;
}

/** Sửa cách viết số lô trên phiếu nhập là sửa chính lô đó, không sinh lô thứ
 * hai. Nếu kho đã có sẵn lô mang đúng cách viết mới thì giữ riêng hai lô. */
function respellLot(db: Db, data: InventoryData, line: InventoryLineDraft, lotId: string) {
  const code = line.lot.trim();
  const lot = data.lots.find(l => l.id === lotId)!;
  if (lot.item_id !== line.itemId || lot.lot === code || lotKey(lot.lot) !== lotKey(code)
    || data.lots.some(l => l.item_id === lot.item_id && l.lot === code)) return false;
  db.prepare('UPDATE inventory_lots SET lot=? WHERE id=?').run(code, lot.id);
  lot.lot = code;
  return true;
}

function prepareLine(db: Db, data: Pick<InventoryData, 'items' | 'lots'>, v: InventoryVoucher, line: InventoryLineDraft, position: number): InventoryLine {
  const label = `Dòng ${position} · `;
  const item = data.items.find(i => i.id === line.itemId);
  // Hàng ngừng dùng vẫn được kiểm kê và huỷ để đưa số dư còn lại về đúng thực tế.
  checkStock(item && (item.active || v.kind === 'count' || v.kind === 'dispose'), label + 'Mặt hàng đã ngừng hoặc không tồn tại.', 'itemId');
  const code = line.lot.trim();
  checkStock(!!item.track_lot === !!code, label + 'Kiểm tra số lô theo danh mục.', 'lot');
  checkStock(!!item.track_expiry === !!line.expiry, label + 'Kiểm tra hạn dùng theo danh mục.', 'expiry');
  checkStock(v.kind !== 'in' || !line.expiry || line.expiry >= v.day, label + 'Hạn dùng phải từ ngày nhập trở đi.', 'expiry');
  let lot = data.lots.find(l => l.item_id === item.id && l.lot === code);
  if (!lot) {
    // Dữ liệu cũ có thể đã có cả hai cách viết, khi đó mỗi lô vẫn chọn đúng mã
    // của mình ở trên. Ở đây chỉ chặn việc sinh thêm lô thứ hai.
    const same = code && data.lots.find(l => l.item_id === item.id && lotKey(l.lot) === lotKey(code));
    checkStock(!same, label + `Lô này đã có trong kho với mã “${same && same.lot}”. Hãy dùng đúng mã đó.`, 'lot');
    checkStock(v.kind !== 'out' && v.kind !== 'dispose', label + 'Không có lô này trong kho.', 'lot');
    lot = { id: uid(), item_id: item.id, lot: code, expiry: line.expiry };
    insertLot(db, lot);
    data.lots.push(lot);
  }
  checkStock(lot.expiry === line.expiry, label + 'Hạn đang ghi trong kho là ' + lot.expiry, 'expiry');
  if (v.kind === 'out') checkStock(!lot.expiry || lot.expiry >= v.day, label + 'Lô đã hết hạn vào ngày xuất.', 'lot');
  let amount: number;
  try { amount = stockAmount(line.quantity, item.decimals, v.kind === 'count'); }
  catch (error) {
    if (error instanceof InventoryError) throw new InventoryError(label + error.message, error.field);
    throw error;
  }
  return { id:uid(), voucher_id:v.id, position, item_name:item.name, lot_id:lot.id, expiry_snapshot:lot.expiry, delta:v.kind === 'out' || v.kind === 'dispose' ? -amount : amount };
}

// Phiếu một dòng ghi cuối sổ không thể đổi số dư trước đó. Đọc riêng
// mặt hàng và lô liên quan. Phiếu nhập lùi trước giao dịch khác, phiếu nhiều
// dòng hoặc có số tự đặt vẫn đi qua phép kiểm tra đầy đủ bên dưới.
export function appendLastMovement(db: Db, d: InventoryAdminDraft, actor: string) {
  if ((d.kind !== 'in' && d.kind !== 'out') || d.lines.length !== 1 || d.number.trim()
    || db.prepare('SELECT 1 FROM inventory_vouchers WHERE day>? LIMIT 1').get(d.day)
    || db.prepare("SELECT 1 FROM inventory_vouchers WHERE kind='count' AND day=? LIMIT 1").get(d.day)) return null;

  const draft = d.lines[0];
  const seq = db.prepare('SELECT COALESCE(MAX(seq),0)+1 AS next FROM inventory_vouchers').get().next;
  const v = newVoucher(seq, actor, d.day, d.kind);
  v.note = d.note.trim();
  v.recipient = d.recipient.trim();
  const used = db.prepare('SELECT 1 FROM inventory_vouchers WHERE number=?');
  while (used.get(v.number)) v.number += '-X';

  const items = db.prepare('SELECT * FROM inventory_items WHERE id=?').all(draft.itemId);
  const lots: InventoryLot[] = db.prepare('SELECT * FROM inventory_lots WHERE item_id=?').all(draft.itemId);
  const known = lots.find(l => l.lot === draft.lot.trim());
  if (v.kind === 'in' && known && known.expiry !== draft.expiry) return null;
  const line = prepareLine(db, { items, lots }, v, draft, 1);
  // Phiếu huỷ và phiếu gốc triệt tiêu nhau. Phiếu đảo cũ vẫn có hiệu lực vào ngày đảo.
  const balance = db.prepare('SELECT COALESCE(SUM(delta),0) AS total FROM inventory_lines WHERE lot_id=?').get(line.lot_id).total;
  const after = balance + line.delta;
  checkStock(Number.isSafeInteger(after) && after >= 0,
    `${v.number} · dòng 1 · ${line.item_name} · lô ${draft.lot.trim() || '—'} không đủ tồn ngày ${v.day}.`);
  insertVoucher(db, v, [line]);
  return v;
}

function appendVoucher(db: Db, data: InventoryData, v: InventoryVoucher, lines: InventoryLine[], customNumber = false) {
  const numbers = new Set(data.vouchers.map(a => a.number.toUpperCase()));
  if (customNumber) checkStock(!numbers.has(v.number.toUpperCase()), 'Số phiếu đã có, hãy nhập số khác.');
  else while (numbers.has(v.number)) v.number += '-X';
  data.vouchers.push(v);
  data.lines.push(...lines);
  insertVoucher(db,v,lines);
}

// Huỷ và lập lại trong cùng giao dịch SQLite. Chỉ kiểm tồn khi đã đủ cả hai vế,
// tránh kết luận âm kho tạm thời khi sửa phiếu nhập đã xuất một phần.
function reviseMovement(db: Db, data: InventoryData, original: InventoryVoucher, actor: string,
  d: Extract<InventoryAdminDraft,{kind:'editMovement' | 'deleteMovement'}>) {
  checkStock(original.kind === 'in' || original.kind === 'out', 'Chỉ sửa hoặc xoá giao dịch nhập, xuất.');
  const lines = data.lines.filter(l => l.voucher_id === original.id);
  const target = lines.find(l => l.id === d.lineId);
  checkStock(target,'Dòng giao dịch không thuộc phiếu này.');
  const locks = countLocks(data);
  checkCountLock(locks,target.lot_id,original.day);
  checkStock(!lines.some(l => data.usages.some(u => u.line_id === l.id)), 'Phiếu xuất đã ghi sổ sử dụng, không thể sửa hoặc xoá.');
  const revising = d.kind === 'editMovement' && original.kind === 'in';
  const respelled = revising && respellLot(db, data, d.line, target.lot_id);
  const expiryChanged = revising && correctExpiry(db, data, d.line, d.note, target.id);
  const cancel = newVoucher(data.vouchers.length + 1,actor,data.today,'void');
  cancel.reverse_of = original.id;
  appendVoucher(db,data,cancel,lines.map(l => ({ ...l,id:uid(),voucher_id:cancel.id,delta:-l.delta })));

  const keep = lines.filter(l => d.kind === 'editMovement' || l.id !== target.id);
  let result = cancel.id;
  if (keep.length) {
    const next = newVoucher(data.vouchers.length + 1,actor,original.day,original.kind);
    next.replaces_id = original.id;
    next.note = original.note;
    next.recipient = original.recipient;
    if (d.kind === 'editMovement') {
      checkStock(lines.length === 1 || (d.day === original.day && d.note === original.note), 'Giữ nguyên ngày và ghi chú chung của phiếu nhiều dòng.');
      next.day = d.day;
      next.note = d.note.trim();
    }
    const revised = keep.map((l,i) => {
      if (l.id !== target.id || d.kind !== 'editMovement') return { ...l,id:uid(),voucher_id:next.id,position:i+1 };
      const changed = prepareLine(db,data,next,d.line,i+1);
      checkCountLock(locks,changed.lot_id,next.day);
      checkStock(respelled || expiryChanged || changed.lot_id !== l.lot_id || changed.delta !== l.delta || next.day !== original.day || next.note !== original.note,
        'Chưa có thay đổi nào để lưu.');
      return changed;
    });
    appendVoucher(db,data,next,revised);
    result = next.id;
  }
  stockLedger(data,'',data.today);
  return result;
}

function resolveCorrection(db: Db, original: InventoryVoucher, actor: string, decision: string) {
  const history = [original.correction_result, original.correction + ' → ' + actor + ' · ' + decision].filter(Boolean).join('\n');
  db.prepare("UPDATE inventory_vouchers SET correction='',correction_result=?,row_version=row_version+1 WHERE id=?")
    .run(history, original.id);
  original.correction_result = history;
  original.correction = '';
}

export function applyInventory(db: Db, data: InventoryData, d: Exclude<InventoryAdminDraft, {kind: 'exemptLegacyLot'}>, actor: string) {
  if (d.kind === 'countDraft') return saveCountDraft(db,data,d,actor);
  if (d.kind === 'cancelCountDraft') {
    const count = data.counts.find(c => c.id === d.id);
    checkStock(count && !count.voucher_id && !count.cancelled_at, 'Chỉ được huỷ phiếu kiểm kê đang lưu nháp.');
    db.prepare('UPDATE inventory_counts SET cancelled_by=?,cancelled_at=?,cancel_reason=?,row_version=row_version+1 WHERE id=?')
      .run(actor,new Date().toISOString(),d.reason.trim(),d.id);
    return d.id;
  }
  if (d.kind === 'closeCount') {
    const count = data.counts.find(c => c.id === d.id);
    checkStock(count, 'Không tìm thấy phiếu kiểm kê.');
    const lines = checkedCountLines(data,count);
    const v = newVoucher(data.vouchers.length + 1,actor,count.day,'count');
    v.note = 'Kiểm kê · ' + count.updated_by;
    appendVoucher(db,data,v,lines.map(line => ({...line,id:uid(),voucher_id:v.id})));
    stockLedger(data,'',data.today);
    db.prepare('UPDATE inventory_counts SET voucher_id=?,row_version=row_version+1 WHERE id=?').run(v.id,count.id);
    return v.id;
  }
  if (d.kind === 'item') return saveItem(db, data, d);
  if (d.kind === 'deleteItem') {
    checkStock(data.items.some(i => i.id === d.id), 'Mặt hàng không tồn tại.');
    // Mặt hàng không theo dõi số lô vẫn có dòng lô khi phát sinh phiếu, kể cả khi tồn đã về 0.
    checkStock(!data.lots.some(l => l.item_id === d.id), 'Mặt hàng đã phát sinh giao dịch. Có thể ngừng dùng để giữ lịch sử kho.');
    db.prepare('DELETE FROM inventory_aliases WHERE item_id=?').run(d.id);
    db.prepare('DELETE FROM inventory_items WHERE id=?').run(d.id);
    return d.id;
  }
  if (d.kind === 'usage') return saveUsage(db, data, d);
  const seq = data.vouchers.length + 1;
  let v: InventoryVoucher;
  let lines: InventoryLine[];
  if ('voucherId' in d) {
    const original = data.vouchers.find(a => a.id === d.voucherId);
    if (d.kind === 'resolveRequest') {
      checkStock(original?.correction, 'Phiếu không có đề nghị chờ xử lý.');
      resolveCorrection(db,original,actor,(d.outcome === 'rejected' ? 'Từ chối' : 'Chuyển sang phiếu bù') + ' · ' + d.reason.trim());
      return original.id;
    }
    checkStock(original && !original.reverse_of && !data.vouchers.some(a => a.reverse_of === original.id), 'Phiếu đã đảo hoặc không hợp lệ.');
    if (d.kind === 'editMovement' || d.kind === 'deleteMovement') {
      const result = reviseMovement(db,data,original,actor,d);
      if (original.correction) resolveCorrection(db,original,actor,'Chấp nhận · ' +
        (d.kind === 'editMovement' ? 'Sửa' : 'Xoá') + ' dòng · ' + data.vouchers.at(-1)!.number);
      return result;
    }
    if (d.kind === 'request') {
      checkStock(['in','out','opening','dispose'].includes(original.kind),'Phiếu này không hỗ trợ đề nghị sửa.');
      const locks = countLocks(data);
      const used = new Set(data.usages.map(u => u.line_id));
      for (const line of data.lines) if (line.voucher_id === original.id) {
        checkCountLock(locks,line.lot_id,original.day);
        checkStock(!used.has(line.id),'Phiếu xuất đã ghi sổ sử dụng, không thể đề nghị sửa.');
      }
      checkStock(!original.correction, 'Phiếu đang chờ xử lý.');
      db.prepare('UPDATE inventory_vouchers SET correction=?,row_version=row_version+1 WHERE id=?')
        .run(actor + ' · ' + d.reason.trim(), original.id);
      return original.id;
    }
    checkStock(d.kind === 'reverse','Loại thao tác không hợp lệ.');
    if (original.correction) resolveCorrection(db,original,actor,'Chấp nhận · Đảo hoặc huỷ phiếu · ' + d.reason.trim());
    // Huỷ chốt kiểm kê hoặc huỷ phiếu xuất huỷ bỏ biến động tại đúng ngày gốc.
    // Không để lại một lần nhập giả vào hôm nay.
    const cancelCount = original.kind === 'count';
    const cancel = cancelCount || original.kind === 'dispose';
    const locks = countLocks(data);
    v = newVoucher(seq, actor, data.today, cancel ? 'void' : 'reverse');
    v.reverse_of = original.id;
    v.note = d.reason.trim();
    lines = data.lines.filter(l => l.voucher_id === original.id).map(l => {
      if (cancelCount) checkUndoCount(locks,l.lot_id,original.id);
      else checkCountLock(locks,l.lot_id,cancel ? original.day : v.day);
      checkStock(!data.usages.some(u => u.line_id === l.id), 'Đã ghi sổ sử dụng, không thể đảo phiếu xuất.');
      return { ...l, id: uid(), voucher_id: v.id, delta: -l.delta };
    });
  } else {
    v = newVoucher(seq, actor, d.day, d.kind);
    v.note = d.note.trim();
    v.recipient = d.recipient.trim();
    v.number = d.number.trim() || v.number;
    const balances = d.kind === 'count' ? new Map(stockLedger(data, '', d.day).lots.map(l => [l.id, l.end])) : null;
    const counted = new Set<string>();
    const locks = countLocks(data);
    // Xét hết hạn đề nghị trước khi lập các dòng để hai dòng cùng lô
    // có hạn khác nhau vẫn bị từ chối và hoàn tác cả phiếu.
    if (d.kind === 'in') for (const line of d.lines) correctExpiry(db, data, line, d.note);
    lines = d.lines.map((line, index) => {
      const entry = prepareLine(db,data,v,line,index+1);
      checkCountLock(locks,entry.lot_id,v.day);
      if (d.kind === 'count' || d.kind === 'opening') {
        const label = `Dòng ${index + 1} · `;
        checkStock(!counted.has(entry.lot_id), label + 'Lô bị lặp.');
        counted.add(entry.lot_id);
        if (d.kind === 'opening') checkStock(!data.lines.some(l => l.lot_id === entry.lot_id), label + 'Lô đã phát sinh, hãy dùng kiểm kê.');
        else entry.delta -= balances?.get(entry.lot_id) || 0;
      }
      return entry;
    });
  }
  appendVoucher(db,data,v,lines,'number' in d && !!d.number.trim());
  if (d.kind === 'count') recordDirectCount(db,data,v,lines,d.lines);
  stockLedger(data, '', data.today);
  return v.id;
}
