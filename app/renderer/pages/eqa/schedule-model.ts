import type { EqaScheduleRow } from '../../../shared/qc-api';

export const EVENT_LABELS = { receive: 'Nhận mẫu', run: 'Chạy mẫu', due: 'Hạn nộp' };
export type EventKind = keyof typeof EVENT_LABELS;
interface ScheduleEvent { row: EqaScheduleRow; kind: EventKind }

/** Chỉ dựng số tuần cần thiết, vẫn giữ đủ những ngày liền kề ngoài tháng. */
export function monthCells(ym: string): { date: string; inMonth: boolean }[] {
  const [y, m] = ym.split('-').map(Number);
  const offset = (new Date(Date.UTC(y, m - 1, 1)).getUTCDay() + 6) % 7;
  const count = Math.ceil((offset + new Date(Date.UTC(y, m, 0)).getUTCDate()) / 7) * 7;
  const start = Date.UTC(y, m - 1, 1 - offset);
  return Array.from({ length: count }, (_, i) => {
    const date = new Date(start + i * 86_400_000).toISOString().slice(0, 10);
    return { date, inMonth: date.slice(0, 7) === ym };
  });
}

export function dueOrder(a: EqaScheduleRow, b: EqaScheduleRow): number {
  return a.due_date.localeCompare(b.due_date) || a.program_name.localeCompare(b.program_name, 'vi') || a.round_no - b.round_no;
}

function groupRows<T>(rows: readonly EqaScheduleRow[], keyOf: (row: EqaScheduleRow) => T) {
  const groups = new Map<T, EqaScheduleRow[]>();
  for (const row of rows) {
    const key = keyOf(row);
    const group = groups.get(key);
    if (group) group.push(row);
    else groups.set(key, [row]);
  }
  return [...groups.values()];
}

/** Nhóm cả năm theo thứ tự hạn trước khi chia trang. */
export function groupScheduleRows(rows: readonly EqaScheduleRow[]) {
  return groupRows(rows, r => r.program_id).flatMap(program =>
    groupRows(program, r => r.round_no).flat());
}

/** Mỗi trang bắt đầu lại ô gộp, kể cả khi nhóm đã bắt đầu ở trang trước. */
export function schedulePageRows(rows: readonly EqaScheduleRow[]) {
  const visible = rows.map(row => ({ row, programRowSpan: 0, roundRowSpan: 0 }));
  let programStart = 0, roundStart = 0;
  for (const [index, { row }] of visible.entries()) {
    const previous = visible[index - 1]?.row;
    if (previous?.program_id !== row.program_id) programStart = index;
    if (programStart === index || previous?.round_no !== row.round_no) roundStart = index;
    visible[programStart].programRowSpan++;
    visible[roundStart].roundRowSpan++;
  }
  return visible;
}

/** Lịch tháng lấy mọi ngày thực tế, kể cả mốc nằm ngoài năm chương trình. */
export function scheduleEvents(rows: readonly EqaScheduleRow[]) {
  const events = new Map<string, ScheduleEvent[]>();
  for (const row of rows) {
    for (const [kind, date] of [['due', row.due_date], ['run', row.run_date], ['receive', row.receive_date]] as const) {
      if (!date) continue;
      const list = events.get(date);
      if (list) list.push({ row, kind });
      else events.set(date, [{ row, kind }]);
    }
  }
  return events;
}

/** Các mốc trùng ngày vẫn hiện đầy đủ nhưng chỉ có một thao tác nộp cho mỗi lịch. */
export function dayTasks(events: readonly ScheduleEvent[] = []) {
  const tasks = new Map<string, { row: EqaScheduleRow; kinds: EventKind[] }>();
  for (const { row, kind } of events) {
    const task = tasks.get(row.id);
    if (task) task.kinds.push(kind);
    else tasks.set(row.id, { row, kinds: [kind] });
  }
  return [...tasks.values()];
}

export function scheduleYears(rows: readonly EqaScheduleRow[], year: number, today: string) {
  const years = new Set([year, Number(today.slice(0, 4))]);
  for (const row of rows) {
    years.add(row.year);
    for (const date of [row.receive_date, row.run_date, row.due_date]) {
      if (date) years.add(Number(date.slice(0, 4)));
    }
  }
  return [...years].sort((a, b) => b - a);
}
