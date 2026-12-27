// Bản nháp "Phạm vi kiểm soát và thông báo" từ dữ liệu app biết (đánh giá
// giao diện 10/11/2026): xét nghiệm, máy, lô QC từng mức và khoảng nghi ngờ.
// Phần chỉ người làm mới biết (giữ kết quả từ lúc nào, đã báo cho ai) để chỗ
// trống `[cần ghi]`; cổng cho hoạt động trở lại chặn khi còn chỗ trống này.
import { runLabel } from './format';
import type { NceRunKey } from './types';

/** Chỗ trống trong bản nháp; còn trong ghi chú thì chưa qua cổng. */
export const NCE_DRAFT_BLANK = '[cần ghi]';
const HELD_FROM = 'Đã giữ kết quả từ:';
const NOTIFIED = 'Đã báo cho:';

/** Chỉ kiểm các dòng của mẫu điền sẵn. Tường trình tự do vẫn theo SOP của đơn vị. */
export function containmentDraftIncomplete(note: string): boolean {
  const text = note.normalize('NFC').toLowerCase();
  if (text.includes(NCE_DRAFT_BLANK)) return true;
  const lines = text.split(/\r?\n/).map(line => line.trim().replace(/\s+/g, ' ').replace(/\s+:/g, ':'));
  const labels = [HELD_FROM, NOTIFIED].map(label => label.toLowerCase());
  const isTemplate = lines.some(line => line.startsWith('khoảng nghi ngờ:')) && lines.some(line => line.startsWith('xét nghiệm '));
  const answers = labels.map(label => lines.find(line => line.startsWith(label))?.slice(label.length).trim());
  // Tường trình một dòng có thể bắt đầu bằng một nhãn rồi ghi đủ cả hai ý.
  if (!isTemplate && answers.some(answer => answer === undefined)) return false;
  return answers.some(answer => !answer || !/[\p{L}\p{N}]/u.test(answer) || labels.some(label => answer.startsWith(label)));
}

export interface NceContainmentDraftInput {
  testName: string; instrumentName: string;
  lots: readonly { level: number; lot: string }[];
  lastAccepted: NceRunKey | null; onset: NceRunKey | null; trigger: NceRunKey;
}

export function nceContainmentDraft(input: NceContainmentDraftInput): string {
  const lots = [...input.lots].sort((a, b) => a.level - b.level).map((item) => `M${item.level} ${item.lot || '(không ghi lô)'}`).join(', ');
  const scope = [`Xét nghiệm ${input.testName || '(không tên)'}`, input.instrumentName ? `trên máy ${input.instrumentName}` : ''].filter(Boolean).join(' ');
  const from = input.onset ?? input.trigger;
  const range = from.date === input.trigger.date && from.runId === input.trigger.runId
    ? `lần chạy ${runLabel(input.trigger)}`
    : `từ lần chạy ${runLabel(from)} đến lần chạy ${runLabel(input.trigger)}`;
  return [
    `${scope}${lots ? `; lô QC: ${lots}` : ''}.`,
    `Khoảng nghi ngờ: ${range}${input.lastAccepted ? ` (lần chạy đạt gần nhất trước đó: ${runLabel(input.lastAccepted)})` : ''}.`,
    `${HELD_FROM} ${NCE_DRAFT_BLANK}`,
    `${NOTIFIED} ${NCE_DRAFT_BLANK}`,
  ].join('\n');
}
