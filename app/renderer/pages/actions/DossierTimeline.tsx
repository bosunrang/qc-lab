// Dòng thời gian tổng thể ở bước Phê duyệt & lịch sử; bằng chứng của từng
// lần QC vẫn mở tại mốc tương ứng. Nhật ký chi tiết giữ nguyên để tra cứu.
import { useMemo, useState, type ReactNode } from 'react';
import { ChevronDownIcon } from '../../components/BtnIcons';
import type { NceDossierView } from '../../../shared/qc-api';
import { nceHistory, nceReviewTimeline, nceRunText, type NceHistoryItem } from '../../../main/domain/nce/presentation';
import { dateText, Facts, timeText, RUN_ROLE_LABEL, runPoints, SnapshotTable } from './shared';

type DossierRun = NceDossierView['runs'][number];

/** Một lần chạy QC: số mức đạt/bị loại và bảng điểm đã chụp của hồ sơ. */
function QcRunDetails({ run, head }: { run: DossierRun; head: ReactNode }) {
  const points = runPoints(run);
  const rejected = points.filter((point) => !point.voided && point.verdict === 'rej').length;
  const accepted = points.filter((point) => !point.voided && point.verdict === 'ok').length;
  return <details className="nce-run">
    <summary>{head}<span className="nce-run-counts">{accepted > 0 && <span className="tag ok">{accepted} đạt</span>}{rejected > 0 && <span className="tag rej">{rejected} bị loại</span>}</span><span className="nce-run-chevron" aria-hidden="true"><ChevronDownIcon /></span></summary>
    <div className="nce-run-body"><SnapshotTable points={points} /></div>
  </details>;
}

export function QcRunItem({ run, label = RUN_ROLE_LABEL[run.role] }: { run: DossierRun; label?: string }) {
  const head = <>
    <time dateTime={run.date}>{dateText(run.date)}</time>
    <span className="nce-timeline-text">
      <b>{label}</b>
      {run.run_id && <small title={run.run_id}>lần {nceRunText({ date: run.date, runId: run.run_id })}</small>}
    </span>
  </>;
  return <li className="has-run"><QcRunDetails run={run} head={head} /></li>;
}

const RECENT_EVENTS = 5;

function ReviewEvent({ row, decision }: { row: ReturnType<typeof nceReviewTimeline>[number]; decision?: NceHistoryItem }) {
  const { entry, run } = row;
  const when = <time dateTime={entry.at}>{entry.dateOnly ? <span aria-label="Chỉ ghi nhận ngày">—</span> : timeText(entry.at).split(' ')[0]}</time>;
  const label = <b>{entry.label || (run && RUN_ROLE_LABEL[run.role])}</b>;
  if (run) {
    const head = <>{when}<span className="nce-timeline-text">{label}
      {entry.detail ? <small>{entry.detail}</small> : run.run_id && <small>lần {nceRunText({ date: run.date, runId: run.run_id })}</small>}
    </span></>;
    return <QcRunDetails run={run} head={head} />;
  }
  const summary = <>{when}{label}<small>{entry.detail}</small></>;
  if (!decision) return <div className="nce-event-line">{summary}</div>;
  return <details className="nce-event-decision">
    <summary className="nce-event-line">{summary}<span className="nce-timeline-chevron" aria-hidden="true"><ChevronDownIcon /></span></summary>
    <div className="nce-event-detail">
      <p>{decision.detail || `${decision.title} · ${timeText(decision.at)}`}</p>
      {!!decision.fields?.length && <Facts items={decision.fields} />}
    </div>
  </details>;
}

export function DossierHistorySection({ dossier }: { dossier: NceDossierView }) {
  const [expanded, setExpanded] = useState(false);
  const { timeline: events, runs, decisions: records, revisions } = dossier;
  const timeline = useMemo(() => nceReviewTimeline({ timeline: events, runs }), [events, runs]);
  const history = useMemo(() => nceHistory({ decisions: records, revisions }), [records, revisions]);
  const decisions = useMemo(() => new Map(history.filter(item => item.decisionId).map(item => [item.decisionId, item])), [history]);
  const visible = expanded ? timeline : timeline.slice(0, RECENT_EVENTS);
  const days = new Map<string, typeof visible>();
  for (const row of visible) {
    const group = days.get(row.day);
    if (group) group.push(row);
    else days.set(row.day, [row]);
  }
  return <section className="nce-review-history" aria-label="Lịch sử hồ sơ">
    <div className="nce-review-subhead"><h3>Lịch sử hồ sơ</h3><span className="nce-note">{timeline.length} mốc</span></div>
    <section className="nce-timeline" aria-label="Dòng thời gian hồ sơ">
      {[...days].map(([day, rows]) => <div className="nce-event-day" key={day}>
        <h4>{dateText(day)}</h4>
        <ol>{rows.map(row => <li key={row.entry.decisionId || `${row.entry.at}-${row.index}`}>
          <ReviewEvent row={row} decision={row.entry.decisionId ? decisions.get(row.entry.decisionId) : undefined} />
        </li>)}</ol>
      </div>)}
      {timeline.length > RECENT_EVENTS && <button className="nce-review-link nce-event-more" type="button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
        {expanded ? 'Thu gọn lịch sử' : `Xem thêm ${timeline.length - RECENT_EVENTS} mốc`}<ChevronDownIcon />
      </button>}
    </section>
    {history.length > 0 && <details className="nce-timeline-disclosure nce-history-disclosure">
      <summary><span>Chi tiết quyết định &amp; chỉnh sửa ({history.length})</span><span className="nce-timeline-chevron" aria-hidden="true"><ChevronDownIcon /></span></summary>
      <ol className="nce-history">{history.map((item, index) => <li key={`${item.at}-${index}`}>
        <b>{item.title}</b><span>{item.detail}</span><small>{item.actor} · {timeText(item.at)}</small>
        {!!item.fields?.length && <details className="nce-timeline-disclosure">
          <summary>Xem số liệu và nội dung thay đổi<span className="nce-timeline-chevron" aria-hidden="true"><ChevronDownIcon /></span></summary>
          <Facts items={item.fields} />
        </details>}
      </li>)}</ol>
    </details>}
  </section>;
}
