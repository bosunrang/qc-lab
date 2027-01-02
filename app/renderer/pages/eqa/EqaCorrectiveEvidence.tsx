import { qcZText } from '../../lib/westgard-view';
import { useCallback, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import type { EqaCorrectiveRow, EqaNceEvidence } from '../../../shared/qc-api';
import { EmptyState } from '../../components/EmptyState';
import { DateField } from '../../components/DateField';
import { vnDate } from '../../lib/format';
import { useStoreInvalidation } from '../../lib/useStoreInvalidation';
import { ClassTag, Facts, numText, rawNum } from './shared';
import { EQA_IQC_TABLES, useEqaRead } from './useEqaRead';

export function EqaEvidenceContent({ evidence, runDateControl, drawer = false, runStatus }: {
  evidence: EqaNceEvidence; runDateControl?: ReactNode; drawer?: boolean; runStatus?: string;
}) {
  const r = evidence.result;
  // Hồ sơ cũ có thể còn thông tin nguồn nhưng thiếu phần chi tiết. Không thay bằng dữ liệu hiện tại.
  if (!Array.isArray(evidence.reasons) || !Array.isArray(r.peer) || !Array.isArray(evidence.related_results)
    || !Array.isArray(evidence.iqc_runs) || evidence.iqc_runs.some(run => !Array.isArray(run?.points))) {
    return <p className="alert rej">Không đọc được chi tiết căn cứ đã lưu.</p>;
  }
  const extraReasons = evidence.reasons.filter(reason => reason !== 'Kết quả không chấp nhận' && !reason.startsWith('Cảnh báo đơn lẻ'));
  const points = evidence.iqc_runs.flatMap(run => run.points).filter(point => !point.voided);
  const iqcStatus = !evidence.run_date ? 'Chưa chọn ngày' : !evidence.iqc_runs.length ? 'Chưa có dữ liệu'
    : evidence.iqc_runs.some(run => !run.complete) ? 'Chưa đủ mức'
    : points.some(point => point.verdict === 'rej' || point.verdict === 'warn') ? 'Có tín hiệu'
    : !points.length || points.some(point => point.verdict !== 'ok') ? 'Chưa đủ dữ liệu' : 'Đủ dữ liệu đối chiếu';
  const peerValues = r.peer.map(p => [String(p.n ?? '—'), rawNum(p.mean), rawNum(p.sd), numText(p.cv), numText(p.sdi)]);
  return <div className="eqa-corrective-evidence-content">
    <div>
      {drawer ? <div className="eqa-inspector-title"><h4>{r.test_name}</h4><ClassTag cls={r.class} /></div> : <b>{r.test_name}</b>}
      <p className="eqa-note">{r.instrument_name} · {evidence.round.round}/{evidence.round.year} · Mẫu {[r.sample || '—', ...(evidence.covered_samples ?? [])].join(', ')}</p>
    </div>
    {!drawer && <div className="eqa-tags"><ClassTag cls={r.class} /></div>}
    <dl className="eqa-facts eqa-evidence-metrics">
      <div><dt>Kết quả</dt><dd>{rawNum(r.result)} <small>{r.unit || '—'}</small></dd></div>
      <div><dt>Ấn định</dt><dd>{rawNum(r.assigned)}</dd></div>
      <div><dt>z chính thức</dt><dd>{numText(r.z_official)}</dd></div>
    </dl>
    {(evidence.required || r.class === 'warn') && <p className="eqa-note">{evidence.required ? ['Bắt buộc điều tra', ...extraReasons].join(' · ') : 'Xem xét có cần điều tra.'}</p>}
    {r.assigned_check?.uncertain && <p className="eqa-note">Giá trị ấn định kém chắc chắn · z′ = {numText(r.assigned_check.z_prime)}.</p>}
    <div className="eqa-evidence-disclosures">
      <details className="eqa-details" open={drawer}><summary>Số liệu báo cáo</summary><div className="eqa-evidence-detail-body">
        <Facts items={[[`Đơn vị`, r.unit || '—'], ['σp', rawNum(r.sigma_p)], ['z nhà cung cấp', numText(r.z_provider)], ['Mã báo cáo', evidence.round.report_code || '—'],
          ['Đợt chấp nhận gần nhất', evidence.last_accepted ? `${evidence.last_accepted.round}/${evidence.last_accepted.year}` : 'Chưa có dữ liệu'], ['Ngày báo cáo đợt đạt', evidence.last_accepted ? vnDate(evidence.last_accepted.report_date) : '—']]} />
        <p className="eqa-note">Dùng đợt đạt gần nhất để đối chiếu phạm vi rà soát kết quả bệnh nhân.</p>
      </div></details>
      <details className="eqa-details"><summary>Nhóm so sánh</summary><div className="eqa-evidence-detail-body">
        <Facts items={[[`Phương pháp`, r.method || 'Chưa khai'], ['Nhóm thiết bị', r.peer_group || 'Chưa khai']]} />
        {r.peer.length ? <div className="eqa-table-wrap"><table className="eqa-table eqa-center-rest eqa-evidence-table" aria-label="Thống kê nhóm so sánh"><thead><tr><th>Chỉ số</th>{r.peer.map(p => <th key={p.level}>{p.level === 'all' ? 'Tất cả' : p.level === 'method' ? 'Phương pháp' : 'Thiết bị'}</th>)}</tr></thead>
          <tbody>{['N', 'Mean', 'SD', 'CV (%)', 'SDI'].map((label, index) => <tr key={label}><td>{label}</td>{r.peer.map((p, peerIndex) => <td className="table-emphasis" key={p.level}>{peerValues[peerIndex][index]}</td>)}</tr>)}</tbody>
        </table></div> : <p className="eqa-note">Chưa có thống kê nhóm so sánh.</p>}
      </div></details>
      {evidence.related_results.length > 0 && <details className="eqa-details"><summary>Kết quả liên quan ({evidence.related_results.length})</summary><div className="eqa-evidence-detail-body">
        <div className="eqa-table-wrap"><table className="eqa-table eqa-center-rest eqa-evidence-table" aria-label="Kết quả ngoại kiểm liên quan"><thead><tr><th>Xét nghiệm</th><th>z chính thức</th></tr></thead><tbody>{evidence.related_results.map(p => {
          const context = [p.instrument_id !== r.instrument_id ? p.instrument_name : '', p.sample !== r.sample ? `Mẫu ${p.sample || '—'}` : ''].filter(Boolean).join(' · ');
          return <tr key={p.id}><td className="table-emphasis">{p.test_name}{context && <span className="eqa-sub">{context}</span>}</td><td className="table-emphasis">{numText(p.z_official)}</td></tr>;
        })}</tbody></table></div>
      </div></details>}
      <details className="eqa-details"><summary>Nội kiểm · {runStatus ?? iqcStatus}</summary><div className="eqa-evidence-detail-body">
        {runDateControl || <Facts items={[[`Ngày chạy mẫu`, evidence.run_date ? vnDate(evidence.run_date) : 'Chưa ghi nhận']]} />}
        {runStatus ? null : !evidence.iqc_runs.length ? <p className="eqa-note">Chưa có dữ liệu nội kiểm để đối chiếu.</p> : evidence.iqc_runs.map(run => <div key={`${run.date}:${run.run_id}`}>
          <p className="eqa-note">Lần {run.run_id || 'mặc định'} · {run.complete ? 'Đủ mức' : 'Chưa đủ mức'}</p>
          <div className="eqa-table-wrap"><table className="eqa-table eqa-center-rest eqa-evidence-table" aria-label={`Nội kiểm lần ${run.run_id || 'mặc định'}`}><thead><tr><th>Mức / lô</th><th>Kết quả</th><th>Kết luận</th></tr></thead><tbody>{run.points.map((p, i) => <tr key={i}>
            <td>Mức {p.level}<span className="eqa-sub">{p.lot}</span></td><td className="table-emphasis">{rawNum(p.value)}<span className="eqa-sub">z={qcZText(p.z)}</span></td>
            <td>{p.voided ? 'Đã huỷ' : p.verdict === 'rej' ? 'Loại bỏ' : p.verdict === 'warn' ? 'Cảnh báo' : p.verdict === 'ok' ? 'Chấp nhận' : 'Chưa đủ dải QC'}{p.rules.length > 0 && <span className="eqa-sub">{p.rules.join(', ')}</span>}</td>
          </tr>)}</tbody></table></div>
        </div>)}
      </div></details>
    </div>
  </div>;
}

export function EqaCorrectiveEvidence({ row, canCreate, onCreate }: {
  row: EqaCorrectiveRow; canCreate: boolean; onCreate: (evidence: EqaNceEvidence) => void;
}) {
  const body = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (document.activeElement?.matches('.eqa-corrective-table button:focus-visible')) body.current?.focus({ preventScroll: true });
  }, []);
  const [runDate, setRunDate] = useState<string>();
  const [invalidDate, setInvalidDate] = useState(false);
  const [revision, setRevision] = useState(0);
  // Ngày do người dùng nhập (kể cả chủ động xoá) được ưu tiên hơn ngày từ lịch.
  const live = !row.record;
  useStoreInvalidation([...EQA_IQC_TABLES, 'tests', 'instruments', 'tea_refs', ...(runDate === undefined ? ['eqa_schedule'] : [])],
    undefined, () => { if (live) setRevision(n => n + 1); });
  const read = useCallback(() => window.qcApi.getEqaCorrectiveEvidence({
    resultId: row.result.id, ...(runDate !== undefined ? { runDate } : {}),
  }), [row.result.id, runDate]);
  const view = useEqaRead(JSON.stringify([row.result.id, row.fingerprint, runDate, revision]), read, live);
  // Giữ ô ngày khi tải lại nhưng ẩn các lần chạy cũ và chờ căn cứ mới trước khi cho lập hồ sơ.
  const lastData = useRef(view.data);
  useLayoutEffect(() => { if (view.data) lastData.current = view.data; }, [view.data]);
  const shown = live ? view.data ?? lastData.current : row.evidence;
  const date = runDate ?? shown?.run_date ?? '';
  const dateControl = live && <DateField label="Ngày chạy mẫu" value={date} invalid={invalidDate}
    onInvalidText={() => setInvalidDate(true)} onChange={value => {
      setInvalidDate(false);
      if (value !== date) setRunDate(value);
    }} />;
  const runStatus = invalidDate ? 'Ngày chạy mẫu không hợp lệ' : live && !view.data ? 'Đang tải…' : undefined;
  const ready = !invalidDate && view.data;
  return <>
    <div ref={body} className="modal-b" role="region" aria-label="Nội dung căn cứ điều tra" aria-live="polite" tabIndex={0}>
      {!live && !shown ? <EmptyState size="compact" title="Không có căn cứ được lưu khi lập hồ sơ" />
        : view.error ? <>
          <EmptyState size="compact" title="Không tải được căn cứ" action={<button className="btn ghost sm" onClick={view.retry}>Thử lại</button>}>{view.error}</EmptyState>
          {dateControl}
        </>
        : !shown ? <EmptyState size="compact" title="Đang tải căn cứ…" /> : <>
          {!row.current && <p className="alert warn">Báo cáo nguồn đã thay đổi. Đây là căn cứ được lưu khi lập hồ sơ.</p>}
          <EqaEvidenceContent drawer evidence={shown} runStatus={runStatus} runDateControl={dateControl} />
        </>}
    </div>
    {live && canCreate && <div className="modal-f">
      <button type="button" className="btn teal" disabled={!ready}
        onClick={() => { if (ready) onCreate(ready); }}>Lập hồ sơ</button>
    </div>}
  </>;
}
