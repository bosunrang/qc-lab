// Khung trang "Cấu hình chung": dải tab ngang + toolbar, mỗi tab một file
// trong ./manage (tách 2026-09-03; trước đó 6 tab nằm chung file này, 1121
// dòng). Phần dùng chung giữa các tab ở ./manage/shared.
import { useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useCatalog } from '../lib/useCatalog';
import { useLocation } from 'react-router-dom';
import { useManageStore } from '../store/manage-store';
import { BusinessDayContext, useBusinessDay } from '../lib/useBusinessDay';
import { LoadNotice, RefreshNotice } from '../components/LoadNotice';
import { PageHeader } from '../components/PageHeader';
import { useCanManage } from '../components/HostOnly';
import { useWestgardStore } from '../store/westgard-store';
import { TABS, testCatalogKey, type TabId } from './manage/shared';
import { HistoryTab, historyRowCount } from './manage/HistoryTab';
import { TeaRefsTab } from './manage/TeaRefsTab';
import { teaTableRows } from '../lib/tea-reference-rows';
import { InstrumentsTab } from './manage/InstrumentsTab';
import { TestsTab } from './manage/TestsTab';
import { PanelsTab } from './manage/PanelsTab';
import { LotsTab } from './manage/LotsTab';
import { TargetsTab } from './manage/TargetsTab';
import { TransitionsTab } from './manage/TransitionsTab';

export function ManagePage() {
  // Tổng quan bấm "Gán Mean/SD" thì mở sẵn tab Mean/SD. Phân tích Westgard bấm
  // "Mở cấu hình xét nghiệm" (CUSUM chưa bật) thì mở sẵn tab Danh mục xét
  // nghiệm VÀ modal sửa đúng xét nghiệm đó.
  const navState = useLocation().state as { tab?: TabId; editTestId?: string; lotId?: string } | null;
  const [tab, setTab] = useState<TabId>(TABS.find(t => t.id === navState?.tab)?.id ?? 'instruments');
  const canManage = useCanManage();
  const [instrumentCreateRequest, setInstrumentCreateRequest] = useState(0);
  const store = useManageStore(useShallow((s) => ({ instruments: s.instruments, levelsByTestId: s.levelsByTestId, lotGroups: s.lotGroups, lotTransitions: s.lotTransitions, lots: s.lots, panels: s.panels, teaRefs: s.teaRefs, tests: s.tests })));
  const summaries = useWestgardStore((s) => s.summaries);
  const { today, clockError, refreshDay } = useBusinessDay();
  const catalog = useCatalog(['instruments', 'tests', 'lots', 'lotGroups', 'panels', 'teaRefs', 'summaries', 'lotTransitions', 'plannedTargets']);
  if (!today) return <LoadNotice state={clockError ? 'error' : 'loading'} what="ngày làm việc" error={clockError} onRetry={refreshDay} />;
  if (catalog.state === 'loading') return <LoadNotice state="loading" what="danh mục cấu hình" onRetry={catalog.retry} />;

  // Bộ đếm trên tab: tab Lô hiện "số lô / số nhóm" dạng chuỗi, không phải 1
  // con số.
  const allLevels = summaries.flatMap((summary) => summary.levels);
  const levelsWithLot = allLevels.filter((level) => level.qcLotId).length;
  const counts: Partial<Record<TabId, number | string>> = {
    instruments: store.instruments.length, panels: store.panels.length,
    // Một xét nghiệm trên nhiều máy vẫn chỉ chiếm một dòng trong danh mục.
    tests: new Set(store.tests.map(testCatalogKey)).size,
    lots: `${store.lots.length} / ${store.lotGroups.length}`, targets: levelsWithLot,
    transitions: store.lotTransitions.length,
    tearefs: teaTableRows(store.teaRefs).length,
    // Thẻ đếm toàn bộ mốc, chân bảng chỉ đếm theo xét nghiệm và mức đang chọn.
    history: store.tests.every(test => store.levelsByTestId[test.id])
      ? store.tests.reduce((sum, test) => sum + store.levelsByTestId[test.id]
        .reduce((inner, level) => inner + historyRowCount(level), 0), 0)
      : undefined,
  };

  return (
    <>
      <PageHeader title="Cấu hình chung" />
      {clockError && <div className="alert rej" role="alert">{clockError} <button className="btn ghost sm" onClick={refreshDay}>Thử lại</button></div>}
      {catalog.state === 'error' && <LoadNotice state="error" what="danh mục cấu hình" error={catalog.error} onRetry={catalog.retry} />}
      {catalog.state === 'ready' && <RefreshNotice error={catalog.error} what="danh mục cấu hình" onRetry={catalog.retry} />}
      <BusinessDayContext.Provider value={today}>
      {catalog.state === 'ready' && <div className="config-shell manage-page">
        <nav className="config-shell-tabs" aria-label="Danh mục cấu hình">
          <div className="config-shell-tabs-scroll">
            {TABS.map((t) => (
              <button key={t.id} type="button" className={tab === t.id ? 'on' : ''} aria-current={tab === t.id ? 'page' : undefined} onClick={() => setTab(t.id)}>
                <b id={`config-label-${t.id}`}>{t.label}</b>{counts[t.id] ? <small className="count" aria-label={`Có ${counts[t.id]} mục`}>{counts[t.id]}</small>
                  // Giữ sẵn chỗ khi chưa đếm xong để hàng thẻ không nhảy dòng.
                  : counts[t.id] === undefined ? <small className="count is-pending" aria-hidden="true">000</small> : null}
              </button>
            ))}
          </div>
        </nav>
        <section className="config-shell-main" aria-labelledby={`config-label-${tab}`}>
          {tab === 'instruments' && <InstrumentsTab createRequest={instrumentCreateRequest} onCreateRequestHandled={() => setInstrumentCreateRequest(0)} />}
          {tab === 'tests' && <TestsTab openTestId={canManage ? navState?.editTestId : undefined} onGoTeaRefs={() => setTab('tearefs')} onNeedInstrument={() => {
            setInstrumentCreateRequest((value) => value + 1); setTab('instruments');
          }} />}
          {tab === 'panels' && <PanelsTab onGoTests={() => setTab('tests')} onGoInstruments={() => setTab('instruments')} />}
          {tab === 'lots' && <LotsTab initialLotId={navState?.lotId} />}
          {tab === 'targets' && <TargetsTab />}
          {tab === 'transitions' && <TransitionsTab onGoPanels={() => setTab('panels')} onGoLots={() => setTab('lots')} />}
          {tab === 'history' && <HistoryTab />}
          {tab === 'tearefs' && <TeaRefsTab />}
        </section>
      </div>}
      </BusinessDayContext.Provider>
    </>
  );
}


