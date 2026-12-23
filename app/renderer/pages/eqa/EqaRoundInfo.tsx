import { useMemo, useState } from 'react';
import type { EqaRoundView } from '../../../shared/qc-api';
import { createEqaSourceLookup, eqaSourceSummary } from '../../../main/domain/eqa/report-source';
import { vnDate } from '../../lib/format';
import { Facts } from './shared';

const DECISION_LABEL: Readonly<Record<string, string>> = {
  import: 'Nhập đợt', append: 'Bổ sung máy vào đợt', reimport: 'Nhập lại (phiên bản mới)', cancel: 'Huỷ đợt',
  preliminary_review: 'Xem xét sơ khởi', analysis_review: 'Xem xét phân tích', system_review: 'Xem xét hệ thống',
};
const SOURCE_LABEL: Readonly<Record<string, string>> = { pdf: 'Báo cáo PDF của trung tâm ngoại kiểm' };

interface DecisionPayload {
  scope?: { roundId?: string; instrumentId?: string; year?: number };
  draft?: { conclusion?: unknown };
  reason?: unknown;
  replaces?: unknown;
  rows?: unknown;
  version?: unknown;
}

// Hồ sơ cũ có thể không lưu đủ phạm vi và nội dung ký.
function readDecision(json: string): DecisionPayload {
  try {
    const data = JSON.parse(json);
    return data && typeof data === 'object' ? data : {};
  } catch { return {}; }
}

/** Phạm vi của một lần ký xem xét: xem xét hệ thống và bản ký riêng một máy
 * cũng lưu dưới đợt đầu của phạm vi, nên lịch sử phải ghi rõ phạm vi đã ký. */
function reviewScope(type: string, payload: DecisionPayload, view: EqaRoundView): string {
  if (!type.endsWith('_review')) return '';
  const scope = payload.scope ?? {};
  const machine = scope.instrumentId ? view.instruments.find((i) => i.instrument_id === scope.instrumentId)?.instrument_name ?? 'một máy' : 'tất cả máy';
  return scope.roundId ? machine : `cả năm ${scope.year ?? view.round.year} · ${machine}`;
}

function decisionDetail(type: string, p: DecisionPayload): string {
  if (type === 'cancel') return String(p.reason ?? '');
  if (type.endsWith('_review')) return String(p.draft?.conclusion ?? '');
  const replaced = Array.isArray(p.replaces) && p.replaces.length ? ` · thay kết quả ${p.replaces.join(', ')}` : '';
  const head = `${String(p.rows ?? 0)} kết quả nhập, phiên bản ${String(p.version ?? 1)}${replaced}`;
  return p.reason ? `${head} · ${String(p.reason)}` : head;
}

export function EqaRoundInfo({ view, machine, samples }: { view: EqaRoundView; machine: EqaRoundView['instruments'][number]; samples: string[] }) {
  const { round, decisions } = view;
  const lookup = useMemo(() => createEqaSourceLookup(view), [view]);
  const source = useMemo(() => eqaSourceSummary(view, machine.instrument_id, lookup), [view, machine.instrument_id, lookup]);
  const [opened, setOpened] = useState<'facts' | 'history' | null>(null);
  return (
    <section className="panel eqa-round-info" aria-label="Thông tin đợt">
      <div className="eqa-round-meta">
        <span>Máy <b>{machine.instrument_name}</b></span>
        <span>Mẫu <b>{samples.join(', ') || '—'}</b></span>
        <span>Mã báo cáo <b>{source.report_code || '—'}</b></span>
        <span>Ngày báo cáo <b>{source.multipleDates ? 'Theo từng mẫu' : vnDate(source.report_date, '—')}</b></span>
        <div className="eqa-intro-actions">
          <button type="button" className="btn ghost sm" aria-expanded={opened === 'facts'}
            onClick={() => setOpened(opened === 'facts' ? null : 'facts')}>{opened === 'facts' ? 'Thu gọn thông tin' : 'Thông tin đợt'}</button>
          <button type="button" className="btn ghost sm" aria-expanded={opened === 'history'}
            onClick={() => setOpened(opened === 'history' ? null : 'history')}>{opened === 'history' ? 'Thu gọn lịch sử' : `Lịch sử (${decisions.length})`}</button>
        </div>
      </div>
      {opened === 'facts' && <div className="eqa-section-body">
        <Facts items={[
          ['Đơn vị tổ chức', round.provider], ['Mã chương trình', round.program_code], ['Mã đơn vị', round.unit_code],
          ['Cấp nhóm làm giá trị ấn định', source.assigned_level],
          ['Nguồn', `${SOURCE_LABEL[round.source] ?? round.source}${source.source_name ? ` · ${source.source_name}` : ''}`],
        ]} />
        {samples.length > 1 && <div className="eqa-table-wrap"><table className="eqa-table" aria-label="Nguồn báo cáo từng mẫu">
          <thead><tr><th>Mẫu</th><th>Mã báo cáo</th><th>Ngày báo cáo</th><th>Cấp nhóm</th><th>Tệp nguồn</th></tr></thead>
          <tbody>{samples.map(sample => {
            const item = lookup(machine.instrument_id, sample);
            return <tr key={sample}><td>{sample}</td><td>{item.report_code || '—'}</td><td>{vnDate(item.report_date, '—')}</td><td>{item.assigned_level || '—'}</td><td className="eqa-wrap">{item.source_name || '—'}</td></tr>;
          })}</tbody>
        </table></div>}
      </div>}
      {opened === 'history' && <section className="eqa-section-body" aria-label="Lịch sử đợt">
        {!decisions.length ? <span className="hint-inline">Chưa có lịch sử.</span> : <ol className="eqa-history">
          {decisions.map((d) => {
            const payload = readDecision(d.payload_json);
            const scope = reviewScope(d.type, payload, view);
            return <li key={d.id}>
              <div><b>{DECISION_LABEL[d.type] ?? d.type}{scope && ` · ${scope}`}</b><span className="eqa-sub">{d.actor_name} · {new Date(d.decided_at).toLocaleString('vi-VN')}</span></div>
              <p>{decisionDetail(d.type, payload)}</p>
            </li>;
          })}
        </ol>}
      </section>}
    </section>
  );
}
