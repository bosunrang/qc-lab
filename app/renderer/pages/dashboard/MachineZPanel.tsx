import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { MachineQcPoint, TestSummary } from '../../../shared/qc-api';
import { DateField } from '../../components/DateField';
import { EmptyState } from '../../components/EmptyState';
import { RowActionButton } from '../../components/RowActionButton';
import { SearchSelect } from '../../components/SearchSelect';
import { useFocusTrap } from '../../components/useFocusTrap';
import { qcZText } from '../../lib/westgard-view';
import { machineRuns, machineZCapacity, machineZGroups } from './machine-z';
import type { DashboardDevice } from '../../view-models/dashboard-view-model';

interface MachineProps {
  device: DashboardDevice;
  today: string;
  canOpenEntry: boolean;
}

/** Mã tự sinh `ngày-số` chỉ cần số lần vì ngày đã chọn ở trên. Mã LIS giữ nguyên. */
const runName = (run: string, date: string) => {
  const ordinal = run.startsWith(date + '-') ? run.slice(date.length + 1) : '';
  return /^[0-9]+$/.test(ordinal) ? 'Lần ' + ordinal : run || 'Không có mã';
};
const levelText = (point?: MachineQcPoint) => !point ? '—' : point.z == null ? 'Thiếu Mean/SD' : qcZText(point.z, 'SD');
const limit = 5;
const ticks = [3, 2, 0, -2, -3];
const position = (z: number) => 50 - Math.max(-limit, Math.min(limit, z)) * 50 / limit;

// Chia vùng vẽ thành số nhóm nguyên để không cắt đôi các mức của cùng xét nghiệm.
function useChartWindow(count: number, levelCount: number, expanded: boolean, inspected: number) {
  const scroll = useRef<HTMLDivElement>(null);
  const axis = useRef<HTMLDivElement>(null);
  const [first, setFirst] = useState(0);
  const [capacity, setCapacity] = useState(count);
  const dense = count >= 10;
  useLayoutEffect(() => {
    const el = scroll.current;
    const labels = axis.current;
    if (!el || !labels) return;
    const measure = () => {
      const available = el.clientWidth - labels.offsetWidth;
      if (available <= 0) return;
      setCapacity(machineZCapacity(available, count, levelCount, expanded));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [count, levelCount, expanded]);
  const start = Math.max(0, Math.min(first, count - capacity));
  const end = start + capacity;
  function groupWidth() {
    return scroll.current?.querySelector('.mz-test')?.getBoundingClientRect().width ?? 0;
  }
  function move(index: number) {
    if (scroll.current) scroll.current.scrollLeft = Math.max(0, Math.min(count - capacity, index)) * groupWidth();
  }
  function track() {
    const width = groupWidth();
    if (scroll.current && width) setFirst(Math.round(scroll.current.scrollLeft / width));
  }
  // Khi bề rộng thay đổi, giữ nhóm đang xem trong vùng vẽ sau khi chia lại cột.
  const previous = useRef(capacity);
  useLayoutEffect(() => {
    if (previous.current === capacity) return;
    const anchor = inspected >= first && inspected < first + previous.current ? inspected : first;
    previous.current = capacity;
    const next = Math.min(Math.max(0, count - capacity), Math.max(first, anchor - capacity + 1));
    if (scroll.current) scroll.current.scrollLeft = next * groupWidth();
    setFirst(next);
  }, [capacity, count, first, inspected]);
  return { scroll, axis, dense, start, end, capacity, move, track };
}

function ZChart({ data, date, onOpen, expanded }: {
  date: string;
  data: ReturnType<typeof machineZGroups>;
  expanded: boolean;
  onOpen?: (test: TestSummary) => void;
}) {
  const { groups, levels } = data;
  const [inspected, setInspected] = useState(0);
  const view = useChartWindow(groups.length, levels.length, expanded, inspected);
  const current = inspected >= view.start && inspected < view.end ? inspected : view.start;
  const selected = groups[current];
  if (!selected) return <EmptyState size="compact" title="Không có kết quả QC trong lần chạy này" />;
  function jumpTo(testId: string) {
    const index = groups.findIndex(row => row.test.testId === testId);
    if (index < 0) return;
    setInspected(index);
    if (index < view.start || index >= view.end) view.move(index - Math.floor(view.capacity / 2));
  }
  const over = groups.some(group => [...group.levels.values()].some(p => p.z != null && Math.abs(p.z) > limit));
  return <>
    <div className="mz-key">
      {levels.map(level => <span key={level} title={'Mức ' + level}><i data-level={level} />{view.dense ? 'M' : 'Mức '}{level}</span>)}
      {groups.length > view.capacity && <div className="mz-nav" role="group" aria-label="Duyệt xét nghiệm">
        <RowActionButton kind="previous" label="Nhóm xét nghiệm trước" disabled={!view.start}
          onClick={() => view.move(view.start - view.capacity)} />
        <span>XN {view.start + 1}–{view.end} / {groups.length}</span>
        <RowActionButton kind="next" label="Nhóm xét nghiệm tiếp theo" disabled={view.end === groups.length}
          onClick={() => view.move(view.end)} />
      </div>}
      {view.dense ? <SearchSelect ariaLabel="Tìm xét nghiệm trên biểu đồ Z-score" placeholder="Tìm xét nghiệm" value="" onChange={jumpTo}
          options={groups.map(({ test }) => ({
            value: test.testId, label: test.testName, keywords: test.testAbbreviation,
            detail: test.testAbbreviation && test.testAbbreviation !== test.testName ? test.testAbbreviation : undefined,
          }))} /> :
        <span className="hint">{groups.length} xét nghiệm{onOpen && <span> · Chọn tên để mở Levey-Jennings</span>}</span>}
    </div>
    <div className="mz-scroll" data-dense={view.dense} ref={view.scroll} onScroll={view.track}
      style={{ gridAutoColumns: 'calc((100% - var(--space-14)) / ' + view.capacity + ')' }}>
      <div className="mz-axis" ref={view.axis} aria-hidden="true">
        <div>{ticks.map(value => <span key={value} style={{ top: position(value) + '%' }}>
          {value > 0 ? '+' : ''}{value} SD
        </span>)}</div>
      </div>
      <div className="mz-guides" style={{ gridColumn: '2 / span ' + groups.length }} aria-hidden="true">
        {ticks.map(value => <span key={value} className="mz-guide" data-sd={Math.abs(value)}
          style={{ top: position(value) + '%' }} />)}
      </div>
      {groups.map(({ test, label, levels: points, runId }, index) => {
        const values = levels.map(level => 'M' + level + ' ' + levelText(points.get(level)));
        const description = test.testName + ' · ' + runName(runId, date) + ' · ' + values.join(', ');
        return <button key={test.testId} type="button" className="mz-test" style={{ gridColumn: index + 2 }}
          data-inspected={view.dense && index === current}
          onFocus={() => setInspected(index)}
          onMouseMove={event => {
            // Khi menu tìm kiếm đóng, cột nằm dưới con trỏ không được thay thế kết quả vừa chọn.
            if (event.movementX || event.movementY) setInspected(index);
          }}
          onKeyDown={event => {
            const next = event.key === 'Home' ? 0 : event.key === 'End' ? groups.length - 1
              : event.key === 'ArrowRight' ? index + 1 : event.key === 'ArrowLeft' ? index - 1 : null;
            if (next === null) return;
            event.preventDefault();
            view.scroll.current?.querySelectorAll<HTMLButtonElement>('.mz-test')[next]?.focus();
          }}
          onClick={() => onOpen ? onOpen(test) : setInspected(index)}
          title={description} aria-label={description + (onOpen ? ' · Mở Levey-Jennings' : '')}>
          <span className="mz-bars" aria-hidden="true">
            {levels.map(level => {
              const z = points.get(level)?.z;
              return <span className="mz-slot" key={level}>
                {z != null && <i data-level={level} data-end={z > limit ? 'high' : z < -limit ? 'low' : z === 0 ? 'zero' : undefined}
                  style={{ top: Math.min(50, position(z)) + '%', height: Math.abs(position(z) - 50) + '%' }} />}
              </span>;
            })}
          </span>
          <span className="mz-name">{label}</span>
        </button>;
      })}
    </div>
    <div className="mz-values" aria-live="polite">
      <strong>{selected.test.testName} · {runName(selected.runId, date)}</strong>
      {levels.map(level => {
        const point = selected.levels.get(level);
        return <span key={level}><i data-level={level} />M{level} {levelText(point)}</span>;
      })}
    </div>
    {over && <p className="hint">Mũi tên đánh dấu cột vượt ±5 SD. Xem giá trị đầy đủ ở dòng chi tiết.</p>}
  </>;
}

export function MachineZPanel({ device, today, canOpenEntry }: MachineProps) {
  const navigate = useNavigate();
  const panel = useRef<HTMLElement>(null);
  const [expanded, setExpanded] = useState(false);
  useFocusTrap(expanded, () => setExpanded(false), panel);
  const zoomLabel = (expanded ? 'Thu nhỏ' : 'Phóng to') + ' biểu đồ Z-score';
  const [day, setDay] = useState<string | null>(null);
  const [run, setRun] = useState<string | null>(null);
  const [retry, setRetry] = useState(0);
  const { id: machine, chartTests: members } = device;
  const date = day ?? (device.latest || today);
  const [result, setResult] = useState<{ members: TestSummary[]; date: string; points: MachineQcPoint[]; error?: string }>();
  useEffect(() => {
    if (!date) return;
    let current = true;
    setResult(undefined);
    void window.qcApi.getMachineQcDay(machine, date).then(points => {
      if (current) setResult({ members, date, points });
    }).catch(() => {
      if (current) setResult({ members, date, points: [], error: 'Không tải được điểm QC của máy.' });
    });
    return () => { current = false; };
  }, [machine, date, members, retry]);

  const loaded = result?.members === members && result.date === date;
  const points = loaded ? result.points : [];
  const runs = machineRuns(points);
  const error = loaded ? result.error : '';
  return <section className="panel mz-panel" ref={panel} data-expanded={expanded} aria-label="Z-score theo máy"
    role={expanded ? 'dialog' : undefined} aria-modal={expanded || undefined}>
    <div className="panel-head">
      <h2 className="panel-title" title={device.name}>Z-score · {device.name}</h2>
      <div className="mz-fields">
        <DateField ariaLabel="Ngày QC theo máy" value={date} onChange={value => { setDay(value); setRun(null); }} />
        <select aria-label="Lần chạy theo máy" value={run === null ? '' : 'r:' + run}
          disabled={!runs.length && run === null} onChange={event => setRun(event.target.value ? event.target.value.slice(2) : null)}>
          <option value="">Gần nhất từng xét nghiệm</option>
          {run !== null && !runs.includes(run) && <option value={'r:' + run}>{runName(run, date)} · Không còn dữ liệu</option>}
          {runs.map(id => <option value={'r:' + id} key={id}>{runName(id, date)}</option>)}
        </select>
      </div>
      <button type="button" className="btn ghost mz-zoom" title={zoomLabel} aria-label={zoomLabel}
        onClick={() => setExpanded(value => !value)}>
        <svg className="btn-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d={expanded ? 'M9 3v6H3m12-6v6h6M3 15h6v6m6 0v-6h6' : 'M3 9V3h6m6 0h6v6M3 15v6h6m6 0h6v-6'} />
        </svg>
        <span>{expanded ? 'Thu nhỏ' : 'Phóng to'}</span>
      </button>
    </div>
    <div className="mz-body">
      {error ? <EmptyState size="compact" title={error} action={<button type="button" className="btn ghost sm"
        onClick={() => setRetry(n => n + 1)}>Thử lại</button>} />
        : !date ? <EmptyState size="compact" title="Chọn ngày QC" />
        : !loaded ? <div role="status" className="hint">Đang tải kết quả QC…</div>
        : !points.length ? <EmptyState size="compact" title="Chưa có kết quả QC của lô đang dùng trong ngày này" />
        : <ZChart key={JSON.stringify([date, run])} date={date} expanded={expanded} data={machineZGroups(members, points, run)} onOpen={canOpenEntry
          ? test => navigate('/entry', { state: { testId: test.testId, chartDate: date } })
          : undefined} />}
    </div>
  </section>;
}
