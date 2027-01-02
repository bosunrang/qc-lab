// Nhập báo cáo PDF của trung tâm ngoại kiểm (docs/Nghiệp vụ/EQA-PLAN-2026-10-28.md, E-11
// đến E-13). Mỗi bước một modal có chân modal chuẩn:
//   1. Chọn tệp: mỗi tệp là một máy (nhóm thiết bị) của một đợt; người dùng
//      chọn máy của PXN và kiểm năm cho từng file (VEQAS không ghi năm). File
//      được gom theo đợt, nên chọn được nhiều đợt một lần.
//   2. Một đợt: xem trước — main kiểm từng dòng, ánh xạ, đối chiếu z với báo
//      cáo, tính z và xếp loại; người dùng ánh xạ cặp mã thông số × máy rồi ghi.
//      Nhiều đợt: danh sách đợt; đợt không cần thao tác gì thêm nhập hàng
//      loạt, đợt cần ánh xạ hay lý do nhập lại mở bước xem trước như trên.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useManageStore } from '../../store/manage-store';
import { Modal } from '../../components/Modal';
import { RowActionButton } from '../../components/RowActionButton';
import { readEqaPdfFiles } from '../../lib/eqa-file';
import { draftFiles, prepareFiles, type ImportFile } from './import-files';
import { EMPTY_IMPORT_DRAFT, IMPORT_TITLE, type EqaBatchItem, type ImportDraft, type ImportDraftUpdate } from './import-model';
import { EqaImportReview } from './EqaImportReview';
import { EqaImportBatch } from './EqaImportBatch';

function PdfFileIcon() {
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M6 2.75h8l4 4V21.25H6z" />
    <path d="M14 2.75v4h4" />
    <path d="M8.5 15.5h7M8.5 12h7" />
  </svg>;
}

export function EqaImportModal({ onClose, onImported }: { onClose: () => void; onImported: (roundId: string, instrumentId: string) => void }) {
  const instruments = useManageStore((s) => s.instruments);
  const [files, setFiles] = useState<ImportFile[]>([]);
  const [fileError, setFileError] = useState('');
  const [parsing, setParsing] = useState(false);
  const [batch, setBatch] = useState<EqaBatchItem[] | null>(null);
  const [drafts, setDrafts] = useState<Record<string, ImportDraft>>({});
  const updateDraft = useCallback<ImportDraftUpdate>((key, change) =>
    setDrafts(all => ({ ...all, [key]: change(all[key] ?? EMPTY_IMPORT_DRAFT) })), []);
  const [dragging, setDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const reading = useRef<AbortController | null>(null);
  useEffect(() => () => reading.current?.abort(), []);

  async function pick(selection: FileList | readonly File[] | null) {
    const list = selection ? [...selection] : [];
    if (!list.length) return;
    reading.current?.abort();
    const controller = new AbortController();
    reading.current = controller;
    setParsing(true); setFileError(''); setFiles([]); setDrafts({});
    try {
      const read = await readEqaPdfFiles(list, controller.signal);
      if (controller.signal.aborted) return;
      setFiles(draftFiles(read, instruments));
    } catch (error) {
      if (!controller.signal.aborted) setFileError(error instanceof Error ? error.message : 'Không đọc được tệp.');
    } finally {
      if (!controller.signal.aborted) {
        reading.current = null;
        setParsing(false);
      }
    }
  }

  function editFile(index: number, patch: Partial<Omit<ImportFile, 'report'>>) {
    setFiles(current => current.map((file, i) => i === index ? { ...file, ...patch } : file));
  }

  const { groups, readable, fileErrors, ready, merge, sampleValid, duplicateInstrument } =
    useMemo(() => prepareFiles(files, instruments), [files, instruments]);
  const readErrors = fileErrors.flat();
  const activeInstruments = instruments.filter(i => i.active);
  const back = () => setBatch(null);

  if (batch?.length === 1) return <EqaImportReview item={batch[0]} draft={drafts[batch[0].key]} onDraft={updateDraft} onClose={onClose} onBack={back} onImported={onImported} />;
  if (batch) return <EqaImportBatch items={batch} drafts={drafts} onDraft={updateDraft} onClose={onClose} onBack={back} />;

  return (
    <Modal title={IMPORT_TITLE} size="xl" onClose={onClose}
      footer={(requestClose) => <>
        <button type="button" className="btn ghost" onClick={requestClose}>Đóng</button>
        <button type="button" className="btn teal" disabled={!ready} onClick={() => setBatch(merge())}>{groups.length > 1 ? `Kiểm tra ${groups.length} đợt` : 'Xem trước'}</button>
      </>}>
      <div className="eqa-import-pick">
        <div className="field">
          <label htmlFor="eqaFile">Chọn báo cáo PDF</label>
          <div className={`eqa-file-picker${dragging ? ' is-dragging' : ''}`}
            onDragOver={(e) => { e.preventDefault(); if (!parsing) setDragging(true); }}
            onDragLeave={(e) => {
              if (e.relatedTarget instanceof Node && e.currentTarget.contains(e.relatedTarget)) return;
              setDragging(false);
            }}
            onDrop={(e) => { e.preventDefault(); setDragging(false); if (!parsing) void pick(e.dataTransfer.files); }}>
            <span className="eqa-file-picker-icon"><PdfFileIcon /></span>
            <span className="eqa-file-picker-copy">
              <b>{files.length ? `${readable}/${files.length} báo cáo đã được đọc` : 'Thả báo cáo PDF vào đây'}</b>
              {files.length === 0 && <span>Có thể chọn nhiều tệp, nhiều đợt. Các tệp cùng máy trong một đợt phải khác mã mẫu.</span>}
            </span>
            <button type="button" className="btn ghost" disabled={parsing} onClick={() => fileInputRef.current?.click()}>
              {parsing ? 'Đang đọc…' : files.length ? 'Chọn lại' : 'Chọn tệp PDF'}
            </button>
            <input ref={fileInputRef} id="eqaFile" hidden type="file" accept="application/pdf,.pdf" multiple
              aria-label="Chọn báo cáo PDF ngoại kiểm" onChange={(e) => { void pick(e.target.files); e.target.value = ''; }} />
          </div>
        </div>
        {parsing && <p className="eqa-note" role="status">Đang đọc báo cáo…</p>}
        {fileError && <div className="alert rej eqa-pre" role="alert">{fileError}</div>}
        {files.length > 0 && (
          <>
            {readable > 0 && <p className="eqa-note">{readable} tệp thuộc {groups.length} đợt. Vui lòng kiểm tra năm từng tệp. Đổi năm sẽ chuyển tệp sang đợt khác.</p>}
            <div className="eqa-table-wrap" role="region" aria-label="Danh sách báo cáo PDF đã đọc" tabIndex={0}>
              <table className="eqa-table eqa-center-rest eqa-import-files">
                <thead><tr><th>Tệp</th><th>Nhóm thiết bị</th><th>Chương trình · đợt</th><th>Năm</th><th>Mẫu</th><th className="num">Thông số</th><th>Máy của PXN</th><th>Đọc tệp</th></tr></thead>
                <tbody>
                  {files.map(({ report, year, sample, instrumentId }, index) => {
                    const remove = <RowActionButton kind="delete" label={`Bỏ tệp ${report.fileName}`} onClick={() => setFiles(current => current.filter((_, i) => i !== index))} />;
                    if (!report.rows.length) return <tr key={report.fileName + index} className="is-rej">
                      <td className="eqa-wrap table-emphasis">{report.fileName}</td><td colSpan={6}>Không nhập tệp này</td>
                      <td><span className="eqa-file-state"><span className="tag rej">Có lỗi</span>{remove}</span></td>
                    </tr>;
                    return <tr key={report.fileName + index}>
                      <td className="eqa-wrap table-emphasis">{report.fileName}</td>
                      <td>{report.instrumentGroup || '—'}</td>
                      <td>{report.round.programCode || report.round.program || '—'} · {report.round.round || '—'}</td>
                      <td><input className="eqa-import-field" type="number" min={2000} max={2100} aria-label={`Năm của đợt cho ${report.fileName}`}
                        value={year} onChange={e => editFile(index, { year: e.target.value })} /></td>
                      <td>{report.samplePerFile
                        ? <input className="eqa-import-field" maxLength={20} placeholder="vd. 09-01" aria-label={`Mã mẫu cho ${report.fileName}`} aria-invalid={!sample.trim() || undefined}
                          value={sample} onChange={e => editFile(index, { sample: e.target.value })} />
                        : '—'}</td>
                      <td className="num">{report.rows.length}</td>
                      <td>
                        <select aria-label={`Máy của PXN cho ${report.fileName}`} value={instrumentId} onChange={e => editFile(index, { instrumentId: e.target.value })}>
                          <option value="">— Chọn máy —</option>
                          {activeInstruments.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
                        </select>
                      </td>
                      <td><span className="eqa-file-state">{fileErrors[index].length ? <span className="tag rej">Có lỗi</span> : <span className="tag ok">Đọc được</span>}{remove}</span></td>
                    </tr>;
                  })}
                </tbody>
              </table>
            </div>
            {!sampleValid && <div className="alert warn">Báo cáo VEQAS không ghi mã mẫu trong nội dung; app đọc mã mẫu từ tên tệp gốc của trung tâm (dạng 09-01). Ghi mã mẫu cho tệp còn trống để hai mẫu của cùng máy không ghi đè nhau.</div>}
            {duplicateInstrument && <div className="alert warn">Hai tệp của cùng một đợt đang chọn cùng một máy cho cùng một mẫu. Mỗi báo cáo PDF là kết quả của một máy, một mẫu.</div>}
            {readErrors.length > 0 && <div className="alert rej eqa-pre" role="alert">{readErrors.join('\n')}</div>}
          </>
        )}
      </div>
    </Modal>
  );
}

