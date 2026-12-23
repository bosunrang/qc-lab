import type { InventoryAdminDraft, InventoryData, InventoryImport, InventoryJournalQuery, InventoryRequest, InventoryReview } from '../../shared/qc-api';
import { appendLastMovement, applyInventory, inventoryRevision, readInventory } from '../db/inventory';
import { readInventoryView } from '../db/inventory-journal';
import { prepareCatalogImport } from '../db/inventory-import';
import type { Db } from '../db/sqlite-like';
import { checkRequest, checkStock, InventoryError, stockDay, validateDraft } from '../domain/inventory';
import { readCatalogWorkbook } from '../domain/inventory-workbook';
import { type Actor, type IpcResult, requireAdmin } from './shared';
import { type WriteSteps, type WriteTx, writeCommand, writeCommandAsync } from './write-command';

function failure(error: unknown) {
  const code = error instanceof InventoryError && error.field ? 'inventory.' + error.field : 'inventory';
  return { ok: false as const, error: { code, message: error instanceof Error ? error.message : 'Không thể xử lý dữ liệu kho.' } };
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
        const labels = { in: 'Nhập kho', out: 'Xuất kho', dispose: 'Xuất huỷ', opening: 'Chốt tồn đầu', count: 'Kiểm kê', item: 'Lưu mặt hàng',
          editMovement:'Sửa giao dịch',deleteMovement:'Xoá giao dịch',
          deleteItem: 'Xoá mặt hàng', request: 'Đề nghị sửa phiếu', reverse: 'Đảo phiếu', usage: 'Ghi sổ sử dụng' };
        const movement = appendLastMovement(db, d, w.actor.name);
        if (movement) {
          tx.audit('inventory.' + movement.kind, (movement.kind === 'in' ? labels.in : labels.out) + ' · ' + movement.number, movement.id);
          return movement.id;
        }
        const data = readInventory(db);
        const id = applyInventory(db, data, d, w.actor.name);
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
    if (!['in','out','usage','request','countDraft'].includes(input?.draft?.kind)) return failure(new Error('Chỉ được nhập xuất, lưu nháp kiểm kê, ghi sử dụng hoặc đề nghị sửa.'));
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
