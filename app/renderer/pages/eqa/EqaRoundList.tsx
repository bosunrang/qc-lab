import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { EqaInstrumentSummary } from '../../../shared/qc-api';
import { ChevronDownIcon } from '../../components/BtnIcons';
import { vnDate } from '../../lib/format';
import { reportName, reviewLabels } from './EqaReportScopes';
import type { overviewRoundRows } from './overview-model';
import { roundLabel, RoundStatusTag } from './shared';
import { useEqaRead } from './useEqaRead';
import type { useEqaScope } from './useEqaScope';

interface ListProps {
  scope: ReturnType<typeof useEqaScope>;
  rows: ReturnType<typeof overviewRoundRows>;
  expanded?: string;
  onToggle: (id: string) => void;
  showCounts: boolean;
  revision: string;
  onReport: (roundId: string, machineId: string) => void;
  onView: (roundId: string, machineId: string) => void;
}

type Group = ListProps['rows'][number];

export function EqaRoundList({ rows, expanded, onToggle, ...props }: ListProps) {
  return <div className="eqa-table-wrap eqa-round-list">
    <table className={`eqa-table eqa-center-rest${props.showCounts ? ' has-counts' : ''}`}>
      <thead><tr>
        <th>Đợt</th><th className="eqa-round-date">Ngày báo cáo</th><th className="eqa-round-total">Kết quả</th>
        {props.showCounts ? <><th>Chấp nhận</th><th>Cảnh báo</th><th>Không chấp nhận</th></>
          : <><th>Phiếu tổng hợp</th><th>Phiếu theo máy</th></>}
      </tr></thead>
      <tbody>{rows.map(group => <RoundGroup key={group.round.id} {...props} group={group}
        expanded={expanded === group.round.id} onToggle={() => onToggle(expanded === group.round.id ? '' : group.round.id)} />)}</tbody>
    </table>
  </div>;
}

// Một lần đọc cho cả đợt. Chế độ kết quả chỉ cần mã mẫu của đợt mở.
// Khi xem phiếu, đọc thêm các dòng sắp lọt vào vùng nhìn thấy.
function useRoundSummary(id: string, revision: string, expanded: boolean, watch: boolean) {
  const row = useRef<HTMLTableRowElement>(null);
  const [visible, setVisible] = useState(expanded);
  useEffect(() => {
    if (!watch || visible || !row.current) return;
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) {
        setVisible(true);
        observer.disconnect();
      }
    }, { rootMargin: '100px' });
    observer.observe(row.current);
    return () => observer.disconnect();
  }, [watch, visible]);

  const active = expanded || (watch && visible);
  const read = useCallback(() => window.qcApi.getEqaRoundSummary(id), [id]);
  const view = useEqaRead(id + ':' + revision, read, active);
  const byMachine = useMemo(() => new Map(view.data?.machines.map(m => [m.instrument_id, m])), [view.data]);
  return { ...view, byMachine, row };
}

function RoundGroup({ scope, group, expanded, onToggle, showCounts, revision, onReport, onView }:
  Omit<ListProps, 'rows' | 'onToggle' | 'expanded'> & { group: Group; expanded: boolean; onToggle: () => void }) {
  const { round, machines, totals, multipleDates } = group;
  const summary = useRoundSummary(round.id, revision, expanded, !showCounts && round.status === 'open');
  const status = (id: string) => id ? summary.byMachine.get(id)?.review : summary.data?.review;
  const progress = summary.error ? 'Chưa tải được' : !summary.data ? '…'
    : machines.some(m => !status(m.instrument_id)) ? 'Chưa tải được'
    : `${machines.filter(m => status(m.instrument_id) === 'signed').length}/${machines.length} đã ký`;
  const date = multipleDates ? 'Nhiều ngày' : vnDate(machines[0].report_date, '—');
  const cancelled = round.status === 'cancelled';
  const reportLink = (id: string) => {
    const stage = status(id);
    return <button type="button" className="btn ghost sm eqa-report-link"
      onClick={event => { event.stopPropagation(); onReport(round.id, id); }}>
      <span className="sr-only">{reportName(scope, id)} · {roundLabel(round)} · </span>
      {stage ? reviewLabels[stage].label : summary.data || summary.error ? 'Chưa tải được' : 'Đang tải…'}
      <span aria-hidden="true">→</span>
    </button>;
  };

  return <>
    <tr ref={summary.row} className={'eqa-round-summary' + (expanded ? ' is-selected' : '')} onClick={onToggle}>
      <td>
        <button type="button" className="eqa-round-toggle" aria-expanded={expanded} title={roundLabel(round)}>
          <ChevronDownIcon />{round.round.replace(/^ĐỢT\s+/iu, 'Đợt ')}
        </button>
        <span className="eqa-round-short-date hint">{date}</span>
        {summary.error && (expanded || !showCounts) && <button type="button" className="btn ghost sm"
          onClick={event => { event.stopPropagation(); summary.retry(); }}>Thử lại</button>}
        {cancelled && <RoundStatusTag status={round.status} />}
      </td>
      <td className="eqa-round-date">{date}</td>
      <td className="eqa-round-total table-emphasis">{totals.total}</td>
      {showCounts ? <>
        <td>{totals.ok}</td>
        <td className={totals.warn ? 'eqa-round-warn' : 'hint'}>{totals.warn}</td>
        <td className={totals.rej ? 'eqa-round-rej' : 'hint'}>{totals.rej}</td>
      </> : cancelled ? <td colSpan={2}>—</td> : <>
        <td>{reportLink('')}</td>
        <td>{machines.length === 1 ? reportLink(machines[0].instrument_id) : <span className="hint">{progress}</span>}</td>
      </>}
    </tr>
    {expanded && <MachineRows summary={summary} group={group} showCounts={showCounts} onView={onView} reportLink={reportLink} />}
  </>;
}

function MachineRows({ summary, group: { round, machines, multipleDates }, showCounts, onView, reportLink }:
  Pick<ListProps, 'showCounts' | 'onView'> & { summary: ReturnType<typeof useRoundSummary>; group: Group; reportLink: (id: string) => React.ReactNode }) {
  return <>{machines.map(machine => {
    const id = machine.instrument_id;
    const codes = summary.byMachine.get(id)?.samples;
    const sample = codes?.length ? 'Mẫu ' + codes.join(', ') : summary.error ? 'Không tải được mẫu'
      : !summary.data ? 'Đang tải mẫu…' : '—';
    return <tr className="eqa-round-machine" key={id}><td colSpan={showCounts ? 6 : 5}>
      <div className="eqa-machine-line">
        <b><span aria-hidden="true">↳</span>{machine.instrument_name}</b>
        <span className="hint">{sample}{multipleDates && <span className="eqa-sub">{vnDate(machine.report_date, '—')}</span>}</span>
        <span className="hint">{showCounts ? `${machine.ok}/${machine.total} chấp nhận` : `${machine.total} kết quả`}</span>
        <div className="eqa-machine-status">{showCounts ? <Exceptions machine={machine} />
          : round.status === 'open' ? reportLink(id) : '—'}</div>
        <button type="button" className="btn ghost sm" title={`Xem ${machine.instrument_name} · ${roundLabel(round)}`}
          onClick={() => onView(round.id, id)}>Xem</button>
      </div>
    </td></tr>;
  })}</>;
}

function Exceptions({ machine: { warn, rej } }: { machine: EqaInstrumentSummary }) {
  if (!warn && !rej) return <span className="hint">—</span>;
  return <>
    {warn > 0 && <span className="eqa-round-warn">{warn} cảnh báo</span>}
    {rej > 0 && <span className="eqa-round-rej">{rej} không chấp nhận</span>}
  </>;
}
