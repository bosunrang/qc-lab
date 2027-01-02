import { FormErrorMessage } from '../../components/FormErrorMessage';
// Tab "LotsTab" của trang Cấu hình chung — tách khỏi ManagePage.tsx
// (2026-09-03) khi file đó lên 1121 dòng gồm 6 tab. Phần dùng chung ở ./shared.
import { useRef, useState, type CSSProperties } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useManageStore } from '../../store/manage-store';
import { useWestgardStore } from '../../store/westgard-store';
import { Modal } from '../../components/Modal';
import { DateField, parseDateInput } from '../../components/DateField';
import { HostOnly } from '../../components/HostOnly';
import { RowActionButton, RowActionIcon } from '../../components/RowActionButton';
import { MoreActions } from '../../components/MoreActions';
import { SearchClearButton } from '../../components/SearchSelect';
import { ResizeHandle, useStoredWidth } from '../../components/ResizeHandle';
import { reportFormError, choiceDialog, confirmDialog, infoDialog, errorDialog, reauthDialog } from '../../state/dialog-store';
import { showToast } from '../../state/toast-store';
import { vnDate } from '../../lib/format';
import { EmptyState, RequiredMark, lotStatus, useConfigPagination } from './shared';
import type { QcLot, LotGroup } from '../../../shared/qc-api';
import { useAsyncAction } from '../../components/AsyncButton';
import { formError, formErrorFrom, type FieldErrorMap, type FormError } from '../../lib/field-error';
import { useInvalidField } from '../../lib/useInvalidField';

const LOTS_PAGE_SIZE = 10;
const LOT_GROUPS_PAGE_SIZE = 8;
const LOT_LIST_MIN = 560;
const LOT_GROUPS_MIN = 400;

function LotSearch({ label, placeholder, value, onChange }: {
  label: string; placeholder: string; value: string; onChange: (value: string) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  function clear() {
    onChange('');
    input.current?.focus();
  }
  return (
    <div className="search-select">
      <input ref={input} className="search-input" value={value} aria-label={label} placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={e => {
          if (e.nativeEvent.isComposing) return;
          if (e.key === 'Enter') e.preventDefault();
          if (e.key === 'Escape' && value) { e.preventDefault(); clear(); }
        }} />
      {value && <SearchClearButton ariaLabel={`Xoá nội dung ô ${label}`} title="Xoá tìm kiếm"
        onClear={clear} onEscape={clear} />}
    </div>
  );
}

function ExpiryIcon({ name }: { name: 'soon' | 'expired' }) {
  const paths = {
    soon: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM12 7v5l3 2',
    expired: 'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM12 7v6m0 3v.2',
  };
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[name]} /></svg>;
}

/** Mã lỗi `saveLot` (`validateLot` + handler) → ô cần sửa. */
const LOT_FIELD_ERRORS: FieldErrorMap = {
  'missing-lot-no': 'lotNo', 'duplicate-lot': 'lotNo', 'level-in-use': 'level',
  'invalid-opened': 'opened', 'invalid-exp': 'exp',
};
/** Mã lỗi `saveLotGroup` → ô cần sửa. `duplicate-group` cố ý không gắn ô:
 * trùng có thể do tên HOẶC do bộ lô, chỉ ra một ô sẽ dẫn người dùng sai chỗ. */
const LOT_GROUP_FIELD_ERRORS: FieldErrorMap = { 'not-enough-lots': 'lotIds', 'missing-name': 'name' };

/** Dùng cùng trạng thái cho nhãn, thứ tự hiển thị và thao tác của nhóm. */
function groupStatus(g: LotGroup) {
  if (g.active === 0) return { text: 'Đã lưu trữ', cls: 'none', priority: 3, action: null };
  if (g.status === 'stopped') return { text: 'Đã dừng', cls: 'rej', priority: 2, action: 'activate' };
  if (g.status === 'planned') return { text: 'Dự kiến', cls: 'warn', priority: 1, action: 'activate' };
  if (g.inUse) return { text: 'Đang hoạt động', cls: 'ok', priority: 0, action: 'stop' };
  return { text: 'Chưa dùng', cls: 'none', priority: 1, action: 'activate' };
}

export function LotsTab({ initialLotId }: { initialLotId?: string }) {
  const listRef = useRef<HTMLElement>(null);
  const [listWidth, setListWidth] = useStoredWidth('qclab.lotListWidth');

  // Chừa đủ chỗ cho ô tìm kiếm và nút thêm nhóm kể cả khi thu thanh bên.
  function listMaxNow() {
    const list = listRef.current;
    if (!list?.parentElement) return LOT_LIST_MIN;
    const divider = list.nextElementSibling?.clientWidth ?? 0;
    return Math.max(LOT_LIST_MIN, list.parentElement.clientWidth - divider - LOT_GROUPS_MIN);
  }

  function resizeList(width: number) {
    setListWidth(Math.round(Math.max(LOT_LIST_MIN, Math.min(width, listMaxNow()))));
  }

  // Nếu cửa sổ thu hẹp, lưới tự co cột lô mà vẫn giữ lựa chọn cho lần mở rộng sau.
  const columns = listWidth == null ? undefined : {
    '--lot-columns': `minmax(0,${Math.max(LOT_LIST_MIN, listWidth)}px) var(--space-4) minmax(${LOT_GROUPS_MIN}px,1fr)`,
  } as CSSProperties;

  const { lots: allLots, lotGroups: allGroups, lotTransitions, saveLot, saveLotGroup, removeLot, removeLotGroup, stopLotGroup, activateLotGroup } = useManageStore(useShallow((s) => ({ lots: s.lots, lotGroups: s.lotGroups, lotTransitions: s.lotTransitions, saveLot: s.saveLot, saveLotGroup: s.saveLotGroup, removeLot: s.removeLot, removeLotGroup: s.removeLotGroup, stopLotGroup: s.stopLotGroup, activateLotGroup: s.activateLotGroup })));

  const { summaries } = useWestgardStore(useShallow((s) => ({ summaries: s.summaries })));
  const plannedTargets = useManageStore(s => s.plannedTargets);
  const [query, setQuery] = useState('');
  const [selectedLotId, setSelectedLotId] = useState<string | null>(initialLotId ?? null);
  const [groupQuery, setGroupQuery] = useState('');
  const [editingLot, setEditingLot] = useState<QcLot | 'new' | null>(null);
  const [editingGroup, setEditingGroup] = useState<LotGroup | 'new' | null>(null);
  const [lotErr, setLotErr] = useState<FormError | null>(null);
  const [groupErr, setGroupErr] = useState<FormError | null>(null);
  const lotFormRef = useRef<HTMLFormElement>(null);
  const groupFormRef = useRef<HTMLFormElement>(null);
  const lotErrorId = useInvalidField(lotFormRef, lotErr);
  const groupErrorId = useInvalidField(groupFormRef, groupErr);
  const [groupChecked, setGroupChecked] = useState<Set<string>>(new Set());
  const [customGroupName, setCustomGroupName] = useState<string | null>(null);
  const [pickerQuery, setPickerQuery] = useState('');

  function filterLots(value: string) {
    setQuery(value);
    setSelectedLotId(null);
  }


  // Mỗi ô tìm kiếm chỉ lọc khung của mình. Hộp sửa nhóm luôn có đủ các lô để chọn.
  const lotById = new Map(allLots.map((lot) => [lot.id, lot]));
  const lotQuery = (selectedLotId && lotById.get(selectedLotId)?.lot_no) || query;
  const q = lotQuery.trim().toLowerCase();
  const groupQ = groupQuery.trim().toLowerCase();
  const match = (term: string, values: unknown[]) => values.some((v) => String(v ?? '').toLowerCase().includes(term));
  // Chỉ lọc chính xác theo mã định danh khi mở từ “Xem lô” trên Tổng quan.
  const lots = allLots.filter((lot) => selectedLotId ? lot.id === selectedLotId
    : !q || match(q, [lot.lot_no, lot.description, lot.supplier, lot.program, lot.level, lot.exp]));
  const lotGroups = allGroups.filter((g) => !groupQ
    || match(groupQ, [g.name, g.note, ...g.lotIds.map((id) => lotById.get(id)?.lot_no)]));
  // Lọc trong từng cột để giữ nguyên vị trí các mức và toàn bộ lựa chọn khi tìm.
  const pickerTerm = pickerQuery.trim().toLowerCase();
  const lotColumns = editingGroup ? [1, 2, 3, 4, 5, 6]
    .map(level => ({ level, items: allLots.filter(lot => lot.level === level) }))
    .filter(column => column.items.length)
    .map(({ level, items }) => ({
      level,
      total: items.length,
      items: pickerTerm ? items.filter(lot => lot.lot_no.toLowerCase().includes(pickerTerm)) : items,
    })) : [];
  // Ghép theo thứ tự chọn như saveLotGroup. Chỉ tự đặt tên khi chưa có tên riêng.
  const groupName = customGroupName ?? Array.from(groupChecked, id => lotById.get(id)?.lot_no)
    .filter(Boolean).join('/').slice(0, 200);
  const originalGroup = editingGroup === 'new' ? null : editingGroup;
  const groupChanged = groupName !== (originalGroup?.name ?? '')
    || groupChecked.size !== (originalGroup?.lotIds.length ?? 0)
    || originalGroup?.lotIds.some(id => !groupChecked.has(id)) === true;
  const lotList = useConfigPagination(lots, 'lô QC', 'Phân trang lô QC', lotQuery, LOTS_PAGE_SIZE);
  const sortedLotGroups = lotGroups.map(group => ({ group, status: groupStatus(group) }))
    .sort((a, b) => a.status.priority - b.status.priority);
  const groupList = useConfigPagination(sortedLotGroups, 'nhóm lô', 'Phân trang nhóm lô', groupQuery, LOT_GROUPS_PAGE_SIZE);
  const noMatch = (clear: () => void) => <EmptyState size="compact" title="Không có kết quả phù hợp"
    action={<button className="btn ghost sm" onClick={clear}>Xoá tìm kiếm</button>} />;

  async function removeLotRow(lot: QcLot) {
    if (!(await confirmDialog(`Xoá lô QC ${lot.lot_no}?`, { title: 'Xoá lô QC', intent: 'delete', danger: true, confirmLabel: 'Xoá lô QC' }))) return;
    const result = await removeLot(lot.id);
    if (!result.ok) await errorDialog(result.error.message);
  }

  async function removeGroup(group: LotGroup) {
    if (!(await confirmDialog(`Xoá nhóm lô ${group.name}? Các lô QC bên trong vẫn được giữ nguyên.`, { title: 'Xoá nhóm lô', intent: 'delete', danger: true, confirmLabel: 'Xoá nhóm lô' }))) return;
    const result = await removeLotGroup(group.id);
    if (!result.ok) await errorDialog(result.error.message);
  }

  /** Kích hoạt nhóm lô — áp Mean/SD ĐÃ LƯU của từng lô trong nhóm sang các
   * mức QC tương ứng và dừng nhóm bị thay thế. Đây là thao tác ghi vào cấu
   * hình QC đang vận hành nên đi qua `reauthDialog` như mọi thao tác Mean/SD
   * khác (cùng danh sách thao tác nhạy cảm). */
  async function activateGroup(group: LotGroup, plannedOnly = false) {
    const available = allLots.filter(lot => lot.group_id === group.id && !lot.depleted);
    const selectedLotIds: string[] = [];
    for (const level of new Set(available.map(lot => lot.level))) {
      const options = available.filter(lot => lot.level === level);
      const selected = options.length === 1 ? options[0].id : await choiceDialog({
        title: `Chọn lô áp dụng cho Mức ${level}`,
        message: 'Chỉ áp dụng Mean/SD của lô được chọn ở mức này. Các bản dự kiến khác sẽ được giữ lại.',
        options: options.map(lot => ({ key: lot.id, label: lot.lot_no })),
      });
      if (!selected) return;
      selectedLotIds.push(selected);
    }
    if (!(await confirmDialog(
      `Áp dụng Mean/SD${plannedOnly ? ' dự kiến' : ''} của nhóm lô ${group.name} cho các xét nghiệm liên quan?`
      + ' Nhóm cũ chỉ dừng khi không còn mức QC nào sử dụng.',
      { title: 'Kích hoạt nhóm lô', confirmLabel: 'Áp dụng', danger: false },
    ))) return;
    if (!(await reauthDialog({ title: 'Xác thực Mean/SD', message: 'Nhập lại mật khẩu trước khi áp Mean/SD của nhóm lô này.' }))) return;
    const result = await activateLotGroup({ id: group.id, selectedLotIds, plannedOnly });
    if (!result.ok) { await errorDialog(result.error.message); return; }
    showToast(result.data.status === 'applied'
      ? `Đã áp Mean/SD cho ${result.data.applied} mức QC.`
        + (result.data.stoppedGroups.length ? ` Dừng ${result.data.stoppedGroups.length} nhóm lô bị thay thế.` : '')
      : 'Nhóm lô này đã đang được dùng — không có mức nào cần áp thêm.');
  }

  async function stopGroup(group: LotGroup) {
    if (!(await confirmDialog(`Dừng nhóm lô ${group.name}? Nhóm đã dừng vẫn giữ nguyên lịch sử Mean/SD của các xét nghiệm đã dùng nó.`, { title: 'Dừng nhóm lô', confirmLabel: 'Dừng nhóm lô', danger: false }))) return;
    const result = await stopLotGroup(group.id);
    if (!result.ok) await errorDialog(result.error.message);
  }

  async function submitLot(form: HTMLFormElement) {
    const fd = new FormData(form);
    for (const field of ['opened', 'exp']) {
      const text = form.querySelector<HTMLInputElement>(`#lot-${field}`)?.value.trim();
      if (text && !parseDateInput(text)) {
        setLotErr(formError('Nhập ngày hợp lệ theo định dạng ngày/tháng/năm.', field));
        return;
      }
    }
    const data = {
      lotNo: String(fd.get('lotNo') || ''), level: Number(fd.get('level') || 1),
      description: String(fd.get('description') || ''), supplier: String(fd.get('supplier') || ''),
      program: editingLot && editingLot !== 'new' ? editingLot.program : '',
      exp: String(fd.get('exp') || ''), opened: String(fd.get('opened') || ''),
      active: editingLot !== 'new' && editingLot ? editingLot.active === 1 : true,
      depleted: editingLot !== 'new' && editingLot ? editingLot.depleted === 1 : false,
      note: editingLot !== 'new' && editingLot ? editingLot.note : '',
    };
    const id = editingLot !== 'new' && editingLot ? editingLot.id : undefined;
    if (id) {
      // Chỉ ĐẾM để hỏi người dùng trước khi ghi (không ghi gì, không hiển
      // thị lâu dài) — đọc tức thời là đúng, không cần store.
      const preview = await window.qcApi.previewLotRename({ id, lotNo: data.lotNo });
      if (!preview.ok) { await reportFormError(formErrorFrom(preview.error, LOT_FIELD_ERRORS), setLotErr); return; }
      if (preview.data.rename && preview.data.rename.affected > 0) {
        const plan = preview.data.rename;
        const lockNote = plan.lockedCount
          ? ` Trong đó ${plan.lockedCount} điểm thuộc kỳ đã khoá (${plan.lockedPeriods.join(', ')}).`
          : '';
        const ok = await confirmDialog(
          `Đổi số lô "${plan.oldLotNo}" thành "${plan.newLotNo}" sẽ cập nhật ${plan.affected} điểm QC đã ghi.`
          + ` Số lô là nhãn nhận dạng — giá trị, ngày và Mean/SD của từng điểm không đổi.${lockNote}`,
          { title: 'Đổi số lô QC', confirmLabel: 'Đổi số lô', danger: false },
        );
        if (!ok) return;
      }
    }
    const result = await saveLot(id, data);
    if (!result.ok) { await reportFormError(formErrorFrom(result.error, LOT_FIELD_ERRORS), setLotErr); return; }
    setEditingLot(null);
  }

  async function submitGroup(form: HTMLFormElement) {
    const fd = new FormData(form);
    const data = {
      name: String(fd.get('name') || ''),
      manufacturer: editingGroup !== 'new' && editingGroup ? editingGroup.manufacturer : '',
      material: editingGroup !== 'new' && editingGroup ? editingGroup.material : '',
      catalog: editingGroup !== 'new' && editingGroup ? editingGroup.catalog : '',
      note: editingGroup !== 'new' && editingGroup ? editingGroup.note : '',
      // '' (không phải 'active') — trạng thái "Đang hoạt động" giờ SUY từ
      // `inUse` (lô của nhóm có đang gán cho xét nghiệm nào không), không
      // phải literal lưu cứng lúc tạo. Sửa hồ sơ vẫn gửi lại đúng status
      // hiện có (không đụng 'stopped'/'planned' đã tự đặt).
      status: editingGroup !== 'new' && editingGroup ? editingGroup.status : '',
      active: editingGroup !== 'new' && editingGroup ? editingGroup.active === 1 : true,
      lotIds: Array.from(groupChecked),
    };
    const id = editingGroup !== 'new' && editingGroup ? editingGroup.id : undefined;
    const result = await saveLotGroup(id, data);
    if (!result.ok) { await reportFormError(formErrorFrom(result.error, LOT_GROUP_FIELD_ERRORS), setGroupErr); return; }
    setEditingGroup(null);
  }

  const savingLot = useAsyncAction(submitLot);
  const savingGroup = useAsyncAction(submitGroup);

  function toggleGroupLot(id: string, checked: boolean) {
    const next = new Set(groupChecked);
    if (checked) next.add(id); else next.delete(id);
    setGroupChecked(next);
    if (next.size >= 2 && groupErr?.fields.includes('lotIds')) setGroupErr(null);
  }

  function openGroup(group: LotGroup | 'new') {
    if (group === 'new' && !allLots.length) { void infoDialog('Hãy tạo lô QC trước khi tạo nhóm lô.'); return; }
    setGroupErr(null);
    setPickerQuery('');
    setGroupChecked(new Set(group === 'new' ? [] : group.lotIds));
    setCustomGroupName(group === 'new' ? null : group.name);
    setEditingGroup(group);
  }

  return (
    <>
      <div className="lot-config-grid" style={columns}>
        <section ref={listRef} className="panel" aria-labelledby="lot-list-title">
          <div className="lot-panel-head">
            <h3 id="lot-list-title">Lô QC</h3>
            <LotSearch label="Tìm lô QC" placeholder="Tìm theo số lô…" value={lotQuery} onChange={filterLots} />
            <HostOnly><button className="btn teal" onClick={() => { setLotErr(null); setEditingLot('new'); }}>+ Thêm lô</button></HostOnly>
          </div>
          <div ref={lotList.scrollRef} className="rcfg-list lot-config-left">
            {lots.length ? <table className="lot-table">
              <thead><tr><th scope="col" className="num">STT</th><th>Số lô</th><th>Mức QC</th><th>Hạn dùng</th><th>Trạng thái</th><th className="num">Xét nghiệm đã gán</th><th>Thao tác</th></tr></thead>
              <tbody>
                {lotList.rows.map((l, index) => {
                  const next = l.depleted && lotTransitions.find((tr) => tr.from_lot_id === l.id && tr.status === 'accepted');
                  const status = lotStatus(l, next ? lotById.get(next.to_lot_id)?.lot_no : undefined);
                  const assigned = summaries.filter((s) => s.levels.some((level) => level.qcLotId === l.id));
                  return <tr key={l.id}>
                    <td className="num">{lotList.from + index}</td>
                    <td><b>{l.lot_no}</b>{l.description && <div className="hint">{l.description}</div>}</td>
                    <td><span className="lot-level">M{l.level}</span></td>
                    <td>{l.exp ? vnDate(l.exp) : '—'}</td>
                    <td><span className={`tag ${status.cls}`}>{status.expiry && <ExpiryIcon name={status.expiry} />}{status.text}</span></td>
                    <td className="num" title={assigned.map((s) => `${s.testName} · ${s.instrumentName}`).join('\n')}>{assigned.length}</td>
                    <td><HostOnly><div className="lot-row-actions">
                      <RowActionButton kind="edit" label={`Sửa lô QC ${l.lot_no}`} onClick={() => { setLotErr(null); setEditingLot(l); }} />
                      <RowActionButton kind="delete" label={`Xoá lô QC ${l.lot_no}`} onClick={() => removeLotRow(l)} />
                    </div></HostOnly></td>
                  </tr>;
                })}
              </tbody>
            </table> : q ? noMatch(() => filterLots('')) : <EmptyState title="Chưa có lô QC">Tạo từng lô QC độc lập, sau đó ghép nhóm và thiết lập Mean/SD.</EmptyState>}
          </div>
          {lotList.footer}
        </section>

        <ResizeHandle targetRef={listRef} label="Độ rộng bảng lô QC" min={LOT_LIST_MIN}
          max={Infinity} maxNow={listMaxNow} onResize={resizeList} />

        <section className="panel" aria-labelledby="lot-groups-title">
          <div className="lot-panel-head">
            <h3 id="lot-groups-title">Nhóm lô QC</h3>
            <LotSearch label="Tìm nhóm lô QC" placeholder="Tìm nhóm…" value={groupQuery} onChange={setGroupQuery} />
            <HostOnly><button className="btn teal" onClick={() => openGroup('new')}>+ Thêm nhóm lô</button></HostOnly>
          </div>
          <div ref={groupList.scrollRef} className="rcfg-list lot-config-right">
            {lotGroups.length ? <div className="lot-group-list">{groupList.rows.map(({ group: g, status }) => {
              const groupLots = g.lotIds.map(id => lotById.get(id)).filter((lot): lot is QcLot => !!lot)
                .sort((a, b) => a.level - b.level || a.lot_no.localeCompare(b.lot_no, 'vi', { numeric: true }));
              const statusAction = status.action === 'stop'
                ? { label: 'Dừng nhóm lô', icon: <RowActionIcon kind="pause" />, run: () => stopGroup(g) }
                : { label: 'Kích hoạt nhóm lô', icon: <RowActionIcon kind="play" />, run: () => activateGroup(g) };
              return <article className="lot-group-card" key={g.id}>
                <div className="lot-group-card-h">
                  <b>{g.name}</b>
                  {g.note && <p className="hint">{g.note}</p>}
                </div>
                <div className="lot-group-lots">
                  {groupLots.length ? groupLots.map((lot) => (
                    <span className="lot-group-lot" key={lot.id}>
                      <span className="lot-level">M{lot.level}</span> {lot.lot_no}
                    </span>
                  )) : <span className="hint">Chưa chọn lô QC</span>}
                </div>
                <span className={`tag ${status.cls}`}>{status.text}</span>
                <HostOnly><MoreActions variant="row" label={`Thao tác với nhóm lô ${g.name}`} items={[
                  { label: 'Sửa nhóm lô', icon: <RowActionIcon kind="edit" />, run: () => openGroup(g) },
                  ...(status.action === 'stop' && plannedTargets.some(p => g.lotIds.includes(p.qc_lot_id))
                    ? [{ label: 'Áp dụng dự kiến', icon: <RowActionIcon kind="play" />, run: () => activateGroup(g, true) }] : []),
                  ...(status.action ? [statusAction] : []),
                  { label: 'Xoá nhóm lô', icon: <RowActionIcon kind="delete" />, danger: true, separate: true, run: () => removeGroup(g) },
                ]} /></HostOnly>
              </article>;
            })}</div> : groupQ ? noMatch(() => setGroupQuery('')) : <EmptyState title="Chưa có nhóm lô QC">Chọn ít nhất hai lô QC để tạo một nhóm lô dùng cho Mean/SD.</EmptyState>}
          </div>
          {groupList.footer}
        </section>
      </div>

      {editingLot && (
        <Modal busy={savingLot.busy} title={editingLot === 'new' ? 'Thêm lô QC' : 'Sửa thông tin lô QC'} onClose={() => setEditingLot(null)} size="md" className="rcfg-modal"
          footer={<><button className="btn ghost" onClick={() => setEditingLot(null)}>Huỷ</button><button className="btn teal" type="submit" form="lot-form" disabled={savingLot.busy}>{savingLot.busy ? 'Đang lưu…' : editingLot === 'new' ? 'Thêm lô QC' : 'Lưu thay đổi'}</button></>}>
          <form id="lot-form" ref={lotFormRef} onSubmit={(e) => { e.preventDefault(); void savingLot.run(e.currentTarget); }}>
            <FormErrorMessage rootRef={lotFormRef} error={lotErr} id={lotErrorId} />
            <div className="grid2">
              <div className="field"><label htmlFor="lot-no">Số lô<RequiredMark /></label><input id="lot-no" aria-required="true" name="lotNo" placeholder="VD: 1234UE" defaultValue={editingLot !== 'new' ? editingLot.lot_no : ''} autoFocus /></div>
              <div className="field">
                <label htmlFor="lot-level">Mức QC</label>
                <select id="lot-level" name="level" defaultValue={editingLot !== 'new' ? editingLot.level : 1}>
                  {[1, 2, 3, 4, 5, 6].map((n) => <option key={n} value={n}>{n}</option>)}
                </select>
              </div>
            </div>
            <div className="grid2">
              <div className="field"><label htmlFor="lot-description">Mô tả</label><input id="lot-description" name="description" placeholder="VD: Acusera Assayed Chemistry Control" defaultValue={editingLot !== 'new' ? editingLot.description : ''} /></div>
              <div className="field"><label htmlFor="lot-supplier">Nhà cung cấp</label><input id="lot-supplier" name="supplier" placeholder="Randox" defaultValue={editingLot !== 'new' ? editingLot.supplier : ''} /></div>
            </div>
            <div className="grid2">
              <DateField id="lot-opened" name="opened" label="Ngày mở" defaultValue={editingLot !== 'new' ? editingLot.opened : ''}
                onInvalidText={() => setLotErr(formError('Ngày mở lô không hợp lệ.', 'opened'))} />
              <DateField id="lot-exp" name="exp" label="Hạn sử dụng" defaultValue={editingLot !== 'new' ? editingLot.exp : ''}
                onInvalidText={() => setLotErr(formError('Hạn sử dụng không hợp lệ.', 'exp'))} />
            </div>
          </form>
        </Modal>
      )}

      {editingGroup && (
        <Modal busy={savingGroup.busy} guardUnsaved={groupChanged} title={editingGroup === 'new' ? 'Thêm nhóm lô' : 'Sửa nhóm lô'} onClose={() => setEditingGroup(null)}
          size={lotColumns.length >= 3 ? 'lg' : lotColumns.length === 2 ? 'md' : 'sm'} className="rcfg-modal rcfg-group-modal"
          footer={<><button className="btn ghost" onClick={() => setEditingGroup(null)}>Huỷ</button><button className="btn teal" type="submit" form="lot-group-form" disabled={savingGroup.busy}>{savingGroup.busy ? 'Đang lưu…' : editingGroup === 'new' ? 'Thêm nhóm lô' : 'Lưu thay đổi'}</button></>}>
          <form id="lot-group-form" ref={groupFormRef} onSubmit={(e) => { e.preventDefault(); void savingGroup.run(e.currentTarget); }}>
            <FormErrorMessage rootRef={groupFormRef} error={groupErr} id={groupErrorId} />
            <div className="field">
              <label htmlFor="lot-group-name" className="lot-group-heading">
                Tên nhóm lô
                {customGroupName === null && groupChecked.size > 0 && <span aria-hidden="true">Tự động theo số lô</span>}
              </label>
              <input id="lot-group-name" name="name" placeholder="Tự động theo số lô đã chọn" maxLength={200} autoFocus
                value={groupName} onChange={e => setCustomGroupName(e.target.value)}
                onBlur={e => { if (!e.target.value.trim()) setCustomGroupName(null); }} />
            </div>
            {originalGroup?.active === 0 ? <p className="hint">Nhóm đã lưu trữ chỉ được đổi tên.</p> : <div role="group" aria-labelledby="lot-group-picker-label">
              <div className="lot-group-heading lot-picker-toolbar">
                <span id="lot-group-picker-label">Chọn các lô QC<RequiredMark /></span>
                <span role="status">Đã chọn {groupChecked.size} lô</span>
                <LotSearch label="Tìm theo số lô" placeholder="Tìm theo số lô…" value={pickerQuery} onChange={setPickerQuery} />
              </div>
              <div className="lot-level-picker">
                {lotColumns.map(({ level, total, items }) => (
                  <section className="lot-level-col" key={`${level}:${pickerTerm}`} data-lot-count={total} aria-label={`Mức ${level}`}>
                    <div className="lot-level-title"><span>Mức {level}</span><span>Hạn dùng</span></div>
                    {!items.length && <EmptyState size="compact">Không có lô phù hợp</EmptyState>}
                    {items.map((lot) => {
                      const checked = groupChecked.has(lot.id);
                      const depleted = lot.depleted === 1;
                      const locked = depleted && !checked;
                      return <label className={`choice-card${depleted ? ' lot-opt-depleted' : ''}`} title={locked ? 'Lô đã hết QC — không thể chọn' : undefined} key={lot.id}>
                        <input type="checkbox" data-field="lotIds" checked={checked} disabled={locked}
                          onChange={e => toggleGroupLot(lot.id, e.target.checked)} />
                        <b>{lot.lot_no}</b>
                        <small>{lot.exp ? vnDate(lot.exp) : '—'}{depleted && <span>Đã hết</span>}</small>
                      </label>;
                    })}
                  </section>
                ))}
                {!allLots.length && <EmptyState size="compact">Chưa có lô QC để tạo nhóm.</EmptyState>}
              </div>
            </div>}
          </form>
        </Modal>
      )}
    </>
  );
}



