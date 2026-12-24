export function backupStatusText(lastBackupAt?: string | null): string {
  if (!lastBackupAt) return 'Chưa sao lưu trên máy này.';
  const at = new Date(lastBackupAt);
  if (!Number.isFinite(at.getTime())) return 'Chưa xác định được thời điểm sao lưu.';
  return 'Sao lưu gần nhất: ' + at.toLocaleString('vi-VN', {
    day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit',
    hourCycle: 'h23', timeZone: 'Asia/Ho_Chi_Minh',
  }) + ' (giờ Việt Nam).';
}
