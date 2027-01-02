import type { InventoryItem, InventoryReview } from '../../shared/qc-api';
import { catalogNames, checkStock, exactItemName, itemCodeGenerator, itemNameKey } from '../domain/inventory';
import type { readCatalogWorkbook } from '../domain/inventory-workbook';
import { uid } from '../domain/text-utils';
import { insertItem, readCatalogItems } from './inventory';
import type { Db } from './sqlite-like';

// Danh mục chỉ đối chiếu tên và đơn vị tính. Nhiều mặt hàng có thể dùng chung mã.
export function prepareCatalogImport(db: Db, book: Awaited<ReturnType<typeof readCatalogWorkbook>>) {
  const { items, aliases, revision } = readCatalogItems(db);
  const names = catalogNames({ items, aliases });
  // Kho cũ có thể đã có hai mặt hàng chỉ khác hoa thường. Dòng ghi đúng chữ vẫn nhận ra đúng mặt hàng.
  const exactNames = catalogNames({ items, aliases }, exactItemName);
  const nextCode = itemCodeGenerator(items);
  const seen = new Set<string>();
  const additions: InventoryItem[] = [];
  const review: InventoryReview = { revision, catalog_rows: [], duplicates: 0, new_items: 0, ready: true };
  for (const { row, cells: [, name, unit, source_code, category] } of book.items) {
    const matches = exactNames.get(name) ?? names.get(itemNameKey(name)) ?? [];
    const old = matches[0];
    const key = (old?.id ?? '') + ' ' + itemNameKey(name);
    const error = !name ? 'Thiếu tên sản phẩm' : !unit ? 'Thiếu ĐVT' : !category ? 'Thiếu nhóm'
      : [name,unit,source_code,category].some(value => value.length > 250) ? 'Ô vượt quá 250 ký tự'
      : seen.has(key) ? 'Trùng tên trong tệp'
      : matches.length > 1 ? 'Trùng tên trong kho, cần đối chiếu các mã ' + matches.map(item => item.code).join(', ')
      : old && old.unit.normalize('NFC') !== unit ? 'Khác ĐVT trong kho (' + old.unit + ')' : '';
    review.catalog_rows.push({ row, name, unit, source_code, category, existing: !!old, error });
    seen.add(key);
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
