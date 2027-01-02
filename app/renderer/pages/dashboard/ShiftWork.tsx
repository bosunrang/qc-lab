import { Link } from 'react-router-dom';
import { viDate } from '../../../main/domain/local-date';
import { Modal } from '../../components/Modal';
import { EmptyState } from '../../components/EmptyState';
import { canUserAccessPage } from '../../lib/permissions';
import { useAuthStore } from '../../store/auth-store';
import { qcEntryState, type DashboardWork, type DashboardWorkItem } from '../../view-models/dashboard-view-model';

interface WorkProps {
  work: DashboardWork;
  onOpen: () => void;
  loading: boolean;
}

export function WorkBell({ work, onOpen, loading, error }: WorkProps & { error: boolean }) {
  return <button type="button" className="btn ghost sm dash-bell" onClick={onOpen} aria-haspopup="dialog">
    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M6 9a6 6 0 0 1 12 0c0 5 2 6 2 8H4c0-2 2-3 2-8M10 20a2.5 2.5 0 0 0 4 0" />
    </svg>
    Công việc
    <span className={'tag ' + (work.urgent.length || error ? 'rej' : work.count ? 'warn' : 'none')} aria-live="polite">
      {!work.count && (loading || error) ? '…' : work.count}
      {error && <span className="sr-only">Chưa cập nhật đủ công việc</span>}
    </span>
  </button>;
}

const paths = {
  reminder: 'M4 5h16v16H4zM8 3v4m8-4v4M4 10h16M9 15l2 2 4-4',
  lot: 'M3 7l9-5 9 5v10l-9 5-9-5z M3 7l9 5 9-5M12 12v10M8 4.5l9 5',
  eqa: 'M3 5h18v16H3zM3 10h18M7 3v4m10-4v4M12 13v3m0 2v.2',
  nce: 'M11 21H5V3h10l4 4v3M8 9h6M8 13h2M22 16a5 5 0 1 1-10 0 5 5 0 1 1 10 0M17 13v3l2 1',
  target: 'M3 6h18M3 12h18M3 18h18M7 4v4m10 2v4M9 16v4',
  qc: 'M2 12h5l3-8 4 16 3-8h5',
};

function workDetails(row: DashboardWorkItem) {
  switch (row.kind) {
    case 'reminder': {
      const r = row.item;
      if (r.kind === 'review' || r.kind === 'lock') {
        const month = r.ym.slice(5) + '/' + r.ym.slice(0,4);
        return {
          title: (r.kind === 'review' ? 'Biên bản QC tháng ' : 'Kỳ QC tháng ') + month,
          status: r.kind === 'lock' ? 'Đã ký, chưa khoá kỳ' : r.stale ? 'Dữ liệu đã thay đổi, cần ký lại' : 'Chưa ký xem xét',
          page:'report', to:'/report', state:{ym:r.ym, focus:r.kind}, label:r.kind === 'lock' ? 'Xem kỳ' : 'Xem biên bản',
        };
      }
      if (r.kind === 'backup') return {
        title:'Sao lưu tự động', status:r.failed ? 'Lần sao lưu gần nhất bị lỗi' : 'Quá giờ sao lưu',
        meta:'Lịch hằng ngày lúc ' + String(r.hour).padStart(2,'0') + ':00', page:'settings', to:'/settings',
        state:{focus:'backup'}, label:'Kiểm tra',
      };
      if (r.kind === 'maintenance') return {
        title:'Bảo trì · ' + r.name, status:r.days < 0 ? 'Quá hạn ' + -r.days + ' ngày' : r.days ? 'Còn ' + r.days + ' ngày' : 'Đến hạn hôm nay',
        meta:viDate(r.due), page:'events', to:'/events', state:{maintenance:r.id}, label:'Xem sổ máy',
      };
      if (r.kind === 'minimum') return {
        title:r.name, status:'Dưới mức tồn tối thiểu', meta:'Còn dùng được ' + r.amount + ' / ' + r.minimum + ' ' + r.unit,
        page:'inventory', to:'/inventory', state:{catalog:r.name}, label:'Xem mặt hàng',
      };
      if (r.kind === 'expiry' || r.kind === 'comparison') return {
        title:r.name + ' · Lô ' + r.lot, status:r.kind === 'comparison' ? 'Đã xuất, chưa so sánh'
          : r.days < 0 ? 'Đã hết hạn' : r.days ? 'Còn ' + r.days + ' ngày' : 'Hết hạn hôm nay',
        meta:r.expiry && 'Hạn dùng ' + viDate(r.expiry), page:'inventory', to:'/inventory', state:{stock:[r.name,r.lot].join(' ').trim()}, label:'Xem lô kho',
      };
      throw new Error('Loại nhắc việc không hợp lệ.');
    }
    case 'qc': {
      const { test, point, level, rules } = row.item;
      return {
        title: test.testName + ' · Mức ' + level.level,
        status: level.latestRequiresRerun ? rules.join(', ') : (level.latestVerdict === 'rej' ? 'Bị loại' : 'Cảnh báo') + (rules.length ? ' ' + rules.join(', ') : ''),
        meta: [test.instrumentName, viDate(point.date), point.val != null && point.val.toFixed(point.valueDecimals ?? test.decimalPlaces) + ' ' + test.unit].filter(Boolean).join(' · '),
        page: 'entry', to: '/entry', label: 'Xem QC',
        state: qcEntryState(test.testId, level.level, point),
      };
    }
    case 'nce': {
      const record = row.item;
      return {
        title: (record.testName && record.testName !== '—' ? record.testName : record.description || 'Sự cố') + ' · Hồ sơ NCE',
        status: record.overdueLabel, meta: [record.nce_id, record.owner].filter(Boolean).join(' · '),
        page: 'actions', to: '/actions?id=' + encodeURIComponent(record.id), label: 'Mở hồ sơ',
      };
    }
    case 'target': {
      const { test, level } = row.item;
      return {
        title: test.testName + ' · Mức ' + level.level + ' · ' + test.instrumentName,
        status: 'Chưa có Mean/SD hợp lệ — điểm QC mức này không được đánh giá Westgard',
        page: 'manage', to: '/manage', state: { tab: 'targets' }, label: 'Gán Mean/SD',
      };
    }
    case 'eqa': {
      const { id, sample_type, program_name, round, year, instruments, days_left, due_date } = row.item;
      const progress = instruments.length ? 'Đã nộp ' + instruments.filter(m => m.submitted_at || m.reported).length + '/' + instruments.length + ' máy' : '';
      return {
        title: 'Ngoại kiểm · ' + (sample_type || program_name) + ' · ' + (/^\d+$/.test(round) ? 'Đợt ' : '') + round + '/' + year,
        status: days_left < 0 ? 'Quá hạn ' + -days_left + ' ngày' : days_left === 0 ? 'Hạn hôm nay' : 'Còn ' + days_left + ' ngày',
        meta: [viDate(due_date), ...instruments.map(m => m.instrument_name), progress, sample_type && program_name].filter(Boolean).join(' · '),
        page: 'eqa', to: '/eqa?view=lich&schedule=' + encodeURIComponent(id), label: 'Mở lịch ngoại kiểm',
      };
    }
    case 'lot': {
      const { lotId, lot, level, count, days } = row.item;
      return {
        title: 'Lô ' + (lot || '?') + ' · M' + level,
        status: days < 0 ? 'Đã hết hạn ' + -days + ' ngày' : days === 0 ? 'Đến hạn hôm nay' : 'Còn ' + days + ' ngày',
        meta: count + ' xét nghiệm',
        page: 'manage', to: '/manage', state: { tab: 'lots', lotId }, label: 'Xem lô',
      };
    }
  }
}

function WorkRow({ row, urgent, primary }: { row: DashboardWorkItem; urgent: boolean; primary: boolean }) {
  const { title, status, meta, label, page, to, state } = workDetails(row);
  const allowed = useAuthStore(s => canUserAccessPage(page, s.user));
  return <div className={'shift-item ' + (urgent ? 'rej' : 'warn')}>
    <span className="dash-work-icon">
      <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
        <path d={paths[row.kind]} />
      </svg>
    </span>
    <div className="dash-work-copy">
      <b>{title}</b>
      <div className="meta"><span>{status}</span>{meta && ' · ' + meta}</div>
    </div>
    {allowed && <Link className={primary && urgent ? 'btn teal sm' : 'btn ghost sm'} to={to} state={state}>{label}</Link>}
  </div>;
}

interface ShiftWorkProps extends WorkProps {
  error: string;
  retry: () => void;
  open: boolean;
  onClose: () => void;
}

export function ShiftWork({ work, open, onOpen, onClose, loading, error, retry }: ShiftWorkProps) {
  const notice = error ? <div className="dash-split dash-work-error" role="alert">
    <b>{error}</b>
    <button type="button" className="btn ghost sm" disabled={loading} onClick={retry}>Thử lại</button>
  </div> : loading ? <div className="hint" role="status">Đang cập nhật công việc…</div> : null;
  const empty = !work.count && !notice;
  const emptyMessage = <EmptyState size="compact">
    <span className="dash-work-message">Không có công việc cần xử lý hoặc theo dõi.</span>
  </EmptyState>;
  const all = <button type="button" className="btn ghost sm" aria-haspopup="dialog" onClick={onOpen}>Xem tất cả</button>;
  const draw = (row: DashboardWorkItem, index: number, urgent: boolean) =>
    <WorkRow key={row.key} row={row} urgent={urgent} primary={index === 0} />;
  return <>
    <section className="panel dash-work" aria-label="Cần xử lý / Theo dõi">
      <div className="panel-head">
        <h2 className="panel-title">Công việc trong ca</h2>
        {(work.count > 0 || empty) && <div className="dash-work-counts" aria-live="polite" aria-atomic="true">
          <span data-tone={work.urgent.length ? 'rej' : undefined}>{work.urgent.length} cần xử lý</span>
          <span data-tone={work.watch.length ? 'warn' : undefined}>{work.watch.length} theo dõi</span>
        </div>}
        {work.count > 0 && all}
      </div>
      {empty ? emptyMessage : <div className="dash-list">{notice}{work.preview.map((row, i) => draw(row, i, i < work.urgent.length))}</div>}
    </section>
    {open && <Modal placement="right" title="Công việc trong ca" subtitle={work.count + ' công việc'} onClose={onClose} guardUnsaved={false}>
      {notice}
      {empty && emptyMessage}
      {([['Cần xử lý', work.urgent], ['Theo dõi', work.watch]] as const).map(([heading, rows]) => rows.length > 0 &&
        <section key={heading} className="dash-work-group">
          <h3>{heading} · {rows.length}</h3>
          <div className="dash-list">{rows.map((row, i) => draw(row, i, rows === work.urgent))}</div>
        </section>)}
    </Modal>}
  </>;
}
