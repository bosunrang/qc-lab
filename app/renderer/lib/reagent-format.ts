import { reagentFiniteCell } from '../../main/domain/reagent-stats';

// Cách hiển thị số trên màn hình và trong báo cáo:
//   • phần THỐNG KÊ/tiêu chí (`fmt`) bỏ số 0 dư: "R² = 1", "6%",
//     "139.2 / 140.592";
//   • cột tính sẵn của hàng cặp mẫu (`fmtFixed`) giữ nguyên số 0:
//     "130.650", "-1.300".
// Trộn 2 chỗ này là lệch hàng loạt dòng chữ, nên giữ riêng.
export const fmt = (value: unknown, decimals = 2): string => {
  if (value == null) return '—';
  const n = Number(value);
  if (!Number.isFinite(n)) return '—';
  if (n !== 0 && Number(n.toFixed(decimals)) === 0) return n.toExponential(2);
  return String(Number(n.toFixed(decimals)));
};
const fmtFixed = (value: number) => Number.isFinite(value) ? value.toFixed(3) : '–';

export function formatPair(oldValue: string, newValue: string) {
  const old = reagentFiniteCell(oldValue), fresh = reagentFiniteCell(newValue);
  if (old === null || fresh === null) return null;
  return { mean: fmtFixed((old + fresh) / 2), difference: fmtFixed(old - fresh) };
}

export const fmtT = (value: unknown) => value == null ? 'Không tính được' : fmt(value, 4);
export const equation = (slope: number | null, intercept: number | null) =>
  slope == null || intercept == null ? 'Không ước lượng được'
    : `y = ${fmt(slope, 4)}x ${intercept >= 0 ? '+' : '−'} ${fmt(Math.abs(intercept), 4)}`;
