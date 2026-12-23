import type { InventoryData, InventoryJournalQuery, InventoryLine } from '../../shared/qc-api';
import { checkStock, JOURNAL_PAGE_SIZE, validDay } from '../domain/inventory';
import { readInventory, readStockCatalog, voucherColumns } from './inventory';
import { withTransaction } from './transaction';
import type { Db } from './sqlite-like';

// Mỗi lot_id là một cặp mặt hàng và số lô. Khi phân trang chỉ tra các lô
// trên trang, nhưng luôn xét toàn bộ lịch sử xuất còn hiệu lực của chúng.
function markFirstIssues(db: Db, data: InventoryData): InventoryData {
  if (!data.vouchers.some(v => v.kind === 'out')) return data;
  const lotIds = data.journal ? [...new Set(data.lines.map(l => l.lot_id))] : [];
  // Như indexVouchers, phiếu sửa cùng ngày giữ thứ tự ghi sổ của phiếu gốc.
  const first = db.prepare(`WITH RECURSIVE issues(line_id,lot_id,day,position,seq,replaces_id) AS (
      SELECT l.id,l.lot_id,v.day,l.position,v.seq,v.replaces_id
      FROM inventory_lines l JOIN inventory_vouchers v ON v.id=l.voucher_id
      JOIN inventory_lots lot ON lot.id=l.lot_id
      WHERE v.kind='out' AND lot.lot<>''
        AND NOT EXISTS (SELECT 1 FROM inventory_vouchers r WHERE r.reverse_of=v.id)
        ${lotIds.length ? 'AND l.lot_id IN (' + lotIds.map(() => '?').join(',') + ')' : ''}
      UNION ALL
      SELECT i.line_id,i.lot_id,i.day,i.position,p.seq,p.replaces_id
      FROM issues i JOIN inventory_vouchers p ON p.id=i.replaces_id AND p.day=i.day AND p.seq<i.seq
    ), ranked AS (
      SELECT line_id,ROW_NUMBER() OVER (PARTITION BY lot_id ORDER BY day,seq,position) AS rn FROM issues
    ) SELECT line_id FROM ranked WHERE rn=1`).all(...lotIds);
  const ids = new Set(first.map(row => row.line_id));
  for (const line of data.lines) if (ids.has(line.id)) line.is_first_out = true;
  return data;
}

export function readInventoryView(db: Db, query?: InventoryJournalQuery): InventoryData {
  return withTransaction(db, () => {
    if (!query) return markFirstIssues(db, readInventory(db));
    const { from, to, kind, page } = query;
    checkStock((from === '' || validDay(from)) && validDay(to) && from <= to &&
      ['', 'in', 'out', 'dispose'].includes(kind) && Number.isSafeInteger(page) && page > 0, 'Bộ lọc nhập xuất không hợp lệ.');
    // Kho nhỏ chỉ cần một lượt đọc cho cả tìm kiếm, xem chi tiết và nhập xuất.
    if (!db.prepare('SELECT 1 FROM inventory_lines LIMIT 1 OFFSET ?').get(JOURNAL_PAGE_SIZE * 4)) return markFirstIssues(db, readInventory(db));
    const catalog = readStockCatalog(db);
    // Phiếu đảo cũ và phiếu bị đảo vẫn đều hiện. Phiếu huỷ và giao dịch
    // bị huỷ chỉ hiện khi tra cứu trên sổ đầy đủ.
    const filter = `FROM inventory_vouchers v JOIN inventory_lines l ON l.voucher_id=v.id
      LEFT JOIN inventory_vouchers r ON r.reverse_of=v.id
      WHERE v.day BETWEEN ? AND ? AND v.kind!='void' AND (r.id IS NULL OR r.kind!='void')${kind ? ' AND v.kind=?' : ''}`;
    const args = kind ? [from, to, kind] : [from, to];
    const { total, active } = db.prepare(`SELECT COUNT(*) AS total,COUNT(*)-COUNT(r.id) AS active ${filter}`).get(...args);
    const current = Math.min(page, Math.max(1, Math.ceil(total / JOURNAL_PAGE_SIZE)));
    const lines: InventoryLine[] = db.prepare(`SELECT l.* ${filter}
      ORDER BY v.day DESC,v.seq DESC,l.position LIMIT ? OFFSET ?`)
      .all(...args, JOURNAL_PAGE_SIZE, (current - 1) * JOURNAL_PAGE_SIZE);
    const ids = [...new Set(lines.map(line => line.voucher_id))];
    // Chỉ lần theo phiếu gốc của các dòng trên trang, kể cả khi đã sửa qua nhiều kỳ.
    const slots = ids.map(() => '?').join(',');
    const vouchers = ids.length ? db.prepare(`WITH RECURSIVE chain(id) AS (
        SELECT id FROM inventory_vouchers WHERE id IN (${slots})
        UNION SELECT v.replaces_id FROM inventory_vouchers v JOIN chain c ON v.id=c.id WHERE v.replaces_id IS NOT NULL
      ) SELECT ${voucherColumns} FROM inventory_vouchers
        WHERE id IN (SELECT id FROM chain) OR reverse_of IN (${slots}) ORDER BY seq`).all(...ids, ...ids) : [];
    return markFirstIssues(db, { ...catalog, vouchers, lines, usages: [], counts: [], journal: { page:current, total, active } });
  });
}
