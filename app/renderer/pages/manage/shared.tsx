// Thành phần và thao tác dùng chung giữa các thẻ Cấu hình chung.
import type { Instrument, QcPanel, Test } from '../../../shared/qc-api';
import { normalizeName } from '../../../main/domain/tea-suggest';
import { useLayoutEffect, useRef, useState, type ChangeEvent, type ReactNode } from 'react';
import { pageBounds, Pagination } from '../../components/Pagination';
import { normalizeSearch } from '../../lib/useTestSelection';
import { daysToExpiry } from '../../view-models/dashboard-view-model';
import { WG_RULES } from '../../../main/domain/westgard-rules';

export type TabId = 'instruments' | 'tests' | 'panels' | 'lots' | 'targets' | 'transitions' | 'history' | 'tearefs';

/** Cùng xét nghiệm trên nhiều máy có thể mang mã kỹ thuật cũ khác nhau.
 * Dùng tên và đơn vị để nhóm trong danh mục và giữ lựa chọn khi đổi máy. */
export function testCatalogKey(test: Pick<Test, 'name' | 'unit'>): string {
  return normalizeName(`${test.name}|${test.unit}`);
}

/** Phân biệt Panel trùng tên giữa các máy, tránh lặp tên máy. */
export function panelLabels(panels: QcPanel[], instruments: Instrument[]) {
  const names = new Map(instruments.map(machine => [machine.id, machine.name]));
  return new Map(panels.map(panel => {
    const name = names.get(panel.instrument_id);
    return [panel.id, name && name !== panel.name ? `${panel.name} · ${name}` : panel.name];
  }));
}

// Năm tab đầu tạo cấu hình (máy → xét nghiệm → Panel → lô → Mean/SD); ba tab
// sau phục vụ vận hành và tra cứu. Thứ tự này là thứ tự thao tác của người dùng.
export const TABS: { id: TabId; label: string }[] = [
  { id: 'instruments', label: 'Máy xét nghiệm' },
  { id: 'tests', label: 'Danh mục xét nghiệm' },
  { id: 'panels', label: 'Panel QC' },
  { id: 'lots', label: 'Lô & Nhóm QC' },
  { id: 'targets', label: 'Mean/SD' },
  { id: 'transitions', label: 'Chuyển tiếp lô' },
  { id: 'history', label: 'Lịch sử dữ liệu' },
  { id: 'tearefs', label: 'Bảng TEa tham chiếu' },
];

/** Dấu bắt buộc dùng chung, giữ nguyên tên truy cập của nhãn. */
export function RequiredMark() {
  return <span className="req" aria-hidden="true"> *</span>;
}

export const WESTGARD_RULES = WG_RULES;

const CONFIG_PAGE_SIZE = 15;

/** Đổi bộ lọc thì về trang đầu, xoá dòng cuối thì lùi về trang còn dữ liệu. */
export function useConfigPagination<T>(items: readonly T[], unit: string, label: string, filterKey: string, pageSize = CONFIG_PAGE_SIZE) {
  const [cursor, setCursor] = useState({ filterKey, page: 1 });
  const scrollRef = useRef<HTMLDivElement>(null);
  const pageCount = Math.max(1, Math.ceil(items.length / pageSize));
  const page = cursor.filterKey === filterKey ? Math.min(cursor.page, pageCount) : 1;
  const bounds = pageBounds(page, pageSize, items.length);
  useLayoutEffect(() => {
    if (cursor.filterKey !== filterKey || cursor.page !== page) setCursor({ filterKey, page });
    scrollRef.current?.scrollTo(0, 0);
  }, [page, cursor, filterKey]);
  return {
    scrollRef,
    rows: items.slice(bounds.from - 1, bounds.to),
    from: bounds.from,
    footer: <Pagination footer {...bounds} page={page} pageCount={pageCount} total={items.length}
      unit={unit} label={label} onPageChange={next => setCursor({ filterKey, page: next })} />,
  };
}

/** Các bảng có ô tìm tự do luôn lọc toàn danh sách trước khi phân trang. */
export function useConfigList<T>(items: readonly T[], unit: string, label: string, searchText: (item: T) => string) {
  const [query, setQuery] = useState('');
  const normalize = (text: string) => normalizeSearch(text).replace(/\s+/g, ' ');
  const needle = normalize(query);
  const matchesText = (text: string) => normalize(text).includes(needle);
  const filtered = needle ? items.filter(item => matchesText(searchText(item))) : items;
  const list = useConfigPagination(filtered, unit, label, query);
  return {
    ...list, matchesText,
    search: { value: query, onChange: (event: ChangeEvent<HTMLInputElement>) => setQuery(event.currentTarget.value) },
  };
}

export function parseRuleConfig(json: string): Record<string, string> {
  try { const parsed = JSON.parse(json); return parsed && typeof parsed === 'object' ? parsed : {}; } catch { return {}; }
}


export function lotStatus(lot: { depleted?: 0 | 1; exp?: string }, toLotNo?: string): { text: string; cls: string; expiry?: 'soon' | 'expired' } {
  if (lot.depleted) return { text: toLotNo ? `Đã chuyển tiếp qua lô ${toLotNo}` : 'Đã chuyển tiếp', cls: 'rej' };
  const days = daysToExpiry(lot.exp || '');
  if (days == null) return { text: 'Chưa có HSD', cls: 'none' };
  if (days < 0) return { text: 'Hết hạn', cls: 'rej', expiry: 'expired' };
  if (days <= 30) return { text: `Còn ${days} ngày`, cls: 'warn', expiry: 'soon' };
  return { text: 'Đang hoạt động', cls: 'ok' };
}

/** Hàng 2 ô trong modal — dùng `.grid2` dùng chung (gap 10px, 1 cột ở
 * ≤760px), không phải lưới riêng từng modal. */
export function FieldRow({ children }: { children: ReactNode }) { return <div className="grid2">{children}</div>; }

/** Các thẻ Cấu hình chung dùng đúng component thông báo trống của toàn app. */
export { EmptyState } from '../../components/EmptyState';


