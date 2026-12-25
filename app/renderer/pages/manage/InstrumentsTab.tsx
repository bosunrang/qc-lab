import { FormErrorMessage } from '../../components/FormErrorMessage';
// Tab "InstrumentsTab" của trang Cấu hình chung — tách khỏi ManagePage.tsx
// (2026-09-03) khi file đó lên 1121 dòng gồm 6 tab. Phần dùng chung ở ./shared.
import { useEffect, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useManageStore } from '../../store/manage-store';
import { Modal } from '../../components/Modal';
import { RowActionButton } from '../../components/RowActionButton';
import { reportFormError, confirmDialog, errorDialog } from '../../state/dialog-store';
import { TableTitle } from '../../components/TableTitle';
import { EmptyState, useConfigList, RequiredMark, FieldRow } from './shared';
import type { Instrument } from '../../../shared/qc-api';
import { useAsyncAction } from '../../components/AsyncButton';
import { formErrorFrom, type FieldErrorMap, type FormError } from '../../lib/field-error';
import { useInvalidField } from '../../lib/useInvalidField';

/** Mã lỗi `saveInstrument` (`validateInstrument`) → ô cần sửa. */
const INSTRUMENT_FIELD_ERRORS: FieldErrorMap = { 'missing-name': 'name', 'duplicate-name': 'name' };

export function InstrumentsTab({ createRequest = 0, onCreateRequestHandled }: { createRequest?: number; onCreateRequestHandled?: () => void } = {}) {
  const { instruments, tests, panels, saveInstrument, removeInstrument } = useManageStore(useShallow((s) => ({ instruments: s.instruments, tests: s.tests, panels: s.panels, saveInstrument: s.saveInstrument, removeInstrument: s.removeInstrument })));
  const [editing, setEditing] = useState<Instrument | 'new' | null>(null);
  const [err, setErr] = useState<FormError | null>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const errorId = useInvalidField(formRef, err);

  function openNew() { setErr(null); setEditing('new'); }
  useEffect(() => {
    if (createRequest <= 0) return;
    // Viết thẳng thay vì gọi openNew() để effect chỉ phụ thuộc state setter ổn định.
    setErr(null); setEditing('new'); onCreateRequestHandled?.();
  }, [createRequest, onCreateRequestHandled]);
  async function submit(form: HTMLFormElement) {
    const fd = new FormData(form);
    const data = {
      name: String(fd.get('name') || ''), manufacturer: String(fd.get('manufacturer') || ''),
      // Popup này không hiển thị trường Model. Giữ lại giá trị
      // đã lưu khi sửa để không làm mất dữ liệu cũ chỉ vì form không có ô đó.
      model: editing !== 'new' && editing ? editing.model : '', serial: String(fd.get('serial') || ''),
      section: String(fd.get('section') || ''), active: fd.get('active') === 'on',
    };
    const id = editing !== 'new' && editing ? editing.id : undefined;
    const result = await saveInstrument(id, data, editing && editing !== 'new' ? editing.edit_version : undefined);
    if (!result.ok) { await reportFormError(formErrorFrom(result.error, INSTRUMENT_FIELD_ERRORS), setErr); return; }
    setEditing(null);
  }
  const saving = useAsyncAction(submit);
  async function remove(i: Instrument) {
    if (!(await confirmDialog('Máy sẽ bị xoá khỏi danh sách máy xét nghiệm. Bạn không thể hoàn tác sau khi xoá.', {
      title: `Xoá máy ${i.name}?`, intent: 'delete', confirmLabel: 'Xoá máy', danger: true,
    }))) return;
    const result = await removeInstrument(i.id);
    if (!result.ok) await errorDialog(result.error.message, { title: `Không thể xoá máy ${i.name}` });
  }
  const list = useConfigList(instruments, 'máy', 'Phân trang máy xét nghiệm',
    i => `${i.name} ${i.manufacturer} ${i.serial}`);
  const testCountOf = (id: string) => tests.filter((t) => t.instrument_id === id).length;
  const panelCountOf = (id: string) => panels.filter((p) => p.instrument_id === id).length;

  return (
    <>
      <div className="rcfg-toolbar">
        <TableTitle>Danh sách máy</TableTitle>
        <input className="search-input" {...list.search} placeholder="Tìm theo tên máy, hãng, số sê-ri…" aria-label="Tìm máy xét nghiệm" />
        <button className="btn teal" onClick={openNew}>＋ Thêm máy xét nghiệm</button>
      </div>
      <div ref={list.scrollRef} className="panel rcfg-list">
        {!instruments.length ? <EmptyState title="Chưa có máy xét nghiệm">Thêm máy xét nghiệm đầu tiên để bắt đầu cấu hình QC.</EmptyState>
          : !list.rows.length ? <EmptyState title="Không tìm thấy máy xét nghiệm">Thử đổi từ khoá tìm kiếm hoặc xoá bộ lọc hiện tại.</EmptyState>
          : <table className="instrument-table">
            <thead><tr><th scope="col" className="num">STT</th><th>Máy xét nghiệm</th><th>Khoa</th><th>Nhà sản xuất</th><th>Số sê-ri</th><th className="num">Xét nghiệm</th><th className="num">Panel</th><th>Trạng thái</th><th>Thao tác</th></tr></thead>
            <tbody>
              {list.rows.map((i, index) => (
                <tr key={i.id}>
                  <td className="num">{index + list.from}</td>
                  <td><b>{i.name}</b></td>
                  <td>{i.section || <span className="cell-missing">Chưa phân khoa</span>}</td>
                  <td>{i.manufacturer || <span className="cell-missing">Chưa khai</span>}</td>
                  <td>{i.serial || <span className="cell-missing">Chưa khai</span>}</td>
                  <td className="num">{testCountOf(i.id)}</td>
                  <td className="num">{panelCountOf(i.id)}</td>
                  <td><span className={`tag instrument-status ${i.active ? 'ok' : 'none'}`}>{i.active ? 'Đang hoạt động' : 'Ngừng hoạt động'}</span></td>
                  <td><div className="manage-actions"><RowActionButton kind="edit" label={`Sửa máy ${i.name}`} onClick={() => { setErr(null); setEditing(i); }} /><RowActionButton kind="delete" label={`Xoá máy ${i.name}`} onClick={() => remove(i)} /></div></td>
                </tr>
              ))}
            </tbody>
          </table>}
        {editing && (
          <Modal busy={saving.busy} title={editing === 'new' ? 'Thêm máy xét nghiệm' : 'Sửa máy xét nghiệm'} onClose={() => setEditing(null)} className="rcfg-modal"
            footer={<><button className="btn ghost" onClick={() => setEditing(null)}>Huỷ</button><button className="btn teal" type="submit" form="instrument-form" disabled={saving.busy}>{saving.busy ? 'Đang lưu…' : editing === 'new' ? 'Thêm máy xét nghiệm' : 'Lưu thay đổi'}</button></>}>
            <form id="instrument-form" ref={formRef} onSubmit={(e) => { e.preventDefault(); void saving.run(e.currentTarget); }}>
              <FormErrorMessage rootRef={formRef} error={err} id={errorId} />
              <FieldRow>
                <div className="field"><label htmlFor="instrument-name">Tên hiển thị<RequiredMark /></label><input id="instrument-name" aria-required="true" name="name" placeholder="VD: AU5800-01" defaultValue={editing !== 'new' ? editing.name : ''} autoFocus /></div>
                <div className="field"><label htmlFor="instrument-section">Khoa / Khu vực</label><input id="instrument-section" name="section" placeholder="Hoá sinh" defaultValue={editing !== 'new' ? editing.section : ''} /></div>
              </FieldRow>
              <FieldRow>
                <div className="field"><label htmlFor="instrument-manufacturer">Nhà sản xuất</label><input id="instrument-manufacturer" name="manufacturer" placeholder="Beckman Coulter" defaultValue={editing !== 'new' ? editing.manufacturer : ''} /></div>
                <div className="field"><label htmlFor="instrument-serial">Số sê-ri</label><input id="instrument-serial" name="serial" defaultValue={editing !== 'new' ? editing.serial : ''} /></div>
              </FieldRow>
              <label className="rcfg-check instrument-active">
                <input type="checkbox" name="active" aria-describedby="instrument-active-hint" defaultChecked={editing === 'new' || editing.active === 1} /> Máy đang hoạt động
              </label>
              <div className="hint" id="instrument-active-hint">Khi ngừng máy, bạn vẫn xem được lịch sử QC. Ứng dụng sẽ chặn nhập kết quả mới, kể cả từ LIS.</div>
            </form>
          </Modal>
        )}
      </div>
      {list.footer}
    </>
  );
}

// ---------------- Danh mục xét nghiệm ----------------


