import { FormErrorMessage } from '../../components/FormErrorMessage';
// Tab "TransitionsTab" của trang Cấu hình chung — tách khỏi ManagePage.tsx
// (2026-09-03) khi file đó lên 1121 dòng gồm 6 tab. Phần dùng chung ở ./shared.
//
// Viết lại 2026-09-03 (lần 2): modal có 1 ô "Trạng thái" chọn được cả 4 giá
// trị + 1 nút Lưu DUY NHẤT — không phải các nút hành động tách rời (Kích
// hoạt/Chấp nhận/Không chấp nhận) như bản trước, thiết kế mà người dùng đã
// yêu cầu bỏ.
import { useEffect, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useManageStore } from '../../store/manage-store';
import { Modal } from '../../components/Modal';
import { DateField } from '../../components/DateField';
import { RowActionButton } from '../../components/RowActionButton';
import { SearchSelect } from '../../components/SearchSelect';
import { filterLotOptions } from '../../lib/search-options';
import { reportFormError, confirmDialog, infoDialog, errorDialog, reauthDialog } from '../../state/dialog-store';
import { readTarget, syncTargetRange, targetInputText } from '../../lib/target-range';
import { vnDate } from '../../lib/format';
import { usePageDay } from '../../lib/useBusinessDay';
import { TableTitle } from '../../components/TableTitle';
import { EmptyState, panelLabels, useConfigList, RequiredMark } from './shared';
import { normalizeSearch } from '../../lib/useTestSelection';
import type { LotTransition } from '../../../shared/qc-api';
import { useAsyncAction } from '../../components/AsyncButton';
import { formError, formErrorFrom, type FieldErrorMap, type FormError } from '../../lib/field-error';
import { useInvalidField } from '../../lib/useInvalidField';

/** Mã lỗi `createLotTransition` (`validateLotTransition` + handler) → ô cần
 * sửa. Thiếu lô thì chỉ vào ô lô còn trống. `duplicate-transition` và
 * `missing-target` không gắn ô: lỗi thuộc cả bộ Panel/lô hoặc bảng Mean/SD. */
const TRANSITION_FIELD_ERRORS: FieldErrorMap = {
  'missing-panel': 'panelId', 'missing-lots': ['transition-from-lot', 'transition-to-lot'], 'same-lot': 'transition-to-lot',
  'different-levels': 'transition-to-lot', 'no-target-tests': 'transition-from-lot', 'accepted-immutable': 'status',
  'transition-changed': 'status', 'parallel-conflict': 'status',
};

type Criterion = { testId: string; level: number; mean: number; sd: number; low?: number | null; high?: number | null };

const TARGET_FIELDS = [
  { field: 'mean', label: 'Mean mới', placeholder: 'Nhập Mean' },
  { field: 'sd', label: 'SD mới', placeholder: 'Nhập SD' },
  { field: 'low', label: 'Giới hạn dưới', placeholder: 'Dưới' },
  { field: 'high', label: 'Giới hạn trên', placeholder: 'Trên' },
] as const;


/** Giờ:phút + ngày dạng Việt Nam; giá trị không hợp lệ thì trả rỗng. */
function formatDateTimeVN(value: string): string {
  const date = new Date(value);
  return isNaN(+date) ? '' : date.toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }) + ' ' + date.toLocaleDateString('vi-VN');
}


const STATUS_TEXT: Record<string, { text: string; cls: string }> = {
  active: { text: 'Đang chạy song song', cls: 'warn' },
  accepted: { text: 'Chấp nhận lô mới', cls: 'ok' },
  rejected: { text: 'Không chấp nhận', cls: 'rej' },
};
function statusOf(status: string) { return STATUS_TEXT[status] || { text: 'Dự kiến', cls: 'none' }; }

export function TransitionsTab({ onGoPanels, onGoLots }: { onGoPanels?: () => void; onGoLots?: () => void } = {}) {
  const today = usePageDay();
  const { lotTransitions, panels, lots, tests, instruments, levelsByTestId, loadLevels, createLotTransition, removeLotTransition } = useManageStore(useShallow((s) => ({ lotTransitions: s.lotTransitions, panels: s.panels, lots: s.lots, tests: s.tests, instruments: s.instruments, levelsByTestId: s.levelsByTestId, loadLevels: s.loadLevels, createLotTransition: s.createLotTransition, removeLotTransition: s.removeLotTransition })));
  const [draftStatus, setDraftStatus] = useState<LotTransition['status']>('planned');
  const [targetQuery, setTargetQuery] = useState('');
  const targetNeedle = normalizeSearch(targetQuery);
  const panelNames = panelLabels(panels, instruments);
  const lotsById = new Map(lots.map(lot => [lot.id, lot]));
  const list = useConfigList(lotTransitions, 'hồ sơ', 'Phân trang chuyển tiếp lô', tr =>
    [panelNames.get(tr.panel_id), lotsById.get(tr.from_lot_id)?.lot_no, lotsById.get(tr.to_lot_id)?.lot_no, statusOf(tr.status).text].join(' '));


  function transitionToNo(lotId: string): string {
    const accepted = lotTransitions.find((tr) => tr.from_lot_id === lotId && tr.status === 'accepted');
    return accepted ? lots.find((lot) => lot.id === accepted.to_lot_id)?.lot_no || '' : '';
  }

  function lotOption(lot: (typeof lots)[number]) {
    const next = lot.depleted && transitionToNo(lot.id);
    const suffix = lot.depleted ? ` · ${next ? `đã chuyển tiếp qua lô ${next}` : 'đã hết QC'}` : '';
    return { value: lot.id, label: `${lot.lot_no} · Mức ${lot.level}${suffix}`, keywords: lot.lot_no };
  }

  async function removeTransition(tr: LotTransition) {
    if (!(await confirmDialog('Xoá dòng chuyển tiếp lô này?', { title: 'Xoá dòng chuyển tiếp lô', intent: 'delete', danger: true, confirmLabel: 'Xoá' }))) return;
    const result = await removeLotTransition(tr.id);
    if (!result.ok) await errorDialog(result.error.message);
  }
  const [creating, setCreating] = useState<'new' | LotTransition | null>(null);
  const [err, setErr] = useState<FormError | null>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const errorId = useInvalidField(formRef, err);
  const [draftPanelId, setDraftPanelId] = useState('');
  const [draftFromLotId, setDraftFromLotId] = useState('');
  const [draftToLotId, setDraftToLotId] = useState('');
  const [showLimits, setShowLimits] = useState(false);
  const [edited, setEdited] = useState<Record<string, boolean>>({});
  const editing = creating && creating !== 'new' ? creating : null;
  const approved = editing?.status === 'accepted';
  const needsTargets = draftStatus === 'accepted' && !approved;
  const draftPanel = panels.find((panel) => panel.id === draftPanelId);
  // Chỉ xét nghiệm thuộc Panel và ĐANG dùng lô cũ mới là đối tượng của một
  // hồ sơ chuyển lô. Khi không có dòng nào thì
  // không thể chuyển tiếp (hay thay lô) cho Panel đó.
  const panelTests = tests.filter(test => draftPanel?.testIds.includes(test.id));
  const panelLotIds = new Set(panelTests.flatMap(test => (levelsByTestId[test.id] || []).map(level => level.qc_lot_id)));
  const draftTests = panelTests.filter(test => levelsByTestId[test.id]?.some(level => level.qc_lot_id === draftFromLotId));
  const draftFromLot = lots.find((lot) => lot.id === draftFromLotId);
  const draftToLot = lots.find((lot) => lot.id === draftToLotId);
  const oldOptions = lots.filter(lot => !lot.depleted || lot.id === draftFromLotId)
    .sort((a, b) => Number(panelLotIds.has(b.id)) - Number(panelLotIds.has(a.id))).map(lotOption);
  const newOptions = lots.filter(lot => (!lot.depleted || lot.id === draftToLotId)
    && lot.id !== draftFromLotId && lot.level === draftFromLot?.level).map(lotOption);
  const targetTableReady = Boolean(!approved && draftPanel && draftFromLot && draftToLot
    && draftFromLotId !== draftToLotId && draftFromLot.level === draftToLot.level && draftTests.length);
  // Mean/SD ỨNG VIÊN đã lưu trong hồ sơ (criteria_json) — dùng để nạp lại
  // đúng giá trị khi mở "Sửa", vì lúc này test_levels VẪN LÀ số của lô CŨ
  // (chưa "Chấp nhận" thì chưa áp gì cả — xem config-handlers.ts).
  const draftCriteria = new Map<string, Criterion>();
  const samePair = editing && editing.panel_id === draftPanelId && editing.from_lot_id === draftFromLotId && editing.to_lot_id === draftToLotId;
  if (samePair) {
    try {
      const parsed = JSON.parse(editing.criteria_json || '[]') as Criterion[];
      if (Array.isArray(parsed)) for (const item of parsed) draftCriteria.set(`${item.testId}:${item.level}`, item);
    } catch { /* criteria_json hỏng thì coi như chưa nhập gì */ }
  }
  const completed = draftTests.filter(test => edited[test.id] ?? draftCriteria.has(`${test.id}:${draftToLot?.level}`)).length;
  const matchesTest = (test: (typeof tests)[number]) => !targetNeedle || normalizeSearch(`${test.name} ${test.unit}`).includes(targetNeedle);

  function resetTargets() {
    setTargetQuery(''); setErr(null); setEdited({}); setShowLimits(false);
  }

  function changeTarget(input: HTMLInputElement, testId: string, source: 'limits' | 'target') {
    const valid = syncTargetRange(input, source);
    setEdited(previous => ({ ...previous, [testId]: valid }));
  }

  useEffect(() => { draftPanel?.testIds.forEach((id) => loadLevels(id)); }, [draftPanel, loadLevels]);

  async function openNew() {
    if (!panels.length) { await infoDialog('Hãy tạo Panel QC trước khi tạo chuyển tiếp lô.'); onGoPanels?.(); return; }
    if (lots.length < 2) { await infoDialog('Cần ít nhất 2 lô QC để tạo chuyển tiếp.'); onGoLots?.(); return; }
    resetTargets(); setDraftPanelId(panels[0]?.id || ''); setDraftFromLotId(''); setDraftToLotId(''); setDraftStatus('planned'); setCreating('new');
  }

  /** Lưu hồ sơ — MỘT hành động duy nhất: gửi kèm status + Mean/SD ứng viên
   * (`criteria`) trong CÙNG 1 lần gọi. Đổi status sang 'accepted'/'rejected'
   * lần đầu (`finalChanged`) thì xác thực lại mật khẩu TRƯỚC khi gọi API —
   * cùng 1 câu hỏi cho cả 2 trường hợp (không tách riêng "Xác thực chấp
   * nhận"/"Xác thực từ chối"). KHÔNG có confirmDialog trước reauth — đi
   * thẳng từ nút Lưu sang ô nhập mật khẩu. */
  const saving = useAsyncAction(submit);
  async function submit(form: HTMLFormElement) {
    const fd = new FormData(form);
    const status = draftStatus;
    if (!draftPanel) { setErr(formError('Chọn Panel QC.', 'panelId')); return; }
    if (!draftFromLot) { setErr(formError('Chọn lô cũ.', 'transition-from-lot')); return; }
    if (!draftToLot || draftToLot.level !== draftFromLot.level || draftToLot.id === draftFromLot.id) {
      setErr(formError('Chọn lô mới khác lô cũ và cùng mức QC.', 'transition-to-lot')); return;
    }
    if (needsTargets && editing && !samePair) {
      setErr(formError('Panel QC hoặc cặp lô đã thay đổi. Hãy lưu ở trạng thái Đang chạy song song và kiểm tra dữ liệu đúng lô trước khi chấp nhận.', 'status')); return;
    }
    if (needsTargets && !draftTests.length) {
      setErr(formError('Panel QC chưa có xét nghiệm đang dùng lô cũ này.', 'transition-from-lot')); return;
    }
    // Đọc bảng Mean/SD TRƯỚC khi lưu: sai định dạng thì dừng lại, không để
    // lưu xong mới báo lỗi (hồ sơ đã ghi thì không tự rút lại được).
    // Sau khi chuyển lô, có thể không còn xét nghiệm nào gắn với lô cũ.
    // Giữ số đã lưu của các dòng không còn trong bảng khi sửa cùng hồ sơ.
    const criteria = new Map(draftCriteria);
    for (const row of form.querySelectorAll<HTMLElement>('.lot-trans-target-table .target-row')) {
      const key = `${row.dataset.test}:${row.dataset.level}`;
      if (!row.dataset.source && criteria.has(key)) continue;
      const parsed = readTarget(row);
      if (!parsed) {
        if (needsTargets) {
          setTargetQuery(''); setErr(formError('Nhập Mean và SD cho lô mới trước khi chấp nhận.', `mean:${key}`)); return;
        }
        criteria.delete(key);
        continue;
      }
      if ('error' in parsed) {
        setTargetQuery('');
        if (parsed.error === 'invalid-limits' || parsed.error === 'invalid-range') setShowLimits(true);
        setErr(formErrorFrom({ code: parsed.error, message: parsed.message }, {
          'invalid-mean': `mean:${key}`, 'invalid-sd': `sd:${key}`, 'missing-sd': `sd:${key}`,
          'invalid-limits': [`low:${key}`, `high:${key}`], 'invalid-range': [`low:${key}`, `high:${key}`],
        }));
        return;
      }
      criteria.set(key, { testId: row.dataset.test!, level: Number(row.dataset.level), mean: parsed.mean, sd: parsed.sd, low: parsed.low, high: parsed.high });
    }
    if (needsTargets) {
      const eligible = new Set(draftTests.map(test => `${test.id}:${draftToLot.level}`));
      const stale = [...criteria.keys()].filter(key => !eligible.has(key));
      if (stale.length) {
        if (!await confirmDialog(`${stale.length} dòng ứng viên không còn thuộc Panel hoặc không còn dùng lô cũ. Bỏ các dòng này khỏi hồ sơ và chỉ duyệt ${eligible.size} xét nghiệm đang hiển thị trong danh sách đầy đủ?`,
          { title: 'Đối chiếu lại danh sách chuyển lô', confirmLabel: 'Bỏ dòng cũ và tiếp tục', danger: false })) return;
        for (const key of stale) criteria.delete(key);
      }
    }
    const finalChanged = (status === 'accepted' || status === 'rejected') && (!editing || editing.status !== status);
    if (finalChanged && !(await reauthDialog({ title: 'Xác thực kết luận chuyển lô', message: 'Nhập lại mật khẩu trước khi chấp nhận hoặc từ chối lô QC mới.' }))) return;
    const result = await createLotTransition({
      panelId: draftPanelId, fromLotId: draftFromLotId, toLotId: draftToLotId,
      startDate: String(fd.get('startDate') || ''), note: editing?.note || '',
      status, criteria: [...criteria.values()],
    }, editing?.id);
    if (!result.ok) { await reportFormError(formErrorFrom(result.error, TRANSITION_FIELD_ERRORS), setErr); return; }
    setCreating(null);
  }

  return (
    <>
      <div className="rcfg-toolbar">
        <TableTitle>Chuyển tiếp lô QC</TableTitle>
        <input className="search-input" {...list.search} placeholder="Tìm panel, số lô hoặc trạng thái…" aria-label="Tìm hồ sơ chuyển lô" />
        <button className="btn teal" onClick={openNew}>＋ Thêm hồ sơ chuyển lô</button>
      </div>
      <div ref={list.scrollRef} className="panel rcfg-list transition-list">
        {list.rows.length ? <table className="transition-table">
          <thead><tr><th scope="col" className="num">STT</th><th>Panel QC</th><th>Chuyển lô</th><th>Bắt đầu</th><th>Trạng thái</th><th>Thao tác</th></tr></thead>
          <tbody>
            {list.rows.map((tr, index) => {
              const status = statusOf(tr.status);
              const fromLot = lotsById.get(tr.from_lot_id);
              const toLot = lotsById.get(tr.to_lot_id);
              const fromLotLabel = fromLot ? `${fromLot.lot_no} · Mức ${fromLot.level}` : '—';
              const toLotLabel = toLot ? `${toLot.lot_no} · Mức ${toLot.level}` : '—';
              const toLotNo = toLot?.lot_no || '';
              return <tr key={tr.id}>
                <td className="num">{index + list.from}</td>
                <td className="table-emphasis">{panelNames.get(tr.panel_id) || '—'}</td>
                <td><div><b>{fromLotLabel}</b></div><div className="hint">→ {toLotLabel}</div></td>
                <td>{tr.start_date ? vnDate(tr.start_date) : '—'}</td>
                <td>
                  <span className={`tag ${status.cls}`}>{status.text}</span>
                  {tr.parallel_conflict && <div className="hint" role="alert">{tr.parallel_conflict}</div>}
                  {tr.status === 'accepted' && toLotNo ? <div className="hint">Đã chuyển tiếp qua lô {toLotNo}</div> : null}
                  {tr.approved_by ? <div className="hint">Duyệt: {tr.approved_by}{tr.approved_at ? ` · ${formatDateTimeVN(tr.approved_at)}` : ''}</div> : null}
                </td>
                <td><div className="manage-actions">
                  <RowActionButton kind="edit" label={`Sửa hồ sơ chuyển lô ${fromLotLabel} sang ${toLotLabel}`} onClick={() => {
                    resetTargets(); setDraftPanelId(tr.panel_id); setDraftFromLotId(tr.from_lot_id);
                    setDraftToLotId(tr.to_lot_id); setDraftStatus(tr.status); setCreating(tr);
                  }} />
                  <RowActionButton kind="delete" label={`Xoá hồ sơ chuyển lô ${fromLotLabel} sang ${toLotLabel}`} onClick={() => removeTransition(tr)} />
                </div></td>
              </tr>;
            })}
          </tbody>
        </table> : lotTransitions.length
          ? <EmptyState title="Không tìm thấy hồ sơ chuyển lô">Thử đổi từ khoá tìm kiếm hoặc xoá bộ lọc hiện tại.</EmptyState>
          : <EmptyState title="Chưa có hồ sơ chuyển lô">Tạo hồ sơ để theo dõi chuyển từ lô cũ sang lô mới.</EmptyState>}
        {creating && (
          <Modal busy={saving.busy} title={editing ? 'Sửa hồ sơ chuyển lô' : 'Thêm hồ sơ chuyển lô'} onClose={() => setCreating(null)} size="lg" className="rcfg-modal lot-trans-modal"
            footer={requestClose => <>
              <button className="btn ghost" onClick={requestClose}>Huỷ</button>
              <button className="btn teal" type="submit" form="transition-form" disabled={saving.busy || !draftPanel || !draftFromLot || !draftToLot}>
                {saving.busy ? 'Đang lưu…' : editing ? 'Lưu thay đổi' : 'Thêm hồ sơ chuyển lô'}
              </button>
            </>}>
            <form id="transition-form" ref={formRef} onSubmit={(e) => { e.preventDefault(); void saving.run(e.currentTarget); }}>
              <FormErrorMessage rootRef={formRef} error={err} id={errorId} />
              <div className="lot-trans-row3">
                <div className="field">
                  <label htmlFor="transition-panel">Panel QC áp dụng<RequiredMark /></label>
                  <select id="transition-panel" aria-required="true" name="panelId" disabled={approved} value={draftPanelId} onChange={e => {
                    setDraftPanelId(e.target.value); setDraftFromLotId(''); setDraftToLotId(''); resetTargets();
                  }}>
                    {panels.map(panel => <option key={panel.id} value={panel.id}>{panelNames.get(panel.id)}</option>)}
                  </select>
                </div>
                <DateField id="transition-start-date" name="startDate" label="Ngày bắt đầu" defaultValue={editing ? editing.start_date : today} />
                <div className="field">
                  <label htmlFor="transition-status">Trạng thái</label>
                  <select id="transition-status" name="status" disabled={approved} value={draftStatus} onChange={e => { setDraftStatus(e.target.value as LotTransition['status']); setErr(null); }}>
                    <option value="planned">Dự kiến</option>
                    <option value="active">Đang chạy song song</option>
                    <option value="accepted">Chấp nhận lô mới</option>
                    <option value="rejected">Không chấp nhận</option>
                  </select>
                </div>
              </div>
              <div className="lot-trans-row2">
                <div className="field">
                  <label htmlFor="transition-from-lot">Lô cũ<RequiredMark /></label>
                  <SearchSelect id="transition-from-lot" disabled={approved} required ariaLabel="Lô cũ" subject="lô cũ" placeholder="Tìm số lô cũ…"
                    value={draftFromLotId} options={oldOptions} filterOptions={filterLotOptions} onChange={id => {
                      if (id === draftFromLotId) return;
                      setDraftFromLotId(id); setDraftToLotId(''); resetTargets();
                    }} />
                </div>
                <span className="lot-trans-arrow" aria-hidden="true">
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M3 12h18m-7-7 7 7-7 7" />
                  </svg>
                </span>
                <div className="field">
                  <label htmlFor="transition-to-lot">Lô mới<RequiredMark /></label>
                  <SearchSelect id="transition-to-lot" required ariaLabel="Lô mới" subject="lô mới" disabled={approved || !draftFromLot}
                    placeholder={draftFromLot ? `Tìm số lô mức ${draftFromLot.level}…` : 'Chọn lô cũ trước'}
                    value={draftToLotId} options={newOptions} filterOptions={filterLotOptions} onChange={id => {
                      if (id === draftToLotId) return;
                      setDraftToLotId(id); resetTargets();
                    }} />
                </div>
              </div>
              <section className="lot-transition-targets" aria-label="Mean/SD cho lô mới">
                <div className="lot-trans-target-head-row">
                  <strong>Mean/SD cho lô mới{needsTargets && <RequiredMark />}</strong>
                  {targetTableReady && <>
                    <span className="hint" role="status">Đã nhập {completed}/{draftTests.length} xét nghiệm</span>
                    <label><input type="checkbox" checked={showLimits} onChange={e => setShowLimits(e.target.checked)} />Giới hạn</label>
                    {draftTests.length > 3 && <input type="search" className="lot-trans-target-search" placeholder="Tìm xét nghiệm…" aria-label="Tìm xét nghiệm trong bảng Mean/SD lô mới"
                      value={targetQuery} onKeyDown={e => { if (e.key === 'Enter') e.preventDefault(); }} onChange={e => setTargetQuery(e.target.value)} />}
                  </>}
                </div>
                {targetTableReady ? <div className={`target-table lot-trans-target-table${showLimits ? ' with-limits' : ''}`}>
                  <div className="target-head">
                    <span>Xét nghiệm</span><span>Mean ± SD lô cũ</span>
                    <span>Mean mới{needsTargets && <RequiredMark />}</span><span>SD mới{needsTargets && <RequiredMark />}</span>
                    {showLimits && <><span>Giới hạn dưới</span><span>Giới hạn trên</span></>}
                  </div>
                  {draftTests.map(test => {
                    // Chỉ ẩn dòng khi tìm kiếm để lúc lưu vẫn lấy đủ dữ liệu đã nhập.
                    const matches = matchesTest(test);
                    const levelNo = draftToLot?.level ?? 1;
                    const saved = draftCriteria.get(`${test.id}:${levelNo}`);
                    const live = levelsByTestId[test.id]?.find(item => item.level === levelNo && item.qc_lot_id === draftFromLotId);
                    const decimals = test.decimal_places;
                    const k = live?.range_k || 2;
                    // Dựng lại ô mặc định khi đổi cặp lô, kể cả khi cùng mức QC.
                    return <div className={`target-row${matches ? '' : ' is-filtered-out'}`} key={`${test.id}:${draftFromLotId}:${draftToLotId}:${levelNo}:${saved ? '1' : '0'}`} data-test={test.id} data-level={levelNo} data-decimals={decimals} data-k={k}>
                      <div className="lot-assay-name"><b>{test.name}</b><small>{test.unit || 'Chưa có đơn vị'}</small></div>
                      <span className="lot-trans-reference">{live?.mean != null && live.sd != null
                        ? `${targetInputText(live.mean, decimals)} ± ${targetInputText(live.sd, decimals)}` : '—'}</span>
                      {TARGET_FIELDS.map(({ field, label, placeholder }) => {
                        const limit = field === 'low' || field === 'high';
                        const value = saved?.[field] ?? (saved && limit ? saved.mean + (field === 'low' ? -k : k) * saved.sd : null);
                        return <input key={field} data-field={`${field}:${test.id}:${levelNo}`} data-target-field={field}
                          type="number" step="any" hidden={limit && !showLimits} defaultValue={targetInputText(value, decimals)}
                          aria-label={`${label} – ${test.name}`} aria-required={!limit && needsTargets} placeholder={placeholder}
                          onChange={e => changeTarget(e.currentTarget, test.id, limit ? 'limits' : 'target')} />;
                      })}
                    </div>;
                  })}
                  {!draftTests.some(matchesTest) && <div className="lot-trans-empty hint">Không tìm thấy xét nghiệm phù hợp.</div>}
                </div> : <div className="lot-trans-empty hint">
                  {approved ? 'Đã áp dụng Mean/SD cho lô mới. Bạn chỉ có thể sửa ngày bắt đầu.'
                    : draftFromLot && !newOptions.length ? `Chưa có lô mới cùng mức ${draftFromLot.level} để chuyển tiếp.`
                    : draftFromLot && draftToLot && !draftTests.length ? `Panel QC đã chọn không có xét nghiệm nào đang dùng lô cũ ${draftFromLot.lot_no}.`
                    : 'Chọn lô cũ và lô mới cùng mức QC để nhập Mean/SD.'}
                </div>}
              </section>
            </form>
          </Modal>
        )}
      </div>
      {list.footer}
    </>
  );
}


