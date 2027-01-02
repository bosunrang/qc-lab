import { ambiguousAmount, stockAmount } from '../../main/domain/inventory';
import { confirmDialog } from '../state/dialog-store';

export interface AmountEntry { text: string; decimals: number; unit: string; label?: string }

/** Các câu hỏi lại cho số lượng vừa có thể là số lẻ vừa có thể là hàng nghìn. */
export function unclearAmounts(entries: readonly AmountEntry[]): string[] {
  return entries.filter(e => ambiguousAmount(e.text, e.decimals)).map(({ text, decimals, unit, label }) => {
    const read = (stockAmount(text, decimals, true) / 1000).toLocaleString('vi-VN', { maximumFractionDigits: 3 });
    return `${label ? label + ': ' : ''}“${text.trim()}” sẽ được ghi là ${read} ${unit}, không phải ${text.replace(/\D/g, '')} ${unit}.`;
  });
}

export async function confirmAmounts(entries: readonly AmountEntry[]): Promise<boolean> {
  const questions = unclearAmounts(entries);
  return !questions.length || confirmDialog(questions.join('\n'), {
    title: 'Kiểm tra lại số lượng', confirmLabel: 'Đúng, ghi số lẻ', cancelLabel: 'Nhập lại', danger: false,
  });
}
