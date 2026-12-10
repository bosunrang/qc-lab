import type { Db } from '../db/sqlite-like';
import type { IpcResult, MethodQuickValueType } from '../../shared/qc-api';
import { ep15Object } from '../domain/ep15-input';
import { addQuickValue } from '../domain/reagent-validation';
import { writeCommand } from './write-command';

const lists = {
  specimen: { key: 'method_specimens', label: 'loại mẫu', defaults: ['Huyết thanh', 'Huyết tương', 'Máu toàn phần', 'Nước tiểu'] },
  principle: { key: 'method_principles', label: 'nguyên lý', defaults: ['ISE trực tiếp', 'ISE gián tiếp', 'Đo quang', 'Miễn dịch đo độ đục', 'Miễn dịch hoá phát quang', 'Miễn dịch điện hoá phát quang'] },
  reagent: { key: 'method_reagents', label: 'hệ thuốc thử', defaults: ['Hệ thuốc thử điện giải', 'Hệ thuốc thử sinh hoá', 'Hệ thuốc thử miễn dịch', 'Hệ thuốc thử khí máu'] },
} satisfies Record<MethodQuickValueType, { key: string; label: string; defaults: string[] }>;
const listType = (input: unknown): MethodQuickValueType | null => {
  const type = ep15Object(input).type;
  return type === 'specimen' || type === 'principle' || type === 'reagent' ? type : null;
};
const invalidType = () => ({ ok: false as const, error: { code: 'invalid-type', message: 'Loại danh sách chọn nhanh không hợp lệ.' } });

export function createMethodQuickValueHandlers(db: Db) {
  function initialItems(type: MethodQuickValueType): string[] {
    const defaults = [...lists[type].defaults];
    if (type === 'specimen') return defaults;
    // Ưu tiên tên đã khai trong danh mục xét nghiệm; danh sách đã lưu được giữ nguyên khi danh mục đổi.
    const sql = type === 'principle' ? 'SELECT method AS value FROM tests ORDER BY name,id' : 'SELECT reagent AS value FROM tests ORDER BY name,id';
    const rows = db.prepare(sql).all() as { value: string }[];
    return [...rows.map((row) => row.value), ...defaults].reduce<string[]>((items, value) => {
      const result = addQuickValue(items, value);
      return 'error' in result ? items : result.items;
    }, []);
  }

  // Giữ khoá loại mẫu hiện có để các lựa chọn người dùng đã lưu tiếp tục dùng được.
  function read(type: MethodQuickValueType): string[] {
    const row = db.prepare('SELECT value FROM app_meta WHERE key=?').get(lists[type].key) as { value: string } | undefined;
    if (!row) return initialItems(type);
    try {
      const items: unknown = JSON.parse(row.value);
      return Array.isArray(items) && items.every((item) => typeof item === 'string') ? items : initialItems(type);
    } catch { return initialItems(type); }
  }

  function persist(type: MethodQuickValueType, items: string[]) {
    db.prepare('INSERT INTO app_meta(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value')
      .run(lists[type].key, JSON.stringify(items));
  }

  const listQuickValues = (input: unknown): IpcResult<string[]> => {
    const type = listType(input);
    return type ? { ok: true, data: read(type) } : invalidType();
  };
  const addQuickListValue = writeCommand(db, 'addMethodQuickValue', 'write', (write, input: unknown): IpcResult<{ items: string[]; value: string }> => {
    const type = listType(input);
    if (!type) return invalidType();
    const value = ep15Object(input).value;
    const result = addQuickValue(read(type), typeof value === 'string' ? value : '');
    if ('error' in result) return { ok: false, error: { code: result.error, message: `Nhập ${lists[type].label} cần thêm.` } };
    if (!result.added) return write.noChange({ items: result.items, value: result.value });
    return write.commit((tx) => {
      persist(type, result.items);
      tx.audit(`Thêm ${lists[type].label} thẩm định phương pháp`, result.value, lists[type].key);
      tx.changed(['app_meta']);
      return { ok: true as const, data: { items: result.items, value: result.value } };
    });
  });

  const removeQuickListValue = writeCommand(db, 'removeMethodQuickValue', 'write', (write, input: unknown): IpcResult<{ items: string[] }> => {
    const type = listType(input);
    if (!type) return invalidType();
    const value = ep15Object(input).value;
    const items = read(type);
    // Xoá theo tên để phiên khác thêm/bớt danh sách không làm lệch mục người dùng chọn.
    if (typeof value !== 'string' || !items.includes(value)) {
      return { ok: false, error: { code: 'not-found', message: 'Giá trị không còn trong danh sách. Mở lại danh sách để cập nhật.' } };
    }
    const next = items.filter((item) => item !== value);
    return write.commit((tx) => {
      persist(type, next);
      tx.audit(`Xoá ${lists[type].label} thẩm định phương pháp`, value, lists[type].key);
      tx.changed(['app_meta']);
      return { ok: true as const, data: { items: next } };
    });
  });

  return { listQuickValues, addQuickListValue, removeQuickListValue };
}
