// Lịch ngoại kiểm: lịch tháng, danh sách theo năm và chi tiết ngày được chọn.
// Trạng thái, số ngày còn lại và tiến độ từng máy lấy từ main.
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useEqaStore } from '../../store/eqa-store';
import { useAuthStore } from '../../store/auth-store';
import { canWrite } from '../../lib/permissions';
import { vnDate } from '../../lib/format';
import { EmptyState } from '../../components/EmptyState';
import { Pagination } from '../../components/Pagination';
import { RowActionButton } from '../../components/RowActionButton';
import { confirmDialog, errorDialog } from '../../state/dialog-store';
import { usePageDay } from '../../lib/useBusinessDay';
import { EQA_SAMPLE_TYPES, needsAction } from '../../../main/domain/eqa/schedule';
import type { EqaScheduleRow } from '../../../shared/qc-api';
import { EqaScheduleModal } from './EqaScheduleModal';
import { EqaSubmitModal } from './EqaSubmitModal';
import type { EqaNavigationContext } from './useEqaScope';
import { dayTasks, dueOrder, EVENT_LABELS, groupScheduleRows, monthCells, scheduleEvents, schedulePageRows, scheduleYears, type EventKind } from './schedule-model';
import { useEqaListPage } from './useEqaListPage';

const WEEKDAYS = ['Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy', 'Chủ nhật'];
function scheduleStatus(row: EqaScheduleRow) {
  if (row.status === 'reported') return { label: 'Đã có báo cáo', tone: 'ok', dot: 'is-done' };
  if (row.status === 'submitted') return { label: 'Đã nộp', tone: 'ok', dot: 'is-done' };
  if (row.status === 'overdue') return { label: 'Quá hạn', tone: 'rej', dot: 'is-overdue' };
  if (needsAction(row)) return { label: 'Sắp đến hạn', tone: 'warn', dot: 'is-soon' };
  return { label: 'Chưa nộp', tone: 'none', dot: 'is-planned' };
}

function ScheduleStatusTag({ row }: { row: EqaScheduleRow }) {
  const { label, tone } = scheduleStatus(row);
  return <span className={`tag ${tone}`}>{label}</span>;
}

function submittedText(row: EqaScheduleRow): string {
  if (row.instruments.length) {
    const done = row.instruments.filter(m => m.submitted_at || m.reported).length;
    return `Đã nộp ${done}/${row.instruments.length} máy`;
  }
  return row.submitted_at ? `Nộp ${vnDate(row.submitted_date)}${row.submitted_by ? ` · ${row.submitted_by}` : ''}` : '';
}

function ProgramCell({ row, sub }: { row: EqaScheduleRow; sub: string }) {
  return <><b className="eqa-strong">{row.program_name}{row.sample_type && <span className="pill eqa-sample-type">{row.sample_type}</span>}</b><span className="eqa-sub">{sub}</span></>;
}

function MachineTags({ row }: { row: EqaScheduleRow }) {
  if (!row.instruments.length) return null;
  // Trạng thái nộp không chỉ dựa vào màu: máy đã nộp có dấu ✓, trình đọc màn hình đọc đủ trạng thái.
  return <span className="eqa-machine-tags">{row.instruments.map((m) => {
    const state = m.reported ? 'Đã có trong báo cáo' : m.submitted_at ? 'Đã nộp' : 'Chưa nộp';
    return <span key={m.instrument_id} className={`tag ${m.submitted_at || m.reported ? 'ok' : 'none'}`} title={state}>
      {(m.submitted_at || m.reported) && <span aria-hidden="true">✓ </span>}{m.instrument_name}<span className="sr-only">: {state}</span>
    </span>;
  })}</span>;
}

function daysLeftText(row: EqaScheduleRow): string {
  if (row.status === 'submitted' || row.status === 'reported') return '—';
  if (row.days_left === 0) return 'Hôm nay';
  return row.days_left > 0 ? `Còn ${row.days_left} ngày` : `Quá ${-row.days_left} ngày`;
}

const SCHEDULE_PAGE_SIZE = 8;

function ScheduleList({ rows, empty, actions }: {
  rows: EqaScheduleRow[]; empty: ReactNode; actions: (row: EqaScheduleRow) => ReactNode;
}) {
  const { visible, pagination, setPage } = useEqaListPage(rows, SCHEDULE_PAGE_SIZE);
  const listRows = schedulePageRows(visible);

  return <>
    {!rows.length ? empty : <div key={pagination.page} className="eqa-table-wrap eqa-results-scroll" role="region" aria-label="Danh sách lịch ngoại kiểm" tabIndex={0}>
      <table className="eqa-table eqa-schedule-list">
        <thead><tr>
          <th scope="col"><span>Chương trình</span></th><th scope="col">Loại mẫu</th><th scope="col">Đợt</th>
          <th scope="col">Chạy mẫu</th><th scope="col">Hạn nộp</th><th scope="col">Máy</th>
          <th scope="col">Phụ trách</th><th scope="col">Trạng thái</th><th scope="col" aria-label="Thao tác" />
        </tr></thead>
        <tbody>{listRows.map(({ row, programRowSpan, roundRowSpan }, index) => <tr key={row.id} data-schedule-id={row.id}>
          {programRowSpan > 0 && <td rowSpan={programRowSpan} className={`eqa-schedule-program${index + programRowSpan === listRows.length ? ' is-last-span' : ''}`}><b className="eqa-strong">{row.program_name}</b><span className="eqa-sub">{row.provider || '—'}</span></td>}
          <td>{row.sample_type || '—'}</td>
          {roundRowSpan > 0 && <td rowSpan={roundRowSpan} className={`eqa-schedule-round${index + roundRowSpan === listRows.length ? ' is-last-span' : ''}`}>{row.round}</td>}
          <td>{vnDate(row.run_date, '—')}</td>
          <td>{vnDate(row.due_date)}<span className="eqa-sub">{daysLeftText(row)}</span></td>
          <td>{row.instruments.length ? <MachineTags row={row} /> : '—'}</td>
          <td>{row.assignee || '—'}</td>
          <td><ScheduleStatusTag row={row} /><span className="eqa-sub">{submittedText(row)}</span></td>
          <td>{actions(row)}</td>
        </tr>)}</tbody>
      </table>
    </div>}
    <Pagination footer {...pagination}
      unit="lịch" label="Phân trang lịch ngoại kiểm" onPageChange={setPage} />
  </>;
}

export function EqaSchedule({ onOpenRound, targetScheduleId = '' }: { onOpenRound: (id: string, resultId?: string, context?: EqaNavigationContext) => void; targetScheduleId?: string }) {
  const { schedule, loading, loaded, error, load, removeSchedule } = useEqaStore(useShallow((s) => ({
    schedule: s.schedule, loading: s.loading, loaded: s.loaded, error: s.error, load: s.load, removeSchedule: s.removeSchedule,
  })));
  const writable = canWrite(useAuthStore((s) => s.user?.role));
  const today = usePageDay();
  // Lịch tháng và danh sách cùng lấy mốc thời gian từ ngày đang chọn.
  // Tự theo ngày mới cho đến khi người dùng chọn ngày hoặc mở lịch từ thông báo.
  const [pickedDay, setSelectedDay] = useState('');
  const selectedDay = pickedDay || today;
  const month = selectedDay.slice(0, 7);
  const year = Number(selectedDay.slice(0, 4));
  const [layout, setLayout] = useState<'month' | 'list'>('month');
  const [sampleFilter, setSampleFilter] = useState('');
  const [editing, setEditing] = useState<EqaScheduleRow | 'new' | null>(null);
  const [newDueDate, setNewDueDate] = useState('');
  const [submitting, setSubmitting] = useState<EqaScheduleRow | null>(null);
  const locatedSchedule = useRef('');
  const targetTask = useRef<HTMLLIElement>(null);
  const [revealedSchedule, setRevealedSchedule] = useState('');
  const locate = useCallback((row: EqaScheduleRow) => {
    setSampleFilter('');
    setSelectedDay(row.due_date);
    setLayout('month');
    setRevealedSchedule(row.id);
  }, []);

  // Chờ lịch được nạp rồi định vị theo mã riêng, tránh nhầm các máy cùng đợt.
  // Chỉ làm một lần cho mỗi đường dẫn, để tải lại dữ liệu không kéo người dùng về ngày cũ.
  useEffect(() => {
    if (!targetScheduleId) { locatedSchedule.current = ''; setRevealedSchedule(''); return; }
    if (locatedSchedule.current === targetScheduleId) return;
    const row = schedule.find((item) => item.id === targetScheduleId);
    if (!row) return;
    locatedSchedule.current = targetScheduleId;
    locate(row);
  }, [schedule, targetScheduleId, locate]);
  useEffect(() => {
    if (!revealedSchedule) return;
    targetTask.current?.scrollIntoView({ block: 'nearest' });
    targetTask.current?.focus({ preventScroll: true });
    setRevealedSchedule('');
  }, [revealedSchedule]);

  // Chỉ cảnh báo các đợt main xác định quá hạn; không để bộ lọc che nợ năm cũ.
  const overdueRows = useMemo(() => schedule.filter((r) => r.status === 'overdue').sort(dueOrder), [schedule]);
  const filtered = useMemo(() => schedule.filter(r => !sampleFilter || r.sample_type === sampleFilter).sort(dueOrder), [schedule, sampleFilter]);
  const listRows = useMemo(() => layout === 'list' ? groupScheduleRows(filtered.filter(row => row.year === year)) : [], [filtered, year, layout]);
  const byDate = useMemo(() => layout === 'month' ? scheduleEvents(filtered) : null, [filtered, layout]);
  const years = useMemo(() => scheduleYears(schedule, year, today), [schedule, year, today]);
  const dayRows = dayTasks(byDate?.get(selectedDay));
  const cells = layout === 'month' ? monthCells(month) : [];
  const monthHasEvents = cells.some(c => c.inMonth && byDate?.has(c.date));

  function startNew(dueDate = '') { setNewDueDate(dueDate); setEditing('new'); }
  function changeMonth(value: string) { setSelectedDay(`${value}-01`); }
  async function remove(row: EqaScheduleRow) {
    if (!(await confirmDialog(`Xoá ${row.program_name} ${row.round}/${row.year} khỏi lịch?`, { title: 'Xoá đợt trong lịch', intent: 'delete', confirmLabel: 'Xoá', danger: true }))) return;
    const result = await removeSchedule(row);
    if (!result.ok) await errorDialog(result.error.message);
  }
  function actions(row: EqaScheduleRow) {
    return <div className="eqa-row-actions">
      {row.round_id && <button type="button" className="btn ghost sm" onClick={() => onOpenRound(row.round_id!, undefined, {
        year: row.year, programId: row.program_id, instrumentId: row.instruments.length === 1 ? row.instruments[0].instrument_id : '',
      })}>Mở đợt báo cáo</button>}
      {writable && <>
        {row.status !== 'reported' && <button type="button" className="btn ghost sm" onClick={() => setSubmitting(row)}>
          {row.status === 'submitted' ? 'Sửa đã nộp' : 'Ghi nhận nộp'}
        </button>}
        <RowActionButton kind="edit" label={`Sửa ${row.program_name} ${row.round}`} onClick={() => setEditing(row)} />
        {(row.status === 'planned' || row.status === 'overdue') && !row.instruments.some((m) => m.submitted_at || m.reported) &&
          <RowActionButton kind="delete" label={`Xoá ${row.program_name} ${row.round}`} onClick={() => void remove(row)} />}
      </>}
    </div>;
  }
  function task(row: EqaScheduleRow, kinds: EventKind[]) {
    const days = daysLeftText(row);
    const progress = submittedText(row);
    return <li key={row.id} className="eqa-schedule-task" ref={row.id === revealedSchedule ? targetTask : undefined} tabIndex={-1}>
      <ProgramCell row={row} sub={`${row.round}/${row.year}`} />
      <span className="eqa-sub">{kinds.map((kind) => EVENT_LABELS[kind]).join(' · ')}</span>
      <div className="eqa-schedule-task-meta"><ScheduleStatusTag row={row} /><span className="eqa-note">Hạn {vnDate(row.due_date)}{days !== '—' ? ` · ${days}` : ''}</span></div>
      <MachineTags row={row} />
      {row.assignee && <span className="eqa-sub">Phụ trách <b>{row.assignee}</b></span>}
      {progress && <span className="eqa-sub">{progress}</span>}
      {row.note && <span className="eqa-sub">{row.note}</span>}
      {actions(row)}
    </li>;
  }

  // Giữ hộp thoại đang nhập khi tải lại; lỗi đọc không được hiện như lịch rỗng.
  const idle = !editing && !submitting;
  if (idle && !schedule.length && (!loaded || loading)) return <section className="panel"><EmptyState title="Đang tải lịch ngoại kiểm…" /></section>;
  if (idle && !schedule.length && error) return <section className="panel"><EmptyState title="Không tải được lịch ngoại kiểm" action={<button type="button" className="btn" onClick={() => void load()}>Thử lại</button>}>{error}</EmptyState></section>;

  const noMatchingSample = !!sampleFilter && !filtered.length;
  const clearFilter = sampleFilter ? <button type="button" className="btn ghost sm" onClick={() => setSampleFilter('')}>Xem mọi loại mẫu</button> : undefined;
  return <div className="eqa-schedule">
    {error && <div className="alert rej eqa-schedule-error" role="alert"><div>Không tải được lịch mới. Dữ liệu đang hiển thị là lần tải trước.<span className="eqa-sub">{error}</span></div><button type="button" className="btn ghost sm" disabled={loading} onClick={() => void load()}>Thử lại</button></div>}
    {overdueRows.length > 0 && <div className="alert warn eqa-action-alert" role="status">
      <details>
        <summary className="eqa-overdue-summary">Có <b>{overdueRows.length} lịch quá hạn</b> chưa nộp đủ kết quả (mọi năm). Xem các lịch</summary>
        <ul className="eqa-action-list eqa-overdue-list">{overdueRows.map((row) => <li key={row.id}>
          <div><b>{row.program_name} · {row.round}/{row.year}</b><span className="eqa-sub">{[row.sample_type, row.instruments.map((m) => m.instrument_name).join(', '), `Hạn ${vnDate(row.due_date)}`, daysLeftText(row), submittedText(row)].filter(Boolean).join(' · ')}</span></div>
          <button type="button" className="btn ghost sm" onClick={(event) => {
            locate(row);
            event.currentTarget.closest('details')?.removeAttribute('open');
          }}>Xem trong lịch</button>
        </li>)}</ul>
      </details>
    </div>}
    <div className={`eqa-schedule-workspace${layout === 'list' ? ' is-list' : ''}`}>
      <section className="panel eqa-schedule-main" aria-label="Lịch và danh sách đợt">
        <div className="panel-head table-title">
          <div className="dayseg eqa-schedule-view" role="group" aria-label="Cách xem lịch">
            {([['month', 'Lịch tháng'], ['list', 'Danh sách']] as const).map(([value, label]) => <button key={value} type="button" aria-pressed={layout === value} className={layout === value ? 'on' : ''} onClick={() => setLayout(value)}>{label}</button>)}
          </div>
          <div className="eqa-schedule-controls">
            {layout === 'month' && <select className="eqa-schedule-select" aria-label="Tháng trong lịch" value={month.slice(5, 7)} onChange={(e) => changeMonth(`${year}-${e.target.value}`)}>{Array.from({ length: 12 }, (_, i) => <option key={i + 1} value={String(i + 1).padStart(2, '0')}>Tháng {i + 1}</option>)}</select>}
            <select className="eqa-schedule-select" aria-label="Năm trong lịch" value={year} onChange={(e) => changeMonth(`${e.target.value}${month.slice(4)}`)}>{years.map((y) => <option key={y} value={y}>{y}</option>)}</select>
            {schedule.length > 0 && <select className="eqa-schedule-select" aria-label="Loại mẫu trong lịch" value={sampleFilter} onChange={(e) => setSampleFilter(e.target.value)}><option value="">Mọi loại mẫu</option>{EQA_SAMPLE_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}</select>}
            {writable && <button type="button" className="btn" onClick={() => startNew()}>Thêm đợt</button>}
          </div>
        </div>
        {layout === 'list' ? <ScheduleList key={`${year}:${sampleFilter}`} rows={listRows} actions={actions}
          empty={<EmptyState title={sampleFilter ? 'Không có đợt thuộc loại mẫu đã chọn' : `Không có đợt trong năm ${year}`} action={clearFilter} />} />
        : <div className="eqa-section-body">
          {noMatchingSample ? <EmptyState title="Không có đợt thuộc loại mẫu đã chọn" action={clearFilter} /> : <>
            <div className="eqa-cal" role="grid" aria-label={`Lịch tháng ${month.slice(5, 7)}/${year}`} onKeyDown={(event) => {
              if (!(event.target instanceof HTMLButtonElement)) return;
              const delta = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[event.key];
              if (!delta) return;
              const index = cells.findIndex((cell) => cell.date === (event.target as HTMLButtonElement).dataset.date);
              const next = cells[index + delta];
              if (index < 0 || !next) return;
              event.preventDefault();
              event.currentTarget.querySelector<HTMLButtonElement>(`button[data-date="${next.date}"]`)?.focus();
            }}>
              <div className="eqa-cal-week" role="row">{WEEKDAYS.map((d) => <span key={d} className="eqa-cal-head" role="columnheader">{d}</span>)}</div>
              {Array.from({ length: cells.length / 7 }, (_, week) => <div className="eqa-cal-week" role="row" key={week}>{cells.slice(week * 7, week * 7 + 7).map(({ date, inMonth }, weekday) => {
                const items = byDate?.get(date) ?? [];
                // Nền ô chỉ theo hạn nộp chưa hoàn tất; ngày chạy không tự
                // thành cảnh báo. Quá hạn được ưu tiên khi có nhiều công việc.
                const overdue = items.some(({ row, kind }) => kind === 'due' && row.status === 'overdue');
                const soon = !overdue && items.some(({ row, kind }) => kind === 'due' && needsAction(row));
                const dayTone = overdue ? ' is-overdue' : soon ? ' is-soon' : '';
                const toneText = overdue ? ', có hạn nộp quá hạn' : soon ? ', có hạn nộp sắp tới' : '';
                const selected = date === selectedDay;
                return <div key={date} role="gridcell">
                  <button type="button" data-date={date} tabIndex={selected ? 0 : -1}
                    className={`eqa-cal-day${dayTone}${weekday >= 5 ? ' is-weekend' : ''}${inMonth ? '' : ' is-out'}${date === today ? ' is-today' : ''}${selected ? ' is-selected' : ''}`}
                    aria-current={date === today ? 'date' : undefined} aria-pressed={selected}
                    aria-label={`${vnDate(date)}${items.length ? `: ${items.length} việc` : ''}${toneText}`} onClick={() => setSelectedDay(date)}>
                    <span className="eqa-cal-date"><span>{Number(date.slice(8, 10))}</span>{items.length > 2 && <small>+{items.length - 2}</small>}</span>
                    {items.slice(0, 2).map(({ row, kind }) => <span key={`${row.id}-${kind}`} className={`eqa-cal-event ${kind === 'due' ? scheduleStatus(row).dot : `is-${kind}`}`} title={[EVENT_LABELS[kind], row.program_name, row.sample_type, `${row.round}/${row.year}`, row.instruments.map((m) => m.instrument_name).join(', ')].filter(Boolean).join(' · ')}><span aria-hidden="true">●</span> {kind === 'due' ? 'Nộp' : kind === 'run' ? 'Chạy' : 'Nhận'} · {row.sample_type || row.program_name}</span>)}
                  </button>
                </div>;
              })}</div>)}
            </div>
            <div className="eqa-calendar-key">
              <span><span className="is-run" aria-hidden="true">●</span> {EVENT_LABELS.run}</span>
              <span><span className="is-planned" aria-hidden="true">●</span> {EVENT_LABELS.due}</span>
              <span><span className="is-overdue" aria-hidden="true">●</span> Quá hạn</span>
              <span><span className="is-done" aria-hidden="true">●</span> Đã hoàn thành</span>
            </div>
            {schedule.length > 0 && !monthHasEvents && <span className="eqa-note">Không có công việc trong tháng này{sampleFilter ? ` với loại mẫu ${sampleFilter}` : ''}.</span>}
          </>}
        </div>}
      </section>
      {layout === 'month' && <section className="panel eqa-schedule-rail" aria-label="Công việc ngày được chọn">
        <div className="panel-head"><h2 aria-live="polite">Công việc ngày {vnDate(selectedDay)}</h2></div>
        <div className="eqa-section-body" key={selectedDay}>
          {dayRows.length
            ? <ul className="eqa-schedule-tasks">{dayRows.map(({ row, kinds }) => task(row, kinds))}</ul>
            : <EmptyState size="compact" title="Không có công việc trong ngày này" action={writable &&
              <button type="button" className="btn ghost sm" title="Dùng ngày đang chọn làm hạn nộp" onClick={() => startNew(selectedDay)}>Thêm đợt ngày này</button>
            }>{sampleFilter && `Đang lọc loại mẫu ${sampleFilter}.`}</EmptyState>}
        </div>
      </section>}
    </div>
    {editing && <EqaScheduleModal row={editing === 'new' ? null : editing} initialDueDate={newDueDate} initialYear={year} onClose={() => setEditing(null)} />}
    {submitting && <EqaSubmitModal row={submitting} onClose={() => setSubmitting(null)} />}
  </div>;
}
