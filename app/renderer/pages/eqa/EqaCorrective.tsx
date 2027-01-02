// Tab Khắc phục của Phân tích ngoại kiểm: kết quả cần xem xét theo phạm vi,
// danh sách phân trang, ngăn căn cứ điều tra và hồ sơ NCE.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import type { EqaCorrectiveRow, EqaNceEvidence } from '../../../shared/qc-api';
import { eqaCorrectiveStatus } from '../../../main/domain/eqa/investigation';
import { canUserAccessPage, canWriteRole } from '../../../main/domain/page-roles';
import { useAuthStore } from '../../store/auth-store';
import { useNceStore } from '../../store/nce-store';
import { useEqaStore } from '../../store/eqa-store';
import { useStoreInvalidation } from '../../lib/useStoreInvalidation';
import { nceStatusBadge } from '../../lib/nce-labels';
import { vnDate } from '../../lib/format';
import { EmptyState } from '../../components/EmptyState';
import { Pagination } from '../../components/Pagination';
import { CreateNceModal } from '../actions/CreateNceModal';
import { DossierPage } from '../actions/DossierPage';
import { EqaCorrectiveEvidence } from './EqaCorrectiveEvidence';
import { EqaInspector } from './EqaInspector';
import { nceSearchText } from '../actions/workflow';
import { useEqaRead, useEqaRevision } from './useEqaRead';
import { useEqaListPage } from './useEqaListPage';
import { EqaRoundControls, useEqaReportScope, useEqaScope } from './useEqaScope';
import { ClassTag, numText, roundAxisLabel } from './shared';

type Filter = 'pending' | 'all' | ReturnType<typeof eqaCorrectiveStatus>;
const PAGE_SIZE = 5;
const keyOf = (row: EqaCorrectiveRow) => row.record?.id || row.result.id;

function matchesFilter(row: EqaCorrectiveRow, filter: Filter, search: string) {
  const status = eqaCorrectiveStatus(row);
  if (filter === 'pending' ? status === 'closed' : filter !== 'all' && filter !== status) return false;
  if (!search) return true;
  const { result, round, record } = row;
  return nceSearchText([result.test_name, result.instrument_name, `${round.round}/${round.year}`, roundAxisLabel(round), record?.nce_id, record?.owner_name].join(' ')).includes(search);
}

export function EqaCorrective() {
  const scope = useEqaScope();
  const ready = useEqaStore(s => s.loaded && (!s.loading || s.rounds.length > 0));
  const storeError = useEqaStore(s => s.error);
  const load = useEqaStore(s => s.load);
  const revision = useEqaRevision();
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const user = useAuthStore(s => s.user);
  const canManage = canWriteRole(user?.role) && canUserAccessPage('actions', user);
  const loadNce = useNceStore(s => s.load);
  const nceError = useNceStore(s => s.error);
  // Đợt/máy trên URL có thể thuộc chương trình khác (mang sang từ tab Báo cáo)
  // hoặc đã bị huỷ: bỏ qua để ô chọn và danh sách cùng một phạm vi.
  const requestedRound = params.get('fixRound') || '', requestedMachine = params.get('fixMachine') || '';
  const roundId = scope.rounds.some(r => r.id === requestedRound) ? requestedRound : '';
  const instrumentId = scope.machines.some(i => i.id === requestedMachine) ? requestedMachine : '';
  const { query: reportScope, scopeKey } = useEqaReportScope(scope, roundId, instrumentId);
  const read = useCallback(() => reportScope.programId
    ? window.qcApi.listEqaCorrective(reportScope) : Promise.resolve([]), [reportScope]);
  const view = useEqaRead(`${scopeKey}:${revision}:${scope.today}`, read);
  useStoreInvalidation(['nce_records', 'nce_actions', 'nce_decisions', 'tests', 'instruments', 'tea_refs'], undefined, view.retry);
  useEffect(() => { if (canManage) void loadNce(); }, [canManage, loadNce]);
  const [filter, setFilter] = useState<Filter>(() => {
    const status = params.get('fixStatus');
    return status === 'required' || status === 'ongoing' ? status : 'pending';
  });
  const [query, setQuery] = useState('');
  const [selection, setSelection] = useState<{ scope: string; id: string } | null>(null);
  const evidenceTrigger = useRef<HTMLButtonElement | null>(null);
  const listScrollRef = useRef<HTMLDivElement>(null);
  const [creating, setCreating] = useState<EqaNceEvidence | null>(null);
  const search = nceSearchText(query);
  const filtered = useMemo(() => view.data?.filter(row => matchesFilter(row, filter, search)), [view.data, filter, search]);
  const { visible, pagination, setPage } = useEqaListPage(filtered, PAGE_SIZE);
  const selected = selection?.scope === scopeKey ? visible.find(r => keyOf(r) === selection.id) : undefined;
  useEffect(() => { listScrollRef.current?.scrollTo({ top: 0 }); }, [scopeKey, filter, query, pagination.page]);
  function changePage(next: number) {
    setPage(next);
    setSelection(null);
  }
  function showEvidence(id: string, trigger: HTMLButtonElement | null) {
    evidenceTrigger.current = trigger;
    setSelection({ scope: scopeKey, id });
  }
  function closeEvidence(restoreFocus: boolean) {
    setSelection(null);
    if (restoreFocus) evidenceTrigger.current?.focus({ preventScroll: true });
  }
  function openCase(id: string) { const next = new URLSearchParams(params); next.set('case', id); setParams(next); }
  const caseId = params.get('case');
  if (caseId && canManage) return <div className="nce-page eqa-corrective-dossier"><DossierPage key={caseId} id={caseId} onBack={() => {
    // Hồ sơ mở từ danh sách thì quay lại đúng mục lịch sử đó; mở thẳng bằng đường dẫn thì về danh sách.
    if (location.key !== 'default') navigate(-1);
    else { const next = new URLSearchParams(params); next.delete('case'); setParams(next, { replace: true }); }
    view.retry();
  }} /></div>;

  return <div className="eqa-corrective">
    <EqaRoundControls scope={scope} mode="fix" roundId={roundId} instrumentId={instrumentId} onChange={() => changePage(1)} />
    {storeError || view.error ? <EmptyState title="Không tải được danh sách khắc phục" action={<button className="btn ghost" onClick={() => {
      if (storeError) void load();
      view.retry();
    }}>Thử lại</button>}>{storeError || view.error}</EmptyState>
      : !ready || view.data === undefined ? <EmptyState title="Đang tổng hợp kết quả cần xem xét…" /> : <>
        {!canManage && <p className="eqa-note">Bạn có thể xem danh sách và căn cứ ngoại kiểm. Lập hoặc mở hồ sơ cần quyền ghi và quyền dùng phần Khắc phục sự cố.</p>}
        {nceError && canManage && <div className="alert rej" role="alert">{nceError}<button className="btn ghost sm" onClick={() => void loadNce()}>Thử tải thông tin hồ sơ</button></div>}
        <section className="panel eqa-corrective-list" aria-label="Danh sách khắc phục ngoại kiểm">
          <div className="panel-head table-title">
            <h2>Kết quả &amp; hồ sơ khắc phục</h2>
            <div className="eqa-corrective-toolbar">
              <select aria-label="Trạng thái khắc phục" value={filter} onChange={e => { setFilter(e.target.value as Filter); changePage(1); }}>
                <option value="pending">Chưa hoàn tất</option>
                <option value="required">Cần lập hồ sơ</option>
                <option value="ongoing">Đang xử lý</option>
                <option value="closed">Đã đóng</option>
                <option value="warning">Cảnh báo chưa lập hồ sơ</option>
                <option value="all">Tất cả</option>
              </select>
              <input type="search" aria-label="Tìm kết quả hoặc hồ sơ" placeholder="Tìm xét nghiệm, máy, mã hồ sơ…"
                value={query} onChange={e => { setQuery(e.target.value); changePage(1); }} />
            </div>
          </div>
          {!pagination.total ? <EmptyState size="compact" title={view.data.length ? 'Không có kết quả khớp bộ lọc' : 'Chưa có kết quả cần khắc phục'}>{view.data.length ? 'Thay đổi bộ lọc để xem các kết quả khác.' : 'Các kết quả không chấp nhận, cảnh báo hoặc có tín hiệu chuỗi sẽ hiển thị tại đây.'}</EmptyState>
            : <div ref={listScrollRef} className="eqa-table-wrap eqa-results-scroll" role="region" aria-label="Vùng cuộn hồ sơ khắc phục" tabIndex={0}>
              <table className="eqa-table eqa-center-rest eqa-corrective-table">
                <thead><tr>
                  <th scope="col"><span>Xét nghiệm · máy</span></th><th scope="col">Đợt · mẫu</th>
                  <th scope="col">Căn cứ</th><th scope="col">Hồ sơ · hạn</th><th scope="col">Thao tác</th>
                </tr></thead>
                <tbody>{visible.map(r => {
                  const badge = r.record ? nceStatusBadge(r.record) : null;
                  return <tr key={keyOf(r)} className={selected === r ? 'is-selected' : undefined}
                    onClick={event => showEvidence(keyOf(r), event.target instanceof HTMLButtonElement ? event.target : event.currentTarget.querySelector('button'))}>
                    <td><button type="button" className="eqa-history-open" aria-expanded={selected === r}>{r.result.test_name}</button><span className="eqa-sub">{r.result.instrument_name}</span></td>
                    <td>{r.round.round}/{r.round.year}<span className="eqa-sub">Mẫu {[r.result.sample || '—', ...r.covered_samples].join(', ')}{!r.current && ' · Nguồn đã thay đổi'}</span></td>
                    <td><ClassTag cls={r.result.class} /><span className="eqa-sub">z={numText(r.result.z_official)} · {r.required ? 'Bắt buộc điều tra' : 'Cảnh báo đơn lẻ'}</span>{r.reasons.filter(s => r.required && !s.startsWith('Kết quả')).map(s => <span key={s} className="eqa-sub">{s}</span>)}</td>
                    <td>{r.record ? <><b className="eqa-strong">{r.record.nce_id}</b><span className={`tag ${badge!.tone}`}>{badge!.label}</span><span className="eqa-sub">{r.record.owner_name} · {vnDate(r.record.due_date)}{r.record.overdue_days ? ` · Quá hạn ${r.record.overdue_days} ngày` : ''}</span></> : <span className="eqa-sub">Chưa lập hồ sơ</span>}</td>
                    <td>{r.record && canManage ? <button type="button" className="btn ghost sm" onClick={event => { event.stopPropagation(); openCase(r.record!.id); }}>Mở hồ sơ</button> : <button type="button" className="btn ghost sm" aria-expanded={selected === r}>Xem căn cứ</button>}</td>
                  </tr>;
                })}</tbody>
              </table>
            </div>}
          <Pagination footer {...pagination}
            unit="kết quả" label="Phân trang khắc phục ngoại kiểm" onPageChange={changePage} />
        </section>
        {selected && <EqaInspector title="Căn cứ điều tra" label="Căn cứ khắc phục ngoại kiểm" closeLabel="Đóng căn cứ điều tra"
          className="eqa-corrective-inspector" keepOpenOn=".eqa-corrective-table tbody tr" onClose={closeEvidence}>
          <EqaCorrectiveEvidence key={`${scopeKey}:${keyOf(selected)}`} row={selected} canCreate={canManage && !nceError} onCreate={setCreating} />
        </EqaInspector>}
      </>}
    {creating && <CreateNceModal prefill={null} eqaPrefill={creating} onClose={() => { setCreating(null); view.retry(); }} onCreated={dossier => { setCreating(null); view.retry(); openCase(dossier.record.id); }} />}
  </div>;
}
