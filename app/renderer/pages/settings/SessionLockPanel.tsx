// Thời gian tự khoá phiên khi không thao tác; dùng chung cho máy chính và máy trạm.
import { useState } from 'react';
import { SESSION_LOCK_MINUTES } from '../../../main/domain/session-lock';
import { useSettingsStore } from '../../store/settings-store';
import { errorDialog } from '../../state/dialog-store';
import { showToast } from '../../state/toast-store';

export function SessionLockPanel() {
  const saved = useSettingsStore((s) => s.lockMinutes);
  const save = useSettingsStore((s) => s.saveLockMinutes);
  // Phần đang sửa giữ riêng, để lần làm mới nền không ghi đè.
  const [draft, setDraft] = useState<number | null>(null);
  if (saved === null) return null;
  const minutes = draft ?? saved;

  async function submit() {
    const result = await save(minutes);
    if (!result.ok) { await errorDialog(result.error.message); return; }
    setDraft(null);
    showToast('Đã lưu thời gian tự khoá.');
  }

  return (
    <div className="panel">
      <h2 className="panel-title">Tự khoá phiên</h2>
      <div className="settings-nce-fields">
        <div className="field settings-nce-wide">
          <label htmlFor="lockMinutes">Khoá khi không thao tác</label>
          <select id="lockMinutes" value={minutes} onChange={(e) => setDraft(Number(e.target.value))}>
            {SESSION_LOCK_MINUTES.map((value) => <option key={value} value={value}>{value ? `Sau ${value} phút` : 'Không tự khoá'}</option>)}
          </select>
        </div>
      </div>
      <div className="settings-panel-actions"><button type="button" className="btn teal" onClick={() => void submit()}>Lưu thời gian khoá</button></div>
    </div>
  );
}
