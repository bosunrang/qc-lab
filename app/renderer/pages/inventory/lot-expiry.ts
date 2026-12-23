// Cùng nhóm hạn dùng cho thẻ lọc và nhãn trên từng lô.
export const expiryBands = [
  { label: 'Đã hết hạn', tone: 'danger', tag: 'rej' },
  { label: 'Còn 0–30 ngày', tone: 'warning', tag: 'warn' },
  { label: 'Còn 31–90 ngày', tone: 'info', tag: 'info' },
] as const;

export function lotExpiry(balance: number, tracked: boolean | number, days: number | null) {
  if (!balance) return { key: -1, label: 'Hết hàng', tone: 'none' };
  if (days === null) return { key: 0, label: tracked ? 'Chờ xác minh' : 'Không áp dụng', tone: 'none' };
  if (days > 90) return { key: 0, label: 'Còn hạn', tone: 'ok' };
  const index = days < 0 ? 0 : days <= 30 ? 1 : 2;
  const band = expiryBands[index];
  const label = days < 0 ? band.label : days === 0 ? 'Hết hạn hôm nay' : `Còn ${days} ngày`;
  return { key: index + 1, label, tone: band.tag };
}
