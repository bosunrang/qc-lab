// Lịch sao lưu tự động hằng ngày trên máy chính. Main tạo tệp và mở hộp thoại
// chọn thư mục; ở đây chỉ sửa lịch và xem lần chạy gần nhất.
import { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { AUTO_BACKUP_KEEP } from '../../../main/domain/auto-backup';
import type { AutoBackupStatus } from '../../../shared/qc-api';
import { backupStatusText } from '../../lib/backup-status';
import { useSettingsStore } from '../../store/settings-store';
import { errorDialog } from '../../state/dialog-store';
import { showToast } from '../../state/toast-store';

type Schedule = Pick<AutoBackupStatus, 'enabled' | 'hour' | 'keep'>;

export function AutoBackupPanel() {
  const status = useSettingsStore((s) => s.autoBackup);
  const { saveAutoBackup, chooseAutoBackupFolder, runAutoBackup } = useSettingsStore.getState();
  // Phần đang sửa giữ riêng, để lần sao lưu vừa xong không ghi đè.
  const [draft, setDraft] = useState<Partial<Schedule>>({});
  const [running, setRunning] = useState(false);
  const { state } = useLocation();
  const ready = !!status;
  useEffect(() => {
    if (ready && state?.focus === 'backup') document.getElementById('autoBackupEnabled')?.scrollIntoView({block:'center'});
  }, [ready, state]);
  if (!status) return null;
  const { enabled, hour, keep } = { ...status, ...draft };
  const change = (patch: Partial<Schedule>) => setDraft((current) => ({ ...current, ...patch }));

  async function save() {
    const result = await saveAutoBackup({ enabled, hour, keep });
    if (!result.ok) { await errorDialog(result.error.message); return; }
    setDraft({});
    showToast('Đã lưu lịch sao lưu.');
  }
  async function chooseFolder() {
    const result = await chooseAutoBackupFolder();
    if (!result.ok) await errorDialog(result.error.message);
    else if (result.data) showToast('Đã đổi thư mục sao lưu.');
  }
  async function run() {
    setRunning(true);
    const result = await runAutoBackup().finally(() => setRunning(false));
    if (!result.ok) { await errorDialog(result.error.message, { title: 'Chưa sao lưu được' }); return; }
    showToast('Đã sao lưu xong.');
  }

  return (
    <div className="panel">
      <h2 className="panel-title">Sao lưu tự động</h2>
      <div className="settings-fields settings-backup-fields">
        <div className="field">
          <label htmlFor="autoBackupEnabled">Lịch chạy</label>
          <select id="autoBackupEnabled" value={enabled ? 'daily' : 'off'} onChange={(e) => change({ enabled: e.target.value === 'daily' })}>
            <option value="daily">Mỗi ngày</option>
            <option value="off">Tắt</option>
          </select>
        </div>
        <div className="field">
          <label htmlFor="autoBackupHour">Giờ chạy</label>
          <select id="autoBackupHour" value={hour} disabled={!enabled} onChange={(e) => change({ hour: Number(e.target.value) })}>
            {Array.from({ length: 24 }, (_, value) => <option key={value} value={value}>{`${String(value).padStart(2, '0')}:00`}</option>)}
          </select>
        </div>
        <div className="field settings-backup-keep">
          <label htmlFor="autoBackupKeep">Số bản giữ lại</label>
          <select id="autoBackupKeep" value={keep} disabled={!enabled} onChange={(e) => change({ keep: Number(e.target.value) })}>
            {AUTO_BACKUP_KEEP.map((value) => <option key={value} value={value}>{value} bản</option>)}
          </select>
        </div>
        <div className="field settings-wide">
          <label htmlFor="autoBackupFolder">Thư mục lưu</label>
          <input id="autoBackupFolder" readOnly value={status.folder} title={status.folder} />
        </div>
        <div className={`alert settings-wide${status.failure ? ' rej' : status.lastAt ? ' ok' : ''}`} role="status">
          {status.failure ? `Lần sao lưu gần nhất bị lỗi: ${status.failure} ` : ''}{backupStatusText(status.lastAt)}
        </div>
      </div>
      <div className="settings-panel-actions">
        <button type="button" className="btn teal" onClick={() => void save()}>Lưu lịch sao lưu</button>
        <button type="button" className="btn ghost" onClick={() => void chooseFolder()}>Chọn thư mục</button>
        <button type="button" className="btn ghost" disabled={running} onClick={() => void run()}>{running ? 'Đang sao lưu…' : 'Sao lưu ngay'}</button>
      </div>
    </div>
  );
}
