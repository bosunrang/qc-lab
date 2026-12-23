import type { PrintIdentity } from '../../lib/print-document';
import type { Movement } from './Shared';

export const controlKinds = ['Thuốc thử', 'Nguồn hàng', 'Khác'] as const;

export interface ControlOptions {
  room: string;
  kind: typeof controlKinds[number] | '';
  operator: string;
  useIssueDate: boolean;
  notes: ReadonlyMap<string, string>;
}

// Giữ từng dòng phiếu riêng kể cả khi trùng số lô. Phiếu đã bị thay thế,
// xoá hoặc đảo có thể xuất hiện khi tra cứu nhưng không được đưa vào sổ.
export function controlEntries(entries: Movement[], reversed: ReadonlySet<string | null>) {
  return entries.filter(({ voucher }) => voucher.kind === 'out' && !reversed.has(voucher.id));
}

const excelDay = (day: string) => day ? new Date(day + 'T00:00:00Z') : null;

// Hai định dạng dùng chung thứ tự chín cột và số thứ tự sau khi chọn.
// Chỉ lấy ngày xuất làm ngày mở hộp khi người lập sổ chủ động chọn.
export function makeControlReport(identity: Pick<PrintIdentity, 'labName' | 'labDept' | 'form'>, entries: Movement[], options: ControlOptions) {
  const department = identity.labDept.trim();
  const { formCode, version, effectiveDate } = identity.form;
  const control = ['Mã tài liệu: ' + formCode, 'Phiên bản: ' + version];
  if (effectiveDate) control.push('Ngày hiệu lực: ' + effectiveDate.split('-').reverse().join('/'));
  return {
    caption: 'Biểu mẫu QT sử dụng dịch vụ, hàng cung cấp',
    control,
    title: 'SỔ KIỂM SOÁT HOÁ CHẤT SINH PHẨM/VTTH',
    facility: identity.labName.trim(),
    department: department || 'KHOA XÉT NGHIỆM',
    room: options.room.trim() || '........................',
    kinds: controlKinds.map(label => ({ label, checked: options.kind === label })),
    headers: ['STT','Tên mặt hàng','Mã số đợt / số lô','Ngày đưa vào sử dụng (Ngày mở nắp hộp)',
      'Ngày hết hạn','Kết quả QC','Người thực hiện','Ngày kết thúc sử dụng','Ghi chú'],
    rows: entries.map(({ voucher, line, lot }, i) => [
      i + 1, line.item_name, lot.lot, options.useIssueDate ? excelDay(voucher.day) : null,
      excelDay(lot.expiry), '', options.operator.trim(), '', options.notes.get(line.id)?.trim() || '',
    ]),
  };
}

export type ControlReport = ReturnType<typeof makeControlReport>;
