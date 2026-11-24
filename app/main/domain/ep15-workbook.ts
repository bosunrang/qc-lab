import type { MethodPlan, MethodRun } from '../../shared/qc-api';
import { blankEp15Runs, EP15_REPS, EP15_RUNS } from './ep15';
import { Ep15InputError, isEp15Date, parseEp15Runs } from './ep15-input';

export const EP15_SHEET = 'EP15-v1';
export const EP15_HEADERS = ['Ngày chạy', 'Phiên', 'Mức', 'Mã mẫu', 'Lần lặp', 'Giá trị', 'Đơn vị', 'QC phiên', 'Ghi chú phiên'];
export const EP15_WORKBOOK_MAX = 256 * 1024;

// Kiểm cả kích thước khai báo và lượng dữ liệu giải nén thực tế trước khi giao cho ExcelJS.
async function checkedWorkbookBytes(content: string): Promise<Uint8Array<ArrayBuffer>> {
  if (content.length > Math.ceil(EP15_WORKBOOK_MAX / 3) * 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(content) || content.length % 4) {
    throw new Ep15InputError('Tệp Excel phải có dung lượng tối đa 256 KB.');
  }
  const bytes = Uint8Array.from(atob(content), (character) => character.charCodeAt(0));
  const view = new DataView(bytes.buffer);
  const invalid = () => new Ep15InputError('Tệp Excel không đúng định dạng XLSX hoặc vượt giới hạn giải nén.');
  if (bytes.length > EP15_WORKBOOK_MAX || bytes.length < 22) throw invalid();
  let end = bytes.length - 22;
  while (end >= Math.max(0, bytes.length - 65557) && view.getUint32(end, true) !== 0x06054b50) end--;
  if (end < Math.max(0, bytes.length - 65557) || view.getUint16(end + 4, true) || view.getUint16(end + 6, true) ||
    end + 22 + view.getUint16(end + 20, true) !== bytes.length) throw invalid();
  const count = view.getUint16(end + 10, true);
  if (!count || count > 64 || view.getUint16(end + 8, true) !== count) throw invalid();
  let offset = view.getUint32(end + 16, true);
  if (offset + view.getUint32(end + 12, true) !== end) throw invalid();
  const directory = offset;
  let size = 0;
  const names = new Set<string>();
  const decoder = new TextDecoder();
  for (let i = 0; i < count; i++) {
    if (offset + 46 > end || view.getUint32(offset, true) !== 0x02014b50) throw invalid();
    const length = view.getUint16(offset + 28, true);
    const next = offset + 46 + length + view.getUint16(offset + 30, true) + view.getUint16(offset + 32, true);
    const local = view.getUint32(offset + 42, true);
    const method = view.getUint16(offset + 10, true);
    if (!length || next > end || local + 30 > directory || view.getUint32(local, true) !== 0x04034b50 ||
      view.getUint16(local + 8, true) !== method || (view.getUint16(offset + 8, true) & 1) !== 0) throw invalid();
    const start = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
    const unpacked = view.getUint32(offset + 24, true);
    const packed = view.getUint32(offset + 20, true);
    size += unpacked;
    if (size > 4 * 1024 * 1024 || start + packed > directory || (method !== 0 && method !== 8) ||
      (method === 0 && unpacked !== packed)) throw invalid();
    if (method === 8 && !(await matchesUnpackedSize(bytes.subarray(start, start + packed), unpacked))) throw invalid();
    const name = decoder.decode(bytes.subarray(offset + 46, offset + 46 + length));
    if (names.has(name)) throw invalid();
    names.add(name);
    offset = next;
  }
  if (offset !== end || !names.has('xl/workbook.xml')) throw invalid();
  return bytes;
}

async function matchesUnpackedSize(compressed: Uint8Array<ArrayBuffer>, expected: number): Promise<boolean> {
  try {
    const reader = new Blob([compressed]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
    let count = 0;
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) return count === expected;
      count += chunk.value.byteLength;
      if (count > expected) {
        await reader.cancel();
        return false;
      }
    }
  } catch {
    return false;
  }
}

function cellText(value: unknown): string {
  if (value == null) return '';
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  if (typeof value === 'number' || typeof value === 'string') return String(value).trim();
  throw new Ep15InputError('Chỉ nhập giá trị, không dùng công thức hoặc liên kết.');
}

export async function parseEp15Workbook(content: string, plan: MethodPlan, unit: string): Promise<MethodRun[]> {
  const bytes = await checkedWorkbookBytes(content);
  const { default: ExcelJS } = await import('exceljs');
  const workbook = new ExcelJS.Workbook();
  try {
    await workbook.xlsx.load(bytes.buffer);
  } catch {
    throw new Ep15InputError('Không đọc được tệp Excel. Hãy dùng mẫu EP15 tải từ QC Lab.');
  }
  const sheet = workbook.getWorksheet(EP15_SHEET);
  if (!sheet || sheet.rowCount > 100 || workbook.worksheets.length !== 1 ||
    !EP15_HEADERS.every((header, index) => sheet.getRow(1).getCell(index + 1).value === header)) {
    throw new Ep15InputError('Dùng đúng trang tính và tiêu đề trong mẫu ' + EP15_SHEET + '.');
  }
  const levelCount = plan.levels.length;
  const runs = blankEp15Runs(levelCount);
  const cells = new Set<string>();
  const errors: string[] = [];
  sheet.eachRow((row, rowIndex) => {
    if (rowIndex === 1) return;
    try {
      const fields = EP15_HEADERS.map((header, column) => {
        try { return cellText(row.getCell(column + 1).value); }
        catch { throw new Ep15InputError(header + ' chỉ nhận giá trị tĩnh.'); }
      });
      const [date, runNumber, levelNumber, sample, repeat, value, rowUnit, qc, note] = fields;
      if (!value && !date && !qc && !note) return;
      const run = Number(runNumber) - 1;
      const level = Number(levelNumber) - 1;
      const col = Number(repeat) - 1;
      if (!Number.isInteger(run) || run < 0 || run >= EP15_RUNS || !Number.isInteger(level) || level < 0 || level >= levelCount || !Number.isInteger(col) || col < 0 || col >= EP15_REPS) {
        throw new Ep15InputError('Phiên, mức hoặc lần lặp không hợp lệ.');
      }
      if (!isEp15Date(date)) throw new Ep15InputError('Ngày chạy phải có dạng YYYY-MM-DD hoặc ngày Excel.');
      if (rowUnit !== unit || sample !== plan.levels[level].sampleCode) throw new Ep15InputError('Đơn vị hoặc mã mẫu khác kế hoạch đã chốt.');
      if (qc !== 'Đạt' && qc !== 'Không đạt') throw new Ep15InputError('QC phiên phải là Đạt hoặc Không đạt.');
      const nextQc = qc === 'Đạt' ? 'pass' : 'fail';
      const item = runs[run];
      if (item.date && (item.date !== date || item.qc !== nextQc || (item.note && note && item.note !== note))) {
        throw new Ep15InputError('Ngày, QC hoặc ghi chú không đồng nhất trong cùng phiên.');
      }
      const key = [run, level, col].join('/');
      if (cells.has(key)) throw new Ep15InputError('Trùng phiên, mức và lần lặp.');
      cells.add(key);
      item.date = date;
      item.qc = nextQc;
      if (note) item.note = note;
      item.values[level][col] = value;
    } catch (error) {
      if (errors.length < 6) errors.push('Dòng ' + rowIndex + ' · ' + (error instanceof Error ? error.message : 'Không hợp lệ.'));
    }
  });
  if (errors.length) throw new Ep15InputError(errors.join('\n'));
  if (!cells.size) throw new Ep15InputError('Tệp chưa có phiên nhập.');
  return parseEp15Runs(runs, levelCount);
}
