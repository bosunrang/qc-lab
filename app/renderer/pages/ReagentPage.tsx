// Toàn bộ phép tính đến từ `calculateReagentComparison()` ở main — trang
// này chỉ trình bày, không tự tính lại thống kê nào.
import { reagentCloseIssue, reagentLotIssue, reagentScopeText, reagentZonePending, reagentZoneText } from '../../main/domain/reagent-validation';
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
import { hasComparison, reagentState, sameRows, screeningLabel, validPairCount } from '../lib/reagent-view';
import { ReagentHistory } from './ReagentHistory';
import { ReagentEditor, type ReagentEditorMode } from './ReagentEditor';
import { StockReview, type OpenComparison } from './ReagentLotReview';
import { QuickScope } from './ReagentScopePicker';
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
  const store = useReagentStore(useShallow(({ comparisons, create, finish, reviewZones, saveMetadata, saveRows }) =>
    ({ comparisons, create, finish, reviewZones, saveMetadata, saveRows })));
  const role = useAuthStore((s) => s.user)?.role;
  const canEdit = canWrite(role);
  const admin = isAdmin(role) && !isLanStation();
  const [history, setHistory] = useState(false);
  const [currentId, setCurrentId] = useState(() => params.get('record') || '');
  const { today } = useBusinessDay();
  // Giữ đúng phiên bản lúc mở hộp sửa, kể cả khi máy khác cập nhật trong lúc nhập.
  const [review, setReview] = useState<ReagentComparisonView | null>(null);
  const [scopeSource, setScopeSource] = useState<ReagentComparisonView | null>(null);
  const [editor, setEditor] = useState<{ mode: ReagentEditorMode; source?: ReagentComparisonView; initialLot?: string; reviewedKey?: string } | null>(() => {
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
  const openComparison: OpenComparison = async (row, link) => {
    if (link) {
      if (!canEdit || !canLink || row.review || row.inventory_lot_id || drafts[row.id] || pendingSave(row.id) || listState.error) {
        throw new Error('Kiểm tra quyền, trạng thái và dữ liệu chưa lưu của hồ sơ trước khi liên kết.');
      }
      const saved = await enqueue(row.id, row.edit_version, version => store.saveMetadata(row.id,
        { inventoryLotId: link.value, lotNew: link.code }, version), true);
      if (!saved.ok) {
        await loadList();
        throw new Error(saved.error.message);
      }
      showToast('Đã liên kết lô kho. Cần xác nhận lại độ bao phủ mẫu.');
    }
    setReview(null);
    setEditor(null);
    openRecord(row.id);
  };
  const editorModal = editor && canEdit && <ReagentEditor {...editor} today={today} onOpen={openComparison} onClose={() => setEditor(null)}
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
  const historyPanel = <ReagentHistory hidden={!history} records={records} onSelect={openRecord} canLink={canLink} />;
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
  const zonePending = reagentZonePending(current);
  const closed = current.review?.state === 'closed';
  const canRecordChange = closed && !zonePending && canEdit && canRecord && latestForLot && latestForLot.id === current.id
    && result?.passScreen && current.scope.length > 0;
  const changeReason = listState.error ? 'Cần tải lại hồ sơ.'
    : !canEdit || !canRecord ? 'Tài khoản chưa có đủ quyền ghi đổi lô.'
    : latestForLot && latestForLot.id !== current.id ? 'Đã có hồ sơ mới hơn cho lô này.'
    : !result?.passScreen ? 'Hồ sơ không đạt sàng lọc.'
    : !current.inventory_lot_id && !current.scope.length ? 'Hồ sơ chưa liên kết kho và chưa chọn xét nghiệm áp dụng.'
    : !current.inventory_lot_id ? 'Hồ sơ chưa liên kết kho.'
    : 'Hồ sơ chưa chọn xét nghiệm áp dụng.';
  const canUpdate = !draft && !savingIds.has(comparisonId) && !listState.error;
  const scopeText = reagentScopeText(current.scope);
  const closeIssue = !writable ? '' : listState.error ? 'Tải lại hồ sơ trước khi chốt.'
    : draft?.error ? 'Kiểm tra lại dữ liệu chưa lưu.'
    : draft || savingIds.has(comparisonId) ? 'Đang lưu dữ liệu…'
    : !today ? 'Chưa xác định được ngày làm việc.' : reagentCloseIssue(current, today);

  async function closeCurrent() {
    if (!writable || closeIssue || result?.bias == null || pendingSave(comparisonId)) return;
    const outcome = result?.passScreen ? 'Đạt sàng lọc' : 'Không đạt sàng lọc';
    const message = `${current.reagent} · Lô ${current.lot_old} → ${current.lot_new}\n`
      + (current.scope.length ? `Áp dụng: ${reagentScopeText(current.scope)}\n` : '')
      + `${outcome} · ${result.N} cặp · Bias ${fmt(result.bias, 3)}%\n`
      + (result.needsReview ? `${reagentZoneText(result)}\nQuản trị viên cần xem xét trước khi ghi đổi lô.\n` : '')
      + (canLink && !current.inventory_lot_id ? '\nChưa liên kết kho. Sau khi chốt, bạn sẽ không thể gắn lô kho vào hồ sơ này.\n' : '')
      + `\nSau khi chốt, hồ sơ chỉ có thể xem lại.`;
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

  async function reviewCurrent() {
    if (!admin || !result) return;
    const reason = await reasonDialog({
      title: 'Xem xét Bias theo vùng nồng độ', label: 'Lý do đồng ý dùng lô mới', minLength: 5, confirmLabel: 'Đồng ý dùng lô',
      message: `${current.reagent} · Lô ${current.lot_old} → ${current.lot_new}. Ngưỡng ${result.biasT}%. ${reagentZoneText(result)}.`,
    });
    if (!reason) return;
    const saved = await store.reviewZones(comparisonId, current.edit_version, reason);
    if (saved.ok) showToast('Đã ghi quyết định xem xét');
    else await errorDialog(saved.error.message, { title: 'Chưa ghi được quyết định' });
  }

  const meta = async (data: ReagentDetails | { coverageConfirmed: boolean } | { testIds: string[] }, base = current.edit_version) => {
    // Xác nhận phải gắn với bản đã xem. Không nối nó sau một lượt ghi đang
    // chờ, vì lượt ghi ấy có thể trả về phiên bản mới mà người dùng chưa thấy.
    if (!writable) return;
    if ('coverageConfirmed' in data && (coverageBlocked || pendingSave(comparisonId))) return;
    const saved = await enqueue(comparisonId, base, version => store.saveMetadata(comparisonId, { ...data }, version),
      !('reagent' in data));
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
  const showCoverage = valid >= RC_SCREENING_PAIRS;
  // Thanh tiến độ và ô xác nhận đã thể hiện các bước còn thiếu khi đang nhập.
  const status = draft?.error ? 'Chưa lưu' : showCoverage && shown && (shown.passScreen || !shown.passBias || shown.bias == null)
    ? screeningLabel(current) : '';
  const showCloseIssue = showCoverage && canUpdate && !lotIssue && closeIssue &&
    (current.coverage_confirmed || (current.inventory_lot_id && !current.scope.length));
  const tone = shown?.passScreen && !zonePending ? 'ok' : shown?.enoughN && shown.bias != null && !shown.passBias ? 'rej' : 'warn';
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
              <div className="rc-links">
                {canLink && <div>
                  <span>{current.inventory_lot_id ? 'Đã liên kết lô kho' : 'Chưa có liên kết với kho'}</span>
                  {(current.inventory_lot_id || writable && current.lot_new) && <button className="btn ghost sm"
                    disabled={!current.inventory_lot_id && !canUpdate} onClick={() => setReview(current)}>
                    {current.inventory_lot_id ? 'Xem lô' : 'Đối chiếu lô'}
                  </button>}
                </div>}
                <div>
                  {current.scope.length > 1 ? <details><summary>{current.scope.length} xét nghiệm · {new Set(current.scope.map(item => item.instrument_id)).size} máy</summary>
                    {scopeText}</details> : <span>{scopeText || 'Chưa chọn xét nghiệm'}</span>}
                  {writable && <button className="btn ghost sm" disabled={!canUpdate} onClick={() => setScopeSource(current)}>
                    {current.scope.length ? 'Thay đổi' : 'Chọn'}</button>}
                </div>
              </div>
            </div>
          </div>
          <div className="panel rc-assessment">
            <div className="panel-head"><h2>Đánh giá</h2><div className="rc-statuses" role="status">
              {status && current.review?.state !== 'cancelled' && <span className={'tag ' + tone}>{status}</span>}
              <span className={'tag rc-record-state ' + state.tone}>{state.label}</span>
            </div></div>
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
              {showCoverage && <div className="rc-coverage-cell">
                <label className="rc-coverage-check" title={lotIssue || (coverageBlocked ? 'Cần lưu và đối chiếu dữ liệu trước khi xác nhận độ bao phủ.' : undefined)}>
                  <input type="checkbox" disabled={!writable || coverageBlocked} checked={!unsavedRows && !!current.coverage_confirmed} onChange={e => void meta({ coverageConfirmed: e.target.checked })} />
                  <span>Mẫu đã bao phủ khoảng đo và/hoặc điểm quyết định lâm sàng theo SOP</span>
                </label>
                {lotIssue && <span className="field-error">{lotIssue}</span>}
              </div>}
              {closed && !zonePending && <div className="rc-change-hint"><InfoIcon /><span>{canRecordChange && !listState.error
                ? <><b>Có thể ghi đổi lô.</b> Đối chiếu phê duyệt theo SOP trước khi ghi.</>
                : <><b>Chưa thể ghi đổi lô.</b> {changeReason}</>}</span></div>}
              {writable && <>
                {showCloseIssue && <span className="rc-close-hint">{closeIssue}</span>}
                <AsyncButton className="btn teal rc-main-action" disabled={!!closeIssue} title={closeIssue || undefined}
                  busyLabel="Đang chốt…" onClick={closeCurrent}>
                  <RowActionIcon kind="lock" />Chốt hồ sơ
                </AsyncButton>
              </>}
              {zonePending && closed && <>
                <span className="rc-close-hint">Có vùng nồng độ chạm hoặc vượt ngưỡng Bias. Quản trị viên cần xem xét trên máy chính trước khi ghi đổi lô.</span>
                {admin && <AsyncButton className="btn teal rc-main-action" disabled={!!listState.error} busyLabel="Đang ghi…" onClick={reviewCurrent}>Xem xét</AsyncButton>}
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
      {review && canLink && (review.inventory_lot_id || writable) && <StockReview current={review}
        close={() => setReview(null)} open={openComparison} create={(initialLot, reviewedKey) => {
          setReview(null);
          setEditor({ mode: 'new', initialLot, reviewedKey });
        }} />}
      {scopeSource && writable && scopeSource.id === current.id && <QuickScope source={scopeSource}
        close={() => setScopeSource(null)} save={async testIds => {
          const saved = await meta({ testIds }, scopeSource.edit_version);
          if (saved?.ok) setScopeSource(null);
        }} />}
    </div>
  );
}


