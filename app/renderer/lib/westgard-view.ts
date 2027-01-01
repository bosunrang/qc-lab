import type { ArchivedBlock, LevelAnalysis } from '../../shared/qc-api';

/** Khi xem lô cũ, mức nào đã đổi nhiều lô thì trả đủ các lô đó, gần nhất
 * trước, khớp với các đường trên biểu đồ và dữ liệu xuất. */
export function displayedWestgardBlocks(
  levels: readonly { level: number; mean: number | null; sd: number | null; lot: string }[],
  analysis: Record<number, LevelAnalysis>, previous: readonly ArchivedBlock[],
  isPrevious: (level: number) => boolean,
) {
  return levels.flatMap(level => {
    const old = isPrevious(level.level) ? previous.filter(block => block.level === level.level) : [];
    if (!old.length) return [{ level: level.level, lot: level.lot, mean: level.mean, sd: level.sd, analysis: analysis[level.level], previous: false }];
    return old.map(block => ({ level: block.level, lot: block.lotNo, mean: block.mean, sd: block.sd, analysis: block.analysis, previous: true }));
  });
}

export function statText(value: number | null | undefined, decimals = 2): string {
  if (value == null || !Number.isFinite(value)) return '—';
  const digits = Math.max(2, Math.min(6, decimals));
  return value !== 0 && Number(value.toFixed(digits)) === 0 ? value.toPrecision(3) : value.toFixed(digits);
}

/** Chỉ định dạng Z đã tính. Không để số làm tròn trông như nằm đúng
 * trên biên luật khi giá trị gốc còn ở một phía của biên đó. */
export function qcZText(z: number | null, unit: '' | 's' | 'SD' = ''): string {
  if (z == null || !Number.isFinite(z)) return '—';
  const sign = unit && z >= 0 ? '+' : '';
  const fixed = z.toFixed(2);
  const edge = Number(fixed);
  // Khi nhập điểm, còn có bước xác nhận riêng ở ±5SD.
  const boundary = [1, 2, 3].includes(Math.abs(edge)) || (unit === 'SD' && Math.abs(edge) === 5);
  if (z !== edge && boundary) {
    for (let digits = 3; digits <= 6; digits++) {
      const more = z.toFixed(digits);
      if (Number(more) !== edge) return sign + more + unit;
    }
    return (z < edge ? '<' : '>') + sign + fixed + unit;
  }
  return sign + fixed + unit;
}

/** Giữ tối thiểu số lẻ đã cấu hình, hiện thêm chữ số nếu phép đo có độ chính xác cao hơn. */
export function qcMeasurement(value: number, decimals: number): string {
  if (!Number.isFinite(value)) return '—';
  const text = value.toFixed(decimals);
  return Number(text) === value ? text : String(value);
}

export const WESTGARD_EXPORT_HEADERS = ['Mức', 'Lô', 'Ngày', 'Lần chạy', 'Giá trị', 'Mean đích', 'SD đích', 'Z', 'Kết luận điểm', 'Lần chạy bị loại', 'Dùng thống kê', 'Luật', 'Bằng chứng lịch sử'];
const verdictLabels: Record<string, string> = { ok: 'Đạt', warn: 'Cảnh báo', rej: 'Loại bỏ', none: 'Chưa đánh giá' };
export function westgardExportRows(blocks: ReturnType<typeof displayedWestgardBlocks>, format: 'xlsx' | 'pdf' = 'xlsx') {
  return blocks.flatMap(block => (block.analysis?.points || []).map(point => [
    `Mức ${block.level}`, block.lot, point.date.split('-').reverse().join('/'), point.runId, point.val,
    point.targetMean ?? '—', point.targetSd ?? '—', format === 'pdf' ? qcZText(point.z) : Number.isFinite(point.z) ? point.z : '—',
    verdictLabels[point.verdict] + (point.cusumSignal ? ' · Cảnh báo CUSUM' : ''),
    // Nêu luôn MỨC làm hỏng lần chạy khi chính điểm này không vi phạm — với
    // điểm tự bị loại thì cột "Kết luận điểm" đã nói rồi, không lặp.
    point.runRejected ? (point.verdict !== 'rej' && point.runRejectedBy?.length ? `Có (${point.runRejectedBy.map(level => `Mức ${level}`).join(', ')})` : 'Có') : 'Không',
    point.accepted ? 'Có' : 'Không',
    [...point.rules, point.cusumSignal].filter(Boolean).join(', '), point.supportRules.join(', '),
  ]));
}

export function escapeHtml(value: unknown): string {
  return String(value).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!);
}


