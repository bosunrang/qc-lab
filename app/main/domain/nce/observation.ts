import type { NceObservation } from '../../../shared/qc-api';
import { sha256Hex } from '../sha256';

// Ngày hoàn thành không ghi giờ, chỉ tính lần chạy đủ mức từ ngày kế tiếp.
export function observationAt(data: NceObservation | undefined, date: string, due: string) {
  const early = !!due && date < due;
  const tests = (data?.tests ?? []).map(test => ({ ...test, runs: test.runs.filter(r => r.date <= date) }));
  const days = data && date ? Math.max(0, (Date.parse(date) - Date.parse(data.from)) / 86400000) : 0;
  const counts = tests.map(t => t.runs.filter(r => r.complete).length);
  const gaps = tests.filter((_t, i) => !counts[i]).map(t => t.id);
  const rejected = tests.reduce((sum, t) => sum + t.runs.filter(r => r.rejected).length, 0);
  const later = data?.tests.some(t => t.runs.some(r => r.rejected && r.date > date));
  const needsReason = early || counts.includes(0) || rejected > 0;
  const summary = [data && `${days} ngày theo dõi`, ...tests.map((t, i) => `${t.name} · ${counts[i]} lần QC đủ mức`),
    tests.length && `${rejected} lần bị loại`, early && 'Trước ngày dự kiến'].filter(Boolean).join(' · ');
  // Lần QC đạt nhập thêm không làm sai kết luận đã ký. Chỉ khoá các lần bị
  // loại, xét nghiệm thiếu dữ liệu được đối chiếu riêng qua `gaps`.
  const key = sha256Hex(JSON.stringify([data?.from, due, date, tests.map(t => [t.id, t.runs.filter(r => r.rejected)])]));
  return { needsReason, summary, key, later, gaps };
}
