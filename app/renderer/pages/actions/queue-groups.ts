// Nhóm theo xét nghiệm, ưu tiên lần chạy mới nhất và chia trang theo số dòng.
import type { NceQueueRowView } from '../../../shared/qc-api';
import { compareQcPointOrder } from '../../../main/domain/sort-order';

export const QUEUE_PAGE_SIZE = 6;
export type QueueStatus = 'untracked' | 'tracked' | 'all';

/** Hai máy cùng chạy một xét nghiệm thì tên phải kèm máy mới phân biệt được. */
export function withMachineNames(rows: readonly NceQueueRowView[], tests: readonly { id: string; name: string; instrument_id: string }[], instruments: readonly { id: string; name: string }[]) {
  const keyOf = (name: string) => name.trim().normalize('NFC').toLowerCase();
  const machinesOf = new Map<string, Set<string>>();
  for (const test of tests) machinesOf.set(keyOf(test.name), (machinesOf.get(keyOf(test.name)) ?? new Set()).add(test.instrument_id));
  const machines = new Map(instruments.map(item => [item.id, item.name]));
  const machineByTest = new Map(tests.map(test => [test.id, machines.get(test.instrument_id)]));
  return rows.map(row => {
    const machine = (machinesOf.get(keyOf(row.test_name))?.size ?? 0) > 1 && machineByTest.get(row.test_id);
    return machine ? { ...row, test_name: `${row.test_name.trim()} · ${machine}` } : row;
  });
}

/** Số đếm trạng thái tính theo xét nghiệm, trước khi lọc trạng thái và chia trang. */
export function selectQueue(rows: readonly NceQueueRowView[], requestedTest: string, status: QueueStatus) {
  const options = queueTestOptions(rows);
  const test = options.some(option => option.testId === requestedTest) ? requestedTest : '';
  const selected = test ? rows.filter(row => row.test_id === test) : rows;
  const tracked = selected.filter(row => row.record).length;
  const counts = { all: selected.length, tracked, untracked: selected.length - tracked };
  const visible = status === 'all' ? selected : selected.filter(row => Boolean(row.record) === (status === 'tracked'));
  return { options, test, counts, visible };
}

export interface QueueTestOption { testId: string; testName: string; count: number }
export interface QueueGroup { testId: string; testName: string; total: number; rows: NceQueueRowView[] }

/** Xét nghiệm có trong hàng chờ, nhiều lần chạy nhất lên đầu, cho ô lọc. */
export function queueTestOptions(rows: readonly NceQueueRowView[]): QueueTestOption[] {
  const byTest = new Map<string, QueueTestOption>();
  for (const row of rows) {
    const option = byTest.get(row.test_id) ?? { testId: row.test_id, testName: row.test_name, count: 0 };
    option.count++;
    byTest.set(row.test_id, option);
  }
  return [...byTest.values()].sort((a, b) => b.count - a.count || a.testName.localeCompare(b.testName, 'vi'));
}

/** Một trang của hàng chờ đã nhóm. `total` của nhóm là số lần chạy của xét
 * nghiệm đó trong cả hàng chờ (không chỉ trên trang đang xem). */
export function queuePage(rows: readonly NceQueueRowView[], page: number, pageSize = QUEUE_PAGE_SIZE) {
  const latest = new Map<string, NceQueueRowView>();
  const totals = new Map<string, number>();
  for (const row of rows) {
    const prior = latest.get(row.test_id);
    if (!prior || compareQcPointOrder(prior, row) < 0) latest.set(row.test_id, row);
    totals.set(row.test_id, (totals.get(row.test_id) ?? 0) + 1);
  }
  const ordered = rows.slice().sort((a, b) =>
    compareQcPointOrder(latest.get(b.test_id)!, latest.get(a.test_id)!)
    || a.test_name.localeCompare(b.test_name, 'vi')
    || a.test_id.localeCompare(b.test_id)
    || compareQcPointOrder(b, a));
  const pageCount = Math.max(1, Math.ceil(ordered.length / pageSize));
  const current = Math.min(Math.max(1, page), pageCount);
  const groups: QueueGroup[] = [];
  for (const row of ordered.slice((current - 1) * pageSize, current * pageSize)) {
    const last = groups[groups.length - 1];
    if (last && last.testId === row.test_id) last.rows.push(row);
    else groups.push({ testId: row.test_id, testName: row.test_name, total: totals.get(row.test_id) ?? 0, rows: [row] });
  }
  return { groups, total: ordered.length, page: current, pageCount };
}
