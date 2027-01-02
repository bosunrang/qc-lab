import { useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { BackButton } from '../../components/BackButton';
import { EmptyState } from '../../components/EmptyState';
import { SearchSelect } from '../../components/SearchSelect';
import { ResizeHandle, useStoredWidth } from '../../components/ResizeHandle';
import { normalizeSearchText } from '../../lib/search-options';
import { useEqaStore } from '../../store/eqa-store';
import { signedZ } from './shared';
import { useAssayTrends } from './useAssayTrends';
import type { SeriesScope } from './series-model';

// Cùng mốc với eqa.css: ở cửa sổ nhỏ, danh sách nằm trên biểu đồ và không
// áp dụng độ rộng mà người dùng đã kéo khi đang xem hai cột.
const STACKED_QUERY = '(max-width:850px)';
function subscribeLayout(listener: () => void) {
  const query = window.matchMedia(STACKED_QUERY);
  query.addEventListener('change', listener);
  return () => query.removeEventListener('change', listener);
}
function isStacked() { return window.matchMedia(STACKED_QUERY).matches; }

// Chỉ cuộn trong danh sách khi xét nghiệm đang chọn nằm ngoài vùng nhìn thấy.
function revealAssay(node: HTMLElement, stacked: boolean) {
  const current = node.querySelector<HTMLButtonElement>('[aria-pressed=true]');
  if (!current) return;
  const item = current.getBoundingClientRect();
  const box = node.getBoundingClientRect();
  if (stacked) {
    if (item.left < box.left) node.scrollLeft += item.left - box.left;
    else if (item.right > box.right) node.scrollLeft += item.right - box.right;
  } else {
    if (item.top < box.top) node.scrollTop += item.top - box.top;
    else if (item.bottom > box.bottom) node.scrollTop += item.bottom - box.bottom;
  }
}

export function EqaAssayList({ testId, scope, revision, pendingScope, onBack, onChange, children }: {
  testId: string; scope: SeriesScope; revision: string; pendingScope: boolean;
  onBack: () => void; onChange: (id: string) => void; children: ReactNode;
}) {
  const { year, programId, instrumentId } = scope;
  const scopeKey = JSON.stringify([year, programId, instrumentId]);
  const grid = useAssayTrends(programId, year, instrumentId, revision);
  const assays = grid.data ?? [];
  const [search, setSearch] = useState('');
  const saveScroll = useEqaStore(s => s.setAnalysisListScroll);
  const layoutRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLElement>(null);
  const assayItemsRef = useRef<HTMLDivElement>(null);
  const [storedWidth, setListWidth] = useStoredWidth('qclab.eqaAssayListWidth');
  const stacked = useSyncExternalStore(subscribeLayout, isStacked);
  const searchKey = normalizeSearchText(search);
  const list = !stacked && searchKey ? assays.filter(item => item.searchText.includes(searchKey)) : assays;
  const assayOptions = stacked ? assays.map(({ row, latest }) => ({
    value: row.test_id, label: `${row.test_name}${row.unit ? ` · ${row.unit}` : ''}`, keywords: row.unit,
    flagged: latest?.class === 'warn' || latest?.class === 'rej',
  })) : [];
  const flaggedAssays = assayOptions.filter((o) => o.flagged).map((o) => o.value);

  // Tìm kiếm tạm thời không ghi đè vị trí của danh sách đầy đủ.
  useLayoutEffect(() => {
    const node = assayItemsRef.current;
    if (!node) return;
    if (!stacked) {
      const saved = useEqaStore.getState().analysisListScroll;
      node.scrollTop = !searchKey && saved?.scopeKey === scopeKey ? saved.top : 0;
    }
    revealAssay(node, stacked);
  }, [scopeKey, grid.data, searchKey, testId, stacked]);

  const listMaxNow = () => Math.min(480, (layoutRef.current?.clientWidth ?? 1000) * 0.42);
  function resizeList(width: number) {
    setListWidth(Math.round(Math.max(220, Math.min(width, listMaxNow()))));
  }
  function openAssay(id: string) {
    if (id && id !== testId) onChange(id);
  }

  return <div className="eqa-test">
    <div ref={layoutRef} className="eqa-analysis-workspace" style={stacked || !storedWidth ? undefined : { gridTemplateColumns: `clamp(220px,${storedWidth}px,42%) var(--space-2) minmax(0,1fr)` }}>
      <section ref={listRef} className="panel eqa-assay-list" aria-label="Danh sách xét nghiệm">
        <div className="panel-head">
          <BackButton onBack={onBack} />
          <h2>Xét nghiệm</h2>
          {stacked && grid.data && !pendingScope && !grid.error ? <div className="eqa-assay-picker">
            <SearchSelect id="eqa-assay-search" value={testId} options={assayOptions} suggestedValues={flaggedAssays}
              onChange={openAssay} ariaLabel="Chọn xét nghiệm" placeholder="Gõ tên xét nghiệm…" />
          </div> : <span className="hint-inline" title="z mới nhất">z<span> mới nhất</span></span>}
        </div>
        {!stacked && <div className="eqa-assay-search field">
          <input id="eqa-assay-search" type="search" aria-label="Tìm xét nghiệm" placeholder="Tên xét nghiệm…" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>}
        {grid.error ? <EmptyState size="compact" title="Không tải được danh sách" action={<button className="btn ghost sm" onClick={grid.retry}>Thử lại</button>}>{grid.error}</EmptyState>
          : pendingScope || !grid.data ? <EmptyState size="compact" title="Đang tải danh sách…" />
          : !list.length ? <EmptyState size="compact" title="Không có xét nghiệm phù hợp" />
          : <div ref={assayItemsRef} className="eqa-assay-items" onScroll={(e) => {
            if (!stacked && !searchKey) saveScroll(scopeKey, e.currentTarget.scrollTop);
          }}>{list.map(({ row: r, latest, line }) => (
            <button type="button" key={r.test_id} data-eqa-test-id={r.test_id} className={`eqa-assay-item${r.test_id === testId ? ' is-selected' : ''}`} aria-pressed={r.test_id === testId}
              title={`${r.test_name} · ${r.unit || 'Không ghi đơn vị'} · ${line.points.length} đợt. Mỗi đợt lấy mẫu có xếp loại nặng nhất, sau đó xét |z|. Các xét nghiệm dùng cùng thang z.`}
              onClick={() => openAssay(r.test_id)}>
              <span><b>{r.test_name}</b><small>{r.unit || 'Không ghi đơn vị'}</small></span>
              <svg className="eqa-assay-spark" viewBox="0 0 112 40" aria-hidden="true">
                <line className="eqa-spark-zero" x1="4" x2="108" y1="20" y2="20" />
                <path className="eqa-spark-line" d={line.path} />
                {line.points.map(p => <circle key={p.result_id} className={`eqa-spark-point is-${p.class}`}
                  cx={p.x} cy={p.y} r={p === latest ? 4.5 : 2.5} />)}
              </svg>
              <span className={`eqa-assay-z eqa-series-z${latest ? ` is-${latest.class}` : ''}`}>{signedZ(latest?.z)}</span>
            </button>
          ))}</div>}
      </section>
      <ResizeHandle className="eqa-analysis-resize" targetRef={listRef} label="Độ rộng danh sách xét nghiệm"
        value={storedWidth} min={220} max={480} maxNow={listMaxNow} onResize={resizeList} />
      <div className="eqa-analysis-main">{children}</div>
    </div>
  </div>;
}
