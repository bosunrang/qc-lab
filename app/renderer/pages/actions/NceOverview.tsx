// Tổng quan hồ sơ và lần chạy QC. Kết luận và số ngày quá hạn do main tính.
import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { useNceStore } from '../../store/nce-store';
import { useManageStore } from '../../store/manage-store';
import { useAuthStore } from '../../store/auth-store';
import { canWrite } from '../../lib/permissions';
import { EmptyState } from '../../components/EmptyState';
import { useAsyncAction } from '../../components/AsyncButton';
import { withDeadline } from '../../lib/async-deadline';
import { sendClientError } from '../../lib/unhandled-errors';
import { confirmDialog, errorDialog } from '../../state/dialog-store';
import { nceStatusBadge } from '../../lib/nce-labels';
import { NCE_SOURCE_LABEL } from '../../../main/domain/nce/labels';
import type { NceDossierView, NceInstrumentScope, NceQueueRowView, NceRecordRow, NceSource } from '../../../shared/qc-api';
import { filterNceRecords, nceFilterCounts, nceRunLabel, nceRunText, NCE_LIST_FILTERS, type NceListFilter } from '../../../main/domain/nce/presentation';
import { CreateNceModal, type NceCreatePrefill } from './CreateNceModal';
import { dateText, eqaReportOf } from './shared';
import { nceSearchText, NEXT_STEP_TEXT } from './workflow';
import { QUEUE_PAGE_SIZE, queuePage, selectQueue, withMachineNames, type QueueStatus } from './queue-groups';
import { Pagination, pageBounds, type PaginationProps } from '../../components/Pagination';
import { assertDossier } from './dossier-data';

function queueSummary(row: NceQueueRowView): string {
  return row.rejected_levels.map(queueLevelLabel).join('; ');
}

function queueLevelLabel(level: NceQueueRowView['rejected_levels'][number]): string {
  if (level.run_rejected_by?.length) return `M${level.level} bổ sung (loại theo M${level.run_rejected_by.join(', M')})`;
  const rules = level.rules.length ? ` (${level.rules.join(', ')})` : '';
  return `M${level.level}${rules}`;
}

const RECORD_PAGE_SIZE = 5;

interface OverviewState {
  tab: 'records' | 'queue';
  filter: NceListFilter;
  source: NceSource | 'all';
  query: string;
  recordPage: number;
  queueTest: string;
  queuePage: number;
  queueStatus: QueueStatus;
}

export const initialOverview: OverviewState = {
  tab: 'records', filter: 'all', source: 'all', query: '', recordPage: 1,
  queueTest: '', queuePage: 1, queueStatus: 'untracked',
};

interface OverviewProps {
  view: OverviewState;
  onChange: (patch: Partial<OverviewState>) => void;
  onOpen: (id: string) => void;
}

function OverviewResults({ view, children, ...pagination }: PaginationProps & { view: OverviewState; children: ReactNode }) {
  const list = useRef<HTMLDivElement>(null);
  // Đổi bộ lọc hoặc trang thì về đầu bảng. Tải lại dữ liệu trên cùng trang giữ vị trí cuộn.
  useLayoutEffect(() => {
    list.current?.scrollTo(0, 0);
  }, [view.source, view.filter, view.query, view.queueTest, view.queueStatus, pagination.page]);

  return <>
    <div className="nce-record-table" ref={list}>{children}</div>
    <Pagination {...pagination} footer />
  </>;
}

interface RecordListProps extends OverviewProps {
  sourceRows: NceRecordRow[];
  userId: string;
  hasRecords: boolean;
}

function RecordFilters({ view, onChange, sourceRows, userId }: Omit<RecordListProps, 'onOpen' | 'hasRecords'>) {
  const counts = useMemo(() => nceFilterCounts(sourceRows, userId), [sourceRows, userId]);
  return <>
    <input type="search" aria-label="Tìm hồ sơ NCE" placeholder="Tìm mã hồ sơ, xét nghiệm…" title="Tìm theo mã hồ sơ, xét nghiệm, máy, người phụ trách hoặc đợt"
      value={view.query} onChange={event => onChange({ query: event.target.value, recordPage: 1 })} />
    <select className="nce-source-filter" aria-label="Lọc hồ sơ theo nguồn" value={view.source}
      onChange={event => onChange({ source: event.target.value as OverviewState['source'], recordPage: 1 })}>
      <option value="all">Tất cả nguồn</option>
      {Object.entries(NCE_SOURCE_LABEL).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
    </select>
    <select className="nce-record-filter" aria-label="Lọc hồ sơ theo trạng thái" value={view.filter}
      onChange={event => onChange({ filter: event.target.value as NceListFilter, recordPage: 1 })}>
      {NCE_LIST_FILTERS.map(([key, label]) => <option key={key} value={key}>{label} ({counts[key]})</option>)}
    </select>
  </>;
}

function RecordList({ view, onChange, onOpen, sourceRows, userId, hasRecords }: RecordListProps) {
  const tests = useManageStore(s => s.tests);
  const instruments = useManageStore(s => s.instruments);
  const { filter, query } = view;
  const rows = useMemo(() => {
    const machines = new Map(instruments.map(item => [item.id, item.name]));
    const machineByTest = new Map(tests.map(item => [item.id, machines.get(item.instrument_id)]));
    // Ngoại kiểm chỉ dùng căn cứ đã chụp. Máy nội kiểm là tên trong danh mục hiện tại.
    return filterNceRecords(sourceRows, filter, userId)
      .sort((a, b) => b.created_at.localeCompare(a.created_at) || b.updated_at.localeCompare(a.updated_at) || b.nce_id.localeCompare(a.nce_id))
      .map(record => {
        const report = eqaReportOf(record);
        let scope: NceInstrumentScope | undefined;
        if (record.instrument_scope_json) {
          try { scope = JSON.parse(record.instrument_scope_json); } catch { /* Vẫn tìm được hồ sơ theo mã. */ }
        }
        const machine = scope?.instrument_name || (record.source === 'iqc' && record.test_id ? machineByTest.get(record.test_id) : report?.instrument);
        const text = nceSearchText([record.nce_id, record.description, record.test_name, machine, scope?.lot_no, record.owner_name,
          ...(Array.isArray(scope?.tests) ? scope.tests.map(t => t?.name) : []),
          NCE_SOURCE_LABEL[record.source], report?.round, report?.program].join(' '));
        return { record, report, machine, text };
      });
  }, [sourceRows, userId, filter, instruments, tests]);
  const search = nceSearchText(query);
  const shown = search ? rows.filter(row => row.text.includes(search)) : rows;
  const pages = Math.max(1, Math.ceil(shown.length / RECORD_PAGE_SIZE));
  const page = Math.min(view.recordPage, pages);
  const bounds = pageBounds(page, RECORD_PAGE_SIZE, shown.length);

  return <OverviewResults view={view} page={page} pageCount={pages} {...bounds} total={shown.length}
      unit="hồ sơ" label="Phân trang hồ sơ NCE" onPageChange={recordPage => onChange({ recordPage })}>
      {!shown.length
        ? <EmptyState size="compact" title={search ? 'Không tìm thấy hồ sơ phù hợp' : 'Không có hồ sơ nào ở mục này'}
            action={hasRecords && <button type="button" className="btn ghost sm"
              onClick={() => onChange({ query: '', filter: 'all', source: 'all', recordPage: 1 })}>Xem tất cả hồ sơ</button>} />
        : <table className="nce-table" aria-label="Hồ sơ NCE">
          <thead><tr>
            <th scope="col"><span className="nce-record-heading">Hồ sơ / sự kiện</span></th><th scope="col">Phụ trách / nguồn</th><th scope="col">Tiến độ / bước tiếp</th>
            <th scope="col">Hạn hoàn thành</th><th scope="col" className="nce-col-action">Thao tác</th>
          </tr></thead>
          <tbody>{shown.slice(bounds.from - 1, bounds.to).map(({ record, report, machine }) => {
            const badge = nceStatusBadge(record);
            return <tr key={record.id} className={record.status === 'cancelled' ? 'nce-row-muted' : undefined}>
              <td className="nce-record-description" title={record.description}>
                <b className="nce-record-copy">{record.test_name || record.description}</b>
                <div className="nce-sub">{record.nce_id}</div>
                <div className="nce-sub">{machine && <>{machine} · </>}{dateText(record.detected_at)}{record.protocol_version < 4 && ' · Phiên bản cũ'}</div>
              </td>
              <td className="nce-record-source">
                {record.owner_name || 'Chưa có người phụ trách'}
                <div className="nce-sub">{NCE_SOURCE_LABEL[record.source] || record.source}</div>
                {record.source === 'eqa' && <div className="nce-sub" title={report?.program}>{report?.round || 'Chưa có thông tin đợt'}</div>}
              </td>
              <td>
                <span className={`tag ${badge.tone}`}>{badge.label}</span>
                <div className="nce-sub">{record.next_step ? NEXT_STEP_TEXT[record.next_step] : record.status === 'closed' ? 'Đã hoàn tất hồ sơ' : 'Hồ sơ được lưu để truy vết'}</div>
              </td>
              <td>
                {dateText(record.due_date)}
                {record.overdue_days > 0 && <div className="nce-sub nce-overdue">Quá hạn {record.overdue_days} ngày</div>}
                {record.overdue_actions > 0 && <div className="nce-sub nce-overdue">{record.overdue_actions} hành động quá hạn</div>}
                {!!record.overdue_review_days && <div className="nce-sub nce-overdue">Đánh giá hiệu lực quá hạn {record.overdue_review_days} ngày</div>}
                {record.review_due_today && <div className="nce-sub">Đến hạn đánh giá hiệu lực hôm nay</div>}
              </td>
              <td className="nce-col-action"><button type="button" className="btn ghost sm" onClick={() => onOpen(record.id)}>Mở hồ sơ</button></td>
            </tr>;
          })}</tbody>
        </table>}
    </OverviewResults>;
}

function QueueFilters({ selection, view, onChange }: Pick<OverviewProps, 'view' | 'onChange'> & {
  selection: ReturnType<typeof selectQueue>;
}) {
  const { options, test, counts } = selection;
  if (!options.length) return null;
  return <>
    {options.length > 1 && <select className="nce-test-filter" aria-label="Lọc lần chạy theo xét nghiệm" value={test}
      onChange={event => onChange({ queueTest: event.target.value, queuePage: 1 })}>
      <option value="">Tất cả xét nghiệm ({options.length})</option>
      {options.map(item => <option key={item.testId} value={item.testId}>{item.testName} ({item.count} lần)</option>)}
    </select>}
    <select className="nce-status-filter" aria-label="Lọc theo trạng thái hồ sơ" value={view.queueStatus}
      onChange={event => onChange({ queueStatus: event.target.value as QueueStatus, queuePage: 1 })}>
      <option value="untracked">Chưa có hồ sơ ({counts.untracked})</option>
      <option value="tracked">Đã có hồ sơ ({counts.tracked})</option>
      <option value="all">Tất cả lần chạy ({counts.all})</option>
    </select>
  </>;
}

function QueueList({ selection, view, onChange, onOpen, writable, busy, onAttach, onCreate }: OverviewProps & {
  selection: ReturnType<typeof selectQueue>;
  writable: boolean;
  busy: boolean;
  onAttach: (row: NceQueueRowView) => void;
  onCreate: (row: NceQueueRowView) => void;
}) {
  const { visible, options } = selection;
  const result = useMemo(() => queuePage(visible, view.queuePage), [visible, view.queuePage]);
  return <OverviewResults view={view} page={result.page} pageCount={result.pageCount} total={result.total}
      {...pageBounds(result.page, QUEUE_PAGE_SIZE, result.total)} unit="lần chạy" label="Phân trang lần chạy QC cần xử lý"
      onPageChange={queuePage => onChange({ queuePage })}>
      {!result.total
        ? <EmptyState size="compact" title={options.length ? 'Không có lần chạy QC phù hợp với bộ lọc' : 'Không có lần chạy QC mới cần lập hồ sơ'}
            action={options.length
              ? <button className="btn ghost sm" type="button" onClick={() => onChange({ queueStatus: 'all', queuePage: 1 })}>Xem mọi trạng thái</button>
              : <button className="btn ghost sm" type="button" onClick={() => onChange({ tab: 'records' })}>Xem hồ sơ NCE</button>} />
        : <table className="nce-table nce-queue-table" aria-label="Lần chạy QC bị loại">
          <thead><tr>
            <th scope="col"><span className="nce-record-heading">Xét nghiệm</span></th><th scope="col">Ngày / lần chạy</th><th scope="col">Mức bị loại</th>
            <th scope="col" className="nce-col-action">Thao tác</th>
          </tr></thead>
          <tbody>{result.groups.flatMap(group => group.rows.map(row => {
            const { record, attach_to: attachTo } = row;
            return <tr className="nce-queue-item" key={JSON.stringify([row.test_id, row.date, row.run_id])}
              aria-label={`Sự cố ${row.test_name} ${row.date} ${row.run_id}`}>
              <td>
                <b>{row.test_name}</b>
                {record ? <div className="nce-sub">{record.nce_id}</div>
                  : attachTo && writable ? <div className="nce-sub">Có thể gắn · {attachTo.nce_id}</div>
                  : (view.queueStatus === 'all' || !writable) && <div className="nce-sub">Chưa có hồ sơ</div>}
              </td>
              <td>{dateText(row.date)}<div className="nce-sub" title={row.run_id}>{row.run_id && <>Lần {nceRunText({ date: row.date, runId: row.run_id })}</>}</div></td>
              <td><div className="nce-queue-levels">
                {row.rejected_levels.map(level => <span className="tag rej" key={level.point_id}>{queueLevelLabel(level)}</span>)}
              </div></td>
              <td className="nce-col-action"><div className="nce-queue-actions">
                {record && <button type="button" className="btn ghost sm" disabled={busy} onClick={() => onOpen(record.id)}>Mở hồ sơ</button>}
                {!record && writable && <>
                  {attachTo && <button type="button" className="btn ghost sm" disabled={busy}
                    aria-label={'Gắn vào ' + attachTo.nce_id} onClick={() => onAttach(row)}>
                    <svg className="btn-ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
                      <path d="M21 11 11 21a6 6 0 0 1-8-8L14 2a4 4 0 0 1 6 6L9 19a2 2 0 0 1-3-3L16 6" />
                    </svg>Gắn hồ sơ
                  </button>}
                  {!attachTo && <button type="button" className="btn ghost sm" disabled={busy} onClick={() => onCreate(row)}>Lập hồ sơ</button>}
                </>}
                {!record && !writable && '—'}
              </div></td>
            </tr>;
          }))}</tbody>
        </table>}
    </OverviewResults>;
}

export function NceOverview(props: OverviewProps) {
  const { view, onChange, onOpen } = props;
  const { records, queue, attachRun, get, loading, error, load } = useNceStore(useShallow((s) => ({ records: s.records, queue: s.queue, attachRun: s.attachRun, get: s.get, loading: s.loading, error: s.error, load: s.load })));
  const user = useAuthStore((s) => s.user);
  const writable = canWrite(user?.role);
  const [creating, setCreating] = useState<{ prefill: NceCreatePrefill | null } | null>(null);
  const untrackedCount = useMemo(() => queue.filter(row => !row.record).length, [queue]);
  const showQueue = view.tab === 'queue';
  const tests = useManageStore(s => s.tests);
  const instruments = useManageStore(s => s.instruments);
  const selection = useMemo(() => showQueue ? selectQueue(withMachineNames(queue, tests, instruments), view.queueTest, view.queueStatus) : null,
    [showQueue, queue, tests, instruments, view.queueTest, view.queueStatus]);
  const userId = user?.id ?? '';
  const sourceRows = useMemo(() => view.source === 'all' ? records : records.filter(r => r.source === view.source), [records, view.source]);

  const { busy: attaching, run: attach } = useAsyncAction(async (row: NceQueueRowView) => {
    if (!row.attach_to) return;
    if (!(await confirmDialog(`Gắn lần chạy ${nceRunLabel({ date: row.date, runId: row.run_id })} vào hồ sơ ${row.attach_to.nce_id}? QC tiếp tục bị loại sau xử lý tức thời nên hồ sơ sẽ phải xử lý theo CAPA đầy đủ.`, { title: 'Gắn vào hồ sơ đang mở', confirmLabel: 'Gắn vào hồ sơ', cancelAsBack: true, danger: false }))) return;
    let current: NceDossierView | null;
    const targetId = row.attach_to.id;
    try {
      current = await withDeadline(() => get(targetId), 30_000);
      if (current !== null) assertDossier(current, targetId);
    } catch (error) {
      sendClientError(error);
      await errorDialog('Không tải được hồ sơ để gắn lần chạy. Thử lại sau khi kết nối ổn định.');
      return;
    }
    if (!current) { await errorDialog('Hồ sơ không còn tồn tại. Tải lại danh sách để đối chiếu.'); void load(); return; }
    let attached: NceDossierView;
    try {
      const result = await withDeadline(() => attachRun({ id: current.record.id, expectedVersion: current.record.row_version, run: { date: row.date, runId: row.run_id } }), 30_000);
      if (!result.ok) {
        if (result.error.code === 'internal-error') throw new Error(result.error.message);
        await errorDialog(result.error.message); return;
      }
      attached = result.data;
      assertDossier(attached, current.record.id);
    } catch (error) {
      sendClientError(error);
      // Không tự gắn lại khi mất phản hồi; mở hồ sơ để đối chiếu lệnh đã gửi.
      await errorDialog('Chưa xác nhận được lần chạy đã được gắn hay chưa. Mở hồ sơ để đối chiếu trước khi thao tác lại.');
      onOpen(current.record.id);
      return;
    }
    onOpen(attached.record.id);
  });

  function createFromRun(row: NceQueueRowView) {
    setCreating({ prefill: { testId: row.test_id, testName: row.test_name, date: row.date, runId: row.run_id, rejectedLevels: row.rejected_levels, summary: `Lần chạy bị loại: ${queueSummary(row)}.` } });
  }

  function created(dossier: NceDossierView) { setCreating(null); onOpen(dossier.record.id); }

  // Tải lại một danh sách đang trống vẫn phải giữ hộp thoại/bản nháp đang mở.
  const idle = !creating && !attaching;
  if (idle && loading && !records.length && !queue.length) return <div className="panel"><EmptyState title="Đang tải sự cố và hồ sơ xử lý…" /></div>;
  if (idle && error && !records.length && !queue.length) return <div className="panel"><EmptyState title="Không tải được danh sách sự cố" action={<button type="button" className="btn" onClick={() => void load()}>Thử lại</button>}>{error}</EmptyState></div>;

  return <div className="nce-overview">
    {error && <div className="alert rej" role="alert">{error}<button type="button" className="btn ghost sm" onClick={() => void load()}>Thử lại</button></div>}
    <section className="panel" aria-label={showQueue ? 'Lần chạy QC cần xử lý' : 'Danh sách hồ sơ NCE'}>
      <div className="nce-workbar">
        <div className="nce-tabs" role="group" aria-label="Danh sách công việc">
          <button type="button" className={showQueue ? '' : 'on'} aria-pressed={!showQueue}
            disabled={attaching} onClick={() => onChange({ tab: 'records' })}>
            <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M2 6a2 2 0 0 1 2-2h5l3 3h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2zM2 10h20" /></svg>
            Hồ sơ NCE <span className="count">{records.length}</span>
          </button>
          <button type="button" className={showQueue ? 'on' : ''} aria-pressed={showQueue}
            disabled={attaching} onClick={() => onChange({ tab: 'queue' })}>
            <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M2 12h5l3-9 4 18 3-9h5" /></svg>
            Lần chạy QC <span className={untrackedCount ? 'count nce-urgent' : 'count'}>{untrackedCount} chưa lập</span>
          </button>
        </div>
        <div className="nce-list-tools">
          {selection
            ? <QueueFilters selection={selection} view={view} onChange={onChange} />
            : <RecordFilters sourceRows={sourceRows} userId={userId} view={view} onChange={onChange} />}
          {writable && <button type="button" className="btn" disabled={attaching} aria-label="+ Lập hồ sơ từ nguồn khác"
            onClick={() => setCreating({ prefill: null })}>+ Lập từ nguồn khác</button>}
        </div>
      </div>
      {selection
        ? <QueueList {...props} selection={selection}
            writable={writable} busy={attaching} onAttach={row => void attach(row)} onCreate={createFromRun} />
        : <RecordList {...props} sourceRows={sourceRows} userId={userId} hasRecords={records.length > 0} />}
    </section>
    {creating && <CreateNceModal prefill={creating.prefill} onClose={() => setCreating(null)} onCreated={created} />}
  </div>;
}
