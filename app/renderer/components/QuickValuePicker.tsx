import { useCallback, useEffect, useRef, useState } from 'react';
import type { IpcResult } from '../../shared/qc-api';
import type { FormError } from '../lib/field-error';
import { useInvalidField } from '../lib/useInvalidField';
import { useStoreInvalidation } from '../lib/useStoreInvalidation';
import { errorDialog } from '../state/dialog-store';
import { EmptyState } from './EmptyState';
import { FormErrorMessage } from './FormErrorMessage';
import { Modal } from './Modal';
import { RowActionButton } from './RowActionButton';

export function QuickValuePicker({ label, loadItems, addItem, removeItem, onPick, onClose }: {
  label: string;
  loadItems: () => Promise<IpcResult<string[]>>;
  addItem: (value: string) => Promise<IpcResult<{ items: string[]; value: string }>>;
  removeItem: (index: number, value: string) => Promise<IpcResult<{ items: string[] }>>;
  onPick: (value: string) => void;
  onClose: () => void;
}) {
  const [items, setItems] = useState<string[] | null>(null);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [error, setError] = useState<FormError | null>(null);
  const formRef = useRef<HTMLDivElement>(null);
  const errorId = useInvalidField(formRef, error);
  const request = useRef({ version: 0 });
  const refresh = useCallback(async () => {
    const current = ++request.current.version;
    try {
      const result = await loadItems();
      if (current !== request.current.version) return;
      if (!result.ok) { setLoadError(true); return; }
      setItems(result.data);
      setLoadError(false);
    } catch { if (current === request.current.version) setLoadError(true); }
  }, [loadItems]);
  useEffect(() => {
    const state = request.current;
    void refresh();
    return () => { state.version++; };
  }, [refresh]);
  useStoreInvalidation(['app_meta'], undefined, () => { void refresh(); });

  async function add() {
    if (busy) return;
    if (!draft.trim()) { setError({ message: `Nhập ${label} cần thêm.`, fields: ['quick-value'] }); return; }
    setBusy(true);
    setError(null);
    try {
      const result = await addItem(draft.trim());
      if (!result.ok) {
        if (result.error.code === 'empty-value') setError({ message: result.error.message, fields: ['quick-value'] });
        else await errorDialog(result.error.message);
        return;
      }
      setItems(result.data.items);
      setDraft('');
    } catch { await errorDialog(`Không thêm được ${label}. Vui lòng thử lại.`); }
    finally { setBusy(false); }
  }

  async function remove(index: number, value: string) {
    if (busy) return;
    setBusy(true);
    try {
      const result = await removeItem(index, value);
      if (result.ok) setItems(result.data.items);
      else { await errorDialog(result.error.message); void refresh(); }
    } catch { await errorDialog(`Không xoá được ${label}. Vui lòng thử lại.`); }
    finally { setBusy(false); }
  }

  const disabled = busy || items === null || loadError;
  return <Modal title={`Chọn nhanh ${label}`} onClose={onClose} guardUnsaved={false} busy={busy}>
    {loadError ? <EmptyState size="compact" title={`Không tải được danh sách ${label}`}
      action={<button type="button" className="btn ghost sm" onClick={() => void refresh()}>Tải lại</button>} />
      : items === null ? <EmptyState size="compact" title="Đang tải danh sách…" />
        : !items.length && <EmptyState size="compact">Chưa có {label} trong danh sách.</EmptyState>}
    {!loadError && items?.map((name, index) => <div className="mrow" key={name}>
      <span><b>{name}</b></span>
      <span className="acts">
        <button type="button" className="btn teal sm" disabled={busy} onClick={() => onPick(name)}>Chọn</button>
        <RowActionButton kind="delete" label={`Xoá ${name}`} disabled={busy} onClick={() => void remove(index, name)} />
      </span>
    </div>)}
    <div className="quick-value-add" ref={formRef}>
      <div className="field">
        <input name="quick-value" value={draft} maxLength={120} disabled={disabled}
          onChange={(event) => { setDraft(event.target.value); setError(null); }}
          placeholder={`Thêm ${label} mới`} aria-label={`Thêm ${label} mới`}
          onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); void add(); } }} />
      </div>
      <button type="button" className="btn teal" disabled={disabled} onClick={() => void add()}>Thêm</button>
      <FormErrorMessage rootRef={formRef} error={error} id={errorId} />
    </div>
  </Modal>;
}
