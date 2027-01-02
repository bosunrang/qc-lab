// Quy tắc của sao lưu tự động hằng ngày: giờ chạy, số bản giữ lại, tên tệp và
// bản nào được dọn. Hàm thuần, không đụng đĩa hay CSDL.

export const AUTO_BACKUP_KEEP = [7, 14, 30, 60] as const;

export interface AutoBackupConfig {
  enabled: boolean;
  /** Giờ chạy trong ngày theo giờ của máy chính, 0–23. */
  hour: number;
  /** Số bản mới nhất được giữ. */
  keep: number;
  /** Thư mục đã chọn; chuỗi rỗng là thư mục mặc định cạnh dữ liệu. */
  folder: string;
}

export const DEFAULT_AUTO_BACKUP: AutoBackupConfig = { enabled: true, hour: 17, keep: 14, folder: '' };

/** Đọc cấu hình đã lưu; trường thiếu hoặc sai trở về mặc định. */
export function parseAutoBackupConfig(raw: unknown): AutoBackupConfig {
  const value = (raw && typeof raw === 'object' ? raw : {}) as Partial<Record<keyof AutoBackupConfig, unknown>>;
  return {
    enabled: typeof value.enabled === 'boolean' ? value.enabled : DEFAULT_AUTO_BACKUP.enabled,
    hour: validHour(value.hour) ? value.hour : DEFAULT_AUTO_BACKUP.hour,
    keep: validKeep(value.keep) ? value.keep : DEFAULT_AUTO_BACKUP.keep,
    folder: typeof value.folder === 'string' ? value.folder : '',
  };
}

export function validHour(value: unknown): value is number {
  return Number.isInteger(value) && (value as number) >= 0 && (value as number) <= 23;
}
export function validKeep(value: unknown): value is number {
  return (AUTO_BACKUP_KEEP as readonly unknown[]).includes(value);
}

/** Đến hạn khi chưa có bản nào kể từ giờ hẹn gần nhất đã qua. Máy tắt đúng giờ
 * hẹn thì lần mở kế tiếp chạy bù. Mốc nằm ở tương lai (đồng hồ từng bị sai)
 * không được chặn sao lưu. */
export function autoBackupDue(config: AutoBackupConfig, lastAt: string | null, now: Date): boolean {
  if (!config.enabled) return false;
  const last = lastAt ? Date.parse(lastAt) : NaN;
  if (!Number.isFinite(last) || last > now.getTime()) return true;
  const scheduled = new Date(now.getFullYear(), now.getMonth(), now.getDate(), config.hour);
  if (scheduled > now) scheduled.setDate(scheduled.getDate() - 1);
  return last < scheduled.getTime();
}

/** Phần đầu tên tệp nhận diện nguồn ghi, vì nhiều máy có thể dùng chung một thư
 * mục mạng. Tên máy bỏ dấu và ký tự lạ xong vẫn có thể trùng nhau, nên kèm
 * `sourceId`. Vẫn giữ tên máy trong điều kiện: Windows cài từ cùng một ảnh đĩa
 * có thể trùng mã máy. Đổi tên máy thì bản mang tên cũ được để nguyên. */
export function autoBackupPrefix(host: string, sourceId: string): string {
  const name = host.normalize('NFD').replace(/[^A-Za-z0-9-]+/g, '').slice(0, 40) || 'may-chinh';
  return `qclab-tu-dong-${name}-${sourceId}-`;
}

export function autoBackupFileName(prefix: string, now: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${prefix}${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}.sqlite`;
}

/** Các bản của nguồn này, cũ trước mới sau. Chỉ nhận đúng mẫu tên do sao lưu tự
 * động đặt, không bao giờ chạm vào tệp khác trong thư mục. */
function ownBackups(names: readonly string[], prefix: string): string[] {
  return names.filter((name) => name.startsWith(prefix) && /^\d{8}-\d{6}\.sqlite$/.test(name.slice(prefix.length))).sort();
}

/** Các bản cũ cần dọn sau khi vừa tạo `created`. Bản mang ngày sau `created` là
 * do đồng hồ từng sai: không biết bản nào mới hơn nên để nguyên, và không tính
 * vào số bản giữ lại để bản vừa tạo không bị dọn. */
export function autoBackupsToRemove(names: readonly string[], prefix: string, keep: number, created: string): string[] {
  return ownBackups(names, prefix).filter((name) => name <= created).slice(0, -keep);
}

/** Bản mới nhất mang ngày sau `created`; `null` khi đồng hồ không lùi. */
export function backupAheadOf(names: readonly string[], prefix: string, created: string): string | null {
  const latest = ownBackups(names, prefix).at(-1);
  return latest && latest > created ? latest : null;
}

/** Tệp chép dở của lần chạy trước bị ngắt. Mỗi nguồn chỉ chạy một lượt tại một
 * thời điểm, nên tệp dở của chính nguồn lúc bắt đầu lượt mới là tệp bỏ lại. */
export function abandonedPartials(names: readonly string[], prefix: string): string[] {
  return names.filter((name) => name.startsWith(prefix) && /^\d{8}-\d{6}\.sqlite\.[0-9a-f]{8}\.partial$/.test(name.slice(prefix.length)));
}
