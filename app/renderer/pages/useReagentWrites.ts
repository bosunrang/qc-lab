import { useRef, useState } from 'react';
import type { IpcResult, ReagentComparisonView } from '../../shared/qc-api';
import { createVersionChains } from '../lib/version-chain';

type Save = Promise<IpcResult<ReagentComparisonView>>;
type Draft = {
  rows: ReagentComparisonView['rows'];
  version: string;
  error?: string;
  stale?: boolean;
};

// Mỗi hồ sơ có một hàng đợi riêng. Khi chuyển thẻ, bản nháp và lỗi lưu
// vẫn thuộc đúng hồ sơ, kể cả khi máy trạm chưa nhận được phản hồi.
export function useReagentWrites() {
  const queue = useRef(new Map<string, Save>());
  const [chains] = useState(createVersionChains);
  const [savingIds, setSavingIds] = useState<ReadonlySet<string>>(() => new Set());
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});

  /** `exact`: gửi đúng phiên bản `base`, không nối vào lần ghi mới hơn của mình. */
  function enqueue(id: string, base: string, save: (version: string) => Save, exact = false) {
    const previous = queue.current.get(id);
    let expected = base;
    async function write(): Save {
      try {
        if (previous) {
          const result = await previous;
          if (!result.ok) return result;
        }
        expected = chains.resolve(id, base, exact);
        return await save(expected);
      } catch (error) {
        const message = error instanceof Error ? error.message : 'Không lưu được phép so sánh.';
        return { ok: false, error: { code: 'write-failed', message } };
      }
    }
    const saved = write();
    queue.current.set(id, saved);
    if (!previous) setSavingIds(new Set(queue.current.keys()));
    void saved.then(result => {
      if (queue.current.get(id) === saved) {
        queue.current.delete(id);
        setSavingIds(new Set(queue.current.keys()));
      }
      if (result.ok) {
        chains.saved(id, result.data.edit_version);
        setDrafts(prev => prev[id]?.version === expected
          ? { ...prev, [id]: { ...prev[id], version: result.data.edit_version } } : prev);
      } else if (result.error.code === 'stale' || result.error.code === 'locked') chains.forget(id);
    });
    return saved;
  }

  function discardDraft(id: string, rows?: Draft['rows']) {
    setDrafts(prev => {
      // Không xoá phần đang gõ ở ô kế tiếp khi lần lưu trước vừa hoàn thành.
      if (!prev[id] || (rows && prev[id].rows !== rows)) return prev;
      const next = { ...prev };
      delete next[id];
      return next;
    });
  }

  function setDraft(id: string, draft: Draft) {
    setDrafts(prev => ({ ...prev, [id]: draft }));
  }

  function failDraft(id: string, rows: Draft['rows'], error: { code: string; message: string }) {
    setDrafts(prev => {
      const draft = prev[id];
      if (draft?.rows !== rows) return prev;
      const stale = error.code === 'stale' || error.code === 'locked';
      return { ...prev, [id]: { ...draft, error: error.message, stale } };
    });
  }

  return { drafts, setDraft, failDraft, discardDraft, enqueue, savingIds, pendingSave: (id: string) => queue.current.get(id) };
}
