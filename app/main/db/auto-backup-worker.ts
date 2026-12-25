// Tiến trình phụ (Electron `utilityProcess`) tạo bản sao lưu tự động bằng kết
// nối chỉ đọc riêng, để main không đứng khi CSDL lớn hoặc ổ mạng chậm.
import { createAutoBackupFile, type AutoBackupRequest } from './auto-backup-file';

process.parentPort.on('message', (event: { data: AutoBackupRequest }) => {
  void createAutoBackupFile(event.data).then((result) => process.parentPort.postMessage(result));
});
