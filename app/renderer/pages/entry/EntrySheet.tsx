import { QC_NOTE_LIMIT } from '../../../main/domain/entry-validation';
import { entryDaySummary, entryVerdict } from '../../lib/entry-verdict';
import { qcMeasurement } from '../../lib/westgard-view';
// Bảng nhập QC theo tháng: mỗi hàng một ngày, mỗi cột một mức (và lô song
// song nếu có). Khối nặng nhất trang (31 hàng × mọi mức), nên bọc `memo` và
// chỉ nhận props ổn định: gõ vào hộp thoại huỷ điểm hay dải QC không làm vẽ
// lại bảng này.
import { memo, useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { initialsFromName } from '../../../main/domain/name-initials';
import { handleSheetKeyDown } from '../../lib/entry-sheet-navigation';
import { nextSharedRunId } from '../../lib/entry-run-id';
import { VERDICT_LABEL, formatQcValue, pad2, runExcludedNote, vnDate, zText } from './shared';
import type { EntryColumn } from './columns';
import { compareRunId } from '../../../main/domain/sort-order';
import type { EntryWindow, Instrument, PreviousLotSeries, QcPointView } from '../../../shared/qc-api';

const MONTHS = Array.from({ length: 12 }, (_, i) => i + 1);
const TODAY_SCROLL = { block: 'center', inline: 'nearest', container: 'nearest' } as const;

function daysInMonth(year: number, month: number): number { return new Date(year, month, 0).getDate(); }

/** Lớp CSS của một hàng ngày trong bảng nhập: `today` cho hôm nay; `missing`
 * khi ngày đã qua (hoặc chính hôm nay)
 * mà chưa nhập đủ mọi mức đang vận hành. */
function rowClass(date: string, today: string, doneLevels: number, liveLevels: number): string {
  return [date === today ? 'today' : '', date <= today && doneLevels < liveLevels ? 'missing' : '']
    .filter(Boolean).join(' ');
}

// Mỗi cột có thể chứa cả tháng bảng nhập và nhiều tháng biểu đồ.
function indexByDay(points: QcPointView[], month: string) {
  const days = new Map<string, QcPointView[]>();
  for (const point of points) {
    if (point.voided || !point.date.startsWith(month)) continue;
    const rows = days.get(point.date);
    if (rows) rows.push(point);
    else days.set(point.date, [point]);
  }
  return days;
}

// Giữ thứ tự nguồn khi lấy ghi chú và người thực hiện. Chỉ sắp xếp
// danh sách hiển thị từng mức, một lần khi dữ liệu hoặc tháng thay đổi.
function indexPreviousLots(series: PreviousLotSeries[], month: string) {
  type OldRun = { point: QcPointView; lot: string; mean: number; sd: number };
  const days = new Map<string, { points: QcPointView[]; levels: Map<number, OldRun[]> }>();
  for (const { level, lot, mean, sd, points } of series) {
    for (const point of points) {
      if (point.voided || !point.date.startsWith(month)) continue;
      let day = days.get(point.date);
      if (!day) {
        day = { points: [], levels: new Map() };
        days.set(point.date, day);
      }
      day.points.push(point);
      const runs = day.levels.get(level) ?? [];
      runs.push({ point, lot, mean, sd });
      day.levels.set(level, runs);
    }
  }
  for (const { levels } of days.values()) {
    for (const runs of levels.values()) runs.sort((a, b) => compareRunId(a.point.run_id, b.point.run_id));
  }
  return days;
}

export type SheetJump = { testId: string; date?: string; level?: number; pointId?: string };

type SaveDayNote = (date: string, note: string, expectedNote: string, expectedNotes?: string[]) => Promise<boolean>;

// Đồng bộ dữ liệu nền không được thay bản nháp hoặc mốc so sánh của lần gõ đầu tiên.
function DayNote({ date, saved, variants, onSave }: { date: string; saved: string; variants?: string[]; onSave: SaveDayNote }) {
  const [draft, setDraft] = useState<{ text: string; base: string; variants?: string[] } | null>(null);
  const tooLong = (draft?.text.trim().length ?? 0) > QC_NOTE_LIMIT;
  return <>
    <textarea className="qc-note-input" rows={1} placeholder="Ghi chú" value={draft?.text ?? saved}
      aria-label={`Ghi chú ngày ${vnDate(date)}`} aria-invalid={tooLong}
      onChange={e => setDraft({ text: e.target.value, base: draft?.base ?? saved, variants: draft ? draft.variants : variants })}
      onKeyDown={e => { if (e.key === 'Escape') { e.stopPropagation(); setDraft(null); } }}
      onBlur={async () => {
        if (!draft || tooLong) return;
        const value = draft.text.trim();
        if ((!draft.variants && value === draft.base.trim()) || await onSave(date, value, draft.base, draft.variants)) {
          setDraft(current => current === draft ? null : current);
        }
      }} />
    {variants && !draft && <button type="button" className="btn sm" onClick={() => onSave(date, saved, saved, variants)}>
      Thống nhất {variants.length} ghi chú
    </button>}
    {tooLong && <span className="field-error" role="alert">{draft?.text.trim().length}/1.000 ký tự · Chưa lưu</span>}
  </>;
}

export const EntrySheet = memo(function EntrySheet({
  testName, instrument, trendNotice, entryColumns, previousLotSeries, decimals, writable, worksheetVoids = [], dayNotes,
  jump, onJumpHandled, onToday,
  todayStr, viewYear, viewMonth, onPeriod, onCommitRun, onSaveNote,
}: {
  testName: string;
  worksheetVoids?: EntryWindow['worksheetVoids'];
  dayNotes?: EntryWindow['dayNotes'];
  instrument: Instrument | undefined;
  /** Dòng giải thích cảnh báo CUSUM, rỗng khi không có. */
  trendNotice: string;
  entryColumns: EntryColumn[];
  previousLotSeries: PreviousLotSeries[];
  decimals: number;
  writable: boolean;
  jump: SheetJump | null;
  onJumpHandled: () => void;
  onToday: () => void;
  viewYear: number;
  viewMonth: number;
  todayStr: string;
  onPeriod: (year: number, month: number) => void;
  /** `raw` là chuỗi người dùng gõ; trang tự đọc số và báo lỗi nếu không hợp lệ. */
  onCommitRun: (column: EntryColumn, date: string, runId: string, raw: string) => Promise<{ saved: boolean; fieldError?: string }>;
  onSaveNote: SaveDayNote;
}) {
  // Ngừng máy chỉ chặn thêm kết quả, giữ quyền xem và ghi chú điểm cũ.
  const canAddPoint = writable && instrument?.active === 1;
  // Ngày đã có điểm chỉ mở lần chạy bổ sung khi người dùng bấm "＋ Thêm".
  // Trạng thái mở này thuần UI,
  // khoá theo `mức|ngày`, không lưu xuống DB.
  const [extraRuns, setExtraRuns] = useState(() => new Set<string>());
  const sheetRef = useRef<HTMLDivElement>(null);
  const targetCell = useRef<HTMLTableCellElement>(null);
  const targetPoint = useRef<HTMLElement>(null);
  const valText = (val: number) => formatQcValue(val, decimals);
  const today = new Date(todayStr + 'T12:00:00');
  // Hiển thị 11 năm, từ năm hiện tại trừ 5 năm.
  const YEARS = Array.from({ length: 11 }, (_, i) => today.getFullYear() - 5 + i);
  if (!YEARS.includes(viewYear)) YEARS.push(viewYear);
  const monthPrefix = `${viewYear}-${pad2(viewMonth)}-`;
  const days = Array.from({ length: daysInMonth(viewYear, viewMonth) }, (_, i) =>
    `${monthPrefix}${pad2(i + 1)}`);

  const scrollToToday = useCallback(() => {
    const sheet = sheetRef.current;
    const row = sheet?.querySelector('tr.today');
    if (!sheet || !row) return;
    // Chỉ căn hàng trong khung bảng. Đưa tiêu đề về đầu trang nếu trước đó
    // đã cuộn dở hoặc trình duyệt cũ cuộn luôn cả khung ngoài.
    row.scrollIntoView(TODAY_SCROLL);
    const viewport = sheet.closest('main');
    if (viewport) viewport.scrollTop = 0;
  }, []);

  useLayoutEffect(() => {
    if (!jump) return;
    if (!jump.date) {
      scrollToToday();
    } else {
      // Nếu điểm đã bị huỷ trong lúc chuyển trang, chỉ cuộn tới ô ngày/mức,
      // tránh đánh dấu nhầm lần chạy khác hoặc ô chạy lại bên cạnh.
      const point = targetPoint.current;
      const cell = targetCell.current;
      const input = jump.pointId ? null : cell?.querySelector('.qc-inline-input');
      const target = point ?? input ?? cell;
      target?.scrollIntoView({ block: 'center', inline: 'nearest' });
      point?.focus({ preventScroll: true });
    }
    onJumpHandled();
  }, [jump, onJumpHandled, scrollToToday]);

  function changePeriod(year: number, month: number) {
    onJumpHandled();
    onPeriod(year, month);
  }

  const pointsByColumn = useMemo(() => new Map(entryColumns.map(column =>
    [column, indexByDay(column.points, monthPrefix)])), [entryColumns, monthPrefix]);
  const previous = useMemo(() => indexPreviousLots(previousLotSeries, monthPrefix), [previousLotSeries, monthPrefix]);
  const mainColumns = entryColumns.filter(column => !column.parallel);
  const previousLots = useMemo(() => new Set(previousLotSeries.map(item => `${item.level}|${item.lot}`)), [previousLotSeries]);
  function pointsForColumnDay(column: EntryColumn, date: string) {
    return pointsByColumn.get(column)?.get(date) ?? [];
  }

  /** Lấp vào lần chạy đang thiếu của mức này trước, để cùng đợt chạy có cùng
   * runId giữa các mức và engine ghép được các luật Westgard liên mức. Lô
   * song song là chuỗi độc lập, không được trộn với lô đang vận hành. */
  function runOptions(column: EntryColumn, date: string) {
    const cohort = entryColumns.filter((item) => item.parallel === column.parallel);
    const voids = worksheetVoids.filter(p => p.date === date && cohort.some(item => item.level === p.level && item.lot === p.lot));
    const blocked = voids.filter(p => p.void_requires_rerun).map(p => p.run_id);
    const occupied = pointsForColumnDay(column, date).map(p => p.run_id);
    const ids = cohort.flatMap(item => pointsForColumnDay(item, date).map(p => p.run_id)).concat(voids.map(p => p.run_id));
    const next = nextSharedRunId(date, occupied, ids, blocked);
    const previous = [...new Set(ids)].filter(id => id && id !== next && !occupied.includes(id) && !blocked.includes(id)).sort(compareRunId);
    return { next, previous };
  }

  return (
    <div className="panel qc-sheet-panel" data-entry-section="worksheet">
      <div className="qc-sheet-heading">
        <div className="qc-sheet-title"><span>Bảng nhập QC</span><strong>{testName}</strong><small>{instrument ? `${instrument.name} · ` : ''}Lô {entryColumns.map((column) => `${column.lot}${column.parallel ? ' (song song)' : ''}`).join(' / ') || '—'}</small></div>
        <div className="qc-month-area">
          <div className="qc-month-picker">
            <select value={viewMonth} onChange={(e) => changePeriod(viewYear, Number(e.target.value))} aria-label="Tháng của bảng nhập">{MONTHS.map((m) => <option key={m} value={m}>Tháng {m}</option>)}</select>
            <select value={viewYear} onChange={(e) => changePeriod(Number(e.target.value), viewMonth)} aria-label="Năm của bảng nhập">{YEARS.map((y) => <option key={y} value={y}>{y}</option>)}</select>
            <button className="btn ghost sm qc-current-month" onClick={() => changePeriod(today.getFullYear(), today.getMonth() + 1)}>Tháng hiện tại</button>
            <button className="btn teal sm qc-today-jump" onClick={onToday}>Tới hôm nay</button>
          </div>
        </div>
      </div>
      {instrument?.active !== 1 && <div className="alert warn qc-instrument-notice" role="status">
        {instrument ? `Máy “${instrument.name}” đã ngừng hoạt động.` : 'Chưa xác định được máy xét nghiệm.'} Không thể nhập thêm kết quả QC.
      </div>}
      {trendNotice && <div className="alert warn qc-cusum-notice" role="status">{trendNotice}</div>}
      <div className="qc-sheet-wrap" ref={sheetRef}>
        <table className="qc-sheet">
          <thead>
            <tr>
              <th>Ngày</th>
              {entryColumns.map((column) => {
                const limits = column.mean != null && column.sd != null ? `${valText(column.mean - 2 * column.sd)} – ${valText(column.mean + 2 * column.sd)}` : '—';
                const tooltip = `Mean ${column.mean != null ? valText(column.mean) : '—'} · SD ${column.sd != null ? column.sd.toFixed(4) : '—'} · ±2SD ${limits}`;
                return (
                  <th key={column.key} className={`qc-level-head${column.parallel ? ' qc-parallel-cell' : ''}`} tabIndex={0} data-qc-tooltip={tooltip} aria-label={`Mức ${column.level} · Lô ${column.lot}${column.parallel ? ' · Song song' : ''} · ${tooltip}`}>
                    Mức {column.level} · Lô {column.lot}{column.parallel && <span className="qc-parallel-label">Song song</span>}
                  </th>
                );
              })}
              <th>NV thực hiện</th>
              <th title="Vi phạm cảnh báo" aria-label="Vi phạm cảnh báo">Cảnh báo</th>
              <th title="Vi phạm loại bỏ" aria-label="Vi phạm loại bỏ">Loại bỏ</th>
              <th>Chấp nhận</th><th>Ghi chú</th>
            </tr>
          </thead>
          <tbody>
            {days.map((date) => {
              const oldDay = previous.get(date);
              const dayPoints = [...(oldDay?.points ?? []), ...entryColumns.flatMap((column) => pointsForColumnDay(column, date))];
              const staff = Array.from(new Set(dayPoints.map((p) => p.operator_code || initialsFromName(p.operator_name)).filter(Boolean)));
              // Ngày trước khi đổi lô vẫn là một ngày đã chạy QC: kết luận và đủ mức
              // tính cả điểm lô cũ của chính mức đó, lô đang dùng đứng sau khi trùng lần.
              const dayRuns = (column: EntryColumn) => {
                const old = column.parallel ? [] : (oldDay?.levels.get(column.level) ?? []).map(item => item.point);
                const own = pointsForColumnDay(column, date);
                return old.length ? [...old, ...own].sort((a, b) => compareRunId(a.run_id, b.run_id)) : own;
              };
              const needsRerun = (column: EntryColumn) => {
                const last = dayRuns(column).at(-1);
                return worksheetVoids.some(p => p.date === date && p.level === column.level
                  && (p.lot === column.lot || (!column.parallel && previousLots.has(`${p.level}|${p.lot}`)))
                  && p.void_requires_rerun && (!last || compareRunId(p.run_id, last.run_id) >= 0));
              };
              const { verdict, pendingLevels, filled, rejRules, warnRules } =
                entryDaySummary(mainColumns.map(dayRuns));
              const worst = mainColumns.some(needsRerun) ? 'rej' : verdict;
              const notes = dayNotes?.[date];
              const dayNote = notes?.find(Boolean) || dayPoints.find((p) => p.note)?.note || '';
              const isToday = date === todayStr;
              return (
                <tr key={date} className={rowClass(date, todayStr, worst === 'incomplete' ? 0 : filled, mainColumns.length)}>
                  <td><div>{Number(date.slice(8, 10))}</div>{isToday && <div><b>Hôm nay</b></div>}</td>
                  {entryColumns.map((column, columnIndex) => {
                    const runs = pointsForColumnDay(column, date);
                    const isTarget = jump?.date === date && jump.level === column.level && !column.parallel;
                    const previousRuns = column.parallel ? [] : oldDay?.levels.get(column.level) ?? [];
                    const slotKey = `${column.key}|${date}`;
                    const lastRun = runs[runs.length - 1];
                    // Mở sẵn ô chạy lại khi lần chạy cuối của mức
                    // này THUỘC một lần chạy đã bị loại — kể cả khi
                    // chính điểm này đạt và mức khác mới là mức vi
                    // phạm. `runRejectedBy` rỗng khi mức chưa có
                    // Mean/SD, nên không mở ô vô hạn cho mức đó.
                    const autoOpen = !!lastRun && (lastRun.runRejectedBy?.length ?? 0) > 0;
                    const extraOpen = extraRuns.has(slotKey) || autoOpen || needsRerun(column);
                    const showInput = canAddPoint && (!runs.length || extraOpen);
                    const showAddBtn = canAddPoint && runs.length > 0 && !extraOpen;
                    return (
                      <td key={column.key} ref={isTarget ? targetCell : null}
                        className={`num qc-run-cell${column.parallel ? ' qc-parallel-cell' : ''}`} data-has-qc={runs.length > 0 || undefined}>
                        <div className={`qc-run-grid${showAddBtn ? ' has-add-btn' : ''}`}>
                          {previousRuns.map(({ point, lot, mean, sd }) => {
                            const excluded = runExcludedNote(point), oldVerdict = entryVerdict(point);
                            return (
                              <div className="qc-run-slot prev-lot-slot" key={`previous:${lot}:${point.id}`} title={[`Lô cũ ${lot} · đã thay · chỉ đọc`, excluded].filter(Boolean).join(' · ')}>
                                <b className="qc-value-cell prev">{qcMeasurement(point.val, decimals)}</b>
                                <small>{zText(point, { mean, sd })} · {VERDICT_LABEL[oldVerdict]} · Lô {lot}</small>
                                {excluded && oldVerdict !== 'rej' && <small className="qc-exclusion">Lần bị loại</small>}
                              </div>
                            );
                          })}
                          {runs.map((p) => {
                            // Màu thể hiện kết luận riêng của điểm. Nét đứt và nhãn riêng giải thích
                            // vì sao điểm đạt hoặc cảnh báo vẫn bị loại khỏi thống kê của lần chạy.
                            const excluded = runExcludedNote(p);
                            const verdict = entryVerdict(p);
                            return (
                              <div className="qc-run-slot" key={p.id} title={excluded || undefined}>
                                <b ref={isTarget && jump.pointId === p.id ? targetPoint : null} tabIndex={-1}
                                  className={`qc-value-cell${verdict !== 'ok' ? ' ' + verdict : ''}${excluded ? ' run-excluded' : ''}`}>{qcMeasurement(p.val, decimals)}</b>
                                <small>{zText(p, column)} · {VERDICT_LABEL[verdict]}</small>
                                {excluded && verdict !== 'rej' && <small className="qc-exclusion">Lần bị loại</small>}
                              </div>
                            );
                          })}
                          {showInput && <RunSlot date={date} level={column.level} columnKey={column.key} columnOrder={columnIndex}
                            options={runOptions(column, date)} onCommit={async (raw, runId) => {
                            const result = await onCommitRun(column, date, runId, raw);
                            if (result.saved) setExtraRuns((s) => { const next = new Set(s); next.delete(slotKey); return next; });
                            return result;
                          }} />}
                        </div>
                        {showAddBtn && (
                          <button type="button" className="qc-add-run-btn" title="Thêm lần chạy bổ sung"
                            onClick={() => setExtraRuns((s) => new Set(s).add(slotKey))}>
                            <span className="qc-add-run-icon" aria-hidden="true">+</span><span className="qc-add-run-label">Thêm</span>
                          </button>
                        )}
                      </td>
                    );
                  })}
                  <td className="qc-staff-cell">{staff.length
                    ? staff.map((s, i) => <span key={s}>{i > 0 ? <span className="qc-staff-sep">/</span> : null}<span className="pill qc-staff" title={s}>{s}</span></span>)
                    : '—'}</td>
                  <td>{warnRules.join(', ') || '—'}</td>
                  <td>{rejRules.join(', ') || '—'}</td>
                  <td>{worst == null ? '—' : worst === 'rej'
                    ? <span className="tag rej" title={pendingLevels.length ? `${pendingLevels.join(', ')} có kết quả gần nhất thuộc lần chạy bị loại.` : 'Có điểm đã huỷ cần chạy lại QC.'}>R</span>
                    : worst === 'incomplete' ? <span className="tag none">Chưa đủ mức</span>
                    : worst === 'none' ? <span className="tag none">Chưa đánh giá</span>
                    : worst === 'warn' ? <span className="tag warn">W(A)</span> : <span className="tag ok">A</span>}</td>
                  <td>{!dayPoints.length && !notes?.length ? '—' : writable
                    ? <DayNote date={date} saved={dayNote} variants={notes && notes.length > 1 ? notes : undefined} onSave={onSaveNote} />
                    : (dayNote || '—')}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
});

/** Ô nhập một lần chạy trong bảng tháng,
 * commit khi mất focus. Chỉ xoá ô khi lưu thành công để giá trị vừa gõ không
 * bị mất nếu kỳ đã khoá hoặc mức không còn vận hành.
 * `data-focus-date`/`data-focus-column` cùng `handleSheetKeyDown` điều hướng
 * ArrowLeft/Right/Tab giữa các mức cùng ngày, ArrowUp/Down/Enter giữa các
 * ngày cùng mức; Enter xuống hàng dưới và quay vòng về đầu cột. */
function RunSlot({ date, level, columnKey, columnOrder, options, onCommit }: {
  date: string; level: number; columnKey: string; columnOrder: number;
  options: { next: string; previous: string[] };
  onCommit: (raw: string, runId: string) => Promise<{ saved: boolean; fieldError?: string }>;
}) {
  const [val, setVal] = useState('');
  const [selected, setSelected] = useState('');
  const [draftRun, setDraftRun] = useState('');
  const runId = options.previous.includes(selected) ? selected : options.next;
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const errorId = `qc-run-error-${date}-${columnOrder}`;
  return (
    <div className="qc-run-slot">
      {!!options.previous.length && <select className="qc-run-choice" aria-label={`Lần chạy mức ${level} ngày ${vnDate(date)}`}
        value={runId} disabled={saving || !!val} onChange={e => setSelected(e.target.value)}>
        <option value={options.next}>Lần mới nhất · {options.next}</option>
        {options.previous.map(id => <option key={id} value={id}>Bổ sung · {id}</option>)}
      </select>}
      <input className={val.trim() ? "qc-inline-input" : "qc-inline-input is-empty"} readOnly={saving} aria-busy={saving} type="text" inputMode="decimal" placeholder="--" value={val}
        aria-label={`Mức ${level} ngày ${vnDate(date)}`}
        aria-invalid={!!error || undefined} aria-describedby={error ? errorId : undefined}
        data-focus-date={date} data-focus-level={level} data-focus-column={columnKey} data-focus-column-order={columnOrder}
        onChange={(e) => { if (!val) setDraftRun(runId); setVal(e.target.value); setError(''); }}
        onBlur={async () => {
          if (saving || !val.trim()) return;
          setSaving(true);
          try {
            const result = await onCommit(val, draftRun);
            if (result.saved) { setVal(''); setSelected(''); }
            setError(result.fieldError || '');
          } catch {
            setError('Chưa xác nhận được kết quả lưu. Kiểm tra lại lần chạy trước khi nhập lại.');
          } finally {
            setSaving(false);
          }
        }}
        onKeyDown={handleSheetKeyDown} />
      {error && <p id={errorId} className="field-error" role="alert">{error}</p>}
    </div>
  );
}
