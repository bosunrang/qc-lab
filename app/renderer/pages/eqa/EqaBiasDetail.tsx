import { teaDisplay } from './tea-display';
import { useMemo, useState } from 'react';
import type { EqaSeriesView } from '../../../shared/qc-api';
import { createEqaSourceLookup } from '../../../main/domain/eqa/report-source';
import { DateField } from '../../components/DateField';
import { vnDate } from '../../lib/format';
import { EqaSeriesChart } from './EqaSeriesChart';
import { ClassTag, numText, pctText, rawNum } from './shared';
import { aroundEvent, biasStats, pairedMachines, type AssaySeries } from './advanced-model';

const percent = (n: number | null) => pctText(n, 2);

function chartPoints(item: AssaySeries): EqaSeriesView['points'] {
  const sources = new Map<string, ReturnType<typeof createEqaSourceLookup>>();
  return item.samples.map(({ view, row: r }) => {
    const lookup = sources.get(view.round.id) ?? createEqaSourceLookup(view);
    sources.set(view.round.id, lookup);
    return {
      result_id: r.id, round_id: view.round.id, program_id: view.round.program_id, program_name: view.round.program_name,
      year: view.round.year, round: view.round.round, sample: r.sample,
      report_date: lookup(r.instrument_id, r.sample).report_date,
      result: r.result, assigned: r.assigned, unit: r.unit, tea_note: r.tea_note, z: r.z_official, class: r.class, pct: r.pct, assigned_check: r.assigned_check,
      provider_check: r.provider_check, warnings: r.warnings, tea_pct: r.tea_pct, within_tea: r.within_tea, j: r.trend?.j ?? 0,
      signals: r.trend?.signals ?? [], unsuccessful: r.trend?.unsuccessful ?? false,
    };
  });
}

function BiasTable({ title, rows, paired = false }: {
  title: string; rows: { name: string; stats: ReturnType<typeof biasStats>; total?: number }[]; paired?: boolean;
}) {
  return <div className="eqa-table-wrap"><table className="eqa-table eqa-center-rest" aria-label={title}>
    <thead><tr><th>{paired ? 'Máy' : 'Phạm vi'}</th><th>{paired ? 'Mẫu ghép / tổng mẫu' : 'Mẫu tính được / tổng'}</th><th>Lệch trung bình</th><th>Lệch tuyệt đối trung bình</th><th>Cảnh báo</th><th>Không chấp nhận</th></tr></thead>
    <tbody>{rows.map(({ name, stats: s, total }, i) => <tr key={i}><td>{name}</td><td>{s.valid}/{total ?? s.count}</td><td>{percent(s.mean)}</td>
      <td>{percent(s.absolute)}</td><td>{s.warn}</td><td>{s.rej}</td></tr>)}</tbody>
  </table></div>;
}

function MachineComparison({ item, pair }: { item: AssaySeries; pair: ReturnType<typeof pairedMachines>[number] }) {
  const { other, left, right, details } = pair;
  const bias = (samples: AssaySeries['samples']) => samples.length > 1 ? `${samples.length} mẫu` : samples.length ? teaDisplay(samples[0].row).deviation : '—';
  return <div className="eqa-machine-comparison">
    {left.count ? <BiasTable paired title={`So sánh với ${other.machine}`} rows={[
      { name: item.machine, stats: left, total: item.samples.length },
      { name: other.machine, stats: right, total: other.samples.length },
    ]} /> : <p className="eqa-note">{other.machine} chưa có cặp mẫu đủ dữ liệu.</p>}
    <details className="eqa-details">
      <summary>Chi tiết ghép mẫu với {other.machine}</summary>
      <div className="eqa-table-wrap"><table className="eqa-table eqa-center-rest" aria-label={`Chi tiết ghép mẫu với ${other.machine}`}>
        <thead><tr><th>Đợt</th><th>Mã mẫu</th><th>Độ lệch · {item.machine}</th><th>Độ lệch · {other.machine}</th><th>Đối chiếu</th></tr></thead>
        <tbody>{details.map(({ round, code, left: a, right: b, reason }, i) => <tr key={i}>
          <td>{round.round}</td><td>{code || '—'}</td><td>{bias(a)}</td><td>{bias(b)}</td>
          <td>{reason || <span className="tag ok">Đã ghép</span>}</td>
        </tr>)}</tbody>
      </table></div>
    </details>
  </div>;
}

export function EqaBiasDetail({ item, series, selected, onPoint }: {
  item: AssaySeries; series: AssaySeries[]; selected: string; onPoint: (id: string) => void;
}) {
  const [event, setEvent] = useState('hiệu chuẩn');
  const [day, setDay] = useState('');
  const stats = useMemo(() => biasStats(item.samples), [item]);
  const points = useMemo(() => chartPoints(item), [item]);
  const index = points.findIndex(p => p.result_id === selected);
  const point = points[index];
  const pairs = useMemo(() => pairedMachines(item, series), [item, series]);
  const diff = day ? aroundEvent(item, day) : null;
  return <>
    <section className="panel eqa-series-chart-panel" data-analysis-section="bias">
      <div className="panel-head table-title"><h2>Độ lệch theo đợt (Bias %)</h2>
        <div className="eqa-sample-step" role="group" aria-label="Chuyển mẫu ngoại kiểm">
          <button type="button" className="btn ghost sm" aria-label="Mẫu trước" title="Mẫu trước" disabled={index <= 0} onClick={() => onPoint(points[index - 1].result_id)}>‹</button>
          <span>Mẫu {index + 1} / {points.length}</span>
          <button type="button" className="btn ghost sm" aria-label="Mẫu sau" title="Mẫu sau" disabled={index >= points.length - 1} onClick={() => onPoint(points[index + 1].result_id)}>›</button>
        </div>
      </div>
      <div className="eqa-section-body">
        <dl className="eqa-bias-stats" aria-label="Độ lệch cả năm">
          <div><dt>Mẫu tính được</dt><dd>{stats.valid}/{stats.count}</dd></div>
          <div><dt>Lệch trung bình</dt><dd>{percent(stats.mean)}</dd></div>
          <div><dt>Lệch tuyệt đối TB</dt><dd>{percent(stats.absolute)}</dd></div>
          <div><dt>Cảnh báo</dt><dd data-tone={stats.warn ? 'warn' : undefined}>{stats.warn}</dd></div>
          <div><dt>Không chấp nhận</dt><dd data-tone={stats.rej ? 'rej' : undefined}>{stats.rej}</dd></div>
        </dl>
        <EqaSeriesChart mode="pct" config={item.samples[0].view.config} points={points} selectedId={selected} onSelect={p => onPoint(p.result_id)}>
          {point && <strong>{point.round}{point.sample && ` · Mẫu ${point.sample}`} · z = {numText(point.z)} · Độ lệch {teaDisplay(point).deviation}</strong>}
        </EqaSeriesChart>
        {point && <div className="eqa-analysis-point" aria-live="polite">
          <ClassTag cls={point.class} />
          <span>Kết quả <b>{rawNum(point.result)} {point.unit}</b></span>
          <span>Ấn định <b>{rawNum(point.assigned)} {point.unit}</b></span>
          <span>TEa nội bộ <b>{point.tea_pct === null ? point.tea_note || 'Chưa khai' : teaDisplay(point).limit}</b>
            {point.tea_pct !== null && (point.within_tea === null ? ' · Chưa đủ dữ liệu' : point.within_tea ? ' · Trong TEa' : ' · Vượt TEa')}</span>
          <span>Ngày báo cáo <b>{vnDate(point.report_date, '—')}</b></span>
        </div>}
        <details className="eqa-details"><summary>Cách tính và đối chiếu TEa</summary>
          <p className="eqa-note">Độ lệch = (kết quả − giá trị ấn định) / |giá trị ấn định| × 100%. Mỗi mẫu tính được có trọng số như nhau. Màu điểm đối chiếu TEa nội bộ. Số cảnh báo và không chấp nhận theo xếp loại ngoại kiểm.</p>
        </details>
      </div>
    </section>
    <section className="panel" data-analysis-section="machines">
      <div className="panel-head table-title"><h2>So sánh giữa các máy</h2></div>
      <div className="eqa-section-body">
        {!pairs.length ? <p className="eqa-note">{!item.unit ? 'Báo cáo thiếu đơn vị nên chưa thể so sánh giữa các máy.'
          : !item.analyte ? 'Xét nghiệm chưa liên kết với danh mục chung nên chưa thể so sánh giữa các máy.'
          : 'Trong năm này, chưa có máy khác báo cáo cùng xét nghiệm và đơn vị.'}</p> : <>
          <p className="eqa-note">Chỉ ghép các mẫu cùng đợt, trùng mã và có độ lệch trên cả hai máy. Mỗi mã chỉ được xuất hiện một lần trên mỗi máy trong đợt. Tổng mẫu và giá trị ấn định lấy theo báo cáo của từng máy.</p>
          {pairs.map(pair => <MachineComparison key={pair.other.key} item={item} pair={pair} />)}
        </>}
      </div>
    </section>
    <section className="panel" data-analysis-section="event">
      <div className="panel-head table-title"><h2>Trước và sau {event}</h2></div>
      <div className="eqa-section-body">
        <div className="eqa-filters">
          <div className="field"><label htmlFor="eqa-event">Sự kiện</label>
            <select id="eqa-event" value={event} onChange={e => { setEvent(e.target.value); setDay(''); }}>
              <option value="hiệu chuẩn">Hiệu chuẩn</option><option value="thay lô hoá chất">Thay lô hoá chất</option>
            </select></div>
          <DateField label="Ngày sự kiện" value={day} onChange={setDay} />
        </div>
        <p className="eqa-note">Chọn mốc để đối chiếu theo ngày chạy mẫu trên lịch ngoại kiểm. Mốc chỉ dùng cho lần xem này. Chênh lệch giữa hai giai đoạn chưa xác định nguyên nhân.</p>
        {diff && <>
          <BiasTable title="Đối chiếu trước và sau" rows={[{ name: 'Trước', stats: diff.before }, { name: 'Sau', stats: diff.after }]} />
          <p className="eqa-note">Đã loại {diff.missing} mẫu thiếu ngày chạy rõ ràng và {diff.sameDay} mẫu cùng ngày sự kiện.
            {(!diff.before.valid || !diff.after.valid) && ' Chưa đủ dữ liệu ở cả hai giai đoạn để so sánh.'}</p>
        </>}
      </div>
    </section>
  </>;
}
