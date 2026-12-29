import { dialog, safeStorage, type BrowserWindow } from 'electron';
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { createRecovery, profileStatus, readRecovery, stageProtection } from './db/protected-profile';
import { auditCheckpointProblem } from './db/transaction';
import type { Db } from './db/sqlite-like';
import { requireAdmin, type Actor, type IpcResult } from './ipc/shared';
import { writeCommand } from './ipc/write-command';

const title = 'Bảo vệ dữ liệu QC Lab';
const filters = [{ name: 'Khoá khôi phục QC Lab', extensions: ['qckey'] }];

/** Chỉ gọi từ khay hệ thống. Khoá và đường dẫn tệp khoá không đi qua IPC của giao diện. */
export async function protectionDialog(win: BrowserWindow, db: Db, dir: string, current: () => Actor): Promise<IpcResult<boolean>> {
  const actor = current();
  const denied = requireAdmin(actor);
  if (denied) return denied;
  const status = profileStatus(dir);
  if (status !== 'plain') {
    await dialog.showMessageBox(win, { title, message: status === 'active' ? 'Dữ liệu và bản sao mới đang được mã hoá.' : 'Đang chờ khởi động lại để mã hoá.',
      detail: 'Giữ khoá khôi phục ngoại tuyến. Tệp gốc và các bản sao cũ chưa được mã hoá, cần bảo quản riêng.' });
    return { ok: true, data: false };
  }
  const choice = await dialog.showMessageBox(win, { type: 'question', title, message: 'Chuẩn bị mã hoá dữ liệu trên máy chính và các bản sao mới',
    detail: 'Khoá khôi phục cho phép mở bản sao trên máy khác. Hãy lưu trên thiết bị riêng, không gửi kèm bản sao. Chọn khoá có sẵn khi khôi phục trên máy mới.',
    buttons: ['Tạo khoá mới…', 'Dùng khoá có sẵn…', 'Huỷ'], defaultId: 2, cancelId: 2 });
  if (choice.response === 2) return { ok: true, data: false };
  let created: Buffer | undefined;
  if (choice.response === 0) {
    const target = await dialog.showSaveDialog(win, { title: 'Lưu khoá trên thiết bị riêng', filters, defaultPath: 'QC-Lab.qckey' });
    if (target.canceled || !target.filePath) return { ok: true, data: false };
    created = createRecovery(dir, target.filePath);
  }
  const picked = await dialog.showOpenDialog(win, { title: created ? 'Chọn lại tệp khoá vừa lưu để xác nhận' : 'Chọn khoá khôi phục của đơn vị', filters, properties: ['openFile'] });
  if (picked.canceled) return { ok: true, data: false };
  const key = readRecovery(picked.filePaths[0]);
  if (created && !created.equals(key)) throw new Error('Khoá đã chọn không khớp với khoá vừa tạo.');
  const confirm = await dialog.showMessageBox(win, { type: 'warning', title, message: 'Bật bảo vệ vào lần khởi động tiếp theo?',
    detail: 'Đảm bảo đã cất khoá và có bản sao dự phòng. Thoát hẳn QC Lab sau khi các máy trạm ngừng ghi. Ứng dụng sẽ tạo tệp mã hoá mới và giữ tệp gốc. Không mở lại bằng phiên bản cũ. Các máy dùng chung Firebase cần cùng khoá. Bản Excel, PDF và CSV vẫn là tệp thường.',
    buttons: ['Bật bảo vệ', 'Huỷ'], defaultId: 1, cancelId: 1 });
  if (confirm.response !== 0) return { ok: true, data: false };
  const fresh = current();
  if (fresh.userId !== actor.userId) throw new Error('Phiên đã thay đổi. Hãy thực hiện lại.');
  const enable = writeCommand(db, 'stageProtection', 'admin', (w): IpcResult<boolean> => {
    const issue = auditCheckpointProblem(db);
    if (issue) return { ok: false, error: { code: 'audit-integrity', message: issue } };
    let staged = false;
    try {
      w.commit(tx => {
        stageProtection(dir, key, safeStorage);
        staged = true;
        tx.audit('Bật bảo vệ dữ liệu', 'Đã xác nhận khoá khôi phục. Chờ chuyển đổi khi khởi động lại.', 'QC Lab');
        tx.changed(['activity']);
      });
    } catch (error) {
      if (staged) rmSync(join(dir, 'qc-protection-v1.bin.pending'), { force: true });
      throw error;
    }
    return { ok: true, data: true };
  });
  return enable(fresh);
}
