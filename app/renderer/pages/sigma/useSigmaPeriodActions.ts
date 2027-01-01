import { useLayoutEffect, useRef, useState } from 'react';
import type { SigmaLevelResult, SigmaPeriodView } from '../../../shared/qc-api';
import { levelAt } from '../../lib/sigma-workflow';
import { useSigmaStore } from '../../store/sigma-store';
import { createSigmaEditQueue, periodAfterEdit, type SigmaEditResult } from './sigma-edit-queue';

type Action<T> = (value: T) => void | Promise<void>;
export type PeriodLevel = { period: SigmaPeriodView; level: SigmaLevelResult };

/** Rời ô CV/Bias bắt đầu lưu trước khi sự kiện bấm nút bên cạnh chạy.
 * Giữ phạm vi xét nghiệm và kỳ của lần bấm trong suốt thời gian chờ. */
export function useSigmaPeriodActions(testId: string, selected: SigmaPeriodView | undefined) {
  const [queue] = useState(createSigmaEditQueue);
  const pending = useRef<{ snapshot: SigmaPeriodView; save: Promise<SigmaEditResult> } | null>(null);
  const current = useRef({ testId, selected });
  useLayoutEffect(() => {
    current.current = { testId, selected };
    return () => { current.current = { testId: '', selected: undefined }; };
  }, [testId, selected]);

  const beginEdit: typeof queue = snapshot => {
    const enqueue = queue(snapshot);
    return async commit => {
      const save = enqueue(commit);
      pending.current = { snapshot, save };
      try { return await save; }
      finally { if (pending.current?.save === save) pending.current = null; }
    };
  };

  function isDisplayed(period: SigmaPeriodView) {
    const view = current.current;
    return view.testId === period.testId && view.selected?.id === period.id && view.selected.revision === period.revision;
  }

  async function afterAllEdits(next: (periods: SigmaPeriodView[], saved?: SigmaPeriodView) => void | Promise<void>) {
    const edit = pending.current;
    const sameTest = edit?.snapshot.testId === testId;
    const result = sameTest ? await edit.save.catch(() => false) : true;
    const view = useSigmaStore.getState();
    if (current.current.testId !== testId || view.testId !== testId || !view.ready || view.error) return;
    const saved = sameTest ? periodAfterEdit(edit.snapshot, result, view.periods) : undefined;
    if (sameTest && !saved) return;
    // Báo cáo tổng hợp vẫn dùng đủ các kỳ khi bộ lọc không khớp dòng nào.
    await next(view.periods, saved);
  }

  function afterEdit(next: Action<SigmaPeriodView>) {
    return afterAllEdits((periods, saved) => {
      if (!selected || current.current.selected?.id !== selected.id) return;
      const period = saved?.id === selected.id ? saved : periodAfterEdit(selected, true, periods);
      if (period) return next(period);
    });
  }

  function afterLevelEdit(number: number, next: Action<PeriodLevel>) {
    return afterEdit(period => {
      const level = levelAt(period, number);
      if (level) return next({ period, level });
    });
  }

  return { beginEdit, afterEdit, afterAllEdits, afterLevelEdit, isDisplayed };
}
