// Toàn bộ phép tính đến từ `calculateReagentComparison()` ở main — trang
// này chỉ trình bày, không tự tính lại thống kê nào.
import { reagentCloseIssue, reagentLotIssue, reagentScopeText } from '../../main/domain/reagent-validation';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { isLanStation } from '../lib/runtime';
import { RC_MIN_PAIRS, RC_SCREENING_PAIRS } from '../../main/domain/reagent-stats';
import { useCallback, useEffect, useLayoutEffect, useMemo, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useReagentStore } from '../store/reagent-store';
import { useAuthStore } from '../store/auth-store';
import { canUserAccessPage, canWrite, isAdmin } from '../lib/permissions';
import { PageHeader } from '../components/PageHeader';
import { AsyncButton } from '../components/AsyncButton';
import { InfoIcon } from '../components/BtnIcons';
import { EmptyState } from '../components/EmptyState';
import { LoadNotice, RefreshNotice } from '../components/LoadNotice';
import { RowActionIcon } from '../components/RowActionButton';
import { StatsPanel, CriteriaPanel, ReagentCharts } from '../components/ReagentResults';
import { fmt } from '../lib/reagent-format';
import { ReagentToolIcon } from '../components/ReagentToolIcon';
import { showToast } from '../state/toast-store';
import { confirmDialog, errorDialog, reasonDialog } from '../state/dialog-store';
import { printHtmlToPdf } from '../lib/export';
import { reportFilenames } from '../lib/report-filenames';
import { loadPrintIdentity } from '../lib/print-document';
import { useStoreInvalidation } from '../lib/useStoreInvalidation';
import type { ReagentComparisonView, ReagentDetails } from '../../shared/qc-api';

import { vnDate } from '../lib/format';
import { useBusinessDay } from '../lib/useBusinessDay';
import { hasComparison, reagentState, sameRows, validPairCount } from '../lib/reagent-view';
import { ReagentHistory } from './ReagentHistory';
import { ReagentEditor, type ReagentEditorMode } from './ReagentEditor';
import { useReagentWrites } from './useReagentWrites';
import { ReagentPairs } from './ReagentPairs';

/** Danh sách phép so sánh đã nạp thành công trong phiên: quay lại trang thì
 * không hiện "Đang tải…" lần nữa (U30). */
let comparisonsLoadedOnce = false;

export function ReagentPage() {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const canLink = useAuthStore(s => canUserAccessPage('inventory', s.user));
  const canRecord = useAuthStore(s => canUserAccessPage('events', s.user)) && canLink;
  const store = useReagentStore(useShallow(({ comparisons, create, finish, saveMetadata, saveRows }) =>
    ({ comparisons, create, finish, saveMetadata, saveRows })));
  const role = useAuthStore((s) => s.user)?.role;
  const canEdit = canWrite(role);
  const admin = isAdmin(role) && !isLanStation();
  const [history, setHistory] = useState(false);
  const [currentId, setCurrentId] = useState(() => params.get('record') || '');
  const { today } = useBusinessDay();
  // Giữ đúng phiên bản lúc mở hộp sửa, kể cả khi máy khác cập nhật trong lúc nhập.
  const [editor, setEditor] = useState<{ mode: ReagentEditorMode; source?: ReagentComparisonView; initialLot?: string } | null>(() => {
    const initialLot = params.get('lot');
    return initialLot && canLink && canEdit ? { mode: 'new', initialLot } : null;
  });
  useEffect(() => {
    if (params.has('lot') || params.has('record')) setParams({}, { replace: true });
  }, [params, setParams]);
  const [printing, setPrinting] = useState(false);
  const { drafts, setDraft, failDraft, discardDraft, enqueue, savingIds, pendingSave } = useReagentWrites();

  // Lần nạp đầu có trạng thái riêng: store khởi tạo mảng rỗng nên nếu không,
  // trang báo "Chưa có phép so sánh nào" cả khi dữ liệu chưa về hay nạp lỗi.
  const [listState, setListState] = useState<{ state: 'loading' | 'ready' | 'error'; error: string }>(
    () => ({ state: comparisonsLoadedOnce ? 'ready' : 'loading', error: '' }));
  const loadList = useCallback(async () => {
    if (!comparisonsLoadedOnce) setListState({ state: 'loading', error: '' });
    try {
      await useReagentStore.getState().load();
      comparisonsLoadedOnce = true;
      setListState({ state: 'ready', error: '' });
      return true;
    } catch (e) {
      setListState({ state: comparisonsLoadedOnce ? 'ready' : 'error', error: e instanceof Error ? e.message : String(e) });
      return false;
    }
  }, []);
  useEffect(() => { void loadList(); }, [loadList]);
  useStoreInvalidation(['reagent_tests'], undefined, loadList);

  const records = useMemo(() => store.comparisons.filter(hasComparison), [store.comparisons]);
  const selection = currentId ? store.comparisons.find(row => row.id === currentId)
    : records.find(row => !row.review) ?? store.comparisons.find(row => !row.review) ?? records[0];
  // Cố định lựa chọn mặc định trước khi sửa tên làm đổi thứ tự danh sách.
  useLayoutEffect(() => {
    if (selection && !currentId) setCurrentId(selection.id);
  }, [selection, currentId]);
  const openRecord = useCallback((id: string) => {
    setCurrentId(id);
    setHistory(false);
  }, []);

  if (listState.state !== 'ready') {
    return (
      <div>
        <PageHeader title="So sánh hoá chất" />
        <LoadNotice state={listState.state} error={listState.error} what="danh sách phép so sánh" onRetry={() => { void loadList(); }} />
      </div>
    );
  }

  const header = <>
    <PageHeader title="So sánh hoá chất" />
    <RefreshNotice error={listState.error} what="danh sách phép so sánh" onRetry={() => { void loadList(); }} />
    <div className="rc-navigation">
      <nav className="config-shell-tabs" aria-label="So sánh hoá chất">
        <div className="config-shell-tabs-scroll">
          <button className={!history ? 'on' : ''} aria-pressed={!history} onClick={() => setHistory(false)}><b>So sánh</b></button>
          <button className={history ? 'on' : ''} aria-pressed={history} onClick={() => setHistory(true)}><b>Lịch sử</b></button>
        </div>
      </nav>
    </div>
  </>;
  const addButton = canEdit && <button className="btn teal rc-add-btn" onClick={() => setEditor({ mode: 'new' })}>+ Thêm</button>;
  const editorModal = editor && <ReagentEditor {...editor} today={today} onClose={() => setEditor(null)}
    onSave={async (data: ReagentDetails) => {
      if (editor.mode === 'edit') {
        if (!editor.source || editor.source.id !== selection?.id || selection.review) {
          await errorDialog('Hồ sơ đã thay đổi hoặc bị khoá. Đóng hộp sửa để xem lại dữ liệu.');
          return;
        }
        const saved = await meta(data, editor.source.edit_version);
        if (saved?.ok) setEditor(null);
        return;
      }
      const created = await store.create(data);
      if (!created.ok) {
        await errorDialog(created.error.message, { title: 'Chưa tạo được phép so sánh' });
        return;
      }
      openRecord(created.data.id);
      setEditor(null);
    }}
    onRemove={admin && editor.mode === 'edit' && editor.source && selection?.id === editor.source.id &&
      !selection.review && store.comparisons.length > 1 ? removeCurrent : undefined} />;
  const pageClass = history ? 'rc-history-page' : undefined;
  const historyPanel = <ReagentHistory hidden={!history} records={records} onSelect={openRecord} />;
  if (!selection) return <div className={pageClass}>
    {header}
    {historyPanel}
    {!history && <div className="panel">
      <div className="panel-head"><h2>Thông tin so sánh</h2>{addButton}</div>
      <EmptyState>{currentId
        ? <>Phép so sánh đang chọn không còn trong danh sách. <button className="btn ghost" onClick={() => setCurrentId('')}>Chọn lại</button></>
        : 'Chưa có phép so sánh nào.'}</EmptyState>
    </div>}
    {editorModal}
  </div>;

  const current = selection;
  const state = reagentState(current);
  const writable = canEdit && !current.review;
  const comparisonId = current.id;
  const latestForLot = current.inventory_lot_id && store.comparisons.find(row =>
    row.inventory_lot_id === current.inventory_lot_id && row.review?.state !== 'cancelled');
  const draft = drafts[comparisonId];
  const rowsDraft = draft?.rows ?? current.rows;
  const result = current.result;
  const lotIssue = reagentLotIssue(current.lot_old, current.lot_new);
  const coverageBlocked = !!lotIssue || !!draft || savingIds.has(comparisonId) || !!listState.error;
  const unsavedRows = !sameRows(rowsDraft, current.rows);
  const canRecordChange = canEdit && canRecord && latestForLot && latestForLot.id === current.id
    && current.review?.state === 'closed' && result?.passScreen && current.scope.length > 0;
  const closeIssue = !writable ? '' : listState.error ? 'Tải lại hồ sơ trước khi chốt.'
    : draft?.error ? 'Kiểm tra lại dữ liệu chưa lưu.'
    : draft || savingIds.has(comparisonId) ? 'Đang lưu dữ liệu…'
    : !today ? 'Chưa xác định được ngày làm việc.' : reagentCloseIssue(current, today);

  async function closeCurrent() {
    if (!writable || closeIssue || result?.bias == null || pendingSave(comparisonId)) return;
    const outcome = result?.passScreen ? 'Đạt sàng lọc' : 'Không đạt sàng lọc';
    const message = `${current.reagent} · Lô ${current.lot_old} → ${current.lot_new}\n`
      + (current.scope.length ? `Áp dụng: ${reagentScopeText(current.scope)}\n` : '')
      + `${outcome} · ${result.N} cặp · Bias ${fmt(result.bias, 3)}%\n\nSau khi chốt, hồ sơ chỉ có thể xem lại.`;
    if (!await confirmDialog(message, { title: 'Chốt hồ sơ so sánh?', confirmLabel: 'Xác nhận chốt', danger: false })) return;
    // Chốt đúng bản đã xem trong hộp xác nhận, kể cả khi máy khác vừa lưu.
    const saved = await enqueue(comparisonId, current.edit_version, version => store.finish(comparisonId, version), true);
    if (!saved.ok) {
      if (saved.error.code === 'locked') await loadList();
      await errorDialog(saved.error.message, { title: 'Chưa chốt được hồ sơ' });
      return;
    }
    showToast('Đã chốt hồ sơ so sánh · ' + outcome);
  }

  const meta = async (data: ReagentDetails | { coverageConfirmed: boolean }, base = current.edit_version) => {
    // Xác nhận phải gắn với bản đã xem. Không nối nó sau một lượt ghi đang
    // chờ, vì lượt ghi ấy có thể trả về phiên bản mới mà người dùng chưa thấy.
    if (!writable) return;
    if ('coverageConfirmed' in data && (coverageBlocked || pendingSave(comparisonId))) return;
    const saved = await enqueue(comparisonId, base, version => store.saveMetadata(comparisonId, { ...data }, version),
      'coverageConfirmed' in data);
    if (!saved.ok) {
      if (saved.error.code === 'stale') await loadList();
      await errorDialog(saved.error.message, { title: 'Chưa lưu được thông tin' });
    } else if (current.coverage_confirmed && !saved.data.coverage_confirmed && !('coverageConfirmed' in data)) {
      showToast('Thông tin mẫu đã đổi. Cần xác nhận lại độ bao phủ.');
    }
    return saved;
  };
  function updateCell(rowIndex: number, col: 0 | 1, value: string) {
    const rows = rowsDraft.slice();
    rows[rowIndex] = [...rows[rowIndex]];
    rows[rowIndex][col] = value;
    setDraft(comparisonId, { ...draft, rows, version: draft?.version ?? current.edit_version });
  }
  async function commitRows(rows: ReagentComparisonView['rows']) {
    const id = comparisonId;
    const version = draft?.version ?? current.edit_version;
    if (!writable || draft?.stale) return;
    setDraft(id, { rows, version });
    const saved = await enqueue(id, version, expected => store.saveRows(id, rows, expected));
    if (saved.ok && current.coverage_confirmed && !saved.data.coverage_confirmed) {
      showToast('Dữ liệu đo đã đổi. Cần xác nhận lại độ bao phủ mẫu.');
    }
    if (saved.ok) discardDraft(id, rows);
    else failDraft(id, rows, saved.error);
  }

  function removePair(index: number) {
    const remaining = rowsDraft.filter((_, i) => i !== index);
    // Giữ một dòng nhập trống khi xoá mẫu cuối. IPC vẫn từ chối gói rỗng
    // để một yêu cầu thiếu dữ liệu không thể xoá toàn bộ số đo.
    return commitRows(remaining.length ? remaining : [['', '']]);
  }

  async function removeCurrent() {
    const source = editor?.source;
    if (!admin || !writable || !source || source.id !== current.id) return;
    const reason = await reasonDialog({
      title: 'Huỷ hồ sơ so sánh', label: 'Lý do huỷ', minLength: 1, confirmLabel: 'Xác nhận huỷ',
      message: 'Phép so sánh “' + source.reagent + '” sẽ chuyển sang trạng thái đã huỷ và chỉ có thể xem lại.',
    });
    if (!reason) return;
    const result = await store.finish(source.id, source.edit_version, reason);
    if (!result.ok) await errorDialog(result.error.message);
    else { setEditor(null); setCurrentId(''); }
  }

  /** Chờ các ô vừa rời focus lưu xong rồi lấy lại đúng phép so sánh đang chọn. */
  async function printComparison() {
    if (printing || draft?.error) return;
    setPrinting(true);
    try {
      const saved = await pendingSave(comparisonId);
      if (saved && !saved.ok) throw new Error('Chưa lưu được dữ liệu. Vui lòng kiểm tra lại trước khi in PDF.');
      const comparisons = await window.qcApi.listReagentComparisons();
      const selected = comparisons.find((item) => item.id === current.id);
      if (!selected) throw new Error('Phép so sánh đang chọn không còn tồn tại. Vui lòng tải lại trang.');
      if (selected.edit_version !== (saved?.data ?? current).edit_version || !sameRows(selected.rows, rowsDraft)) {
        await loadList();
        throw new Error('Hồ sơ đã thay đổi. Kiểm tra lại thông tin và dữ liệu đo trước khi in.');
      }
      const identity = await loadPrintIdentity('reagent');
      const { buildReagentReport } = await import('../lib/reagent-report');
      const html = buildReagentReport(selected, identity);
      const day = selected.date || (await window.qcApi.getBusinessClock()).today;
      const error = await printHtmlToPdf(html, reportFilenames('So sánh hoá chất', day, selected.reagent).pdf, { pageNumbers: true });
      if (error) await errorDialog(error);
    } catch (error) {
      const message = error instanceof Error && !error.message.includes('Error invoking remote method') ? error.message
        : 'Không thể tạo báo cáo so sánh hoá chất. Hãy kiểm tra kết nối và quyền in rồi thử lại.';
      await errorDialog(message, { title: 'Chưa xuất được PDF' });
    } finally {
      setPrinting(false);
    }
  }

  const ready = !draft?.error && !unsavedRows;
  const shown = ready ? result : null;
  const valid = validPairCount(rowsDraft, shown);
  const missingPairs = RC_MIN_PAIRS - valid;
  const status = draft?.error ? 'Chưa lưu' : !ready || missingPairs > 0 ? 'Đang nhập'
    : valid < RC_SCREENING_PAIRS ? `Còn ${RC_SCREENING_PAIRS - valid} cặp`
    : shown?.bias == null ? 'Chưa có Bias' : !shown.passBias ? 'Bias ngoài ngưỡng'
    : shown.passScreen ? 'Đạt sàng lọc' : 'Chờ xác nhận';
  const tone = shown?.passScreen ? 'ok' : shown?.enoughN && shown.bias != null && !shown.passBias ? 'rej' : 'warn';
  return (
    <div className={pageClass}>
      {header}
      {historyPanel}
      <div hidden={history}>
        <div className="rc-entry-grid" key={current.id} data-comparison-id={current.id}>
          <div className="panel rc-info-panel">
            <div className="panel-head">
              <h2>Thông tin so sánh</h2>
              <div className="rc-header-actions">
                {canEdit && <button className="btn ghost rc-edit-btn" disabled={!!draft || savingIds.has(comparisonId)}
                  onClick={() => setEditor({ mode: writable ? 'edit' : 'copy', source: current })}>
                  <RowActionIcon kind="edit" />{writable ? 'Sửa' : 'Dùng lại'}
                </button>}
                {addButton}
              </div>
            </div>
            <div className="rc-info-grid">
              <div className="rc-name-line">
                <strong className="rc-name">{current.reagent}</strong>
                <span>{current.unit}</span>
                <span className={'tag ' + state.tone}>{state.label}</span>
              </div>
              <div className="rc-lots">
                <div>Lô cũ<strong>{current.lot_old || '—'}</strong></div>
                <span aria-hidden="true">→</span>
                <div>{current.inventory_lot_id ? 'Lô mới từ kho' : 'Lô mới'}<strong>{current.lot_new || '—'}</strong></div>
              </div>
              <div className="rc-facts">
                <span><ReagentToolIcon type="date" />{vnDate(current.date, 'Chưa có ngày')}</span>
                <span><ReagentToolIcon type="user" />{current.operator || 'Chưa có người thực hiện'}</span>
                <span><ReagentToolIcon type="sample" />{current.sample_type}</span>
              </div>
              <div>Áp dụng: {reagentScopeText(current.scope) || 'Chưa chọn xét nghiệm'}</div>
            </div>
          </div>
          <div className="panel rc-assessment">
            <div className="panel-head"><h2>Đánh giá</h2><span className={'tag ' + tone} role="status">{status}</span></div>
            <div className="rc-score">
              <div className="rc-progress">
                <span>Cặp hợp lệ</span><span><b>{valid}</b> / {RC_SCREENING_PAIRS}</span>
                <progress max={RC_SCREENING_PAIRS} value={Math.min(valid, RC_SCREENING_PAIRS)} aria-label="Cặp hợp lệ" />
                {missingPairs > 0 && <span className="rc-pair-hint" role="status">
                  <InfoIcon />Cần thêm {missingPairs} cặp để hiển thị thống kê và biểu đồ.
                </span>}
              </div>
              <div className="rc-metrics">
                <div>Bias hiện tại<b className={shown?.bias == null ? '' : shown.passBias ? 'rc-bias-pass' : 'rc-bias-fail'}>
                  {shown?.bias == null ? '—' : fmt(shown.bias, 3) + '%'}
                </b></div>
                <div>Bias mục tiêu<b>&lt; {current.bias_target ?? 6}%</b></div>
                <div>Mức ý nghĩa (α)<b>{current.alpha ?? 0.05}</b></div>
              </div>
              <div className="rc-coverage-cell">
                <label className="rc-coverage-check" title={lotIssue || (coverageBlocked ? 'Cần lưu và đối chiếu dữ liệu trước khi xác nhận độ bao phủ.' : undefined)}>
                  <input type="checkbox" disabled={!writable || coverageBlocked} checked={!unsavedRows && !!current.coverage_confirmed} onChange={e => void meta({ coverageConfirmed: e.target.checked })} />
                  <span>Mẫu đã bao phủ khoảng đo và/hoặc điểm quyết định lâm sàng theo SOP</span>
                </label>
                {lotIssue && (result || (current.lot_old && current.lot_new)) && <span className="field-error">{lotIssue}</span>}
              </div>
              {writable && <>
                {closeIssue && !(lotIssue && (result || (current.lot_old && current.lot_new))) && <span className="rc-close-hint">{closeIssue}</span>}
                <AsyncButton className="btn teal rc-main-action" disabled={!!closeIssue} title={closeIssue || undefined}
                  busyLabel="Đang chốt…" onClick={closeCurrent}>
                  <RowActionIcon kind="lock" />Chốt hồ sơ
                </AsyncButton>
              </>}
              {canRecordChange && <button type="button" className="btn teal rc-main-action" disabled={!!listState.error}
                onClick={() => navigate('/events?lot=' + encodeURIComponent(current.inventory_lot_id)
                  + '&record=' + encodeURIComponent(current.id))}>Ghi đổi lô<RowActionIcon kind="next" /></button>}
            </div>
          </div>
          <div className="panel rc-pair-panel">
            <div className="panel-head table-title">
              <h2>Dữ liệu đo bắt cặp</h2>
              <button className="btn ghost rc-report-btn" onClick={printComparison} disabled={printing || !!draft?.error} aria-label="In PDF" title="In báo cáo PDF">
                <ReagentToolIcon type="report" />{printing ? 'Đang xuất…' : 'Báo cáo'}
              </button>
            </div>
            {draft?.error && <div className="alert rej" role="alert">Chưa lưu dữ liệu đo. {draft.error}{' '}
              {draft.stale ? <button className="btn ghost sm" onClick={async () => {
                if (!await confirmDialog('Bỏ các ô đang nhập và tải lại dữ liệu đã lưu?', { title: 'Tải lại cặp đo' })) return;
                if (!await loadList()) return;
                discardDraft(comparisonId);
              }}>Bỏ nháp và tải lại</button> : <button className="btn ghost sm" onClick={() => commitRows(rowsDraft)}>Thử lưu lại</button>}
            </div>}
            <ReagentPairs current={current} rows={rowsDraft} writable={writable} stale={!!draft?.stale}
              updateCell={updateCell} commitRows={commitRows} removePair={removePair} />
          </div>
        </div>
        {shown && <>
          <ReagentCharts comparison={current} compact />
          <CriteriaPanel result={shown} />
          <StatsPanel result={shown} />
        </>}
      </div>
      {editorModal}
    </div>
  );
}


