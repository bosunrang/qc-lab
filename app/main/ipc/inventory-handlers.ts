import type { InventoryAdminDraft, InventoryData, InventoryImport, InventoryJournalQuery, InventoryLot, InventoryRequest, InventoryReview } from '../../shared/qc-api';
import { appendLastMovement, applyInventory, inventoryRevision, readInventory } from '../db/inventory';
import { readInventoryView } from '../db/inventory-journal';
import { prepareCatalogImport } from '../db/inventory-import';
import { readInstrumentEvent } from '../db/instrument-events';
import { isDateInLockedPeriod } from '../db/period-locks';
import type { Db } from '../db/sqlite-like';
import { checkRequest, checkStock, InventoryError, stockDay, validateDraft } from '../domain/inventory';
import { readCatalogWorkbook } from '../domain/inventory-workbook';
import { eventSummaryText } from '../domain/instrument-events';
import { viDate } from '../domain/local-date';
import { reagentLotIssue } from '../domain/reagent-validation';
import { cleanText } from '../domain/text-utils';
import { type Actor, type IpcResult, nowIso, requireAdmin } from './shared';
import { checkInventoryLot } from './reagent-lot-access';
import { moveOpenComparisons, reviewOf } from './reagent-handlers';
import { type WriteSteps, type WriteTx, writeCommand, writeCommandAsync } from './write-command';

function failure(error: unknown) {
  const code = error instanceof InventoryError && error.field ? 'inventory.' + error.field : 'inventory';
  return { ok: false as const, error: { code, message: error instanceof Error ? error.message : 'Không thể xử lý dữ liệu kho.' } };
}

// Chỉ xét phiếu xuất sử dụng còn hiệu lực, kể cả khi nhập bù vào ngày trước đó.
function hasActiveIssue(db: Db, lotId: string) {
  return !!db.prepare(`SELECT 1 FROM inventory_lines l JOIN inventory_vouchers v ON v.id=l.voucher_id
    WHERE l.lot_id=? AND v.kind='out'
      AND NOT EXISTS (SELECT 1 FROM inventory_vouchers r WHERE r.reverse_of=v.id) LIMIT 1`).get(lotId);
}

function setComparisonNotRequired(db: Db, tx: WriteTx, id: string, name: string, code: string, skip: boolean, reason = '') {
  db.prepare('UPDATE inventory_lots SET comparison_not_required=?,legacy_issue=0 WHERE id=?').run(skip ? 1 : 0, id);
  const action = skip ? 'Không yêu cầu so sánh' : 'Đặt lại yêu cầu so sánh';
  tx.audit('inventory.comparison', `${action} · ${name} · lô ${code}` + (reason ? ' · Rà soát lô cũ · ' + reason : ''), id);
}

function checkComparisonChoice(db: Db, actor: Actor, id: string, code: string) {
  const issue = checkInventoryLot(db, actor, id, code, true);
  if (issue) throw new InventoryError(issue, 'lot');
  const records = db.prepare('SELECT extra_json FROM reagent_tests WHERE inventory_lot_id=?').all(id);
  checkStock(records.every(row => reviewOf({ extra_json: row.extra_json })?.state === 'cancelled'),
    'Lô đã có hồ sơ so sánh. Hãy kiểm tra lại.', 'lot');
}

function exemptLegacyLot(db: Db, actor: Actor, tx: WriteTx, lotId: string, reason: string) {
  const lot = db.prepare(`SELECT l.lot,i.name FROM inventory_lots l JOIN inventory_items i ON i.id=l.item_id
    WHERE l.id=? AND l.legacy_issue=1 AND l.comparison_not_required=0`).get(lotId);
  checkStock(lot && hasActiveIssue(db, lotId), 'Chỉ áp dụng cho lô đã xuất trước nâng cấp và chưa được miễn.');
  checkComparisonChoice(db, actor, lotId, lot.lot);
  checkStock(!db.prepare("SELECT 1 FROM instrument_events WHERE inventory_lot_id=? AND voided=0 AND exemption_reason<>''").get(lotId),
    'Lô đã có sự kiện miễn so sánh. Hãy kiểm tra lại.');
  const balance = db.prepare('SELECT SUM(delta) AS amount FROM inventory_lines WHERE lot_id=?').get(lotId);
  checkStock(balance.amount > 0, 'Lô đã hết tồn.');
  setComparisonNotRequired(db, tx, lotId, lot.name, lot.lot, true, reason.trim());
  return lotId;
}

function recordComparisonChoice(db: Db, actor: Actor, tx: WriteTx, draft: InventoryAdminDraft) {
  if (draft.kind !== 'out') return;
  const recorded = new Set<string>();
  for (const line of draft.lines) {
    if (!line.comparisonNotRequired) continue;
    const code = line.lot.trim();
    const lot = db.prepare(`SELECT l.id,i.name FROM inventory_lots l JOIN inventory_items i ON i.id=l.item_id
      WHERE l.item_id=? AND l.lot=?`).get(line.itemId, code);
    checkStock(lot, 'Không có lô này trong kho.', 'lot');
    if (recorded.has(lot.id)) continue;
    checkComparisonChoice(db, actor, lot.id, code);
    checkStock(!hasActiveIssue(db, lot.id), 'Chỉ chọn yêu cầu so sánh ở lần xuất đầu tiên của lô.', 'lot');
    setComparisonNotRequired(db, tx, lot.id, lot.name, code, true);
    recorded.add(lot.id);
  }
}

// Sửa, xoá hoặc đảo phiếu chỉ đặt lại lựa chọn nếu lô đã hết lần xuất còn hiệu lực.
function resetUnusedLotChoices(db: Db, tx: WriteTx, voucherId: string) {
  const affected = db.prepare(`SELECT DISTINCT l.id,l.lot,i.name,l.comparison_not_required FROM inventory_lines line
    JOIN inventory_lots l ON l.id=line.lot_id JOIN inventory_items i ON i.id=l.item_id
    WHERE line.voucher_id=? AND (l.comparison_not_required=1 OR l.legacy_issue=1)`).all(voucherId);
  for (const lot of affected) {
    if (hasActiveIssue(db, lot.id)) continue;
    if (lot.comparison_not_required) setComparisonNotRequired(db, tx, lot.id, lot.name, lot.lot, false);
    else db.prepare('UPDATE inventory_lots SET legacy_issue=0 WHERE id=?').run(lot.id);
  }
}

/** Lô còn phiếu có hiệu lực, không tính phiếu đã huỷ, đã đảo và phiếu đối ứng của chúng. */
function hasActiveEntry(db: Db, lotId: string) {
  return !!db.prepare(`SELECT 1 FROM inventory_lines l JOIN inventory_vouchers v ON v.id=l.voucher_id
    WHERE l.lot_id=? AND v.reverse_of IS NULL
      AND NOT EXISTS (SELECT 1 FROM inventory_vouchers r WHERE r.reverse_of=v.id) LIMIT 1`).get(lotId);
}

/** Sửa cách viết của số lô. Sự kiện đã huỷ hoặc thuộc kỳ đã khoá giữ nguyên như lúc ghi. */
function respellLinks(db: Db, tx: WriteTx, lotId: string, code: string) {
  moveOpenComparisons(db, tx, lotId, lotId, code);
  const events = db.prepare('SELECT id,event_date FROM instrument_events WHERE inventory_lot_id=? AND voided=0 AND lot_new<>?').all(lotId, code);
  for (const { id, event_date } of events) {
    if (isDateInLockedPeriod(db, event_date)) continue;
    const before = readInstrumentEvent(db, id)!;
    db.prepare('UPDATE instrument_events SET lot_new=?,updated_at=?,row_version=row_version+1 WHERE id=?').run(code, nowIso(), id);
    tx.audit('Sửa sự kiện máy', `Theo số lô sửa trong kho. Trước: ${eventSummaryText(before)}. Sau: ${eventSummaryText(readInstrumentEvent(db, id)!)}`, before.instrument_name);
    tx.changed(['instrument_events']);
  }
}

/** Phiếu nhập cuối cùng của một lô được sửa sang lô khác thì lô cũ không còn
 * trong kho. Hồ sơ đang nhập đi theo lô mới. Hồ sơ đã chốt và sự kiện đổi lô
 * không được đổi nội dung nên ở lại lô cũ, người sửa phải xác nhận. */
function moveLinks(db: Db, tx: WriteTx, from: InventoryLot, to: InventoryLot, name: string, confirmed: boolean) {
  if (hasActiveEntry(db, from.id)) return;
  const left: string[] = [];
  const following: string[] = [];
  const records = db.prepare('SELECT id,lot_old,lot_new,date,reagent,extra_json FROM reagent_tests WHERE inventory_lot_id=?').all(from.id);
  for (const r of records) {
    const closed = reviewOf({ extra_json: r.extra_json });
    if (closed?.state === 'cancelled') continue;
    const follows = !closed && from.item_id === to.item_id && !!to.lot && cleanText(to.lot, 80).trim() === to.lot
      && !(r.lot_old && reagentLotIssue(r.lot_old, to.lot));
    if (follows) following.push(r.id);
    else left.push(`hồ sơ so sánh ${closed ? 'đã chốt' : 'đang nhập'} ${r.reagent} · lô ${r.lot_old || '—'} → ${r.lot_new}` + (r.date ? ' ngày ' + viDate(r.date) : ''));
  }
  const events = db.prepare(`SELECT e.event_date,i.name FROM instrument_events e JOIN instruments i ON i.id=e.instrument_id
    WHERE e.inventory_lot_id=? AND e.voided=0`).all(from.id);
  for (const e of events) left.push(`sự kiện đổi lô ngày ${viDate(e.event_date)} trên ${e.name}`);
  checkStock(!left.length || confirmed, `Lô ${from.lot} đang gắn với ${left.join('; ')}. Nếu đổi phiếu sang lô ${to.lot || 'khác'}, các mục này giữ nguyên lô cũ và lô mới cần căn cứ so sánh riêng.`, 'linkedLot');
  if (left.length) tx.audit('inventory.correctLot', `Sửa số lô · ${name} · lô ${from.lot} → ${to.lot || '—'} · Giữ ở lô cũ: ${left.join('; ')}`, from.id);
  moveOpenComparisons(db, tx, from.id, to.id, to.lot, following);
}

export function createInventoryHandlers(db: Db, backup?: () => string) {
  function execute<T>(w: WriteSteps, r: InventoryRequest, content: string, action: (tx: WriteTx) => T): IpcResult<T> {
    const old = db.prepare('SELECT actor_id,content,result FROM inventory_commands WHERE id=?').get(r.requestId);
    if (old) {
      checkStock(old.actor_id === w.actor.userId && old.content === content, 'Mã lệnh đã dùng cho giao dịch khác.');
      return w.noChange(JSON.parse(old.result));
    }
    return { ok: true, data: w.commit(tx => {
      const revision = inventoryRevision(db);
      checkStock(revision === r.revision, 'Kho vừa thay đổi. Hãy tải lại và kiểm tra số dư trước khi lưu.');
      const result = action(tx);
      db.prepare('INSERT INTO inventory_commands(id,seq,actor_id,content,result) VALUES(?,?,?,?,?)')
        .run(r.requestId, revision + 1, w.actor.userId, content, JSON.stringify(result));
      tx.changed(['inventory_commands','inventory_items','inventory_lots','inventory_lines','inventory_vouchers','inventory_usages','inventory_aliases','inventory_batches','inventory_counts']);
      return result;
    }) };
  }

  type Command = InventoryRequest & { draft: InventoryAdminDraft; expectedToday?: string };
  function apply(w: WriteSteps, input: Command): IpcResult<string> {
    try {
      const d = input?.draft;
      checkRequest(input);
      validateDraft(d, stockDay());
      return execute(w, input, JSON.stringify(d), tx => {
        const today = stockDay();
        // Kiểm tra trong giao dịch sau khi nhận diện lệnh thử lại. Ngày nhập bù vẫn được giữ.
        checkStock(input.expectedToday === undefined || input.expectedToday === today,
          'Máy chủ đã sang ngày mới. Vui lòng kiểm tra lại ngày giao dịch.', 'day');
        if (d.kind === 'exemptLegacyLot') return exemptLegacyLot(db, w.actor, tx, d.lotId, d.reason);
        const labels = { in: 'Nhập kho', out: 'Xuất kho', dispose: 'Xuất huỷ', opening: 'Chốt tồn đầu', count: 'Kiểm kê', item: 'Lưu mặt hàng',
          editMovement:'Sửa giao dịch',deleteMovement:'Xoá giao dịch',
          deleteItem: 'Xoá mặt hàng', request: 'Đề nghị sửa phiếu', reverse: 'Đảo phiếu', usage: 'Ghi sổ sử dụng' };
        recordComparisonChoice(db, w.actor, tx, d);
        const movement = appendLastMovement(db, d, w.actor.name);
        if (movement) {
          tx.audit('inventory.' + movement.kind, (movement.kind === 'in' ? labels.in : labels.out) + ' · ' + movement.number, movement.id);
          return movement.id;
        }
        const data = readInventory(db);
        const lotsBefore = d.kind === 'in' || d.kind === 'editMovement' ? new Map(data.lots.map(l => [l.id,{ ...l }])) : null;
        const original = 'voucherId' in d ? data.vouchers.find(v => v.id === d.voucherId) : undefined;
        const pending = original?.correction;
        const previousHistory = original?.correction_result ?? '';
        const id = applyInventory(db, data, d, w.actor.name);
        if (original?.kind === 'out' && (d.kind === 'reverse' || d.kind === 'deleteMovement' || d.kind === 'editMovement')) {
          resetUnusedLotChoices(db, tx, original.id);
        }
        if (d.kind === 'editMovement' && original?.kind === 'in') {
          const from = lotsBefore!.get(data.lines.find(l => l.id === d.lineId)!.lot_id)!;
          const to = data.lots.find(l => l.item_id === d.line.itemId && l.lot === d.line.lot.trim())!;
          const name = data.items.find(i => i.id === from.item_id)!.name;
          if (to.id !== from.id) moveLinks(db, tx, from, to, name, d.leaveLinks === true);
          else if (to.lot !== from.lot) {
            tx.audit('inventory.correctLot', `Sửa số lô · ${name} · lô ${from.lot} → ${to.lot}`, to.id);
            respellLinks(db, tx, to.id, to.lot);
          }
        }
        if (lotsBefore) for (const lot of data.lots) {
          const previous = lotsBefore.get(lot.id)?.expiry;
          if (previous !== undefined && previous !== lot.expiry && (d.kind === 'in' || d.kind === 'editMovement')) {
            const inputLine = 'line' in d ? d.line : d.lines.find(l => l.itemId === lot.item_id && l.lot.trim() === lot.lot);
            const reason = (inputLine?.expiryReason || d.note).trim();
            const item = data.items.find(i => i.id === lot.item_id);
            tx.audit('inventory.correctExpiry','Sửa hạn dùng · ' + item?.name + ' · lô ' + lot.lot + ' · ' + previous + ' → ' + lot.expiry + ' · ' + reason,lot.id);
          }
        }
        if (pending && original && !original.correction) {
          const result = original.correction_result.slice(previousHistory.length + (previousHistory ? 1 : 0));
          tx.audit('inventory.resolveRequest','Xử lý đề nghị · ' + original.number + ' · ' + result,original.id);
        }
        if (d.kind === 'resolveRequest') return id;
        if (d.kind === 'cancelCountDraft') {
          const count = data.counts.find(c => c.id === id)!;
          tx.audit('inventory.cancelCountDraft','Huỷ nháp kiểm kê · ' + count.day + ' · ' + d.reason.trim(), id);
          return id;
        }
        if (d.kind === 'countDraft') {
          tx.audit('inventory.countDraft', 'Lưu nháp kiểm kê · ' + d.day + ' · ' + d.rows.length + ' lô', id);
          return id;
        }
        if (d.kind === 'closeCount') {
          tx.audit('inventory.closeCount','Chốt kiểm kê · ' + data.vouchers.at(-1)!.number, id);
          return id;
        }
        if (d.kind === 'reverse' && data.vouchers.at(-1)?.kind === 'void') {
          const original = data.vouchers.find(v => v.id === d.voucherId)!;
          const [type,label] = original.kind === 'dispose' ? ['inventory.cancelDispose','Huỷ phiếu xuất huỷ'] : ['inventory.cancelCount','Huỷ chốt kiểm kê'];
          tx.audit(type,label + ' · ' + original.number + ' · ' + d.reason.trim(), original.id);
          return id;
        }
        if (d.kind === 'editMovement' || d.kind === 'deleteMovement') {
          const original = data.vouchers.find(v => v.id === d.voucherId)!;
          const line = data.lines.find(l => l.id === d.lineId)!;
          const result = data.vouchers.find(v => v.id === id)!;
          tx.audit('inventory.' + d.kind, `${labels[d.kind]} · ${original.number} · dòng ${line.position} · ${line.item_name} → ${result.number}`,original.id);
          return id;
        }
        const detail = d.kind === 'deleteItem' ? data.items.find(i => i.id === id)?.name
          : 'reason' in d ? d.reason : 'name' in d ? d.name : 'lines' in d ? data.vouchers.at(-1)?.number : d.operator;
        tx.audit('inventory.' + d.kind, labels[d.kind] + ' · ' + detail, id);
        return id;
      });
    } catch (error) { return failure(error); }
  }

  const save = writeCommand<[Command], string>(db, 'inventory:admin', 'admin', apply);
  const post = writeCommand<[Command], string>(db, 'inventory:save', 'write', (w, input) => {
    if (!['in','out','usage','request','countDraft','cancelCountDraft'].includes(input?.draft?.kind)) return failure(new Error('Chỉ được nhập xuất, lưu hoặc huỷ nháp kiểm kê, ghi sử dụng hoặc đề nghị sửa.'));
    return apply(w, input);
  });

  async function preview(input: InventoryImport, actor: Actor): Promise<IpcResult<InventoryReview>> {
    const denied = requireAdmin(actor);
    if (denied) return denied;
    try {
      const book = await readCatalogWorkbook(input);
      return { ok: true, data: prepareCatalogImport(db, book).review };
    } catch (error) { return failure(error); }
  }

  const importBook = writeCommandAsync<[InventoryRequest & InventoryImport], InventoryReview>(db, 'inventory:import', 'admin', async (w, input) => {
    try {
      checkRequest(input);
      const book = await readCatalogWorkbook(input);
      const content = JSON.stringify({ digest: book.digest });
      let backupPath: string | undefined;
      if (!db.prepare('SELECT 1 FROM inventory_commands WHERE id=?').get(input.requestId)) {
        const { review } = prepareCatalogImport(db, book);
        checkStock(review.ready, 'Hãy sửa các dòng lỗi trong danh mục trước khi nhập.');
        if (!review.new_items) return w.noChange(review);
        checkStock(review.revision === input.revision, 'Kho vừa thay đổi. Hãy kiểm tra lại tệp.');
        backupPath = backup?.();
      }
      return execute(w, input, content, tx => {
        const { review, persist } = prepareCatalogImport(db, book);
        const batch = persist(w.actor.name);
        if (backupPath) review.backup_path = backupPath;
        const summary = `Nhập danh mục Excel · ${review.new_items} mặt hàng mới · ${review.duplicates} đã có`;
        tx.audit('inventory.import', summary + (backupPath ? ' · Bản sao trước nhập ' + backupPath : ''), batch);
        return review;
      });
    } catch (error) { return failure(error); }
  });

  function read(query?: InventoryJournalQuery): IpcResult<InventoryData> {
    try { return { ok: true, data: readInventoryView(db, query) }; }
    catch (error) { return failure(error); }
  }
  return { read, post, save, preview, import: importBook };
}
