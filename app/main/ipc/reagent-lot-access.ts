import type { Db } from '../db/sqlite-like';
import { canUserAccessPage } from '../domain/page-roles';
import { cleanId } from '../domain/text-utils';
import { pagePermsOf } from './access-gate';
import type { Actor } from './shared';

/** Liên kết giữa các thẻ cần cả quyền nguồn và quyền ghi của thẻ đang mở. */
export function checkInventoryLot(db: Db, actor: Actor, id: string, lot: string, requireReagent = false) {
  const user = db.prepare('SELECT role,page_perms_json FROM users WHERE id=? AND active=1').get(actor.userId);
  const account = user && { role: user.role, pagePerms: pagePermsOf(user.page_perms_json) };
  if (!account || !canUserAccessPage('inventory', account) || (requireReagent && !canUserAccessPage('reagent', account))) {
    return 'Cần quyền truy cập Kho và So sánh hoá chất để liên kết lô.';
  }
  if (!id || cleanId(id) !== id || !lot) return 'Chọn lại lô trong kho.';
  const row = db.prepare(`SELECT l.lot FROM inventory_lots l JOIN inventory_items i ON i.id=l.item_id
    WHERE l.id=? AND i.active=1 AND i.track_lot=1`).get(id);
  return row?.lot === lot ? '' : 'Lô mới không khớp với lô trong kho hoặc mặt hàng đã ngừng dùng.';
}
