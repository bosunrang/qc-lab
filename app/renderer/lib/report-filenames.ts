import { sha256Hex } from '../../main/domain/sha256-browser';

type ReportPeriod = string | { from: string; to: string };

// Giữ nguyên ngày nghiệp vụ, không chuyển qua Date để tránh lệch múi giờ.
function periodLabel(value: string) {
  return /^\d{4}-\d{2}(-\d{2})?$/.test(value) ? value.split('-').reverse().join('-') : value;
}

function reportRange(period: ReportPeriod) {
  const { from, to } = typeof period === 'string' ? { from: period, to: period } : period;
  if (!from && !to) return 'Toàn bộ thời gian';
  if (!from) return 'Đến ' + periodLabel(to);
  if (!to) return 'Từ ' + periodLabel(from);
  if (from === to) return periodLabel(from);
  return periodLabel(from) + ' đến ' + periodLabel(to);
}

function safeText(value: string) {
  return value.normalize('NFC').replace(/\p{Cc}/gu, ' ').replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, ' ').trim();
}

export function reportFilenames(title: string, period: ReportPeriod, detail = '') {
  const name = safeText(title);
  const range = safeText(reportRange(period));
  // Chỉ rút gọn phần mô tả, luôn giữ đủ ngày và đuôi tệp kể cả với tên nhiều dấu.
  const budget = 240 - encoder.encode(name + ' -  - ' + range).length;
  const scope = compactScope(safeText(detail), budget);
  const base = [name, scope.trim(), range].filter(Boolean).join(' - ');
  return { xlsx: base + '.xlsx', pdf: base + '.pdf' };
}

const encoder = new TextEncoder();

// Giữ cả đầu và cuối tên, thêm mã đối chiếu nếu phải rút gọn phần ở giữa.
function compactScope(value: string, budget: number) {
  if (encoder.encode(value).length <= budget) return value;
  const code = '…' + sha256Hex(value).slice(0, 8) + '…';
  let left = budget - encoder.encode(code).length;
  const chars = Array.from(value);
  let head = '', tail = '';
  while (chars.length && left > budget / 4) {
    const char = chars.shift()!;
    head += char;
    left -= encoder.encode(char).length;
  }
  for (const char of chars.reverse()) {
    left -= encoder.encode(char).length;
    if (left < 0) break;
    tail = char + tail;
  }
  return head + code + tail;
}

export function analysisScope(test: string, machine = '', lot = '') {
  const labels = [test, machine, lot.replace(/\s*\(Đang vận hành\)$/, '')].map(safeText);
  const full = labels.filter(Boolean).join(' - ');
  if (encoder.encode(full).length <= 158) return full;
  return labels.map((text, i) => compactScope(text, [54, 42, 56][i])).filter(Boolean).join(' - ');
}

export function sigmaFilenames(testName: string, periods: readonly { period: string }[], mode: 'period' | 'comparison', machine = '') {
  const months = periods.map(item => item.period).sort();
  const title = mode === 'period' ? 'Báo cáo Six Sigma' : 'Báo cáo tổng hợp Six Sigma';
  return reportFilenames(title, { from: months[0], to: months[months.length - 1] }, analysisScope(testName, machine));
}
