import type { InventoryItem, InventoryReview } from '../../shared/qc-api';
import { checkStock, itemCodeGenerator } from '../domain/inventory';
import type { readCatalogWorkbook } from '../domain/inventory-workbook';
import { uid } from '../domain/text-utils';
import { insertItem, readCatalogItems } from './inventory';
import type { Db } from './sqlite-like';

// Danh mục chỉ đối chiếu tên và đơn vị tính. Nhiều mặt hàng có thể dùng chung mã.
export function prepareCatalogImport(db: Db, book: Awaited<ReturnType<typeof readCatalogWorkbook>>) {
  const { items, aliases, revision } = readCatalogItems(db);
  const itemsById = new Map(items.map(i => [i.id, i]));
  const names = new Map(items.map(i => [i.name, i]));
  for (const a of aliases) names.set(a.name, itemsById.get(a.item_id)!);
  const nextCode = itemCodeGenerator(items);
  const seen = new Set<string>();
  const additions: InventoryItem[] = [];
  const review: InventoryReview = { revision, catalog_rows: [], duplicates: 0, new_items: 0, ready: true };
  for (const { row, cells: [, name, unit, source_code, category] } of book.items) {
    const old = names.get(name);
    const error = !name ? 'Thiếu tên sản phẩm' : !unit ? 'Thiếu ĐVT' : !category ? 'Thiếu nhóm'
      : [name,unit,source_code,category].some(value => value.length > 250) ? 'Ô vượt quá 250 ký tự'
      : seen.has(name) ? 'Trùng tên trong tệp'
      : old && old.unit !== unit ? 'Khác ĐVT trong kho (' + old.unit + ')' : '';
    review.catalog_rows.push({ row, name, unit, source_code, category, existing: !!old, error });
    seen.add(name);
    if (error) review.ready = false;
    else if (old) review.duplicates++;
    else additions.push({ id:uid(), code:nextCode(), name, unit, source_code, category, supplier:'',
      decimals:0, track_lot:1, track_expiry:1, active:1, row_version:1 });
  }
  review.new_items = additions.length;

  function persist(actor: string) {
    checkStock(review.ready, 'Hãy sửa các dòng lỗi trong danh mục trước khi nhập.');
    for (const item of additions) insertItem(db, item);
    const batch = uid();
    db.prepare('INSERT INTO inventory_batches(id,actor,created_at,decisions,summary) VALUES(?,?,?,?,?)')
      .run(batch, actor, new Date().toISOString(), JSON.stringify({ digest: book.digest }), JSON.stringify(review));
    return batch;
  }
  return { review, persist };
}
