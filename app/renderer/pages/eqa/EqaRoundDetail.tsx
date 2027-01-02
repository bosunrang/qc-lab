// Chi tiết một máy trong đợt ngoại kiểm. Bảng giữ nguyên vị trí khi mở khung đối chiếu.
import { teaDisplay } from './tea-display';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useEqaStore } from '../../store/eqa-store';
import { useAuthStore } from '../../store/auth-store';
import { canWrite } from '../../lib/permissions';
import { BackButton } from '../../components/BackButton';
import { EmptyState } from '../../components/EmptyState';
import { Modal } from '../../components/Modal';
import { errorDialog } from '../../state/dialog-store';
import type { EqaResultRow, EqaRoundView } from '../../../shared/qc-api';
import { EQA_PEER_LABEL } from '../../../main/domain/eqa/evaluation';
import { eqaShownSignals } from '../../../main/domain/eqa/investigation';
import { EqaRoundInfo } from './EqaRoundInfo';
import { EqaImportModal } from './EqaImportModal';
import { TeaTag, EqaAssessmentTags, Facts, numText, pctText, rawNum, roundLabel, RoundStatusTag, TrendTags } from './shared';
import { EqaResultsSummary } from './EqaResultsSummary';
import { EqaRoundFilters, filterEqaResults, useEqaResultFilter } from './EqaResultFilter';
import type { EqaNavigationContext } from './useEqaScope';
import { useEqaRound } from './useEqaRead';

/** Tên nhóm trên báo cáo: nhóm phương pháp và nhóm thiết bị. */
function peerGroupName(row: EqaResultRow, level: EqaResultRow['peer'][number]['level']): string {
  if (level === 'method') return row.method;
  if (level === 'instrument') return row.peer_group;
  return '';
}

function hasTrend(row: EqaResultRow) {
  return !!row.trend && (eqaShownSignals(row).length > 0 || row.trend.unsuccessful);
}

export function EqaRoundDetail({ id, focusedResultId, onBack, onOpenTest }: { id: string; focusedResultId?: string; onBack: () => void; onOpenTest: (testId: string, context?: EqaNavigationContext) => void }) {
  const { data: view, error, retry: reload } = useEqaRound(id);
  const writable = canWrite(useAuthStore((s) => s.user?.role));
  const [params, setParams] = useSearchParams();
  // Chi tiết luôn thuộc một máy. Liên kết cũ chỉ suy ra máy khi có kết quả
  // được chỉ rõ hoặc cả đợt thực sự chỉ có một máy.
  const instrument = params.get('machine') || view?.results.find((row) => row.id === focusedResultId)?.instrument_id
    || (view?.instruments.length === 1 ? view.instruments[0].instrument_id : '');
  const [filter, setFilter] = useEqaResultFilter(`${id}:${instrument}`);
  const [reimport, setReimport] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [detailId, setDetailId] = useState(focusedResultId);

  const scopedResults = useMemo(() => (view?.results ?? []).filter((r) => r.instrument_id === instrument), [view, instrument]);
  const { results, totals } = useMemo(() => filterEqaResults(scopedResults, filter), [scopedResults, filter]);
  // Mở từ tổng quan hoặc chuỗi xét nghiệm: cuộn dòng được chọn vào khung một
  // lần sau khi tải, không giật lại khi dữ liệu tự làm mới.
  const scrolled = useRef('');
  const focusVisible = !!focusedResultId && results.some(({ row }) => row.id === focusedResultId);
  useEffect(() => {
    if (!focusVisible || scrolled.current === focusedResultId) return;
    scrolled.current = focusedResultId!;
    document.querySelector(`[data-eqa-result="${CSS.escape(focusedResultId!)}"]`)?.scrollIntoView({ block: 'center' });
  }, [focusVisible, focusedResultId]);

  // Giữ mã kết quả để lần tải lại không gắn chi tiết với dòng khác cùng vị trí.
  const detail = detailId ? results.find(({ row }) => row.id === detailId) : undefined;

  if (error && !view) return <section className="panel"><EmptyState title="Không tải được đợt ngoại kiểm" action={<>
    <BackButton label="Về danh sách" onBack={onBack} /><button type="button" className="btn ghost sm" onClick={reload}>Thử lại</button></>}>{error}</EmptyState></section>;
  if (view === undefined) return <section className="panel"><EmptyState title="Đang tải đợt ngoại kiểm…" /></section>;
  if (view === null) return <section className="panel"><EmptyState title="Không tìm thấy đợt ngoại kiểm" action={<BackButton label="Về danh sách" onBack={onBack} />}>Đợt có thể đã bị xoá khi phục hồi dữ liệu.</EmptyState></section>;
  const pickMachine = (id: string) => setParams((current) => { const next = new URLSearchParams(current); next.set('machine', id); return next; }, { replace: true });
  if (!instrument) return <section className="panel">
    <div className="panel-head"><h2>{view.round.program_name} · {roundLabel(view.round)}</h2><BackButton onBack={onBack} /></div>
    <EmptyState title={view.instruments.length ? 'Chọn máy cần xem' : 'Đợt chưa có kết quả'} action={<>{view.instruments.map((item) =>
      <button key={item.instrument_id} type="button" className="btn ghost" onClick={() => pickMachine(item.instrument_id)}>{item.instrument_name}</button>)}</>} />
  </section>;

  const { round } = view;
  const machine = view.instruments.find((item) => item.instrument_id === instrument);
  const summaryScope = machine?.instrument_name ?? 'Máy đã chọn chưa có kết quả';
  const open = round.status === 'open';
  // Chọn cột theo toàn bộ kết quả của máy để bảng không đổi khi lọc.
  const samples = [...new Set(scopedResults.map((r) => r.sample).filter(Boolean))];
  const showSample = samples.length > 1;
  const showTrend = scopedResults.some(hasTrend);
  const showTea = scopedResults.some((r) => r.within_tea !== null);

  return (
    <div className="eqa-round">
      {error && <div className="alert rej" role="alert">Không tải được số liệu mới. Đang hiển thị lần tải trước. {error} <button type="button" className="btn ghost sm" onClick={reload}>Thử lại</button></div>}
      <div className="eqa-round-bar">
        <BackButton onBack={onBack} />
        <div className="eqa-round-title">
          <h2>{round.program_name} · {roundLabel(round)}</h2>
          <RoundStatusTag status={round.status} />
          {round.version > 1 && <span className="pill">Phiên bản {round.version}</span>}
        </div>
        {writable && open && (
          <div className="eqa-intro-actions">
            <button type="button" className="btn ghost sm" onClick={() => setReimport(true)}>Bổ sung / nhập lại PDF</button>
            <button type="button" className="btn ghost sm" onClick={() => setCancelOpen(true)}>Huỷ đợt</button>
          </div>
        )}
      </div>

      <EqaResultsSummary totals={totals} filter={filter} onFilter={setFilter}
        description={`${summaryScope} · Chỉ số tổng hợp theo từng mẫu`} />

      {machine && <EqaRoundInfo key={`${id}:${instrument}`} view={view} machine={machine} samples={samples} />}

      <section className="panel eqa-results-panel" aria-label="Kết quả ngoại kiểm">
        <div className="panel-head table-title">
          <h2>Kết quả <span className="count" aria-live="polite">{filter === 'all' ? totals.total : `${results.length}/${totals.total}`}</span></h2>
          <EqaRoundFilters value={filter} onChange={setFilter} totals={totals} />
        </div>
        <div className="eqa-section-body">
          {!results.length ? <EmptyState size="compact" title={scopedResults.length ? 'Không có kết quả phù hợp bộ lọc' : 'Máy này chưa có kết quả trong đợt'} /> : (
            <div className="eqa-table-wrap eqa-results-scroll" tabIndex={0} role="region" aria-label="Vùng cuộn kết quả ngoại kiểm">
              <table className="eqa-table eqa-results-table">
                <thead>
                  <tr>
                    <th className="eqa-test-cell">Xét nghiệm</th>{showSample && <th>Mẫu</th>}<th>KQ PXN</th><th className="eqa-wrap-heading">Giá trị ấn định</th>
                    <th className="eqa-wrap-heading">z chính thức</th><th>% lệch</th>
                    <th>Đánh giá</th>{showTrend && <th className="eqa-trend-cell">Xu hướng</th>}{showTea && <th>So TEa PXN</th>}<th aria-label="Thao tác" />
                  </tr>
                </thead>
                <tbody>
                  {results.map(({ row: r, notes: flags, attention }) => (
                    <tr key={r.id} className={r.id === (detailId ?? focusedResultId) ? 'is-selected' : undefined} data-eqa-result={r.id} data-eqa-attention={attention}>
                      <td className="eqa-test-cell"><b className="eqa-strong">{r.test_name}</b><span className="eqa-sub">{[r.code, r.unit].filter(Boolean).join(' · ')}</span></td>
                      {showSample && <td>{r.sample || '—'}</td>}
                      <td className="num">{rawNum(r.result)}</td>
                      <td className="num">{rawNum(r.assigned)}</td>
                      <td className="num table-emphasis">{numText(r.z_official)}{r.z_provider === null && <span className="eqa-sub">QC Lab tính</span>}</td>
                      <td className="num">{teaDisplay(r, 1).deviation}</td>
                      <td><EqaAssessmentTags cls={r.class} notes={flags} /></td>
                      {showTrend && <td className="eqa-trend-cell">{r.trend && hasTrend(r) ? <TrendTags signals={eqaShownSignals(r)} unsuccessful={r.trend.unsuccessful} /> : '—'}</td>}
                      {showTea && <td><TeaTag row={r} /></td>}
                      <td>
                        <div className="eqa-row-actions">
                          <button type="button" className="btn ghost sm" onClick={() => onOpenTest(r.test_id, { year: round.year, programId: round.program_id, instrumentId: r.instrument_id, resultId: r.id, roundId: round.id })}>Xem chuỗi</button>
                          <button type="button" className="btn ghost sm" aria-haspopup="dialog" onClick={() => setDetailId(r.id)}>Chi tiết</button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="eqa-note">Xếp loại theo z của nhà cung cấp. Nếu báo cáo thiếu z, QC Lab dùng z tính lại.{showTea && ' TEa là tiêu chí nội bộ của phòng xét nghiệm.'}</p>
        </div>
      </section>

      {detail && <ResultDetail row={detail.row} flags={detail.notes} period={roundLabel(round)} onClose={() => setDetailId(undefined)} />}
      {reimport && <EqaImportModal onClose={() => setReimport(false)} onImported={() => setReimport(false)} />}
      {cancelOpen && <CancelRoundModal view={view} onClose={() => setCancelOpen(false)} />}
    </div>
  );
}

function ResultDetail({ row, flags, period, onClose }: {
  row: EqaResultRow; flags: readonly string[]; period: string; onClose: () => void;
}) {
  return (
    <Modal title="Chi tiết kết quả ngoại kiểm" placement="right" size="lg" className="rcfg-history-detail-modal eqa-result-drawer"
      guardUnsaved={false} onClose={onClose}
      footer={<button type="button" className="btn ghost" onClick={onClose}>Đóng</button>}>
      <div className="eqa-detail">
        <section className="panel">
          <div className="panel-head table-title">
            <h2>{row.test_name}</h2>
            <EqaAssessmentTags cls={row.class} notes={flags} />
          </div>
          <div className="eqa-section-body">
            <p className="eqa-result-context">{[row.code, row.unit, row.instrument_name, period, row.sample && `Mẫu ${row.sample}`].filter(Boolean).join(' · ')}</p>
            <div className="eqa-result-values">
              <Facts items={[
                ['KQ PXN', rawNum(row.result)], ['Giá trị ấn định', rawNum(row.assigned)],
                [row.z_provider === null ? 'z chính thức (QC Lab)' : 'z chính thức', numText(row.z_official)], ['% lệch', teaDisplay(row, 1).deviation],
              ]} />
            </div>
            <Facts items={[
              ['z nhà cung cấp', numText(row.z_provider)], ['z QC Lab tính', numText(row.z)], ['σp', rawNum(row.sigma_p)],
            ]} />
            {row.trend && hasTrend(row) && <div className="eqa-intro-actions">
              <span>Xu hướng</span><TrendTags signals={eqaShownSignals(row)} unsuccessful={row.trend.unsuccessful} />
            </div>}
            {row.within_tea !== null && <div className="eqa-intro-actions">
              <span>So TEa PXN</span><TeaTag row={row} />
            </div>}
            {flags.length > 0 && <div className="eqa-detail-notes alert warn">
              <h3>Lưu ý</h3>
              <ul className="eqa-list">{flags.map(f => <li key={f}>{f}</li>)}</ul>
            </div>}
          </div>
        </section>
        <section className="panel">
          <div className="panel-head table-title"><h2>So với nhóm đồng đẳng</h2></div>
          {row.peer.length ? <>
            <div className="eqa-table-wrap" tabIndex={0} role="region" aria-label="Số liệu nhóm đồng đẳng">
              <table className="eqa-table eqa-center-rest eqa-peer" aria-label="So với nhóm đồng đẳng">
                <thead>
                  <tr><th>Nhóm</th><th className="num">Số PXN</th><th className="num">Trung bình</th><th className="num">SD</th><th className="num">CV</th><th className="num">SDI</th><th className="num">% lệch</th></tr>
                </thead>
                <tbody>
                  {row.peer.map((p) => {
                    const groupName = peerGroupName(row, p.level);
                    return (
                      <tr key={p.level}>
                        <td>
                          <span className="eqa-peer-name">{EQA_PEER_LABEL[p.level]}{row.assigned_check?.level === p.level && <span className="pill">Giá trị ấn định</span>}</span>
                          {groupName && <span className="eqa-sub">{groupName}</span>}
                        </td>
                        <td className="num">{p.n ?? '—'}</td>
                        <td className="num">{rawNum(p.mean)}</td>
                        <td className="num">{rawNum(p.sd)}</td>
                        <td className="num">{pctText(p.cv)}</td>
                        <td className="num">{numText(p.sdi)}</td>
                        <td className="num">{pctText(p.pct)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <p className="eqa-note">SDI = (KQ PXN − trung bình nhóm) / SD nhóm. % lệch được tính so với trung bình nhóm.</p>
          </> : <p className="eqa-note">Báo cáo không có số liệu nhóm.</p>}
        </section>
      </div>
    </Modal>
  );
}

function CancelRoundModal({ view, onClose }: { view: EqaRoundView; onClose: () => void }) {
  const cancel = useEqaStore((s) => s.cancel);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit() {
    setBusy(true);
    let message: string;
    try {
      const result = await cancel(view.round.id, view.round.row_version, reason);
      if (result.ok) { onClose(); return; }
      message = result.error.message;
    } catch (e) {
      message = e instanceof Error ? e.message : 'Không huỷ được đợt ngoại kiểm.';
    } finally { setBusy(false); }
    await errorDialog(message, { title: 'Chưa huỷ được đợt ngoại kiểm' });
  }
  return (
    <Modal title="Huỷ đợt ngoại kiểm" size="sm" busy={busy} onClose={onClose}
      footer={(requestClose) => <>
        <BackButton disabled={busy} onBack={requestClose} />
        <button type="button" className="btn danger" disabled={busy || reason.trim().length < 10} onClick={() => void submit()}>Huỷ đợt</button>
      </>}>
      <p className="eqa-note">Đợt đã huỷ vẫn được lưu để truy xuất nhưng không tính vào thống kê. Dùng khi nhập nhầm đợt hoặc trùng dữ liệu.</p>
      {view.instruments.length > 1 && <p className="eqa-note">Thao tác này huỷ toàn bộ đợt của các máy: {view.instruments.map((i) => i.instrument_name).join(', ')}.</p>}
      <div className="field">
        <label htmlFor="eqaCancelReason">Lý do huỷ (ít nhất 10 ký tự)</label>
        <textarea id="eqaCancelReason" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} />
      </div>
    </Modal>
  );
}
