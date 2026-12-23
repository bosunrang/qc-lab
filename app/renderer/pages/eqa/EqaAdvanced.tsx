import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useFocusTrap } from '../../components/useFocusTrap';
import { useStoreInvalidation } from '../../lib/useStoreInvalidation';
import type { EqaSelection } from './useEqaScope';
import { EmptyState } from '../../components/EmptyState';
import { SearchSelect } from '../../components/SearchSelect';
import { useEqaStore } from '../../store/eqa-store';
import { useManageStore } from '../../store/manage-store';
import { useEqaRead, useEqaRevision } from './useEqaRead';
import { EqaBiasDetail } from './EqaBiasDetail';
import { assaySeries, repeatedAlerts, resolveAssay, type AssaySeries } from './advanced-model';

const label = (item: AssaySeries) => [item.name, item.machine, item.unit || 'Thiếu đơn vị'].join(' · ');

const sections = [['bias', 'Diễn biến'], ['machines', 'So sánh máy'], ['event', 'Trước và sau'], ['alerts', 'Cảnh báo lặp lại']] as const;

export function EqaAdvanced({ programId, year, selection, onSelect, onClose }: {
  programId: string; year: number; selection: EqaSelection; onSelect: (selection: EqaSelection) => void; onClose: () => void;
}) {
  const tests = useManageStore(s => s.tests);
  const schedule = useEqaStore(s => s.schedule);
  const revision = useEqaRevision();
  const read = useCallback(() => window.qcApi.getEqaReport({ programId, year }), [programId, year]);
  const view = useEqaRead(JSON.stringify([programId, year, revision]), read);
  useStoreInvalidation(['tests', 'instruments', 'tea_refs'], undefined, view.retry);
  const series = useMemo(() => view.data ? assaySeries(view.data, tests, schedule) : [], [view.data, tests, schedule]);
  const [expanded, setExpanded] = useState(false);
  const [section, setSection] = useState('bias');
  const jumpPosition = useRef<number | null>(null);
  const options = useMemo(() => series.map(item => ({
    value: item.key, label: label(item),
    keywords: [...new Set(item.samples.map(({ row }) => row.code))].join(' '),
  })), [series]);
  const box = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const trap = useFocusTrap(true, onClose, box);

  // Bảng trượt phủ lên trang. Chỉ đổi điểm phân tích khi bấm vào bảng z gốc, giữ nguyên URL và bộ lọc.
  useEffect(() => {
    function dismiss(event: PointerEvent) {
      const target = event.target;
      if (!(target instanceof Element) || !trap.isTop() || box.current?.contains(target)) return;
      if (!target.closest('.eqa-zmap-wrap')) onClose();
    }
    document.addEventListener('pointerdown', dismiss, true);
    return () => document.removeEventListener('pointerdown', dismiss, true);
  }, [onClose, trap]);

  const resolved = resolveAssay(series, selection);
  const selected = resolved?.item;
  const sample = resolved?.sample;
  const alerts = useMemo(() => repeatedAlerts(series), [series]);

  useLayoutEffect(() => {
    jumpPosition.current = null;
    content.current?.scrollTo({ top: 0 });
    setSection('bias');
  }, [selection]);

  function choose(item: AssaySeries, id?: string) {
    const point = item.samples.find(p => p.row.id === id) ?? item.samples.at(-1);
    if (point) onSelect({ testId: item.testId, roundId: point.view.round.id, resultId: point.row.id, sample: point.row.sample });
  }
  function jumpTo(id: string) {
    const node = content.current;
    if (!node) return;
    node.querySelector(`[data-analysis-section="${id}"]`)?.scrollIntoView({ block: 'start' });
    jumpPosition.current = node.scrollTop;
    setSection(id);
  }
  function trackSection() {
    const node = content.current;
    if (!node || node.scrollTop === jumpPosition.current) return;
    jumpPosition.current = null;
    const top = node.getBoundingClientRect().top;
    const current = Array.from(node.querySelectorAll<HTMLElement>('[data-analysis-section]'))
      .filter(el => el.getBoundingClientRect().top <= top + 32).at(-1);
    const end = node.scrollTop > 0 && node.scrollHeight - node.clientHeight - node.scrollTop < 2;
    setSection(end ? 'alerts' : current?.dataset.analysisSection || 'bias');
  }

  const root = document.getElementById('modalRoot');
  if (!root) return null;
  return createPortal(<div className="eqa-analysis-layer">
    <div className="eqa-analysis-drawer" ref={box} role="dialog" aria-modal={expanded} aria-labelledby="eqa-analysis-title"
      data-expanded={expanded} tabIndex={-1}>
      <div className="eqa-analysis-head">
        <div className="eqa-analysis-heading">
          <div><h2 id="eqa-analysis-title">Phân tích chuyên sâu · {year}</h2><span className="eqa-sub">{view.data?.program_name}</span></div>
          <button type="button" className="btn ghost sm eqa-analysis-expand" onClick={() => setExpanded(v => !v)} aria-pressed={expanded}>
            <svg className="btn-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d={expanded ? 'M9 3v6H3m12-6v6h6M3 15h6v6m6 0v-6h6' : 'M3 9V3h6m6 0h6v6M3 15v6h6m6 0h6v-6'} />
            </svg>{expanded ? 'Thu nhỏ' : 'Phóng to'}
          </button>
          <button type="button" className="modal-close" onClick={onClose} title="Đóng (Esc)" aria-label="Đóng">✕</button>
        </div>
        {!!options.length && <SearchSelect id="eqa-assay" ariaLabel="Xét nghiệm và máy" value={selected?.key ?? ''} options={options}
            placeholder="Tìm tên, mã xét nghiệm hoặc máy…" onChange={key => {
              const next = series.find(s => s.key === key);
              if (next) choose(next);
            }} />}
        {selected && <div className="eqa-analysis-links" role="group" aria-label="Đi tới phần phân tích">
            {sections.map(([id, title]) => <button type="button" key={id} aria-current={section === id ? 'location' : undefined}
              onClick={() => jumpTo(id)}>
              {title}{id === 'alerts' && <span className="count">{alerts.length}</span>}
            </button>)}
          </div>}
      </div>
      <div className="eqa-analysis-scroll" ref={content} onScroll={trackSection} tabIndex={0} role="region" aria-label="Nội dung phân tích">
        {view.error ? <EmptyState title="Không tải được dữ liệu" action={<button className="btn ghost" onClick={view.retry}>Thử lại</button>}>{view.error}</EmptyState>
          : !selected || !sample ? <EmptyState title={!view.data ? 'Đang tổng hợp dữ liệu…' : !series.length ? 'Chưa có kết quả trong năm' : 'Không có kết quả cho mẫu đã chọn'}>
            {!!series.length && 'Chọn xét nghiệm và máy ở ô tìm kiếm để xem các mẫu hiện có.'}
          </EmptyState>
          : <div className="eqa-panel-stack">
            <EqaBiasDetail key={selected.key} item={selected} series={series} selected={sample.row.id} onPoint={id => choose(selected, id)} />
            <section className="panel" data-analysis-section="alerts">
              <div className="panel-head table-title"><h2>Cảnh báo lặp lại · Tất cả máy</h2></div>
              <div className="eqa-section-body">
                {!alerts.length ? <p className="eqa-note">Không có xét nghiệm lặp lại cảnh báo hoặc không chấp nhận ở hai đợt khác nhau.</p>
                  : <>
                    <p className="eqa-note">Các xét nghiệm có cảnh báo hoặc kết quả không chấp nhận ở ít nhất hai đợt. Chọn tên xét nghiệm để xem mẫu cần chú ý gần nhất.</p>
                    <div className="eqa-table-wrap"><table className="eqa-table eqa-center-rest" aria-label="Cảnh báo lặp lại">
                      <thead><tr><th>Xét nghiệm và máy</th><th>Đợt cần chú ý / tổng</th><th>Đợt cảnh báo</th><th>Đợt không chấp nhận</th><th>Gần nhất</th></tr></thead>
                      <tbody>{alerts.map(a => <tr key={a.item.key} className={a.item.key === selected.key ? 'is-selected' : undefined}>
                        <td><button type="button" className="btn ghost sm"
                          onClick={() => { choose(a.item, a.latest?.row.id); box.current?.querySelector<HTMLInputElement>('#eqa-assay')?.focus(); }}>
                          {label(a.item)}</button></td><td>{a.alerts}/{a.rounds}</td><td>{a.warn}</td><td>{a.rej}</td>
                        <td>{a.latest?.view.round.round}{a.latest?.row.sample && ` · Mẫu ${a.latest.row.sample}`}</td>
                      </tr>)}</tbody>
                    </table></div>
                  </>}
              </div>
            </section>
          </div>}
      </div>
    </div>
  </div>, root);
}
