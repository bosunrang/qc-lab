import { useMemo, useState } from 'react';
import type { InventoryData, InventoryDraft, InventoryItem } from '../../../shared/qc-api';
import { stockKinds } from '../../../main/domain/inventory';
import { FormErrorMessage } from '../../components/FormErrorMessage';
import { useAsyncAction } from '../../components/AsyncButton';
import { Modal } from '../../components/Modal';
import { SuggestionField } from '../../components/SearchSelect';
import { useInventoryForm } from './useInventoryForm';
import { Icon } from './Shared';

export type EditorDraft = Extract<InventoryDraft, { kind: 'item' | 'request' | 'reverse' }>;

export function itemDraft(item?: InventoryItem): EditorDraft {
  return { kind: 'item', id: item?.id || '', name: item?.name || '', category: item?.category || '',
    unit: item?.unit || '', supplier: item?.supplier || '', sourceCode: item?.source_code || '', trackLot: !!(item?.track_lot ?? 1), trackExpiry: !!(item?.track_expiry ?? 1),
    decimals: item?.decimals || 0, active: !!(item?.active ?? 1) };
}

export function Editor({ data, initial, close, saved }: {
  data: InventoryData; initial: EditorDraft; close: () => void; saved: (id: string) => void;
}) {
  const [d,set] = useState(initial);
  const [advanced,setAdvanced] = useState(false);
  const { form, report, review, stale, revision, requestId } = useInventoryForm(data.revision);
  const canReview = d.kind === 'request' || d.kind === 'reverse';
  const locked = d.kind === 'item' && data.lots.some(l => l.item_id === d.id);
  const choices = useMemo(() => ({
    unit: data.items.map(i => i.unit),
    category: data.items.map(i => i.category),
    supplier: data.items.map(i => i.supplier ?? ''),
  }), [data.items]);
  const target = 'voucherId' in d ? data.vouchers.find(v => v.id === d.voucherId) : undefined;
  const cancelDispose = d.kind === 'reverse' && target?.kind === 'dispose';
  const title = d.kind === 'item' ? (d.id ? 'Sửa mặt hàng' : 'Thêm mặt hàng')
    : d.kind === 'request' ? 'Đề nghị sửa phiếu' : cancelDispose ? 'Huỷ phiếu xuất huỷ' : stockKinds[d.kind];
  const { busy, run: save } = useAsyncAction(async () => {
    if (stale) return;
    form.clear();
    try {
      const input = { draft: d, revision, requestId };
      const result = d.kind === 'request'
        ? await window.qcApi.saveInventory(input)
        : await window.qcApi.saveInventoryAdmin(input);
      if (!result.ok) return report(result.error);
      saved(result.data);
    } catch (error) { return report(error as Error); }
  });
  return <Modal title={title} className="stock-modal rcfg-modal" busy={busy} onClose={close} size={d.kind === 'item' ? 'md' : 'lg'}
    footer={<>
      {stale && canReview && <button className="btn ghost" disabled={busy} onClick={review}>Đã kiểm tra lại</button>}
      <button className="btn teal" disabled={stale || busy} onClick={() => save()}>{busy ? 'Đang lưu…' : canReview ? title : 'Lưu'}</button></>}>
    {stale && <p role="alert">Dữ liệu kho vừa thay đổi. {canReview ? 'Hãy kiểm tra lại trước khi lưu.' : 'Hãy mở lại biểu mẫu để lấy thông tin mới.'}</p>}
    <div ref={form.rootRef} className="stock-editor-fields" inert={busy && !form.error} onChangeCapture={form.clear}>
      {d.kind === 'item' && <>
        <div className="stock-fields stock-item-fields">
          <label className="field">Tên mặt hàng
            <input name="name" value={d.name} onChange={e => set({ ...d, name:e.target.value })} />
          </label>
          <SuggestionField name="unit" label="ĐVT" disabled={locked} value={d.unit} choices={choices.unit}
            onChange={unit => set({ ...d, unit })} />
          <label className="field">Mã hàng
            <input name="sourceCode" placeholder={data.items.find(i => i.id === d.id)?.code || 'Tự cấp nếu để trống'}
              value={d.sourceCode} onChange={e => set({ ...d, sourceCode:e.target.value })} />
          </label>
          <SuggestionField name="category" label="Nhóm" value={d.category} choices={choices.category}
            onChange={category => set({ ...d, category })} />
          <SuggestionField name="supplier" label="Đơn vị cung cấp" value={d.supplier ?? ''} choices={choices.supplier}
            onChange={supplier => set({ ...d, supplier })} />
        </div>
        {locked && <div className="hint">Mặt hàng đã có phiếu nên ĐVT, số lẻ và cách theo dõi lô, hạn được giữ cố định.</div>}
        <div className="stock-item-settings">
          <button type="button" aria-expanded={advanced} aria-controls="stock-item-options" onClick={() => setAdvanced(!advanced)}>
            Thiết lập nâng cao
            <Icon path={advanced ? 'm6 15 6-6 6 6' : 'm6 9 6 6 6-6'} />
          </button>
          <div id="stock-item-options" hidden={!advanced}>
            <label className="stock-precision">Số chữ số thập phân
              <select disabled={locked} value={d.decimals} onChange={e => set({ ...d, decimals:Number(e.target.value) })}>
                {[0,1,2,3].map(n => <option key={n}>{n}</option>)}
              </select>
            </label>
            <div className="stock-meta">
              <label><input type="checkbox" disabled={locked} checked={d.trackLot} onChange={e => set({ ...d,trackLot:e.target.checked,trackExpiry:e.target.checked && d.trackExpiry })} /> Theo dõi lô</label>
              <label><input type="checkbox" disabled={locked || !d.trackLot} checked={d.trackExpiry} onChange={e => set({ ...d,trackExpiry:e.target.checked })} /> Theo dõi hạn dùng</label>
              <label><input type="checkbox" checked={d.active} onChange={e => set({ ...d,active:e.target.checked })} /> Đang dùng</label>
            </div>
          </div>
        </div>
      </>}
      {'voucherId' in d && <>
        <p>Phiếu <b>{target?.number}</b> · {cancelDispose ? 'Bỏ lượng huỷ khỏi sổ từ ngày ghi phiếu và giữ phiếu gốc để tra cứu.'
          : d.kind === 'reverse' ? 'Ghi phiếu đối ứng hôm nay và giữ nguyên phiếu gốc.' : 'Gửi đề nghị để quản trị viên xem xét.'}</p>
        <label className="field">Lý do<textarea name="reason" value={d.reason} onChange={e => set({ ...d,reason:e.target.value })} /></label>
      </>}
      <FormErrorMessage rootRef={form.rootRef} error={form.error} id={form.errorId} />
    </div>
  </Modal>;
}
