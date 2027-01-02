// Phạm vi đọc ngoại kiểm đi cùng URL để mở xét nghiệm, xem kỳ rồi quay lại
// vẫn giữ năm, chương trình và máy. Chỉ lọc dữ liệu; kết luận do main tính.
import { useSearchParams } from 'react-router-dom';
import { useMemo, type ReactNode } from 'react';
import { useEqaStore } from '../../store/eqa-store';
import { usePageDay } from '../../lib/useBusinessDay';
import { eqaNormalize } from '../../../main/domain/eqa/evaluation';
import type { EqaReportScope, EqaRoundRow } from '../../../shared/qc-api';

export interface EqaNavigationContext {
  year?: number; programId?: string; instrumentId?: string; resultId?: string; roundId?: string;
}
export interface EqaSelection { testId: string; roundId: string; resultId?: string; sample?: string }

/** Báo cáo hiện tại, phiếu đã ký và khắc phục đều bỏ trường đợt/máy khi chọn tất cả. */
export function useEqaReportScope({ programId, year }: EqaReportScope, roundId: string, instrumentId: string) {
  const query = useMemo<EqaReportScope>(() => ({
    programId, year, ...(roundId ? { roundId } : {}), ...(instrumentId ? { instrumentId } : {}),
  }), [programId, year, roundId, instrumentId]);
  return { query, scopeKey: JSON.stringify([programId, year, roundId, instrumentId]) };
}

const roundFilters = ['roundMachine', 'roundFilter', 'roundOpen', 'reportRound', 'reportMachine', 'fixRound', 'fixMachine'];

/** Chỉ mang phạm vi đọc sang màn khác, không mang trạng thái hộp thoại. */
export function eqaContextParams(params: URLSearchParams, context: EqaNavigationContext = {}): URLSearchParams {
  const next = new URLSearchParams();
  // reportRound rỗng là xem xét cả năm, khác với khi chưa chọn đợt.
  for (const key of ['year', 'program', 'machine', 'roundCancelled', ...roundFilters]) if (params.has(key)) next.set(key, params.get(key)!);
  if (context.year !== undefined) next.set('year', String(context.year));
  if (context.programId) next.set('program', context.programId);
  if (context.instrumentId !== undefined) {
    if (context.instrumentId) next.set('machine', context.instrumentId); else next.delete('machine');
  }
  if (context.resultId) next.set('point', context.resultId);
  if (context.roundId) next.set('round', context.roundId);
  return next;
}

/** Chỉ thêm mã vào nhãn chọn khi trùng tên. Mã đặt trước để vẫn đọc được
 * trong ô hẹp. Tên chương trình gốc dùng cho báo cáo được giữ nguyên. */
export function useEqaProgramLabels() {
  const programs = useEqaStore((s) => s.programs);
  const rounds = useEqaStore((s) => s.rounds);
  return useMemo(() => {
    const counts = new Map<string, number>();
    for (const p of programs) {
      const key = eqaNormalize(p.name);
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    const labels = new Map<string, string>();
    const byProgram = new Map(rounds.map(r => [r.program_id, r]));
    for (const p of programs) {
      if (counts.get(eqaNormalize(p.name)) === 1) continue;
      const round = byProgram.get(p.id);
      const code = [round?.program_code, round?.unit_code].filter(Boolean).join(' · ') || p.provider;
      if (code) labels.set(p.id, `${code} — ${p.name}`);
    }
    return labels;
  }, [programs, rounds]);
}

export function activeProgramRounds(rounds: readonly EqaRoundRow[], programId: string, year: number) {
  return rounds.filter(r => r.status === 'open' && r.program_id === programId && r.year === year)
    .sort((a, b) => a.round_no - b.round_no || a.report_date.localeCompare(b.report_date));
}

export function useEqaScope(preferredInstrumentId?: string) {
  const rounds = useEqaStore((s) => s.rounds);
  const programLabels = useEqaProgramLabels();
  const [params, setParams] = useSearchParams();
  const years = useMemo(() => [...new Set(rounds.map(r => r.year))].sort((a, b) => b - a), [rounds]);
  const today = usePageDay();
  const requestedYear = Number(params.get('year'));
  const year = years.includes(requestedYear) ? requestedYear : years[0] ?? Number(today.slice(0, 4));
  const yearRounds = useMemo(() => rounds.filter(r => r.year === year), [rounds, year]);
  const { programs, newest } = useMemo(() => {
    // URL trống thì mở chương trình có kỳ đang dùng mới nhất của năm (ngày báo
    // cáo, rồi số đợt), không theo chữ cái: tránh rơi vào chương trình ít dữ
    // liệu hay chỉ còn kỳ đã huỷ. Danh sách chọn vẫn xếp theo tên.
    const latestOf = new Map<string, string>();
    for (const r of yearRounds) {
      if (r.status !== 'open') continue;
      const key = `${r.report_date || ''}|${String(r.round_no).padStart(6, '0')}`;
      if (key > (latestOf.get(r.program_id) ?? '')) latestOf.set(r.program_id, key);
    }
    const programs = [...new Map(yearRounds.map((r) => [r.program_id, { id: r.program_id, name: programLabels.get(r.program_id) ?? r.program_name }])).values()]
      .sort((a, b) => a.name.localeCompare(b.name, 'vi'));
    const newest = [...programs].sort((a, b) => (latestOf.get(b.id) ?? '').localeCompare(latestOf.get(a.id) ?? ''))[0];
    return { programs, newest };
  }, [yearRounds, programLabels]);
  const programId = programs.some((p) => p.id === params.get('program')) ? params.get('program')! : newest?.id ?? '';
  const scopedRounds = useMemo(() => activeProgramRounds(yearRounds, programId, year), [yearRounds, programId, year]);
  const { programRounds, machines, defaultMachine } = useMemo(() => {
    // Máy đã khai nhưng chưa có báo cáo vẫn chọn được để người dùng thấy thiếu.
    // Giữ cả máy chỉ còn đợt đã huỷ để vẫn tra cứu được theo máy đó.
    const programRounds = yearRounds.filter(r => r.program_id === programId);
    const machines = [...new Map(programRounds.flatMap((r) => [...r.by_instrument, ...r.missing_instruments])
      .map((i) => [i.instrument_id, { id: i.instrument_id, name: i.instrument_name }])).values()]
      .sort((a, b) => a.name.localeCompare(b.name, 'vi'));
    const activeMachineIds = new Set(scopedRounds.flatMap((r) => [...r.by_instrument, ...r.missing_instruments]).map((i) => i.instrument_id));
    const defaultMachine = machines.find((i) => activeMachineIds.has(i.id)) ?? machines[0];
    return { programRounds, machines, defaultMachine };
  }, [yearRounds, programId, scopedRounds]);
  const wantedMachine = preferredInstrumentId || params.get('machine');
  const instrumentId = machines.some((i) => i.id === wantedMachine) ? wantedMachine! : preferredInstrumentId || defaultMachine?.id || '';
  const context: EqaNavigationContext = { year, programId, instrumentId };

  function change(next: Partial<EqaNavigationContext>) {
    const query = eqaContextParams(params, { ...context, ...next });
    if (next.year !== undefined && next.year !== year || next.programId !== undefined && next.programId !== programId) {
      for (const key of roundFilters) query.delete(key);
    }
    if (params.get('test')) query.set('test', params.get('test')!);
    // Đổi phạm vi không giữ ô kết quả của phạm vi trước.
    setParams(query, { replace: true });
  }
  /** Khi mở liên kết cũ, giữ phạm vi suy ra từ xét nghiệm lúc chọn điểm. */
  function select(selection: EqaSelection, override: Partial<EqaNavigationContext> = {}) {
    const query = eqaContextParams(params, { ...context, ...override, ...selection });
    if (selection.sample !== undefined) query.set('sample', selection.sample);
    if (params.get('test')) query.set('test', params.get('test')!);
    else query.set('assay', selection.testId);
    setParams(query, { replace: true });
  }
  function clearSelection() {
    const query = eqaContextParams(params, context);
    if (params.get('test')) query.set('test', params.get('test')!);
    setParams(query, { replace: true });
  }
  return { today, year, years, programs, programLabels, programId, machines, instrumentId, programRounds, rounds: scopedRounds, context, params, change, select, clearSelection };
}

type Scope = ReturnType<typeof useEqaScope>;
type ScopeField = 'year' | 'program';

function YearProgramFields({ scope, prefix, disabled, onChange }: {
  scope: Scope; prefix: string; disabled?: boolean; onChange: (key: ScopeField, value: string) => void;
}) {
  const year = <div className="field">
    <label htmlFor={`${prefix}-year`}>Năm</label>
    <select id={`${prefix}-year`} disabled={disabled} value={scope.year} onChange={(e) => onChange('year', e.target.value)}>
      {(scope.years.length ? scope.years : [scope.year]).map((y) => <option key={y} value={y}>{y}</option>)}
    </select>
  </div>;
  const program = <div className="field eqa-scope-program">
    <label htmlFor={`${prefix}-program`}>Chương trình</label>
    <select id={`${prefix}-program`} disabled={disabled} value={scope.programId} title={scope.programs.find(p => p.id === scope.programId)?.name} onChange={(e) => onChange('program', e.target.value)}>
      {!scope.programs.length && <option value="">Chưa có chương trình</option>}
      {scope.programs.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
    </select>
  </div>;
  return <>{year}{program}</>;
}

export function EqaScopeControls({ scope, action }: { scope: Scope; action?: ReactNode }) {
  return <div className="eqa-scope-controls" role="group" aria-label="Phạm vi ngoại kiểm">
    <YearProgramFields scope={scope} prefix="eqa-scope" onChange={(key, value) => scope.change(key === 'year' ? { year: Number(value) } : { programId: value })} />
    <div className="field eqa-scope-machine"><label htmlFor="eqa-scope-machine">Máy</label><select id="eqa-scope-machine" value={scope.instrumentId} onChange={(e) => scope.change({ instrumentId: e.target.value })}>
      {!scope.machines.length && <option value="">Chưa có máy</option>}
      {scope.machines.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
    </select></div>
    {action && <div className="eqa-scope-action">{action}</div>}
  </div>;
}

/** Báo cáo và Khắc phục dùng chung năm, chương trình nhưng chọn đợt và máy độc lập. */
export function EqaRoundControls({ scope, mode, roundId, instrumentId, disabled, onChange, action }: {
  action?: ReactNode;
  scope: Scope; mode: 'report' | 'fix'; roundId: string; instrumentId: string; disabled?: boolean; onChange: () => void;
}) {
  const [, setParams] = useSearchParams();
  const report = mode === 'report';
  const prefix = `eqa-${mode}`;
  function change(key: ScopeField | 'Round' | 'Machine', value: string) {
    const query = new URLSearchParams(scope.params);
    if (key === 'year' || key === 'program') {
      for (const filter of roundFilters) query.delete(filter);
      query.set(key, value);
    } else query.set(mode + key, value);
    query.delete('case');
    if (query.toString() === scope.params.toString()) return;
    onChange();
    setParams(query, { replace: true });
  }
  return <div className="eqa-scope-controls" role="group" aria-label={report ? 'Phạm vi báo cáo ngoại kiểm' : 'Phạm vi khắc phục ngoại kiểm'}>
    <YearProgramFields scope={scope} prefix={prefix} disabled={disabled} onChange={change} />
    <div className="field eqa-scope-machine"><label htmlFor={`${prefix}-round`}>{report ? 'Đợt báo cáo' : 'Đợt'}</label>
      <select id={`${prefix}-round`} disabled={disabled} value={roundId} onChange={e => change('Round', e.target.value)}>
        <option value="">{report ? 'Xem xét hệ thống cả năm' : 'Tất cả đợt'}</option>
        {roundId && !scope.rounds.some(r => r.id === roundId) && <option value={roundId}>Đợt không còn trong phạm vi</option>}
        {[...scope.rounds].reverse().map(r => <option key={r.id} value={r.id}>{r.round} / {r.year}</option>)}
      </select>
    </div>
    <div className="field eqa-scope-machine"><label htmlFor={`${prefix}-machine`}>Máy xét nghiệm</label>
      <select id={`${prefix}-machine`} disabled={disabled} value={instrumentId} onChange={e => change('Machine', e.target.value)}>
        <option value="">Tất cả máy</option>
        {scope.machines.map(i => <option key={i.id} value={i.id}>{i.name}</option>)}
        {instrumentId && !scope.machines.some(i => i.id === instrumentId) && <option value={instrumentId}>Máy không còn trong phạm vi</option>}
      </select>
    </div>
    {action}
  </div>;
}
