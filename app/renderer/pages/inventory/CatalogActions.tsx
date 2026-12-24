import { useRef, useState } from 'react';
import type { InventoryImport, InventoryItem, InventoryReview } from '../../../shared/qc-api';
import { uid } from '../../../main/domain/text-utils';
import { reportFilenames } from '../../lib/report-filenames';
import { inventorySheets } from '../../../main/domain/inventory-report-names';
import { useAsyncAction } from '../../components/AsyncButton';
import { SpreadsheetIcon, SpreadsheetImportIcon } from '../../components/BtnIcons';
import { Modal } from '../../components/Modal';
import { MoreActions } from '../../components/MoreActions';
import { downloadBlob } from '../../lib/export';
import { confirmDialog, errorDialog } from '../../state/dialog-store';
import { StockTable, tableRows } from './Shared';

function CatalogPreview({ review, done }: { review:InventoryReview; done:boolean }) {
  const rows = review.catalog_rows;
  const errors = rows.filter(row => row.error);
  return <>
    {!!errors.length && <div role="alert">{errors.length} dòng lỗi, bắt đầu từ dòng {errors[0].row}. Sửa trong Excel rồi chọn lại tệp.</div>}
    <section className="config-shell-main stock-import-preview" aria-label="Đối chiếu danh mục">
      <StockTable variant="stock-import-items" numbered={false} unit="mặt hàng"
        headers={['Dòng Excel','Tên sản phẩm','ĐVT','Mã hàng','Nhóm','Trạng thái']}
        rows={tableRows(rows, r => [r.row,<b>{r.name || '—'}</b>,r.unit || '—',r.source_code || '—',r.category || '—',
          r.error ? <span className="tag rej">{r.error}</span> : r.existing ? <span className="tag none">Đã có</span>
            : <span className="tag ok">{done ? 'Đã thêm' : 'Thêm mới'}</span>])} />
    </section>
  </>;
}

async function read(file: File) {
  if (!/\.xls[mx]$/i.test(file.name)) throw new Error('Chọn tệp Excel có đuôi .xlsx hoặc .xlsm.');
  if (file.size > 5 * 1024 * 1024) throw new Error('Chọn tệp tối đa 5 MB.');
  return new Promise<string>((resolve,reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1]);
    reader.onerror = () => reject(new Error('Không đọc được tệp.'));
    reader.readAsDataURL(file);
  });
}

type ImportPreview = { fileName:string; input:InventoryImport; review:InventoryReview; requestId:string };

export function CatalogActions({ items, today, canImport, reload }: {
  items: InventoryItem[]; today: string; canImport: boolean; reload: () => void;
}) {
  const picker = useRef<HTMLInputElement>(null);
  const [preview,setPreview] = useState<ImportPreview>();
  const { busy,run } = useAsyncAction(async (file: File) => {
    try {
      const input = { content:await read(file) };
      const result = await window.qcApi.previewInventoryImport(input);
      if (!result.ok) throw new Error(result.error.message);
      setPreview({fileName:file.name,input,review:result.data,requestId:uid() + uid()});
    } catch (e) {
      await errorDialog((e as Error).message, { title:'Chưa đọc được tệp Excel' });
    }
  });
  const choose = () => picker.current?.click();
  async function exportCatalog() {
    try {
      const { buildCatalogExcel } = await import('./inventory-excel');
      downloadBlob(await buildCatalogExcel(items), reportFilenames(inventorySheets.catalog, today).xlsx);
    } catch (e) {
      await errorDialog(e instanceof Error ? e.message : 'Không tạo được tệp Excel.', { title: 'Chưa xuất được danh mục' });
    }
  }
  return <>
    <MoreActions label="Thao tác danh mục" items={[
      ...(canImport ? [{
        label: busy ? 'Đang đọc tệp…' : 'Nhập từ Excel', icon: <SpreadsheetImportIcon />, disabled: busy, run: choose,
      }] : []),
      {
        label: 'Xuất Excel', icon: <SpreadsheetIcon />, disabled: busy || !items.length, run: exportCatalog,
        title: 'Xuất tất cả mặt hàng sau lọc, kể cả các trang sau',
      },
    ]} />
    {canImport && <input ref={picker} hidden aria-label="Tệp sổ kho" type="file" accept=".xlsm,.xlsx" disabled={busy} onChange={e => {
      const file = e.target.files?.[0];
      e.target.value = '';
      if (file) void run(file);
    }} />}
    {canImport && preview && <ImportDialog key={preview.requestId} initial={preview} reading={busy} choose={choose}
      close={() => setPreview(undefined)} reload={reload} />}
  </>;
}

function ImportDialog({ initial, reading, choose, close, reload }: {
  initial: ImportPreview; reading: boolean; choose: () => void; close: () => void; reload: () => void;
}) {
  const { fileName,requestId,input } = initial;
  const [review,setReview] = useState(initial.review);
  const [done,setDone] = useState(false);
  const [needsRefresh,setNeedsRefresh] = useState(false);
  const { busy:saving, run } = useAsyncAction(async (commit: boolean) => {
    try {
      if (commit && !(await confirmDialog(
        `Thêm ${review.new_items} mặt hàng vào danh mục? Các mặt hàng đã có sẽ được giữ nguyên. Thao tác này không tạo phiếu nhập kho.`,
        { title:'Xác nhận nhập danh mục', confirmLabel:'Nhập danh mục', cancelLabel:'Xem lại' },
      ))) return;
      const result = commit ? await window.qcApi.commitInventoryImport({ ...input, requestId,revision:review.revision })
        : await window.qcApi.previewInventoryImport(input);
      if (!result.ok) throw new Error(result.error.message);
      setReview(result.data);
      setNeedsRefresh(false);
      if (commit) { setDone(true); reload(); }
    } catch (e) {
      setNeedsRefresh(true);
      await errorDialog((e as Error).message, { title: commit ? 'Chưa ghi được vào kho' : 'Chưa đối chiếu được danh mục' });
    }
  });
  const busy = reading || saving;
  const summary = [
    review.new_items && (done ? 'Đã thêm ' + review.new_items + ' mặt hàng' : review.new_items + ' mặt hàng mới'),
    review.duplicates && review.duplicates + ' mặt hàng đã có',
  ].filter(Boolean).join(' · ');
  return <Modal size="xl" className="stock-modal" title="Nhập danh mục từ Excel"
    onClose={close} guardUnsaved={false} busy={busy}
    footer={<>
      {done ? <button className="btn teal" onClick={close}>Hoàn tất</button> : <>
        <button className="btn ghost" disabled={busy} onClick={close}>Huỷ</button>
        {needsRefresh && <button className="btn ghost" disabled={busy} onClick={() => run(false)}>Kiểm tra lại</button>}
        <button className="btn teal" disabled={busy || !review.ready || needsRefresh || !review.new_items} onClick={() => run(true)}>Nhập danh mục</button>
      </>}
    </>}>
    <div className="stock-import-source">
      <div className="stock-import-copy" aria-live="polite">
        <b>{fileName}</b>
        {summary && <span className="hint">{summary}</span>}
      </div>
      {!done && <button className="btn ghost" disabled={busy} onClick={choose}>{reading ? 'Đang đọc tệp…' : 'Đổi tệp'}</button>}
    </div>
    {done && review.backup_path && <div className="hint">Bản sao trước khi nhập · {review.backup_path}</div>}
    <CatalogPreview review={review} done={done} />
  </Modal>;
}
