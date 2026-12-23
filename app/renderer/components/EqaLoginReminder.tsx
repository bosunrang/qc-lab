import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import type { EqaScheduleRow, PublicUser } from '../../shared/qc-api';
import { needsLoginReminder } from '../../main/domain/eqa/schedule';
import { vnDate } from '../lib/format';
import { isAdmin } from '../lib/permissions';
import { useStoreInvalidation } from '../lib/useStoreInvalidation';
import { showToast } from '../state/toast-store';
import { Modal } from './Modal';

/** Một lần nhận cho cả phiên, kể cả khi React chạy lại hiệu ứng khởi tạo.
 * Máy chủ kiểm tra ngày đã nhắc cho cùng tài khoản trên các máy trạm. */
export function EqaLoginReminder({ user }: { user: PublicUser }) {
  const navigate = useNavigate();
  const [rows, setRows] = useState<EqaScheduleRow[]>([]);
  const request = useRef<ReturnType<typeof window.qcApi.claimEqaReminders> | null>(null);
  const revision = useRef(0);
  const cancelRefresh = useCallback(() => { revision.current++; }, []);
  useEffect(() => {
    let active = true;
    const failed = () => {
      if (active) showToast('Không tải được nhắc hạn ngoại kiểm. Vui lòng kiểm tra trong Lịch.', 'warn');
    };
    request.current ??= window.qcApi.claimEqaReminders();
    void request.current.then(result => {
      if (!active) return;
      if (result.ok) setRows(result.data);
      else failed();
    }, failed);
    return () => { active = false; cancelRefresh(); };
  }, [cancelRefresh]);

  // Chỉ cập nhật những đợt đang nhắc khi máy khác nộp, đổi hạn hoặc đổi phân công.
  useStoreInvalidation(['eqa_schedule', 'eqa_rounds'], undefined, async () => {
    if (!rows.length) return;
    const current = ++revision.current;
    try {
      const schedule = await window.qcApi.listEqaSchedule();
      if (current !== revision.current) return;
      const ids = new Set(rows.map(row => row.id));
      setRows(schedule.filter(row => ids.has(row.id) && needsLoginReminder(row, user.id, isAdmin(user.role))));
    } catch {
      if (current === revision.current) showToast('Chưa cập nhật được danh sách nhắc hạn ngoại kiểm.', 'warn');
    }
  });

  if (!rows.length) return null;
  function close() {
    cancelRefresh();
    setRows([]);
  }
  function openSchedule(id: string) {
    close();
    navigate(`/eqa?view=lich&schedule=${encodeURIComponent(id)}`);
  }

  return <Modal title="Nhắc hạn nộp kết quả ngoại kiểm" size="lg" onClose={close}
    footer={<>
      <button type="button" className="btn ghost" onClick={close}>Đóng</button>
      <button type="button" className="btn teal" onClick={() => openSchedule(rows[0].id)}>Mở lịch ngoại kiểm</button>
    </>}>
    <div className="eqa-table-wrap eqa-reminder-list">
      <table className="eqa-table eqa-center-rest" aria-label="Các đợt ngoại kiểm cần nộp">
        <thead><tr><th>Chương trình</th><th>Đợt</th><th>Hạn nộp</th><th>Trạng thái</th></tr></thead>
        <tbody>{rows.map(row => {
          const remaining = row.instruments.filter(machine => !machine.submitted_at && !machine.reported);
          const days = row.days_left;
          return <tr key={row.id}>
            <td className="eqa-wrap">
              <button type="button" className="eqa-test-link" onClick={() => openSchedule(row.id)}
                title={`Mở lịch ${row.round}/${row.year}`}>{row.program_name}</button>
              {remaining.length > 0 && <span className="eqa-sub">Chưa nộp · {remaining.map(machine => machine.instrument_name).join(', ')}</span>}
            </td>
            <td>{row.round}/{row.year}{row.sample_type && <span className="eqa-sub">{row.sample_type}</span>}</td>
            <td className="num">{vnDate(row.due_date)}</td>
            <td>
              <span className={`tag ${days < 0 ? 'rej' : 'warn'}`} data-due={days < 0 ? 'overdue' : days === 0 ? 'today' : 'soon'}>
                {days < 0 ? `Quá ${-days} ngày` : days === 0 ? 'Hôm nay' : `Còn ${days} ngày`}
              </span>
            </td>
          </tr>;
        })}</tbody>
      </table>
    </div>
  </Modal>;
}
