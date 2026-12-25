// Nội dung và phạm vi dùng chung cho bản in PDF và tệp Excel của biên bản tháng.
import type { QcMonthlyReviewData, QcMonthlyReviewSignedCopy } from '../../shared/qc-api';
import { isReviewNceOpen, reviewPointTotals } from '../../main/domain/monthly-review';
import { NCE_STATUS_LABEL } from '../../main/domain/nce/labels';
import type { PrintIdentity } from './print-document';

export const fixed = (value: number | null | undefined, digits: number) => (value == null || !Number.isFinite(value) ? '—' : value.toFixed(digits));
export const monthLabel = (ym: string) => `${ym.slice(5, 7)}/${ym.slice(0, 4)}`;
const reviewDateTime = new Intl.DateTimeFormat('vi-VN', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Asia/Ho_Chi_Minh' });
export function dateTimeText(iso: string): string {
  const time = Date.parse(iso);
  return Number.isFinite(time) ? reviewDateTime.format(time) : '';
}

export const nceStatusText = (status: string) => (NCE_STATUS_LABEL as Record<string, string>)[status] || status;

export const REVIEW_HEADERS = ['Máy', 'Xét nghiệm', 'Mức', 'Lô', 'n', 'Dùng TK', 'Bị loại', 'Mean', 'SD', 'CV%', 'Mean đích', 'CV đích %', 'Dịch (SD)', 'Bias %', 'Huỷ'];
export const REVIEW_TITLE = 'Biên bản xem xét dữ liệu nội kiểm';
export const REVIEW_NOTE = 'Mean, SD, CV tính trên kết quả dùng thống kê (không thuộc lần chạy bị loại). Dịch (SD) = (Mean − Mean đích) / SD đích. * Đã đổi đích trong tháng. Dịch và Bias so với đích cuối của nhóm.';
export const NO_REVIEW_NCE = 'Không có hồ sơ NCE nào có lần chạy trong tháng.';
export const NO_REVIEW_RESULTS = 'Không có kết quả QC trong tháng.';
export const NO_REVIEW_CONCLUSION = 'Chưa có kết luận xem xét.';
export const MISSING_REVIEW_IDENTITY = 'Lần ký này chưa lưu thông tin đơn vị và mẫu biểu. Bản in chỉ dùng nội dung đã lưu.';
type ReviewExportData = QcMonthlyReviewData & { machineLabel?: string; missingMachineDetails?: boolean };
export type MonthlyReviewDocument = { data: ReviewExportData } & (
  | Omit<QcMonthlyReviewSignedCopy, 'data'>
  | { identity: PrintIdentity; signature?: undefined }
);

export const machineLabel = (machine: string) => machine || 'Chưa xác định máy';
export const MISSING_MACHINE_DETAILS = 'Biên bản chưa lưu riêng số lần chạy bị loại, hồ sơ NCE và việc còn tồn theo máy. Xem bản tất cả máy để đối chiếu.';

/** Lọc ngay trên dữ liệu được xuất, kể cả khi lần ký cũ khác bảng đang xem. */
export function reviewForMachine(data: QcMonthlyReviewData, machine: string | null, machineId?: string): ReviewExportData {
  if (machine === null) return data;
  if (machineId !== undefined && data.rows.some(row => row.instrument_id === undefined)) {
    throw new Error('Bản ký cũ chưa lưu mã máy. Hãy chọn Tất cả máy để đối chiếu tên và lô lịch sử.');
  }
  const matches = (item: { instrument_id?: string; instrument_name?: string }) =>
    machineId !== undefined ? item.instrument_id === machineId : item.instrument_name === machine;
  const rows = data.rows.filter(matches);
  const summary = data.machine_summaries?.find(matches);
  const nce = data.nce.filter(matches);
  const pending_runs = data.pending_runs?.filter(matches);
  if (!rows.length && !nce.length && !pending_runs?.length) {
    throw new Error(`Biên bản này không có số liệu của máy “${machineLabel(machine)}”. Hãy chọn máy khác hoặc Tất cả máy.`);
  }
  return {
    ym: data.ym, rows, nce, pending_runs, open_items: summary?.open_items ?? '',
    totals: {
      ...reviewPointTotals(rows), rejected_runs: summary?.rejected_runs ?? 0,
      nce: nce.length, nce_open: nce.filter(isReviewNceOpen).length,
    },
    machineLabel: machineLabel(rows[0]?.instrument_name ?? nce[0]?.instrument_name ?? pending_runs?.[0]?.instrument_name ?? machine), missingMachineDetails: !summary,
  };
}

/** Bản ký cũ chỉ có phần tóm tắt. Không tra ngược từ danh mục hiện tại. */
export function pendingRunDetails(data: ReviewExportData) {
  return (data.pending_runs ?? []).map(run => [run.instrument_name, run.test_name, run.date.split('-').reverse().join('/'), run.run_id].join(' · '));
}

export function reviewSubtitle(data: ReviewExportData, signed: boolean) {
  const scope = data.machineLabel ? ' · ' + data.machineLabel : '';
  const status = signed ? (scope ? 'Trích từ biên bản đã ký' : 'Bản đã ký') : 'Bản chưa ký';
  return `Tháng ${monthLabel(data.ym)}${scope} · ${status}`;
}

export const conclusionTitle = (data: ReviewExportData) => data.machineLabel ? 'Kết luận xem xét toàn tháng (tất cả máy)' : 'Kết luận xem xét';

export function totalsText(review: ReviewExportData): string {
  const t = review.totals;
  if (review.missingMachineDetails) return `${t.points} kết quả · ${t.accepted} dùng thống kê · ${t.rejected} điểm bị loại · ${t.voided} điểm huỷ`;
  return `${t.points} kết quả · ${t.accepted} dùng thống kê · ${t.rejected_runs} lần chạy bị loại · ${t.voided} điểm huỷ${t.voided_rejected ? ` (${t.voided_rejected} thuộc lần chạy bị loại)` : ''} · ${t.nce} hồ sơ NCE, ${t.nce_open} chưa đóng`;
}
