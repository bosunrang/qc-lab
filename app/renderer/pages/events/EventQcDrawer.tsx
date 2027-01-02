import { useEffect, useMemo, useState } from 'react';
import type { HistoryQcPointView, InstrumentEventRow, Test } from '../../../shared/qc-api';
import { afterRunText, eventLotText, INSTRUMENT_EVENT_LABEL, runNumber } from '../../../main/domain/instrument-events';
import { effectiveTeaCatalog } from '../../../main/domain/tea-suggest';
import { EmptyState } from '../../components/EmptyState';
import { LoadNotice, RefreshNotice } from '../../components/LoadNotice';
import { Modal } from '../../components/Modal';
import { SearchSelect } from '../../components/SearchSelect';
import { vnDate } from '../../lib/format';
import { historyQcConclusion } from '../../lib/history-qc-conclusion';
import { SUMMARY_TABLES, useCatalog } from '../../lib/useCatalog';
import { useStoreInvalidation } from '../../lib/useStoreInvalidation';
import { qcMeasurement, qcZText } from '../../lib/westgard-view';
import { useManageStore } from '../../store/manage-store';
import { compareEventQc, eventPeriod, eventQcRows } from '../../view-models/event-qc';
import { useConfigPagination } from '../manage/shared';

type Props = {
  event: InstrumentEventRow; scope: InstrumentEventRow['tests']; tests: Test[];
  today: string; onClose: () => void;
};

function numberText(value: number | null, decimals: number, delta = false) {
  if (value === null) return '—';
  const text = value.toFixed(Math.max(decimals, 2));
  if (Number(text) === 0) return text.replace('-', '');
  return delta && Number(text) > 0 ? '+' + text : text;
}

function Comparison({ event, today, test }: { event: InstrumentEventRow; today: string; test: Test }) {
  const [loaded, setLoaded] = useState<{ history: HistoryQcPointView[]; dayRuns?: string[] }>();
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  const reload = () => setRevision(n => n + 1);
  useStoreInvalidation([...SUMMARY_TABLES, 'rule_config_history'], test.id, reload);
  useEffect(() => {
    let current = true;
    setError('');
    setLoaded(undefined);
    // Lịch sử chỉ có điểm còn hiệu lực; thứ tự lần chạy phải đếm cả lần đã huỷ.
    void Promise.all([
      window.qcApi.listEntryHistoryPoints(test.id),
      window.qcApi.listInstrumentEvents({ testId: test.id, from: event.event_date, to: event.event_date }),
    ]).then(([history, events]) => {
      if (current) setLoaded({ history, dayRuns: events.find(item => item.id === event.id)?.day_runs });
    }).catch(err => {
      if (current) setError(err instanceof Error ? err.message : String(err));
    });
    return () => { current = false; };
  }, [test.id, event.id, event.event_date, revision]);
  const groups = useMemo(() => loaded && compareEventQc(loaded.history, { ...event, day_runs: loaded.dayRuns }, today), [loaded, event, today]);
  if (!groups) return <LoadNotice state={error ? 'error' : 'loading'} what="điểm QC" error={error} onRetry={reload} />;
  if (!groups.length) return <EmptyState title="Chưa có điểm QC trong khoảng này" />;
  const decimals = test.decimal_places;
  return <>
    <section className="event-qc-block event-qc-overview">
      <div className="event-qc-table">
        <table aria-label="Thay đổi Mean và Z-score">
          <thead><tr>
            <th>Mức / Lô QC</th>
            <th title="Số điểm QC được chấp nhận trước và sau sự kiện">n trước / sau</th>
            <th title="Trung bình các giá trị QC được chấp nhận trước sự kiện">Mean trước</th>
            <th title="Trung bình các giá trị QC được chấp nhận sau sự kiện">Mean sau</th>
            <th title="Mean sau trừ Mean trước. Dấu — khi thiếu dữ liệu.">Δ Mean</th>
            <th title="Z-score trung bình của các điểm được chấp nhận trước sự kiện">Z TB trước</th>
            <th title="Z-score trung bình của các điểm được chấp nhận sau sự kiện">Z TB sau</th>
            <th title="Z trung bình sau trừ Z trung bình trước. Dấu — khi thiếu dữ liệu hoặc đổi dải.">Δ Z TB</th>
          </tr></thead>
          <tbody>{groups.map(g => <tr key={g.key}>
            <td><b>Mức {g.level}</b><div className="hint">{g.lot || 'Chưa rõ lô'}</div></td>
            <td>{g.left.n} / {g.right.n}</td>
            <td>{numberText(g.left.mean, decimals)}</td><td>{numberText(g.right.mean, decimals)}</td>
            <td><b>{numberText(g.deltaMean, decimals, true)}</b></td>
            <td>{qcZText(g.left.z)}</td><td>{qcZText(g.right.z)}</td>
            <td><b>{qcZText(g.deltaZ, 's')}</b>{g.changed && <div className="hint" title="Mean đích hoặc SD đã thay đổi nên không tính Δ Z.">Đổi dải</div>}</td>
          </tr>)}</tbody>
        </table>
      </div>
    </section>
    <PointList groups={groups} decimals={decimals} unit={test.unit} />
  </>;
}

function PointList({ groups, decimals, unit }: {
  groups: ReturnType<typeof compareEventQc>; decimals: number; unit: string;
}) {
  const [all, setAll] = useState(false);
  const [level, setLevel] = useState('');
  const levels = [...new Set(groups.map(g => g.level))];
  const points = useMemo(() => eventQcRows(groups, level ? Number(level) : null, all), [groups, level, all]);
  const list = useConfigPagination(points, 'điểm', 'Phân trang điểm QC', JSON.stringify([all, level]), 10);
  return (
    <section className="event-qc-block event-qc-points">
      <div className="event-chart-summary">
        <h3>Điểm QC{unit && ' (' + unit + ')'}</h3>
        <select aria-label="Lọc mức QC" value={level} onChange={e => setLevel(e.target.value)}>
          <option value="">Tất cả mức</option>
          {levels.map(n => <option key={n} value={n}>Mức {n}</option>)}
        </select>
        <div className="dayseg" role="group" aria-label="Phạm vi điểm QC">
          <button type="button" className={!all ? 'on' : ''} aria-pressed={!all} onClick={() => setAll(false)}>Gần sự kiện nhất</button>
          <button type="button" className={all ? 'on' : ''} aria-pressed={all} onClick={() => setAll(true)}>Tất cả</button>
        </div>
      </div>
      <div className="event-qc-frame">
        <div className="event-qc-table" ref={list.scrollRef}>
          <table aria-label="Điểm QC trước và sau sự kiện">
            <thead><tr><th>Mức / Lô QC</th><th>Thời điểm</th><th>Ngày / Lần chạy</th><th>Giá trị</th><th>Mean đích</th><th>SD</th><th>Z</th><th>Kết luận QC</th></tr></thead>
            <tbody>{(all ? list.rows : points).map(({ point, target, before }) => {
              const verdict = historyQcConclusion(point);
              const run = runNumber({ date:point.date, runId:point.run_id });
              return <tr key={point.id}>
                <td><b>Mức {point.level}</b><div className="hint">{point.lot || 'Chưa rõ lô'}</div></td>
                <td>{before ? 'Trước' : 'Sau'}</td>
                <td>{vnDate(point.date)}<div className="hint">{run === null ? point.run_id : 'Lần ' + run}</div></td>
                <td><b>{qcMeasurement(point.val, decimals)}</b></td>
                <td>{target.key ? qcMeasurement(target.mean, decimals) : '—'}</td>
                <td>{target.key ? qcMeasurement(target.sd, decimals) : '—'}</td>
                <td>{qcZText(target.z, 's')}</td>
                <td><span className={'tag ' + verdict.tone} title={verdict.title}>{verdict.label}</span>
                  {verdict.details.map(reason => <div key={reason} className="hint">{reason}</div>)}</td>
              </tr>;
            })}</tbody>
          </table>
        </div>
        {all && list.footer}
      </div>
    </section>
  );
}

export function EventQcDrawer({ event, scope, tests, today, onClose }: Props) {
  const [id, setId] = useState('');
  const catalog = useCatalog(['teaRefs']);
  const refs = useManageStore(s => s.teaRefs);
  const byId = useMemo(() => new Map(tests.map(test => [test.id, test])), [tests]);
  // Tra mã từ danh mục, không chạy tổng hợp QC toàn máy chỉ để tìm xét nghiệm.
  const options = useMemo(() => {
    const codes = new Map(effectiveTeaCatalog(refs).map(item => [item.id, item.abbr]));
    return scope.map(item => {
      const test = byId.get(item.id);
      const keywords = test && (test.abbreviation?.trim() || codes.get(test.tea_ref_key));
      return { value: item.id, label: item.name, keywords };
    });
  }, [scope, byId, refs]);
  const selected = scope.find(t => t.id === id) ?? scope[0];
  const test = selected && byId.get(selected.id);
  const { from, to } = eventPeriod(event.event_date, today);
  const subtitle = [event.instrument_name, INSTRUMENT_EVENT_LABEL[event.kind], eventLotText(event),
    vnDate(event.event_date), afterRunText(event.after_run)].filter(Boolean).join(' · ');
  return <Modal title="Đối chiếu QC trước và sau sự kiện" subtitle={<span className="hint">{subtitle}</span>}
    placement="right" size="lg" className="event-drawer" guardUnsaved={false} onClose={onClose}
    footer={<button className="btn ghost" type="button" onClick={onClose}>Đóng</button>}>
    {!selected ? <EmptyState title="Máy chưa có xét nghiệm" /> : <div className="event-qc-view">
      <RefreshNotice error={catalog.error} what="mã viết tắt xét nghiệm" onRetry={catalog.retry} />
      <div className="event-chart-summary">
        <div>
          <h3>Thay đổi theo mức và lô QC{test?.unit && ' (' + test.unit + ')'}</h3>
          <div className="hint">{vnDate(from)} – {vnDate(to)} · {scope.length} xét nghiệm</div>
        </div>
        <SearchSelect ariaLabel="Tìm xét nghiệm" subject="xét nghiệm" placeholder="Tìm xét nghiệm…"
          options={options} value={selected.id} onChange={setId} />
      </div>
      {test ? <Comparison key={test.id} event={event} today={today} test={test} />
        : <EmptyState title="Xét nghiệm không còn trong danh mục" />}
    </div>}
  </Modal>;
}
