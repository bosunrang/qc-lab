// Trang Phân tích ngoại kiểm (docs/Nghiệp vụ/EQA-PLAN-2026-10-28.md).
// `#/eqa` là tổng quan; `#/eqa?view=lich&schedule=…` định vị một lịch theo hạn nộp;
// `#/eqa?id=…` là một kỳ; `#/eqa?test=…` là chuỗi của một xét nghiệm. Dùng tham số truy vấn như
// trang Khắc phục sự cố để không phải đổi bảng route dùng chung `PAGE_DEFS`.
import { useEffect } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { useEqaStore } from '../store/eqa-store';
import { useStoreInvalidation } from '../lib/useStoreInvalidation';
import { BusinessDayContext, useBusinessDay } from '../lib/useBusinessDay';
import { LoadNotice, RefreshNotice } from '../components/LoadNotice';
import { useCatalog } from '../lib/useCatalog';
import { PageHeader } from '../components/PageHeader';
import { EqaOverview } from './eqa/EqaOverview';
import { EqaRoundDetail } from './eqa/EqaRoundDetail';
import { EqaSchedule } from './eqa/EqaSchedule';
import { EqaTestDetail } from './eqa/EqaTestDetail';
import { EqaReports } from './eqa/EqaReports';
import { EqaCorrective } from './eqa/EqaCorrective';
import { eqaContextParams, type EqaNavigationContext } from './eqa/useEqaScope';

const views = [
  { key: '', label: 'Tổng quan' },
  { key: 'lich', label: 'Lịch' },
  { key: 'baocao', label: 'Báo cáo' },
  { key: 'khacphuc', label: 'Khắc phục' },
] as const;

export function EqaPage() {
  const load = useEqaStore((s) => s.load);
  const [params, setParams] = useSearchParams();
  const id = params.get('id') || '';
  const testId = params.get('test') || '';
  const location = useLocation();
  const navigate = useNavigate();
  // Chuỗi xét nghiệm mở từ tổng quan hoặc từ một kỳ: quay lại đúng nơi đã mở;
  // mở thẳng bằng đường dẫn thì về tổng quan.
  const back = () => { if (location.key !== 'default') navigate(-1); else setParams(eqaContextParams(params)); };
  const openTest = (test: string, context?: EqaNavigationContext, replace = false) => {
    const query = eqaContextParams(params, context);
    query.set('test', test);
    setParams(query, { replace });
  };
  const openRound = (roundId: string, resultId?: string, context?: EqaNavigationContext) => {
    const query = eqaContextParams(params, { ...context, resultId });
    query.set('id', roundId);
    setParams(query);
  };
  const view = views.find(item => item.key === params.get('view'))?.key ?? '';
  const switchView = (next: typeof views[number]['key']) => {
    const query = eqaContextParams(params);
    if (next) query.set('view', next);
    setParams(query);
  };

  const { today, clockError, refreshDay } = useBusinessDay();
  const catalog = useCatalog(['tests', 'instruments']);
  useEffect(() => { if (today) void load(); }, [load, today]);
  // Tên xét nghiệm/máy hiển thị trong danh sách đọc từ danh mục.
  useStoreInvalidation(['eqa_rounds', 'eqa_schedule', 'eqa_programs', 'tests', 'instruments'], undefined, load);

  return (
    <div className={`eqa-page${testId ? ' is-test-detail' : ''}`}>
      <PageHeader title="Phân tích ngoại kiểm" subtitle="Nhập kết quả ngoại kiểm, đánh giá z-score và đối chiếu đánh giá của nhà cung cấp" />
      {today && clockError && <div className="alert rej" role="alert">{clockError} <button type="button" className="btn ghost sm" onClick={() => void refreshDay()}>Thử lại</button></div>}
      <RefreshNotice error={catalog.error} what="danh mục xét nghiệm và máy" onRetry={catalog.retry} />
      {!today ? <LoadNotice state={clockError ? 'error' : 'loading'} what="ngày làm việc" error={clockError} onRetry={() => void refreshDay()} />
        : <BusinessDayContext.Provider value={today}>
          {testId
            ? <EqaTestDetail testId={testId} onBack={back} onOpenTest={openTest} onOpenRound={openRound} />
            : id
            ? <EqaRoundDetail key={`${id}:${params.get('machine')}:${params.get('point')}`} id={id}
                focusedResultId={params.get('point') ?? undefined} onBack={back} onOpenTest={openTest} />
            : <>
              <div className="config-shell-tabs eqa-view-switch" role="group" aria-label="Chế độ xem ngoại kiểm">
                <div className="config-shell-tabs-scroll">
                  {views.map(({ key, label }) => (
                    <button key={key} type="button" aria-pressed={view === key}
                      className={view === key ? 'on' : ''} onClick={() => switchView(key)}>
                      <b>{label}</b>
                    </button>
                  ))}
                </div>
              </div>
              {view === 'lich'
                ? <EqaSchedule targetScheduleId={params.get('schedule') || ''} onOpenRound={openRound} />
                : view === 'baocao' ? <EqaReports />
                : view === 'khacphuc' ? <EqaCorrective />
                : <EqaOverview onOpen={openRound} onOpenSchedule={() => switchView('lich')} onOpenTest={openTest} />}
            </>}
        </BusinessDayContext.Provider>}
    </div>
  );
}
