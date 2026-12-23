/** TEa là đối chiếu nội bộ, không thay đổi xếp loại z chính thức. */
export function teaTone(within: boolean | null) {
  return within === null ? 'none' : within ? 'ok' : 'warn';
}

export type TeaComparison = { pct: number | null; tea_pct: number | null; within_tea: boolean | null };

// Dùng kết luận đã tính ở main. Chỉ điều chỉnh số chữ số hiển thị của
// cặp giá trị, không áp dụng quy tắc làm tròn z cho độ lệch phần trăm.
export function teaDisplay({ pct, tea_pct: tea, within_tea: within }: TeaComparison, digits = 2) {
  const format = (value: number | null) => value == null || !Number.isFinite(value)
    ? '—' : (digits > 6 ? String(value) : value.toFixed(digits)) + '%';
  while (digits <= 6) {
    const limit = tea == null ? null : Number(tea.toFixed(digits));
    const magnitude = pct == null ? null : Number(Math.abs(pct).toFixed(digits));
    const hiddenLimit = limit === 0 && tea !== 0;
    const ambiguous = tea != null && pct != null && within != null && magnitude === limit
      && (!within || Math.abs(pct) < tea - 4 * Number.EPSILON * Math.max(100, tea));
    if (!hiddenLimit && !ambiguous) break;
    digits++;
  }
  return { deviation: format(pct), limit: format(tea) };
}