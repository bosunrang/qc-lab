import type { QcApi, QcMonthlyReview, ReminderKind, ReminderOption, ShiftReminder } from '../../shared/qc-api';
import type { Db } from '../db/sqlite-like';
import { ALL_MINIMUM_ITEMS, daysLeft, stockAmount, validDay } from '../domain/inventory';
import { isoLocalDate, viDate } from '../domain/local-date';
import { canUserAccessPage } from '../domain/page-roles';
import { cleanId } from '../domain/text-utils';
import { pagePermsOf } from './access-gate';
import { reviewOf } from './reagent-handlers';
import { type Actor, type IpcResult, requireAdmin } from './shared';
import { writeCommand } from './write-command';

const prefix = (kind: ReminderKind) => 'shiftReminder:' + kind + ':';
const commonKey = prefix('minimum') + ALL_MINIMUM_ITEMS;
const commonTarget = { name: 'Tất cả mặt hàng', unit: '', decimals: 0 };

function readReminderValue(db: Db, key: string): string {
  return db.prepare('SELECT value FROM app_meta WHERE key=?').get(key)?.value ?? '';
}

// Tính tồn trên máy chính, không chuyển cả nhật ký nhập xuất và bảng đo qua mạng.
function stockReminders(db: Db, today: string, compare: boolean): ShiftReminder[] {
  const rows = db.prepare(`WITH totals AS (
    SELECT l.lot_id, SUM(l.delta) AS balance,
      MAX(CASE WHEN v.kind='out' AND NOT EXISTS
        (SELECT 1 FROM inventory_vouchers r WHERE r.reverse_of=v.id) THEN 1 ELSE 0 END) AS issued
    FROM inventory_lines l JOIN inventory_vouchers v ON v.id=l.voucher_id
    WHERE v.day<=? AND v.kind<>'void' AND NOT EXISTS
      (SELECT 1 FROM inventory_vouchers r WHERE r.reverse_of=v.id AND r.kind='void')
    GROUP BY l.lot_id
  )
  SELECT i.id AS item_id,i.name,i.unit,i.track_expiry,COALESCE(m.value,d.value) AS minimum,
    b.id,b.lot,b.expiry,b.comparison_not_required,b.legacy_issue,t.balance,t.issued
  FROM inventory_items i LEFT JOIN inventory_lots b ON b.item_id=i.id
  LEFT JOIN totals t ON t.lot_id=b.id LEFT JOIN app_meta m ON m.key=?||i.id
  LEFT JOIN app_meta d ON d.key=?
  WHERE i.active=1 AND (m.value IS NOT NULL OR d.value IS NOT NULL OR t.balance>0 OR t.issued=1) ORDER BY i.name,b.expiry,b.lot`)
    .all(today, prefix('minimum'), commonKey);
  const linked = new Set<string>();
  if (compare) {
    for (const row of db.prepare("SELECT inventory_lot_id, extra_json FROM reagent_tests WHERE inventory_lot_id<>''").all()) {
      if (reviewOf({extra_json: row.extra_json})?.state !== 'cancelled') linked.add(row.inventory_lot_id);
    }
    for (const row of db.prepare("SELECT inventory_lot_id FROM instrument_events WHERE voided=0 AND exemption_reason<>''").all()) {
      linked.add(row.inventory_lot_id);
    }
  }
  const result: ShiftReminder[] = [];
  const minima = new Map<string, Extract<ShiftReminder, { kind: 'minimum' }>>();
  for (const row of rows) {
    const { item_id, name, unit, id, lot, expiry, balance } = row;
    const days = daysLeft(expiry, today);
    const usable = balance > 0 && (days === null ? !row.track_expiry : days >= 0);
    if (row.minimum) {
      const item = minima.get(item_id) ?? { kind:'minimum', id:item_id, name, unit, minimum:Number(row.minimum), amount:0 };
      if (usable) item.amount += balance;
      minima.set(item_id, item);
    }
    if (balance > 0 && days !== null && days <= 30) result.push({kind:'expiry', id, name, lot, expiry, days});
    // Lô đã dùng vẫn cần căn cứ dù đã hết tồn hoặc hết hạn. Riêng lô xuất trước
    // nâng cấp chỉ nhắc khi còn tồn, vì không biết lô đã hết từ trước hay chưa.
    if (compare && (balance > 0 || !row.legacy_issue) && lot && row.issued && !row.comparison_not_required && !linked.has(id)) {
      result.push({kind:'comparison', id, name, lot, expiry, days:days ?? 0});
    }
  }
  for (const item of minima.values()) {
    item.amount /= 1000;
    if (item.amount < item.minimum) result.push(item);
  }
  return result;
}

export function createReminderHandlers(db: Db) {
  function getShiftReminders(actor: Actor, review: (ym: string) => QcMonthlyReview, now = new Date()) {
    const row = db.prepare('SELECT role,page_perms_json FROM users WHERE id=? AND active=1').get(actor.userId);
    if (!row) return [];
    const account = {role:row.role, pagePerms:pagePermsOf(row.page_perms_json)};
    const access = (page: string) => canUserAccessPage(page, account);
    if (!access('dash')) return [];
    const result: ShiftReminder[] = [];
    const today = isoLocalDate(now);
    const ym = isoLocalDate(new Date(now.getFullYear(), now.getMonth() - 1, 1)).slice(0,7);
    if (access('report') && !db.prepare('SELECT 1 FROM period_locks WHERE ym=?').get(ym)
      && db.prepare('SELECT 1 FROM qc_points WHERE date>=? AND date<? LIMIT 1').get(ym + '-01', today.slice(0,7) + '-01')) {
      const signed = db.prepare('SELECT 1 FROM qc_month_reviews WHERE ym=? LIMIT 1').get(ym);
      const stale = !!signed && review(ym).signature_stale;
      if (!signed || stale) result.push({kind:'review', ym, stale});
      else if (row.role === 'admin') result.push({kind:'lock', ym, stale:false});
    }
    if (access('inventory')) {
      for (const reminder of stockReminders(db, today, access('reagent'))) result.push(reminder);
    }
    if (access('events')) {
      const machines = db.prepare(`SELECT i.id,i.name,m.value AS due FROM instruments i
        JOIN app_meta m ON m.key=?||i.id WHERE i.active=1 AND NOT EXISTS (
          SELECT 1 FROM instrument_events e WHERE e.instrument_id=i.id AND e.kind='maintenance'
          AND e.voided=0 AND e.event_date>=m.value AND e.event_date<=?)`).all(prefix('maintenance'), today);
      for (const { id, name, due } of machines) {
        const days = daysLeft(due, today);
        if (days !== null && days <= 7) result.push({kind:'maintenance', id, name, due, days});
      }
    }
    return result;
  }

  function getReminderOptions(actor: Actor): ReminderOption[] {
    if (requireAdmin(actor)) throw new Error('Chỉ quản trị viên được đặt nhắc việc.');
    const rows = db.prepare(`SELECT 'maintenance' AS kind,i.id,i.name,'' AS unit,COALESCE(m.value,'') AS value
      FROM instruments i LEFT JOIN app_meta m ON m.key=?||i.id WHERE i.active=1
      UNION ALL SELECT 'minimum',i.id,i.name,i.unit,COALESCE(m.value,'')
      FROM inventory_items i LEFT JOIN app_meta m ON m.key=?||i.id WHERE i.active=1 ORDER BY kind,name`)
      .all(prefix('maintenance'), prefix('minimum')) as unknown as ReminderOption[];
    const value = readReminderValue(db, commonKey);
    return [{kind:'minimum', id:ALL_MINIMUM_ITEMS, name:commonTarget.name, unit:'', value}, ...rows];
  }

  const saveReminderOption = writeCommand(db, 'saveReminderOption', 'admin',
    (w, input: Parameters<QcApi['saveReminderOption']>[0]): IpcResult<string> => {
      const data = input?.data;
      const invalid = (message: string): IpcResult<string> => ({ok:false, error:{code:'invalid-reminder', message}});
      const common = data?.kind === 'minimum' && data.id === ALL_MINIMUM_ITEMS;
      if (!data || !data.id || (!common && cleanId(data.id) !== data.id) || typeof data.value !== 'string'
        || (data.kind !== 'maintenance' && data.kind !== 'minimum')) return invalid('Chọn lại máy hoặc mặt hàng.');
      const machine = data.kind === 'maintenance';
      const target = common ? commonTarget : db.prepare(machine ? 'SELECT name FROM instruments WHERE id=? AND active=1'
        : 'SELECT name,decimals,unit FROM inventory_items WHERE id=? AND active=1').get(data.id);
      if (!target) return invalid('Máy hoặc mặt hàng đã ngừng dùng. Hãy tải lại danh sách.');
      let value = data.value.trim();
      if (value && machine && !validDay(value)) return invalid('Ngày bảo trì không hợp lệ.');
      if (value && !machine) {
        try { value = String(stockAmount(value, target.decimals) / 1000); }
        catch (error) { return invalid((error as Error).message); }
      }
      const key = prefix(data.kind) + data.id;
      const before = readReminderValue(db, key);
      if (data.expectedValue !== before) return invalid('Mốc nhắc đã thay đổi. Hãy mở lại để kiểm tra.');
      if (before === value) return w.noChange(value);
      const label = (v: string) => {
        if (!v) return 'Chưa đặt';
        if (machine) return viDate(v);
        return common ? v : v + ' ' + target.unit;
      };
      w.commit(tx => {
        if (value) db.prepare('INSERT INTO app_meta(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(key, value);
        else db.prepare('DELETE FROM app_meta WHERE key=?').run(key);
        tx.audit(machine ? 'Đặt ngày bảo trì' : 'Đặt tồn tối thiểu', target.name + ' · ' + label(before) + ' → ' + label(value), data.id);
        tx.changed(['app_meta']);
      });
      return {ok:true, data:value};
    });
  return {getShiftReminders, getReminderOptions, saveReminderOption};
}
