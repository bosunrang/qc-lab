import { qcZText } from '../../lib/westgard-view';
// Phần dùng chung của trang Khắc phục sự cố: khung panel từng bước, ô chọn
// người, bảng snapshot lần chạy và hook nạp/ghi một hồ sơ.
import { showToast } from '../../state/toast-store';
import { createContext, useCallback, useContext, useEffect, useId, useMemo, useRef, type ReactNode } from 'react';
import { useStore } from 'zustand';
import { useShallow } from 'zustand/react/shallow';
import { useNceStore } from '../../store/nce-store';
import { usePageDay } from '../../lib/useBusinessDay';
import { useStoreInvalidation } from '../../lib/useStoreInvalidation';
import { vnDate } from '../../lib/format';
import { formatAuditDateTimeVN } from '../../../main/domain/audit-format';
import type { EqaNceEvidence, NceRecordRow, NceRunRow, NceUserOption } from '../../../shared/qc-api';
import { createDossierSession, type DossierWrite, type DossierWriteOptions } from './dossier-session';
import { sendClientError } from '../../lib/unhandled-errors';
export type { DossierWrite, DossierWriteOptions } from './dossier-session';

export const dateText = (iso: string) => vnDate(iso, '—');
export const timeText = (iso: string) => (iso ? formatAuditDateTimeVN(iso) : '—');

/** Hiển thị đúng đợt đã chụp khi lập hồ sơ, kể cả khi báo cáo nguồn đã thay đổi. */
export function eqaReportOf(record: NceRecordRow) {
  if (record.source !== 'eqa') return null;
  try {
    const saved = JSON.parse(record.eqa_snapshot_json) as Partial<EqaNceEvidence> | null;
    const round = saved?.round;
    if (typeof round?.round !== 'string' || !round.round.trim() || !Number.isInteger(round.year)) return null;
    return {
      instrument: typeof saved?.result?.instrument_name === 'string' ? saved.result.instrument_name : '',
      round: `${round.round} / ${round.year}`,
      program: typeof round.program_name === 'string' ? round.program_name : '',
    };
  } catch { return null; }
}

export function holdText(value: 0 | 1 | null, iqc = false): string {
  return value === 1 ? 'Có — đã dừng/giữ kết quả liên quan' : value === 0 ? (iqc ? 'Chưa dừng/giữ kết quả' : 'Không cần dừng/giữ kết quả') : 'Chưa xác định';
}

/** Một phần của hồ sơ; số bước chỉ xuất hiện ở thanh điều hướng quy trình. */
export interface SectionDisclosure { expanded: boolean; summary: string; onToggle: () => void; onInteract: () => void }

export function Section({ group, title, actions, children, disclosure, headingLevel = 2, hideHeader }: { group?: string; title: string; actions?: ReactNode; children: ReactNode; disclosure?: SectionDisclosure; headingLevel?: 2 | 3; hideHeader?: boolean }) {
  const bodyId = useId();
  const Heading = headingLevel === 3 ? 'h3' : 'h2';
  return (
    <section className={`panel${disclosure ? ' nce-capa-group' : ''}`} data-nce-group={group} aria-label={title} onFocusCapture={() => { if (disclosure?.expanded) disclosure.onInteract(); }}>
      {(!hideHeader || disclosure) && <div className="panel-head">
        <Heading>{disclosure ? <button type="button" className="nce-capa-toggle" aria-expanded={disclosure.expanded} aria-controls={bodyId} onClick={disclosure.onToggle}>
          <span>
            <span>{group === 'cause' ? 'Điều tra nguyên nhân' : group === 'actions' ? 'Hành động khắc phục' : title}</span>
            <small>{disclosure.summary}</small>
          </span>
          <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m4 6 4 4 4-4" /></svg>
        </button> : title}</Heading>
        {actions && (!disclosure || disclosure.expanded) ? <div className="nce-section-actions">{actions}</div> : null}
      </div>}
      <div className="nce-section-body" id={bodyId} hidden={disclosure ? !disclosure.expanded : undefined}>{children}</div>
    </section>
  );
}

/** Cặp nhãn – giá trị ở chế độ xem. */
export function Facts({ items }: { items: [string, ReactNode][] }) {
  return (
    <dl className="nce-facts">
      {items.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value === '' || value == null ? <span className="hint-inline">Chưa ghi nhận.</span> : value}</dd></div>)}
    </dl>
  );
}

export const InlineFieldErrorContext = createContext<{ field: string; id: string; message: string } | null>(null);

export function Field({ label, htmlFor, children, wide = false, required }: { required?: boolean; label: string; htmlFor?: string; children: ReactNode; wide?: boolean }) {
  const error = useContext(InlineFieldErrorContext);
  return <div className={`field${wide ? ' nce-field-wide' : ''}`}><label htmlFor={htmlFor}>{label}{required && <span className="req" aria-hidden="true"> *</span>}</label>{children}{error && error.field === htmlFor && <p className="field-error" id={error.id} role="alert">{error.message}</p>}</div>;
}

/** Chọn các xét nghiệm bị ảnh hưởng trên cùng một máy. */
export function AffectedTests({ tests, selected, onChange, children }: { tests: readonly { id: string; name: string }[]; selected: readonly string[]; onChange: (ids: string[]) => void; children?: ReactNode }) {
  return <div className="nce-dispersion-source" role="group" aria-label="Xét nghiệm bị ảnh hưởng">
    <strong>Xét nghiệm bị ảnh hưởng · {selected.length}</strong>
    <div className="nce-form-grid">
      {tests.map(test => <label key={test.id} className="nce-check"><input type="checkbox" checked={selected.includes(test.id)}
        onChange={event => onChange(event.target.checked ? [...selected, test.id] : selected.filter(id => id !== test.id))} />{test.name}</label>)}
    </div>
    {children}
  </div>;
}

export function UserSelect({ id, value, users, onChange, disabled, required }: { required?: boolean; id: string; value: string; users: readonly NceUserOption[]; onChange: (value: string) => void; disabled?: boolean }) {
  const indirect = users.find(u => u.id === value)?.can_access_actions === false;
  return (
    <><select id={id} value={value} aria-required={required} aria-describedby={indirect ? id + '-warning' : undefined} disabled={disabled} onChange={(e) => onChange(e.target.value)}>
      <option value="">— Chọn tài khoản —</option>
      {users.map((u) => <option key={u.id} value={u.id}>{u.name} (@{u.username}){u.can_access_actions === false ? ' · không mở được thẻ' : ''}</option>)}
    </select>
    {indirect && <p className="nce-field-assist is-warning" id={id + '-warning'} role="status">Tài khoản này không mở được thẻ Khắc phục sự cố. Chọn người khác hoặc bố trí người ghi thay theo SOP.</p>}</>
  );
}

/** Ô chấm 1–5 cho mức độ nghiêm trọng / khả năng xảy ra. */
export function ScaleSelect({ id, value, onChange, required }: { required?: boolean; id: string; value: number; onChange: (value: number) => void }) {
  return (
    <select id={id} aria-required={required} value={String(value || 0)} onChange={(e) => onChange(Number(e.target.value))}>
      <option value="0">— Chưa chấm —</option>
      {[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n}</option>)}
    </select>
  );
}

export function OptionSelect({ id, value, options, onChange, placeholder, required }: { required?: boolean; id: string; value: string; options: Readonly<Record<string, string>>; onChange: (value: string) => void; placeholder?: string }) {
  return (
    <select id={id} value={value} aria-required={required} onChange={(e) => onChange(e.target.value)}>
      {placeholder != null && <option value="">{placeholder}</option>}
      {Object.entries(options).filter(([key]) => key !== '').map(([key, label]) => <option key={key} value={key}>{label}</option>)}
    </select>
  );
}

const VERDICT: Record<string, { label: string; tone: string }> = {
  ok: { label: 'Đạt', tone: 'ok' }, warn: { label: 'Cảnh báo', tone: 'warn' }, rej: { label: 'Loại', tone: 'rej' }, none: { label: 'Chưa đánh giá', tone: 'none' },
};

export interface SnapshotPoint { pointId?: string; level: number; lot: string; val: number; z: number | null; verdict: string; rejectRules?: readonly string[]; rules: readonly string[]; voided: boolean }

/** Bảng các mức của một lần chạy (snapshot do main chụp, hoặc kết quả đánh giá thử). */
export function SnapshotTable({ points }: { points: readonly SnapshotPoint[] }) {
  if (!points.length) return <p className="hint-inline">Không có điểm QC nào trong lần chạy này.</p>;
  return (
    <table className="nce-table nce-snapshot-table">
      <thead><tr><th scope="col">Mức</th><th scope="col">Lô</th><th scope="col">Giá trị</th><th scope="col">z</th><th scope="col">Kết luận</th><th scope="col">Luật</th></tr></thead>
      <tbody>{points.map((p, index) => {
        const verdict = p.voided ? { label: 'Đã huỷ', tone: 'none' } : VERDICT[p.verdict] ?? VERDICT.none;
        return (
          <tr key={p.pointId || `${p.level}-${p.lot}-${index}`}>
            <td>M{p.level}</td><td>{p.lot || '—'}</td><td className="table-emphasis">{p.val}</td><td className="table-emphasis">{qcZText(p.z)}</td>
            <td><span className={`tag ${verdict.tone}`}>{verdict.label}</span></td><td>{p.rules.length ? p.rules.join(', ') : '—'}</td>
          </tr>
        );
      })}</tbody>
    </table>
  );
}

export function runPoints(run: NceRunRow): SnapshotPoint[] {
  try {
    const points = (JSON.parse(run.snapshot_json || '{}') as { points?: SnapshotPoint[] }).points;
    return Array.isArray(points) ? points.map((p) => ({ ...p, rules: p.rules ?? [] })) : [];
  } catch { return []; }
}

export const RUN_ROLE_LABEL: Record<NceRunRow['role'], string> = { trigger: 'Lần chạy khởi đầu', repeat_reject: 'Bị loại thêm', rerun: 'Lần chạy lại để xác minh' };

/** Nạp một hồ sơ và gửi lệnh ghi kèm `row_version` đang xem. Ghi thành công
 * thì dùng ngay hồ sơ main trả về; lệch phiên bản (`stale`) thì báo và cho
 * tải lại thay vì ghi đè thay đổi của người khác. */
export function useDossier(id: string) {
  const today = usePageDay();
  const get = useNceStore((s) => s.get);
  const session = useMemo(() => createDossierSession(id, get, { reportError: sendClientError }), [id, get]);
  const current = useStore(session, useShallow((s) => ({ dossier: s.dossier, error: s.error, busy: s.busy, loading: s.loading, clearError: s.clearError })));
  useEffect(() => {
    session.getState().activate();
    return () => session.getState().dispose();
  }, [session]);
  const previousDay = useRef(today);
  useEffect(() => {
    if (previousDay.current !== today) session.getState().invalidate();
    previousDay.current = today;
  }, [session, today]);
  useStoreInvalidation(['instrument_events', 'nce_records', 'nce_cuts', 'qc_points', 'qc_lots', 'lot_groups', 'lot_transitions', 'test_levels', 'instruments', 'tests', 'qc_panels', 'qc_panel_tests', 'period_locks', 'app_meta', 'eqa_results', 'eqa_rounds', 'eqa_schedule', 'eqa_programs', 'eqa_test_map', 'eqa_decisions'], undefined, () => session.getState().invalidate());
  const reload = useCallback(() => session.getState().reload(true), [session]);
  // Khoá ghi khi chưa rõ kết quả, nhưng chỉ khoá đóng hộp thoại lúc thực sự
  // đang chờ lệnh. Sau lỗi kết nối, người dùng còn đường ra để đối chiếu.
  const run = useCallback<(write: DossierWrite, options?: DossierWriteOptions) => Promise<boolean>>(async (write, options) => {
    const ok = await session.getState().run(write, options);
    if (ok) showToast('Đã lưu hồ sơ NCE.');
    return ok;
  }, [session]);
  return { ...current, run, versionFor: session.getState().versionFor, pending: current.busy, busy: current.busy || current.error?.kind === 'uncertain', reload };
}
