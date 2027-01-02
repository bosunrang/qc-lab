import assert from 'node:assert/strict';
import test from 'node:test';
import { dayTasks, dueOrder, groupScheduleRows, monthCells, scheduleEvents, schedulePageRows, scheduleYears } from '../renderer/pages/eqa/schedule-model.ts';

function row(id, program, round, due) {
  return {
    id, program_id: program, program_name: program, round_no: round, year: 2026,
    due_date: due, run_date: '', receive_date: '',
  };
}

test('lịch ngoại kiểm: nhóm theo chương trình rồi đợt, giữ thứ tự hạn và số dòng gộp', () => {
  const rows = [
    row('a', 'p', 1, '2026-01-10'), row('b', 'q', 1, '2026-01-11'),
    row('c', 'p', 2, '2026-01-12'), row('d', 'p', 1, '2026-01-13'),
  ];
  const list = schedulePageRows(groupScheduleRows(rows.reverse().sort(dueOrder)));
  assert.deepEqual(list.map(x => [x.row.id, x.programRowSpan, x.roundRowSpan]), [
    ['a', 3, 2], ['d', 0, 0], ['c', 0, 1], ['b', 1, 1],
  ]);
});

test('lịch ngoại kiểm: nhóm trước khi phân trang, lặp ô chương trình và đợt tại ranh giới trang', () => {
  const rows = [
    row('a', 'p', 1, '2026-01-10'), row('b', 'q', 2, '2026-01-11'),
    row('c', 'p', 2, '2026-01-12'), row('d', 'p', 2, '2026-01-13'),
    row('e', 'p', 2, '2026-01-14'), row('f', 'p', 2, '2026-01-15'),
  ];
  const ordered = groupScheduleRows(rows);
  const first = schedulePageRows(ordered.slice(0, 3));
  const last = schedulePageRows(ordered.slice(3));
  assert.deepEqual([...first, ...last].map(x => [x.row.id, x.programRowSpan, x.roundRowSpan]), [
    ['a', 3, 1], ['c', 0, 2], ['d', 0, 0],
    ['e', 2, 2], ['f', 0, 0], ['b', 1, 1],
  ]);
  assert.deepEqual(schedulePageRows([]), []);
});

test('lịch ngoại kiểm: giữ mốc khác năm và ba mốc cùng ngày, gộp thao tác theo mã lịch', () => {
  const due = '2027-01-01';
  const rows = [
    { ...row('a', 'p', 1, due), run_date: due, receive_date: due },
    { ...row('b', 'p', 1, due), receive_date: '2025-12-31' },
  ];
  assert.deepEqual(scheduleYears(rows, 2028, '2026-10-01'), [2028, 2027, 2026, 2025]);
  const events = scheduleEvents(rows);
  assert.equal(events.size, 2);
  assert.deepEqual(dayTasks(events.get(due)).map(t => [t.row.id, t.kinds]), [
    ['a', ['due', 'run', 'receive']], ['b', ['due']],
  ]);
  assert.deepEqual(dayTasks(events.get('2026-01-01')), []);
});

test('lịch ngoại kiểm: lưới bắt đầu thứ Hai, giữ ngày nhuận và đủ tuần giao năm', () => {
  assert.equal(monthCells('2021-02').length, 28);
  assert.equal(monthCells('2024-02').filter(d => d.inMonth).length, 29);
  const month = monthCells('2023-01');
  assert.equal(month.length, 42);
  assert.deepEqual(month[0], { date: '2022-12-26', inMonth: false });
  assert.deepEqual(month.at(-1), { date: '2023-02-05', inMonth: false });
});
