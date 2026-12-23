// Mỗi lần đổi phạm vi chỉ nhận phản hồi của yêu cầu còn hiệu lực.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useStoreInvalidation } from '../../lib/useStoreInvalidation';
import { useEqaStore } from '../../store/eqa-store';

export function useEqaRead<T>(key: string, read: () => Promise<T>) {
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => setAttempt(n => n + 1), []);
  const [state, setState] = useState<{ key: string; data?: T; error?: string }>({ key: '' });
  useEffect(() => {
    let alive = true;
    read().then((data) => { if (alive) setState({ key, data }); })
      .catch((e) => { if (alive) setState({ key, error: e instanceof Error && e.message ? e.message : 'Không tải được dữ liệu.' }); });
    return () => { alive = false; };
  }, [key, read, attempt]);
  return { data: state.key === key ? state.data : undefined, error: state.key === key ? state.error : undefined, retry };
}

export function useEqaRound(id: string) {
  const get = useEqaStore(s => s.get);
  const read = useCallback(() => get(id), [get, id]);
  const view = useEqaRead(id, read);
  useStoreInvalidation(['eqa_rounds', 'tests', 'instruments', 'tea_refs'], undefined, view.retry);
  return view;
}

export function useEqaGrid(programId: string, year: number, instrumentId: string, revision: string) {
  const instrumentGrid = useEqaStore(s => s.instrumentGrid);
  const read = useCallback(() => programId && instrumentId
    ? instrumentGrid(programId, year, instrumentId) : Promise.resolve([]), [instrumentGrid, programId, year, instrumentId]);
  return useEqaRead(JSON.stringify([programId, year, instrumentId, revision]), read);
}

export function useEqaRevision() {
  const rounds = useEqaStore(s => s.rounds);
  return useMemo(() => rounds.map(r => `${r.id}:${r.version}:${r.status}:${r.updated_at}`).join(','), [rounds]);
}
