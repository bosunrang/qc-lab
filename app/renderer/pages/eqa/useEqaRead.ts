// Mỗi lần đổi phạm vi chỉ nhận phản hồi của yêu cầu còn hiệu lực.
import { useCallback, useEffect, useMemo, useState } from 'react';
import { useStoreInvalidation } from '../../lib/useStoreInvalidation';
import { useEqaStore } from '../../store/eqa-store';

// Phiếu đợt và căn cứ chưa lập hồ sơ đều đối chiếu các lần chạy nội kiểm đang vận hành.
export const EQA_IQC_TABLES = [
  'qc_points', 'test_levels', 'qc_lots', 'lot_groups', 'lot_transitions',
  'qc_panels', 'qc_panel_tests', 'nce_cuts', 'app_meta',
];

export function useEqaRead<T>(key: string, read: () => Promise<T>, enabled = true) {
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => setAttempt(n => n + 1), []);
  const [state, setState] = useState<{ key: string; data?: T; error?: string }>({ key: '' });
  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    read().then((data) => { if (alive) setState({ key, data }); })
      // Tải lại nền bị lỗi thì giữ số liệu lần trước của cùng phạm vi, nơi dùng tự quyết định có hiện không.
      .catch((e) => { if (alive) setState(last => ({ key, data: last.key === key ? last.data : undefined, error: e instanceof Error && e.message ? e.message : 'Không tải được dữ liệu.' })); });
    return () => { alive = false; };
  }, [key, read, attempt, enabled]);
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
