import { FormErrorMessage } from '../../components/FormErrorMessage';
// Tab "PanelsTab" của trang Cấu hình chung — tách khỏi ManagePage.tsx
// (2026-09-03) khi file đó lên 1121 dòng gồm 6 tab. Phần dùng chung ở ./shared.
import { useMemo, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useManageStore } from '../../store/manage-store';
import { Modal } from '../../components/Modal';
import { HostOnly } from '../../components/HostOnly';
import { RowActionButton } from '../../components/RowActionButton';
import { reportFormError, confirmDialog, infoDialog, errorDialog } from '../../state/dialog-store';
import { TableTitle } from '../../components/TableTitle';
import { EmptyState, useConfigList, RequiredMark } from './shared';
import type { QcPanel } from '../../../shared/qc-api';
import { useAsyncAction } from '../../components/AsyncButton';
import { formErrorFrom, type FieldErrorMap, type FormError } from '../../lib/field-error';
import { PanelTestPicker } from './PanelTestPicker';
import { useInvalidField } from '../../lib/useInvalidField';

/** Mã lỗi `savePanel` (`validatePanel` + handler) → ô cần sửa. Ô máy và các
 * ô chọn xét nghiệm điều khiển bằng state nên tìm qua `data-field`. */
const PANEL_FIELD_ERRORS: FieldErrorMap = {
  'missing-name': 'name', 'duplicate-panel': 'name', 'missing-instrument': 'instrumentId',
  'missing-tests': 'testIds', 'wrong-instrument': 'testIds',
};

export function PanelsTab({ onGoTests, onGoInstruments }: { onGoTests?: () => void; onGoInstruments?: () => void } = {}) {
  const { panels, instruments, tests, savePanel, removePanel } = useManageStore(useShallow((s) => ({ panels: s.panels, instruments: s.instruments, tests: s.tests, savePanel: s.savePanel, removePanel: s.removePanel })));


  async function removePanelRow(panel: QcPanel) {
    const ok = await confirmDialog(`Xoá Panel QC ${panel.name}? Các xét nghiệm vẫn được giữ nguyên.`, {
      title: 'Xoá Panel QC', intent: 'delete', confirmLabel: 'Xoá Panel QC', cancelLabel: 'Huỷ', danger: true,
    });
    if (!ok) return;
    const result = await removePanel(panel.id);
    if (!result.ok) await errorDialog(result.error.message, { title: 'Chưa xoá được Panel QC' });
  }

  const [editing, setEditing] = useState<QcPanel | 'new' | null>(null);
  const [err, setErr] = useState<FormError | null>(null);
  const formRef = useRef<HTMLFormElement>(null);
  const errorId = useInvalidField(formRef, err);
  // Mở modal Panel QC thì tự chọn MÁY ĐẦU TIÊN để danh sách xét nghiệm hiện
  // ngay; để rỗng thì modal chỉ hiện
  // "Chọn máy để hiện danh sách xét nghiệm" — cùng lớp lỗi "không tự chọn
  // mục đầu tiên" đã gặp ở Entry/Sigma/Westgard/Reagent.
  const [instrumentId, setInstrumentId] = useState('');
  const [testIds, setTestIds] = useState<string[]>([]);

  async function openNew() {
    if (!tests.length) { await infoDialog('Hãy tạo xét nghiệm trước khi tạo Panel QC.'); onGoTests?.(); return; }
    if (!instruments.length) { await infoDialog('Hãy tạo máy xét nghiệm trước khi tạo Panel QC.'); onGoInstruments?.(); return; }
    setErr(null); setInstrumentId(instruments[0] ? instruments[0].id : ''); setTestIds([]); setEditing('new');
  }
  function openEdit(p: QcPanel) {
    setErr(null); setInstrumentId(p.instrument_id); setTestIds(p.testIds); setEditing(p);
  }
  const visibleTests = useMemo(() => tests.filter((t) => t.instrument_id === instrumentId), [tests, instrumentId]);
  const instrumentNames = new Map(instruments.map(i => [i.id, i.name]));
  const testNames = new Map(tests.map(t => [t.id, t.name]));
  const list = useConfigList(panels, 'panel', 'Phân trang Panel QC', p =>
    `${p.name} ${instrumentNames.get(p.instrument_id) || ''} ${p.testIds.map(id => testNames.get(id)).join(' ')}`);
  const [shownTestId, setShownTestId] = useState<Record<string, string>>({});
  /** Xét nghiệm của panel, GIỮ NGUYÊN thứ tự đã lưu trong `testIds`.
   *
   * KHÔNG sắp theo tên. Bản đầu (2026-09-13) có `sort` theo a–z với lý do
   * "thứ tự tick lúc tạo không có nghĩa gì" — sai: người dùng tick Na/K/Cl
   * đúng thứ tự trả kết quả của bảng điện giải, sắp a–z biến nó thành
   * Cl/K/Na. Thứ tự trong panel là thứ tự người dùng đặt; đừng sắp lại. */
  const panelTests = (panel: QcPanel): { id: string; name: string }[] => panel.testIds
    // Xét nghiệm đã bị xoá mà panel còn trỏ tới: hiện id thay vì bỏ dòng, để
    // người dùng thấy panel đang thừa một mục cần dọn.
    .map(id => ({ id, name: testNames.get(id) || id }));

  const saving = useAsyncAction(submit);
  async function submit(form: HTMLFormElement) {
    const fd = new FormData(form);
    const data = {
      name: String(fd.get('name') || ''), instrumentId, active: fd.get('active') === 'on', testIds,
      note: editing && editing !== 'new' ? editing.note : '',
    };
    const id = editing !== 'new' && editing ? editing.id : undefined;
    const result = await savePanel(id, data);
    if (!result.ok) { await reportFormError(formErrorFrom(result.error, PANEL_FIELD_ERRORS), setErr); return; }
    setEditing(null);
  }

  return (
    <>
      <div className="rcfg-toolbar">
        <TableTitle>Panel QC</TableTitle>
        <input className="search-input" value={list.search.value} onChange={event => { list.search.onChange(event); setShownTestId({}); }}
          placeholder="Tìm panel QC, máy hoặc xét nghiệm…" aria-label="Tìm Panel QC" />
        <HostOnly><button className="btn teal" onClick={openNew}>+ Thêm Panel QC</button></HostOnly>
      </div>
      <div ref={list.scrollRef} className="panel rcfg-list">
        {!panels.length ? <EmptyState title="Chưa có Panel QC">Tạo Panel QC sau khi đã có máy và xét nghiệm để bắt đầu thiết lập lô QC.</EmptyState>
          : !list.rows.length ? <EmptyState title="Không tìm thấy Panel QC">Thử đổi từ khoá tìm kiếm hoặc xoá bộ lọc hiện tại.</EmptyState>
          : <table className="panel-qc-table">
            <thead><tr><th scope="col" className="num">STT</th><th>Tên panel</th><th>Máy xét nghiệm</th><th>Xét nghiệm trong panel</th><th>Số vị trí</th><th>Trạng thái</th><th>Thao tác</th></tr></thead>
            <tbody>
              {list.rows.map((p, index) => (
                <tr key={p.id}>
                  <td className="num">{index + list.from}</td>
                  <td className="table-emphasis">{p.name}</td><td>{instrumentNames.get(p.instrument_id) || '—'}</td>
                  <td>{(() => {
                    const rows = panelTests(p);
                    if (!rows.length) return <span className="cell-missing">Chưa chọn xét nghiệm</span>;
                    const shown = rows.find(t => t.id === shownTestId[p.id]) || rows.find(t => list.matchesText(t.name)) || rows[0];
                    return <select className="panel-test-select" value={shown.id} title={shown.name} aria-label={`Xem các xét nghiệm trong Panel QC ${p.name}`}
                      onChange={(event) => setShownTestId((current) => ({ ...current, [p.id]: event.target.value }))}>
                      {rows.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                    </select>;
                  })()}</td>
                  <td className="num">{p.testIds.length}</td>
                  <td><span className={`tag ${p.active ? 'ok' : 'none'}`}>{p.active ? 'Đang dùng' : 'Ngừng'}</span></td>
                  <td><HostOnly><div className="manage-actions"><RowActionButton kind="edit" label={`Sửa Panel QC ${p.name}`} onClick={() => openEdit(p)} /><RowActionButton kind="delete" label={`Xoá Panel QC ${p.name}`} onClick={() => removePanelRow(p)} /></div></HostOnly></td>
                </tr>
              ))}
            </tbody>
          </table>}
        {editing && (
          <Modal busy={saving.busy} title={editing === 'new' ? 'Thêm Panel QC' : 'Sửa Panel QC'} onClose={() => setEditing(null)} size="lg" className="rcfg-modal panel-qc-modal"
            footer={<>
              <label className="rcfg-check panel-active"><input form="panel-form" type="checkbox" name="active" defaultChecked={editing === 'new' || editing.active === 1} /> Panel đang sử dụng</label>
              <button className="btn ghost" disabled={saving.busy} onClick={() => setEditing(null)}>Huỷ</button>
              <button className="btn teal" type="submit" form="panel-form" disabled={saving.busy || !testIds.length}>{saving.busy ? 'Đang lưu…' : editing === 'new' ? 'Thêm Panel QC' : 'Lưu thay đổi'}</button>
            </>}>
            <form id="panel-form" ref={formRef} onSubmit={(e) => { e.preventDefault(); void saving.run(e.currentTarget); }}>
              <FormErrorMessage rootRef={formRef} error={err} id={errorId} />
              <div className="grid2 panel-qc-main-grid">
                <div className="field"><label htmlFor="panel-name">Tên Panel QC<RequiredMark /></label><input id="panel-name" aria-required="true" name="name" placeholder="VD: Sinh hoá AU5800" defaultValue={editing !== 'new' ? editing.name : ''} autoFocus /></div>
                <div className="field">
                  <label htmlFor="panel-instrument">Máy xét nghiệm<RequiredMark /></label>
                  <select id="panel-instrument" aria-required="true" data-field="instrumentId" value={instrumentId} onChange={(e) => {
                    const nextId = e.target.value;
                    setInstrumentId(nextId);
                    // Khôi phục đúng thứ tự đã lưu khi quay lại máy ban đầu.
                    setTestIds(editing !== 'new' && nextId === editing.instrument_id ? editing.testIds : []);
                  }}>
                    {instruments.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
                  </select>
                </div>
              </div>
              <PanelTestPicker key={instrumentId} tests={visibleTests} selected={testIds} onChange={setTestIds} />
            </form>
          </Modal>
        )}
      </div>
      {list.footer}
    </>
  );
}
