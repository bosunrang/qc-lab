import type { InventoryAdminDraft, InventoryData, InventoryImport, InventoryJournalQuery, InventoryRequest, InventoryReview } from '../../shared/qc-api';
import { appendLastMovement, applyInventory, inventoryRevision, readInventory } from '../db/inventory';
import { readInventoryView } from '../db/inventory-journal';
import { prepareCatalogImport } from '../db/inventory-import';
import type { Db } from '../db/sqlite-like';
import { checkRequest, checkStock, InventoryError, stockDay, validateDraft } from '../domain/inventory';
import { readCatalogWorkbook } from '../domain/inventory-workbook';
import { type Actor, type IpcResult, requireAdmin } from './shared';
import { checkInventoryLot } from './reagent-lot-access';
import { reviewOf } from './reagent-handlers';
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
        const expiries = d.kind === 'in' || d.kind === 'editMovement' ? new Map(data.lots.map(l => [l.id,l.expiry])) : null;
        const original = 'voucherId' in d ? data.vouchers.find(v => v.id === d.voucherId) : undefined;
        const pending = original?.correction;
        const previousHistory = original?.correction_result ?? '';
        const id = applyInventory(db, data, d, w.actor.name);
        if (original?.kind === 'out' && (d.kind === 'reverse' || d.kind === 'deleteMovement' || d.kind === 'editMovement')) {
          resetUnusedLotChoices(db, tx, original.id);
        }
        if (expiries) for (const lot of data.lots) {
          const previous = expiries.get(lot.id);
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
