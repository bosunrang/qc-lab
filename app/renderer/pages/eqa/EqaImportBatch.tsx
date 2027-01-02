import { useEffect, useState, type ReactNode } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useEqaStore } from '../../store/eqa-store';
import { BackButton } from '../../components/BackButton';
import { Modal } from '../../components/Modal';
import type { EqaImportPreview, IpcResult } from '../../../shared/qc-api';
import { roundLabel } from './shared';
import { EqaImportReview } from './EqaImportReview';
import { groupImportMappings, importInput, IMPORT_TITLE, suggestedMappings, type EqaBatchItem, type ImportDraft, type ImportDraftUpdate } from './import-model';

type EqaBatchState = 'checking' | 'ready' | 'append' | 'review' | 'error' | 'done';

/** Nhiều đợt một lần. Main xem trước từng đợt với ánh xạ đã lưu của chương
 * trình; đợt không lỗi chặn, không cần lý do nhập lại thì nhập hàng loạt. Đợt
 * cần ánh xạ hay lý do mở bước xem trước riêng — ánh xạ ghi ở đó được lưu và
 * các đợt sau tự dùng, nên danh sách kiểm lại sau mỗi lần nhập. */
export function EqaImportBatch({ items, drafts, onDraft, onClose, onBack }: {
  items: readonly EqaBatchItem[]; drafts: Readonly<Record<string, ImportDraft>>; onDraft: ImportDraftUpdate; onClose: () => void; onBack: () => void;
}) {
  const { preview: runPreview, importRound } = useEqaStore(useShallow((s) => ({ preview: s.preview, importRound: s.importRound })));
  const [previews, setPreviews] = useState<Record<string, IpcResult<EqaImportPreview> | { ok: false; error: { message: string } }>>({});
  const [done, setDone] = useState<Record<string, string>>({});
  const [failed, setFailed] = useState<Record<string, string>>({});
  const [reviewing, setReviewing] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState('');

  // Kiểm lại các đợt còn lại sau khi ghi cả lô hoặc quay về từ bước ánh xạ.
  useEffect(() => {
    if (busy || reviewing) return;
    let alive = true;
    setPreviews({});
    void Promise.all(items.filter((item) => !done[item.key]).map(async (item) => {
      const result = await runPreview(importInput(item)).catch((e: unknown) => ({ ok: false as const, error: { message: e instanceof Error ? e.message : 'Không xem trước được.' } }));
      if (alive) setPreviews((m) => ({ ...m, [item.key]: result }));
    }));
    return () => { alive = false; };
  }, [items, runPreview, busy, reviewing, done]);

  const stateOf = (item: EqaBatchItem): EqaBatchState => {
    if (done[item.key]) return 'done';
    if (failed[item.key]) return 'error';
    const result = previews[item.key];
    if (!result) return 'checking';
    if (!result.ok || item.source.errors.length) return 'error';
    const p = result.data;
    if (p.blocking > 0 || p.existing?.needs_reason || p.complete_provider || p.waiting_last_year) return 'review';
    return p.existing ? 'append' : 'ready';
  };
  const readyItems = items.filter((item) => ['ready', 'append'].includes(stateOf(item)));
  const pending = items.filter((item) => stateOf(item) !== 'done').length;
  // Đã ghi ít nhất một đợt thì không cho quay lại chọn máy: danh sách dựng lại
  // sẽ quên đợt vừa ghi, hiện "Cần xem trước" và dễ dẫn tới nhập lại trùng phiên bản.
  const anyImported = Object.keys(done).length > 0;

  async function importReady() {
    setBusy(true);
    for (const [n, item] of readyItems.entries()) {
      setProgress(`Đang ghi đợt ${n + 1}/${readyItems.length}…`);
      const result = previews[item.key];
      if (!result?.ok) continue;
      try {
        const saved = await importRound({ ...importInput(item), expectedVersion: result.data.existing?.row_version,
          expectedMappingFingerprint: result.data.mapping_fingerprint });
        if (saved.ok) setDone((m) => ({ ...m, [item.key]: saved.data.round.id }));
        else setFailed((m) => ({ ...m, [item.key]: saved.error.message }));
      } catch (e) {
        setFailed((m) => ({ ...m, [item.key]: e instanceof Error ? e.message : 'Không ghi được đợt.' }));
      }
    }
    setProgress(''); setBusy(false);
  }

  const current = items.find((item) => item.key === reviewing);
  if (current) {
    return <EqaImportReview item={current} draft={drafts[current.key]} onDraft={onDraft} backLabel="Quay lại danh sách đợt" onClose={onClose}
      onBack={() => setReviewing(null)}
      onImported={(roundId) => { setDone((m) => ({ ...m, [current.key]: roundId })); setReviewing(null); }} />;
  }

  const label: Record<EqaBatchState, ReactNode> = {
    checking: <span className="tag none">Đang kiểm…</span>, ready: <span className="tag ok">Sẵn sàng</span>,
    append: <span className="tag ok">Bổ sung</span>, review: <span className="tag warn">Cần xem trước</span>,
    error: <span className="tag rej">Có lỗi</span>, done: <span className="tag ok">Đã nhập</span>,
  };
  const reasonOf = (item: EqaBatchItem): string => {
    if (failed[item.key]) return failed[item.key];
    const result = previews[item.key];
    if (item.source.errors.length) return item.source.errors.join(' ');
    if (!result) return '';
    if (!result.ok) return result.error.message;
    const p = result.data;
    if (p.round_errors.length) return p.round_errors.join(' ');
    if (p.waiting_last_year) return `Lịch ${p.waiting_last_year} đang chờ báo cáo. Kiểm tra lại năm của tệp.`;
    if (p.complete_provider) return `Đối chiếu đơn vị tổ chức “${p.round.provider}” trước khi bổ sung vào chương trình đã có.`;
    if (p.existing?.unchanged) return 'Trùng khớp kết quả đang lưu; không tạo phiên bản mới.';
    if (p.existing?.needs_reason) return [
      ...p.existing.renamed.map(({ instrument, from, to, from_instrument }) => from_instrument
        ? `Chuyển mẫu ${to} từ ${from_instrument} sang ${instrument}` : `Đổi mã mẫu ${from} thành ${to} trên ${instrument}`),
      p.existing.replaces.length > 0 && `Đợt đã có kết quả của ${p.existing.replaces.join(', ')}`,
      p.existing.status === 'cancelled' && 'Đợt đã huỷ', 'cần lý do nhập lại.',
    ].filter(Boolean).join('; ');
    if (p.blocking > 0) {
      const { pairs, mapped, unpaired } = groupImportMappings(p);
      const suggested = Object.keys(suggestedMappings(p.pairs)).length, missing = pairs.length - mapped - suggested;
      const errors = p.round_errors.length + unpaired.length + pairs.filter((item) => item.hasError && !item.pair.mappingIssue).length;
      return [missing && `Cần chọn hoặc sửa xét nghiệm cho ${missing}/${pairs.length} cặp mã và máy`, suggested && `Cần xác nhận ${suggested} cặp đã có gợi ý`, errors && 'Cần kiểm tra dữ liệu'].filter(Boolean).join(' · ');
    }
    return `${p.counts.ok} chấp nhận · ${p.counts.warn} cảnh báo · ${p.counts.rej} không chấp nhận`;
  };

  return (
    <Modal title={IMPORT_TITLE} size="xl" busy={busy} onClose={onClose}
      footer={<>
        <BackButton label="Quay lại chọn máy" disabled={busy || anyImported} onBack={onBack}
          title={anyImported ? 'Đã ghi đợt trong danh sách này; đóng hộp thoại để chọn tệp mới.' : undefined} />
        {pending === 0
          ? <button type="button" className="btn teal" onClick={onClose}>Xong</button>
          : <button type="button" className="btn teal" disabled={busy || !readyItems.length} onClick={() => void importReady()}>
            {busy ? progress : `Nhập ${readyItems.length} đợt sẵn sàng`}</button>}
      </>}>
      <div className="eqa-import-review">
        <p className="eqa-note" role="status">Đã nhập {items.length - pending}/{items.length} đợt.{pending > 0 && ' Các đợt cùng chương trình sẽ dùng lại ánh xạ đã lưu cho từng máy.'}</p>
        <div className="eqa-table-wrap">
          <table className="eqa-table">
            <thead><tr><th>Đợt</th><th>Tệp</th><th>Trạng thái</th><th>Chi tiết</th><th aria-label="Thao tác" /></tr></thead>
            <tbody>
              {items.map((item) => {
                const state = stateOf(item);
                const result = previews[item.key];
                const checkZ = state !== 'done' && result?.ok && result.data.rows.some((row) => row.providerCheck === 'mismatch');
                return <tr key={item.key} className={state === 'error' ? 'is-rej' : state === 'review' ? 'is-warn' : undefined}>
                  <td><b className="eqa-strong">{roundLabel(item.source.round)}</b><span className="eqa-sub">{item.source.round.program}</span></td>
                  <td className="eqa-wrap">{item.sourceName}</td>
                  <td>{label[state]}</td>
                  <td className="eqa-wrap">{reasonOf(item)}
                    {checkZ && <div className="eqa-import-warning">Cần đối chiếu z với PDF</div>}
                  </td>
                  <td>{state !== 'done' && state !== 'checking' && <button type="button" className="btn ghost sm" disabled={busy} onClick={() => setReviewing(item.key)}>Xem trước</button>}</td>
                </tr>;
              })}
            </tbody>
          </table>
        </div>
      </div>
    </Modal>
  );
}
