// So sánh hoá chất — workspace Clinical Precision, giữ tên class nghiệp vụ:
// "Thiết lập so sánh"
// (`rc-toolbar-panel`) → lưới 2 cột `rc-entry-grid` gồm "Thông tin đánh giá"
// (`rc-info-panel`, 10 trường) và "Dữ liệu đo bắt cặp" (`rc-pair-panel`, lưới
// có 2 cột tính sẵn Trung bình/Hiệu số) → "Kết quả thống kê"
// (`rc-stats-panel`) → "Tiêu chí chấp nhận & kết luận" (`rc-crit-panel`) →
// "Biểu đồ" (`rc-chart-panel`).
//
// Toàn bộ phép tính đến từ `calculateReagentComparison()` ở main — trang
// này chỉ trình bày, không tự tính lại thống kê nào.
import { reagentFiniteCell } from '../../main/domain/reagent-stats';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ComponentProps } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useCatalog } from '../lib/useCatalog';
import { useReagentStore } from '../store/reagent-store';
import { useManageStore } from '../store/manage-store';
import { useAuthStore } from '../store/auth-store';
import { canWrite, isAdmin } from '../lib/permissions';
import { PageHeader } from '../components/PageHeader';
import { EmptyState } from '../components/EmptyState';
import { LoadNotice, RefreshNotice } from '../components/LoadNotice';
import { DateField } from '../components/DateField';
import { Modal } from '../components/Modal';
import { useAsyncAction } from '../components/AsyncButton';
import { RowActionButton } from '../components/RowActionButton';
import { StatsPanel, CriteriaPanel, ReagentCharts } from '../components/ReagentResults';
import { fmtFixed, MIN_PAIRS } from '../lib/reagent-format';
import { ReagentToolIcon } from '../components/ReagentToolIcon';
import { PrintIcon } from '../components/PrintIcon';
import { QuickValuePicker } from '../components/QuickValuePicker';
import { showToast } from '../state/toast-store';
import { confirmDialog, errorDialog } from '../state/dialog-store';
import { printHtmlToPdf } from '../lib/export';
import { reportFilenames } from '../lib/report-filenames';
import { loadPrintIdentity } from '../lib/print-document';
import { useStoreInvalidation } from '../lib/useStoreInvalidation';
import { TEA_CATALOG } from '../../main/domain/tea-catalog';
import type { IpcResult, ReagentComparisonView, TeaRef } from '../../shared/qc-api';

/** Nhãn 1 phép so sánh trong ô chọn, dạng "<hoá chất> — <lô
 * cũ>→<lô mới>". */
function comparisonLabel(row: ReagentComparisonView): string {
  const lots = [row.lot_old, row.lot_new].filter(Boolean).join('→');
  return lots ? `${row.reagent} — ${lots}` : row.reagent;
}



function QuickPickerModal({ type, onPick, onClose }: { type: 'operator' | 'sampleType'; onPick: (value: string) => void; onClose: () => void }) {
  const label = type === 'operator' ? 'người thực hiện' : 'loại mẫu';
  const actions = useMemo(() => ({
    loadItems: () => window.qcApi.listReagentQuickValues({ type }),
    addItem: (value: string) => window.qcApi.addReagentQuickValue({ type, value }),
    removeItem: (index: number, value: string) => window.qcApi.removeReagentQuickValue({ type, index, value }),
  }), [type]);
  return <QuickValuePicker label={label} {...actions} onPick={onPick} onClose={onClose} />;
}

function CreateComparisonModal({ onClose, onCreate }: { onClose: () => void; onCreate: (name: string, unit: string) => Promise<boolean> }) {
  const [query, setQuery] = useState('');
  const { teaRefs } = useManageStore(useShallow((s) => ({ teaRefs: s.teaRefs })));
  const needle = query.trim().toLocaleLowerCase('vi');

  // Bảng TEa tham chiếu do trang Cấu hình chung sở hữu — đọc qua store của
  // nó và tự nạp lại khi ai sửa TEa ở đó, để danh sách gợi ý ở đây cũng đúng.
  useCatalog(['teaRefs']);
  const groups = useMemo(() => {
    const visible = makeTeaChoices(teaRefs).filter((item) => !needle || item.search.includes(needle));
    return visible.reduce<Record<string, TeaChoice[]>>((all, item) => {
      (all[item.section] ||= []).push(item);
      return all;
    }, {});
  }, [needle, teaRefs]);

  // Khoá chung cho Enter, nút tạo và danh mục: bấm đúp chỉ tạo một phép so sánh.
  const { busy, run: create } = useAsyncAction(onCreate);
  const createTyped = () => { void create(query.trim() || 'Hoá chất mới', ''); };

  return (
    <Modal title="Thêm hoá chất" onClose={onClose} guardUnsaved={false} busy={busy} footer={<button className="btn ghost" disabled={busy} onClick={onClose}>Đóng</button>}>
      <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); createTyped(); } }} placeholder="Tìm xét nghiệm hoặc gõ tên hoá chất mới..." aria-label="Tìm xét nghiệm hoặc nhập tên hoá chất mới" autoFocus />
      <div className="flow-control">
        <button className="refrow rc-create-typed" disabled={busy} onClick={createTyped}>+ Tạo {query.trim() ? `"${query.trim()}"` : 'hoá chất trống'}</button>
      </div>
      <div className="refcat">Danh mục TEa tham chiếu</div>
      {Object.keys(groups).length ? Object.entries(groups).map(([section, items]) => (
        <div className="rc-tea-category" key={section}>
          <div className="refcat">{section}</div>
          {items.map((item) => <button className="refrow" key={item.key} disabled={busy} onClick={() => { void create(item.name, item.unit); }}>{item.name}<span className="meta">{item.unit || 'Chưa có đơn vị'}</span></button>)}
        </div>
      )) : <EmptyState size="compact">Không tìm thấy trong danh mục TEa.</EmptyState>}
    </Modal>
  );
}

/** Danh sách phép so sánh đã nạp thành công trong phiên: quay lại trang thì
 * không hiện "Đang tải…" lần nữa (U30). */
let comparisonsLoadedOnce = false;

// Cập nhật những ô đang nghỉ khi máy khác lưu. Ô đang gõ giữ nguyên bản nháp
// và kiểm tra phiên bản lúc rời ô, kể cả khi danh sách vừa tải lại ở nền.
function MetadataInput({ defaultValue, onCommit, ...props }: Omit<ComponentProps<'input'>, 'defaultValue'> & {
  defaultValue: string | number;
  onCommit: (input: HTMLInputElement) => Promise<unknown>;
}) {
  const ref = useRef<HTMLInputElement>(null);
  const original = useRef('');
  useLayoutEffect(() => {
    const input = ref.current;
    if (input && document.activeElement !== input) input.value = String(defaultValue);
  }, [defaultValue]);
  return <input {...props} ref={ref} defaultValue={defaultValue}
    onFocus={event => { original.current = event.currentTarget.value; }}
    onBlur={async event => {
      const input = event.currentTarget;
      const typed = input.value;
      if (typed !== original.current) await onCommit(input);
      if (input.value === typed && document.activeElement !== input) input.value = input.defaultValue;
    }} />;
}

export function ReagentPage() {
  const store = useReagentStore(useShallow((s) => ({ comparisons: s.comparisons, create: s.create, remove: s.remove, saveMetadata: s.saveMetadata, saveRows: s.saveRows })));
  const role = useAuthStore((s) => s.user)?.role;
  const writable = canWrite(role);
  const admin = isAdmin(role);
  const [currentId, setCurrentId] = useState('');
  const [creating, setCreating] = useState(false);
  const [printing, setPrinting] = useState(false);
  // Chỉ nối tiếp các lượt lưu của chính biểu mẫu, không lấy phiên bản từ lần tải nền.
  type Save = Promise<IpcResult<ReagentComparisonView>>;
  const queue = useRef(new Map<string, { base: string; saved: Save }>());
  const [savingIds, setSavingIds] = useState<ReadonlySet<string>>(() => new Set());
  const metaFocus = useRef<string | null>(null);
  const pendingWrites = useRef(new Set<Promise<IpcResult<ReagentComparisonView>>>());

  function trackWrite(write: Promise<IpcResult<ReagentComparisonView>>) {
    const pending = write.then((saved) => {
      pendingWrites.current.delete(pending);
      return saved;
    }, (error) => {
      pendingWrites.current.delete(pending);
      return { ok: false as const, error: { code: 'write-failed', message: error instanceof Error ? error.message : 'Không lưu được phép so sánh.' } };
    });
    pendingWrites.current.add(pending);
    return pending;
  }
  const [quickType, setQuickType] = useState<'operator' | 'sampleType' | null>(null);
  type Rows = ReagentComparisonView['rows'];
  const [drafts, setDrafts] = useState<Record<string, { rows: Rows; version: string; error?: string; stale?: boolean }>>({});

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

  const selection = useMemo(
    () => currentId ? store.comparisons.find((c) => c.id === currentId) : store.comparisons[0],
    [store.comparisons, currentId],
  );
  // Cố định lựa chọn mặc định trước khi sửa tên làm đổi thứ tự danh sách.
  useLayoutEffect(() => {
    if (selection && !currentId) setCurrentId(selection.id);
  }, [selection, currentId]);

  if (listState.state !== 'ready') {
    return (
      <div>
        <PageHeader title="So sánh hoá chất" subtitle="Sàng lọc định lượng · hồi quy mô tả · Bland-Altman · phê duyệt theo SOP" />
        <LoadNotice state={listState.state} error={listState.error} what="danh sách phép so sánh" onRetry={() => { void loadList(); }} />
      </div>
    );
  }

  if (!selection) {
    return (
      <div>
        <PageHeader title="So sánh hoá chất" subtitle="Sàng lọc định lượng · hồi quy mô tả · Bland-Altman · phê duyệt theo SOP" />
        <div className="panel"><EmptyState>{currentId
          ? <>Phép so sánh đang chọn không còn trong danh sách. <button className="btn ghost" onClick={() => setCurrentId('')}>Chọn lại</button></>
          : 'Chưa có phép so sánh nào. Tạo mới để bắt đầu.'}</EmptyState></div>
      </div>
    );
  }

  const current = selection;
  const comparisonId = current.id;
  const draft = drafts[comparisonId];
  const rowsDraft = draft?.rows ?? current.rows;
  const result = current.result;
  const coverageBlocked = !!draft || savingIds.has(comparisonId) || !!listState.error;
  const unsavedRows = draft && (rowsDraft.length !== current.rows.length
    || rowsDraft.some(([oldValue, newValue], i) => oldValue !== current.rows[i][0] || newValue !== current.rows[i][1]));
  function enqueue(base: string, save: (version: string) => Save) {
    const previous = queue.current.get(comparisonId);
    const saved = trackWrite(previous ? previous.saved.then(result => {
      if (!result.ok) return result;
      return save(previous.base === base ? result.data.edit_version : base);
    }) : save(base));
    queue.current.set(comparisonId, { base, saved });
    if (!previous) setSavingIds(new Set(queue.current.keys()));
    void saved.then(result => {
      if (queue.current.get(comparisonId)?.saved === saved) {
        queue.current.delete(comparisonId);
        setSavingIds(new Set(queue.current.keys()));
      }
      if (result.ok) {
        if (metaFocus.current === base) metaFocus.current = result.data.edit_version;
        setDrafts(prev => prev[comparisonId]?.version === base
          ? { ...prev, [comparisonId]: { ...prev[comparisonId], version: result.data.edit_version } } : prev);
      }
    });
    return saved;
  }
  const meta = async (data: Record<string, unknown>) => {
    // Xác nhận phải gắn với bản đã xem. Không nối nó sau một lượt ghi đang
    // chờ, vì lượt ghi ấy có thể trả về phiên bản mới mà người dùng chưa thấy.
    if ('coverageConfirmed' in data && (coverageBlocked || queue.current.has(comparisonId))) return;
    const base = metaFocus.current ?? current.edit_version;
    metaFocus.current = null;
    const saved = await enqueue(base, version => store.saveMetadata(current.id, data, version));
    if (!saved.ok) {
      if (saved.error.code === 'stale') await loadList();
      await errorDialog(saved.error.message, { title: 'Chưa lưu được thông tin' });
    } else if (current.coverage_confirmed && !saved.data.coverage_confirmed && !('coverageConfirmed' in data)) {
      showToast('Thông tin mẫu đã đổi. Cần xác nhận lại độ bao phủ.');
    }
    return saved;
  };
  function commitRequired(input: HTMLInputElement, field: 'reagent' | 'biasTarget' | 'alpha') {
    return meta({ [field]: field === 'reagent' || input.value === '' ? input.value : Number(input.value) });
  }
  const wp = { disabled: !writable || !!draft?.stale };

  function updateCell(rowIndex: number, col: 0 | 1, value: string) {
    const rows = rowsDraft.slice();
    rows[rowIndex] = [...rows[rowIndex]];
    rows[rowIndex][col] = value;
    setDrafts(prev => ({ ...prev, [comparisonId]: { rows, version: draft?.version ?? current.edit_version, error: draft?.error, stale: draft?.stale } }));
  }
  async function commitRows(rows: Rows) {
    const id = comparisonId;
    const version = draft?.version ?? current.edit_version;
    if (draft?.stale) return;
    setDrafts(prev => ({ ...prev, [id]: { rows, version } }));
    const saved = await enqueue(version, expected => store.saveRows(id, rows, expected));
    if (saved.ok && current.coverage_confirmed && !saved.data.coverage_confirmed) {
      showToast('Dữ liệu đo đã đổi. Cần xác nhận lại độ bao phủ mẫu.');
    }
    // Một lượt lưu về chậm không được xoá phần đang nhập ở ô kế tiếp.
    setDrafts(prev => {
      if (prev[id]?.rows !== rows) return prev;
      if (!saved.ok) return { ...prev, [id]: { rows, version, error: saved.error.message, stale: saved.error.code === 'stale' } };
      const next = { ...prev };
      delete next[id];
      return next;
    });
  }

  function removePair(index: number) {
    const remaining = rowsDraft.filter((_, i) => i !== index);
    // Giữ một dòng nhập trống khi xoá mẫu cuối. IPC vẫn từ chối gói rỗng
    // để một yêu cầu thiếu dữ liệu không thể xoá toàn bộ số đo.
    return commitRows(remaining.length ? remaining : [['', '']]);
  }

  async function removeCurrent() {
    if (!(await confirmDialog(`Xoá phép so sánh "${current.reagent}"? Dữ liệu đã nhập sẽ mất.`, { title: 'Xoá phép so sánh', intent: 'delete', danger: true, confirmLabel: 'Xoá phép so sánh' }))) return;
    const r = await store.remove(current.id, current.edit_version);
    if (!r.ok) await errorDialog(r.error.message);
    else setCurrentId('');
  }

  async function createFromTea(name: string, unit: string): Promise<boolean> {
    const created = await store.create(name, unit);
    if (!created.ok) {
      await errorDialog(created.error.message, { title: 'Chưa tạo được phép so sánh' });
      return false;
    }
    setCurrentId(created.data.id);
    setCreating(false);
    return true;
  }

  /** Chờ các ô vừa rời focus lưu xong rồi lấy lại đúng phép so sánh đang chọn. */
  async function printComparison() {
    if (printing || draft?.error) return;
    setPrinting(true);
    try {
      const writes = await Promise.all([...pendingWrites.current]);
      if (writes.some((saved) => !saved.ok)) throw new Error('Chưa lưu được dữ liệu. Vui lòng kiểm tra lại trước khi in PDF.');
      const comparisons = await window.qcApi.listReagentComparisons();
      const selected = comparisons.find((item) => item.id === current.id);
      if (!selected) throw new Error('Phép so sánh đang chọn không còn tồn tại. Vui lòng tải lại trang.');
      if (JSON.stringify(selected.rows) !== JSON.stringify(rowsDraft)) {
        await loadList();
        throw new Error('Dữ liệu đo đã thay đổi. Kiểm tra lại bảng trước khi in.');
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

  return (
    <div>
      <PageHeader title="So sánh hoá chất" subtitle="Sàng lọc định lượng · hồi quy mô tả · Bland-Altman · phê duyệt theo SOP" />
      <RefreshNotice error={listState.error} what="danh sách phép so sánh" onRetry={() => { void loadList(); }} />

      <div className="panel rc-toolbar-panel">
        <h2 className="panel-title">Thiết lập so sánh</h2>
        <div className="rc-toolbar">
          <div className="field rc-toolbar-selcol">
            <label htmlFor="rcSel">Chọn hoá chất</label>
            <select id="rcSel" aria-label="Chọn hoá chất" value={current.id} onChange={(e) => setCurrentId(e.target.value)}>
              {store.comparisons.map((c) => <option key={c.id} value={c.id}>{comparisonLabel(c)}</option>)}
            </select>
          </div>
          <div className="rc-toolbar-primary"><div>
            {writable && <button className="btn teal rc-add-btn" onClick={() => setCreating(true)}>+ Thêm</button>}
            {admin && <button className="btn danger rc-delete-btn" onClick={removeCurrent} disabled={store.comparisons.length <= 1} title={store.comparisons.length <= 1 ? 'Cần giữ lại ít nhất một phép so sánh' : undefined}><ReagentToolIcon type="trash" /> Xoá</button>}
            <button className="btn teal rc-report-btn" onClick={printComparison} disabled={printing || !!draft?.error}><PrintIcon />{printing ? 'Đang xuất…' : 'In PDF'}</button>
          </div></div>
        </div>
      </div>

      <div className="rc-entry-grid" key={current.id}>
        <div className="panel rc-info-panel">
          <h2 className="panel-title">Thông tin đánh giá</h2>
          <div className="rc-info-grid" onFocusCapture={() => { metaFocus.current = current.edit_version; }}>
            <div className="field rc-field"><label htmlFor="rc-reagent">Tên hoá chất</label><MetadataInput {...wp} id="rc-reagent" defaultValue={current.reagent} placeholder="Tên hoá chất / xét nghiệm" onCommit={(input) => commitRequired(input, 'reagent')} /></div>
            <div className="field rc-field"><label htmlFor="rc-unit">Đơn vị</label><MetadataInput {...wp} id="rc-unit" defaultValue={current.unit} placeholder="mmol/L..." onCommit={(input) => meta({ unit: input.value })} /></div>
            <div className="field rc-field"><label htmlFor="rc-lot-old">Số lô cũ</label><MetadataInput {...wp} id="rc-lot-old" aria-label="Số lô cũ" defaultValue={current.lot_old} onCommit={(input) => meta({ lotOld: input.value })} /></div>
            <div className="field rc-field"><label htmlFor="rc-lot-new">Số lô mới</label><MetadataInput {...wp} id="rc-lot-new" aria-label="Số lô mới" defaultValue={current.lot_new} onCommit={(input) => meta({ lotNew: input.value })} /></div>
            <div className="field rc-field rc-date-field">
              <label htmlFor="rc-date">Ngày thực hiện</label>
              <DateField id="rc-date" value={current.date} {...wp} onChange={(v) => meta({ date: v })} />
            </div>
            <div className="field rc-field">
              <label htmlFor="rc-operator">Người thực hiện</label>
              <div className="rc-quick-field">
                <MetadataInput {...wp} id="rc-operator" defaultValue={current.operator} placeholder="Họ tên" onCommit={(input) => meta({ operator: input.value })} />
                <button type="button" className="rc-icon-btn" {...wp} onClick={() => setQuickType('operator')} title="Chọn nhanh người thực hiện" aria-label="Chọn nhanh người thực hiện"><ReagentToolIcon type="user" /></button>
              </div>
            </div>
            <div className="field rc-field">
              <label htmlFor="rc-sample-type">Loại mẫu</label>
              <div className="rc-quick-field">
                <MetadataInput {...wp} id="rc-sample-type" defaultValue={current.sample_type} placeholder="Loại mẫu" onCommit={(input) => meta({ sampleType: input.value })} />
                <button type="button" className="rc-icon-btn" {...wp} onClick={() => setQuickType('sampleType')} title="Chọn nhanh loại mẫu" aria-label="Chọn nhanh loại mẫu"><ReagentToolIcon type="sample" /></button>
              </div>
            </div>
            <div className="field rc-field"><label htmlFor="rc-bias-target">Bias mong muốn (%)</label><MetadataInput {...wp} id="rc-bias-target" aria-label="Bias mong muốn (%)" type="number" step="any" defaultValue={current.bias_target ?? 6} onCommit={(input) => commitRequired(input, 'biasTarget')} /></div>
            <div className="field rc-field"><label htmlFor="rc-alpha">Mức ý nghĩa (α, alpha)</label><MetadataInput {...wp} id="rc-alpha" aria-label="Mức ý nghĩa (alpha)" type="number" step="any" defaultValue={current.alpha ?? 0.05} onCommit={(input) => commitRequired(input, 'alpha')} /></div>
            <div className="field rc-field rc-coverage-cell">
              <label className="rc-coverage-check" title={coverageBlocked ? 'Cần lưu và đối chiếu dữ liệu trước khi xác nhận độ bao phủ.' : undefined}>
                <input type="checkbox" disabled={!writable || coverageBlocked} checked={!unsavedRows && !!current.coverage_confirmed} onChange={(e) => meta({ coverageConfirmed: e.target.checked })} />
                <span>Mẫu đã bao phủ khoảng đo và/hoặc điểm quyết định lâm sàng theo SOP</span>
              </label>
            </div>
          </div>
        </div>

        <div className="panel rc-pair-panel">
          <h2 className="panel-title table-title">Dữ liệu đo bắt cặp</h2>
          {draft?.error && <div className="alert rej" role="alert">Chưa lưu dữ liệu đo. {draft.error}{' '}
            {draft.stale ? <button className="btn ghost sm" onClick={async () => {
              if (!await confirmDialog('Bỏ các ô đang nhập và tải lại dữ liệu đã lưu?', { title: 'Tải lại cặp đo' })) return;
              if (!await loadList()) return;
              setDrafts(prev => { const next = { ...prev }; delete next[comparisonId]; return next; });
            }}>Bỏ nháp và tải lại</button> : <button className="btn ghost sm" onClick={() => commitRows(rowsDraft)}>Thử lưu lại</button>}
          </div>}
          <div className="rc-pair-wrap">
            <div className="rc-pair-head">
              <div>Mẫu</div>
              <div>Lô cũ: {current.lot_old || '—'}</div>
              <div>Lô mới: {current.lot_new || '—'}</div>
              <div>Trung bình</div>
              <div>Hiệu số (cũ − mới)</div>
              <div></div>
            </div>
            {rowsDraft.map((row, i) => {
              const o = reagentFiniteCell(row[0]), nv = reagentFiniteCell(row[1]);
              const both = o !== null && nv !== null;
              const dif = both ? o - nv : null;
              return (
                <div className="rc-pair-row" data-rc-row={i} key={`${rowsDraft.length}-${i}`}>
                  <div className="rc-idx">{i + 1}</div>
                  <input {...wp} type="number" step="any" placeholder="–" aria-label={`Mẫu ${i + 1} – lô cũ`} value={row[0]} onChange={(e) => updateCell(i, 0, e.target.value)} onBlur={() => { if (draft) void commitRows(rowsDraft); }} />
                  <input {...wp} type="number" step="any" placeholder="–" aria-label={`Mẫu ${i + 1} – lô mới`} value={row[1]} onChange={(e) => updateCell(i, 1, e.target.value)} onBlur={() => { if (draft) void commitRows(rowsDraft); }} />
                  <div className={both ? 'rc-calc' : 'rc-calc is-empty'}>{both ? fmtFixed((o + nv) / 2) : '–'}</div>
                  <div className={dif == null ? 'rc-calc is-empty' : 'rc-calc dif'}>{dif != null ? fmtFixed(dif) : '–'}</div>
                  {writable
                    ? <RowActionButton kind="delete" label={`Xoá dòng mẫu ${i + 1}`} disabled={draft?.stale || (rowsDraft.length === 1 && !row[0] && !row[1])} onClick={() => removePair(i)} />
                    : <span></span>}
                </div>
              );
            })}
          </div>
          {writable && (
            <div className="rc-pair-actions">
              <button className="btn ghost sm" disabled={draft?.stale} onClick={() => commitRows([...rowsDraft, ['', '']])}>+ Thêm mẫu</button>{' '}
              <button className="btn ghost sm" disabled={draft?.stale} onClick={async () => { if (await confirmDialog('Xoá toàn bộ dữ liệu đã nhập của phép so sánh này?', { title: 'Xoá dữ liệu', intent: 'delete', danger: true, confirmLabel: 'Xoá dữ liệu' })) commitRows([['', ''], ['', ''], ['', ''], ['', ''], ['', '']]); }}>Xoá dữ liệu</button>
            </div>
          )}
          <div className="hint rc-pair-hint">
            Nhập tối thiểu {MIN_PAIRS} cặp để tính mô tả; để phần mềm đánh dấu “đạt sàng lọc” cần ≥20 cặp hợp lệ, bao phủ khoảng đo/điểm quyết định lâm sàng và %bias trong giới hạn SOP. Không dùng p-value để tự chấp nhận lô.
          </div>
        </div>
      </div>

      {!draft?.error && !unsavedRows && <>
      <StatsPanel result={result} />
      <CriteriaPanel result={result} />

      <ReagentCharts comparison={current} />
      </>}

      {creating && <CreateComparisonModal onClose={() => setCreating(false)} onCreate={createFromTea} />}
      {quickType && (
        <QuickPickerModal type={quickType} onClose={() => setQuickType(null)}
          onPick={(value) => { meta(quickType === 'operator' ? { operator: value } : { sampleType: value }); setQuickType(null); }} />
      )}
    </div>
  );
}

type TeaChoice = { key: string; name: string; unit: string; section: string; search: string };

function teaChoiceName(name: string, abbreviation = ''): string {
  return abbreviation && abbreviation.trim().toLocaleLowerCase('vi') !== name.trim().toLocaleLowerCase('vi')
    ? `${name} (${abbreviation})` : name;
}

/** Danh mục của modal tạo PHẢI dùng đúng nguồn dữ liệu tab TEa: catalog mặc
 * định cộng các analyte TEa do PXN thêm/cập nhật, không có danh sách hoá chất
 * riêng cho So sánh hoá chất. */
function makeTeaChoices(refs: TeaRef[]): TeaChoice[] {
  const byKey = new Map<string, TeaChoice>();
  for (const row of TEA_CATALOG) {
    const name = teaChoiceName(row.name, row.abbr);
    byKey.set(row.id, { key: row.id, name, unit: row.unit, section: row.section, search: `${name} ${row.name} ${row.abbr} ${row.unit} ${row.section}`.toLocaleLowerCase('vi') });
  }
  for (const row of refs) {
    const key = row.analyte_id || `custom:${row.name.toLocaleLowerCase('vi')}:${row.unit.toLocaleLowerCase('vi')}`;
    const original = byKey.get(key);
    const name = original?.name || row.name;
    const unit = row.unit || original?.unit || '';
    const section = row.section || original?.section || 'Khác';
    byKey.set(key, { key, name, unit, section, search: `${name} ${row.name} ${unit} ${section}`.toLocaleLowerCase('vi') });
  }
  return [...byKey.values()].sort((left, right) => left.section.localeCompare(right.section, 'vi') || left.name.localeCompare(right.name, 'vi'));
}


