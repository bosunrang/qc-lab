import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { SUMMARY_TABLES } from '../lib/useCatalog';
import { Link } from 'react-router-dom';
import { useDashboardStore } from '../store/dashboard-store';
import { useBusinessDay } from '../lib/useBusinessDay';
import { useStoreInvalidation } from '../lib/useStoreInvalidation';
import { useSettingsStore } from '../store/settings-store';
import { PageHeader } from '../components/PageHeader';
import { EmptyState } from '../components/EmptyState';
import { DeviceOverview } from './dashboard/DeviceOverview';
import { DailyPassChart } from './dashboard/DailyPassChart';
import { backupReminder, buildDashboardViewModel, dashboardWork } from '../view-models/dashboard-view-model';
import { useAuthStore } from '../store/auth-store';
import { isAdmin } from '../lib/permissions';
import { ShiftWork, WorkBell } from './dashboard/ShiftWork';
import { isLanStation } from '../lib/runtime';
import type { ShiftReminder } from '../../shared/qc-api';

// Hồ sơ có thể đổi hạn hoặc khép vòng mà không tác động đến kết luận Westgard.
const DASHBOARD_TABLES = [...SUMMARY_TABLES, 'nce_records'];
const SCHEDULE_TABLES = ['eqa_schedule', 'eqa_rounds', 'eqa_programs', 'instruments'];
const REMINDER_TABLES = ['app_meta','inventory_commands','instrument_events','instruments','reagent_tests',
  'qc_points','qc_month_reviews','period_locks','nce_records'];
const readSchedule = () => window.qcApi.listEqaSchedule();
const readReminders = () => window.qcApi.getShiftReminders();

/** Tải từng nguồn độc lập để lỗi một nguồn không che công việc từ các nguồn khác.
 * Phản hồi cũ hoặc phản hồi sau khi rời trang không được thay dữ liệu mới. */
function useFollowup<T>(read: () => Promise<T[]>, tables: string[], errorMessage: string) {
  const [state, setState] = useState<{ rows: T[]; loading: boolean; error: string }>({ rows: [], loading: true, error: '' });
  const revision = useRef(0);
  const reload = useCallback(() => {
    const request = ++revision.current;
    setState((previous) => ({ ...previous, loading: true, error: '' }));
    void read().then((rows) => {
      if (request === revision.current) setState({ rows, loading: false, error: '' });
    }).catch(() => {
      if (request === revision.current) setState({ rows: [], loading: false, error: errorMessage });
    });
  }, [read, errorMessage]);
  const cancelPending = useCallback(() => { revision.current++; }, []);
  useEffect(() => { reload(); return cancelPending; }, [reload, cancelPending]);
  useStoreInvalidation(tables, undefined, reload);
  return { ...state, reload };
}

function ShiftSummary({ model, subtitle }: {
  model: ReturnType<typeof buildDashboardViewModel>; subtitle: string;
}) {
  const eqa = useFollowup(readSchedule, SCHEDULE_TABLES, 'Không tải được lịch ngoại kiểm');
  const canBackup = useAuthStore(s => isAdmin(s.user?.role)) && !isLanStation();
  const readBackup = useCallback(async (): Promise<ShiftReminder[]> => {
    if (!canBackup) return [];
    const status = await window.qcApi.getAutoBackup();
    if (!status.ok) throw new Error(status.error.message);
    const reminder = backupReminder(status.data, new Date());
    return reminder ? [reminder] : [];
  }, [canBackup]);
  const reminders = useFollowup(readReminders, REMINDER_TABLES, 'Không tải được nhắc việc');
  const backup = useFollowup(readBackup, ['app_meta'], 'Không đọc được trạng thái sao lưu');
  const sources = [eqa, reminders, backup];
  const loading = sources.some(source => source.loading);
  const failed = sources.filter(source => source.error);
  const error = failed.map(source => source.error).join(' · ');
  const retry = () => failed.forEach(source => source.reload());
  const updatedAt = useDashboardStore(s => s.updatedAt);
  const updated = updatedAt === null ? null : new Date(updatedAt);
  const [open, setOpen] = useState(false);
  const work = dashboardWork(model, eqa.rows, [...reminders.rows, ...backup.rows]);
  const show = () => setOpen(true);
  return <>
    <PageHeader title="Tổng quan" subtitle={subtitle}
      actions={<>
        {updated && <time className="dash-updated" dateTime={updated.toISOString()}
          title={'Lần tải thành công dữ liệu QC và hồ sơ NCE ngày ' + updated.toLocaleDateString('vi-VN') + '. Lịch ngoại kiểm cập nhật riêng.'}>
          Cập nhật lúc {updated.toLocaleTimeString('vi-VN', { hourCycle: 'h23' })}
        </time>}
        <WorkBell work={work} onOpen={show} loading={loading} error={!!error} />
      </>} />
    <div className="dash-main" data-empty={!work.count && !error && !loading}>
      <ShiftWork work={work} open={open} onOpen={show} onClose={() => setOpen(false)}
        loading={loading} error={error} retry={retry} />
      <DailyPassChart daily={model.daily} />
    </div>
  </>;
}

function LoadingView({ subtitle }: { subtitle: string }) {
  return <><PageHeader title="Tổng quan" subtitle={subtitle} />
    <div className="panel dash-loading" role="status">
      <h2>Đang chuẩn bị dữ liệu</h2>
      <p className="hint">Tổng quan sẽ tự cập nhật khi phân tích Westgard hoàn tất.</p>
      <div className="dash-loading-bar"><span /></div>
    </div>
  </>;
}

export function DashboardPage() {
  const admin = isAdmin(useAuthStore((state) => state.user)?.role);
  const { today, clockError, refreshDay } = useBusinessDay();
  const { testSummaries, overdueActions, loading, error: loadError, load, asOf } = useDashboardStore(useShallow(s => ({
    testSummaries: s.testSummaries, overdueActions: s.overdueActions, loading: s.loading,
    error: s.error, load: s.load, asOf: s.asOf,
  })));
  const { profile, load: loadProfile } = useSettingsStore(useShallow((s) => ({ profile: s.profile, load: s.load })));
  const reload = useCallback(() => { if (today) void load(today); }, [load, today]);
  useEffect(reload, [reload]);
  useEffect(() => { void loadProfile(); }, [loadProfile]);
  const error = clockError || loadError;
  useStoreInvalidation(DASHBOARD_TABLES, undefined, reload);
  const model = useMemo(() => !loading && today && today === asOf
    ? buildDashboardViewModel(testSummaries, overdueActions, new Date(today + 'T00:00:00'))
    : null, [loading, today, asOf, testSummaries, overdueActions]);
  const subtitle = (profile?.name || 'Khoa Xét nghiệm') + (profile?.dept ? ` · ${profile.dept}` : '');
  if (error) return <><PageHeader title="Tổng quan" subtitle={subtitle} /><div className="panel"><EmptyState title="Không tải được Tổng quan" action={<button type="button" className="btn teal" onClick={() => { if (clockError) void refreshDay(); else reload(); }}>Thử lại</button>}>Dữ liệu đã lưu không bị ảnh hưởng. Nội dung lỗi: {error}</EmptyState></div></>;
  if (!model) return <LoadingView subtitle={subtitle} />;
  return <>
    <ShiftSummary key={today} model={model} subtitle={subtitle} />
    {model.devices.length ? <DeviceOverview model={model} today={today} /> : (
      <div className="panel">
        <EmptyState title="Chưa có xét nghiệm đang vận hành"
          action={admin && <Link className="btn teal" to="/manage" state={{ tab: 'targets' }}>Cấu hình Mean/SD</Link>}>
          Cần đưa xét nghiệm vào Panel QC, ghép Nhóm lô QC và gán Mean/SD trước khi theo dõi.
        </EmptyState>
      </div>
    )}
  </>;
}


